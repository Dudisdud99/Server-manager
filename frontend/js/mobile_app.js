let tokenSessao = localStorage.getItem("mc_painel_token") || "";
let usuarioLogado = null;
let navegacaoUsuario = null;
let ws = null;
let intervaloAtivo = null;
let modoMobileAtual = "minecraft";
let abaMobileAtual = "";
let abaHubMobileAtual = "compartilhados";

let mobCaminhoUbuntu = "";
let mobCaminhoPaiUbuntu = "";
let mobTerminalXterm = null;
let mobWsTerminal = null;

const _fetchOrigMobile = window.fetch;
window.fetch = async (url, options = {}) => {
  const opts = { ...options };
  opts.headers = new Headers(opts.headers || {});
  if (tokenSessao && !opts.headers.has("Authorization")) {
    opts.headers.set("Authorization", `Bearer ${tokenSessao}`);
  }
  const urlTexto = String(url);
  const rotaMinecraft = /^\/api\/(?:servidor|chat|mods|arquivos|jogadores|config-servidor|backups|extras\/(?:modpack|tarefas|mapa))(?:\/|$)/.test(urlTexto);
  const servidorAtivo = localStorage.getItem("mc_servidor_ativo_id");
  if (servidorAtivo && rotaMinecraft && !opts.headers.has("X-Server-ID")) {
    opts.headers.set("X-Server-ID", servidorAtivo);
  }
  const resp = await _fetchOrigMobile(url, opts);
  if (resp.status === 401 && !urlTexto.includes("/api/auth/")) {
    encerrarSessaoMobile();
  }
  return resp;
};

function encerrarSessaoMobile() {
  tokenSessao = "";
  usuarioLogado = null;
  navegacaoUsuario = null;
  localStorage.removeItem("mc_servidor_ativo_id");
  localStorage.removeItem("mc_painel_token");
  if (ws) { try { ws.close(); } catch (_) {} ws = null; }
  if (intervaloAtivo) { clearInterval(intervaloAtivo); intervaloAtivo = null; }
  mostrarLoginMobile(false);
}

