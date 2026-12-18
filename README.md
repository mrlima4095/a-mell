# Mell

A small self-hosted web agent with a streaming chat UI, real tool use, and any
OpenAI-compatible model behind it.

Mell runs as a **Flask** app. You chat in the browser, the model can search the
web through the [Exa](https://exa.ai) MCP server, and it can inspect the host
machine through a set of **read-only** tools (date/time, system info, directory
listing, text file reading). Answers stream token by token over Server-Sent
Events, and every tool call is shown in an expandable trace under the reply.

```
browser  ──HTTP/SSE──>  mell (Flask)  ──JSON-RPC──>  Exa MCP  (web_search_exa, web_fetch_exa)
                             │
                             ├──/chat/completions──>  any OpenAI-compatible model
                             │
                             └──read-only tools──>  host machine (date, system, dirs, files)
```

## Features

- **Streaming chat UI** — tokens arrive as they are generated (`POST /api/stream`, SSE);
  a plain JSON endpoint (`POST /api/chat`) is kept for scripts and non-streaming clients.
- **Markdown rendering** — model replies render headings, lists, code blocks, tables,
  blockquotes and links. Raw HTML is escaped, so the model cannot inject markup.
- **Responsive layout** — the UI adapts to phones and narrow windows (fluid bubbles,
  full-width composer, stacked settings).
- **Real tool use** — the model calls Exa search tools and read-only host tools; results
  are fed back until it produces a final answer (bounded by `max_steps`).
- **Read-only host inspection** — `get_current_datetime`, `get_system_info`,
  `list_directory`, `read_text_file`. No write, move or delete tools exist.
- **Path sandbox** — device tools only touch paths inside `allowed_roots` (default `~`).
- **Any model backend** — OpenAI, OpenRouter, a self-hosted router, LM Studio, Ollama
  (`http://127.0.0.1:11434/v1`). Configured from the UI or `config.json`.
- **Secrets stay server-side** — `api_key` is never returned by `GET /api/config`.
- **Configurable port** — `8080` by default, override with `MELL_PORT`/`PORT` or `config.json`.
- **English and Portuguese UI** — the interface ships in `en` and `pt-BR`; pick one in
  Settings or leave it on `auto` to follow the browser language. Model output and tool
  results are never translated.
- **Self-test** — `python3 app.py --selftest` checks MCP, device tools and the model endpoint.

## Requirements

- Python **3.9+**
- `Flask>=3.0,<4` (see `requirements.txt`)
- Network access to your model endpoint and to `https://mcp.exa.ai/mcp`

## Quick start

```bash
git clone git@github.com:mrlima4095/a-mell.git
cd a-mell
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt

cp config.example.json config.json     # then edit it (see below)
python3 app.py                         # http://localhost:8080
```

Open <http://localhost:8080>, click **Settings**, fill in `base_url`, `model` and
`api_key`, and save. The dialog writes straight back to `config.json`.

### Run on another port

```bash
MELL_PORT=8092 python3 app.py
PORT=9000 MELL_HOST=127.0.0.1 python3 app.py
```

Precedence: `MELL_PORT` → `PORT` → `config.json:port` → `8080`.

### Check connectivity before starting

```bash
python3 app.py --selftest
```

```
config: https://api.openai.com/v1 | gpt-4o-mini
streaming: True | device tools: True
mcp: ok - tools ['web_search_exa', 'web_fetch_exa']
device: ok - local: 2026-12-03 20:57:50 -03 (UTC-0300)
model: ok - 'ok'
```

## Configuration

`config.json` is created from the defaults on first run and is **git-ignored**.
Start from `config.example.json`:

| key | default | meaning |
| --- | --- | --- |
| `provider` | `openai` | label only (`openai` or `ollama`), kept for the UI |
| `base_url` | `https://api.openai.com/v1` | OpenAI-compatible base URL, **without** `/chat/completions` |
| `api_key` | `""` | bearer token; empty means no `Authorization` header |
| `auth_token` | `""` | shared secret for the web UI; empty disables authentication |
| `model` | `gpt-4o-mini` | model name sent to the endpoint |
| `mcp_url` | `https://mcp.exa.ai/mcp` | MCP server exposing the search tools |
| `system_prompt` | research assistant | system message prepended to every conversation |
| `max_steps` | `6` | maximum tool-calling rounds before giving up |
| `max_tokens` | `3000` | completion budget per model call |
| `tool_choice` | `auto` | passed through when tools are available |
| `llm_timeout` | `180` | seconds to wait for one model call |
| `stream` | `true` | UI uses `/api/stream` when true, `/api/chat` otherwise |
| `device_tools` | `true` | enable the read-only host tools |
| `allowed_roots` | `["~"]` | directories the device tools may read |
| `host` | `127.0.0.1` | bind address (`MELL_HOST` overrides) |
| `port` | `8080` | bind port (`PORT`/`MELL_PORT` overrides) |
| `ui_language` | `auto` | interface language: `auto`, `en` or `pt-BR` |

### Examples

OpenAI:

```json
{ "provider": "openai", "base_url": "https://api.openai.com/v1",
  "model": "gpt-4o-mini", "api_key": "sk-..." }
```

Ollama on the same machine:

```json
{ "provider": "ollama", "base_url": "http://127.0.0.1:11434/v1",
  "model": "llama3.2", "api_key": "" }
```

A router that exposes many models:

```json
{ "provider": "openai", "base_url": "https://your-router.example/v1",
  "model": "some/model:free", "api_key": "sk-..." }
```

> Models that spend their budget on internal reasoning need a higher `max_tokens`.
> If replies come back empty, raise it — an answer cut off at the token limit never
> reaches the tool-calling stage.

## HTTP API

| method | path | body | response |
| --- | --- | --- | --- |
| `GET` | `/` | – | the chat page |
| `GET` | `/api/health` | – | `{"ok": true, "model": "...", "port": 8080, "streaming": true, "auth_required": false}` |
| `GET` | `/api/auth` | `Authorization` header | `{"required": true, "authenticated": false}` |
| `POST` | `/api/auth` | `{"token": "..."}` | `{"ok": true}` or `401` |
| `GET` | `/api/config` | – | current config, `api_key` always empty |
| `POST` | `/api/config` | partial config | `{"ok": true}` |
| `GET` | `/api/tools` | – | OpenAI-style tool definitions |
| `POST` | `/api/chat` | `{"messages": [...]}` or `{"message": "..."}` | `{"reply": "...", "trace": [...]}` |
| `POST` | `/api/stream` | same as `/api/chat` | `text/event-stream` |

Both chat endpoints accept the full conversation so the model keeps context:

```bash
curl -s http://localhost:8080/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Latest stable Python release?"}]}'
```

```json
{
  "reply": "Python 3.15.2 - released Oct 25 2026. Source: https://www.python.org/downloads/release/python-3152/",
  "trace": [
    { "step": 1, "tool": "web_search_exa", "ok": true, "ms": 429,
      "arguments": { "query": "Python latest stable release version" },
      "result": "..." }
  ]
}
```

### Streaming

`POST /api/stream` emits one SSE event per step. Event types:

| `type` | payload |
| --- | --- |
| `token` | `{"text": "..."}` — a fragment of the answer |
| `tool` | `{"tool": "...", "arguments": {...}, "step": N}` — a tool call started |
| `tool_end` | `{"tool": "...", "ok": true, "ms": 12, "result": "..."}` |
| `done` | final event, then `data: [DONE]` |

```bash
curl -N http://localhost:8080/api/stream \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"What time is it on this machine?"}]}'
```

## Built-in tools

Read-only, restricted to `allowed_roots`:

| tool | description |
| --- | --- |
| `get_current_datetime` | local date/time, timezone, weekday, unix epoch |
| `get_system_info` | hostname, OS, kernel, python, CPU, disk, memory |
| `list_directory` | entries of a directory with size and mtime |
| `read_text_file` | read a UTF-8 text file (binary files are refused) |

Plus whatever the MCP server exposes — with Exa, `web_search_exa` and `web_fetch_exa`.

## How it works

1. The browser posts the conversation to `/api/stream` (or `/api/chat`).
2. `MCPClient` performs the MCP handshake (`initialize`, `notifications/initialized`)
   and lists tools with `tools/list`, translating them to OpenAI tool schemas.
3. The agent loop calls `/chat/completions` with `stream: true`. Text fragments are
   forwarded to the browser; `tool_calls` are accumulated, executed, and appended as
   `tool` messages until the model answers without calling a tool.
4. The loop stops after `max_steps` rounds. Tool errors are returned to the model as
   text so it can retry or work around them.

## Authentication

Mell can require a shared token on every request. Set `auth_token` in `config.json`:

```json
"auth_token": "a-long-random-string"
```

- **Empty (default)** — no authentication; every route is open. Only sane on
  loopback or a network you fully trust.
- **Set** — every route except `/`, `/index.html`, `/api/health`, `/api/auth`
  and `/static/*` requires `Authorization: Bearer <token>` and answers `401`
  otherwise.

The page asks for the token once and keeps it in `localStorage`; the browser then
attaches the header to every `fetch`. There is no cookie, so nothing is sent
automatically from other origins. A wrong token is refused with `401`, the fifth
miss within a minute switches the client to `429` with `Retry-After`, and a
successful login clears the counter.

From the command line:

```bash
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8080/api/config
```

Changing `auth_token` through `POST /api/config` only accepts a non-empty value;
the current token is never echoed back to the browser (`auth_token_set: true` is
all the UI sees).

**Honest limit:** over plain `http://` on a LAN, anyone who can sniff the traffic
can read the header. The token stops a casual device on the network, not an
attacker in the path. For real protection use TLS (a reverse proxy) or a VPN.



## Security

- Without `auth_token`, every route is open. Bind to `127.0.0.1` or place Mell
  behind a reverse proxy with authentication before exposing it beyond a trusted
  machine.
- The API key is stored in plain text in `config.json` (`chmod 600` is recommended)
  and is never sent to the browser.
- Anyone who can reach `/api/chat` or `/api/stream` can spend your model quota and
  trigger web searches.
- `POST /api/config` can change the endpoint and model. Keep it private.
- Device tools are **read-only** and sandboxed to `allowed_roots`. Set
  `device_tools: false` to disable them entirely.

## Project layout

```
app.py                  entry point: Flask app, routes, SSE, self-test
requirements.txt        Flask
README.md
LICENSE
.gitignore
config.example.json    template configuration
templates/index.html   chat page
static/app.js          frontend: SSE reader, markdown rendering, trace, settings
static/style.css       dark/light theme, responsive layout
mell/
  __init__.py          package marker
  agent.py             agentic loop (stream tokens, run tools, feed results back)
  device_tools.py      read-only host tools + path sandbox
  mcp_client.py        minimal MCP client (JSON-RPC over HTTP/SSE)
  settings.py          config load/save, defaults, port resolution
config.json             local secrets (git-ignored, chmod 600)
```

## Troubleshooting

| symptom | cause | fix |
| --- | --- | --- |
| `OSError: [Errno 98] Address already in use` | port taken | run with `MELL_PORT=8092` |
| `model unreachable at ...` | wrong `base_url` or service down | check the URL; Ollama needs `ollama serve` |
| `model returned HTTP 429` | rate limit / free quota | wait, switch model, or use another endpoint |
| empty reply | reasoning consumed `max_tokens` | raise `max_tokens` |
| `MCP ... failed` | `mcp_url` unreachable | check network access to the MCP host |
| tool returns `path outside allowed roots` | path escaped `allowed_roots` | keep paths inside `~` or extend `allowed_roots` |

## License

MIT
