let inicializacaoServidorPendente = null;
let inicializacaoConclusaoTimeout = null;
let painelConclusaoInicializacao = null;

function enviarFormularioComProgresso(url, formData, aoProgredir) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);

    if (typeof tokenSessao !== "undefined" && tokenSessao) {
      xhr.setRequestHeader("Authorization", `Bearer ${tokenSessao}`);
    }
    const urlTexto = String(url);
    const servidorAtivo = localStorage.getItem("mc_servidor_ativo_id");
    if (
      servidorAtivo &&
      /^\/api\/(?:servidor|chat|mods|arquivos|jogadores|config-servidor|backups|extras\/(?:modpack|tarefas|mapa))(?:\/|$)/.test(urlTexto)
    ) {
      xhr.setRequestHeader("X-Server-ID", servidorAtivo);
    }

    xhr.upload.onprogress = (event) => {
      aoProgredir?.(
        event.lengthComputable ? Math.floor((event.loaded / event.total) * 100) : null,
        event.loaded,
        event.total,
        false
      );
    };
    xhr.upload.onload = (event) => {
      aoProgredir?.(null, event.loaded, event.total, true);
    };
    xhr.onload = () => {
      if (xhr.status === 401 && typeof encerrarSessaoLocal === "function") {
        encerrarSessaoLocal();
      }
      let dados = {};
      try {
        dados = JSON.parse(xhr.responseText || "{}");
      } catch (_) {
        dados = {};
      }
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        json: async () => dados,
      });
    };
    xhr.onerror = () => reject(new Error("Falha de rede durante o envio."));
    xhr.onabort = () => reject(new Error("Envio cancelado."));
    xhr.send(formData);
  });
}

function renderizarAbaVisaoGeral() {
  const permissoesServidor = new Set(window.__SERVIDOR_ATIVO__?.permissoes_usuario || []);
  const podeControlar = permissoesServidor.has("controlar-servidor");
  const podeVerStatus = permissoesServidor.has("visao-geral");
  const podeUsarTerminal = permissoesServidor.has("terminal");
  const servidorId = window.__SERVIDOR_ATIVO__?.id;
  const linkBaixarModpack = servidorId
    ? `/api/servidores/${encodeURIComponent(servidorId)}/modpacks/exportar-cliente?token=${encodeURIComponent(localStorage.getItem("mc_painel_token") || "")}`
    : "";
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-6">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="flex items-center gap-3 mb-1">
            <h2 id="mc-titulo-servidor" class="text-xl font-bold"></h2>
            ${podeVerStatus ? `<span id="mc-status-badge" class="mc-status-badge" data-state="unknown">CARREGANDO...</span>` : ""}
          </div>
          <p id="feedback-acao" class="text-xs text-slate-400">Pronto para receber comandos.</p>
          ${podeVerStatus ? `<p id="mc-status-feedback" class="hidden mt-1 text-xs text-amber-300" role="status"></p>` : ""}
          ${podeVerStatus ? `<div id="mc-progresso-inicializacao" class="hidden mt-3 w-full max-w-xl space-y-1.5" role="status" aria-live="polite">
            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-sky-300">
              <span id="mc-progresso-inicializacao-texto">Aguardando inicialização...</span>
              <span class="mc-startup-meta">
                Estimativa <span id="mc-progresso-inicializacao-percentual">7%</span>
                · <span id="mc-progresso-inicializacao-tempo">0s</span>
              </span>
            </div>
            <progress id="mc-progresso-inicializacao-barra" class="mc-startup-progress"
              max="100" value="0" aria-label="Progresso estimado da inicialização"></progress>
          </div>` : ""}
        </div>

        ${podeControlar ? `<div class="flex gap-3">
          <button onclick="acaoServidor('start_server')" class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-medium text-sm transition">Iniciar</button>
          <button onclick="acaoServidor('restart_server')" class="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 font-medium text-sm transition">Reiniciar</button>
          <button onclick="acaoServidor('stop_server')" class="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 font-medium text-sm transition">Parar</button>
        </div>` : ""}
      </div>

      ${(podeControlar || podeVerStatus) ? `<section class="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 class="font-bold text-white">Pronto para jogar?</h3>
            <p class="mt-1 text-sm text-slate-400">Baixe os mods instalados neste servidor para colocar na pasta <code class="text-emerald-300">.minecraft/mods</code>.</p>
          </div>
          <a href="${linkBaixarModpack}" class="inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-emerald-500">
            ⬇ Baixar mods para jogar
          </a>
        </div>
      </section>` : ""}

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
  atualizarProgressoInicializacao();
  if (podeVerStatus) {
    atualizarStatusMC();
    return setInterval(atualizarStatusMC, 3000);
  }
  return null;
}

