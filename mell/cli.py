"""Terminal chat client for Mell.

Usage:
    python -m mell                  interactive chat
    python -m mell "prompt"         one-shot prompt
    python -m mell --url URL        chat against a running Mell server
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import threading
import uuid
import urllib.error
import urllib.request
from typing import Iterator

from . import agent
from . import settings

RESET = "\033[0m"
DIM = "\033[2m"
BOLD = "\033[1m"
CYAN = "\033[96m"
GREEN = "\033[1;92m"
YELLOW = "\033[1;93m"
RED = "\033[1;91m"
MAGENTA = "\033[1;95m"

def _tty(stream) -> bool:
    return hasattr(stream, "isatty") and stream.isatty()

def _style(text: str, *codes: str, enable: bool = True) -> str:
    if not enable or not codes:
        return text
    return "".join(codes) + text + RESET

def _eprint(text: str = "", *, color: bool = True) -> None:
    sys.stderr.write(text + "\n")
    sys.stderr.flush()

def _print(text: str = "", *, end: str = "\n", flush: bool = False) -> None:
    sys.stdout.write(text + end)
    if flush:
        sys.stdout.flush()

# ------------------------------------------------------------------- remote

def _sse_lines(response) -> Iterator[dict]:
    for raw in response:
        line = raw.decode("utf-8", "replace").rstrip("\r\n")
        if not line.startswith("data:"):
            continue
        body = line[5:].strip()
        if not body or body == "[DONE]":
            if body == "[DONE]":
                return
            continue
        try:
            yield json.loads(body)
        except json.JSONDecodeError:
            continue

def remote_stream(url: str, token: str, history: list[dict], should_stop) -> Iterator[dict]:
    run_id = uuid.uuid4().hex
    payload = json.dumps({"messages": history, "run_id": run_id}, ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "User-Agent": "mell-cli/1.0",
    }
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url.rstrip("/") + "/api/stream", payload, headers, method="POST")
    try:
        resp = urllib.request.urlopen(req, timeout=300)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        yield {"type": "error", "error": "HTTP %s: %s" % (exc.code, detail)}
        return
    except urllib.error.URLError as exc:
        yield {"type": "error", "error": "cannot reach %s: %s" % (url, exc.reason)}
        return

    cancelled = {"done": False}

    def watch_cancel():
        while not cancelled["done"]:
            if should_stop():
                cancel_req = urllib.request.Request(
                    url.rstrip("/") + "/api/cancel",
                    json.dumps({"run_id": run_id}).encode("utf-8"),
                    {**({"Authorization": "Bearer " + token} if token else {}), "Content-Type": "application/json"},
                    method="POST",
                )
                try:
                    urllib.request.urlopen(cancel_req, timeout=5).close()
                except Exception:
                    pass
                return
            threading.Event().wait(0.15)

    watcher = threading.Thread(target=watch_cancel, daemon=True)
    watcher.start()
    try:
        for event in _sse_lines(resp):
            if should_stop():
                return
            yield event
    finally:
        cancelled["done"] = True
        resp.close()

# -------------------------------------------------------------------- REPL

HELP = """\
Commands:
  /help      show this help
  /clear     clear conversation history
  /model     show current model
  /tools     list available tools
  /exit      leave (also Ctrl+D)
  Ctrl+C     cancel current response
