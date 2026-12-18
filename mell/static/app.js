/* Mell - chat client with streaming answers */

const $ = (id) => document.getElementById(id);

const log = $("log");
const welcome = $("welcome");
const input = $("input");
const composer = $("composer");
const sendButton = $("send");
const statusDot = $("status-dot");
const themeToggle = $("theme-toggle");
const settingsDialog = $("settings-dialog");
const settingsStatus = $("settings-status");

/* -------------------------------------------------------------------- auth */

const TOKEN_KEY = "mell-token";
let authToken = localStorage.getItem(TOKEN_KEY) || "";

function setToken(token) {
  authToken = token || "";
  try {
    if (authToken) localStorage.setItem(TOKEN_KEY, authToken);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (_) {}
}

/* Every API call goes through here so the bearer token is attached once and
 * the 401 handling lives in a single place. */
async function apiFetch(path, options = {}) {
  const headers = Object.assign({}, options.headers);
  if (authToken) headers.Authorization = "Bearer " + authToken;
  const response = await fetch(path, Object.assign({}, options, { headers }));
  if (response.status === 401) {
    setToken("");
    showLogin(t("auth.expired"));
    throw new Error(t("auth.unauthorized"));
  }
  return response;
}

const history = [];
let controller = null;
let runId = null;
let streamingEnabled = true;
let contextWindow = 128000;
let maxTokens = 3000;
let settingsReady = false;
let measuredUsage = null;  // {prompt_tokens, completion_tokens, total_tokens} from the provider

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

/* ---------------------------------------------------------------- context */

const CTX_RING_LENGTH = 97.39;

function estimateTokens(text) {
  // Cheap heuristic: ~4 chars per token. Only used before the provider reports
  // real usage; once a response arrives we switch to measured numbers.
  return Math.ceil((text || "").length / 4);
}

function conversationTokens() {
  let total = 0;
  for (const msg of history) total += estimateTokens(msg.content) + 4;
  // System prompt and tool schemas occupy part of the window too.
  return total + 250;
}

function usedTokens() {
  // Prefer the provider-reported prompt size of the last request: it already
  // includes system prompt, tool schemas and full history.
  if (measuredUsage && measuredUsage.prompt_tokens > 0) return measuredUsage.prompt_tokens;
  return conversationTokens();
}

function refreshContext() {
  const used = usedTokens();
  const windowSize = contextWindow > 0 ? contextWindow : 128000;
  const pct = Math.min(100, (used / windowSize) * 100);

  const ring = $("ctx-ring-value");
  if (ring) {
    const offset = CTX_RING_LENGTH * (1 - pct / 100);
    ring.setAttribute("stroke-dashoffset", offset.toFixed(2));
    ring.classList.toggle("warn", pct >= 75 && pct < 90);
    ring.classList.toggle("danger", pct >= 90);
  }
  const pctLabel = Math.round(pct) + "%";
  const label = $("ctx-label");
  if (label) label.textContent = pctLabel;
  const big = $("ctx-big");
  if (big) big.textContent = pctLabel;

  const fmt = (n) => n.toLocaleString("en-US");
  $("ctx-window").textContent = fmt(windowSize) + " " + t("ctx.tokens");
  $("ctx-used").textContent = fmt(used) + " " + t("ctx.tokens");
  $("ctx-remaining").textContent = fmt(Math.max(0, windowSize - used)) + " " + t("ctx.tokens");
  $("ctx-bar-fill").style.width = pct.toFixed(1) + "%";
  $("ctx-bar-fill").classList.toggle("warn", pct >= 75 && pct < 90);
  $("ctx-bar-fill").classList.toggle("danger", pct >= 90);

  const hint = $("ctx-hint");
  if (!settingsReady) hint.textContent = t("ctx.loading");
  else if (history.length === 0 && !measuredUsage) hint.textContent = t("ctx.start");
  else if (pct >= 90) hint.textContent = t("ctx.limit");
  else if (measuredUsage) hint.textContent = t("ctx.measured");
  else hint.textContent = t("ctx.estimated");
}

function toggleContext(force) {
  const pop = $("ctx-pop");
  const button = $("ctx-button");
  const shouldOpen = force !== undefined ? force : pop.hidden;
  pop.hidden = !shouldOpen;
  button.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
  if (shouldOpen) refreshContext();
}

document.addEventListener("click", (event) => {
  const pop = $("ctx-pop");
  if (pop.hidden) return;
  if (event.target.closest("#ctx-pop") || event.target.closest("#ctx-button")) return;
  toggleContext(false);
});

$("ctx-button").addEventListener("click", () => toggleContext());
$("ctx-close").addEventListener("click", () => toggleContext(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") toggleContext(false);
});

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
    usage: measuredUsage || null,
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

$('export-md').addEventListener('click', exportMarkdown);
$('export-json').addEventListener('click', exportJSON);

/* ------------------------------------------------------------------ helpers */

function setStatus(state) {
  const map = { "": ["ready", "ready"], busy: ["busy", "thinking"], error: ["error", "error"] };
  const picked = map[state] || map[""];
  const badge = $("status-badge");
  if (badge) {
    badge.className = "badge ghost " + picked[0];
    badge.textContent = t("status." + picked[1]);
  }
}

/* The single composer button doubles as Stop while a run is in flight. */
function setBusy(busy) {
  sendButton.classList.toggle("busy", !!busy);
  sendButton.setAttribute("aria-label", busy ? t("composer.stop") : t("composer.send"));
}

function cancelRun() {
  if (runId) {
    apiFetch("/api/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run_id: runId }),
    }).catch(() => {});
  }
  if (controller) controller.abort();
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

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length &&
        /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      closeList();
      const split = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = split(line);
      const aligns = split(lines[i + 1]).map((c) => {
        const left = c.startsWith(":"), right = c.endsWith(":");
        if (left && right) return "center";
        if (right) return "right";
        if (left) return "left";
        return "";
      });
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        rows.push(split(lines[i]));
        i += 1;
      }
      i -= 1;
      const cell = (tag, value, idx) =>
        "<" + tag + (aligns[idx] ? ' style="text-align:' + aligns[idx] + '"' : "") + ">" + value + "</" + tag + ">";
      let table = '<div class="md-table-wrap"><table class="md-table"><thead><tr>' +
        head.map((c, idx) => cell("th", c, idx)).join("") + "</tr></thead><tbody>";
      for (const row of rows) {
        table += "<tr>" + head.map((_, idx) => cell("td", row[idx] || "", idx)).join("") + "</tr>";
      }
      table += "</tbody></table></div>";
      out.push(table);
      continue;
    }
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
  html = html.replace(/^(?!(?:<h\d|<ul|<ol|<li|<\/|<pre|<blockquote|<hr|<div|<table|@@CODEBLOCK|@@INLINE))(.*\S.*)$/gm,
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
  const needed = input.scrollHeight;
  const max = 200;
  input.style.height = Math.min(needed, max) + "px";
  // Only show a scrollbar once the text really overflows the max height.
  input.style.overflowY = needed > max ? "auto" : "hidden";
}

