let propsCompletasCache = {};

const CAMPOS_PRINCIPAIS_PROPS = [
  { chave: "motd", rotulo: "Mensagem do Servidor (MOTD)", tipo: "text", colSpan: "md:col-span-2" },
  { chave: "max-players", rotulo: "Máximo de Jogadores", tipo: "number" },
  { chave: "difficulty", rotulo: "Dificuldade", tipo: "select", opcoes: ["peaceful", "easy", "normal", "hard"] },
  { chave: "gamemode", rotulo: "Modo de Jogo Padrão", tipo: "select", opcoes: ["survival", "creative", "adventure", "spectator"] },
  { chave: "view-distance", rotulo: "Distância de Visão (Chunks)", tipo: "number" },
  { chave: "simulation-distance", rotulo: "Distância de Simulação (Chunks)", tipo: "number" },
  { chave: "pvp", rotulo: "PvP Ativado", tipo: "select", opcoes: ["true", "false"] },
  { chave: "white-list", rotulo: "Exigir Whitelist", tipo: "select", opcoes: ["true", "false"] },
  { chave: "online-mode", rotulo: "Online Mode (Conta Original)", tipo: "select", opcoes: ["true", "false"] },
  { chave: "allow-flight", rotulo: "Permitir Voo (Mods/Elytra)", tipo: "select", opcoes: ["true", "false"] },
  { chave: "spawn-protection", rotulo: "Proteção do Spawn (Blocos)", tipo: "number" },
  { chave: "level-name", rotulo: "Nome da Pasta do Mundo", tipo: "text" },
  { chave: "level-seed", rotulo: "Seed do Mundo", tipo: "text" },
];

