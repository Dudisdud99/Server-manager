let caminhoAtualUbuntu = "";
let dirHandleLocal = null;
let arquivosLocaisCache = [];
let terminalXterm = null;
let wsTerminalUbuntu = null;

function formatarBytesUbuntu(bytes) {
  if (!bytes || bytes === 0) return "0 B";
  const unidades = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${unidades[i]}`;
}

function _renderizarBotoesEnergiaUbuntu() {
  const permissoes = new Set(navegacaoUsuario?.permissoes_sistema || []);
  const podeReiniciar = navegacaoUsuario?.eh_admin || permissoes.has("reiniciar-pc");
  const podeDesligar = navegacaoUsuario?.eh_admin || permissoes.has("desligar-pc");
  if (!podeReiniciar && !podeDesligar) return "";
  return `
    <div class="flex items-center gap-2">
      ${podeReiniciar ? `<button onclick="solicitarEnergiaComputador('reiniciar')"
        class="px-3.5 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-bold transition">
        🔄 Reiniciar PC
      </button>` : ""}
      ${podeDesligar ? `<button onclick="solicitarEnergiaComputador('desligar')"
        class="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition">
        ⏻ Desligar PC
      </button>` : ""}
    </div>
  `;
}

function escaparTextoRecursosUbuntu(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[caractere]);
}

function renderizarAbaUbuntuRecursos() {
  const container = document.getElementById("conteudo-principal");
  container.innerHTML = `
    <div class="space-y-5">
      <header class="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <div class="flex items-start gap-3">
          <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-xl text-emerald-300">🛡️</div>
          <div>
            <h2 class="text-lg font-bold text-white">Gestão de recursos Minecraft</h2>
            <p class="mt-1 text-sm leading-5 text-slate-400">Defina limites do Ubuntu, estime quantos servidores cabem e escolha a prioridade de desligamento.</p>
          </div>
        </div>
      </header>

      <form id="form-recursos-ubuntu" class="space-y-5">
        <section class="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5">
          <div>
            <h3 class="font-bold text-white">Proteção automática</h3>
            <p class="mt-1 text-xs leading-5 text-slate-400">Quando ativa, bloqueia novas inicializações perto dos limites e monitora a carga para desligar um servidor com segurança.</p>
          </div>
          <label class="flex cursor-pointer items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <input id="recursos-protecao-ativa" type="checkbox" class="mt-0.5 h-4 w-4 accent-emerald-500" />
            <span>
              <span class="block text-sm font-semibold text-slate-100">Ativar proteção e desligamento automático</span>
              <span class="mt-1 block text-xs leading-5 text-slate-400">Desativada por padrão. Se o limite persistir, o servidor de menor prioridade será avisado e desligado após a contagem, mesmo com jogadores online.</span>
            </span>
          </label>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label class="space-y-1.5">
              <span class="block text-xs font-semibold text-slate-300">Limite de CPU (%)</span>
              <input id="recursos-limite-cpu" type="number" min="10" max="100" step="1" required class="ubuntu-recursos-input" />
            </label>
            <label class="space-y-1.5">
              <span class="block text-xs font-semibold text-slate-300">Limite de RAM (%)</span>
              <input id="recursos-limite-ram" type="number" min="10" max="100" step="1" required class="ubuntu-recursos-input" />
            </label>
            <label class="space-y-1.5">
              <span class="block text-xs font-semibold text-slate-300">Temperatura máxima (°C)</span>
              <input id="recursos-limite-temp" type="number" min="40" max="110" step="1" required class="ubuntu-recursos-input" />
            </label>
            <label class="space-y-1.5">
              <span class="block text-xs font-semibold text-slate-300">RAM livre reservada (MiB)</span>
              <input id="recursos-reserva-ram" type="number" min="256" max="65536" step="256" required class="ubuntu-recursos-input" />
            </label>
          </div>
          <label class="block max-w-sm space-y-1.5">
            <span class="block text-xs font-semibold text-slate-300">Minutos de aviso aos jogadores</span>
            <input id="recursos-minutos-aviso" type="number" min="1" max="30" step="1" required class="ubuntu-recursos-input" />
          </label>
          <p class="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-amber-100/80">
            A parada automática envia avisos no chat, salva o mundo e então encerra o servidor. Se os sensores de temperatura não estiverem disponíveis no Ubuntu, a proteção térmica não poderá ser aplicada.
          </p>
        </section>

        <section class="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5">
          <div>
            <h3 class="font-bold text-white">Estimativa e prioridade por servidor</h3>
            <p class="mt-1 text-xs leading-5 text-slate-400">A prioridade 1 é mantida por mais tempo; 5 é desligada primeiro. Em empate, o sistema escolhe o servidor com menos jogadores. Estimativa 0 usa o consumo observado ou um padrão vanilla/com mods.</p>
          </div>
          <div id="recursos-lista-servidores" class="space-y-3">
            <p class="text-sm text-slate-400">Carregando servidores do Crafty...</p>
          </div>
        </section>

        <section class="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5">
          <div>
            <h3 class="font-bold text-white">Estimativas padrão para servidores sem histórico</h3>
            <p class="mt-1 text-xs leading-5 text-slate-400">Valores iniciais de planejamento. Servidores com observações usam o consumo real com margem; você também pode definir um valor por servidor acima.</p>
          </div>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label class="space-y-1.5">
              <span class="block text-xs font-semibold text-slate-300">Vanilla (MiB)</span>
              <input id="recursos-ram-vanilla" type="number" min="512" max="65536" step="256" required class="ubuntu-recursos-input" />
            </label>
            <label class="space-y-1.5">
              <span class="block text-xs font-semibold text-slate-300">Com mods (MiB)</span>
              <input id="recursos-ram-mods" type="number" min="512" max="65536" step="256" required class="ubuntu-recursos-input" />
            </label>
          </div>
        </section>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <p id="recursos-feedback" role="status" class="text-sm text-slate-400"></p>
          <button type="submit" class="min-h-11 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500">
            Salvar configuração
          </button>
        </div>
      </form>
    </div>
  `;
  document.getElementById("form-recursos-ubuntu").addEventListener("submit", salvarConfiguracaoRecursosUbuntu);
  carregarConfiguracaoRecursosUbuntu();
}

async function carregarConfiguracaoRecursosUbuntu() {
  const feedback = document.getElementById("recursos-feedback");
  try {
    const resposta = await fetch("/api/ubuntu/recursos/config");
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(dados.detail || `Falha HTTP ${resposta.status}`);
    const config = dados.config || {};
    document.getElementById("recursos-protecao-ativa").checked = Boolean(config.protecao_ativa);
    document.getElementById("recursos-limite-cpu").value = config.limite_cpu_percent ?? 90;
    document.getElementById("recursos-limite-ram").value = config.limite_ram_percent ?? 90;
    document.getElementById("recursos-limite-temp").value = config.limite_temperatura_c ?? 80;
    document.getElementById("recursos-reserva-ram").value = config.reserva_ram_mb ?? 2048;
    document.getElementById("recursos-minutos-aviso").value = config.minutos_aviso ?? 1;
    document.getElementById("recursos-ram-vanilla").value = config.ram_vanilla_mb ?? 2048;
    document.getElementById("recursos-ram-mods").value = config.ram_mods_mb ?? 3072;

    const lista = document.getElementById("recursos-lista-servidores");
    const servidores = dados.servidores || [];
    lista.innerHTML = servidores.length ? servidores.map((servidor) => `
      <article class="grid grid-cols-1 items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 md:grid-cols-[minmax(0,1fr)_160px_180px]">
        <div class="min-w-0">
          <h4 class="truncate text-sm font-semibold text-slate-100">${escaparTextoRecursosUbuntu(servidor.nome)}</h4>
          <p class="mt-1 truncate text-xs text-slate-500">${escaparTextoRecursosUbuntu(servidor.versao_mc || "Versão desconhecida")} · ${servidor.mods_instalados ? `${servidor.mods_instalados} mods` : "Vanilla ou sem mods detectados"}${servidor.media_ram_mb ? ` · média observada ${servidor.media_ram_mb} MiB` : ""}</p>
        </div>
        <label class="space-y-1">
          <span class="block text-[11px] font-semibold text-slate-400">Prioridade (1–5)</span>
          <select data-prioridade-servidor="${escaparTextoRecursosUbuntu(servidor.id)}" class="ubuntu-recursos-input">
            ${[1, 2, 3, 4, 5].map((prioridade) => `<option value="${prioridade}" ${Number(servidor.prioridade) === prioridade ? "selected" : ""}>${prioridade}${prioridade === 1 ? " · manter" : prioridade === 5 ? " · desligar primeiro" : ""}</option>`).join("")}
          </select>
        </label>
        <label class="space-y-1">
          <span class="block text-[11px] font-semibold text-slate-400">RAM estimada (MiB)</span>
          <input data-estimativa-servidor="${escaparTextoRecursosUbuntu(servidor.id)}" type="number" min="0" max="65536" step="256" value="${Number(servidor.estimativa_ram_mb) || 0}" class="ubuntu-recursos-input" />
          <span class="block text-[10px] text-slate-500">0 = estimar automaticamente</span>
        </label>
      </article>
    `).join("") : '<p class="rounded-lg border border-dashed border-slate-700 p-4 text-sm text-slate-400">Nenhum servidor Crafty encontrado.</p>';
    feedback.textContent = "";
  } catch (erro) {
    feedback.textContent = `Não foi possível carregar a configuração: ${erro.message}`;
    feedback.className = "text-sm text-red-300";
  }
}

async function salvarConfiguracaoRecursosUbuntu(event) {
  event.preventDefault();
  const feedback = document.getElementById("recursos-feedback");
  feedback.textContent = "Salvando configuração...";
  feedback.className = "text-sm text-slate-400";
  const prioridades = {};
  const estimativas = {};
  document.querySelectorAll("[data-prioridade-servidor]").forEach((input) => {
    prioridades[input.dataset.prioridadeServidor] = Number(input.value);
  });
  document.querySelectorAll("[data-estimativa-servidor]").forEach((input) => {
    estimativas[input.dataset.estimativaServidor] = Number(input.value || 0);
  });
  const payload = {
    protecao_ativa: document.getElementById("recursos-protecao-ativa").checked,
    limite_cpu_percent: Number(document.getElementById("recursos-limite-cpu").value),
    limite_ram_percent: Number(document.getElementById("recursos-limite-ram").value),
    limite_temperatura_c: Number(document.getElementById("recursos-limite-temp").value),
    reserva_ram_mb: Number(document.getElementById("recursos-reserva-ram").value),
    minutos_aviso: Number(document.getElementById("recursos-minutos-aviso").value),
    ram_vanilla_mb: Number(document.getElementById("recursos-ram-vanilla").value),
    ram_mods_mb: Number(document.getElementById("recursos-ram-mods").value),
    prioridades,
    estimativas_ram_mb: estimativas,
  };
  try {
    const resposta = await fetch("/api/ubuntu/recursos/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(dados.detail || `Falha HTTP ${resposta.status}`);
    feedback.textContent = payload.protecao_ativa
      ? "Proteção ativada e configuração salva."
      : "Configuração salva. A proteção automática está desativada.";
    feedback.className = "text-sm text-emerald-300";
  } catch (erro) {
    feedback.textContent = `Falha ao salvar: ${erro.message}`;
    feedback.className = "text-sm text-red-300";
  }
}

function renderizarAbaUbuntuEnergia() {
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-4">
      <header class="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <h2 class="text-lg font-bold text-white">⚡ Energia do computador Ubuntu</h2>
        <p class="mt-1 text-xs text-slate-400">Essas ações afetam o computador e todos os servidores Minecraft hospedados nele.</p>
      </header>
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center gap-3">
        ${_renderizarBotoesEnergiaUbuntu()}
      </div>
    </div>
  `;
}

