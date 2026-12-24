let modoUpdatesAtivo = false;

function renderizarAbaMods() {
  const serverId = localStorage.getItem("mc_servidor_ativo_id");
  if (serverId && typeof window.renderizarGerenciamentoModpack === "function") {
    window.renderizarGerenciamentoModpack();
    return;
  }
  renderizarAbaModsLegada();
}

function renderizarAbaModsLegada() {
  modoUpdatesAtivo = false;
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-4">
      <!-- Cabeçalho Mods & Modrinth -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-xl font-bold">Mods instalados e atualizações</h2>
          <p id="status-modrinth" class="text-xs text-slate-400 mt-0.5">Gerencie os .jar locais ou busque atualizações no Modrinth.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="window.renderizarGerenciamentoModpack?.()"
            class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm">← Modpack do servidor</button>
          <input id="filtro-mods" oninput="recarregarListaModsUI()" type="text" placeholder="Filtrar mod..."
            class="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-sky-500" />
          <input id="mc-version-input" type="text" value="26.2" placeholder="Versão MC" title="Versão do Minecraft"
            class="w-24 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-center focus:outline-none focus:border-sky-500" />
          <button onclick="checarUpdatesModrinth()"
            class="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-medium text-sm transition">
            Verificar Modrinth
          </button>
        </div>
      </div>

      <!-- Exportação do Modpack para Jogadores -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm font-bold text-white">📦 Exportar Modpack para Jogadores (.ZIP)</h3>
            <p class="text-xs text-slate-400">Gera um pacote pronto com os mods necessários para colocar na pasta <code class="text-sky-300">.minecraft/mods</code>.</p>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" onclick="alternarPreviewModpack()"
              class="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition">
              👁️ Ver Lista do Pacote
            </button>
            <a href="/api/extras/modpack/baixar?token=${encodeURIComponent(tokenSessao)}&server_id=${encodeURIComponent(localStorage.getItem("mc_servidor_ativo_id") || "")}"
              class="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition">
              ⬇ Baixar Modpack .ZIP
            </a>
          </div>
        </div>

        <div id="box-preview-modpack" class="hidden pt-2 border-t border-slate-800">
          <div id="lista-mods-pacote" class="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pr-1">
            <div class="text-xs text-slate-400">Carregando lista do pacote...</div>
          </div>
        </div>
      </div>

      <!-- Tabela Principal de Mods -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div class="px-4 py-2.5 bg-slate-900/80 border-b border-slate-800 flex justify-between text-xs text-slate-400">
          <span>Lista de Mods</span>
          <span id="contador-mods">0 mod(s)</span>
        </div>
        <div class="overflow-x-auto max-h-[60vh]">
          <table class="w-full text-left border-collapse">
            <thead class="bg-slate-950/60 text-xs text-slate-400 uppercase sticky top-0">
              <tr>
                <th class="py-3 px-4">Mod / Arquivo</th>
                <th class="py-3 px-4">Versão</th>
                <th class="py-3 px-4">Estado</th>
                <th class="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody id="tabela-mods-body" class="divide-y divide-slate-800/50"></tbody>
          </table>
        </div>
      </div>
    </div>
  `;
  carregarMods();
}

async function alternarPreviewModpack() {
  const wrapper = document.getElementById("box-preview-modpack");
  if (!wrapper) return;
  const abrindo = wrapper.classList.contains("hidden");
  wrapper.classList.toggle("hidden");
  if (abrindo) {
    await carregarDadosModpack();
  }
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
    <div class="flex items-center justify-between bg-slate-950/70 border border-slate-800/80 rounded-lg px-3 py-1.5 text-xs">
      <span class="truncate text-slate-200 font-medium pr-2">${m.nome}</span>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-[11px] text-slate-500">${m.tamanho_kb} KB</span>
        <span class="px-2 py-0.5 rounded text-[11px] font-bold ${m.incluir_cliente ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}">
          ${m.incluir_cliente ? "Cliente + Server" : "Apenas Server"}
        </span>
      </div>
    </div>
  `).join("");
}