/* ------------------------------------------------------------------- tools */

/* Build a tool card inside a given trace container (which lives inside the
   assistant bubble, so the trace shows right below the answer). */
function toolCard(container, name, args) {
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
  meta.textContent = t("tool.running");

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
      meta.textContent = (ok ? t("tool.ok") : t("tool.failed")) + " \u00b7 " + ms + " ms";
      pre.textContent = result || t("tool.empty");
      scrollDown();
    },
  };
}

/* ------------------------------------------------------------------ stream */

/* ------------------------------------------------------- message actions */

function findBubble(index) {
  return Array.prototype.find.call(
    log.querySelectorAll(".msg"),
    (node) => Number(node.dataset.index) === index
  );
}

/* Copy, edit and regenerate controls, appended to every finished message. */
function actionBar(node, index, role) {
  const bar = document.createElement("div");
  bar.className = "msg-actions";

  const make = (act, key) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "msg-action";
    button.dataset.act = act;
    button.dataset.index = String(index);
    button.dataset.i18n = key;
    button.textContent = t(key);
    return button;
  };

  bar.append(make("copy", "msg.copy"));
  bar.append(make(role === "user" ? "edit" : "regen", role === "user" ? "msg.edit" : "msg.regen"));

  const body = node.querySelector(".answer-body");
  if (body && body.parentNode === node) body.insertAdjacentElement("afterend", bar);
  else node.appendChild(bar);
  return bar;
}