async function solicitarEnergiaComputador(acao) {
  const titulo = acao === "desligar" ? "DESLIGAR o computador servidor" : "REINICIAR o computador servidor";
  const confirmado = confirm(
    `⚠️ Atenção!\n\nVocê está prestes a ${titulo} (Ubuntu).\n\nSe o servidor Minecraft estiver online, ele será parado automaticamente antes para salvar o mundo com segurança.\n\nDeseja continuar?`
  );
  if (!confirmado) return;

  const resp = await fetch("/api/ubuntu/energia", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ acao, parar_mc_antes: true })
  });

  const dados = await resp.json().catch(() => ({}));
  if (resp.ok) {
    alert(`✅ ${dados.mensagem}`);
  } else {
    alert(`❌ ${dados.detail || "Falha ao executar comando de energia."}`);
  }
}

// =========================================================================
// 1. TRANSFERÊNCIA DE ARQUIVOS LADO A LADO (MEU COMPUTADOR <-> SERVIDOR)
// =========================================================================

function renderizarAbaUbuntuArquivos() {
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-xl px-5 py-3.5">
        <div>
          <h2 class="text-base font-bold text-white">⇄ Transferência de Arquivos (Meu Computador ⇄ Servidor Ubuntu)</h2>
          <p class="text-xs text-slate-400">Navegue pelas pastas do seu PC à esquerda e envie ou baixe arquivos do Ubuntu à direita.</p>
        </div>
        ${_renderizarBotoesEnergiaUbuntu()}
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-2 gap-4 h-[73vh]">
        <!-- METADE ESQUERDA: MEU COMPUTADOR -->
        <div class="bg-slate-900 border border-slate-800 rounded-xl flex flex-col min-h-0 overflow-hidden">
          <div class="bg-slate-950/80 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-base">💻</span>
              <span class="font-bold text-sm text-sky-400">Meu Computador (Local)</span>
            </div>
            <div class="flex items-center gap-2">
              <button onclick="selecionarPastaLocalPC()" class="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition">
                📂 Abrir Pasta do PC
              </button>
              <label class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer transition">
                📎 Escolher Arquivos
                <input id="input-arquivos-locais" type="file" multiple class="hidden" onchange="aoSelecionarArquivosInput(event)" />
              </label>
            </div>
          </div>

          <div class="bg-slate-950/40 border-b border-slate-800 px-4 py-2 text-xs text-slate-400 flex items-center justify-between">
            <span id="local-pasta-nome" class="font-mono truncate">Nenhuma pasta local selecionada</span>
            <button id="btn-enviar-todos-locais" onclick="enviarTodosSelecionadosLocal()" class="hidden px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px]">
              Enviar Todos ➔
            </button>
          </div>

          <div id="lista-arquivos-local"
            ondragover="event.preventDefault(); this.classList.add('border-sky-500', 'bg-sky-950/10')"
            ondragleave="this.classList.remove('border-sky-500', 'bg-sky-950/10')"
            ondrop="aoSoltarArquivosLocal(event)"
            class="flex-1 overflow-y-auto p-3 space-y-1.5 border-2 border-dashed border-transparent transition">
            <div class="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
              <div class="text-3xl">📂</div>
              <div class="text-sm font-semibold text-slate-300">Clique em "Abrir Pasta do PC" ou arraste arquivos para cá</div>
              <div class="text-xs text-slate-500 max-w-sm">
                Você poderá visualizar os arquivos do seu computador lado a lado com o servidor e enviá-los com um clique.
              </div>
            </div>
          </div>
        </div>

        <!-- METADE DIREITA: SERVIDOR UBUNTU -->
        <div class="bg-slate-900 border border-slate-800 rounded-xl flex flex-col min-h-0 overflow-hidden">
          <div class="bg-slate-950/80 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-base">🐧</span>
              <span class="font-bold text-sm text-emerald-400">Servidor Ubuntu</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button onclick="navegarUbuntu('~')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold">🏠 Home</button>
              <button onclick="navegarUbuntu(pastaServidorMcCache)" class="px-2.5 py-1.5 rounded-lg bg-sky-900/60 hover:bg-sky-800 text-sky-300 text-xs font-semibold">🌍 Servidor MC</button>
              <button onclick="navegarUbuntu('/var/opt/minecraft/crafty')" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold">🎮 Crafty</button>
              <button onclick="criarNovaPastaUbuntu()" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">+ Pasta</button>
            </div>
          </div>

          <div class="bg-slate-950/40 border-b border-slate-800 px-3 py-2 flex items-center gap-2">
            <button id="btn-ubuntu-voltar" onclick="voltarPastaUbuntu()" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-bold">
              ⬆ Subir
            </button>
            <input id="input-caminho-ubuntu" type="text" onkeydown="if(event.key==='Enter') navegarUbuntu(this.value)"
              class="flex-1 bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500" />
            <button onclick="navegarUbuntu(document.getElementById('input-caminho-ubuntu').value)" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs">
              Ir
            </button>
          </div>

          <div id="ubuntu-upload-status-container" class="hidden border-b border-slate-800 px-3 py-2 space-y-1" role="status" aria-live="polite">
            <p id="ubuntu-upload-status" class="text-xs text-sky-300"></p>
            <progress id="ubuntu-upload-progress" class="w-full h-2" aria-label="Upload para o Ubuntu"></progress>
          </div>
          <div id="lista-arquivos-ubuntu" class="flex-1 overflow-y-auto p-3 space-y-1">
            <div class="text-sm text-slate-400 p-4">Carregando diretórios do Ubuntu...</div>
          </div>
        </div>
      </div>
    </div>
  `;

  navegarUbuntu(caminhoAtualUbuntu || "~");
}

async function selecionarPastaLocalPC() {
  if (!window.showDirectoryPicker) {
    alert("Seu navegador não suporta navegação direta de pastas locais. Use o botão '📎 Escolher Arquivos' ou arraste os arquivos para a área esquerda.");
    return;
  }
  try {
    dirHandleLocal = await window.showDirectoryPicker();
    document.getElementById("local-pasta-nome").textContent = `📁 ${dirHandleLocal.name}`;
    await atualizarListaArquivosLocalHandle();
  } catch (_) {}
}

async function atualizarListaArquivosLocalHandle() {
  if (!dirHandleLocal) return;
  const lista = [];
  for await (const [nome, handle] of dirHandleLocal.entries()) {
    if (handle.kind === "file") {
      const file = await handle.getFile();
      lista.push(file);
    }
  }
  lista.sort((a, b) => a.name.localeCompare(b.name));
  arquivosLocaisCache = lista;
  renderizarListaArquivosLocais();
}

function aoSelecionarArquivosInput(e) {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;
  dirHandleLocal = null;
  arquivosLocaisCache = files;
  document.getElementById("local-pasta-nome").textContent = `${files.length} arquivo(s) selecionado(s)`;
  renderizarListaArquivosLocais();
}

function aoSoltarArquivosLocal(e) {
  e.preventDefault();
  e.currentTarget.classList.remove("border-sky-500", "bg-sky-950/10");
  const files = Array.from(e.dataTransfer?.files || []);
  if (files.length === 0) return;
  dirHandleLocal = null;
  arquivosLocaisCache = files;
  document.getElementById("local-pasta-nome").textContent = `${files.length} arquivo(s) pronto(s) para envio`;
  renderizarListaArquivosLocais();
}

function renderizarListaArquivosLocais() {
  const box = document.getElementById("lista-arquivos-local");
  const btnTodos = document.getElementById("btn-enviar-todos-locais");
  if (!box) return;

  if (arquivosLocaisCache.length === 0) {
    btnTodos.classList.add("hidden");
    box.innerHTML = `<div class="text-xs text-slate-500 text-center py-8">Nenhum arquivo nesta seleção.</div>`;
    return;
  }

  btnTodos.classList.remove("hidden");
  box.innerHTML = arquivosLocaisCache.map((f, idx) => `
    <div class="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800/80 rounded-lg px-3 py-2 text-xs">
      <div class="min-w-0">
        <div class="font-semibold text-slate-200 truncate" title="${f.name}">📄 ${f.name}</div>
        <div class="text-[11px] text-slate-500">${formatarBytesUbuntu(f.size)}</div>
      </div>
      <button onclick="enviarArquivoLocalUnico(${idx})"
        class="shrink-0 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] transition">
        Enviar ➔
      </button>
    </div>
  `).join("");
}

async function enviarArquivoLocalUnico(idx) {
  const file = arquivosLocaisCache[idx];
  if (!file || !caminhoAtualUbuntu) return;
  await realizarUploadParaUbuntu([file]);
}

async function enviarTodosSelecionadosLocal() {
  if (arquivosLocaisCache.length === 0 || !caminhoAtualUbuntu) return;
  await realizarUploadParaUbuntu(arquivosLocaisCache);
}

async function realizarUploadParaUbuntu(listaFiles) {
  const form = new FormData();
  form.append("destino", caminhoAtualUbuntu);
  for (const f of listaFiles) {
    form.append("arquivos", f);
  }

  const status = document.getElementById("ubuntu-upload-status");
  const progresso = document.getElementById("ubuntu-upload-progress");
  const container = document.getElementById("ubuntu-upload-status-container");
  if (status && progresso && container) {
    container.classList.remove("hidden");
    status.textContent = `Enviando ${listaFiles.length} arquivo(s)...`;
    progresso.value = 0;
  }

  try {
    const resp = await enviarFormularioComProgresso("/api/ubuntu/arquivos/upload", form, (percentual, carregado, total, envioConcluido) => {
      if (!status || !progresso) return;
      if (percentual !== null) {
        progresso.value = percentual;
        status.textContent = `Enviando arquivos: ${percentual}%`;
      } else if (envioConcluido) {
        progresso.value = 100;
        status.textContent = "Arquivos enviados; salvando no Ubuntu...";
      }
    });

    if (resp.ok) {
      if (status) status.textContent = "Upload concluído!";
      await navegarUbuntu(caminhoAtualUbuntu);
    } else {
      const err = await resp.json().catch(() => ({}));
      const mensagem = `Erro no envio: ${err.detail || resp.status}`;
      if (status) status.textContent = mensagem;
      alert(`❌ ${mensagem}`);
    }
  } catch (erro) {
    if (status) status.textContent = `Erro no envio: ${erro.message}`;
    alert(`❌ Erro no envio: ${erro.message}`);
  }
}

let caminhoPaiUbuntuCache = "/";
let pastaServidorMcCache = "/var/opt/minecraft/crafty";

async function navegarUbuntu(caminho) {
  const box = document.getElementById("lista-arquivos-ubuntu");
  if (!box) return;

  const resp = await fetch(`/api/ubuntu/arquivos/listar?caminho=${encodeURIComponent(caminho)}`);
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    box.innerHTML = `<div class="text-xs text-rose-400 p-4">❌ ${err.detail || "Erro ao abrir pasta"}</div>`;
    return;
  }

  const dados = await resp.json();
  caminhoAtualUbuntu = dados.caminho_atual;
  caminhoPaiUbuntuCache = dados.caminho_pai;
  if (dados.pasta_mc) pastaServidorMcCache = dados.pasta_mc;

  const inputCam = document.getElementById("input-caminho-ubuntu");
  if (inputCam) inputCam.value = caminhoAtualUbuntu;

  const itens = dados.itens || [];
  if (itens.length === 0) {
    box.innerHTML = `<div class="text-xs text-slate-500 text-center py-8">Pasta vazia.</div>`;
    return;
  }

  box.innerHTML = itens.map(item => {
    const icone = item.eh_dir ? "📁" : "📄";
    const infoExtra = item.eh_dir ? "Pasta" : `${formatarBytesUbuntu(item.tamanho)} • ${item.modificado}`;
    const acaoAbrir = item.eh_dir
      ? `onclick="navegarUbuntu('${item.caminho.replace(/'/g, "\\'")}')"`
      : "";
    const cursor = item.eh_dir ? "cursor-pointer hover:border-emerald-500/50" : "";

    const btnBaixar = item.eh_dir
      ? ""
      : `<a href="/api/ubuntu/arquivos/download?caminho=${encodeURIComponent(item.caminho)}&token=${encodeURIComponent(tokenSessao)}"
           class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] font-bold">⬅ Baixar</a>`;

    return `
      <div class="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800/80 rounded-lg px-3 py-2 text-xs ${cursor}">
        <div ${acaoAbrir} class="min-w-0 flex-1">
          <div class="font-semibold text-slate-200 truncate">${icone} ${item.nome}</div>
          <div class="text-[11px] text-slate-500">${infoExtra}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${btnBaixar}
          <button onclick="renomearItemUbuntu('${item.caminho.replace(/'/g, "\\'")}', '${item.nome.replace(/'/g, "\\'")}')"
            class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]">✏️</button>
          <button onclick="excluirItemUbuntu('${item.caminho.replace(/'/g, "\\'")}', '${item.nome.replace(/'/g, "\\'")}')"
            class="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 text-[11px]">🗑️</button>
        </div>
      </div>`;
  }).join("");
}