function recarregarListaModsUI() {
  if (modoUpdatesAtivo) {
    checarUpdatesModrinth();
  } else {
    carregarMods();
  }
}

function _renderizarLinhasTabelaMods(mods) {
  const tbody = document.getElementById("tabela-mods-body");
  if (!tbody) return;

  document.getElementById("contador-mods").textContent = `${mods.length} mod(s)`;

  tbody.innerHTML = mods.map(m => {
    const upd = m.atualizacao;
    const statusBadge = m.ativo
      ? `<span class="px-2 py-0.5 rounded text-xs bg-emerald-500/20 text-emerald-400">Ativo</span>`
      : `<span class="px-2 py-0.5 rounded text-xs bg-slate-700 text-slate-400">Desativado</span>`;

    const btnUpdate = upd
      ? `<button onclick="aplicarUpdateMod('${m.arquivo}', '${upd.url_download}', '${upd.novo_arquivo}')"
           class="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium transition">
           Atualizar (${upd.nova_versao})
         </button>`
      : `<span class="text-xs text-slate-500">—</span>`;

    return `
      <tr class="border-b border-slate-800/80 hover:bg-slate-800/40">
        <td class="py-3 px-4">
          <div class="font-medium text-slate-100">${m.nome}</div>
          <div class="text-xs text-slate-500">${m.arquivo} (${m.tamanho_mb} MB)</div>
        </td>
        <td class="py-3 px-4 text-sm text-slate-300 font-mono">${m.versao}</td>
        <td class="py-3 px-4">${statusBadge}</td>
        <td class="py-3 px-4 text-right space-x-2">
          ${btnUpdate}
          <button onclick="alternarMod('${m.arquivo}')"
            class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs transition">
            ${m.ativo ? "Desativar" : "Ativar"}
          </button>
        </td>
      </tr>
    `;
  }).join("");
}

async function carregarMods() {
  const tbody = document.getElementById("tabela-mods-body");
  if (!tbody) return;
  const busca = document.getElementById("filtro-mods")?.value || "";
  const resp = await fetch(`/api/mods/?busca=${encodeURIComponent(busca)}`);
  if (!resp.ok) return;
  const dados = await resp.json();
  _renderizarLinhasTabelaMods(dados.mods || []);
}

async function checarUpdatesModrinth() {
  const mcVer = document.getElementById("mc-version-input")?.value.trim() || "26.2";
  const busca = document.getElementById("filtro-mods")?.value || "";
  const statusEl = document.getElementById("status-modrinth");
  statusEl.textContent = "Consultando API do Modrinth...";

  const params = new URLSearchParams({ mc_version: mcVer, busca });
  const resp = await fetch(`/api/mods/checar-updates?${params.toString()}`);
  if (resp.ok) {
    modoUpdatesAtivo = true;
    const dados = await resp.json();
    const qtd = dados.total_updates || 0;
    statusEl.textContent = qtd > 0
      ? `${qtd} atualização(ões) encontrada(s) para Fabric ${mcVer}!`
      : `Todos os mods no Modrinth estão atualizados para ${mcVer}.`;
    _renderizarLinhasTabelaMods(dados.mods || []);
  } else {
    statusEl.textContent = "Erro ao consultar Modrinth.";
  }
}

async function alternarMod(arquivo) {
  const resp = await fetch(`/api/mods/alternar/${encodeURIComponent(arquivo)}`, { method: "POST" });
  if (resp.ok) recarregarListaModsUI();
}

async function aplicarUpdateMod(arquivoAtual, urlDownload, novoArquivo) {
  const statusEl = document.getElementById("status-modrinth");
  statusEl.textContent = `Baixando ${novoArquivo}...`;
  const resp = await fetch("/api/mods/atualizar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      arquivo_atual: arquivoAtual,
      url_download: urlDownload,
      novo_nome_arquivo: novoArquivo
    })
  });
  if (resp.ok) {
    statusEl.textContent = `Atualizado para ${novoArquivo}! Reinicie o servidor para aplicar.`;
    recarregarListaModsUI();
  } else {
    statusEl.textContent = "Erro ao baixar atualização.";
  }
}
