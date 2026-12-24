function renderizarAbaVisaoGeral() {
  const permissoesServidor = new Set(window.__SERVIDOR_ATIVO__?.permissoes_usuario || []);
  const podeControlar = permissoesServidor.has("controlar-servidor");
  const podeVerStatus = permissoesServidor.has("visao-geral");
  const podeUsarTerminal = permissoesServidor.has("terminal");
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-6">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="flex items-center gap-3 mb-1">
            <h2 id="mc-titulo-servidor" class="text-xl font-bold"></h2>
            ${podeVerStatus ? `<span id="mc-status-badge" class="px-3 py-1 rounded-full text-xs font-bold bg-slate-800 text-slate-400">CARREGANDO...</span>` : ""}
          </div>
          <p id="feedback-acao" class="text-xs text-slate-400">Pronto para receber comandos.</p>
          ${podeVerStatus ? `<p id="mc-status-feedback" class="hidden mt-1 text-xs text-amber-300" role="status"></p>` : ""}
        </div>

        ${podeControlar ? `<div class="flex gap-3">
          <button onclick="acaoServidor('start_server')" class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-medium text-sm transition">Iniciar</button>
          <button onclick="acaoServidor('restart_server')" class="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 font-medium text-sm transition">Reiniciar</button>
          <button onclick="acaoServidor('stop_server')" class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 font-medium text-sm transition">Parar</button>
        </div>` : ""}
      </div>

      ${podeVerStatus ? `<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <div class="text-xs text-slate-400 uppercase mb-1">Memória Java (MC)</div>
          <div id="mc-ram" class="text-2xl font-bold text-emerald-400">--</div>
        </div>` : ""}
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <div class="text-xs text-slate-400 uppercase mb-1">CPU Servidor</div>
          <div id="mc-cpu" class="text-2xl font-bold text-sky-400">--</div>
        </div>
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <div class="text-xs text-slate-400 uppercase mb-1">Jogadores Online</div>
          <div id="mc-jogadores" class="text-2xl font-bold text-purple-400">--</div>
        </div>
      </div>

      ${podeUsarTerminal ? `<div class="bg-slate-900 border border-slate-800 rounded-xl p-6">
        <h3 class="text-base font-semibold mb-3">Enviar Comando ao Console</h3>
        <form onsubmit="enviarComando(event)" class="flex gap-3">
          <input id="input-comando" type="text" placeholder="Ex: say Servidor reiniciando em 5 minutos! ou whitelist list"
            class="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-sky-500" />
          <button type="submit" class="px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 font-medium text-sm transition">Enviar</button>
        </form>
      </div>` : ""}
    </div>
  `;
  const servidorAtivo = window.__SERVIDOR_ATIVO__;
  const nomeServidor = servidorAtivo?.nome?.trim() || "Servidor Minecraft";
  const loader = servidorAtivo?.loader
    ? ` (${servidorAtivo.loader[0].toUpperCase()}${servidorAtivo.loader.slice(1)})`
    : "";
  document.getElementById("mc-titulo-servidor").textContent = `${nomeServidor}${loader}`;
  if (podeVerStatus) {
    atualizarStatusMC();
    return setInterval(atualizarStatusMC, 3000);
  }
  return null;
}

async function atualizarStatusMC() {
  try {
    const resp = await fetch("/api/servidor/status");
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
    }
    if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
      throw new Error("O Crafty retornou um status inválido.");
    }
    if (typeof dados.online !== "boolean") {
      throw new Error("O Crafty não retornou o estado do servidor.");
    }

    const badge = document.getElementById("mc-status-badge");
    if (!badge) return;
    document.getElementById("mc-status-feedback")?.classList.add("hidden");

    if (dados.online) {
      badge.textContent = "ONLINE";
      badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30";
      document.getElementById("mc-status-feedback")?.classList.add("hidden");
    } else {
      badge.textContent = "OFFLINE";
      badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30";
      const feedback = document.getElementById("mc-status-feedback");
      if (feedback) {
        feedback.textContent = "O Crafty respondeu, mas a instância está parada. Use Iniciar; se continuar offline, confira os logs do servidor.";
        feedback.classList.remove("hidden");
      }
    }

    document.getElementById("mc-ram").textContent =
      `${dados.mem ?? "--"} (${dados.mem_percent ?? "--"}%)`;
    document.getElementById("mc-cpu").textContent = `${dados.cpu ?? "--"}%`;
    document.getElementById("mc-jogadores").textContent =
      `${dados.jogadores_online ?? "--"} / ${dados.jogadores_max ?? "--"}`;
  } catch (e) {
    console.error("Erro ao atualizar status MC:", e);
    const badge = document.getElementById("mc-status-badge");
    if (badge) {
      badge.textContent = "INDISPONÍVEL";
      badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30";
    }
    const ram = document.getElementById("mc-ram");
    const cpu = document.getElementById("mc-cpu");
    const jogadores = document.getElementById("mc-jogadores");
    if (ram) ram.textContent = "--";
    if (cpu) cpu.textContent = "--";
    if (jogadores) jogadores.textContent = "-- / --";
    const feedback = document.getElementById("mc-status-feedback");
    if (feedback) {
      feedback.textContent = `Não foi possível consultar o status: ${e.message || e}`;
      feedback.classList.remove("hidden");
    }
  }
}

async function acaoServidor(acao) {
  const msgEl = document.getElementById("feedback-acao");
  msgEl.textContent = `Enviando comando ${acao}...`;
  try {
    const resp = await fetch(`/api/servidor/acao/${acao}`, { method: "POST" });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
    msgEl.textContent = `Pedido '${acao}' aceito pelo Crafty; confirmando estado...`;
    setTimeout(atualizarStatusMC, 1500);
  } catch (erro) {
    msgEl.textContent = `Erro de comunicação com o Crafty: ${erro.message}`;
  }
}

async function enviarComando(e) {
  e.preventDefault();
  const input = document.getElementById("input-comando");
  const cmd = input.value.trim();
  if (!cmd) return;

  const msgEl = document.getElementById("feedback-acao");
  try {
    const resp = await fetch("/api/servidor/comando", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comando: cmd })
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
    msgEl.textContent = `Comando enviado ao Crafty: ${cmd}`;
    input.value = "";
  } catch (erro) {
    msgEl.textContent = `Erro de comunicação com o Crafty: ${erro.message}`;
  }
}