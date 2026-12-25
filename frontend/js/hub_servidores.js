(function () {
  let abaDescobrirAtiva = "compartilhados";

  function tokenAtual() {
    return localStorage.getItem("mc_painel_token") || "";
  }

  function feedback(texto, tipo = "") {
    const el = document.getElementById("hub-feedback");
    if (!el) return;
    el.textContent = texto;
    el.dataset.tipo = tipo;
  }

  async function api(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (tokenAtual()) headers.set("Authorization", `Bearer ${tokenAtual()}`);
    if (options.body && !(options.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    const resp = await fetch(url, { ...options, headers });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.detail || `Falha HTTP ${resp.status}`);
    return data;
  }

  function criarBotao(rotulo, classe, acao) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = classe;
    botao.textContent = rotulo;
    botao.addEventListener("click", acao);
    return botao;
  }

  function criarCard(servidor, comunidade, dados, statusElements, proprio = false) {
    const card = document.createElement("article");
    card.className = "hub-server-card group relative overflow-hidden rounded-xl border border-slate-700 bg-gradient-to-br from-slate-900 to-slate-950 p-4 space-y-3";

    const titulo = document.createElement("h3");
    titulo.className = "text-base font-bold text-white";
    titulo.textContent = servidor.nome;
    const status = document.createElement("div");
    status.className = "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs";
    const estado = document.createElement("span");
    estado.className = "hub-status-pill hub-status-pending";
    estado.textContent = "Consultando status...";
    const jogadores = document.createElement("span");
    jogadores.className = "hub-player-count";
    jogadores.textContent = "— jogadores";
    status.append(estado, jogadores);
    const referenciasStatus = statusElements.get(String(servidor.id)) || [];
    referenciasStatus.push({ estado, jogadores });
    statusElements.set(String(servidor.id), referenciasStatus);

    const meta = document.createElement("p");
    meta.className = "text-xs text-slate-400";
    meta.textContent = `${servidor.versao_mc || "Versão não informada"} · ${(servidor.loader || "vanilla").toUpperCase()} · Porta ${servidor.porta || "—"}`;

    const modpack = document.createElement("p");
    modpack.className = "text-xs text-slate-300";
    const mp = servidor.modpack || {};
    modpack.textContent = mp.nome_modpack
      ? `Modpack: ${mp.nome_modpack}`
      : "Nenhum modpack instalado";

    const badges = document.createElement("div");
    badges.className = "flex flex-wrap gap-2 text-xs";
    const dono = document.createElement("span");
    dono.className = "rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-slate-300";
    dono.textContent = `Dono: ${servidor.dono || "—"}`;
    badges.appendChild(dono);
    if (servidor.ocultado_por_admin) {
      const oculto = document.createElement("span");
      oculto.className = "rounded bg-amber-900/60 px-2 py-1 text-amber-200";
      oculto.textContent = "Oculto pelo administrador";
      badges.appendChild(oculto);
    }

    const acoes = document.createElement("div");
    acoes.className = "flex flex-wrap gap-2";
    acoes.appendChild(criarBotao(
      proprio ? "Gerenciar" : "Abrir servidor",
      proprio
        ? "hub-manage-button"
        : "min-h-10 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-700",
      () => selecionarServidor(servidor)
    ));

    if (proprio) {
      acoes.appendChild(criarBotao(
        "Renomear",
        "px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold",
        () => renomearServidor(servidor)
      ));
      const publicar = Boolean(servidor.visivel_comunidade);
      acoes.appendChild(criarBotao(
        publicar ? "Tornar privado" : "Publicar na comunidade",
        "px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold",
        () => alterarVisibilidade(servidor, !publicar)
      ));
    }

    if (dados.eh_admin && comunidade) {
      acoes.appendChild(criarBotao(
        servidor.ocultado_por_admin ? "Exibir na comunidade" : "Ocultar da comunidade",
        "px-3 py-2 rounded-lg bg-amber-900/60 hover:bg-amber-800 text-amber-100 text-xs font-semibold",
        () => moderarServidor(servidor, !servidor.ocultado_por_admin)
      ));
    }

    card.append(titulo, status, meta, modpack, badges, acoes);
    return card;
  }

  function desenharLista(elemento, servidores, comunidade, dados, statusElements, vazio, proprio = false) {
    elemento.replaceChildren();
    if (!servidores.length) {
      const mensagem = document.createElement("p");
      mensagem.className = "text-sm text-slate-500";
      mensagem.textContent = vazio;
      elemento.appendChild(mensagem);
      return;
    }
    servidores.forEach((srv) => elemento.appendChild(criarCard(srv, comunidade, dados, statusElements, proprio)));
  }

  function carregarStatusHub(servidor, referencias) {
    const permissoes = new Set(servidor.permissoes_usuario || []);
    if (!permissoes.has("visao-geral") && !permissoes.has("controlar-servidor")) {
      referencias.forEach(({ estado, jogadores }) => {
        estado.className = "hub-status-pill hub-status-restricted";
        estado.textContent = "Status sem permissão";
        jogadores.textContent = "— jogadores";
      });
      return;
    }

    api(`/api/servidores/${encodeURIComponent(servidor.id)}/status`)
      .then((status) => {
        const online = Boolean(status.online);
        const quantidade = Array.isArray(status.jogadores_online)
          ? status.jogadores_online.length
          : Number(status.jogadores_online) || 0;
        const maximo = Number(status.jogadores_max) || 0;
        referencias.forEach(({ estado, jogadores }) => {
          estado.className = `hub-status-pill ${online ? "hub-status-online" : "hub-status-offline"}`;
          estado.textContent = online ? "Online" : "Offline";
          jogadores.textContent = `${quantidade} / ${maximo} jogadores`;
        });
      })
      .catch((erro) => {
        referencias.forEach(({ estado, jogadores }) => {
          estado.className = "hub-status-pill hub-status-unavailable";
          estado.textContent = "Status indisponível";
          estado.title = erro.message;
          jogadores.textContent = "— jogadores";
        });
      });
  }

  async function carregarHubServidores() {
    const meusEl = document.getElementById("lista-meus-servidores");
    const autorizadosEl = document.getElementById("lista-servidores-autorizados");
    const comunidadeEl = document.getElementById("lista-servidores-comunidade");
    if (!meusEl || !autorizadosEl || !comunidadeEl) return;

    feedback("Carregando servidores...");
    try {
      const dados = await api("/api/servidores");
      window.__HUB_SERVIDORES__ = dados;
      const statusElements = new Map();
      desenharLista(
        meusEl,
        dados.meus_servidores || [],
        false,
        dados,
        statusElements,
        "Você ainda não criou servidores.",
        true
      );
      desenharLista(
        autorizadosEl,
        dados.servidores_autorizados || [],
        false,
        dados,
        statusElements,
        "Nenhum servidor foi compartilhado com você."
      );
      desenharLista(
        comunidadeEl,
        dados.servidores_comunidade || [],
        true,
        dados,
        statusElements,
        "Ainda não há servidores publicados."
      );
      const servidoresStatus = new Map();
      [
        ...(dados.meus_servidores || []),
        ...(dados.servidores_autorizados || []),
        ...(dados.servidores_comunidade || []),
      ].forEach((servidor) => servidoresStatus.set(String(servidor.id), servidor));
      servidoresStatus.forEach((servidor, id) => {
        carregarStatusHub(servidor, statusElements.get(id) || []);
      });

      const cota = dados.cota || {};
      const limite = cota.max_servidores == null ? "ilimitado" : cota.max_servidores;
      const resumo = document.getElementById("hub-subtitulo");
      if (resumo) {
        resumo.textContent = `Seus servidores: ${cota.criados || 0}/${limite} · ${ (dados.servidores_comunidade || []).length } na comunidade`;
      }
      const botaoCriar = document.getElementById("btn-hub-novo-servidor");
      if (botaoCriar) {
        botaoCriar.disabled = !cota.pode_criar || (cota.max_servidores != null && cota.criados >= cota.max_servidores);
        botaoCriar.title = !cota.pode_criar
          ? "Seu usuário não tem permissão para criar servidores."
          : "Criar um servidor Minecraft";
      }
      const admin = Boolean(dados.eh_admin);
      document.getElementById("btn-hub-usuarios")?.classList.toggle("hidden", !admin);
      alternarAbaHubServidores(abaDescobrirAtiva);
      feedback("");
    } catch (erro) {
      feedback(`Não foi possível carregar servidores: ${erro.message}`, "erro");
    }
  }

  function alternarAbaHubServidores(aba) {
    abaDescobrirAtiva = aba === "comunidade" ? "comunidade" : "compartilhados";
    const compartilhados = abaDescobrirAtiva === "compartilhados";
    document.getElementById("lista-servidores-autorizados")?.classList.toggle("hidden", !compartilhados);
    document.getElementById("lista-servidores-comunidade")?.classList.toggle("hidden", compartilhados);
    const botaoCompartilhados = document.getElementById("btn-hub-tab-compartilhados");
    const botaoComunidade = document.getElementById("btn-hub-tab-comunidade");
    botaoCompartilhados?.classList.toggle("hub-tab-ativo", compartilhados);
    botaoComunidade?.classList.toggle("hub-tab-ativo", !compartilhados);
    botaoCompartilhados?.setAttribute("aria-selected", String(compartilhados));
    botaoComunidade?.setAttribute("aria-selected", String(!compartilhados));
  }

  async function alterarVisibilidade(servidor, visivel) {
    try {
      await api(`/api/servidores/${encodeURIComponent(servidor.id)}/visibilidade`, {
        method: "PATCH",
        body: JSON.stringify({ visivel_comunidade: visivel }),
      });
      await carregarHubServidores();
    } catch (erro) {
      feedback(erro.message, "erro");
    }
  }

  async function moderarServidor(servidor, ocultado) {
    try {
      await api(`/api/servidores/${encodeURIComponent(servidor.id)}/moderacao`, {
        method: "PATCH",
        body: JSON.stringify({ ocultado_por_admin: ocultado }),
      });
      await carregarHubServidores();
    } catch (erro) {
      feedback(erro.message, "erro");
    }
  }

  async function renomearServidor(servidor) {
    const nome = window.prompt("Novo nome para o servidor:", servidor.nome || "");
    if (nome === null || !nome.trim()) return;

    try {
      await api(`/api/servidores/${encodeURIComponent(servidor.id)}/nome`, {
        method: "PATCH",
        body: JSON.stringify({ nome: nome.trim() }),
      });
      await carregarHubServidores();
    } catch (erro) {
      feedback(erro.message, "erro");
    }
  }

  async function criarServidor(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = {
      nome: document.getElementById("novo-srv-nome").value.trim(),
      versao_mc: document.getElementById("novo-srv-versao").value.trim(),
      loader: document.getElementById("novo-srv-loader").value,
      aceitar_eula: document.getElementById("novo-srv-eula").checked,
      visivel_comunidade: document.getElementById("novo-srv-visivel").checked,
    };
    const botao = form.querySelector('button[type="submit"]');
    const progresso = document.getElementById("hub-progresso-criacao");
    const progressoTexto = document.getElementById("hub-progresso-texto");
    const inicio = Date.now();
    const atualizarProgresso = () => {
      const segundos = Math.floor((Date.now() - inicio) / 1000);
      if (progressoTexto) {
        progressoTexto.textContent = segundos === 0
          ? "Enviando solicitação ao Crafty..."
          : `Aguardando o Crafty provisionar a instância... ${segundos}s`;
      }
    };
    botao.disabled = true;
    progresso?.classList.remove("hidden");
    progresso?.setAttribute("aria-busy", "true");
    atualizarProgresso();
    const temporizadorProgresso = window.setInterval(atualizarProgresso, 1000);
    feedback("O Crafty está processando a criação. Não feche esta tela.");
    try {
      const dados = await api("/api/servidores", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      form.reset();
      document.getElementById("novo-srv-versao").value = "26.2";
      await carregarHubServidores();
      feedback(`Servidor "${dados.servidor.nome}" criado no Crafty. Use Gerenciar e depois Iniciar para ligá-lo.`);
    } catch (erro) {
      feedback(`Não foi possível criar o servidor: ${erro.message}`, "erro");
    } finally {
      window.clearInterval(temporizadorProgresso);
      progresso?.classList.add("hidden");
      progresso?.removeAttribute("aria-busy");
      botao.disabled = false;
    }
  }

  function selecionarServidor(servidor) {
    localStorage.setItem("mc_servidor_ativo_id", servidor.id);
    window.__SERVIDOR_ATIVO__ = servidor;
    window.dispatchEvent(new CustomEvent("servidor-ativo-alterado", { detail: servidor }));
    document.getElementById("hub-servidores-container")?.classList.add("hidden");
    document.getElementById("app-shell")?.classList.remove("hidden");
    document.getElementById("btn-voltar-hub")?.classList.remove("hidden");
    if (typeof window.abrirPainelServidor === "function") window.abrirPainelServidor();
  }

  function abrirHubServidores() {
    abaDescobrirAtiva = "compartilhados";
    localStorage.removeItem("mc_servidor_ativo_id");
    window.__SERVIDOR_ATIVO__ = null;
    window.dispatchEvent(new CustomEvent("servidor-ativo-alterado", { detail: null }));
    document.getElementById("app-shell")?.classList.add("hidden");
    document.getElementById("seletor-modo-overlay")?.classList.add("hidden");
    document.getElementById("btn-voltar-hub")?.classList.add("hidden");
    document.getElementById("hub-servidores-container")?.classList.remove("hidden");
    return carregarHubServidores();
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("form-criar-servidor")?.addEventListener("submit", criarServidor);
    document.getElementById("btn-hub-novo-servidor")?.addEventListener("click", () => {
      document.getElementById("form-criar-servidor")?.classList.toggle("hidden");
    });
    document.getElementById("btn-hub-trocar-modo")?.addEventListener("click", () => {
      document.getElementById("hub-servidores-container")?.classList.add("hidden");
      document.getElementById("seletor-modo-overlay")?.classList.remove("hidden");
    });
    document.getElementById("btn-hub-logout")?.addEventListener("click", () => window.fazerLogout?.());
    document.getElementById("btn-hub-usuarios")?.addEventListener("click", () => {
      document.getElementById("hub-servidores-container")?.classList.add("hidden");
      document.getElementById("app-shell")?.classList.remove("hidden");
      document.getElementById("btn-voltar-hub")?.classList.remove("hidden");
      window.abrirUsuariosDireto?.();
    });
    document.getElementById("btn-voltar-hub")?.addEventListener("click", (event) => {
      event.preventDefault();
      abrirHubServidores();
    });
  });

  window.carregarHubServidores = carregarHubServidores;
  window.abrirHubServidores = abrirHubServidores;
  window.selecionarServidorHub = selecionarServidor;
  window.alternarAbaHubServidores = alternarAbaHubServidores;
})();
