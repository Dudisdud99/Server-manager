function _ajustarDimensoesMapaDiorama() {
  const wrapper = document.getElementById("wrapper-mapa-diorama");
  if (!wrapper) return;
  const topo = wrapper.getBoundingClientRect().top;
  const margemInferior = window.innerWidth < 768 ? 72 : 14;
  const alturaDisponivel = Math.max(420, Math.floor(window.innerHeight - topo - margemInferior));
  wrapper.style.height = `${alturaDisponivel}px`;
}

async function renderizarAbaMapaDiorama() {
  const container = document.getElementById("conteudo-principal");
  const servidorId = localStorage.getItem("mc_servidor_ativo_id");
  if (!servidorId) {
    container.innerHTML = `<div class="text-sm text-amber-300">Selecione um servidor Minecraft para configurar o mapa.</div>`;
    return;
  }
  container.style.maxWidth = "100%";
  container.style.padding = window.innerWidth < 768 ? "8px" : "12px 16px";

  try {
    const respMods = await fetch(`/api/servidores/${encodeURIComponent(servidorId)}/modpacks/diorama`);
    const dadosMods = await respMods.json().catch(() => ({}));
    if (!respMods.ok) throw new Error(dadosMods.detail || `Falha HTTP ${respMods.status}`);
    if (!dadosMods.instalado) {
      container.innerHTML = `
        <section class="mx-auto max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 p-6 sm:p-8">
          <div class="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-2xl">🗺️</div>
          <p class="mb-2 text-xs font-bold uppercase tracking-wider text-emerald-300">Mapa do servidor</p>
          <h2 class="text-2xl font-bold text-white">O mod Diorama não está instalado</h2>
          <p class="mt-3 text-sm leading-6 text-slate-300">Este mapa depende do mod Diorama no servidor selecionado. Você pode encontrá-lo na pesquisa de mods; depois de instalar e reiniciar o servidor, o mapa aparecerá aqui.</p>
          <div class="mt-5 flex flex-wrap gap-2">
            <button type="button" onclick="window.abrirPesquisaModrinth?.('Diorama', 'mod')"
              class="rounded-lg bg-green-600 px-4 py-2.5 text-sm font-bold text-white">Pesquisar Diorama</button>
            <span class="self-center text-xs text-slate-500">Sem permissão para instalar? Peça ao administrador do servidor.</span>
          </div>
        </section>`;
      return;
    }

    await renderizarMapaDioramaConfigurado(container, servidorId);
  } catch (erro) {
    container.innerHTML = `
      <section class="rounded-xl border border-red-800/60 bg-red-950/20 p-5">
        <h2 class="font-bold text-red-200">Não foi possível verificar o mapa</h2>
        <p id="erro-verificar-diorama" class="mt-1 text-sm text-red-200"></p>
      </section>`;
    document.getElementById("erro-verificar-diorama").textContent = erro.message;
  }
}

async function renderizarMapaDioramaConfigurado(container, servidorId) {
  const urlMapa = `/mapa-diorama/servidor/${encodeURIComponent(servidorId)}/`;

  container.innerHTML = `
    <div id="wrapper-mapa-diorama" style="display: flex; flex-direction: column; width: 100%; height: 75vh; gap: 8px;">
      <div class="bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2" style="flex: 0 0 auto;">
        <div class="flex items-center gap-2">
          <span class="text-lg">🗺️</span>
          <h2 class="text-sm font-bold text-cyan-300">Mapa do Mundo em Tempo Real (Diorama)</h2>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <input id="input-url-diorama" type="text" placeholder="URL do mapa web deste servidor"
            onkeydown="if(event.key==='Enter') salvarERecarregarMapaDiorama()"
            class="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1 text-xs font-mono text-slate-200 w-48 focus:outline-none focus:border-cyan-500" />
          <button onclick="salvarERecarregarMapaDiorama()"
            class="px-3 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition">
            🔄 Recarregar
          </button>
          <a href="${urlMapa}" target="_blank"
            class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition">
            ↗ Navegador
          </a>
        </div>
      </div>

      <div style="flex: 1 1 auto; width: 100%; min-height: 0; position: relative;"
           class="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
        <iframe id="iframe-mapa-diorama" src="about:blank"
          style="position: absolute; inset: 0; width: 100%; height: 100%; border: 0; display: block;"></iframe>
      </div>
    </div>
  `;

  requestAnimationFrame(_ajustarDimensoesMapaDiorama);
  window.removeEventListener("resize", _ajustarDimensoesMapaDiorama);
  window.addEventListener("resize", _ajustarDimensoesMapaDiorama);

  const resp = await fetch("/api/extras/mapa/config");
  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
  const inp = document.getElementById("input-url-diorama");
  if (inp) inp.value = dados.url_diorama || "";
  const iframe = document.getElementById("iframe-mapa-diorama");
  if (iframe) iframe.src = urlMapa;
}

