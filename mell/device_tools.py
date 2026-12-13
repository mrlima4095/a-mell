"""Read-only tools that let the model inspect the host machine.

Nothing here writes, moves or deletes anything. Every path is resolved and
checked against the configured allow-list before it is touched.
"""

from __future__ import annotations

import datetime as dt
import os
import platform
import shutil
import socket
from pathlib import Path

MAX_READ_BYTES = 64 * 1024
MAX_ENTRIES = 200

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",)


def _roots(config: dict) -> list[Path]:
    roots = []
    for entry in config.get("allowed_roots") or ["~"]:
        try:
            roots.append(Path(entry).expanduser().resolve())
        except OSError:
            continue
    return roots


def _resolve(config: dict, raw: str | None) -> Path:
    """Resolve a user-supplied path and make sure it stays inside the allow-list."""
    candidate = Path(raw or "~").expanduser()
    if not candidate.is_absolute():
        candidate = _roots(config)[0] / candidate
    try:
        resolved = candidate.resolve()
    except OSError as exc:
        raise ValueError("cannot resolve path: %s" % exc) from None

    for root in _roots(config):
        if resolved == root or root in resolved.parents:
            return resolved
    allowed = ", ".join(str(r) for r in _roots(config)) or "(none configured)"
    raise ValueError(
        "path %s is outside the allowed roots (%s)" % (resolved, allowed)
    )


def current_datetime() -> str:
    """Local and UTC time of the machine running Mell."""
    now = dt.datetime.now().astimezone()
    utc = dt.datetime.now(dt.timezone.utc)
    lines = [
        "local: %s" % now.strftime("%Y-%m-%d %H:%M:%S %Z (UTC%z)"),
        "utc:   %s" % utc.strftime("%Y-%m-%d %H:%M:%S UTC"),
        "weekday: %s" % WEEKDAYS[now.weekday()],
        "iso: %s" % now.isoformat(timespec="seconds"),
        "unix: %d" % int(now.timestamp()),
        "timezone: %s" % (now.tzname() or "unknown"),
        "uptime: %s" % _uptime(),
    ]
    return "\n".join(lines)


def _uptime() -> str:
    try:
        with open("/proc/uptime", encoding="ascii") as handle:
            seconds = float(handle.read().split()[0])
    except (OSError, ValueError, IndexError):
        return "unknown"
    days, rest = divmod(int(seconds), 86400)
    hours, rest = divmod(rest, 3600)
    minutes = rest // 60
    return "%dd %dh %dm" % (days, hours, minutes)


def system_info(config: dict) -> str:
    """Operating system, hardware, disk and the process Mell runs as."""
    disk = shutil.disk_usage(_roots(config)[0] if _roots(config) else "/")
    memory = _memory()
    user = _current_user()
    lines = [
        "hostname: %s" % socket.gethostname(),
        "os: %s %s" % (platform.system(), platform.release()),
        "machine: %s" % platform.machine(),
        "python: %s" % platform.python_version(),
        "user: %s" % user,
        "cwd: %s" % os.getcwd(),
        "cpu cores: %s" % (os.cpu_count() or "unknown"),
        "disk (%s): %.1f GB free of %.1f GB"
        % (
            _roots(config)[0] if _roots(config) else "/",
            disk.free / 1e9,
            disk.total / 1e9,
        ),
    ]
    if memory:
        lines.append("memory: %.1f GB free of %.1f GB" % memory)
    return "\n".join(lines)


def _memory() -> tuple[float, float] | None:
    try:
        values = {}
        with open("/proc/meminfo", encoding="ascii") as handle:
            for line in handle:
                key, _, rest = line.partition(":")
                values[key] = float(rest.strip().split()[0]) / 1e6  # kB -> GB
        return values.get("MemAvailable", 0.0), values.get("MemTotal", 0.0)
    except (OSError, ValueError, IndexError):
        return None