async function copyMessage(index) {
  const message = history[index];
  if (!message) return;
  try {
    await navigator.clipboard.writeText(message.content);
    showToast(t("msg.copied"));
  } catch (_) {
    // The clipboard API needs a secure context; fall back to a hidden textarea.
    const area = document.createElement("textarea");
    area.value = message.content;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
    area.remove();
    showToast(ok ? t("msg.copied") : t("msg.copyFailed"));
  }
}

/* Drop everything after `index` so the conversation can be replayed from it.
   Bubbles are removed by DOM position, so older error notices stay put. */
function removeAfter(index) {
  history.length = index + 1;
  const all = Array.from(log.querySelectorAll(".msg"));
  const anchor = all.findIndex((node) => Number(node.dataset.index) === index);
  const keep = anchor === -1 ? all.length : anchor + 1;
  all.slice(keep).forEach((node) => node.remove());
  measuredUsage = null;
  refreshContext();
}

function startEdit(index) {
  if (controller) return;
  const node = findBubble(index);
  const message = history[index];
  if (!node || !message || message.role !== "user") return;
  if (node.querySelector(".msg-edit")) return;

  node.classList.add("editing");
  node.textContent = "";

  const area = document.createElement("textarea");
  area.className = "msg-edit";
  area.value = message.content;
  area.rows = Math.min(8, Math.max(1, message.content.split("\n").length));
  node.appendChild(area);

  const bar = document.createElement("div");
  bar.className = "msg-edit-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "msg-action";
  cancel.dataset.i18n = "msg.editCancel";
  cancel.textContent = t("msg.editCancel");
  const save = document.createElement("button");
  save.type = "button";
  save.className = "msg-action primary";
  save.dataset.i18n = "msg.editSave";
  save.textContent = t("msg.editSave");
  bar.append(cancel, save);
  node.appendChild(bar);

  const restore = () => {
    node.classList.remove("editing");
    node.textContent = history[index].content;
    actionBar(node, index, "user");
  };

  cancel.addEventListener("click", restore);
  save.addEventListener("click", async () => {
    const value = area.value.trim();
    if (!value) return;
    history[index].content = value;
    node.classList.remove("editing");
    node.textContent = value;
    actionBar(node, index, "user");
    removeAfter(index);
    await runTurn();
  });

  area.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); restore(); }
    else if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); save.click(); }
  });

  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
}

async function regenerate(index) {
  if (controller) return;
  let start = index - 1;
  while (start >= 0 && history[start].role !== "user") start -= 1;
  if (start < 0) return;
  removeAfter(start);
  await runTurn();
}

log.addEventListener("click", (event) => {
  const button = event.target.closest(".msg-action");
  if (!button || button.classList.contains("primary")) return;
  const index = Number(button.dataset.index);
  if (Number.isNaN(index)) return;
  const act = button.dataset.act;
  if (act === "copy") copyMessage(index);
  else if (act === "edit") startEdit(index);
  else if (act === "regen") regenerate(index);
});

/* ------------------------------------------------------------------ stream */

async function send(text) {
  if (!text || controller) return;

  hideWelcome();
  const index = history.length;
  history.push({ role: "user", content: text });
  const node = bubble(text, "user");
  node.dataset.index = String(index);
  actionBar(node, index, "user");
  refreshContext();
  input.value = "";
  autoGrow();

  await runTurn();
}

/* Runs one assistant turn on top of a history that already ends with a user
   message. Used by the composer, by edit-and-resend and by regenerate. */
