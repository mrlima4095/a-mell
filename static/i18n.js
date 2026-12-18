/* Mell - front-end translations.
 *
 * Only UI chrome lives here: buttons, labels, hints, placeholders and the
 * status messages the client itself produces. Anything coming from the backend
 * (model output, tool names, tool results, error codes) stays untranslated.
 */

const MELL_STRINGS = {
  en: {
    "badge.device": "device \u00b7 read-only",
    "button.context.title": "Context usage",
    "button.theme.title": "Toggle theme",
    "button.new.title": "New conversation",
    "button.settings": "Settings",

    "welcome.title": "What can I look up?",
    "welcome.body":
      "I search the web through Exa and can read this machine \u2014 time, system info, " +
      "directories and text files. Read-only: I never change anything.",
    "suggest.datetime": "Current date and time",
    "suggest.datetime.prompt": "What is the current date and time here?",
    "suggest.datetime.desc": "Clock, timezone and epoch",
    "suggest.system": "System info",
    "suggest.system.prompt": "Describe this machine: OS, CPU, memory and disk.",
    "suggest.system.desc": "OS, CPU, memory and disk",
    "suggest.files": "List my files",
    "suggest.files.prompt": "List the files in my home directory.",
    "suggest.files.desc": "A quick look inside home",
    "suggest.python": "Latest Python release",
    "suggest.python.prompt": "Search the web for the latest Python release and cite the source.",
    "suggest.python.desc": "Search Exa and cite the source",

    "ctx.heading": "Context window",
    "ctx.close": "Close",
    "ctx.window": "Window",
    "ctx.used": "Used",
    "ctx.remaining": "Remaining",
    "ctx.tokens": "tokens",
    "ctx.exportMd": "Export Markdown",
    "ctx.exportJson": "Export JSON",
    "ctx.loading": "loading settings\u2026",
    "ctx.start": "Start a conversation to see usage grow.",
    "ctx.limit": "Close to the limit \u2014 consider starting a new chat.",
    "ctx.measured": "Measured from the provider (prompt_tokens of the last request).",
    "ctx.estimated": "Estimated from message length (~4 chars per token).",
    "status.ready": "ready",
    "status.thinking": "thinking",
    "status.error": "error",
    "ctx.eyebrow": "session",
    "welcome.eyebrow": "research agent",
    "auth.eyebrow": "private instance",
    "settings.eyebrow": "workspace",

    "composer.placeholder": "Ask anything\u2026",
    "composer.send": "Send",
    "composer.stop": "Stop generating",

    "tool.running": "running",
    "tool.ok": "ok",
    "tool.failed": "failed",
    "tool.empty": "(empty)",

    "settings.heading": "Settings",
    "settings.hint": "Saved to config.json on the server. The API key never leaves the backend.",
    "settings.provider": "Provider",
    "settings.baseUrl": "Base URL",
    "settings.model": "Model",
    "settings.apiKey": "API key",
    "settings.mcpUrl": "MCP URL",
    "settings.maxSteps": "Max steps",
    "settings.maxTokens": "Max tokens",
    "settings.contextWindow": "Context window (tokens)",
    "settings.stream": "Stream answers token by token",
    "settings.deviceTools": "Expose read-only device tools",
    "settings.language": "Language",
    "settings.providerOpenai": "openai-compatible",
    "settings.providerOllama": "ollama",
    "settings.langAuto": "Automatic (browser)",
    "settings.apiKeyStored": "a key is stored",
    "settings.apiKeyNone": "no key stored",
    "settings.close": "Close",
    "settings.save": "Save",
    "settings.saving": "saving\u2026",
    "settings.saved": "saved",
    "settings.savedToast": "Settings saved",
    "settings.errorPrefix": "error: ",
    "settings.accessToken": "Access token",
    "settings.tokenStored": "a token is set",
    "settings.tokenNone": "no token \u2014 open to anyone",
    "settings.unknown": "unknown",
    "auth.title": "Unlock Mell",
    "auth.body": "This instance requires an access token configured in config.json.",
    "auth.placeholder": "access token",
    "auth.submit": "Unlock",
    "auth.prompt": "Enter the access token to continue.",
    "auth.empty": "type the token first",
    "auth.invalid": "invalid token",
    "auth.expired": "session expired, enter the token again",
    "auth.unauthorized": "unauthorized",

    "msg.copy": "Copy",
    "msg.edit": "Edit",
    "msg.regen": "Regenerate",
    "msg.copied": "Copied to clipboard",
    "msg.copyFailed": "Could not copy",
    "msg.editSave": "Save & resend",
    "msg.editCancel": "Cancel",

    "error.empty": "empty reply from the model",
    "error.stopped": "(stopped)",
  },

  "pt-BR": {
    "badge.device": "device \u00b7 somente leitura",
    "button.context.title": "Uso do contexto",
    "button.theme.title": "Alternar tema",
    "button.new.title": "Nova conversa",
    "button.settings": "Configura\u00e7\u00f5es",

    "welcome.title": "O que posso procurar?",
    "welcome.body":
      "Eu pesquiso na web pelo Exa e consigo ler esta m\u00e1quina \u2014 hora, informa\u00e7\u00f5es do " +
      "sistema, diret\u00f3rios e arquivos de texto. Somente leitura: nunca altero nada.",
    "suggest.datetime": "Data e hora atuais",
    "suggest.datetime.prompt": "Qual \u00e9 a data e a hora atuais aqui?",
    "suggest.datetime.desc": "Rel\u00f3gio, fuso e epoch",
    "suggest.system": "Informa\u00e7\u00f5es do sistema",
    "suggest.system.prompt": "Descreva esta m\u00e1quina: sistema, CPU, mem\u00f3ria e disco.",
    "suggest.system.desc": "Sistema, CPU, mem\u00f3ria e disco",
    "suggest.files": "Listar meus arquivos",
    "suggest.files.prompt": "Liste os arquivos do meu diret\u00f3rio home.",
    "suggest.files.desc": "Um olhar r\u00e1pido na sua home",
    "suggest.python": "\u00daltima vers\u00e3o do Python",
    "suggest.python.prompt": "Pesquise na web a vers\u00e3o mais recente do Python e cite a fonte.",
    "suggest.python.desc": "Pesquise no Exa e cite a fonte",

    "ctx.heading": "Janela de contexto",
    "ctx.close": "Fechar",
    "ctx.window": "Janela",
    "ctx.used": "Usado",
    "ctx.remaining": "Restante",
    "ctx.tokens": "tokens",
    "ctx.exportMd": "Exportar Markdown",
    "ctx.exportJson": "Exportar JSON",
    "ctx.loading": "carregando configura\u00e7\u00f5es\u2026",
    "ctx.start": "Comece uma conversa para ver o uso crescer.",
    "ctx.limit": "Perto do limite \u2014 considere iniciar uma nova conversa.",
    "ctx.measured": "Medido pelo provedor (prompt_tokens da \u00faltima requisi\u00e7\u00e3o).",
    "ctx.estimated": "Estimado pelo tamanho das mensagens (~4 caracteres por token).",
    "status.ready": "pronto",
    "status.thinking": "pensando",
    "status.error": "erro",
    "ctx.eyebrow": "sessão",
    "welcome.eyebrow": "agente de pesquisa",
    "auth.eyebrow": "instância privada",
    "settings.eyebrow": "espaço de trabalho",

    "composer.placeholder": "Pergunte qualquer coisa\u2026",
    "composer.send": "Enviar",
    "composer.stop": "Parar gera\u00e7\u00e3o",

    "tool.running": "executando",
    "tool.ok": "ok",
    "tool.failed": "falhou",
    "tool.empty": "(vazio)",

    "settings.heading": "Configura\u00e7\u00f5es",
    "settings.hint": "Salvo em config.json no servidor. A chave da API nunca sai do backend.",
    "settings.provider": "Provedor",
    "settings.baseUrl": "URL base",
    "settings.model": "Modelo",
    "settings.apiKey": "Chave da API",
    "settings.mcpUrl": "URL do MCP",
    "settings.maxSteps": "M\u00e1x. de passos",
    "settings.maxTokens": "M\u00e1x. de tokens",
    "settings.contextWindow": "Janela de contexto (tokens)",
    "settings.stream": "Enviar respostas token a token",
    "settings.deviceTools": "Expor ferramentas de leitura do device",
    "settings.language": "Idioma",
    "settings.providerOpenai": "openai-compatible",
    "settings.providerOllama": "ollama",
    "settings.langAuto": "Autom\u00e1tico (navegador)",
    "settings.apiKeyStored": "h\u00e1 uma chave salva",
    "settings.apiKeyNone": "nenhuma chave salva",
    "settings.close": "Fechar",
    "settings.save": "Salvar",
    "settings.saving": "salvando\u2026",
    "settings.saved": "salvo",
    "settings.savedToast": "Configura\u00e7\u00f5es salvas",
    "settings.errorPrefix": "erro: ",
    "settings.accessToken": "Token de acesso",
    "settings.tokenStored": "um token est\u00e1 definido",
    "settings.tokenNone": "sem token \u2014 aberto para todos",
    "settings.unknown": "desconhecido",
    "auth.title": "Desbloquear a Mell",
    "auth.body": "Esta inst\u00e2ncia exige um token de acesso definido no config.json.",
    "auth.placeholder": "token de acesso",
    "auth.submit": "Desbloquear",
    "auth.prompt": "Digite o token de acesso para continuar.",
    "auth.empty": "digite o token primeiro",
    "auth.invalid": "token inv\u00e1lido",
    "auth.expired": "sess\u00e3o expirada, digite o token de novo",
    "auth.unauthorized": "n\u00e3o autorizado",

    "msg.copy": "Copiar",
    "msg.edit": "Editar",
    "msg.regen": "Regenerar",
    "msg.copied": "Copiado para a \u00e1rea de transfer\u00eancia",
    "msg.copyFailed": "N\u00e3o foi poss\u00edvel copiar",
    "msg.editSave": "Salvar e reenviar",
    "msg.editCancel": "Cancelar",

    "error.empty": "resposta vazia do modelo",
    "error.stopped": "(interrompido)",
  },
};