function voltarPastaUbuntu() {
  navegarUbuntu(caminhoPaiUbuntuCache || "/");
}

async function criarNovaPastaUbuntu() {
  const nome = prompt("Nome da nova pasta no servidor Ubuntu:");
  if (!nome || !nome.trim()) return;
  const resp = await fetch("/api/ubuntu/arquivos/nova-pasta", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caminho_pai: caminhoAtualUbuntu, nome: nome.trim() })
  });
  if (resp.ok) navegarUbuntu(caminhoAtualUbuntu);
  else alert("❌ Não foi possível criar a pasta.");
}

async function renomearItemUbuntu(caminho, nomeAtual) {
  const novoNome = prompt("Novo nome:", nomeAtual);
  if (!novoNome || novoNome.trim() === nomeAtual) return;
  const resp = await fetch("/api/ubuntu/arquivos/renomear", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caminho, novo_nome: novoNome.trim() })
  });
  if (resp.ok) navegarUbuntu(caminhoAtualUbuntu);
  else alert("❌ Erro ao renomear.");
}

async function excluirItemUbuntu(caminho, nome) {
  if (!confirm(`Excluir '${nome}' no servidor Ubuntu?`)) return;
  const resp = await fetch("/api/ubuntu/arquivos/excluir", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caminho })
  });
  if (resp.ok) navegarUbuntu(caminhoAtualUbuntu);
  else alert("❌ Erro ao excluir item.");
}