async function runTurn() {
  if (controller) return;
  refreshContext();

  controller = new AbortController();
  runId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now());
  setBusy(true);
  setStatus("busy");

  // One assistant bubble: text on top, tool trace underneath.
  const answer = bubble("", "assistant streaming");
  const body = document.createElement("div");
  body.className = "answer-body";
  answer.textContent = "";
  answer.appendChild(body);
  const traceBox = document.createElement("div");
  traceBox.className = "trace";
  answer.appendChild(traceBox);

  let reply = "";
  let failed = false;
  let stopped = false;
  let paintTimer = null;

  const finishAnswer = () => {
    answer.classList.remove("streaming");
    if (answer.dataset.index !== undefined) return;
    if (!reply.trim()) return;
    renderText(body, stopped ? reply + "\n\n" + t("error.stopped") : reply);
    const index = history.length;
    history.push({ role: "assistant", content: reply });
    answer.dataset.index = String(index);
    actionBar(answer, index, "assistant");
    refreshContext();
  };

  const paint = () => {
    paintTimer = null;
    renderText(body, reply);
    scrollDown();
  };
  const schedulePaint = () => {
    if (paintTimer === null) paintTimer = setTimeout(paint, 120);
  };

  try {
    const endpoint = streamingEnabled ? "/api/stream" : "/api/chat";
    const response = await apiFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history, run_id: runId }),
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
      renderText(body, reply);
      (data.trace || []).forEach((step) => {
        const card = toolCard(traceBox, step.tool, step.arguments);
        card.finish(step.ok, step.ms, step.result);
      });
      if (data.usage) {
        measuredUsage = data.usage;
        refreshContext();
      }
      finishAnswer();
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
        } catch (_) {
          continue;
        }

        if (event.type === "token") {
          reply += event.text;
          schedulePaint();
        } else if (event.type === "tool") {
          pendingTool = toolCard(traceBox, event.tool, event.arguments);
        } else if (event.type === "tool_end") {
          if (pendingTool) pendingTool.finish(event.ok, event.ms, event.result);
          pendingTool = null;
        } else if (event.type === "usage") {
          measuredUsage = {
            prompt_tokens: event.prompt_tokens,
            completion_tokens: event.completion_tokens,
            total_tokens: event.total_tokens,
          };
          refreshContext();
        } else if (event.type === "cancelled") {
          if (controller) controller.abort();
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
      bubble(t("error.empty"), "error");
      failed = true;
    } else {
      finishAnswer();
    }
  } catch (error) {
    answer.classList.remove("streaming");
    if (error.name === "AbortError") {
      if (reply.trim()) {
        stopped = true;
        finishAnswer();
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
    runId = null;
    setBusy(false);
    setStatus(failed ? "error" : "");
    input.focus();
  }
}

document.addEventListener("mell:lang", () => {
  refreshContext();
  if (controller) setBusy(true);
});

/* ------------------------------------------------------------------ wiring */

composer.addEventListener("submit", (event) => {
  event.preventDefault();
  if (controller) { cancelRun(); return; }
  send(input.value.trim());
});

input.addEventListener("input", autoGrow);
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    if (controller) return;  // Enter is ignored while generating
    composer.requestSubmit();
  }
});

$("clear-chat").addEventListener("click", () => {
  if (controller) controller.abort();
  history.length = 0;
  measuredUsage = null;
  refreshContext();
  location.reload();
});


document.querySelectorAll(".suggestions button").forEach((button) =>
  button.addEventListener("click", () => send(button.dataset.prompt))
);

/* ---------------------------------------------------------------- settings */

const FIELDS = ["provider", "base_url", "model", "api_key", "mcp_url", "max_steps", "max_tokens", "context_window"];

