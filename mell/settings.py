"""Configuration handling for Mell."""

from __future__ import annotations

import json
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
def _default_config_path() -> Path:
    # In a source checkout keep config next to app.py. Once installed into
    # site-packages, put it under XDG so it is writable and out of the package.
    in_repo = (BASE_DIR / "app.py").exists()
    if in_repo:
        return BASE_DIR / "config.json"
    xdg = os.environ.get("XDG_CONFIG_HOME") or (Path.home() / ".config")
    return Path(xdg) / "mell" / "config.json"

CONFIG_PATH = Path(os.environ.get("MELL_CONFIG") or _default_config_path())

DEFAULT_SETTINGS = {
    "provider": "openai",
    "base_url": "https://api.openai.com/v1",
    "api_key": "",
    "auth_token": "",
    "model": "gpt-4o-mini",
    "mcp_url": "https://mcp.exa.ai/mcp",
    "system_prompt": (
        "You are Mell, a concise research assistant. Use web_search_exa to find "
        "pages and web_fetch_exa to read them. You can also inspect the machine "
        "you run on with the device tools (current date and time, system info, "
        "directory listings, text files). Those tools are read-only: never claim "
        "you created, changed or deleted anything. Answer in the user's language, "
        "keep it short, and mention the source URL when you searched the web."
    ),
    "max_steps": 6,
    "max_tokens": 3000,
    "context_window": 128000,
    "tool_choice": "auto",
    "llm_timeout": 180,
    "stream": True,
    "device_tools": True,
    "allowed_roots": ["~"],
    "host": "127.0.0.1",
    "port": 8080,
    "ui_language": "auto",
}

SECRET_KEYS = ("api_key", "auth_token")


def load() -> dict:
    """Read config.json merged over the defaults."""
    config = dict(DEFAULT_SETTINGS)
    if CONFIG_PATH.exists():
        try:
            config.update(json.loads(CONFIG_PATH.read_text(encoding="utf-8-sig")))
        except json.JSONDecodeError as exc:
            raise SystemExit("config.json is not valid JSON: %s" % exc)
    return config


def save(config: dict) -> None:
    """Persist the configuration with restrictive permissions."""
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(
        json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    try:
        CONFIG_PATH.chmod(0o600)
    except OSError:
        pass


def public(config: dict) -> dict:
    """Config that is safe to send to the browser: secrets never leave the server."""
    safe = dict(config)
    for key in SECRET_KEYS:
        safe[key] = ""
        safe[key + "_set"] = bool(config.get(key))
    return safe


def resolve_port(config: dict) -> int:
    """MELL_PORT wins over PORT, which wins over config.json, then 8080."""
    for name in ("MELL_PORT", "PORT"):
        value = os.environ.get(name)
        if value and value.isdigit():
            return int(value)
    return int(config.get("port") or 8080)


def resolve_host(config: dict) -> str:
    return os.environ.get("MELL_HOST") or config.get("host") or "0.0.0.0"
