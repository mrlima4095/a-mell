/* Mell - chat client with streaming answers */

const $ = (id) => document.getElementById(id);

const log = $("log");
const welcome = $("welcome");
const input = $("input");
const composer = $("composer");
const sendButton = $("send");
const stopButton = $("stop");
const statusDot = $("status-dot");
const themeToggle = $("theme-toggle");
const settingsDialog = $("settings-dialog");
const settingsStatus = $("settings-status");

const history = [];
let controller = null;
let streamingEnabled = true;

/* ------------------------------------------------------------------ theme */

const THEME_KEY = "mell-theme";
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
}
applyTheme(localStorage.getItem(THEME_KEY) || "dark");
themeToggle.addEventListener("click", () =>
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")
);

/* ------------------------------------------------------------------ export */

function escapeMarkdown(text) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\*/g, "\\*")
    .replace(/_/g, "\\_")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/#/g, "\\#")
    .replace(/\|/g, "\\|");
}

function exportMarkdown() {
  if (!history.length) return;
  const lines = ["# Mell Conversation Export", "", `Exported: ${new Date().toISOString()}`, ""];
  for (const msg of history) {
    const role = msg.role === "user" ? "**You**" : "**Mell**";
    lines.push(`${role}: ${escapeMarkdown(msg.content)}`);
    lines.push("");
  }
  download(lines.join("\n"), "mell-conversation.md", "text/markdown");
}

function exportJSON() {
  if (!history.length) return;
  const payload = {
    exported_at: new Date().toISOString(),
    model: $("model-badge")?.textContent || "unknown",
    messages: history.map((m) => ({ role: m.role, content: m.content })),
  };
  download(JSON.stringify(payload, null, 2), "mell-conversation.json", "application/json");
}