async function loadSettings() {
  const response = await apiFetch("/api/config");
  const config = await response.json();

  FIELDS.forEach((key) => {
    const field = $("f-" + key);
    if (field) field.value = config[key] ?? "";
  });
  $("f-api_key").placeholder = config.api_key_set ? t("settings.apiKeyStored") : t("settings.apiKeyNone");
  $("f-stream").checked = !!config.stream;
  $("f-device_tools").checked = !!config.device_tools;
  $("f-ui_language").value = config.ui_language || "auto";
  if ($("f-auth_token")) {
    $("f-auth_token").value = "";
    $("f-auth_token").placeholder = config.auth_token_set
      ? t("settings.tokenStored")
      : t("settings.tokenNone");
  }

  applyLang(config.ui_language || savedLang());
  streamingEnabled = config.stream !== false;
  if (Number(config.context_window) > 0) contextWindow = Number(config.context_window);
  if (Number(config.max_tokens) > 0) maxTokens = Number(config.max_tokens);
  settingsReady = true;
  refreshContext();
  return config;
}

/* --- toast ----------------------------------------------------------- */
let toastTimer = null;
function showToast(message) {
  const previous = document.querySelector(".toast");
  if (previous) previous.remove();
  clearTimeout(toastTimer);
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  toastTimer = setTimeout(() => {
    toast.classList.add("hiding");
    toast.addEventListener("animationend", () => toast.remove(), { once: true });
  }, 2500);
}

async function saveSettings() {
  const body = {};
  FIELDS.forEach((key) => {
    const field = $("f-" + key);
    if (field && field.value !== "") body[key] = field.value;
  });
  body.stream = $("f-stream").checked;
  body.device_tools = $("f-device_tools").checked;
  body.ui_language = $("f-ui_language").value;
  // An empty field keeps the current token: the browser never receives it back.
  if ($("f-auth_token") && $("f-auth_token").value !== "") {
    body.auth_token = $("f-auth_token").value;
  }

  settingsStatus.textContent = t("settings.saving");
  const response = await apiFetch("/api/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (data.ok) {
    await loadSettings();
    settingsStatus.textContent = "";
    settingsDialog.close();
    showToast(t("settings.savedToast"));
  } else {
    settingsStatus.textContent = t("settings.errorPrefix") + (data.error || t("settings.unknown"));
  }
}

$("open-settings").addEventListener("click", async () => {
  await loadSettings();
  settingsDialog.showModal();
});
$("close-settings").addEventListener("click", () => settingsDialog.close());
$("save-settings").addEventListener("click", saveSettings);

/* -------------------------------------------------------------------- boot */

applyLang(savedLang());

/* Login gate: /api/auth is public and tells us whether a token is configured. */
async function boot() {
  try {
    const state = await (await fetch("/api/auth")).json();
    if (!state.required) return;                    // auth disabled: straight in
    if (authToken) {
      const check = await fetch("/api/auth", {
        headers: { Authorization: "Bearer " + authToken },
      });
      if (check.ok) return;                         // stored token still valid
      setToken("");
    }
    showLogin(t("auth.prompt"));
  } catch (_) {
    /* server unreachable: the first API call will surface the real error */
  }
}

function showLogin(message) {
  const dialog = $("login-dialog");
  if (!dialog) return;
  const status = $("login-status");
  if (status) status.textContent = message || "";
  if (!dialog.open) dialog.showModal();
  const field = $("login-token");
  if (field) { field.value = ""; field.focus(); }
  document.body.classList.add("locked");
}

async function submitLogin(event) {
  if (event) event.preventDefault();
  const field = $("login-token");
  const status = $("login-status");
  const token = (field && field.value || "").trim();
  if (!token) { if (status) status.textContent = t("auth.empty"); return; }

  const response = await fetch("/api/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ token }),
  }).catch(() => null);

  if (response && response.ok) {
    setToken(token);
    $("login-dialog").close();
    document.body.classList.remove("locked");
    await loadSettings().catch(() => {});
    input.focus();
    return;
  }
  if (status) {
    const wait = response && response.status === 429
      ? " " + (response.headers.get("Retry-After") || "") + "s"
      : "";
    status.textContent = t("auth.invalid") + wait;
  }
}

const loginForm = $("login-form");
if (loginForm) loginForm.addEventListener("submit", submitLogin);
const loginButton = $("login-submit");
if (loginButton) loginButton.addEventListener("click", submitLogin);

boot().then(() => loadSettings().catch(() => {}));
input.focus();
