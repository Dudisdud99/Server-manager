async function renderizarAbaExportarCodigo() {
  const container = document.getElementById("conteudo-principal");
  container.innerHTML = `
    <div class="space-y-5">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-lg font-bold text-white">📦 Exportar Código do Sistema</h2>
          <p class="text-xs text-slate-400">Gera um pacote consolidado (sem senhas ou dados privados) para revisão ou backup.</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <select id="exp-filtro-pasta" onchange="carregarPreviewExportacaoCodigo()"
            class="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100">
            <option value="">Projeto Completo (Backend + Frontend)</option>
            <option value="backend/">Apenas Backend (Python)</option>
            <option value="frontend/">Apenas Frontend (HTML/JS)</option>
          </select>

          <button onclick="copiarSnapshotCodigoUI()"
            class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition">
            📋 Copiar Tudo
          </button>

          <button onclick="baixarSnapshotCodigoUI()"
            class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition">
            ⬇ Baixar .TXT para Anexar
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-bold text-cyan-300">📂 Arquivos Incluídos</h3>
            <span id="exp-total-arquivos" class="text-xs font-mono text-slate-400">--</span>
          </div>
          <div id="exp-lista-arquivos" style="height: calc(100vh - 220px); overflow-y: auto;" class="space-y-1 pr-1 text-xs">
            <div class="text-slate-400">Mapeando projeto...</div>
          </div>
        </div>

        <div class="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-bold text-slate-200">👁️ Pré-visualização do Pacote</h3>
            <span id="exp-status-copia" class="text-xs font-bold text-emerald-400"></span>
          </div>
          <textarea id="exp-textarea-preview" readonly
            style="height: calc(100vh - 220px);"
            class="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-xs text-slate-300 focus:outline-none"></textarea>
        </div>
      </div>
    </div>
  `;

  carregarPreviewExportacaoCodigo();
}

async function carregarPreviewExportacaoCodigo() {
  const pasta = document.getElementById("exp-filtro-pasta")?.value || "";
  const respLista = await fetch(`/api/ubuntu/codigo/listar?pasta=${encodeURIComponent(pasta)}`);
  if (respLista.ok) {
    const dadosLista = await respLista.json();
    const filtrados = dadosLista.arquivos || [];

    document.getElementById("exp-total-arquivos").textContent = `${filtrados.length} arquivos`;
    document.getElementById("exp-lista-arquivos").innerHTML = filtrados.map((a) => `
      <div class="flex items-center justify-between bg-slate-950 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
        <span class="font-mono text-slate-200 truncate">${a.caminho}</span>
        <span class="text-slate-500 shrink-0 ml-2">${a.tamanho_kb} KB</span>
      </div>
    `).join("");
  }

  const respSnap = await fetch(`/api/ubuntu/codigo/snapshot?pasta=${encodeURIComponent(pasta)}`);
  if (respSnap.ok) {
    const dadosSnap = await respSnap.json();
    const ta = document.getElementById("exp-textarea-preview");
    if (ta) ta.value = dadosSnap.conteudo || "";
  }
}

async function copiarSnapshotCodigoUI() {
  const ta = document.getElementById("exp-textarea-preview");
  if (!ta || !ta.value) return;
  await navigator.clipboard.writeText(ta.value);
  const st = document.getElementById("exp-status-copia");
  if (st) {
    st.textContent = "✅ Código copiado para a área de transferência!";
    setTimeout(() => { st.textContent = ""; }, 3500);
  }
}

function baixarSnapshotCodigoUI() {
  const pasta = document.getElementById("exp-filtro-pasta")?.value || "";
  window.location.href = `/api/ubuntu/codigo/baixar?pasta=${encodeURIComponent(pasta)}&token=${encodeURIComponent(tokenSessao)}`;
}
