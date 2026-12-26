(function () {
  let abaHubAtiva = "meus";
  let dadosHub = null;
  let paginaBuscaModpackCriacao = 0;
  let modpackSelecionadoCriacao = null;

  function escaparHtml(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[caractere]);
  }

  function tokenAtual() {
    return localStorage.getItem("mc_painel_token") || "";
  }

  function feedback(texto, tipo = "") {
    const el = document.getElementById("hub-feedback");
    if (!el) return;
    el.textContent = texto;
    el.dataset.tipo = tipo;
    if (tipo === "erro" && texto) {
      window.notificarGlobal?.("Não foi possível concluir", texto, "erro");
    }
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

  function chaveHistoricoServidores() {
    const username = window.__USUARIO_ATUAL__?.username || "usuario";
    return `mc_hub_recent_servers:${username}`;
  }

  function lerHistoricoServidores() {
    const chave = chaveHistoricoServidores();
    const salvo = localStorage.getItem(chave);
    if (!salvo) return [];
    try {
      const historico = JSON.parse(salvo);
      return Array.isArray(historico)
        ? historico.filter((item) => item && typeof item === "object" && item.id != null)
        : [];
    } catch (erro) {
      localStorage.removeItem(chave);
      return [];
    }
  }

  function registrarServidorAcessado(servidor) {
    const historico = lerHistoricoServidores().filter((item) => String(item.id) !== String(servidor.id));
    historico.unshift({ id: String(servidor.id), acessado_em: Date.now() });
    localStorage.setItem(chaveHistoricoServidores(), JSON.stringify(historico.slice(0, 5)));
  }

  function servidoresRecentes(dados) {
    const servidoresDisponiveis = new Map([
      ...(dados.meus_servidores || []),
      ...(dados.servidores_autorizados || []),
      ...(dados.servidores_comunidade || []),
    ].map((servidor) => [String(servidor.id), servidor]));
    return lerHistoricoServidores()
      .map((item) => ({
        servidor: servidoresDisponiveis.get(String(item.id)),
        acessadoEm: Number(item.acessado_em) || 0,
      }))
      .filter((item) => item.servidor)
      .sort((a, b) => b.acessadoEm - a.acessadoEm)
      .slice(0, 5)
      .map((item) => item.servidor);
  }

  function criarCard(servidor, comunidade, dados, statusElements, proprio = false, recente = false) {
    const card = document.createElement("article");
    card.className = "hub-server-card";

    const icone = document.createElement("div");
    icone.className = "hub-server-icon";
    icone.setAttribute("aria-hidden", "true");
    icone.textContent = "⬡";

    const conteudo = document.createElement("div");
    conteudo.className = "hub-card-content";
    const titulo = document.createElement("h3");
    titulo.className = "hub-card-title";
    titulo.textContent = servidor.nome;

    const status = document.createElement("div");
    status.className = "hub-card-status";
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
    meta.className = "hub-card-meta";
    const mp = servidor.modpack || {};
    meta.textContent = [
      servidor.versao_mc || "Versão não informada",
      (servidor.loader || "vanilla").toUpperCase(),
      mp.nome_modpack,
    ].filter(Boolean).join(" · ");

    const badges = document.createElement("div");
    badges.className = "hub-card-badges";
    const dono = document.createElement("span");
    const ehMeu = proprio || servidor.dono === window.__USUARIO_ATUAL__?.username;
    const estaNaComunidade = comunidade || (dados.servidores_comunidade || [])
      .some((item) => String(item.id) === String(servidor.id));
    dono.textContent = ehMeu
      ? "Meu servidor"
      : estaNaComunidade
        ? "Comunidade"
        : `Compartilhado por ${servidor.dono || "usuário"}`;
    badges.appendChild(dono);
    if (servidor.ocultado_por_admin) {
      const avisoOculto = document.createElement("span");
      avisoOculto.textContent = "Oculto pelo administrador";
      badges.appendChild(avisoOculto);
    }

    const acoes = document.createElement("div");
    acoes.className = "hub-card-actions";
    acoes.appendChild(criarBotao(
      recente ? "Continuar" : proprio ? "Gerenciar" : "Abrir",
      "hub-play-button",
      () => selecionarServidor(servidor)
    ));

    if (proprio) {
      const renomear = criarBotao(
        "Renomear",
        "hub-secondary-button",
        () => renomearServidor(servidor)
      );
      const publicar = Boolean(servidor.visivel_comunidade);
      const alternarVisibilidade = criarBotao(
        publicar ? "Tornar privado" : "Publicar na comunidade",
        "hub-secondary-button",
        () => alterarVisibilidade(servidor, !publicar)
      );
      acoes.append(renomear, alternarVisibilidade);
    }

    if (dados.eh_admin && comunidade) {
      acoes.appendChild(criarBotao(
        servidor.ocultado_por_admin ? "Exibir na comunidade" : "Ocultar da comunidade",
        "hub-secondary-button",
        () => moderarServidor(servidor, !servidor.ocultado_por_admin)
      ));
    }

    conteudo.append(titulo, status, meta, badges);
    card.append(icone, conteudo, acoes);
    return card;
  }

  function desenharLista(elemento, servidores, comunidade, dados, statusElements, vazio, proprio = false, recente = false) {
    elemento.replaceChildren();
    if (!servidores.length) {
      const mensagem = document.createElement("p");
      mensagem.className = "hub-empty-state";
      mensagem.textContent = vazio;
      elemento.appendChild(mensagem);
      return;
    }
    servidores.forEach((srv) => elemento.appendChild(criarCard(srv, comunidade, dados, statusElements, proprio, recente)));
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
    if (!document.getElementById("lista-hub-servidores")) return false;

    feedback("Carregando servidores...");
    try {
      const dados = await api("/api/servidores");
      window.__HUB_SERVIDORES__ = dados;
      dadosHub = dados;
      alternarAbaHubServidores(abaHubAtiva);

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
      feedback("");
      return true;
    } catch (erro) {
      feedback(`Não foi possível carregar servidores: ${erro.message}`, "erro");
      return false;
    }
  }

  function servidoresDaAba(dados) {
    if (abaHubAtiva === "compartilhados") {
      return dados.servidores_autorizados || [];
    }
    if (abaHubAtiva === "comunidade") {
      return dados.servidores_comunidade || [];
    }
    return dados.meus_servidores || [];
  }

  function atualizarContagemAba(id, quantidade) {
    const elemento = document.getElementById(id);
    if (elemento) elemento.textContent = quantidade ? ` ${quantidade}` : "";
  }

  function atualizarListasHub() {
    if (!dadosHub) return;
    const lista = document.getElementById("lista-hub-servidores");
    const recentes = document.getElementById("lista-hub-recentes");
    if (!lista || !recentes) return;

    const statusElements = new Map();
    const meus = dadosHub.meus_servidores || [];
    const compartilhados = dadosHub.servidores_autorizados || [];
    const comunidade = dadosHub.servidores_comunidade || [];
    const servidores = servidoresDaAba(dadosHub);
    const abaPropria = abaHubAtiva === "meus";
    const abaComunidade = abaHubAtiva === "comunidade";

    atualizarContagemAba("hub-count-meus", meus.length);
    atualizarContagemAba("hub-count-compartilhados", compartilhados.length);
    atualizarContagemAba("hub-count-comunidade", comunidade.length);
    desenharLista(
      lista,
      servidores,
      abaComunidade,
      dadosHub,
      statusElements,
      abaPropria ? "Você ainda não criou servidores." : abaComunidade
        ? "Ainda não há servidores publicados na comunidade."
        : "Nenhum servidor foi compartilhado com você.",
      abaPropria
    );
    desenharLista(
      recentes,
      servidoresRecentes(dadosHub),
      false,
      dadosHub,
      statusElements,
      "Os servidores em que você entrar aparecerão aqui.",
      false,
      true
    );

    const servidoresStatus = new Map();
    [...meus, ...compartilhados, ...comunidade].forEach((servidor) => {
      servidoresStatus.set(String(servidor.id), servidor);
    });
    servidoresStatus.forEach((servidor, id) => {
      if (statusElements.has(id)) carregarStatusHub(servidor, statusElements.get(id));
    });
  }

  function alternarAbaHubServidores(aba) {
    abaHubAtiva = ["meus", "compartilhados", "comunidade"].includes(aba) ? aba : "meus";
    ["meus", "compartilhados", "comunidade"].forEach((categoria) => {
      const botao = document.getElementById(`btn-hub-tab-${categoria}`);
      const ativo = categoria === abaHubAtiva;
      botao?.classList.toggle("hub-tab-ativo", ativo);
      botao?.setAttribute("aria-selected", String(ativo));
    });
    atualizarListasHub();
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
      document.getElementById("hub-tela-criar-servidor")?.classList.add("hidden");
      const recarregou = await carregarHubServidores();
      if (!recarregou) {
        feedback(`Servidor "${dados.servidor.nome}" criado, mas não foi possível atualizar a lista.`, "erro");
        return;
      }
      const mensagem = `Servidor "${dados.servidor.nome}" criado. Use Gerenciar e depois Iniciar para ligá-lo.`;
      feedback(mensagem);
      window.notificarGlobal?.("Servidor criado", mensagem, "sucesso");
    } catch (erro) {
      feedback(`Não foi possível criar o servidor: ${erro.message}`, "erro");
    } finally {
      window.clearInterval(temporizadorProgresso);
      progresso?.classList.add("hidden");
      progresso?.removeAttribute("aria-busy");
      botao.disabled = false;
    }
  }

  function abrirTelaCriacaoServidor() {
    const tela = document.getElementById("hub-tela-criar-servidor");
    if (!tela) return;
    document.getElementById("hub-servidores-container")?.classList.add("hidden");
    tela.classList.remove("hidden");
    document.getElementById("opcoes-criar-servidor")?.classList.remove("hidden");
    document.getElementById("form-criar-servidor")?.classList.add("hidden");
    document.getElementById("painel-criar-servidor-modpack")?.classList.add("hidden");
    modpackSelecionadoCriacao = null;
    document.getElementById("resultados-novo-modpack")?.replaceChildren();
    document.getElementById("modpack-selecionado-criacao")?.classList.add("hidden");
    const confirmar = document.getElementById("btn-confirmar-criar-modpack");
    if (confirmar) confirmar.disabled = true;
  }

  function voltarAoHubCriacaoServidor() {
    document.getElementById("hub-tela-criar-servidor")?.classList.add("hidden");
    document.getElementById("hub-servidores-container")?.classList.remove("hidden");
  }

  function limparSelecaoModpackCriacao() {
    modpackSelecionadoCriacao = null;
    document.getElementById("modpack-selecionado-criacao")?.classList.add("hidden");
    const botao = document.getElementById("btn-confirmar-criar-modpack");
    if (botao) botao.disabled = true;
  }

  async function buscarModpackParaCriacao(pagina = 0) {
    const box = document.getElementById("resultados-novo-modpack");
    if (!box) return;
    paginaBuscaModpackCriacao = Math.max(0, pagina);
    const query = document.getElementById("busca-novo-modpack")?.value.trim() || "";
    const versao = document.getElementById("novo-mp-versao")?.value.trim() || "";
    const loader = document.getElementById("novo-mp-loader")?.value || "fabric";
    if (!query) {
      box.innerHTML = '<p class="text-sm text-slate-400">Digite o nome do modpack que deseja encontrar.</p>';
      return;
    }

    box.innerHTML = '<p class="text-sm text-slate-400">Buscando modpacks no Modrinth...</p>';
    try {
      const limite = 20;
      const params = new URLSearchParams({
        q: query,
        versao_mc: versao,
        loader,
        limite: String(limite),
        offset: String(paginaBuscaModpackCriacao * limite),
      });
      const dados = await api(`/api/servidores/modrinth/buscar?${params}`);
      const resultados = dados.resultados || [];
      const total = Number(dados.total || 0);
      const paginas = Math.ceil(total / limite);
      if (!resultados.length) {
        box.innerHTML = '<p class="rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm text-slate-400">Nenhum modpack compatível foi encontrado. Confira a versão e o loader.</p>';
        return;
      }

      box.innerHTML = `
        <p class="text-xs text-slate-400">${total.toLocaleString()} resultados · Página ${paginaBuscaModpackCriacao + 1} de ${paginas}</p>
        <div class="space-y-2">${resultados.map((item, index) => `
          <article class="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3">
            ${item.icone
              ? `<img class="h-11 w-11 rounded-lg object-cover" src="${escaparHtml(item.icone)}" alt="" loading="lazy" />`
              : '<div class="grid h-11 w-11 place-items-center rounded-lg bg-slate-800 text-xl">📦</div>'}
            <div class="min-w-0 flex-1">
              <h3 class="truncate text-sm font-bold text-white">${escaparHtml(item.titulo)}</h3>
              <p class="mt-0.5 text-xs text-slate-400">por ${escaparHtml(item.autor || "Autor desconhecido")} · ${Number(item.downloads || 0).toLocaleString()} downloads</p>
              <p class="mt-1 text-xs text-slate-300">${escaparHtml(item.descricao || "")}</p>
            </div>
            <button type="button" data-selecionar-modpack="${index}"
              class="min-h-10 rounded-lg border border-emerald-500/60 px-3 py-2 text-xs font-bold text-emerald-300">Selecionar</button>
          </article>`).join("")}</div>
        <nav class="flex items-center justify-center gap-3 pt-2" aria-label="Paginação dos modpacks">
          <button type="button" data-modpack-pagina="anterior" ${paginaBuscaModpackCriacao === 0 ? "disabled" : ""}
            class="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 disabled:opacity-40">← Anterior</button>
          <span class="text-sm text-slate-400">${paginaBuscaModpackCriacao + 1} / ${paginas}</span>
          <button type="button" data-modpack-pagina="proxima" ${paginaBuscaModpackCriacao + 1 >= paginas ? "disabled" : ""}
            class="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 disabled:opacity-40">Próxima →</button>
        </nav>`;

      box.querySelectorAll("[data-selecionar-modpack]").forEach((botao) => {
        const projeto = resultados[Number(botao.dataset.selecionarModpack)];
        botao.addEventListener("click", () => {
          modpackSelecionadoCriacao = projeto;
          const aviso = document.getElementById("modpack-selecionado-criacao");
          aviso.textContent = `Selecionado: ${projeto.titulo} · ${versao} · ${loader.toUpperCase()}`;
          aviso.classList.remove("hidden");
          document.getElementById("btn-confirmar-criar-modpack").disabled = false;
        });
      });
      box.querySelector('[data-modpack-pagina="anterior"]')?.addEventListener(
        "click",
        () => buscarModpackParaCriacao(paginaBuscaModpackCriacao - 1),
      );
      box.querySelector('[data-modpack-pagina="proxima"]')?.addEventListener(
        "click",
        () => buscarModpackParaCriacao(paginaBuscaModpackCriacao + 1),
      );
    } catch (erro) {
      box.innerHTML = `<p class="rounded-lg border border-red-800/60 bg-red-950/30 p-4 text-sm text-red-200">${escaparHtml(erro.message)}</p>`;
      window.notificarGlobal?.("Busca de modpacks falhou", erro.message, "erro");
    }
  }

  async function criarServidorComModpack() {
    if (!modpackSelecionadoCriacao) {
      window.notificarGlobal?.("Selecione um modpack", "Pesquise e selecione um modpack antes de continuar.", "info");
      return;
    }
    const aceiteEula = document.getElementById("novo-mp-eula");
    if (!aceiteEula.checked) {
      aceiteEula.focus();
      window.notificarGlobal?.("Aceite do EULA necessário", "Aceite o EULA do Minecraft para criar o servidor.", "info");
      return;
    }
    const nomeServidor = document.getElementById("novo-mp-nome").value.trim();
    const versaoMinecraft = document.getElementById("novo-mp-versao").value.trim();
    if (!nomeServidor || !versaoMinecraft) {
      window.notificarGlobal?.(
        "Dados obrigatórios",
        "Informe o nome do servidor e a versão do Minecraft.",
        "info",
      );
      return;
    }
    const botao = document.getElementById("btn-confirmar-criar-modpack");
    const progresso = document.getElementById("hub-progresso-modpack");
    const progressoTexto = document.getElementById("hub-progresso-modpack-texto");
    botao.disabled = true;
    progresso?.classList.remove("hidden");
    progresso?.setAttribute("aria-busy", "true");
    progressoTexto.textContent = `Criando o servidor e instalando ${modpackSelecionadoCriacao.titulo}...`;
    try {
      const dados = await api("/api/servidores/com-modpack", {
        method: "POST",
        body: JSON.stringify({
          nome: nomeServidor,
          projeto_id_ou_slug: modpackSelecionadoCriacao.slug || modpackSelecionadoCriacao.project_id,
          versao_mc: versaoMinecraft,
          loader: document.getElementById("novo-mp-loader").value,
          aceitar_eula: true,
          visivel_comunidade: document.getElementById("novo-mp-visivel").checked,
        }),
      });
      document.getElementById("painel-criar-servidor-modpack").querySelectorAll("input").forEach((input) => {
        if (input.type === "checkbox") input.checked = false;
        else input.value = "";
      });
      voltarAoHubCriacaoServidor();
      const recarregou = await carregarHubServidores();
      if (!recarregou) {
        feedback(`Servidor "${dados.servidor.nome}" criado, mas não foi possível atualizar a lista.`, "erro");
        return;
      }
      const mensagem = `Servidor "${dados.servidor.nome}" criado com o modpack ${dados.modpack} (${dados.mods_instalados?.length || 0} mods).`;
      feedback(mensagem);
      window.notificarGlobal?.("Servidor criado com modpack", mensagem, "sucesso");
    } catch (erro) {
      feedback(`Não foi possível criar o servidor com modpack: ${erro.message}`, "erro");
    } finally {
      progresso?.classList.add("hidden");
      progresso?.removeAttribute("aria-busy");
      botao.disabled = !modpackSelecionadoCriacao;
    }
  }

  function selecionarServidor(servidor) {
    registrarServidorAcessado(servidor);
    document.getElementById("hub-tela-criar-servidor")?.classList.add("hidden");
    localStorage.setItem("mc_servidor_ativo_id", servidor.id);
    window.__SERVIDOR_ATIVO__ = servidor;
    window.dispatchEvent(new CustomEvent("servidor-ativo-alterado", { detail: servidor }));
    document.getElementById("hub-servidores-container")?.classList.add("hidden");
    document.getElementById("app-shell")?.classList.remove("hidden");
    if (typeof window.abrirPainelServidor === "function") window.abrirPainelServidor();
  }

  function abrirHubServidores() {
    abaHubAtiva = "meus";
    localStorage.removeItem("mc_servidor_ativo_id");
    window.__SERVIDOR_ATIVO__ = null;
    window.dispatchEvent(new CustomEvent("servidor-ativo-alterado", { detail: null }));
    document.getElementById("app-shell")?.classList.add("hidden");
    document.getElementById("hub-servidores-container")?.classList.remove("hidden");
    document.getElementById("hub-tela-criar-servidor")?.classList.add("hidden");
    alternarAbaHubServidores("meus");
    return carregarHubServidores();
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("form-criar-servidor")?.addEventListener("submit", criarServidor);
    document.getElementById("btn-hub-novo-servidor")?.addEventListener("click", abrirTelaCriacaoServidor);
    document.getElementById("btn-voltar-criar-servidor")?.addEventListener("click", voltarAoHubCriacaoServidor);
    document.getElementById("btn-criar-servidor-versao")?.addEventListener("click", () => {
      document.getElementById("opcoes-criar-servidor")?.classList.add("hidden");
      document.getElementById("form-criar-servidor")?.classList.remove("hidden");
    });
    document.getElementById("btn-criar-servidor-modpack")?.addEventListener("click", () => {
      document.getElementById("opcoes-criar-servidor")?.classList.add("hidden");
      document.getElementById("painel-criar-servidor-modpack")?.classList.remove("hidden");
    });
    document.getElementById("btn-buscar-novo-modpack")?.addEventListener("click", () => buscarModpackParaCriacao());
    document.getElementById("busca-novo-modpack")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        buscarModpackParaCriacao();
      }
    });
    document.getElementById("btn-confirmar-criar-modpack")?.addEventListener("click", criarServidorComModpack);
    document.getElementById("novo-mp-loader")?.addEventListener("change", limparSelecaoModpackCriacao);
    document.getElementById("novo-mp-versao")?.addEventListener("input", limparSelecaoModpackCriacao);
    document.getElementById("busca-novo-modpack")?.addEventListener("input", limparSelecaoModpackCriacao);
    document.getElementById("btn-hub-usuarios")?.addEventListener("click", () => {
      document.getElementById("hub-servidores-container")?.classList.add("hidden");
      document.getElementById("app-shell")?.classList.remove("hidden");
      window.abrirUsuariosDireto?.();
    });
  });

  window.carregarHubServidores = carregarHubServidores;
  window.abrirHubServidores = abrirHubServidores;
  window.selecionarServidorHub = selecionarServidor;
  window.alternarAbaHubServidores = alternarAbaHubServidores;
})();