async function salvarERecarregarMapaDiorama() {
  const inp = document.getElementById("input-url-diorama");
  const url = inp ? inp.value.trim() : "";
  if (!url) {
    alert("Informe a URL do mapa web deste servidor.");
    return;
  }
  const resp = await fetch("/api/extras/mapa/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url_diorama: url })
  });
  if (!resp.ok) {
    const erro = await resp.json().catch(() => ({}));
    alert(`Não foi possível salvar a URL do mapa: ${erro.detail || resp.status}`);
    return;
  }
  const iframe = document.getElementById("iframe-mapa-diorama");
  if (iframe) iframe.src = `/mapa-diorama/servidor/${encodeURIComponent(localStorage.getItem("mc_servidor_ativo_id") || "")}/?t=${Date.now()}`;
}

async function renderizarAbaAutomacaoExtras() {
  const ehAdmin = usuarioLogado?.role === "admin";
  const container = document.getElementById("conteudo-principal");
  container.style.maxWidth = "";
  container.style.padding = "";

  const alturaGrid = window.innerWidth >= 1024 ? "height: calc(100vh - 48px);" : "";
  container.innerHTML = `
    <div id="grid-automacao-extras" style="${alturaGrid}" class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-4 min-h-0">
        <div class="flex items-start justify-between gap-2 shrink-0">
          <div>
            <h2 class="text-base font-bold text-white">📦 Pacote de Mods para Jogadores</h2>
            <p class="text-xs text-slate-400">Baixe um arquivo .zip pronto para colocar na pasta <code class="text-sky-300">.minecraft/mods</code>.</p>
          </div>
          <a href="/api/extras/modpack/baixar?token=${encodeURIComponent(tokenSessao)}"
            class="shrink-0 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition">
            ⬇ Baixar .ZIP
          </a>
        </div>
        <div id="lista-mods-pacote" style="flex: 1 1 0%; min-height: 240px; overflow-y: auto;" class="space-y-1.5 pr-1">
          <div class="text-xs text-slate-400">Lendo pasta mods...</div>
        </div>
      </div>

      <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-4 min-h-0">
        <div class="shrink-0">
          <h2 class="text-base font-bold text-white">⏰ Agendador Automático (Rotinas)</h2>
          <p class="text-xs text-slate-400">Execute backups diários ou reinícios programados com aviso no chat do jogo.</p>
        </div>

        ${ehAdmin ? `
          <form onsubmit="criarNovaTarefaAgendada(event)" class="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input id="tar-nome" type="text" required placeholder="Ex: Backup Madrugada"
                class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100" />
              <select id="tar-tipo" onchange="document.getElementById('tar-comando').classList.toggle('hidden', this.value !== 'comando')"
                class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100">
                <option value="backup">💾 Backup do Mundo</option>
                <option value="reiniciar">🔄 Reiniciar Servidor</option>
                <option value="comando">⌨️ Comando Console</option>
              </select>
              <input id="tar-horario" type="time" required value="04:00"
                class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100" />
            </div>
            <input id="tar-comando" type="text" placeholder="Comando sem barra (ex: say Limpando itens...)"
              class="hidden w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100" />
            <button type="submit" class="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition">
              + Adicionar Rotina Diária
            </button>
          </form>
        ` : `<div class="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg p-3">Apenas administradores podem criar ou remover rotinas.</div>`}

        <div id="lista-tarefas-agendadas" style="flex: 1 1 0%; min-height: 180px; overflow-y: auto;" class="space-y-2">
          <div class="text-xs text-slate-400">Carregando tarefas...</div>
        </div>
      </div>
    </div>
  `;

  carregarDadosModpack();
  carregarTarefasAgendadas();
}