const MELL_LANG_KEY = "mell-lang";
let CURRENT_LANG = "en";

function savedLang() {
  try {
    return localStorage.getItem(MELL_LANG_KEY) || "auto";
  } catch (_) {
    return "auto";
  }
}

function detectLang() {
  const nav = (navigator.language || navigator.userLanguage || "en").toLowerCase();
  if (nav.startsWith("pt")) return "pt-BR";
  return "en";
}

function resolveLang(preference) {
  if (preference && preference !== "auto" && MELL_STRINGS[preference]) return preference;
  return detectLang();
}

/* Look up a UI string. `vars` replaces {placeholders}. */
function t(key, vars) {
  const table = MELL_STRINGS[CURRENT_LANG] || MELL_STRINGS.en;
  let text = table[key];
  if (text === undefined) text = MELL_STRINGS.en[key];
  if (text === undefined) return key;
  if (vars) {
    for (const name of Object.keys(vars)) {
      text = text.replace(new RegExp("\\{" + name + "\\}", "g"), vars[name]);
    }
  }
  return text;
}

/* Apply a language preference ("auto", "en" or "pt-BR") to the whole page. */
function applyLang(preference) {
  CURRENT_LANG = resolveLang(preference);
  try {
    localStorage.setItem(MELL_LANG_KEY, preference || "auto");
  } catch (_) {}
  document.documentElement.lang = CURRENT_LANG;

  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = t(node.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    node.placeholder = t(node.dataset.i18nPlaceholder);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((node) => {
    node.title = t(node.dataset.i18nTitle);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
    node.setAttribute("aria-label", t(node.dataset.i18nAria));
  });
  document.querySelectorAll("[data-i18n-prompt]").forEach((node) => {
    node.dataset.prompt = t(node.dataset.i18nPrompt);
  });

  document.dispatchEvent(new CustomEvent("mell:lang", { detail: CURRENT_LANG }));
  return CURRENT_LANG;
}