// =========================================================================
// 2. TERMINAL SSH / BASH REAL DO UBUNTU + POPUP EM NOVA JANELA
// =========================================================================

function abrirTerminalUbuntuNovaJanela() {
  const url = `${window.location.origin}/?popup=terminal-ubuntu`;
  window.open(url, "TerminalUbuntuPopup", "width=1050,height=680,menubar=no,toolbar=no,location=no,status=no");
}

function renderizarAbaUbuntuTerminal(ehPopup = false) {
  const container = document.getElementById("conteudo-principal");
  const alturaClasse = ehPopup ? "h-screen p-3" : "h-[calc(100vh-3rem)]";

  const barraSuperior = ehPopup
    ? `<div class="bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 flex items-center justify-between">
         <span class="text-sm font-bold text-emerald-400">🐧 Terminal Ubuntu (Sessão Independente)</span>
         <button onclick="iniciarSessaoXterm()" class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200">🔄 Reconectar</button>
       </div>`
    : `<div class="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
         <div>
           <h2 class="text-sm font-bold text-emerald-400">🐧 Terminal Shell Ubuntu (bash)</h2>
           <p class="text-xs text-slate-400">Terminal interativo completo do sistema operacional Ubuntu.</p>
         </div>
         <div class="flex items-center gap-2">
           ${_renderizarBotoesEnergiaUbuntu()}
           <button onclick="iniciarSessaoXterm()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition">
             🔄 Reconectar
           </button>
           <button onclick="abrirTerminalUbuntuNovaJanela()" class="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition">
             🪟 Abrir em Nova Janela
           </button>
         </div>
       </div>`;

  container.innerHTML = `
    <div class="flex flex-col ${alturaClasse} gap-3">
      ${barraSuperior}
      <div id="xterm-ubuntu-container" class="flex-1 bg-black border border-slate-800 rounded-xl p-2 overflow-hidden"></div>
    </div>
  `;

  iniciarSessaoXterm();
}

