#!/usr/bin/env python3
"""Mell - a tiny self-hosted web agent.

Flask front end, streaming answers over Server-Sent Events, web search through
the Exa MCP server, read-only tools to inspect the host machine, and any
OpenAI-compatible model behind it.

    python3 app.py                # http://127.0.0.1:8080
    PORT=8091 python3 app.py      # custom port
    python3 app.py --selftest     # check MCP + model reachability
"""

from __future__ import annotations

import json
import sys
import uuid
from pathlib import Path
from threading import Lock

from flask import Flask, Response, jsonify, render_template, request, stream_with_context

from mell import agent
from mell import device_tools
from mell import settings
from mell.mcp_client import MCPClient

app = Flask(
    __name__,
    template_folder=str(Path(__file__).resolve().parent / "templates"),
    static_folder=str(Path(__file__).resolve().parent / "static"),
)
app.config["JSON_SORT_KEYS"] = False

_CANCEL_LOCK = Lock()
_CANCEL_FLAGS: dict[str, bool] = {}


def _mark(run_id: str, value: bool) -> None:
    with _CANCEL_LOCK:
        _CANCEL_FLAGS[run_id] = value


def _is_cancelled(run_id: str) -> bool:
    with _CANCEL_LOCK:
        return _CANCEL_FLAGS.get(run_id, False)


def _drop(run_id: str) -> None:
    with _CANCEL_LOCK:
        _CANCEL_FLAGS.pop(run_id, None)


# -------------------------------------------------------------------- pages

@app.get("/")
@app.get("/index.html")
def index():
    config = settings.load()
    return render_template(
        "index.html",
        model=config["model"],
        provider=config.get("provider", "openai"),
        device_tools=bool(config.get("device_tools", True)),
    )


# --------------------------------------------------------------------- API

@app.get("/api/health")
def health():
    config = settings.load()
    return jsonify(
        {
            "ok": True,
            "model": config["model"],
            "provider": config.get("provider"),
            "port": settings.resolve_port(config),
            "streaming": bool(config.get("stream", True)),
            "device_tools": bool(config.get("device_tools", True)),
        }
    )


@app.get("/api/config")
def get_config():
    config = settings.load()
    payload = settings.public(config)
    payload["port"] = settings.resolve_port(config)
    payload["tools"] = [tool["function"]["name"] for tool in device_tools.TOOLS] \
        if config.get("device_tools", True) else []
    return jsonify(payload)


@app.post("/api/config")
def set_config():
    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict):
        return jsonify({"error": "body must be a JSON object"}), 400

    config = settings.load()
    for key, value in body.items():
        if key in settings.DEFAULT_SETTINGS and value not in (None, ""):
            config[key] = value
    settings.save(config)
    return jsonify({"ok": True})


@app.post("/api/chat")
def chat():
    """Non-streaming answer: waits for the agent to finish."""
    body = request.get_json(silent=True) or {}
    history = _history(body)
    if not history:
        return jsonify({"error": "no messages provided"}), 400

    reply, trace, error, usage = "", [], None, None
    for event in agent.run(settings.load(), history):
        if event["type"] == "done":
            reply, trace = event["reply"], event["trace"]
        elif event["type"] == "usage":
            usage = {
                "prompt_tokens": event["prompt_tokens"],
                "completion_tokens": event["completion_tokens"],
                "total_tokens": event["total_tokens"],
            }
        elif event["type"] == "error":
            error = event["error"]
    if error and not reply:
        return jsonify({"error": error, "trace": trace}), 502
    return jsonify({"reply": reply, "trace": trace, "usage": usage})


@app.post("/api/stream")
def stream():
    """Server-Sent Events: token fragments, tool events and the final answer."""
    body = request.get_json(silent=True) or {}
    history = _history(body)
    if not history:
        return jsonify({"error": "no messages provided"}), 400

    config = settings.load()
    run_id = str(body.get("run_id") or uuid.uuid4())
    _mark(run_id, False)

    @stream_with_context
    def generate():
        yield "retry: 1500\n\n"
        try:
            for event in agent.run(config, history, lambda: _is_cancelled(run_id)):
                yield "data: %s\n\n" % json.dumps(event, ensure_ascii=False)
                if event.get("type") in ("cancelled", "done", "error"):
                    break
        finally:
            _drop(run_id)
        yield "data: [DONE]\n\n"

    return Response(
        generate(),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@app.post("/api/cancel")
def cancel():
    """Ask the server to stop a running agent loop identified by run_id."""
    body = request.get_json(silent=True) or {}
    run_id = body.get("run_id")
    if not run_id:
        return jsonify({"error": "run_id required"}), 400
    _mark(str(run_id), True)
    return jsonify({"ok": True})


@app.get("/api/tools")
def tools_list():
    config = settings.load()
    return jsonify({"tools": device_tools.TOOLS if config.get("device_tools", True) else []})


def _history(body: dict) -> list[dict]:
    messages = body.get("messages")
    if not messages and body.get("message"):
        messages = [{"role": "user", "content": body["message"]}]
    if not isinstance(messages, list):
        return []
    clean = []
    for item in messages:
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        if role in ("user", "assistant"):
            clean.append({"role": role, "content": item.get("content") or ""})
    return clean


# ------------------------------------------------------------------- errors

@app.errorhandler(404)
def not_found(_error):
    if request.path.startswith("/api/"):
        return jsonify({"error": "not found"}), 404
    return render_template("index.html", model="-", provider="-", device_tools=False), 404


@app.errorhandler(500)
def server_error(error):
    if request.path.startswith("/api/"):
        return jsonify({"error": str(error)}), 500
    return "internal error", 500


# --------------------------------------------------------------------- main

def selftest() -> int:
    config = settings.load()
    print("config: %s | %s" % (config["base_url"], config["model"]))
    print("streaming: %s | device tools: %s" % (config.get("stream"), config.get("device_tools")))

    status = 0
    try:
        mcp = MCPClient(config["mcp_url"])
        mcp.initialize()
        names = [tool["function"]["name"] for tool in mcp.openai_tools()]
        print("mcp: ok - tools %s" % names)
    except Exception as exc:
        print("mcp: FAILED - %s" % exc)

    try:
        print("device: ok - %s" % device_tools.current_datetime().splitlines()[0])
    except Exception as exc:
        print("device: FAILED - %s" % exc)

    try:
        message = agent.plain_completion(
            config, [{"role": "user", "content": "Reply with the single word: ok"}], []
        )
        print("model: ok - %r" % (message.get("content") or "")[:60])
    except Exception as exc:
        print("model: FAILED - %s" % exc)
        status = 1
    return status


def main() -> None:
    config = settings.load()
    if not settings.CONFIG_PATH.exists():
        settings.save(config)
        print("wrote default %s" % settings.CONFIG_PATH)

    if "--selftest" in sys.argv:
        raise SystemExit(selftest())

    host = settings.resolve_host(config)
    port = settings.resolve_port(config)
    print("mell listening on http://%s:%d (model=%s)" % (host, port, config["model"]))
    app.run(host=host, port=port, threaded=True, debug=False)


if __name__ == "__main__":
    main()