def _current_user() -> str:
    try:
        return os.getlogin()
    except OSError:
        import getpass

        try:
            return getpass.getuser()
        except Exception:
            return "unknown"


def list_directory(config: dict, path: str | None = None) -> str:
    """List entries of a directory, showing type, size and modification time."""
    target = _resolve(config, path)
    if not target.is_dir():
        raise ValueError("%s is not a directory" % target)

    entries = []
    with os.scandir(target) as scan:
        for item in scan:
            try:
                stat = item.stat(follow_symlinks=False)
            except OSError:
                continue
            kind = "dir " if item.is_dir(follow_symlinks=False) else "file"
            if item.is_symlink():
                kind = "link"
            entries.append((item.name, kind, stat.st_size, stat.st_mtime))

    entries.sort(key=lambda row: (row[1] != "dir ", row[0].lower()))
    lines = ["%s (%d entries)" % (target, len(entries))]
    for name, kind, size, mtime in entries[:MAX_ENTRIES]:
        stamp = dt.datetime.fromtimestamp(mtime).strftime("%Y-%m-%d %H:%M")
        lines.append("%-4s %10s  %s  %s" % (kind, _size(size), stamp, name))
    if len(entries) > MAX_ENTRIES:
        lines.append("... %d more entries" % (len(entries) - MAX_ENTRIES))
    return "\n".join(lines)


def _size(value: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if value < 1024 or unit == "GB":
            return "%d %s" % (value, unit) if unit == "B" else "%.1f %s" % (value, unit)
        value /= 1024.0
    return "%d B" % value


def read_text_file(config: dict, path: str, max_bytes: int = MAX_READ_BYTES) -> str:
    """Read a UTF-8 text file. Binary and oversized files are refused."""
    target = _resolve(config, path)
    if not target.is_file():
        raise ValueError("%s is not a file" % target)

    limit = min(int(max_bytes or MAX_READ_BYTES), MAX_READ_BYTES)
    size = target.stat().st_size
    with open(target, "rb") as handle:
        chunk = handle.read(limit)
    if b"\x00" in chunk:
        raise ValueError("%s looks binary; refusing to read it" % target)
    try:
        text = chunk.decode("utf-8")
    except UnicodeDecodeError:
        text = chunk.decode("utf-8", "replace")

    header = "%s (%d bytes%s)" % (
        target,
        size,
        ", truncated to %d" % limit if size > limit else "",
    )
    return header + "\n---\n" + text


TOOLS: list[dict] = [
    {
        "type": "function",
        "function": {
            "name": "get_current_datetime",
            "description": (
                "Current local and UTC date and time, weekday, ISO timestamp, "
                "unix epoch, timezone name and machine uptime."
            ),
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_system_info",
            "description": (
                "Operating system, kernel, machine, Python version, current user, "
                "working directory, CPU count, memory and disk usage."
            ),
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_directory",
            "description": (
                "List the contents of a directory with type, size and modification "
                "time. Read-only. Paths are limited to the configured roots."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Directory to list. Defaults to the home directory.",
                    }
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_text_file",
            "description": (
                "Read a UTF-8 text file (max 64 KB, binary files refused). "
                "Read-only. Paths are limited to the configured roots."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File to read."},
                    "max_bytes": {
                        "type": "integer",
                        "description": "Optional byte limit, capped at 65536.",
                    },
                },
                "required": ["path"],
            },
        },
    },
]


HANDLERS = {
    "get_current_datetime": lambda config, args: current_datetime(),
    "get_system_info": lambda config, args: system_info(config),
    "list_directory": lambda config, args: list_directory(config, args.get("path")),
    "read_text_file": lambda config, args: read_text_file(
        config, args.get("path", ""), args.get("max_bytes")
    ),
}


def is_device_tool(name: str) -> bool:
    return name in HANDLERS


def call(config: dict, name: str, arguments: dict) -> str:
    handler = HANDLERS.get(name)
    if handler is None:
        raise ValueError("unknown device tool: %s" % name)
    return handler(config, arguments or {})
