(function () {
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

  function definirStatus(texto, erro = false) {
    const el = document.getElementById("status-modpack-servidor");
    if (!el) return;
    el.textContent = texto;
    el.className = erro ? "text-sm text-red-300" : "text-sm text-slate-400";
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
      tbody.innerHTML = '<tr><td class="py-3 text-sm text-slate-500" colspan="5">Nenhum mod instalado.</td></tr>';
      return;
    }
    tbody.innerHTML = mods.map((mod) => `
      <tr class="border-t border-slate-800">
        <td class="py-2 pr-3">
          <div class="text-sm text-slate-200">${escapar(mod.nome)}</div>
          <div class="break-all text-xs text-slate-500">${escapar(mod.arquivo)}</div>
        </td>
        <td class="py-2 pr-3 text-xs text-slate-400">${escapar(mod.versao)}</td>
        <td class="py-2 pr-3 text-xs text-slate-400">${Number(mod.tamanho_mb || 0).toFixed(2)} MB</td>
        <td class="py-2 pr-3 text-xs">${mod.ativo
          ? '<span class="text-emerald-300">Ativo</span>'
          : '<span class="text-slate-500">Desativado</span>'}</td>
        <td class="py-2 text-right">${somenteLeitura ? "" : `
          ${mod.atualizacao ? `<button type="button" data-atualizar-mod="${escapar(mod.arquivo)}"
            class="mr-1 rounded bg-amber-700 px-2.5 py-1 text-xs text-white">Atualizar</button>` : ""}
          <button type="button" data-alternar-mod="${escapar(mod.arquivo)}"
            class="rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-200">${mod.ativo ? "Desativar" : "Ativar"}</button>`}</td>
      </tr>
    `).join("");
    tbody.querySelectorAll("[data-alternar-mod]").forEach((botao) => {
      botao.addEventListener("click", () => alternarEstadoMod(botao.dataset.alternarMod));
    });
    tbody.querySelectorAll("[data-atualizar-mod]").forEach((botao) => {
      const mod = mods.find((item) => item.arquivo === botao.dataset.atualizarMod);
      botao.addEventListener("click", () => atualizarMod(mod));
    });
  }

  async function carregarMods() {
    try {
      const busca = document.getElementById("filtro-mods-servidor")?.value || "";
      const resp = await fetch(`/api/mods/?busca=${encodeURIComponent(busca)}`);
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
      const mods = dados.mods || [];
      renderizarListaMods(mods, ehSomenteLeitura(servidorSelecionado()));
      const contador = document.getElementById("contador-mods-servidor");
      if (contador) contador.textContent = `${mods.length} mod(s)`;
    } catch (erro) {
      definirStatus(`Não foi possível carregar os mods: ${erro.message}`, true);
    }
  }

  async function alternarEstadoMod(nome) {
    try {
      const resp = await fetch(`/api/mods/alternar/${encodeURIComponent(nome)}`, { method: "POST" });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
      await carregarMods();
      definirStatus(`Estado do mod ${nome} atualizado.`);
    } catch (erro) {
      definirStatus(erro.message, true);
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
      definirStatus(`Mod atualizado para ${dados.novo_arquivo}. Reinicie o servidor para aplicar.`);
      await carregarMods();
    } catch (erro) {
      definirStatus(`Falha ao atualizar ${mod.nome}: ${erro.message}`, true);
    }
  }

  async function buscarModrinth() {
    const query = document.getElementById("busca-modrinth-q").value.trim();
    const versao = document.getElementById("busca-modrinth-mc").value.trim();
    const loader = document.getElementById("busca-modrinth-loader").value;
    const box = document.getElementById("resultados-modrinth");
    if (!query) {
      definirStatus("Informe o nome do modpack para buscar.", true);
      return;
    }
    box.textContent = "Buscando no Modrinth...";
    try {
      const params = new URLSearchParams({ q: query });
      if (versao) params.set("versao_mc", versao);
      if (loader) params.set("loader", loader);
      const dados = await requisicao(`/buscar-modrinth?${params}`);
      const resultados = dados.resultados || [];
      if (!resultados.length) {
        box.innerHTML = '<p class="text-sm text-slate-500">Nenhum modpack encontrado. Tente outro termo ou remova os filtros.</p>';
        return;
      }
      box.innerHTML = resultados.map((item, index) => `
        <article class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
          <div class="min-w-0">
            <h4 class="font-semibold text-white">${escapar(item.titulo)}</h4>
            <p class="text-xs text-slate-400">${escapar(item.autor)} · ${Number(item.downloads || 0).toLocaleString()} downloads</p>
            <p class="mt-1 text-xs text-slate-500">${escapar(item.descricao)}</p>
          </div>
          <button type="button" data-instalar-modrinth="${index}"
            class="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white">Instalar</button>
        </article>
      `).join("");
      box.querySelectorAll("[data-instalar-modrinth]").forEach((botao) => {
        botao.addEventListener("click", () => instalarModrinth(resultados[Number(botao.dataset.instalarModrinth)]));
      });
    } catch (erro) {
      box.textContent = erro.message;
      definirStatus(`Busca no Modrinth falhou: ${erro.message}`, true);
    }
  }

  async function instalarModrinth(projeto) {
    const servidor = servidorSelecionado();
    const nome = projeto?.slug || projeto?.project_id;
    if (!nome) return;
    if (!confirm(`Instalar "${projeto.titulo}" no servidor "${servidor.nome}"? Os mods atuais serão substituídos.`)) return;
    definirStatus(`Instalando ${projeto.titulo}...`);
    try {
      const dados = await requisicao("/instalar-modrinth", {
        method: "POST",
        body: JSON.stringify({
          projeto_id_ou_slug: nome,
          versao_mc: document.getElementById("busca-modrinth-mc").value.trim(),
          loader: document.getElementById("busca-modrinth-loader").value || null,
          limpar_mods_antigos: true,
        }),
      });
      definirStatus(`Modpack ${dados.servidor?.modpack?.nome_modpack || projeto.titulo} instalado (${dados.mods_instalados?.length || 0} mods).`);
      atualizarResumoModpack(dados.servidor?.modpack);
      document.getElementById("tela-busca-modpack")?.classList.add("hidden");
      document.getElementById("tela-mods-instalados")?.classList.remove("hidden");
      await carregarMods();
    } catch (erro) {
      definirStatus(`Falha ao instalar modpack: ${erro.message}`, true);
    }
  }

  async function carregarJarsExistentes() {
    const select = document.getElementById("select-jars-reaproveitar");
    try {
      const dados = await requisicao("/jars-existentes");
      select.innerHTML = (dados.jars || []).map((jar) => `
        <option value="${escapar(jar.caminho)}">${escapar(jar.servidor_id)} · ${escapar(jar.arquivo)}</option>
      `).join("");
    } catch (erro) {
      definirStatus(`Falha ao carregar mods reaproveitáveis: ${erro.message}`, true);
    }
  }

  async function montarModpack(event) {
    event.preventDefault();
    const formData = new FormData();
    formData.set("nome_modpack", document.getElementById("custom-mp-nome").value.trim());
    formData.set("versao_mc", document.getElementById("custom-mp-versao").value.trim());
    formData.set("limpar_mods_antigos", String(document.getElementById("custom-mp-limpar").checked));
    const jars = Array.from(document.getElementById("select-jars-reaproveitar").selectedOptions).map((o) => o.value);
    formData.set("jars_reaproveitados_json", JSON.stringify(jars));
    for (const arquivo of document.getElementById("custom-mp-arquivos").files) {
      formData.append("arquivos", arquivo);
    }
    definirStatus("Montando modpack customizado...");
    try {
      const dados = await requisicao("/montar-customizado", { method: "POST", body: formData });
      definirStatus(`Modpack salvo. ${dados.mods_adicionados?.length || 0} arquivos adicionados.`);
      atualizarResumoModpack(dados.servidor?.modpack);
      document.getElementById("tela-busca-modpack")?.classList.add("hidden");
      document.getElementById("tela-mods-instalados")?.classList.remove("hidden");
      await carregarMods();
    } catch (erro) {
      definirStatus(`Falha ao montar modpack: ${erro.message}`, true);
    }
  }

  async function carregarTelaModpack() {
    const servidor = servidorSelecionado();
    const somenteLeitura = ehSomenteLeitura(servidor);
    const mp = servidor.modpack || {};
    const temModpack = Boolean(mp.nome_modpack);
    const principal = document.getElementById("conteudo-principal");
    if (!principal) return;
    const versaoMc = servidor.versao_mc || "26.2";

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
              <p id="modpack-atual-nome" class="text-xs text-slate-400">${mp.nome_modpack ? `Modpack: ${escapar(mp.nome_modpack)}` : "Gerencie os mods instalados neste servidor."}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <input id="filtro-mods-servidor" type="search" placeholder="Filtrar mods..."
                class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
              <input id="versao-mc-mods" type="text" value="${escapar(versaoMc)}" aria-label="Versão do Minecraft"
                class="w-28 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
              ${somenteLeitura ? "" : `
                <button id="btn-verificar-updates" type="button" class="rounded-lg bg-emerald-700 px-3 py-2 text-sm text-white">Verificar atualizações</button>
                <a href="/api/extras/modpack/baixar?token=${encodeURIComponent(tokenAtual())}&server_id=${encodeURIComponent(servidorId())}"
                  class="rounded-lg bg-sky-700 px-3 py-2 text-sm text-white">Exportar .ZIP</a>
                <button id="btn-ir-busca-modpack" type="button" class="rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white">Buscar / substituir modpack</button>`}
            </div>
          </header>
          <section class="rounded-xl border border-slate-800 bg-slate-900 p-5">
            <div class="mb-3 flex items-center justify-between">
              <h3 class="font-bold text-white">Mods instalados neste servidor</h3>
              <span id="contador-mods-servidor" class="text-xs text-slate-400">0 mod(s)</span>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left">
                <thead><tr class="text-xs text-slate-400">
                  <th class="pb-2">Mod / arquivo</th><th class="pb-2">Versão</th><th class="pb-2">Tamanho</th>
                  <th class="pb-2">Estado</th><th class="pb-2 text-right">Ações</th>
                </tr></thead>
                <tbody id="lista-mods-servidor"></tbody>
              </table>
            </div>
          </section>
        </section>

        ${somenteLeitura ? "" : `
        <section id="tela-busca-modpack" class="hidden space-y-5">
          <header class="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <div>
              <h2 class="text-xl font-bold text-white">Buscar modpack no Modrinth</h2>
              <p class="text-xs text-slate-400">A instalação substituirá os mods atualmente instalados neste servidor.</p>
            </div>
            <button type="button" id="btn-voltar-mods" class="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200">← Mods instalados</button>
          </header>
          <section class="rounded-xl border border-slate-800 bg-slate-900 p-5">
            <form id="form-busca-modrinth" class="space-y-3">
              <div class="grid grid-cols-1 gap-2 md:grid-cols-4">
                <input id="busca-modrinth-q" type="search" placeholder="Buscar modpack (ex.: Adrenaline)"
                  class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm md:col-span-2" />
                <input id="busca-modrinth-mc" type="text" value="${escapar(versaoMc)}" placeholder="Versão MC"
                  class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                <select id="busca-modrinth-loader" class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
                  <option value="">Qualquer loader</option>
                  <option value="fabric" ${servidor.loader === "fabric" ? "selected" : ""}>Fabric</option>
                  <option value="forge" ${servidor.loader === "forge" ? "selected" : ""}>Forge</option>
                  <option value="neoforge" ${servidor.loader === "neoforge" ? "selected" : ""}>NeoForge</option>
                  <option value="quilt" ${servidor.loader === "quilt" ? "selected" : ""}>Quilt</option>
                </select>
              </div>
              <button type="submit" class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white">Buscar no Modrinth</button>
            </form>
            <div id="resultados-modrinth" class="mt-4 space-y-2"></div>
            <div class="mt-5 border-t border-slate-800 pt-4">
              <h3 class="mb-3 font-semibold text-slate-200">Ou monte um modpack com arquivos .jar</h3>
              <form id="form-montar-customizado" class="space-y-3">
                <div class="grid grid-cols-1 gap-2 md:grid-cols-3">
                  <input id="custom-mp-nome" type="text" required placeholder="Nome do modpack"
                    class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                  <input id="custom-mp-versao" type="text" value="${escapar(servidor.versao_mc || "")}" required placeholder="Versão MC"
                    class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                  <label class="flex items-center gap-2 text-xs text-slate-300">
                    <input id="custom-mp-limpar" type="checkbox" /> Limpar mods anteriores
                  </label>
                </div>
                <input id="custom-mp-arquivos" type="file" accept=".jar" multiple class="block w-full text-sm text-slate-300" />
                <label class="block text-xs text-slate-400">Reaproveitar mods de seus outros servidores</label>
                <select id="select-jars-reaproveitar" multiple size="4"
                  class="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-200"></select>
                <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white">Montar modpack</button>
              </form>
            </div>
          </section>
        </section>
        `}
      </div>
    `;

    if (!somenteLeitura) {
      document.getElementById("btn-ir-busca-modpack")?.addEventListener("click", () => {
        document.getElementById("tela-mods-instalados").classList.add("hidden");
        document.getElementById("tela-busca-modpack").classList.remove("hidden");
        carregarJarsExistentes();
      });
      document.getElementById("btn-voltar-mods")?.addEventListener("click", () => {
        document.getElementById("tela-busca-modpack").classList.add("hidden");
        document.getElementById("tela-mods-instalados").classList.remove("hidden");
      });
      document.getElementById("btn-verificar-updates")?.addEventListener("click", verificarAtualizacoesMods);
      document.getElementById("filtro-mods-servidor")?.addEventListener("input", carregarMods);
      document.getElementById("form-busca-modrinth")?.addEventListener("submit", (event) => {
        event.preventDefault();
        buscarModrinth();
      });
      document.getElementById("form-montar-customizado")?.addEventListener("submit", montarModpack);
    }
    await carregarMods();
  }

  window.renderizarGerenciamentoModpack = carregarTelaModpack;
  window.addEventListener("servidor-ativo-alterado", () => {
    const aba = document.getElementById("conteudo-principal");
    if (aba && !document.getElementById("app-shell")?.classList.contains("hidden")) {
      window.atualizarSecaoModpacksServidor?.();
    }
  });
})();
