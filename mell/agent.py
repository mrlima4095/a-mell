"""The agent loop: model calls, tool execution and streaming events.

`run` is a generator that yields plain dicts so the Flask layer can push them
as Server-Sent Events:

    {"type": "token",    "text": "..."}          partial assistant text
    {"type": "tool",     "tool": "...", ...}     a tool is about to run
    {"type": "tool_end", "tool": "...", "ok": true, "ms": 12, "result": "..."}
    {"type": "usage",    "prompt_tokens": 1, "completion_tokens": 2, "total_tokens": 3}
    {"type": "done",     "reply": "...", "trace": [...]}
    {"type": "error",    "error": "..."}
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from collections.abc import Iterator

from . import device_tools
from .mcp_client import MCPClient


class ModelError(RuntimeError):
    """Raised when the model endpoint fails or returns something unusable."""


class Cancelled(Exception):
    """Raised when the client cancels the current run."""


# ----------------------------------------------------------------- transport

def _request(config: dict, messages: list[dict], tools: list[dict], stream: bool,
             include_usage: bool = False):
    headers = {"Content-Type": "application/json", "User-Agent": "mell/2.0"}
    if config.get("api_key"):
        headers["Authorization"] = "Bearer " + config["api_key"]

    payload = {
        "model": config["model"],
        "messages": messages,
        "max_tokens": int(config.get("max_tokens", 3000)),
        "stream": bool(stream),
    }
    if stream and include_usage:
        payload["stream_options"] = {"include_usage": True}
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = config.get("tool_choice", "auto")

    url = config["base_url"].rstrip("/") + "/chat/completions"
    request = urllib.request.Request(
        url,
        json.dumps(payload).encode("utf-8"),
        {**headers, "Accept": "text/event-stream" if stream else "application/json"},
        method="POST",
    )
    try:
        return urllib.request.urlopen(request, timeout=int(config.get("llm_timeout", 180)))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:400]
        raise ModelError("model returned HTTP %s: %s" % (exc.code, detail)) from None
    except urllib.error.URLError as exc:
        raise ModelError(
            "model unreachable at %s: %s" % (config["base_url"], exc.reason)
        ) from None


def _merge_tool_call(acc: dict, delta: dict) -> None:
    """Streaming tool calls arrive in fragments; stitch them back together."""
    index = delta.get("index", 0)
    entry = acc.setdefault(index, {"id": None, "type": "function", "function": {"name": "", "arguments": ""}})
    if delta.get("id"):
        entry["id"] = delta["id"]
    function = delta.get("function") or {}
    if function.get("name"):
        entry["function"]["name"] = function["name"]
    if function.get("arguments"):
        entry["function"]["arguments"] += function["arguments"]


def stream_completion(config: dict, messages: list[dict], tools: list[dict], should_stop=None) -> Iterator[dict]:
    """Yield {'token': ...} fragments, then a final {'message': ..., 'usage': ...}."""
    try:
        response = _request(config, messages, tools, stream=True, include_usage=True)
    except ModelError as exc:
        # Some routers reject stream_options; retry once without it.
        if "stream_options" not in str(exc).lower():
            raise
        response = _request(config, messages, tools, stream=True, include_usage=False)

    content_parts: list[str] = []
    tool_calls: dict[int, dict] = {}
    usage = None
    saw_sse = False

    try:
        for raw_line in response:
            if should_stop is not None and should_stop():
                raise Cancelled()
            line = raw_line.decode("utf-8", "replace").strip()
            if not line or line.startswith(":"):
                continue
            if not line.startswith("data:"):
                # Some routers answer a stream request with a plain JSON body.
                if not saw_sse and line.startswith("{"):
                    message = _parse_plain(line)
                    if message.get("content"):
                        yield {"token": message["content"]}
                    yield {"message": message, "usage": None}
                    return
                continue

            saw_sse = True
            body = line[5:].strip()
            if body == "[DONE]":
                break
            try:
                chunk = json.loads(body)
            except json.JSONDecodeError:
                continue
            if "error" in chunk:
                raise ModelError("model error: %s" % json.dumps(chunk["error"])[:300])
            if chunk.get("usage"):
                usage = chunk["usage"]

            for choice in chunk.get("choices") or []:
                delta = choice.get("delta") or {}
                reasoning = (
                    delta.get("reasoning_content")
                    or delta.get("reasoning")
                    or delta.get("thinking")
                )
                if isinstance(reasoning, str) and reasoning:
                    yield {"reasoning": reasoning}
                if delta.get("content"):
                    content_parts.append(delta["content"])
                    yield {"token": delta["content"]}
                for call in delta.get("tool_calls") or []:
                    _merge_tool_call(tool_calls, call)
    finally:
        response.close()

    message: dict = {"role": "assistant", "content": "".join(content_parts) or None}
    if tool_calls:
        message["tool_calls"] = [tool_calls[index] for index in sorted(tool_calls)]
    yield {"message": message, "usage": usage}


def plain_completion(config: dict, messages: list[dict], tools: list[dict]) -> dict:
    """Non-streaming call, used as a fallback and by the selftest."""
    response = _request(config, messages, tools, stream=False)
    raw = response.read().decode("utf-8", "replace")
    response.close()

    if raw.lstrip().startswith("data:"):
        content, calls = [], {}
        for line in raw.splitlines():
            line = line.strip()
            if not line.startswith("data:"):
                continue
            body = line[5:].strip()
            if body == "[DONE]":
                break
            try:
                chunk = json.loads(body)
            except json.JSONDecodeError:
                continue
            if "error" in chunk:
                raise ModelError("model error: %s" % json.dumps(chunk["error"])[:300])
            for choice in chunk.get("choices") or []:
                message = choice.get("message") or {}
                delta = choice.get("delta") or {}
                if message.get("content"):
                    content.append(message["content"])
                if delta.get("content"):
                    content.append(delta["content"])
                for call in message.get("tool_calls") or delta.get("tool_calls") or []:
                    _merge_tool_call(calls, call)
        result = {"role": "assistant", "content": "".join(content) or None}
        if calls:
            result["tool_calls"] = [calls[i] for i in sorted(calls)]
        return result

    return _parse_plain(raw)


def _parse_plain(raw: str) -> dict:
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        raise ModelError("model returned malformed JSON: %s" % raw[:200]) from None
    if "error" in data:
        raise ModelError("model error: %s" % json.dumps(data["error"])[:300])
    choices = data.get("choices") or []
    if not choices:
        raise ModelError("model returned no choices")
    return choices[0].get("message") or {}


# --------------------------------------------------------------------- tools

def collect_tools(config: dict) -> tuple[list[dict], MCPClient | None]:
    """Merge device tools with whatever the MCP server exposes."""
    tools: list[dict] = []
    if config.get("device_tools", True):
        tools.extend(device_tools.TOOLS)

    mcp = None
    if config.get("mcp_url"):
        mcp = MCPClient(config["mcp_url"])
        mcp.initialize()
        tools.extend(mcp.openai_tools())
    return tools, mcp


def execute_tool(config: dict, mcp: MCPClient | None, name: str, arguments: dict) -> str:
    if device_tools.is_device_tool(name):
        return device_tools.call(config, name, arguments)
    if mcp is None:
        raise ValueError("no MCP server configured, cannot call %s" % name)
    return mcp.call_tool(name, arguments)


# --------------------------------------------------------------------- loop

def run(config: dict, history: list[dict], should_stop=None) -> Iterator[dict]:
    """Run the agent, yielding stream events until the final answer."""
    trace: list[dict] = []
    try:
        tools, mcp = collect_tools(config)
    except Exception as exc:
        yield {"type": "error", "error": "could not load tools: %s" % exc}
        return

    messages = [{"role": "system", "content": config["system_prompt"]}] + history
    use_stream = bool(config.get("stream", True))
    reply_parts: list[str] = []
    last_usage = None

    for step in range(1, int(config.get("max_steps", 6)) + 1):
        if should_stop is not None and should_stop():
            yield {"type": "cancelled"}
            return
        reply_parts.clear()
        try:
            if use_stream:
                message = {}
                for event in stream_completion(config, messages, tools, should_stop):
                    if "reasoning" in event:
                        yield {"type": "thinking", "text": event["reasoning"]}
                    elif "token" in event:
                        reply_parts.append(event["token"])
                        yield {"type": "token", "text": event["token"]}
                    else:
                        message = event.get("message") or message
                        if event.get("usage"):
                            last_usage = event["usage"]
            else:
                message = plain_completion(config, messages, tools)
                text = message.get("content") or ""
                reply_parts.append(text)
                if text:
                    yield {"type": "token", "text": text}
        except Cancelled:
            yield {"type": "cancelled"}
            return
        except ModelError as exc:
            if use_stream and not reply_parts:
                # The endpoint refused to stream; retry once without streaming.
                use_stream = False
                try:
                    message = plain_completion(config, messages, tools)
                    text = message.get("content") or ""
                    reply_parts.append(text)
                    if text:
                        yield {"type": "token", "text": text}
                except Exception as retry_exc:
                    yield {"type": "error", "error": str(retry_exc)}
                    return
            else:
                yield {"type": "error", "error": str(exc)}
                return

        calls = message.get("tool_calls") or []
        if not calls:
            reply = ("".join(reply_parts)).strip()
            if not reply:
                yield {"type": "error", "error": "model returned an empty reply"}
                return
            if last_usage:
                yield {
                    "type": "usage",
                    "prompt_tokens": int(last_usage.get("prompt_tokens") or 0),
                    "completion_tokens": int(last_usage.get("completion_tokens") or 0),
                    "total_tokens": int(last_usage.get("total_tokens") or 0),
                }
            yield {"type": "done", "reply": reply, "trace": trace}
            return

        messages.append(
            {
                "role": "assistant",
                "content": message.get("content"),
                "tool_calls": calls,
            }
        )

        for call in calls:
            if should_stop is not None and should_stop():
                yield {"type": "cancelled"}
                return
            function = call.get("function") or {}
            name = function.get("name") or "unknown"
            raw_args = function.get("arguments") or "{}"
            try:
                arguments = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                if not isinstance(arguments, dict):
                    raise ValueError("arguments must be an object")
            except (json.JSONDecodeError, ValueError) as exc:
                arguments = {}
                output = "invalid arguments for %s: %s" % (name, exc)
                ok = False
            else:
                started = time.time()
                yield {"type": "tool", "tool": name, "arguments": arguments, "step": step}
                try:
                    output = execute_tool(config, mcp, name, arguments)
                    ok = True
                except Exception as exc:
                    output = "tool error: %s" % exc
                    ok = False
                elapsed = int((time.time() - started) * 1000)
                trace.append(
                    {
                        "step": step,
                        "tool": name,
                        "arguments": arguments,
                        "ok": ok,
                        "ms": elapsed,
                        "result": output[:4000],
                    }
                )
                yield {
                    "type": "tool_end",
                    "tool": name,
                    "ok": ok,
                    "ms": elapsed,
                    "result": output[:4000],
                }

            messages.append(
                {"role": "tool", "tool_call_id": call.get("id"), "content": output[:20000]}
            )

    yield {"type": "error", "error": "step limit reached without a final answer"}
