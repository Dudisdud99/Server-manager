let ws = null;
let intervaloAtivo = null;
let tokenSessao = localStorage.getItem("mc_painel_token") || "";
let usuarioLogado = null;
let navegacaoUsuario = null;
let modoPainelAtual = "minecraft";

const ehModoPopupTerminalUbuntu =
  new URLSearchParams(window.location.search).get("popup") === "terminal-ubuntu";

const _fetchOriginal = window.fetch;
window.fetch = async (url, options = {}) => {
  const opts = { ...options };
  opts.headers = new Headers(opts.headers || {});
  if (tokenSessao && !opts.headers.has("Authorization")) {
    opts.headers.set("Authorization", `Bearer ${tokenSessao}`);
  }
  const urlTexto = String(url);
  const servidorAtivo = localStorage.getItem("mc_servidor_ativo_id");
  const rotaMinecraft = /^\/api\/(?:servidor|chat|mods|arquivos|jogadores|config-servidor|backups|extras\/(?:modpack|tarefas|mapa))(?:\/|$)/.test(urlTexto);
  if (
    servidorAtivo &&
    rotaMinecraft &&
    !opts.headers.has("X-Server-ID")
  ) {
    opts.headers.set("X-Server-ID", servidorAtivo);
  }
  const resposta = await _fetchOriginal(url, opts);
  if (resposta.status === 401 && !urlTexto.includes("/api/auth/")) {
    encerrarSessaoLocal();
  }
  return resposta;
};

function encerrarSessaoLocal() {
  tokenSessao = "";
  usuarioLogado = null;
  navegacaoUsuario = null;
  window.__USUARIO_ATUAL__ = null;
  window.__NAVEGACAO__ = null;
  localStorage.removeItem("mc_painel_token");
  if (ws) { try { ws.close(); } catch (_) {} ws = null; }
  if (intervaloAtivo) { clearInterval(intervaloAtivo); intervaloAtivo = null; }
  mostrarTelaLogin(false);
}

function conectarMonitor() {
  const nav = navegacaoUsuario || {};
  if (!tokenSessao || !(nav.eh_admin || (nav.permissoes_sistema || []).includes("servidor-ubuntu"))) return;
  if (ws) { try { ws.close(); } catch (_) {} }

  const protocolo = window.location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${protocolo}//${window.location.host}/ws/monitor?token=${encodeURIComponent(tokenSessao)}`);

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.tipo === "hardware") {
      const hw = msg.payload;
      const ramEl = document.getElementById("ram-info");
      const discoEl = document.getElementById("disco-info");
      if (ramEl) ramEl.textContent = `${hw.ram_usada_mb} / ${hw.ram_total_mb} MB`;
      if (discoEl) discoEl.textContent = `${hw.disco_usado_gb} / ${hw.disco_total_gb} GB`;
    }
  };

  ws.onclose = () => {
    if (tokenSessao && (navegacaoUsuario?.eh_admin || (navegacaoUsuario?.permissoes_sistema || []).includes("servidor-ubuntu"))) {
      setTimeout(conectarMonitor, 3000);
    }
  };
}

function mostrarTelaLogin(precisaSetup) {
  document.getElementById("navegacao-global")?.classList.add("hidden");
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("hub-servidores-container")?.classList.add("hidden");
  document.getElementById("hub-tela-criar-servidor")?.classList.add("hidden");
  const overlay = document.getElementById("login-overlay");
  overlay.classList.remove("hidden");
  overlay.dataset.setup = precisaSetup ? "1" : "0";

  const titulo = document.getElementById("login-titulo");
  const subtitulo = document.getElementById("login-subtitulo");
  const btn = document.getElementById("login-btn-submit");

  if (precisaSetup) {
    titulo.textContent = "👑 Criar Conta Administrador";
    subtitulo.textContent = "Primeiro acesso: defina o usuário e a senha do administrador principal.";
    btn.textContent = "Criar Administrador e Entrar";
  } else {
    titulo.textContent = "🔐 Central do Servidor";
    subtitulo.textContent = "Faça login com seu usuário e senha para acessar o painel.";
    btn.textContent = "Entrar no Painel";
  }
}

async function submeterLogin(event) {
  event.preventDefault();
  const erroBox = document.getElementById("login-erro");
  erroBox.classList.add("hidden");

  const username = document.getElementById("login-username").value.trim();
  const password = document.getElementById("login-password").value;
  const ehSetup = document.getElementById("login-overlay").dataset.setup === "1";
  const endpoint = ehSetup ? "/api/auth/setup-inicial" : "/api/auth/login";

  const resp = await _fetchOriginal(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    erroBox.textContent = dados.detail || "Não foi possível autenticar.";
    erroBox.classList.remove("hidden");
    return;
  }

  tokenSessao = dados.token;
  usuarioLogado = dados.usuario;
  navegacaoUsuario = dados.navegacao;
  localStorage.setItem("mc_painel_token", tokenSessao);
  document.getElementById("login-password").value = "";
  iniciarSessaoAutenticada();
}