"""

def run_chat(config: dict, *, url: str = "", token: str = "", one_shot: str = "") -> int:
    color_out = _tty(sys.stdout)
    color_err = _tty(sys.stderr)
    history: list[dict] = []
    stop = {"flag": False, "busy": False}

    def should_stop() -> bool:
        return stop["flag"]

    def on_sigint(_sig, _frame):
        if stop["busy"]:
            stop["flag"] = True
            _eprint(_style("\n[cancelling...]", DIM, YELLOW, enable=color_err))
        else:
            _eprint()
            raise KeyboardInterrupt

    old_handler = signal.getsignal(signal.SIGINT)
    signal.signal(signal.SIGINT, on_sigint)

    def emit_local(messages: list[dict]) -> Iterator[dict]:
        yield from agent.run(config, messages, should_stop)

    def emit_remote(messages: list[dict]) -> Iterator[dict]:
        yield from remote_stream(url, token, messages, should_stop)

    emit = emit_remote if url else emit_local

    def show_banner() -> None:
        where = url or "local"
        model = config.get("model", "?")
        _eprint(_style("Mell", BOLD, CYAN, enable=color_err) +
                _style(" (%s, %s)" % (model, where), DIM, enable=color_err) +
                _style("  /help for commands", DIM, enable=color_err))

    def answer(prompt: str) -> None:
        history.append({"role": "user", "content": prompt})
        stop["flag"] = False
        stop["busy"] = True
        thinking_open = False
        pending_newline = False
        final_reply = ""
        error = None
        cancelled = False
        try:
            for event in emit(list(history)):
                kind = event.get("type")
                if kind == "thinking":
                    chunk = event.get("text") or ""
                    if not chunk:
                        continue
                    if not thinking_open:
                        if pending_newline:
                            _print(); pending_newline = False
                        _print(_style("thinking: ", MAGENTA, enable=color_out), end="", flush=True)
                        thinking_open = True
                    _print(_style(chunk, DIM, enable=color_out), end="", flush=True)  # body: gray, no bright
                elif kind == "token":
                    chunk = event.get("text") or ""
                    if not chunk:
                        continue
                    if thinking_open:
                        _print()
                        thinking_open = False
                    _print(chunk, end="", flush=True)
                    pending_newline = True
                elif kind == "tool":
                    if thinking_open or pending_newline:
                        _print(); thinking_open = False; pending_newline = False
                    name = event.get("tool") or "tool"
                    args = event.get("arguments") or {}
                    arg_preview = json.dumps(args, ensure_ascii=False)
                    if len(arg_preview) > 120:
                        arg_preview = arg_preview[:117] + "..."
                    _eprint(_style("⚙ %s %s" % (name, arg_preview), YELLOW, enable=color_err))
                elif kind == "tool_end":
                    name = event.get("tool") or "tool"
                    ok = event.get("ok")
                    ms = event.get("ms")
                    icon = "✓" if ok else "✗"
                    col = GREEN if ok else RED
                    _eprint(_style("%s %s %sms" % (icon, name, ms), col, enable=color_err))
                elif kind == "usage":
                    if pending_newline:
                        _print(); pending_newline = False
                    pt = event.get("prompt_tokens", "?")
                    ct = event.get("completion_tokens", "?")
                    tt = event.get("total_tokens", "?")
                    _eprint(_style("tokens: %s prompt + %s completion = %s" % (pt, ct, tt), DIM, enable=color_err))
                elif kind == "done":
                    final_reply = event.get("reply") or ""
                elif kind == "cancelled":
                    cancelled = True
                elif kind == "error":
                    error = event.get("error") or "unknown error"
        except KeyboardInterrupt:
            cancelled = True
            stop["flag"] = True
        finally:
            stop["busy"] = False
            stop["flag"] = False

        if thinking_open or pending_newline:
            _print()
        if cancelled:
            _eprint(_style("[cancelled]", DIM, YELLOW, enable=color_err))
            # keep partial answer out of history to avoid confusing the model
            if history and history[-1].get("role") == "user":
                history.pop()
            return
        if error:
            _eprint(_style("error: %s" % error, RED, enable=color_err))
            if history and history[-1].get("role") == "user":
                history.pop()
            return
        if final_reply:
            history.append({"role": "assistant", "content": final_reply})
        elif history and history[-1].get("role") == "user":
            history.pop()

    try:
        if one_shot:
            answer(one_shot)
            return 0

        show_banner()
        while True:
            try:
                prompt = input(_style(">>> ", BOLD, CYAN, enable=color_err))
            except EOFError:
                _eprint()
                break
            except KeyboardInterrupt:
                _eprint(_style("(use /exit or Ctrl+D to quit)", DIM, enable=color_err))
                continue

            prompt = prompt.strip()
            if not prompt:
                continue
            if prompt in ("/exit", "/quit", ":q"):
                break
            if prompt == "/help":
                _eprint(HELP)
                continue
            if prompt == "/clear":
                history.clear()
                _eprint(_style("history cleared", DIM, enable=color_err))
                continue
            if prompt == "/model":
                _eprint(config.get("model", "?"))
                continue
            if prompt == "/tools":
                try:
                    tools, _mcp = agent.collect_tools(config)
                    for t in tools:
                        fn = (t.get("function") or {})
                        _eprint("- %s: %s" % (fn.get("name", "?"), (fn.get("description") or "")[:100]))
                except Exception as exc:
                    _eprint(_style("error: %s" % exc, RED, enable=color_err))
                continue

            answer(prompt)
    finally:
        signal.signal(signal.SIGINT, old_handler)

    return 0

# --------------------------------------------------------------------- CLI

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="mell", description="Mell terminal chat client")
    p.add_argument("prompt", nargs="*", help="one-shot prompt (if omitted, starts interactive chat)")
    p.add_argument("--url", default=os.environ.get("MELL_URL", ""), help="running Mell server URL (default: local in-process)")
    p.add_argument("--token", default=os.environ.get("MELL_TOKEN", ""), help="Bearer token for the Mell server")
    p.add_argument("--model", default="", help="override model name")
    p.add_argument("--config", default="", help="path to config.json")
    p.add_argument("--no-stream", action="store_true", help="disable streaming")
    p.add_argument("--show-config", action="store_true", help="print resolved config and exit")
    p.add_argument("--serve", action="store_true", help="start the web server instead of the chat client")
    return p

def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    if args.config:
        settings.CONFIG_PATH = settings.Path(args.config).expanduser()

    config = settings.load()
    if args.model:
        config["model"] = args.model
    if args.no_stream:
        config["stream"] = False

    if args.show_config:
        safe = settings.public(config)
        print(json.dumps(safe, ensure_ascii=False, indent=2))
        return 0

    if args.serve:
        from .server import serve
        serve()
        return 0

    one_shot = " ".join(args.prompt).strip()
    return run_chat(config, url=args.url.strip(), token=args.token.strip(), one_shot=one_shot)

if __name__ == "__main__":
    raise SystemExit(main())