function download(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ helpers */

function setStatus(state) {
  statusDot.className = "pulse" + (state ? " " + state : "");
}

function scrollDown() {
  log.scrollTop = log.scrollHeight;
}

function hideWelcome() {
  if (welcome && welcome.parentNode) welcome.remove();
}

function bubble(text, kind) {
  hideWelcome();
  const node = document.createElement("div");
  node.className = "msg " + kind;
  node.textContent = text;
  log.appendChild(node);
  scrollDown();
  return node;
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderMarkdown(text) {
  const blocks = [];
  let src = text.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const token = "@@CODEBLOCK" + blocks.length + "@@";
    blocks.push('<pre class="md-pre"><code>' + escapeHtml(code.replace(/\n$/, "")) + "</code></pre>");
    return token;
  });

  src = escapeHtml(src);

  const inline = [];
  src = src.replace(/`([^`]+)`/g, (_, code) => {
    const token = "@@INLINE" + inline.length + "@@";
    inline.push('<code class="md-code">' + code + "</code>");
    return token;
  });

  src = src.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  src = src.replace(/(^|[\s(])(https?:\/\/[^\s<>"')]+)/g,
    '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');

  src = src.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  src = src.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  src = src.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  src = src.replace(/(^|[^_])_([^_\n]+)_/g, "$1<em>$2</em>");

  const lines = src.split("\n");
  const out = [];
  let listType = null;
  const closeList = () => {
    if (listType) {
      out.push(listType === "ul" ? "</ul>" : "</ol>");
      listType = null;
    }
  };

  for (const line of lines) {
    if (/^@@(CODEBLOCK|INLINE)\d+@@$/.test(line.trim())) {
      closeList();
      out.push(line);
      continue;
    }
    if (/^\s*$/.test(line)) {
      closeList();
      out.push("");
      continue;
    }
    let m;
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      closeList();
      const level = m[1].length;
      out.push("<h" + level + ' class="md-h">' + m[2] + "</h" + level + ">");
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1\s*$/.test(line)) {
      closeList();
      out.push("<hr>");
      continue;
    }
    if ((m = line.match(/^&gt;\s?(.*)$/))) {
      closeList();
      out.push('<blockquote class="md-quote">' + m[1] + "</blockquote>");
      continue;
    }
    if ((m = line.match(/^\s*[-*+]\s+(.*)$/))) {
      if (listType !== "ul") {
        closeList();
        out.push("<ul>");
        listType = "ul";
      }
      out.push("<li>" + m[1] + "</li>");
      continue;
    }
    if ((m = line.match(/^\s*\d+\.\s+(.*)$/))) {
      if (listType !== "ol") {
        closeList();
        out.push("<ol>");
        listType = "ol";
      }
      out.push("<li>" + m[1] + "</li>");
      continue;
    }
    closeList();
    out.push(line);
  }
  closeList();

  let html = out.join("\n");
  html = html.replace(/^(?!(?:<h\d|<ul|<ol|<li|<\/|<pre|<blockquote|<hr|@@CODEBLOCK|@@INLINE))(.*\S.*)$/gm,
    '<p class="md-p">$1</p>');

  html = html.replace(/@@CODEBLOCK(\d+)@@/g, (_, i) => blocks[Number(i)]);
  html = html.replace(/@@INLINE(\d+)@@/g, (_, i) => inline[Number(i)]);
  return html;
}

function renderText(node, text) {
  node.classList.add("markdown");
  node.innerHTML = renderMarkdown(text);
}

function autoGrow() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 200) + "px";
}

/* ------------------------------------------------------------------- tools */

function toolCard(name, args) {
  hideWelcome();
  let container = document.querySelector(".trace.current");
  if (!container) {
    container = document.createElement("div");
    container.className = "trace current";
    log.appendChild(container);
  }

  const details = document.createElement("details");
  details.className = "tool running";

  const summary = document.createElement("summary");
  const spinner = document.createElement("span");
  spinner.className = "spinner";
  const label = document.createElement("span");
  label.className = "name";
  label.textContent = name;
  const argsLabel = document.createElement("span");
  argsLabel.className = "args";
  argsLabel.textContent = JSON.stringify(args || {});
  const meta = document.createElement("span");
  meta.className = "meta";
  meta.textContent = "running";

  summary.append(spinner, label, argsLabel, meta);
  const pre = document.createElement("pre");
  details.append(summary, pre);
  container.appendChild(details);
  scrollDown();

  return {
    finish(ok, ms, result) {
      details.classList.remove("running");
      spinner.remove();
      meta.className = "meta " + (ok ? "ok" : "fail");
      meta.textContent = (ok ? "ok" : "failed") + " \u00b7 " + ms + " ms";
      pre.textContent = result || "(empty)";
      scrollDown();
    },
  };
}

function closeTrace() {
  const current = document.querySelector(".trace.current");
  if (current) current.classList.remove("current");
}

/* ------------------------------------------------------------------ stream */

async function send(text) {
  if (!text || controller) return;

  hideWelcome();
  bubble(text, "user");
  history.push({ role: "user", content: text });
  input.value = "";
  autoGrow();

  controller = new AbortController();
  sendButton.disabled = true;
  stopButton.hidden = false;
  setStatus("busy");
  closeTrace();

  const answer = bubble("", "assistant streaming");
  let reply = "";
  let failed = false;
  let paintTimer = null;
  const paint = () => {
    paintTimer = null;
    renderText(answer, reply);
    scrollDown();
  };
  const schedulePaint = () => {
    if (paintTimer === null) paintTimer = setTimeout(paint, 120);
  };

  try {
    const endpoint = streamingEnabled ? "/api/stream" : "/api/chat";
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "HTTP " + response.status);
    }

    if (!streamingEnabled) {
      const data = await response.json();
      answer.classList.remove("streaming");
      reply = data.reply || "";
      renderText(answer, reply);
      (data.trace || []).forEach((step) => {
        const card = toolCard(step.tool, step.arguments);
        card.finish(step.ok, step.ms, step.result);
        closeTrace();
      });
      if (reply) history.push({ role: "assistant", content: reply });
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let pendingTool = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let split;
      while ((split = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, split).trim();
        buffer = buffer.slice(split + 2);
        if (!frame || frame.startsWith(":") || frame.startsWith("retry:")) continue;
        const line = frame.split("\n").find((row) => row.startsWith("data:"));
        if (!line) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;

        let event;
        try {
          event = JSON.parse(payload);
        } catch {
          continue;
        }

        if (event.type === "token") {
          reply += event.text;
          schedulePaint();
        } else if (event.type === "tool") {
          pendingTool = toolCard(event.tool, event.arguments);
        } else if (event.type === "tool_end") {
          if (pendingTool) pendingTool.finish(event.ok, event.ms, event.result);
          pendingTool = null;
        } else if (event.type === "error") {
          failed = true;
          answer.classList.remove("streaming");
          if (!reply.trim()) answer.remove();
          bubble(event.error, "error");
        }
      }
    }

    answer.classList.remove("streaming");
    if (paintTimer !== null) { clearTimeout(paintTimer); paintTimer = null; }
    if (!reply.trim() && !failed) {
      answer.remove();
      bubble("empty reply from the model", "error");
      failed = true;
    } else if (reply.trim()) {
      renderText(answer, reply);
      history.push({ role: "assistant", content: reply });
    }
  } catch (error) {
    answer.classList.remove("streaming");
    if (error.name === "AbortError") {
      if (reply.trim()) {
        renderText(answer, reply + "\n\n(stopped)");
        history.push({ role: "assistant", content: reply });
      } else {
        answer.remove();
      }
    } else {
      answer.remove();
      bubble(String(error.message || error), "error");
      failed = true;
    }
  } finally {
    controller = null;
    sendButton.disabled = false;
    stopButton.hidden = true;
    setStatus(failed ? "error" : "");
    closeTrace();
    input.focus();
  }
}

/* ------------------------------------------------------------------ wiring */

composer.addEventListener("submit", (event) => {
  event.preventDefault();
  send(input.value.trim());
});

input.addEventListener("input", autoGrow);
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

stopButton.addEventListener("click", () => {
  if (controller) controller.abort();
});

$("clear-chat").addEventListener("click", () => {
  if (controller) controller.abort();
  history.length = 0;
  location.reload();
});

$("export-md").addEventListener("click", exportMarkdown);
$("export-json").addEventListener("click", exportJSON);

document.querySelectorAll(".suggestions button").forEach((button) =>
  button.addEventListener("click", () => send(button.dataset.prompt))
);

/* ---------------------------------------------------------------- settings */

const FIELDS = ["provider", "base_url", "model", "api_key", "mcp_url", "max_steps", "max_tokens"];

async function loadSettings() {
  const response = await fetch("/api/config");
  const config = await response.json();

  FIELDS.forEach((key) => {
    const field = $("f-" + key);
    if (field) field.value = config[key] ?? "";
  });
  $("f-api_key").placeholder = config.api_key_set ? "a key is stored" : "no key stored";
  $("f-stream").checked = !!config.stream;
  $("f-device_tools").checked = !!config.device_tools;

  streamingEnabled = config.stream !== false;
  return config;
}

async function saveSettings() {
  const body = {};
  FIELDS.forEach((key) => {
    const field = $("f-" + key);
    if (field && field.value !== "") body[key] = field.value;
  });
  body.stream = $("f-stream").checked;
  body.device_tools = $("f-device_tools").checked;

  settingsStatus.textContent = "saving...";
  const response = await fetch("/api/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (data.ok) {
    await loadSettings();
    settingsStatus.textContent = "saved";
    setTimeout(() => (settingsStatus.textContent = ""), 2500);
  } else {
    settingsStatus.textContent = "error: " + (data.error || "unknown");
  }
}

$("open-settings").addEventListener("click", async () => {
  await loadSettings();
  settingsDialog.showModal();
});
$("close-settings").addEventListener("click", () => settingsDialog.close());
$("save-settings").addEventListener("click", saveSettings);

/* -------------------------------------------------------------------- boot */

loadSettings().catch(() => {});
input.focus();