function renderizarAbaConfigServidor() {
  const podeExcluir = Boolean(window.__SERVIDOR_ATIVO__?.pode_gerenciar_usuarios);
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-6">
      <!-- Whitelist & OPs -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <!-- Whitelist -->
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-base font-bold text-slate-100">📋 Whitelist (Jogadores Permitidos)</h3>
              <p class="text-xs text-slate-400">Requer servidor online para aplicar instantaneamente</p>
            </div>
            <button onclick="carregarConfigServidor()" class="text-xs text-sky-400 hover:underline">🔄 Atualizar</button>
          </div>

          <form onsubmit="alterarListaJogador(event, 'whitelist', 'adicionar')" class="flex gap-2">
            <input id="input-add-whitelist" type="text" placeholder="Nick do jogador (ex: Dudisdu99)"
              class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500" />
            <button type="submit" class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition">
              + Adicionar
            </button>
          </form>

          <div id="lista-whitelist-box" class="space-y-1.5 max-h-48 overflow-y-auto">
            <div class="text-xs text-slate-400">Carregando...</div>
          </div>
        </div>

        <!-- Operadores (OPs) -->
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-base font-bold text-slate-100">👑 Operadores (OPs)</h3>
              <p class="text-xs text-slate-400">Administradores com acesso total a comandos no jogo</p>
            </div>
            <button onclick="carregarConfigServidor()" class="text-xs text-sky-400 hover:underline">🔄 Atualizar</button>
          </div>

          <form onsubmit="alterarListaJogador(event, 'ops', 'adicionar')" class="flex gap-2">
            <input id="input-add-ops" type="text" placeholder="Nick do administrador"
              class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500" />
            <button type="submit" class="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition">
              + Dar OP
            </button>
          </form>

          <div id="lista-ops-box" class="space-y-1.5 max-h-48 overflow-y-auto">
            <div class="text-xs text-slate-400">Carregando...</div>
          </div>
        </div>
      </div>

      <!-- Editor Visual de server.properties -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 class="text-lg font-bold text-white">⚙️ Configurações do Mundo (server.properties)</h2>
            <p class="text-xs text-slate-400">Alterações no server.properties entram em vigor após reiniciar o servidor Minecraft.</p>
          </div>
          <button onclick="salvarPropriedadesServidor()"
            class="px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-sm transition">
            💾 Salvar Alterações
          </button>
        </div>

        <div id="grid-props-principais" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div class="text-sm text-slate-400">Lendo server.properties...</div>
        </div>

        <details class="pt-3 border-t border-slate-800">
          <summary class="cursor-pointer text-xs font-bold text-slate-400 hover:text-slate-200 select-none">
            🔧 Mostrar todas as propriedades avançadas (chave=valor)
          </summary>
          <div id="grid-props-avancadas" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-4"></div>
        </details>
      </div>

      ${podeExcluir ? `
        <section class="bg-rose-950/30 border border-rose-800 rounded-xl p-5 space-y-3">
          <div>
            <h2 class="text-base font-bold text-rose-200">Zona de perigo</h2>
            <p class="mt-1 text-sm text-rose-100/80">A exclusão remove a instância do Crafty e apaga permanentemente os arquivos do servidor, incluindo mundo e backups.</p>
          </div>
          <button id="btn-excluir-servidor" type="button" onclick="excluirServidorAtual()"
            class="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-sm font-bold">
            Excluir servidor e arquivos
          </button>
          <p id="feedback-excluir-servidor" class="text-sm" role="status" aria-live="polite"></p>
        </section>
      ` : ""}
    </div>
  `;

  carregarConfigServidor();
}

async function excluirServidorAtual() {
  const servidor = window.__SERVIDOR_ATIVO__;
  if (!servidor) return;
  const confirmado = window.confirm(
    `Excluir "${servidor.nome}" do Crafty e apagar permanentemente todos os arquivos, incluindo mundo e backups?`
  );
  if (!confirmado) return;

  const botao = document.getElementById("btn-excluir-servidor");
  const feedback = document.getElementById("feedback-excluir-servidor");
  if (botao) botao.disabled = true;
  if (feedback) feedback.textContent = "Solicitando exclusão ao Crafty...";

  try {
    const resp = await fetch(`/api/servidores/${encodeURIComponent(servidor.id)}`, {
      method: "DELETE",
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);

    await window.abrirHubServidores?.();
    const hubFeedback = document.getElementById("hub-feedback");
    if (hubFeedback) {
      hubFeedback.textContent = dados.crafty_excluido
        ? `Servidor "${dados.nome}" e seus arquivos foram excluídos.`
        : `O registro de "${dados.nome}" foi removido; a instância já não estava listada no Crafty.`;
      hubFeedback.dataset.tipo = "";
    }
  } catch (erro) {
    if (feedback) feedback.textContent = `Não foi possível excluir o servidor: ${erro.message}`;
    if (botao) botao.disabled = false;
  }
}

async function carregarConfigServidor() {
  const resp = await fetch("/api/config-servidor/");
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    alert(`Erro ao carregar configurações: ${err.detail || resp.status}`);
    return;
  }

  const dados = await resp.json();
  propsCompletasCache = dados.propriedades || {};

  // Renderizar Whitelist
  const wlBox = document.getElementById("lista-whitelist-box");
  const wl = dados.whitelist || [];
  wlBox.innerHTML = wl.length === 0
    ? `<div class="text-xs text-slate-500">Nenhum jogador na whitelist.</div>`
    : wl.map(item => `
        <div class="flex items-center justify-between bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2 text-sm">
          <div>
            <span class="font-semibold text-slate-200">🧑 ${item.name}</span>
            <span class="text-[11px] text-slate-500 font-mono ml-2">${item.uuid || ""}</span>
          </div>
          <button onclick="removerDaLista('whitelist', '${item.name}')" class="text-xs text-rose-400 hover:underline">Remover</button>
        </div>`).join("");

  // Renderizar OPs
  const opsBox = document.getElementById("lista-ops-box");
  const ops = dados.ops || [];
  opsBox.innerHTML = ops.length === 0
    ? `<div class="text-xs text-slate-500">Nenhum operador registrado em ops.json.</div>`
    : ops.map(item => `
        <div class="flex items-center justify-between bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2 text-sm">
          <div>
            <span class="font-semibold text-amber-300">👑 ${item.name}</span>
            <span class="text-[11px] text-slate-500 ml-2">Nível ${item.level || 4}</span>
          </div>
          <button onclick="removerDaLista('ops', '${item.name}')" class="text-xs text-rose-400 hover:underline">Tirar OP</button>
        </div>`).join("");

  // Renderizar Campos Principais
  const chavesPrincipais = new Set(CAMPOS_PRINCIPAIS_PROPS.map(c => c.chave));
  const gridPrinc = document.getElementById("grid-props-principais");
  gridPrinc.innerHTML = CAMPOS_PRINCIPAIS_PROPS.map(campo => {
    const val = propsCompletasCache[campo.chave] ?? "";
    const span = campo.colSpan || "";
    if (campo.tipo === "select") {
      const opts = campo.opcoes.map(op => `<option value="${op}" ${val === op ? "selected" : ""}>${op}</option>`).join("");
      return `
        <div class="${span} space-y-1">
          <label class="block text-xs font-semibold text-slate-300">${campo.rotulo} <span class="text-slate-500 font-mono">(${campo.chave})</span></label>
          <select data-prop-key="${campo.chave}" class="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500">
            ${opts}
          </select>
        </div>`;
    }
    return `
      <div class="${span} space-y-1">
        <label class="block text-xs font-semibold text-slate-300">${campo.rotulo} <span class="text-slate-500 font-mono">(${campo.chave})</span></label>
        <input type="${campo.tipo}" data-prop-key="${campo.chave}" value="${String(val).replace(/"/g, "&quot;")}"
          class="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500" />
      </div>`;
  }).join("");

  // Renderizar Campos Avançados
  const gridAvanc = document.getElementById("grid-props-avancadas");
  const chavesExtras = Object.keys(propsCompletasCache).filter(k => !chavesPrincipais.has(k)).sort();
  gridAvanc.innerHTML = chavesExtras.map(chave => {
    const val = propsCompletasCache[chave] ?? "";
    return `
      <div class="space-y-1">
        <label class="block text-[11px] font-mono text-slate-400 truncate" title="${chave}">${chave}</label>
        <input type="text" data-prop-key="${chave}" value="${String(val).replace(/"/g, "&quot;")}"
          class="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-500" />
      </div>`;
  }).join("");
}

async function salvarPropriedadesServidor() {
  const inputs = document.querySelectorAll("[data-prop-key]");
  const atualizadas = { ...propsCompletasCache };
  inputs.forEach(el => {
    atualizadas[el.getAttribute("data-prop-key")] = el.value;
  });

  const resp = await fetch("/api/config-servidor/propriedades", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ propriedades: atualizadas })
  });

  if (resp.ok) {
    alert("✅ server.properties salvo! Reinicie o servidor Minecraft para aplicar.");
    carregarConfigServidor();
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ Erro ao salvar: ${err.detail || resp.status}`);
  }
}

async function alterarListaJogador(e, tipoLista, acao) {
  e.preventDefault();
  const input = document.getElementById(`input-add-${tipoLista}`);
  const nome = input.value.trim();
  if (!nome) return;

  const resp = await fetch(`/api/config-servidor/${tipoLista}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nome, acao })
  });

  if (resp.ok) {
    input.value = "";
    setTimeout(carregarConfigServidor, 700);
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ ${err.detail || "Erro ao executar comando"}`);
  }
}

async function removerDaLista(tipoLista, nome) {
  if (!confirm(`Remover '${nome}' de ${tipoLista}?`)) return;
  const resp = await fetch(`/api/config-servidor/${tipoLista}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nome, acao: "remover" })
  });
  if (resp.ok) {
    setTimeout(carregarConfigServidor, 700);
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ ${err.detail || "Erro ao remover"}`);
  }
}