function conectarMonitorMobile() {
  const nav = navegacaoUsuario || {};
  if (!tokenSessao || !(nav.eh_admin || (nav.permissoes_sistema || []).includes("servidor-ubuntu"))) return;
  if (ws) { try { ws.close(); } catch (_) {} }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${window.location.host}/ws/monitor?token=${encodeURIComponent(tokenSessao)}`);

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.tipo === "hardware") {
      const hw = msg.payload;
      const ramEl = document.getElementById("ram-info");
      const discEl = document.getElementById("disco-info");
      if (ramEl) ramEl.textContent = `${hw.ram_usada_mb}/${hw.ram_total_mb}MB`;
      if (discEl) discEl.textContent = `${hw.disco_usado_gb}/${hw.disco_total_gb}GB`;
    }
  };

  ws.onclose = () => {
    if (tokenSessao && (navegacaoUsuario?.eh_admin || (navegacaoUsuario?.permissoes_sistema || []).includes("servidor-ubuntu"))) {
      setTimeout(conectarMonitorMobile, 3000);
    }
  };
}

function mostrarLoginMobile(precisaSetup) {
  document.getElementById("mob-seletor-modo").classList.add("hidden");
  document.getElementById("mob-app-shell").classList.add("hidden");
  const overlay = document.getElementById("mob-login-overlay");
  overlay.classList.remove("hidden");
  overlay.dataset.setup = precisaSetup ? "1" : "0";

  document.getElementById("mob-login-titulo").textContent = precisaSetup
    ? "👑 Criar Conta Admin"
    : "📱 Central Mobile";
  document.getElementById("mob-login-subtitulo").textContent = precisaSetup
    ? "Configure o administrador principal do servidor."
    : "Faça login com seu usuário e senha.";
  document.getElementById("mob-login-btn").textContent = precisaSetup
    ? "Criar Admin e Entrar"
    : "Entrar";
}

async function submeterLoginMobile(e) {
  e.preventDefault();
  const erroBox = document.getElementById("mob-login-erro");
  erroBox.classList.add("hidden");

  const username = document.getElementById("mob-login-user").value.trim();
  const password = document.getElementById("mob-login-pass").value;
  const ehSetup = document.getElementById("mob-login-overlay").dataset.setup === "1";
  const endpoint = ehSetup ? "/api/auth/setup-inicial" : "/api/auth/login";

  const resp = await _fetchOrigMobile(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });

  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    erroBox.textContent = dados.detail || "Falha no login.";
    erroBox.classList.remove("hidden");
    return;
  }

  tokenSessao = dados.token;
  usuarioLogado = dados.usuario;
  navegacaoUsuario = dados.navegacao;
  localStorage.setItem("mc_painel_token", tokenSessao);
  document.getElementById("mob-login-pass").value = "";
  iniciarSessaoAutenticadaMobile();
}

async function fazerLogoutMobile() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  encerrarSessaoMobile();
}

function iniciarSessaoAutenticadaMobile() {
  document.getElementById("mob-login-overlay").classList.add("hidden");
  const nav = navegacaoUsuario || {};
  window.__USUARIO_ATUAL__ = usuarioLogado;
  window.__NAVEGACAO__ = nav;

  document.getElementById("mob-seletor-user").textContent = `${nav.eh_admin ? "👑" : "👤"} ${usuarioLogado?.username || ""}`;
  document.getElementById("ubuntu-metricas-badge")?.classList.toggle(
    "hidden",
    !(nav.eh_admin || (nav.permissoes_sistema || []).includes("servidor-ubuntu"))
  );
  if (nav.eh_admin || (nav.permissoes_sistema || []).includes("servidor-ubuntu")) {
    conectarMonitorMobile();
  }

  if (nav.pode_ubuntu && nav.pode_minecraft) {
    document.getElementById("mob-app-shell").classList.add("hidden");
    document.getElementById("mob-seletor-modo").classList.remove("hidden");
  } else if (nav.pode_ubuntu) {
    selecionarModoMobile("ubuntu");
  } else {
    selecionarModoMobile("minecraft");
  }
}

function alternarRapidoModoMobile() {
  selecionarModoMobile(modoMobileAtual === "minecraft" ? "ubuntu" : "minecraft");
}

function selecionarModoMobile(modo, ignorarHub = false) {
  modoMobileAtual = modo;
  if (modo === "minecraft" && !ignorarHub && !localStorage.getItem("mc_servidor_ativo_id")) {
    abrirHubMobile();
    return;
  }
  document.getElementById("mob-seletor-modo").classList.add("hidden");
  document.getElementById("mob-hub-servidores").classList.add("hidden");
  document.getElementById("mob-app-shell").classList.remove("hidden");

  const nav = navegacaoUsuario || {};
  const btnTrocar = document.getElementById("mob-btn-trocar-modo");
  const tituloTopo = document.getElementById("mob-titulo-topo");

  if (!(nav.pode_ubuntu && nav.pode_minecraft)) {
    btnTrocar.classList.add("hidden");
  } else {
    btnTrocar.classList.remove("hidden");
    btnTrocar.textContent = modo === "minecraft" ? "⇄ Ubuntu" : "⇄ Minecraft";
    btnTrocar.className = modo === "minecraft"
      ? "px-2.5 py-1.5 rounded-lg bg-green-900 border border-green-600 text-xs font-bold text-green-300"
      : "px-2.5 py-1.5 rounded-lg bg-blue-900 border border-blue-600 text-xs font-bold text-blue-300";
  }

  tituloTopo.textContent = modo === "minecraft"
    ? `🎮 ${window.__SERVIDOR_ATIVO__?.nome || "Servidores Minecraft"}`
    : "🐧 Servidor Ubuntu";
  document.getElementById("mob-btn-hub").classList.toggle("hidden", modo !== "minecraft");
  montarBarraInferiorMobile();
}

function abrirHubMobile() {
  modoMobileAtual = "minecraft";
  abaHubMobileAtual = "compartilhados";
  document.getElementById("mob-seletor-modo").classList.add("hidden");
  document.getElementById("mob-app-shell").classList.add("hidden");
  document.getElementById("mob-hub-servidores").classList.remove("hidden");
  const nav = navegacaoUsuario || {};
  const ubuntu = document.getElementById("mob-hub-ubuntu");
  ubuntu.classList.toggle("hidden", !nav.pode_ubuntu);
  ubuntu.onclick = () => selecionarModoMobile("ubuntu");
  carregarHubMobile();
}

async function carregarHubMobile() {
  const feedback = document.getElementById("mob-hub-feedback");
  feedback.textContent = "Carregando servidores...";
  try {
    const resp = await fetch("/api/servidores");
    const dados = await resp.json();
    if (!resp.ok) throw new Error(dados.detail || "Falha ao carregar servidores.");
    document.getElementById("mob-cota-servidores").textContent =
      `Cota: ${dados.cota?.criados || 0}/${dados.cota?.max_servidores ?? "ilimitado"}`;
    const botaoCriar = document.getElementById("mob-criar-servidor");
    botaoCriar.disabled = !dados.cota?.pode_criar ||
      (dados.cota?.max_servidores != null && dados.cota.criados >= dados.cota.max_servidores);
    botaoCriar.onclick = () => criarServidorMobile(dados);
    renderizarServidoresMobile("mob-meus-servidores", dados.meus_servidores || [], dados, false, true);
    renderizarServidoresMobile("mob-servidores-autorizados", dados.servidores_autorizados || [], dados, false, false);
    renderizarServidoresMobile("mob-servidores-comunidade", dados.servidores_comunidade || [], dados, true, false);
    alternarAbasHubMobile(abaHubMobileAtual);
    feedback.textContent = "";
  } catch (erro) {
    feedback.textContent = erro.message;
  }
}

function renderizarServidoresMobile(id, servidores, dados, comunidade, proprio = false) {
  const lista = document.getElementById(id);
  lista.replaceChildren();
  if (!servidores.length) {
    lista.textContent = comunidade
      ? "Nenhum servidor publicado na comunidade."
      : (proprio ? "Você ainda não criou servidores." : "Nenhum servidor foi compartilhado com você.");
    lista.className = "text-xs text-slate-500";
    return;
  }
  lista.className = "space-y-2";
  servidores.forEach((servidor) => {
    const card = document.createElement("article");
    card.className = "rounded-xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-3";
    const nome = document.createElement("strong");
    nome.className = "block text-sm text-white";
    nome.textContent = servidor.nome;
    const statusBox = document.createElement("div");
    statusBox.className = "mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]";
    const status = document.createElement("span");
    status.className = "hub-status-pill hub-status-pending";
    status.textContent = "Consultando status...";
    const jogadores = document.createElement("span");
    jogadores.className = "hub-player-count";
    jogadores.textContent = "— jogadores";
    statusBox.append(status, jogadores);
    const meta = document.createElement("span");
    meta.className = "mt-1 block text-xs text-slate-400";
    meta.textContent = `${servidor.versao_mc || ""} · ${(servidor.loader || "vanilla").toUpperCase()} · ${servidor.dono || ""}`;
    const acoes = document.createElement("div");
    acoes.className = "mt-3 flex flex-wrap gap-2";
    const abrir = document.createElement("button");
    abrir.type = "button";
    abrir.className = proprio
      ? "hub-manage-button"
      : "min-h-10 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white";
    abrir.textContent = proprio ? "⚙ Gerenciar" : "Abrir servidor";
    abrir.onclick = () => {
      localStorage.setItem("mc_servidor_ativo_id", servidor.id);
      window.__SERVIDOR_ATIVO__ = servidor;
      selecionarModoMobile("minecraft", true);
    };
    acoes.appendChild(abrir);
    if (dados.eh_admin && comunidade) {
      const moderar = document.createElement("button");
      moderar.type = "button";
      moderar.className = "rounded-lg bg-amber-900/70 px-3 py-2 text-xs text-amber-100";
      moderar.textContent = servidor.ocultado_por_admin ? "Exibir" : "Ocultar";
      moderar.onclick = async () => {
        try {
          const resp = await fetch(`/api/servidores/${encodeURIComponent(servidor.id)}/moderacao`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ocultado_por_admin: !servidor.ocultado_por_admin }),
          });
          if (!resp.ok) throw new Error((await resp.json()).detail || "Falha na moderação.");
          carregarHubMobile();
        } catch (erro) {
          document.getElementById("mob-hub-feedback").textContent = erro.message;
        }
      };
      acoes.appendChild(moderar);
    }
    if (proprio) {
      const renomear = document.createElement("button");
      renomear.type = "button";
      renomear.className = "rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-200";
      renomear.textContent = "Renomear";
      renomear.onclick = () => renomearServidorMobile(servidor);
      acoes.appendChild(renomear);

      const visibilidade = document.createElement("button");
      visibilidade.type = "button";
      visibilidade.className = "rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-200";
      visibilidade.textContent = servidor.visivel_comunidade ? "Tornar privado" : "Publicar";
      visibilidade.onclick = () => alternarVisibilidadeMobile(servidor, !servidor.visivel_comunidade);
      acoes.appendChild(visibilidade);
    }
    card.append(nome, statusBox, meta, acoes);
    lista.appendChild(card);
    atualizarStatusServidorHubMobile(servidor, status, jogadores);
  });
}

async function atualizarStatusServidorHubMobile(servidor, statusEl, jogadoresEl) {
  const permissoes = new Set(servidor.permissoes_usuario || []);
  if (!permissoes.has("visao-geral") && !permissoes.has("controlar-servidor")) {
    statusEl.className = "hub-status-pill hub-status-restricted";
    statusEl.textContent = "Status sem permissão";
    return;
  }
  try {
    const resp = await fetch(`/api/servidores/${encodeURIComponent(servidor.id)}/status`);
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
    const online = Boolean(dados.online);
    const quantidade = Array.isArray(dados.jogadores_online)
      ? dados.jogadores_online.length
      : Number(dados.jogadores_online) || 0;
    const maximo = Number(dados.jogadores_max) || 0;
    statusEl.className = `hub-status-pill ${online ? "hub-status-online" : "hub-status-offline"}`;
    statusEl.textContent = online ? "Online" : "Offline";
    jogadoresEl.textContent = `${quantidade} / ${maximo} jogadores`;
  } catch (erro) {
    statusEl.className = "hub-status-pill hub-status-unavailable";
    statusEl.textContent = "Status indisponível";
    statusEl.title = erro.message;
    jogadoresEl.textContent = "— jogadores";
  }
}

function alternarAbasHubMobile(aba) {
  abaHubMobileAtual = aba === "comunidade" ? "comunidade" : "compartilhados";
  const compartilhados = abaHubMobileAtual === "compartilhados";
  document.getElementById("mob-servidores-autorizados")?.classList.toggle("hidden", !compartilhados);
  document.getElementById("mob-servidores-comunidade")?.classList.toggle("hidden", compartilhados);
  const botaoCompartilhados = document.getElementById("mob-tab-compartilhados");
  const botaoComunidade = document.getElementById("mob-tab-comunidade");
  botaoCompartilhados?.classList.toggle("bg-blue-600", compartilhados);
  botaoCompartilhados?.classList.toggle("text-white", compartilhados);
  botaoCompartilhados?.classList.toggle("text-slate-300", !compartilhados);
  botaoComunidade?.classList.toggle("bg-blue-600", !compartilhados);
  botaoComunidade?.classList.toggle("text-white", !compartilhados);
  botaoComunidade?.classList.toggle("text-slate-300", compartilhados);
  botaoCompartilhados?.setAttribute("aria-selected", String(compartilhados));
  botaoComunidade?.setAttribute("aria-selected", String(!compartilhados));
}

async function renomearServidorMobile(servidor) {
  const nome = prompt("Novo nome para o servidor:", servidor.nome || "");
  if (nome === null || !nome.trim()) return;
  try {
    const resp = await fetch(`/api/servidores/${encodeURIComponent(servidor.id)}/nome`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome: nome.trim() }),
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || "Falha ao renomear o servidor.");
    await carregarHubMobile();
  } catch (erro) {
    document.getElementById("mob-hub-feedback").textContent = erro.message;
  }
}

async function alternarVisibilidadeMobile(servidor, visivel) {
  try {
    const resp = await fetch(`/api/servidores/${encodeURIComponent(servidor.id)}/visibilidade`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visivel_comunidade: visivel }),
    });
    const dados = await resp.json();
    if (!resp.ok) throw new Error(dados.detail || "Falha ao alterar visibilidade.");
    await carregarHubMobile();
  } catch (erro) {
    document.getElementById("mob-hub-feedback").textContent = erro.message;
  }
}

async function criarServidorMobile(dados) {
  const nome = prompt("Nome do novo servidor Minecraft:");
  if (!nome?.trim()) return;
  const versao = prompt("Versão do Minecraft:", "26.2");
  if (!versao?.trim()) return;
  const feedback = document.getElementById("mob-hub-feedback");
  feedback.textContent = "Criando servidor no Crafty...";
  try {
    const resp = await fetch("/api/servidores", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome: nome.trim(), versao_mc: versao.trim(), loader: "fabric" }),
    });
    const resultado = await resp.json();
    if (!resp.ok) throw new Error(resultado.detail || "Falha ao criar servidor.");
    await carregarHubMobile();
  } catch (erro) {
    feedback.textContent = erro.message;
  }
}

function montarBarraInferiorMobile() {
  const navEl = document.getElementById("mob-bottom-nav");
  const nav = navegacaoUsuario || {};

  if (modoMobileAtual === "ubuntu") {
    const abasUb = new Set(nav.abas_ubuntu || []);
    const itensUb = [
      { id: "ubuntu-arquivos", icone: "⇄", label: "Arquivos", ok: abasUb.has("ubuntu-arquivos") },
      { id: "ubuntu-metricas", icone: "📊", label: "Métricas", ok: abasUb.has("ubuntu-metricas") },
    ].filter(i => i.ok);
    const itensMaisUb = [
      { id: "ubuntu-terminal", icone: "🐧", label: "Terminal Ubuntu", ok: abasUb.has("ubuntu-terminal") },
      { id: "ubuntu-recursos", icone: "🛡️", label: "Gestão de recursos", ok: abasUb.has("ubuntu-recursos") },
      { id: "ubuntu-energia", icone: "⚡", label: "Energia", ok: abasUb.has("ubuntu-energia") },
      { id: "usuarios-sistema", icone: "👥", label: "Usuários", ok: abasUb.has("usuarios-sistema") },
    ].filter(i => i.ok);

    navEl.innerHTML = itensUb.map(it => `
      <button onclick="abrirAbaMobile('${it.id}')" id="mob-nav-${it.id}" class="mob-nav-btn flex-1 py-1.5 flex flex-col items-center gap-0.5 text-slate-400">
        <span class="text-lg">${it.icone}</span>
        <span class="text-xs font-bold">${it.label}</span>
      </button>
    `).join("");
    if (itensMaisUb.length) {
      navEl.innerHTML += `
        <button onclick="abrirGavetaMaisMobile()" class="flex-1 py-1.5 flex flex-col items-center gap-0.5 text-slate-400">
          <span class="text-lg">☰</span>
          <span class="text-xs font-bold">Mais</span>
        </button>
      `;
      document.getElementById("mob-lista-gaveta-mais").innerHTML = itensMaisUb.map(it => `
        <button onclick="fecharGavetaMaisMobile(); abrirAbaMobile('${it.id}')"
          class="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-3 text-left">
          <span class="text-xl">${it.icone}</span>
          <span class="text-xs font-bold text-slate-200">${it.label}</span>
        </button>
      `).join("");
    }

    if (itensUb[0]) abrirAbaMobile(itensUb[0].id);
    return;
  }

  const abasMc = new Set(nav.abas_minecraft || []);
  const servidor = window.__SERVIDOR_ATIVO__;
  if (servidor) {
    const permissoes = new Set(servidor.permissoes_usuario || []);
    const exige = {
      "visao-geral": ["visao-geral", "controlar-servidor"],
      terminal: "terminal",
      chat: "chat",
      mods: "mods",
      arquivos: "arquivos",
      config: "config",
      backups: "backups",
      "mapa-diorama": "visao-geral",
    };
    for (const [aba, permissao] of Object.entries(exige)) {
      const requisitos = Array.isArray(permissao) ? permissao : [permissao];
      if (!requisitos.some((item) => permissoes.has(item))) abasMc.delete(aba);
    }
    if (!permissoes.has("inventarios") && !permissoes.has("gerenciar-jogadores")) {
      abasMc.delete("jogadores");
    }
    if (!servidor.pode_gerenciar_usuarios) {
      abasMc.delete("automacao");
      abasMc.delete("usuarios-servidor");
    } else {
      abasMc.add("usuarios-servidor");
    }
  }
  const itensPrincipais = [
    { id: "visao-geral", icone: "🎛️", label: "Status", ok: abasMc.has("visao-geral") },
    { id: "terminal", icone: "🖥️", label: "Console", ok: abasMc.has("terminal") },
    { id: "chat", icone: "💬", label: "Chat", ok: abasMc.has("chat") },
    { id: "mapa-diorama", icone: "🗺️", label: "Mapa", ok: abasMc.has("mapa-diorama") },
  ].filter(i => i.ok);

  const itensGaveta = [
    { id: "mods", icone: "🧩", label: "Mods", ok: abasMc.has("mods") },
    { id: "arquivos", icone: "📁", label: "Arquivos MC", ok: abasMc.has("arquivos") },
    { id: "jogadores", icone: "🧑", label: "Jogadores", ok: abasMc.has("jogadores") },
    { id: "config", icone: "⚙️", label: "Configurações", ok: abasMc.has("config") },
    { id: "backups", icone: "💾", label: "Backups", ok: abasMc.has("backups") },
    { id: "automacao", icone: "📦", label: "Modpack & Rotinas", ok: abasMc.has("automacao") },
    { id: "usuarios-servidor", icone: "👥", label: "Acessos", ok: Boolean(servidor?.pode_gerenciar_usuarios) },
  ].filter(i => i.ok);

  let htmlNav = itensPrincipais.map(it => `
    <button onclick="abrirAbaMobile('${it.id}')" id="mob-nav-${it.id}" class="mob-nav-btn flex-1 py-1 flex flex-col items-center gap-0.5 text-slate-400">
      <span class="text-lg">${it.icone}</span>
      <span class="text-xs font-bold">${it.label}</span>
    </button>
  `).join("");

  if (itensGaveta.length > 0) {
    htmlNav += `
      <button onclick="abrirGavetaMaisMobile()" class="flex-1 py-1 flex flex-col items-center gap-0.5 text-slate-400">
        <span class="text-lg">☰</span>
        <span class="text-xs font-bold">Mais</span>
      </button>
    `;

    document.getElementById("mob-lista-gaveta-mais").innerHTML = itensGaveta.map(it => `
      <button onclick="fecharGavetaMaisMobile(); abrirAbaMobile('${it.id}')"
        class="flex items-center gap-2.5 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-3 text-left">
        <span class="text-xl">${it.icone}</span>
        <span class="text-xs font-bold text-slate-200">${it.label}</span>
      </button>
    `).join("");
  }

  navEl.innerHTML = htmlNav;
  const primeira = itensPrincipais[0]?.id || itensGaveta[0]?.id;
  if (primeira) abrirAbaMobile(primeira);
}

function abrirGavetaMaisMobile() {
  document.getElementById("mob-gaveta-mais").classList.remove("hidden");
}

function fecharGavetaMaisMobile() {
  document.getElementById("mob-gaveta-mais").classList.add("hidden");
}

function abrirAbaMobile(aba) {
  abaMobileAtual = aba;
  const mainEl = document.getElementById("conteudo-principal");
  if (mainEl && aba !== "mapa-diorama") {
    mainEl.style.maxWidth = "";
    mainEl.style.padding = "";
  }

  document.querySelectorAll(".mob-nav-btn").forEach(btn => {
    btn.classList.remove("text-blue-400", "text-green-400");
    btn.classList.add("text-slate-400");
  });

  const ativo = document.getElementById(`mob-nav-${aba}`);
  if (ativo) {
    ativo.classList.remove("text-slate-400");
    ativo.classList.add(modoMobileAtual === "ubuntu" ? "text-green-400" : "text-blue-400");
  }

  if (intervaloAtivo) {
    clearInterval(intervaloAtivo);
    intervaloAtivo = null;
  }

  const rotas = {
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
    "ubuntu-metricas": () => { intervaloAtivo = renderizarAbaUbuntuMetricas(); },
    "ubuntu-recursos": () => renderizarAbaUbuntuRecursos(),
    "ubuntu-arquivos": () => renderizarMobileUbuntuArquivos(),
    "ubuntu-terminal": () => renderizarMobileUbuntuTerminal(),
  };

  if (rotas[aba]) rotas[aba]();
}

async function acaoEnergiaMobile(acao) {
  const titulo = acao === "desligar" ? "DESLIGAR o servidor Ubuntu" : "REINICIAR o servidor Ubuntu";
  if (!confirm(`⚠️ Confirmar ${titulo}?\n\nSe o Minecraft estiver rodando, será parado automaticamente antes.`)) return;

  const resp = await fetch("/api/ubuntu/energia", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ acao, parar_mc_antes: true })
  });
  const dados = await resp.json().catch(() => ({}));
  alert(resp.ok ? `✅ ${dados.mensagem}` : `❌ ${dados.detail || "Erro"}`);
}

function renderizarMobileUbuntuArquivos() {
  const blocoEnergiaAdmin = _renderizarBotoesEnergiaUbuntu();

  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-3">
      ${blocoEnergiaAdmin}

      <div class="grid grid-cols-2 gap-2 bg-slate-900 border border-slate-800 p-1.5 rounded-xl">
        <button id="mob-tab-ub-servidor" onclick="alternarSubAbaUbuntuMobile('servidor')"
          class="py-2 rounded-lg bg-green-600 text-white text-xs font-bold">
          🐧 Servidor Ubuntu
        </button>
        <button id="mob-tab-ub-celular" onclick="alternarSubAbaUbuntuMobile('celular')"
          class="py-2 rounded-lg text-slate-300 text-xs font-bold">
          📱 Enviar do Celular
        </button>
      </div>

      <div id="mob-box-ub-servidor" class="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div class="flex items-center gap-1.5">
          <button onclick="navegarMobileUbuntu('')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 text-xs font-bold">🏠 Home</button>
          <button onclick="navegarMobileUbuntu('/var/opt/minecraft/crafty/crafty-4')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 text-xs font-bold">🎮 Crafty</button>
          <button onclick="criarPastaMobileUbuntu()" class="ml-auto px-2.5 py-1.5 rounded-lg bg-green-600 text-white text-xs font-bold">+ Pasta</button>
        </div>

        <div class="flex items-center gap-1.5">
          <button onclick="navegarMobileUbuntu(mobCaminhoPaiUbuntu)" class="px-2.5 py-1.5 rounded-lg bg-slate-800 text-xs font-bold">⬆</button>
          <input id="mob-ub-caminho-input" type="text" readonly
            class="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-300" />
        </div>

        <div id="mob-ub-lista" class="space-y-1.5 max-h-[55vh] overflow-y-auto">
          <div class="text-xs text-slate-400 py-4 text-center">Carregando...</div>
        </div>
      </div>

      <div id="mob-box-ub-celular" class="hidden bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        <div class="text-xs text-slate-300">
          Destino atual no Ubuntu: <span id="mob-ub-destino-lbl" class="font-mono text-green-400 font-bold"></span>
        </div>

        <label class="block w-full border-2 border-dashed border-blue-500 bg-slate-950 rounded-2xl p-6 text-center space-y-2 cursor-pointer">
          <div class="text-3xl">📤</div>
          <div class="text-sm font-bold text-blue-300">Toque para escolher arquivos do celular</div>
          <div class="text-xs text-slate-400">Os arquivos selecionados serão enviados direto para a pasta aberta no servidor.</div>
          <input type="file" multiple class="hidden" onchange="enviarArquivosDoCelular(event)" />
        </label>

        <div id="mob-upload-status" class="text-xs text-center text-slate-400"></div>
        <progress id="mob-upload-progress" class="hidden w-full h-2" aria-label="Upload de arquivos do celular"></progress>
      </div>
    </div>
  `;

  navegarMobileUbuntu(mobCaminhoUbuntu || "");
}