async function fazerLogout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  encerrarSessaoLocal();
}

function abrirUsuariosDireto() {
  selecionarModoPainel("ubuntu", true);
  abrirAba("usuarios-sistema");
}

function iniciarSessaoAutenticada() {
  document.getElementById("login-overlay").classList.add("hidden");
  const nav = navegacaoUsuario || {};
  window.__USUARIO_ATUAL__ = usuarioLogado;
  window.__NAVEGACAO__ = nav;
  const badgeTexto = `${nav.eh_admin ? "👑" : "👤"} ${usuarioLogado?.username || ""}`;

  document.getElementById("usuario-global-info").textContent = badgeTexto;
  document.getElementById("navegacao-global").classList.remove("hidden");
  document.getElementById("btn-modo-mc-global").classList.toggle("hidden", !nav.pode_minecraft);
  document.getElementById("btn-modo-ubuntu-global").classList.toggle("hidden", !nav.pode_ubuntu);

  document.getElementById("ubuntu-metricas-badge")?.classList.toggle(
    "hidden",
    !(nav.eh_admin || (nav.permissoes_sistema || []).includes("servidor-ubuntu"))
  );

  if (ehModoPopupTerminalUbuntu) {
    modoPainelAtual = "ubuntu";
    atualizarAmbienteAtivoGlobal();
    document.getElementById("app-shell").classList.remove("hidden");
    document.getElementById("sidebar-lateral")?.classList.add("hidden");
    const main = document.getElementById("conteudo-principal");
    main.className = "flex-1 w-full";
    renderizarAbaUbuntuTerminal(true);
    return;
  }

  if (nav.eh_admin || (nav.permissoes_sistema || []).includes("servidor-ubuntu")) {
    conectarMonitor();
  }

  if (nav.pode_minecraft) {
    selecionarModoPainel("minecraft");
  } else if (nav.pode_ubuntu) {
    selecionarModoPainel("ubuntu");
  } else {
    document.getElementById("app-shell").classList.remove("hidden");
    aplicarPermissoesNaInterface();
  }
}

function atualizarAmbienteAtivoGlobal() {
  const minecraft = modoPainelAtual === "minecraft";
  const btnMc = document.getElementById("btn-modo-mc-global");
  const btnUbuntu = document.getElementById("btn-modo-ubuntu-global");
  btnMc?.setAttribute("aria-pressed", String(minecraft));
  btnUbuntu?.setAttribute("aria-pressed", String(!minecraft));
}

function selecionarModoPainel(modo, ignorarHub = false) {
  const nav = navegacaoUsuario || {};
  if (modo === "minecraft" && !nav.pode_minecraft) return;
  if (modo === "ubuntu" && !nav.pode_ubuntu) return;
  modoPainelAtual = modo;
  atualizarAmbienteAtivoGlobal();
  if (modo === "minecraft" && !ignorarHub && !ehModoPopupTerminalUbuntu) {
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("hub-tela-criar-servidor")?.classList.add("hidden");
    if (typeof window.abrirHubServidores === "function") {
      window.abrirHubServidores();
      return;
    }
  }
  if (modo === "ubuntu") {
    document.getElementById("hub-servidores-container")?.classList.add("hidden");
    document.getElementById("hub-tela-criar-servidor")?.classList.add("hidden");
  }
  document.getElementById("app-shell").classList.remove("hidden");
  aplicarPermissoesNaInterface();
}

window.abrirPainelServidor = function () {
  selecionarModoPainel("minecraft", true);
};

