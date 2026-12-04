"""Minimal MCP client: JSON-RPC over HTTP with SSE replies."""

from __future__ import annotations

import json
import urllib.error
import urllib.request


class MCPError(RuntimeError):
    """Raised when the MCP server rejects a request or is unreachable."""


class MCPClient:
    """Speaks just enough MCP to list and call tools."""

    def __init__(self, url: str, timeout: int = 90):
        self.url = url
        self.timeout = timeout
        self.session_id: str | None = None
        self._next_id = 0

    # -- transport ---------------------------------------------------------

    def _post(self, payload: dict) -> dict:
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "User-Agent": "mell/2.0",
        }
        if self.session_id:
            headers["mcp-session-id"] = self.session_id

        request = urllib.request.Request(
            self.url, json.dumps(payload).encode("utf-8"), headers, method="POST"
        )
        try:
            response = urllib.request.urlopen(request, timeout=self.timeout)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            raise MCPError("MCP HTTP %s: %s" % (exc.code, detail)) from None
        except urllib.error.URLError as exc:
            raise MCPError("MCP unreachable at %s: %s" % (self.url, exc.reason)) from None

        self.session_id = response.headers.get("mcp-session-id") or self.session_id
        raw = response.read().decode("utf-8", "replace")
        for line in raw.splitlines():
            if line.startswith("data: "):
                return json.loads(line[6:])
        return json.loads(raw) if raw.strip() else {}

    # -- JSON-RPC ----------------------------------------------------------

    def request(self, method: str, params: dict | None = None) -> dict:
        self._next_id += 1
        payload = {
            "jsonrpc": "2.0",
            "id": self._next_id,
            "method": method,
            "params": params or {},
        }
        result = self._post(payload)
        if "error" in result:
            raise MCPError("MCP %s failed: %s" % (method, result["error"]))
        return result.get("result", {})

    # -- MCP surface -------------------------------------------------------

    def initialize(self) -> None:
        if self.session_id:
            return
        self.request(
            "initialize",
            {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "mell", "version": "2.0"},
            },
        )
        self._post({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def openai_tools(self) -> list[dict]:
        """Translate the MCP tool list into OpenAI function schemas."""
        tools = []
        for tool in self.request("tools/list").get("tools", []):
            tools.append(
                {
                    "type": "function",
                    "function": {
                        "name": tool["name"],
                        "description": tool.get("description", ""),
                        "parameters": tool.get("inputSchema")
                        or {"type": "object", "properties": {}},
                    },
                }
            )
        return tools

    def call_tool(self, name: str, arguments: dict) -> str:
        result = self.request("tools/call", {"name": name, "arguments": arguments})
        parts = [
            item.get("text", "")
            for item in result.get("content", [])
            if item.get("type") == "text"
        ]
        text = "\n".join(part for part in parts if part)
        if result.get("isError"):
            raise MCPError(text or "tool returned an error")
        return text or json.dumps(result, ensure_ascii=False)