function alternarSubAbaUbuntuMobile(qual) {
  const boxSrv = document.getElementById("mob-box-ub-servidor");
  const boxCel = document.getElementById("mob-box-ub-celular");
  const btnSrv = document.getElementById("mob-tab-ub-servidor");
  const btnCel = document.getElementById("mob-tab-ub-celular");

  if (qual === "celular") {
    boxSrv.classList.add("hidden");
    boxCel.classList.remove("hidden");
    btnCel.className = "py-2 rounded-lg bg-blue-600 text-white text-xs font-bold";
    btnSrv.className = "py-2 rounded-lg text-slate-300 text-xs font-bold";
    document.getElementById("mob-ub-destino-lbl").textContent = mobCaminhoUbuntu;
  } else {
    boxCel.classList.add("hidden");
    boxSrv.classList.remove("hidden");
    btnSrv.className = "py-2 rounded-lg bg-green-600 text-white text-xs font-bold";
    btnCel.className = "py-2 rounded-lg text-slate-300 text-xs font-bold";
  }
}

async function enviarArquivosDoCelular(e) {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;

  const input = e.target;
  const status = document.getElementById("mob-upload-status");
  const progresso = document.getElementById("mob-upload-progress");
  progresso.classList.remove("hidden");
  progresso.value = 0;
  status.textContent = `⏳ Enviando ${files.length} arquivo(s)...`;

  try {
    for (let indice = 0; indice < files.length; indice += 1) {
      const form = new FormData();
      form.append("pasta", mobCaminhoUbuntu);
      form.append("arquivo", files[indice]);
      const resp = await enviarFormularioComProgresso("/api/ubuntu/arquivos/upload", form, (percentual, carregado, total, envioConcluido) => {
        const progressoArquivo = percentual ?? 100;
        const progressoTotal = Math.floor(((indice + progressoArquivo / 100) / files.length) * 100);
        progresso.value = progressoTotal;
        status.textContent = envioConcluido
          ? `Salvando arquivo ${indice + 1} de ${files.length}...`
          : `Enviando arquivo ${indice + 1} de ${files.length}: ${progressoTotal}%`;
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        status.textContent = `❌ ${err.detail || "Falha no envio"}`;
        return;
      }
    }
  } catch (erro) {
    status.textContent = `❌ ${erro.message}`;
    return;
  } finally {
    input.value = "";
  }

  progresso.value = 100;
  status.textContent = "✅ Envio concluído!";
  alternarSubAbaUbuntuMobile("servidor");
  navegarMobileUbuntu(mobCaminhoUbuntu);
}

async function navegarMobileUbuntu(caminho) {
  const box = document.getElementById("mob-ub-lista");
  if (!box) return;

  const resp = await fetch(`/api/ubuntu/arquivos/listar?caminho=${encodeURIComponent(caminho || "")}`);
  if (!resp.ok) {
    box.innerHTML = `<div class="text-xs text-red-400 p-3">Erro ao acessar diretório.</div>`;
    return;
  }

  const dados = await resp.json();
  mobCaminhoUbuntu = dados.caminho_atual;
  mobCaminhoPaiUbuntu = dados.caminho_pai || "";
  const inputCam = document.getElementById("mob-ub-caminho-input");
  if (inputCam) inputCam.value = mobCaminhoUbuntu;

  const itens = dados.itens || [];
  if (itens.length === 0) {
    box.innerHTML = `<div class="text-xs text-slate-500 text-center py-6">Pasta vazia.</div>`;
    return;
  }

  box.innerHTML = itens.map(it => {
    const icone = it.eh_pasta ? "📁" : "📄";
    const info = it.eh_pasta ? "Pasta" : (it.tamanho_kb != null ? `${it.tamanho_kb} KB` : "");
    const abrir = it.eh_pasta ? `onclick="navegarMobileUbuntu('${it.caminho.replace(/'/g, "\\'")}')"` : "";
    const btnBaixar = it.eh_pasta
      ? ""
      : `<a href="/api/ubuntu/arquivos/download?caminho=${encodeURIComponent(it.caminho)}&token=${encodeURIComponent(tokenSessao)}"
           class="px-2.5 py-1.5 rounded-lg bg-blue-900 text-blue-200 text-xs font-bold">⬇</a>`;

    return `
      <div class="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5">
        <div ${abrir} class="min-w-0 flex-1">
          <div class="text-xs font-semibold text-slate-100 truncate">${icone} ${it.nome}</div>
          <div class="text-xs text-slate-500">${info}</div>
        </div>
        <div class="flex items-center gap-1.5 flex-shrink-0">
          ${btnBaixar}
          <button onclick="excluirItemMobileUbuntu('${it.caminho.replace(/'/g, "\\'")}', '${it.nome.replace(/'/g, "\\'")}')"
            class="px-2.5 py-1.5 rounded-lg bg-red-900 text-red-200 text-xs">🗑️</button>
        </div>
      </div>`;
  }).join("");
}

async function criarPastaMobileUbuntu() {
  const nome = prompt("Nome da nova pasta:");
  if (!nome || !nome.trim()) return;
  const destino = `${mobCaminhoUbuntu.replace(/\/$/, "")}/${nome.trim()}`;
  const resp = await fetch("/api/ubuntu/arquivos/criar-pasta", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caminho: destino })
  });
  if (resp.ok) navegarMobileUbuntu(mobCaminhoUbuntu);
}