function aplicarPermissoesNaInterface() {
  const nav = navegacaoUsuario || {};
  const abasPermitidas = new Set(modoPainelAtual === "ubuntu" ? (nav.abas_ubuntu || []) : (nav.abas_minecraft || []));
  const servidor = window.__SERVIDOR_ATIVO__;
  if (modoPainelAtual === "minecraft" && servidor) {
    const permissoesServidor = new Set(servidor.permissoes_usuario || []);
    const exige = {
      "visao-geral": ["visao-geral", "controlar-servidor"],
      terminal: ["terminal"],
      chat: ["chat"],
      mods: ["mods"],
      arquivos: ["arquivos"],
      config: ["config"],
      backups: ["backups"],
      "mapa-diorama": ["visao-geral"],
    };
    for (const [aba, permissoes] of Object.entries(exige)) {
      if (!permissoes.some((permissao) => permissoesServidor.has(permissao))) {
        abasPermitidas.delete(aba);
      }
    }
    if (!permissoesServidor.has("inventarios") && !permissoesServidor.has("gerenciar-jogadores")) {
      abasPermitidas.delete("jogadores");
    }
    if (!servidor.pode_gerenciar_usuarios) {
      abasPermitidas.delete("usuarios-servidor");
      abasPermitidas.delete("automacao");
    } else {
      abasPermitidas.add("usuarios-servidor");
    }
  }
  let primeiraAbaPermitida = null;

  document.querySelectorAll("#nav-abas .aba-btn").forEach((btn) => {
    const aba = btn.dataset.aba;
    const modoAba = btn.dataset.modo || "minecraft";

    if (
      modoAba === modoPainelAtual && abasPermitidas.has(aba)
    ) {
      btn.classList.remove("hidden");
      if (!primeiraAbaPermitida) primeiraAbaPermitida = aba;
    } else {
      btn.classList.add("hidden");
    }
  });

  if (primeiraAbaPermitida) {
    abrirAba(primeiraAbaPermitida);
  } else {
    document.getElementById("conteudo-principal").innerHTML = `
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-slate-400">
        Seu usuário não possui abas liberadas neste ambiente.
      </div>`;
  }
}

function abrirAba(aba) {
  const mainEl = document.getElementById("conteudo-principal");
  if (mainEl && aba !== "mapa-diorama") {
    mainEl.style.maxWidth = "";
    mainEl.style.padding = "";
  }

  document.querySelectorAll(".aba-btn").forEach((btn) => {
    const ehGlobalUsuarios = btn.dataset.aba === "usuarios-sistema";
    if (btn.dataset.aba === aba) {
      btn.classList.remove("bg-slate-800/60", "bg-slate-800/80", "text-slate-300", "text-amber-300");
      if (ehGlobalUsuarios) {
        btn.classList.add("bg-amber-600", "text-white");
      } else {
        btn.classList.add(modoPainelAtual === "ubuntu" ? "bg-green-600" : "bg-blue-600", "text-white");
      }
    } else {
      btn.classList.remove("bg-blue-600", "bg-green-600", "bg-amber-600", "text-white");
      if (ehGlobalUsuarios) {
        btn.classList.add("bg-slate-800/80", "text-amber-300");
      } else {
        btn.classList.add("bg-slate-800/60", "text-slate-300");
      }
    }
  });

  if (intervaloAtivo) {
    clearInterval(intervaloAtivo);
    intervaloAtivo = null;
  }

  const rotasAbas = {
    "visao-geral": () => { intervaloAtivo = renderizarAbaVisaoGeral(); },
    "terminal": () => { intervaloAtivo = renderizarAbaTerminal(); },
    "chat": () => { intervaloAtivo = renderizarAbaChat(); },
    "mods": () => renderizarAbaMods(),
    "arquivos": () => renderizarAbaArquivos(),
    "jogadores": () => renderizarAbaJogadores(),
    "config": () => renderizarAbaConfigServidor(),
    "backups": () => renderizarAbaBackups(),
    "mapa-diorama": () => renderizarAbaMapaDiorama(),
    "automacao": () => renderizarAbaAutomacaoExtras(),
    "usuarios-sistema": () => renderizarAbaUsuarios(),
    "usuarios-servidor": () => renderizarAbaUsuariosServidor(),
    "ubuntu-energia": () => renderizarAbaUbuntuEnergia(),
    "ubuntu-arquivos": () => renderizarAbaUbuntuArquivos(),
    "ubuntu-terminal": () => renderizarAbaUbuntuTerminal(false),
    "ubuntu-metricas": () => { intervaloAtivo = renderizarAbaUbuntuMetricas(); },
    "ubuntu-recursos": () => renderizarAbaUbuntuRecursos(),
    "ubuntu-codigo": () => renderizarAbaExportarCodigo(),
  };

  if (rotasAbas[aba]) rotasAbas[aba]();
}

async function inicializarAplicacao() {
  const resp = await fetch("/api/auth/estado");
  if (!resp.ok) {
    mostrarTelaLogin(false);
    return;
  }

  const estado = await resp.json();
  if (estado.precisa_setup) {
    mostrarTelaLogin(true);
    return;
  }
  if (!estado.autenticado) {
    mostrarTelaLogin(false);
    return;
  }

  usuarioLogado = estado.usuario;
  navegacaoUsuario = estado.navegacao;
  iniciarSessaoAutenticada();
}

inicializarAplicacao();