function iniciarSessaoXterm() {
  if (wsTerminalUbuntu) {
    try { wsTerminalUbuntu.close(); } catch (_) {}
    wsTerminalUbuntu = null;
  }
  if (terminalXterm) {
    try { terminalXterm.dispose(); } catch (_) {}
    terminalXterm = null;
  }

  const box = document.getElementById("xterm-ubuntu-container");
  if (!box) return;
  box.innerHTML = "";

  terminalXterm = new Terminal({
    cursorBlink: true,
    fontSize: 14,
    fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
    theme: {
      background: "#000000",
      foreground: "#e2e8f0",
      cursor: "#10b981",
    },
  });

  const fitAddon = new FitAddon.FitAddon();
  terminalXterm.loadAddon(fitAddon);
  terminalXterm.open(box);
  fitAddon.fit();

  const protocolo = window.location.protocol === "https:" ? "wss:" : "ws:";
  wsTerminalUbuntu = new WebSocket(`${protocolo}//${window.location.host}/api/ubuntu/ws/terminal?token=${encodeURIComponent(tokenSessao)}`);

  wsTerminalUbuntu.onopen = () => {
    fitAddon.fit();
    wsTerminalUbuntu.send(`__RESIZE__:${terminalXterm.cols}:${terminalXterm.rows}`);
    terminalXterm.focus();
  };

  wsTerminalUbuntu.onmessage = (ev) => {
    terminalXterm.write(ev.data);
  };

  wsTerminalUbuntu.onclose = () => {
    terminalXterm.write("\r\n\x1b[31m[Conexão encerrada. Clique em Reconectar.]\x1b[0m\r\n");
  };

  terminalXterm.onData((dados) => {
    if (wsTerminalUbuntu && wsTerminalUbuntu.readyState === WebSocket.OPEN) {
      wsTerminalUbuntu.send(dados);
    }
  });

  window.addEventListener("resize", () => {
    if (!terminalXterm || !wsTerminalUbuntu || wsTerminalUbuntu.readyState !== WebSocket.OPEN) return;
    fitAddon.fit();
    wsTerminalUbuntu.send(`__RESIZE__:${terminalXterm.cols}:${terminalXterm.rows}`);
  });
}