function atualizarProgressoInicializacao(servidorExecutando = false) {
  const painel = document.getElementById("mc-progresso-inicializacao");
  if (!painel) return;
  if (inicializacaoServidorPendente && inicializacaoConclusaoTimeout) {
    clearTimeout(inicializacaoConclusaoTimeout);
    inicializacaoConclusaoTimeout = null;
    painelConclusaoInicializacao = null;
  }
  if (!inicializacaoServidorPendente) {
    if (inicializacaoConclusaoTimeout && painelConclusaoInicializacao === painel) return;
    if (inicializacaoConclusaoTimeout) {
      clearTimeout(inicializacaoConclusaoTimeout);
      inicializacaoConclusaoTimeout = null;
      painelConclusaoInicializacao = null;
    }
    painel.classList.add("hidden");
    painel.removeAttribute("aria-busy");
    return;
  }

  const segundos = Math.max(0, Math.floor((Date.now() - inicializacaoServidorPendente.iniciadoEm) / 1000));
  const texto = document.getElementById("mc-progresso-inicializacao-texto");
  const tempo = document.getElementById("mc-progresso-inicializacao-tempo");
  const percentualEl = document.getElementById("mc-progresso-inicializacao-percentual");
  const barra = document.getElementById("mc-progresso-inicializacao-barra");
  const percentual = Math.min(95, Math.round(7 + 88 * (1 - Math.exp(-segundos / 50))));
  if (texto) {
    texto.textContent = servidorExecutando
      ? "Carregando mods e mundo; aguardando o servidor aceitar conexões..."
      : "Iniciando o processo do servidor...";
  }
  if (percentualEl) percentualEl.textContent = `${percentual}%`;
  if (barra) {
    barra.value = percentual;
    barra.setAttribute("aria-valuetext", `Progresso estimado: ${percentual}%`);
  }
  if (tempo) {
    tempo.textContent = segundos < 60
      ? `${segundos}s`
      : `${Math.floor(segundos / 60)}m ${segundos % 60}s`;
  }
  painel.classList.remove("hidden");
  painel.setAttribute("aria-busy", "true");
}

function mostrarConclusaoInicializacao() {
  const painel = document.getElementById("mc-progresso-inicializacao");
  if (!painel) return;
  const texto = document.getElementById("mc-progresso-inicializacao-texto");
  const tempo = document.getElementById("mc-progresso-inicializacao-tempo");
  const percentual = document.getElementById("mc-progresso-inicializacao-percentual");
  const barra = document.getElementById("mc-progresso-inicializacao-barra");
  if (texto) texto.textContent = "Servidor pronto para receber jogadores.";
  if (tempo) tempo.textContent = "Concluído";
  if (percentual) percentual.textContent = "100%";
  if (barra) {
    barra.value = 100;
    barra.setAttribute("aria-valuetext", "Servidor pronto para receber jogadores");
  }
  painel.classList.remove("hidden");
  painel.removeAttribute("aria-busy");
  window.notificarGlobal?.(
    "Servidor iniciado",
    "O servidor está pronto para receber jogadores.",
    "sucesso",
  );
  painelConclusaoInicializacao = painel;
  inicializacaoConclusaoTimeout = setTimeout(() => {
    if (!inicializacaoServidorPendente) {
      painel.classList.add("hidden");
    }
    inicializacaoConclusaoTimeout = null;
    painelConclusaoInicializacao = null;
  }, 1800);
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

    let inicializacaoConcluida = false;
    if (dados.online) {
      if (inicializacaoServidorPendente && dados.pronto_para_conexoes === true) {
        const duracao = Date.now() - inicializacaoServidorPendente.iniciadoEm;
        if (
          inicializacaoServidorPendente.acao !== "restart_server" ||
          inicializacaoServidorPendente.observouOffline ||
          duracao >= 10000
        ) {
          inicializacaoServidorPendente = null;
          inicializacaoConcluida = true;
        }
      }
      if (!inicializacaoServidorPendente) {
        document.getElementById("mc-status-feedback")?.classList.add("hidden");
      }
    } else {
      if (inicializacaoServidorPendente) inicializacaoServidorPendente.observouOffline = true;
      const feedback = document.getElementById("mc-status-feedback");
      if (feedback && !inicializacaoServidorPendente) {
        feedback.textContent = "O Crafty respondeu, mas a instância está parada. Use Iniciar; se continuar offline, confira os logs do servidor.";
        feedback.classList.remove("hidden");
      } else if (feedback) {
        feedback.classList.add("hidden");
      }
    }
    const prontoParaEntrar = dados.online && dados.pronto_para_conexoes === true;
    if (prontoParaEntrar && !inicializacaoServidorPendente) {
      badge.textContent = "ONLINE";
      badge.dataset.state = "online";
    } else if (dados.online || inicializacaoServidorPendente) {
      badge.textContent = "INICIALIZANDO";
      badge.dataset.state = "starting";
    } else {
      badge.textContent = "OFFLINE";
      badge.dataset.state = "offline";
    }
    if (inicializacaoConcluida) {
      mostrarConclusaoInicializacao();
    } else {
      atualizarProgressoInicializacao(dados.online);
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
      badge.dataset.state = "unknown";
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
  if (acao === "start_server" || acao === "restart_server") {
    inicializacaoServidorPendente = {
      acao,
      iniciadoEm: Date.now(),
      observouOffline: false,
    };
  } else {
    inicializacaoServidorPendente = null;
  }
  atualizarProgressoInicializacao();
  msgEl.textContent = `Enviando comando ${acao}...`;
  try {
    const resp = await fetch(`/api/servidor/acao/${acao}`, { method: "POST" });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
    msgEl.textContent = `Pedido '${acao}' aceito pelo Crafty; confirmando estado...`;
    if (acao === "start_server" || acao === "restart_server") {
      window.notificarGlobal?.(
        acao === "start_server" ? "Iniciando servidor" : "Reiniciando servidor",
        "O Crafty aceitou o comando. Acompanhe o status até o servidor ficar pronto.",
        "info",
      );
    } else if (acao === "stop_server") {
      window.notificarGlobal?.("Servidor parado", "O Crafty aceitou o comando para parar o servidor.", "sucesso");
    }
    setTimeout(atualizarStatusMC, 1500);
  } catch (erro) {
    inicializacaoServidorPendente = null;
    atualizarProgressoInicializacao();
    msgEl.textContent = `Erro de comunicação com o Crafty: ${erro.message}`;
    window.notificarGlobal?.("Falha ao controlar o servidor", erro.message, "erro");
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