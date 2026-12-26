(function () {
  let tipoPesquisaModrinth = "mod";
  let paginaModrinth = 0;
  let modsAdicionadosRecentemente = new Set();
  const tokenAtual = () => localStorage.getItem("mc_painel_token") || "";
  const servidorId = () => localStorage.getItem("mc_servidor_ativo_id") || "";
  const escapar = (valor) => String(valor ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);

  function servidorSelecionado() {
    const id = servidorId();
    const dados = window.__HUB_SERVIDORES__ || {};
    const todos = [...(dados.meus_servidores || []), ...(dados.servidores_comunidade || [])];
    return window.__SERVIDOR_ATIVO__ || todos.find((s) => s.id === id) || { id };
  }

  function atualizarServidorSelecionado(novoServidor) {
    if (!novoServidor) return;
    const atualizado = { ...servidorSelecionado(), ...novoServidor };
    window.__SERVIDOR_ATIVO__ = atualizado;
    const dados = window.__HUB_SERVIDORES__ || {};
    for (const chave of ["meus_servidores", "servidores_comunidade"]) {
      const lista = dados[chave] || [];
      const indice = lista.findIndex((servidor) => servidor.id === atualizado.id);
      if (indice >= 0) lista[indice] = atualizado;
    }
  }

  function ehSomenteLeitura(servidor) {
    return !Boolean(window.__NAVEGACAO__?.eh_admin)
      && !(servidor.permissoes_usuario || []).includes("mods");
  }

  function mensagemErro(dados, padrao) {
    const detalhe = dados?.detail;
    if (typeof detalhe === "string") return detalhe;
    if (Array.isArray(detalhe)) {
      return detalhe.map((item) => {
        if (typeof item === "string") return item;
        const local = Array.isArray(item?.loc) ? `${item.loc.join(".")}: ` : "";
        return `${local}${item?.msg || JSON.stringify(item)}`;
      }).join("; ");
    }
    if (detalhe && typeof detalhe === "object") {
      return detalhe.message || detalhe.msg || detalhe.error || JSON.stringify(detalhe);
    }
    return padrao;
  }

  async function requisicao(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (tokenAtual()) headers.set("Authorization", `Bearer ${tokenAtual()}`);
    if (typeof options.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const resp = await fetch(`/api/servidores/${encodeURIComponent(servidorId())}/modpacks${path}`, {
      ...options,
      headers,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(mensagemErro(data, `Falha HTTP ${resp.status}`));
    return data;
  }

  async function requisicaoUploadComProgresso(formData, aoProgredir) {
    if (typeof enviarFormularioComProgresso !== "function") {
      throw new Error("O envio com acompanhamento de progresso não está disponível.");
    }
    const url = `/api/servidores/${encodeURIComponent(servidorId())}/modpacks/montar-customizado`;
    const resp = await enviarFormularioComProgresso(url, formData, aoProgredir);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(mensagemErro(data, `Falha HTTP ${resp.status}`));
    return data;
  }

  function definirStatus(texto, erro = false) {
    const el = document.getElementById("status-modpack-servidor");
    if (el) {
      el.textContent = texto;
      el.className = erro ? "text-sm text-red-300" : "text-sm text-slate-400";
    }
    if (erro) {
      window.notificarGlobal?.("Não foi possível concluir", texto, "erro");
    } else if (/(foi adicionado|atualizad[oa]|instalad[oa]|modpack salvo|removid[oa]|restaurad[oa]|estão atualizados|disponível\(is\))/i.test(texto)) {
      window.notificarGlobal?.("Operação concluída", texto, "sucesso");
    }
  }

  function marcarModsAdicionados(arquivos) {
    modsAdicionadosRecentemente = new Set((arquivos || []).filter(Boolean));
  }

  function atualizarResumoModpack(modpack) {
    const el = document.getElementById("modpack-atual-nome");
    if (!el) return;
    el.textContent = modpack?.nome_modpack
      ? `Modpack: ${modpack.nome_modpack}`
      : "Gerencie os mods instalados neste servidor.";
  }

  function renderizarListaMods(mods, somenteLeitura) {
    const tbody = document.getElementById("lista-mods-servidor");
    if (!tbody) return;
    if (!mods.length) {
      tbody.innerHTML = `
        <div class="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 px-5 py-10 text-center">
          <div class="mb-2 text-3xl">🧩</div>
          <p class="font-semibold text-slate-200">Nenhum mod instalado ainda</p>
          <p class="mt-1 text-sm text-slate-400">Abra a pesquisa para adicionar mods ou modpacks compatíveis.</p>
        </div>`;
      return;
    }
    tbody.innerHTML = mods.map((mod) => `
      <article class="installed-mod-row grid items-center gap-3 border-b border-slate-800/80 px-3 py-3 last:border-0">
        <div class="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-xl">🧩</div>
        <div class="min-w-0">
          <div class="truncate text-sm font-bold text-slate-100">${escapar(mod.nome || mod.id || mod.arquivo)}</div>
          ${modsAdicionadosRecentemente.has(mod.arquivo)
            ? '<span class="mt-1 inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">Adicionado agora</span>'
            : ""}
          <div class="truncate text-xs text-slate-500">${escapar(mod.arquivo)} · ${Number(mod.tamanho_mb || 0).toFixed(2)} MB</div>
        </div>
        <div class="min-w-0">
          <div class="truncate text-xs font-semibold text-slate-200">${escapar(mod.versao || "Versão desconhecida")}</div>
          <div class="text-xs ${mod.ativo ? "text-emerald-300" : "text-slate-500"}">${mod.ativo ? "Ativo" : "Desativado"}</div>
        </div>
        <div class="flex flex-wrap justify-end gap-1.5">${somenteLeitura ? "" : `
          ${mod.atualizacao ? `<button type="button" data-atualizar-mod="${escapar(mod.arquivo)}"
            class="rounded-lg bg-amber-700 px-2.5 py-1.5 text-xs font-semibold text-white">Atualizar</button>` : ""}
          <button type="button" data-alternar-mod="${escapar(mod.arquivo)}"
            class="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200">${mod.ativo ? "Desativar" : "Ativar"}</button>
          ${mod.arquivo.endsWith(".jar") ? `<button type="button" data-remover-mod="${escapar(mod.arquivo)}"
            class="rounded-lg bg-red-950/50 px-2.5 py-1.5 text-xs font-semibold text-red-200" aria-label="Remover ${escapar(mod.nome || mod.arquivo)}">Remover</button>` : ""}`}</div>
      </article>
    `).join("");
    tbody.querySelectorAll("[data-alternar-mod]").forEach((botao) => {
      botao.addEventListener("click", () => alternarEstadoMod(botao.dataset.alternarMod));
    });
    tbody.querySelectorAll("[data-atualizar-mod]").forEach((botao) => {
      const mod = mods.find((item) => item.arquivo === botao.dataset.atualizarMod);
      botao.addEventListener("click", () => atualizarMod(mod));
    });
    tbody.querySelectorAll("[data-remover-mod]").forEach((botao) => {
      botao.addEventListener("click", () => removerMod(botao.dataset.removerMod));
    });
  }

  async function carregarMods(mostrarErro = true) {
    try {
      const busca = document.getElementById("filtro-mods-servidor")?.value || "";
      const somenteLeitura = ehSomenteLeitura(servidorSelecionado());
      let mods;
      if (somenteLeitura) {
        const dados = await requisicao("/mods");
        const termo = busca.toLocaleLowerCase();
        mods = (dados.mods || []).filter((mod) => mod.arquivo.toLocaleLowerCase().includes(termo));
      } else {
        const resp = await fetch(`/api/mods/?busca=${encodeURIComponent(busca)}`);
        const dados = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
        mods = dados.mods || [];
      }
      renderizarListaMods(mods, somenteLeitura);
      const contador = document.getElementById("contador-mods-servidor");
      if (contador) contador.textContent = `${mods.length} mod(s)`;
      return true;
    } catch (erro) {
      if (mostrarErro) definirStatus(`Não foi possível carregar os mods: ${erro.message}`, true);
      return false;
    }
  }

  async function alternarEstadoMod(nome) {
    try {
      const resp = await fetch(`/api/mods/alternar/${encodeURIComponent(nome)}`, { method: "POST" });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
      if (!(await carregarMods(false))) {
        definirStatus(`O estado do mod ${nome} foi alterado, mas não foi possível atualizar a lista.`, true);
        return;
      }
      definirStatus(`Estado do mod ${nome} atualizado.`);
    } catch (erro) {
      definirStatus(erro.message, true);
    }
  }

  async function removerMod(nome) {
    if (!confirm(`Remover ${nome} do servidor?`)) return;
    try {
      await requisicao(`/mods/${encodeURIComponent(nome)}`, { method: "DELETE" });
      if (!(await carregarMods(false))) {
        definirStatus(`O mod ${nome} foi removido, mas não foi possível atualizar a lista.`, true);
        return;
      }
      definirStatus(`Mod ${nome} removido. Reinicie o servidor para aplicar.`);
    } catch (erro) {
      definirStatus(`Não foi possível remover ${nome}: ${erro.message}`, true);
    }
  }

  async function verificarAtualizacoesMods() {
    const versao = document.getElementById("versao-mc-mods")?.value.trim() || "";
    definirStatus("Verificando atualizações no Modrinth...");
    try {
      const params = new URLSearchParams();
      if (versao) params.set("mc_version", versao);
      const loader = servidorSelecionado().loader;
      if (loader) params.set("loader", loader);
      const resp = await fetch(`/api/mods/checar-updates?${params}`);
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
      renderizarListaMods(dados.mods || [], ehSomenteLeitura(servidorSelecionado()));
      const contador = document.getElementById("contador-mods-servidor");
      if (contador) contador.textContent = `${dados.mods?.length || 0} mod(s)`;
      definirStatus(dados.total_updates
        ? `${dados.total_updates} atualização(ões) disponível(is).`
        : "Todos os mods estão atualizados para esta versão.");
    } catch (erro) {
      definirStatus(`Erro ao verificar atualizações: ${erro.message}`, true);
    }
  }

  async function atualizarMod(mod) {
    if (!mod?.atualizacao) return;
    definirStatus(`Atualizando ${mod.nome}...`);
    try {
      const resp = await fetch("/api/mods/atualizar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          arquivo_atual: mod.arquivo,
          url_download: mod.atualizacao.url_download,
          novo_nome_arquivo: mod.atualizacao.novo_arquivo,
        }),
      });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
      if (!(await carregarMods(false))) {
        definirStatus(`O mod foi atualizado para ${dados.novo_arquivo}, mas não foi possível atualizar a lista.`, true);
        return;
      }
      definirStatus(`Mod atualizado para ${dados.novo_arquivo}. Reinicie o servidor para aplicar.`);
    } catch (erro) {
      definirStatus(`Falha ao atualizar ${mod.nome}: ${erro.message}`, true);
    }
  }

  async function buscarModrinth(pagina = 0) {
    const query = document.getElementById("busca-modrinth-q").value.trim();
    const versao = document.getElementById("busca-modrinth-mc").value.trim();
    const loader = document.getElementById("busca-modrinth-loader").value;
    const limite = Number(document.getElementById("busca-modrinth-limite")?.value || 20);
    const ordenar = document.getElementById("busca-modrinth-ordenar")?.value || "relevance";
    const categoria = document.getElementById("busca-modrinth-categoria")?.value || "";
    const ambiente = document.getElementById("busca-modrinth-ambiente")?.value || "";
    const box = document.getElementById("resultados-modrinth");
    const paginacaoTopo = document.getElementById("paginacao-modrinth-top");
    paginaModrinth = Math.max(0, pagina);
    if (!query) {
      definirStatus("Digite o nome do projeto que deseja encontrar.", true);
      return;
    }
    paginacaoTopo?.classList.add("hidden");
    if (paginacaoTopo) paginacaoTopo.replaceChildren();
    box.innerHTML = '<p class="text-sm text-slate-400">Buscando no Modrinth...</p>';
    try {
      const params = new URLSearchParams({
        q: query,
        tipo: tipoPesquisaModrinth,
        limite: String(limite),
        offset: String(paginaModrinth * limite),
        ordenar,
      });
      if (versao) params.set("versao_mc", versao);
      if (loader) params.set("loader", loader);
      if (categoria) params.set("categoria", categoria);
      if (ambiente) params.set("ambiente", ambiente);
      const dados = await requisicao(`/buscar-modrinth?${params}`);
      const resultados = dados.resultados || [];
      const total = Number(dados.total ?? resultados.length);
      const paginas = Math.ceil(total / limite);
      if (!resultados.length) {
        box.innerHTML = '<p class="rounded-xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-400">Nenhum resultado compatível. Tente outro nome ou ajuste os filtros de versão e loader.</p>';
        return;
      }
      const botoesPagina = [];
      const paginasVisiveis = new Set([0, paginas - 1]);
      for (let indice = Math.max(0, paginaModrinth - 1); indice <= Math.min(paginas - 1, paginaModrinth + 1); indice += 1) {
        paginasVisiveis.add(indice);
      }
      let paginaAnterior = -1;
      [...paginasVisiveis].sort((a, b) => a - b).forEach((indice) => {
        if (paginaAnterior >= 0 && indice - paginaAnterior > 1) {
          botoesPagina.push('<span class="px-1 text-slate-500" aria-hidden="true">…</span>');
        }
        const paginaAtual = indice === paginaModrinth;
        botoesPagina.push(`<button type="button" data-pagina-modrinth="${indice}" aria-current="${paginaAtual ? "page" : "false"}"
          aria-label="Página ${indice + 1}${paginaAtual ? ", página atual" : ""}"
          class="modrinth-page-button h-9 min-w-9 rounded-full px-2.5 text-sm font-bold ${paginaAtual ? "text-emerald-950" : "text-slate-300 hover:bg-slate-800"}">${indice + 1}</button>`);
        paginaAnterior = indice;
      });
      const renderizarPaginacao = (mostrarStatus) => `
        <nav class="flex flex-wrap items-center justify-center gap-1 py-1" aria-label="Paginação dos resultados">
          ${mostrarStatus ? `<span class="mr-2 text-xs font-medium text-slate-400">Página ${paginaModrinth + 1} de ${paginas}</span>` : ""}
          <button type="button" data-pagina-modrinth="${paginaModrinth - 1}" ${paginaModrinth === 0 ? "disabled" : ""}
            class="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 disabled:cursor-not-allowed disabled:opacity-40">←</button>
          ${botoesPagina.join("")}
          <button type="button" data-pagina-modrinth="${paginaModrinth + 1}" ${paginaModrinth + 1 >= paginas ? "disabled" : ""}
            class="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 disabled:cursor-not-allowed disabled:opacity-40">→</button>
        </nav>`;
      if (paginacaoTopo) {
        paginacaoTopo.innerHTML = renderizarPaginacao(true);
        paginacaoTopo.classList.remove("hidden");
      }
      const inicio = paginaModrinth * limite + 1;
      const fim = Math.min((paginaModrinth + 1) * limite, total);
      box.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>Exibindo ${inicio.toLocaleString()}–${fim.toLocaleString()} de ${total.toLocaleString()} resultados</span>
          <span>Página ${paginaModrinth + 1} de ${paginas}</span>
        </div>
        ${resultados.map((item, index) => `
        <article class="modrinth-project-card grid items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 p-3 sm:p-4">
          ${item.icone
            ? `<img class="h-12 w-12 rounded-xl border border-slate-700 object-cover" src="${escapar(item.icone)}" alt="" loading="lazy" />`
            : '<div class="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-2xl">🧩</div>'}
          <div class="min-w-0">
            <h3 class="text-base font-bold text-white">${escapar(item.titulo)} <span class="text-xs font-normal text-slate-500">por ${escapar(item.autor || "Autor desconhecido")}</span></h3>
            <p class="mt-1 line-clamp-2 text-sm text-slate-300">${escapar(item.descricao || "")}</p>
            <div class="mt-2 flex flex-wrap gap-1.5">
              ${(item.categorias || []).slice(0, 5).map((tag) => `<span class="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">${escapar(tag)}</span>`).join("")}
              <span class="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">${Number(item.downloads || 0).toLocaleString()} downloads</span>
            </div>
          </div>
          <button type="button" data-instalar-modrinth="${index}"
            class="min-h-10 rounded-lg border border-emerald-500/60 px-3 py-2 text-sm font-bold text-emerald-300 hover:bg-emerald-500/10">${tipoPesquisaModrinth === "mod" ? "+ Adicionar" : "Ver requisitos"}</button>
        </article>
        `).join("")}
        ${renderizarPaginacao(false)}`;
      box.querySelectorAll("[data-instalar-modrinth]").forEach((botao) => {
        const projeto = resultados[Number(botao.dataset.instalarModrinth)];
        botao.addEventListener("click", () => tipoPesquisaModrinth === "mod"
          ? instalarModIndividual(projeto)
          : instalarModrinth(projeto));
      });
      document.querySelectorAll("#resultados-modrinth [data-pagina-modrinth], #paginacao-modrinth-top [data-pagina-modrinth]").forEach((botao) => {
        botao.addEventListener("click", () => buscarModrinth(Number(botao.dataset.paginaModrinth)));
      });
    } catch (erro) {
      box.innerHTML = `<p class="rounded-xl border border-red-800/60 bg-red-950/30 p-4 text-sm text-red-200">${escapar(erro.message)}</p>`;
      definirStatus(`Busca no Modrinth falhou: ${erro.message}`, true);
    }
  }

  function selecionarTipoPesquisa(tipo) {
    tipoPesquisaModrinth = tipo === "mod" ? "mod" : "modpack";
    paginaModrinth = 0;
    document.querySelectorAll("[data-tipo-modrinth]").forEach((botao) => {
      const ativo = botao.dataset.tipoModrinth === tipoPesquisaModrinth;
      botao.classList.toggle("bg-green-600", ativo);
      botao.classList.toggle("text-white", ativo);
      botao.classList.toggle("text-slate-300", !ativo);
      botao.setAttribute("aria-selected", String(ativo));
    });
    const busca = document.getElementById("busca-modrinth-q");
    if (busca) busca.placeholder = tipoPesquisaModrinth === "mod"
      ? "Buscar mods (ex.: Sodium)"
      : "Buscar modpacks (ex.: Adrenaline)";
    document.getElementById("resultados-modrinth").replaceChildren();
  }

  async function instalarModIndividual(projeto) {
    const params = {
      projeto_id_ou_slug: projeto?.slug || projeto?.project_id,
      versao_mc: document.getElementById("busca-modrinth-mc").value.trim(),
      loader: document.getElementById("busca-modrinth-loader").value,
    };
    if (!params.projeto_id_ou_slug) return;
    definirStatus(`Adicionando ${projeto.titulo}...`);
    try {
      const dados = await requisicao("/instalar-mod", {
        method: "POST",
        body: JSON.stringify(params),
      });
      marcarModsAdicionados([dados.arquivo]);
      document.getElementById("tela-busca-modpack")?.classList.add("hidden");
      document.getElementById("tela-modpack-manual")?.classList.add("hidden");
      document.getElementById("tela-mods-instalados")?.classList.remove("hidden");
      if (!(await carregarMods(false))) {
        definirStatus(`${dados.projeto} foi instalado, mas a lista de mods não pôde ser atualizada.`, true);
        return;
      }
      definirStatus(`${dados.projeto} foi adicionado à lista. Reinicie o servidor para aplicar.`);
    } catch (erro) {
      definirStatus(`Não foi possível adicionar ${projeto.titulo}: ${erro.message}`, true);
    }
  }

  async function instalarModrinth(projeto) {
    const servidor = servidorSelecionado();
    const nome = projeto?.slug || projeto?.project_id;
    if (!nome) return;
    try {
      const paramsPreview = new URLSearchParams({
        projeto_id_ou_slug: nome,
        versao_mc: document.getElementById("busca-modrinth-mc").value.trim(),
        loader: document.getElementById("busca-modrinth-loader").value,
      });
      definirStatus(`Verificando os requisitos de ${projeto.titulo}...`);
      const preview = await requisicao(`/previsualizar-modrinth?${paramsPreview}`);
      const mudaraInstancia = preview.versao_mc !== String(servidor.versao_mc || "")
        || preview.loader !== String(servidor.loader || "").toLowerCase();
      const alertaVersao = mudaraInstancia
        ? `\n\nMinecraft/loader atual: ${servidor.versao_mc || "?"} · ${servidor.loader || "?"}\nRequisitos: ${preview.versao_mc} · ${preview.loader}\nSerá criada uma nova instância Crafty. O mundo e a instância atual não serão apagados; ela ficará disponível para restauração.`
        : `\n\nVersão necessária: Minecraft ${preview.versao_mc} · ${preview.loader}.`;
      const pergunta = `Substituir o conteúdo de mods do servidor "${servidor.nome}" pelo modpack "${preview.titulo}" (${preview.versao_modpack || "versão atual"})? Todos os mods atuais serão substituídos.${alertaVersao}\n\n${document.getElementById("modpack-criar-backup")?.checked ? "Será criado um backup completo antes da alteração." : "O backup adicional está desativado; a instância anterior continuará preservada em caso de troca de versão."}`;
      if (!confirm(pergunta)) return;

      definirStatus(`Instalando ${preview.titulo}...`);
      const dados = await requisicao("/instalar-modrinth", {
        method: "POST",
        body: JSON.stringify({
          projeto_id_ou_slug: nome,
          versao_mc: preview.versao_mc,
          loader: preview.loader,
          versao_id: preview.versao_id,
          limpar_mods_antigos: true,
          trocar_instancia: mudaraInstancia,
          criar_backup: Boolean(document.getElementById("modpack-criar-backup")?.checked),
        }),
      });
      atualizarServidorSelecionado(dados.servidor);
      marcarModsAdicionados(dados.mods_instalados || []);
      atualizarResumoModpack(dados.servidor?.modpack);
      document.getElementById("tela-busca-modpack")?.classList.add("hidden");
      document.getElementById("tela-mods-instalados")?.classList.remove("hidden");
      document.getElementById("tela-modpack-manual")?.classList.add("hidden");
      document.getElementById("btn-restaurar-instancia")?.classList.toggle("hidden", !dados.rollback_disponivel);
      if (!(await carregarMods(false))) {
        definirStatus("O modpack foi instalado, mas a lista de mods não pôde ser atualizada.", true);
        return;
      }
      definirStatus(`Modpack ${dados.servidor?.modpack?.nome_modpack || projeto.titulo} instalado (${dados.mods_instalados?.length || 0} mods).${dados.backup ? ` Backup: ${dados.backup}.` : ""}${mudaraInstancia ? " A nova instância está parada; inicie-a quando estiver pronto." : ""}`);
    } catch (erro) {
      definirStatus(`Falha ao instalar modpack: ${erro.message}`, true);
    }
  }

  async function limparModpack() {
    const servidor = servidorSelecionado();
    if (!confirm(`Remover todos os arquivos .jar e limpar o modpack de "${servidor.nome}"? O mundo e os dados do servidor serão mantidos.`)) return;
    definirStatus("Limpando os mods do servidor...");
    try {
      const dados = await requisicao("/mods", { method: "DELETE" });
      atualizarServidorSelecionado(dados.servidor);
      atualizarResumoModpack(dados.servidor?.modpack);
      if (!(await carregarMods(false))) {
        definirStatus("Os mods foram removidos, mas a lista não pôde ser atualizada.", true);
        return;
      }
      definirStatus(`${dados.removidos?.length || 0} arquivo(s) de mod removido(s). O mundo foi mantido.`);
    } catch (erro) {
      definirStatus(`Não foi possível limpar o modpack: ${erro.message}`, true);
    }
  }

  async function restaurarInstanciaAnterior() {
    const servidor = servidorSelecionado();
    if (!confirm(`Restaurar a instância Minecraft anterior de "${servidor.nome}"? A instância atual será mantida como opção de retorno.`)) return;
    definirStatus("Restaurando a instância Crafty anterior...");
    try {
      const dados = await requisicao("/restaurar-instancia", { method: "POST" });
      atualizarServidorSelecionado(dados.servidor);
      document.getElementById("btn-restaurar-instancia")?.classList.toggle("hidden", !dados.servidor?.rollback_disponivel);
      await carregarTelaModpack();
      definirStatus(`Instância anterior restaurada: Minecraft ${dados.servidor?.versao_mc || "?"} · ${dados.servidor?.loader || "?"}. Ela está parada; inicie-a quando estiver pronto.`);
    } catch (erro) {
      definirStatus(`Não foi possível restaurar a instância: ${erro.message}`, true);
    }
  }

  async function carregarJarsExistentes() {
    const select = document.getElementById("select-jars-reaproveitar");
    try {
      const dados = await requisicao("/jars-existentes");
      const jars = dados.jars || [];
      select.innerHTML = jars.length ? jars.map((jar) => `
        <option value="${escapar(jar.caminho)}">${escapar(jar.servidor_nome || jar.servidor_id)} · ${escapar(jar.arquivo)}</option>
      `).join("") : '<option disabled>Nenhum mod disponível para reutilizar</option>';
    } catch (erro) {
      definirStatus(`Falha ao carregar mods reaproveitáveis: ${erro.message}`, true);
    }
  }

  function atualizarResumoArquivosCustomizados() {
    const arquivos = Array.from(document.getElementById("custom-mp-arquivos")?.files || []);
    const resumo = document.getElementById("custom-mp-arquivos-resumo");
    const lista = document.getElementById("custom-mp-arquivos-lista");
    if (resumo) {
      resumo.textContent = arquivos.length
        ? `${arquivos.length} arquivo(s) selecionado(s)`
        : "Nenhum arquivo selecionado";
    }
    if (lista) {
      lista.innerHTML = arquivos.length
        ? arquivos.slice(0, 3).map((arquivo) => `
            <span class="max-w-full truncate rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300">${escapar(arquivo.name)}</span>
          `).join("") + (arquivos.length > 3
            ? `<span class="self-center text-xs text-slate-500">+${arquivos.length - 3} mais</span>`
            : "")
        : "";
    }
  }

  async function montarModpack(event) {
    event.preventDefault();
    if (document.getElementById("custom-mp-limpar").checked
      && !confirm("O modpack personalizado substituirá os mods .jar atuais. O mundo será mantido e um backup completo será criado antes da alteração. Continuar?")) return;
    const formData = new FormData();
    formData.set("nome_modpack", document.getElementById("custom-mp-nome").value.trim());
    formData.set("versao_mc", document.getElementById("custom-mp-versao").value.trim());
    formData.set("limpar_mods_antigos", String(document.getElementById("custom-mp-limpar").checked));
    const jars = Array.from(document.getElementById("select-jars-reaproveitar").selectedOptions).map((o) => o.value);
    formData.set("jars_reaproveitados_json", JSON.stringify(jars));
    for (const arquivo of document.getElementById("custom-mp-arquivos").files) {
      formData.append("arquivos", arquivo);
    }
    const painelProgresso = document.getElementById("custom-mp-progresso-painel");
    const barraProgresso = document.getElementById("custom-mp-progresso");
    const textoProgresso = document.getElementById("custom-mp-progresso-texto");
    painelProgresso?.classList.remove("hidden");
    if (barraProgresso) barraProgresso.value = 0;
    definirStatus("Montando modpack customizado...");
    try {
      const dados = await requisicaoUploadComProgresso(formData, (percentual, carregado, total, envioConcluido) => {
        if (percentual !== null) {
          if (barraProgresso) barraProgresso.value = percentual;
          if (textoProgresso) textoProgresso.textContent = `Enviando arquivos: ${percentual}%`;
          definirStatus(`Enviando arquivos do modpack: ${percentual}%`);
        } else if (envioConcluido) {
          barraProgresso?.removeAttribute("value");
          if (textoProgresso) textoProgresso.textContent = "Arquivos enviados; aplicando modpack no servidor...";
          definirStatus("Arquivos enviados; aplicando modpack no servidor...");
        }
      });
      atualizarServidorSelecionado(dados.servidor);
      marcarModsAdicionados(dados.mods_adicionados || []);
      atualizarResumoModpack(dados.servidor?.modpack);
      document.getElementById("tela-busca-modpack")?.classList.add("hidden");
      document.getElementById("tela-mods-instalados")?.classList.remove("hidden");
      document.getElementById("tela-modpack-manual")?.classList.add("hidden");
      if (!(await carregarMods(false))) {
        definirStatus("O modpack foi salvo, mas a lista de mods não pôde ser atualizada.", true);
        return;
      }
      definirStatus(`Modpack salvo. ${dados.mods_adicionados?.length || 0} arquivos adicionados.${dados.backup ? ` Backup: ${dados.backup}.` : ""}`);
    } catch (erro) {
      definirStatus(`Falha ao montar modpack: ${erro.message}`, true);
    } finally {
      painelProgresso?.classList.add("hidden");
    }
  }

  async function carregarTelaModpack() {
    const servidor = servidorSelecionado();
    const somenteLeitura = ehSomenteLeitura(servidor);
    const mp = servidor.modpack || {};
    const temModpack = Boolean(mp.nome_modpack);
    const principal = document.getElementById("conteudo-principal");
    if (!principal) return;
    const versaoMc = servidor.versao_mc || "";
    const loaderAtual = String(servidor.loader || "vanilla").toLowerCase();

    principal.innerHTML = `
      <div class="space-y-5">
        <p id="status-modpack-servidor" class="text-sm text-slate-400">
          ${temModpack
            ? `Modpack atual: ${escapar(mp.nome_modpack)} · ${escapar(mp.versao_mc || servidor.versao_mc || "")}`
            : "Este servidor ainda não tem um modpack instalado."}
        </p>
        ${somenteLeitura ? '<p class="text-xs text-amber-300">Servidor da comunidade em modo somente leitura.</p>' : ""}

        <section id="tela-mods-instalados" class="space-y-5">
          <header class="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <div>
              <h2 class="text-xl font-bold text-white">Mods instalados · ${escapar(servidor.nome)}</h2>
              <p id="modpack-atual-nome" class="mt-1 text-sm text-slate-400">${mp.nome_modpack ? `Modpack: ${escapar(mp.nome_modpack)}` : "Gerencie os mods instalados neste servidor."}</p>
              <p class="mt-1 text-xs text-slate-500">Minecraft ${escapar(servidor.versao_mc || "—")} · ${(servidor.loader || "vanilla").toUpperCase()}</p>
            </div>
            ${somenteLeitura ? "" : `
              <div class="flex flex-wrap items-center gap-2">
                <input id="versao-mc-mods" type="hidden" value="${escapar(versaoMc)}" />
                <button id="btn-verificar-updates" type="button" class="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200">Verificar atualizações</button>
                <button id="btn-limpar-modpack" type="button" class="rounded-lg bg-red-950/60 px-3 py-2 text-sm font-semibold text-red-200">Limpar modpack</button>
                <button id="btn-restaurar-instancia" type="button" class="${servidor.rollback_disponivel ? "" : "hidden"} rounded-lg bg-amber-900/50 px-3 py-2 text-sm font-semibold text-amber-200">Restaurar versão anterior</button>
                <button id="btn-ir-busca-modpack" type="button" class="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-bold text-white">+ Pesquisar mods / modpacks</button>
              </div>`}
            <a id="btn-exportar-modpack" href="/api/servidores/${encodeURIComponent(servidorId())}/modpacks/exportar-cliente?token=${encodeURIComponent(tokenAtual())}"
              class="modpack-export-cta flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg">
              ⬇ Baixar modpack para jogar
            </a>
          </header>
          <section class="rounded-xl border border-slate-800 bg-slate-900 p-5">
            <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 class="font-bold text-white">Conteúdo instalado</h3>
                <p class="mt-0.5 text-xs text-slate-400">Mods encontrados na pasta deste servidor.</p>
              </div>
              <div class="flex items-center gap-2">
                <input id="filtro-mods-servidor" type="search" placeholder="Filtrar mods..."
                  aria-label="Filtrar mods instalados"
                  class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                <span id="contador-mods-servidor" class="whitespace-nowrap text-xs text-slate-400">0 mods</span>
              </div>
            </div>
            <div id="lista-mods-servidor" class="divide-y divide-slate-800/80"></div>
          </section>
        </section>

        ${somenteLeitura ? "" : `
        <section id="tela-busca-modpack" class="hidden space-y-5">
          <header class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <div>
              <h2 class="text-xl font-bold text-white">Descobrir conteúdo no Modrinth</h2>
              <p class="mt-1 text-sm text-slate-400">Pesquise mods e modpacks compatíveis com a configuração deste servidor.</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" id="btn-ir-modpack-manual" class="rounded-lg border border-emerald-500/60 px-3 py-2 text-sm font-semibold text-emerald-300">+ Criar modpack manualmente</button>
              <button type="button" id="btn-voltar-mods" class="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200">← Mods instalados</button>
            </div>
          </header>
          <section class="rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
            <form id="form-busca-modrinth" class="sticky top-0 z-20 space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-3 shadow-xl sm:p-4">
              <div class="modrinth-type-tabs flex w-fit gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1" role="tablist" aria-label="Tipo de conteúdo">
                <button type="button" data-tipo-modrinth="mod" role="tab" aria-selected="true"
                  class="rounded-lg bg-green-600 px-4 py-2 text-sm font-bold text-white">Mods</button>
                <button type="button" data-tipo-modrinth="modpack" role="tab" aria-selected="false"
                  class="rounded-lg px-4 py-2 text-sm font-bold text-slate-300">Modpacks</button>
              </div>
              <div class="flex flex-wrap items-end gap-2">
                <label class="block w-28 space-y-1">
                  <span class="flex items-center justify-between text-xs font-semibold text-slate-300">
                    Versão
                    <button type="button" data-limpar-filtro="versao" class="font-normal text-slate-500 hover:text-slate-200">Limpar</button>
                  </span>
                  <input id="busca-modrinth-mc" type="text" value="${escapar(versaoMc)}" aria-label="Versão Minecraft"
                    placeholder="Ex.: 1.20.1" class="modpack-control rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm" />
                </label>
                <label class="block w-32 space-y-1">
                  <span class="flex items-center justify-between text-xs font-semibold text-slate-300">
                    Loader
                    <button type="button" data-limpar-filtro="loader" class="font-normal text-slate-500 hover:text-slate-200">Limpar</button>
                  </span>
                  <select id="busca-modrinth-loader" aria-label="Loader do servidor"
                    class="modpack-control rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm">
                    <option value="">Todos os loaders</option>
                    <option value="fabric" ${loaderAtual === "fabric" ? "selected" : ""}>Fabric</option>
                    <option value="forge" ${loaderAtual === "forge" ? "selected" : ""}>Forge</option>
                    <option value="neoforge" ${loaderAtual === "neoforge" ? "selected" : ""}>NeoForge</option>
                    <option value="quilt" ${loaderAtual === "quilt" ? "selected" : ""}>Quilt</option>
                    <option value="minecraft" ${loaderAtual === "vanilla" || loaderAtual === "minecraft" ? "selected" : ""}>Vanilla</option>
                  </select>
                </label>
                <label class="block min-w-[14rem] flex-1 space-y-1">
                  <span class="text-xs font-semibold text-slate-300">Buscar</span>
                  <input id="busca-modrinth-q" type="search" placeholder="Buscar mods (ex.: Sodium)"
                    aria-label="Buscar mods ou modpacks"
                    class="modpack-control rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm" />
                </label>
                <label class="block w-36 space-y-1">
                  <span class="text-xs font-semibold text-slate-300">Ordenar por</span>
                  <select id="busca-modrinth-ordenar" aria-label="Ordenar resultados"
                    class="modpack-control rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm">
                    <option value="relevance">Relevância</option>
                    <option value="downloads">Mais baixados</option>
                    <option value="follows">Mais seguidos</option>
                    <option value="newest">Mais recentes</option>
                    <option value="updated">Atualizados</option>
                  </select>
                </label>
                <label class="block w-36 space-y-1">
                  <span class="text-xs font-semibold text-slate-300">Resultados</span>
                  <select id="busca-modrinth-limite" aria-label="Resultados por página"
                    class="modpack-control rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm">
                    <option value="20" selected>20 por página</option>
                    <option value="40">40 por página</option>
                    <option value="60">60 por página</option>
                    <option value="100">100 por página</option>
                  </select>
                </label>
                <button type="submit" class="min-h-10 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500">Pesquisar</button>
                <details class="relative">
                  <summary class="flex min-h-10 cursor-pointer list-none items-center gap-2 whitespace-nowrap rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800">
                    Filtros avançados <span aria-hidden="true">&#9662;</span>
                  </summary>
                  <div class="absolute right-0 top-full z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-800 bg-slate-950 p-3 shadow-2xl">
                    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label class="block space-y-1">
                        <span class="text-xs font-semibold text-slate-300">Categoria</span>
                        <select id="busca-modrinth-categoria" class="modpack-control rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm">
                          <option value="">Todas</option>
                          <option value="adventure">Aventura</option>
                          <option value="decoration">Decoração</option>
                          <option value="equipment">Equipamento</option>
                          <option value="food">Comida</option>
                          <option value="game-mechanics">Mecânicas de jogo</option>
                          <option value="technology">Tecnologia</option>
                          <option value="utility">Utilidade</option>
                        </select>
                      </label>
                      <label class="block space-y-1">
                        <span class="text-xs font-semibold text-slate-300">Ambiente</span>
                        <select id="busca-modrinth-ambiente" class="modpack-control rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm">
                          <option value="">Cliente e servidor</option>
                          <option value="client">Cliente</option>
                          <option value="server">Servidor</option>
                        </select>
                      </label>
                      <p class="text-xs leading-5 text-slate-500 sm:col-span-2">A versão e o loader do servidor já vêm selecionados como padrão. Outros filtros podem ser adicionados aqui.</p>
                    </div>
                  </div>
                </details>
                <div id="paginacao-modrinth-top" class="hidden flex items-center"></div>
              </div>
            </form>
            <div id="resultados-modrinth" class="mt-4 space-y-3"></div>
          </section>

          <label class="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-300">
            <input id="modpack-criar-backup" type="checkbox" checked class="mt-0.5 accent-emerald-500" />
            <span><strong class="text-slate-100">Criar backup antes de substituir um modpack</strong><span class="mt-1 block text-xs leading-5 text-slate-400">A instância anterior também será mantida como opção de restauração se a versão do Minecraft mudar.</span></span>
          </label>
        </section>

        <section id="tela-modpack-manual" class="hidden space-y-5">
          <header class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <div>
              <h2 class="text-xl font-bold text-white">Criar modpack manualmente</h2>
              <p class="mt-1 text-sm text-slate-400">Monte um pacote com arquivos locais ou mods de outros servidores.</p>
            </div>
            <button type="button" id="btn-voltar-modpack-manual" class="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200">← Mods instalados</button>
          </header>
          <section class="rounded-xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
            <form id="form-montar-customizado" class="space-y-5">
              <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label class="block space-y-1.5">
                  <span class="text-xs font-semibold text-slate-300">Nome do modpack</span>
                  <input id="custom-mp-nome" type="text" required placeholder="Ex.: Aventura com amigos"
                    class="modpack-control rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-sm" />
                </label>
                <label class="block space-y-1.5">
                  <span class="text-xs font-semibold text-slate-300">Versão do Minecraft</span>
                  <input id="custom-mp-versao" type="text" value="${escapar(servidor.versao_mc || "")}" required readonly
                    class="modpack-control modpack-control-readonly rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-sm" />
                  <span class="block text-xs text-slate-500">Usa a versão configurada neste servidor.</span>
                </label>
              </div>

              <label class="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
                <input id="custom-mp-limpar" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500" />
                <span>
                  <span class="block text-sm font-semibold text-slate-200">Substituir os mods atuais</span>
                  <span class="mt-1 block text-xs leading-5 text-slate-400">Remove os arquivos .jar existentes antes de adicionar os selecionados. O mundo não será alterado; um backup será criado.</span>
                </span>
              </label>

              <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div class="space-y-2">
                  <div>
                    <p class="text-xs font-semibold text-slate-300">Adicionar arquivos .jar</p>
                    <p class="mt-1 text-xs text-slate-500">Selecione um ou mais mods do seu computador.</p>
                  </div>
                  <label for="custom-mp-arquivos" class="modpack-upload-picker flex min-h-24 cursor-pointer items-center gap-4 rounded-xl border border-dashed border-slate-700 bg-slate-950/70 px-4 py-4 transition">
                    <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-lg text-emerald-300">↑</span>
                    <span class="min-w-0">
                      <span class="block text-sm font-semibold text-slate-100">Escolher arquivos .jar</span>
                      <span id="custom-mp-arquivos-resumo" aria-live="polite" class="mt-1 block truncate text-xs text-slate-500">Nenhum arquivo selecionado</span>
                    </span>
                    <input id="custom-mp-arquivos" type="file" accept=".jar" multiple class="sr-only" aria-label="Selecionar arquivos de mod .jar" />
                  </label>
                  <div id="custom-mp-arquivos-lista" class="flex flex-wrap gap-2"></div>
                </div>

                <label class="block space-y-2">
                  <span class="block text-xs font-semibold text-slate-300">Reutilizar mods de outros servidores</span>
                  <span class="block text-xs text-slate-500">Selecione vários com Ctrl ou Command. Mods deste servidor também podem ser reaproveitados.</span>
                  <select id="select-jars-reaproveitar" multiple size="5"
                    class="modpack-control modpack-reuse-select w-full rounded-xl border border-slate-700 bg-slate-950 p-2 text-xs text-slate-200"></select>
                </label>
              </div>

              <div id="custom-mp-progresso-painel" class="hidden space-y-1.5" role="status" aria-live="polite">
                <p id="custom-mp-progresso-texto" class="text-xs text-sky-300"></p>
                <progress id="custom-mp-progresso" class="w-full h-2" aria-label="Envio e montagem do modpack"></progress>
              </div>

              <div class="flex justify-end border-t border-slate-800 pt-4">
                <button type="submit" class="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500">
                  Montar modpack
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </form>
          </section>
        </section>
        `}
      </div>
    `;

    if (!somenteLeitura) {
      document.getElementById("btn-ir-busca-modpack")?.addEventListener("click", () => {
        document.getElementById("tela-mods-instalados").classList.add("hidden");
        document.getElementById("tela-modpack-manual").classList.add("hidden");
        document.getElementById("tela-busca-modpack").classList.remove("hidden");
        selecionarTipoPesquisa("mod");
        carregarJarsExistentes();
      });
      document.getElementById("btn-ir-modpack-manual")?.addEventListener("click", () => {
        document.getElementById("tela-mods-instalados").classList.add("hidden");
        document.getElementById("tela-busca-modpack").classList.add("hidden");
        document.getElementById("tela-modpack-manual").classList.remove("hidden");
        carregarJarsExistentes();
      });
      document.getElementById("btn-voltar-mods")?.addEventListener("click", () => {
        document.getElementById("tela-busca-modpack").classList.add("hidden");
        document.getElementById("tela-modpack-manual").classList.add("hidden");
        document.getElementById("tela-mods-instalados").classList.remove("hidden");
      });
      document.getElementById("btn-voltar-modpack-manual")?.addEventListener("click", () => {
        document.getElementById("tela-modpack-manual").classList.add("hidden");
        document.getElementById("tela-mods-instalados").classList.remove("hidden");
      });
      document.getElementById("btn-limpar-modpack")?.addEventListener("click", limparModpack);
      document.getElementById("btn-restaurar-instancia")?.addEventListener("click", restaurarInstanciaAnterior);
      document.getElementById("btn-verificar-updates")?.addEventListener("click", verificarAtualizacoesMods);
      document.getElementById("filtro-mods-servidor")?.addEventListener("input", carregarMods);
      document.querySelectorAll("[data-tipo-modrinth]").forEach((botao) => {
        botao.addEventListener("click", () => selecionarTipoPesquisa(botao.dataset.tipoModrinth));
      });
      document.getElementById("form-busca-modrinth")?.addEventListener("submit", (event) => {
        event.preventDefault();
        buscarModrinth();
      });
      document.querySelectorAll("[data-limpar-filtro]").forEach((botao) => {
        botao.addEventListener("click", () => {
          if (botao.dataset.limparFiltro === "versao") {
            document.getElementById("busca-modrinth-mc").value = "";
          } else {
            document.getElementById("busca-modrinth-loader").value = "";
          }
        });
      });
      document.getElementById("form-montar-customizado")?.addEventListener("submit", montarModpack);
      document.getElementById("custom-mp-arquivos")?.addEventListener("change", atualizarResumoArquivosCustomizados);
    }
    await carregarMods();
  }

  window.renderizarGerenciamentoModpack = carregarTelaModpack;
  window.abrirPesquisaModrinth = async (termo = "", tipo = "mod") => {
    await carregarTelaModpack();
    document.getElementById("tela-mods-instalados")?.classList.add("hidden");
    document.getElementById("tela-modpack-manual")?.classList.add("hidden");
    document.getElementById("tela-busca-modpack")?.classList.remove("hidden");
    selecionarTipoPesquisa(tipo);
    const busca = document.getElementById("busca-modrinth-q");
    if (busca) busca.value = termo;
    if (termo) await buscarModrinth();
  };
  window.addEventListener("servidor-ativo-alterado", () => {
    const aba = document.getElementById("conteudo-principal");
    if (aba && !document.getElementById("app-shell")?.classList.contains("hidden")) {
      window.atualizarSecaoModpacksServidor?.();
    }
  });
})();