async function excluirItemMobileUbuntu(caminho, nome) {
  if (!confirm(`Excluir '${nome}'?`)) return;
  const resp = await fetch(`/api/ubuntu/arquivos/excluir?caminho=${encodeURIComponent(caminho)}`, {
    method: "DELETE"
  });
  if (resp.ok) navegarMobileUbuntu(mobCaminhoUbuntu);
}

function enviarTeclaEspecialMobile(seq) {
  if (mobWsTerminal && mobWsTerminal.readyState === WebSocket.OPEN) {
    mobWsTerminal.send(seq);
    if (mobTerminalXterm) mobTerminalXterm.focus();
  }
}

function renderizarMobileUbuntuTerminal() {
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="flex flex-col h-[74vh] gap-2">
      <div class="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-xl px-3 py-2">
        <span class="text-xs font-bold text-green-400">🐧 Terminal Ubuntu (bash)</span>
        <div class="flex gap-1.5">
          <button onclick="iniciarXtermMobile()" class="px-2.5 py-1 rounded-lg bg-slate-800 text-xs font-bold">🔄 Reconectar</button>
          <a href="/?popup=terminal-ubuntu" target="_blank" class="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-bold">🪟 Nova Aba</a>
        </div>
      </div>

      <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button onclick="enviarTeclaEspecialMobile('\\x03')" class="px-2.5 py-1.5 rounded-lg bg-red-900 border border-red-700 text-red-200 font-mono text-xs font-bold flex-shrink-0">Ctrl+C</button>
        <button onclick="enviarTeclaEspecialMobile('\\t')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-mono text-xs font-bold flex-shrink-0">Tab</button>
        <button onclick="enviarTeclaEspecialMobile('\\x1b')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-mono text-xs font-bold flex-shrink-0">Esc</button>
        <button onclick="enviarTeclaEspecialMobile('\\x1b[A')" class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-mono text-xs font-bold flex-shrink-0">↑</button>
        <button onclick="enviarTeclaEspecialMobile('\\x1b[B')" class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-mono text-xs font-bold flex-shrink-0">↓</button>
        <button onclick="enviarTeclaEspecialMobile('|')" class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-mono text-xs font-bold flex-shrink-0">|</button>
        <button onclick="enviarTeclaEspecialMobile('/')" class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-mono text-xs font-bold flex-shrink-0">/</button>
        <button onclick="enviarTeclaEspecialMobile('~')" class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-mono text-xs font-bold flex-shrink-0">~</button>
      </div>

      <div id="mob-xterm-box" class="flex-1 bg-black border border-slate-800 rounded-xl p-1.5 overflow-hidden"></div>
    </div>
  `;

  iniciarXtermMobile();
}

function iniciarXtermMobile() {
  if (mobWsTerminal) { try { mobWsTerminal.close(); } catch (_) {} mobWsTerminal = null; }
  if (mobTerminalXterm) { try { mobTerminalXterm.dispose(); } catch (_) {} mobTerminalXterm = null; }

  const box = document.getElementById("mob-xterm-box");
  if (!box) return;
  box.innerHTML = "";

  mobTerminalXterm = new Terminal({
    cursorBlink: true,
    fontSize: 12,
    fontFamily: "Consolas, monospace",
    theme: { background: "#000000", foreground: "#e2e8f0", cursor: "#10b981" },
  });

  const fitAddon = new FitAddon.FitAddon();
  mobTerminalXterm.loadAddon(fitAddon);
  mobTerminalXterm.open(box);
  fitAddon.fit();

  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  mobWsTerminal = new WebSocket(`${proto}//${window.location.host}/api/ubuntu/ws/terminal?token=${encodeURIComponent(tokenSessao)}`);

  mobWsTerminal.onopen = () => {
    fitAddon.fit();
    mobWsTerminal.send(`__RESIZE__:${mobTerminalXterm.cols}:${mobTerminalXterm.rows}`);
    mobTerminalXterm.focus();
  };

  mobWsTerminal.onmessage = (ev) => mobTerminalXterm.write(ev.data);
  mobWsTerminal.onclose = () => mobTerminalXterm.write("\r\n\x1b[31m[Desconectado]\x1b[0m\r\n");
  mobTerminalXterm.onData((d) => {
    if (mobWsTerminal && mobWsTerminal.readyState === WebSocket.OPEN) mobWsTerminal.send(d);
  });
}

async function inicializarMobile() {
  const resp = await fetch("/api/auth/estado");
  if (!resp.ok) {
    mostrarLoginMobile(false);
    return;
  }
  const estado = await resp.json();
  if (estado.precisa_setup) {
    mostrarLoginMobile(true);
    return;
  }
  if (!estado.autenticado) {
    mostrarLoginMobile(false);
    return;
  }

  usuarioLogado = estado.usuario;
  navegacaoUsuario = estado.navegacao;
  iniciarSessaoAutenticadaMobile();
}

inicializarMobile();