async function carregarDadosModpack() {
  const box = document.getElementById("lista-mods-pacote");
  if (!box) return;
  const resp = await fetch("/api/extras/modpack/listar");
  if (!resp.ok) return;
  const dados = await resp.json();
  const mods = dados.mods || [];

  if (mods.length === 0) {
    box.innerHTML = `<div class="text-xs text-slate-500">Nenhum arquivo .jar encontrado.</div>`;
    return;
  }

  box.innerHTML = mods.map(m => `
    <div class="flex items-center justify-between bg-slate-950/70 border border-slate-800/80 rounded-lg px-3 py-2 text-xs">
      <span class="truncate text-slate-200 font-medium">${m.nome}</span>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-xs text-slate-500">${m.tamanho_kb} KB</span>
        <span class="px-2 py-0.5 rounded text-xs font-bold ${m.incluir_cliente ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}">
          ${m.incluir_cliente ? "Cliente + Server" : "Apenas Server"}
        </span>
      </div>
    </div>
  `).join("");
}

async function carregarTarefasAgendadas() {
  const box = document.getElementById("lista-tarefas-agendadas");
  if (!box) return;
  const resp = await fetch("/api/extras/tarefas");
  if (!resp.ok) return;
  const dados = await resp.json();
  const tarefas = dados.tarefas || [];
  const ehAdmin = usuarioLogado?.role === "admin";

  if (tarefas.length === 0) {
    box.innerHTML = `<div class="text-xs text-slate-500 text-center py-6">Nenhuma rotina agendada.</div>`;
    return;
  }

  const labels = { backup: "💾 Backup", reiniciar: "🔄 Reinício", comando: "⌨️ Comando" };
  box.innerHTML = tarefas.map(t => `
    <div class="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs">
      <div>
        <div class="font-bold text-slate-100">${t.nome} <span class="text-sky-400 font-mono ml-1">(${t.horario})</span></div>
        <div class="text-xs text-slate-400">${labels[t.tipo] || t.tipo} ${t.comando ? `• <code>${t.comando}</code>` : ""}</div>
      </div>
      ${ehAdmin ? `
        <div class="flex items-center gap-1.5">
          <button onclick="alternarTarefa('${t.id}')" class="px-2.5 py-1 rounded bg-slate-800 text-xs font-bold ${t.ativa ? "text-emerald-400" : "text-slate-400"}">
            ${t.ativa ? "Ativa" : "Pausada"}
          </button>
          <button onclick="removerTarefa('${t.id}')" class="px-2.5 py-1 rounded bg-rose-500/20 text-rose-400 text-xs">🗑️</button>
        </div>
      ` : ""}
    </div>
  `).join("");
}

async function criarNovaTarefaAgendada(e) {
  e.preventDefault();
  const payload = {
    nome: document.getElementById("tar-nome").value,
    tipo: document.getElementById("tar-tipo").value,
    horario: document.getElementById("tar-horario").value,
    comando: document.getElementById("tar-comando").value,
    ativa: true,
  };
  const resp = await fetch("/api/extras/tarefas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (resp.ok) {
    document.getElementById("tar-nome").value = "";
    carregarTarefasAgendadas();
  }
}

async function alternarTarefa(id) {
  await fetch(`/api/extras/tarefas/${id}/alternar`, { method: "POST" });
  carregarTarefasAgendadas();
}

async function removerTarefa(id) {
  if (!confirm("Remover esta rotina agendada?")) return;
  await fetch(`/api/extras/tarefas/${id}`, { method: "DELETE" });
  carregarTarefasAgendadas();
}
