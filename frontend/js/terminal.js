let ultimoHtmlTerminal = "";
let historicoComandosTerminal = JSON.parse(localStorage.getItem("mc_terminal_hist") || "[]");
let indiceHistoricoTerminal = historicoComandosTerminal.length;

function escaparHtmlTerm(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function calcularAlturaMaximaPainel(idElemento) {
  const el = document.getElementById(idElemento);
  if (!el) return;
  const topo = el.getBoundingClientRect().top;
  const ehMobile = window.innerWidth < 768 || window.location.pathname.startsWith("/mobile");
  const mainEl = document.getElementById("conteudo-principal");
  const padBottom = mainEl ? parseFloat(getComputedStyle(mainEl).paddingBottom || "0") : 0;
  const margemInferior = ehMobile ? 74 : Math.ceil(padBottom) + 8;
  const altura = Math.max(300, Math.floor(window.innerHeight - topo - margemInferior));
  el.style.height = `${altura}px`;
}

function rolarTerminalParaFinal() {
  const box = document.getElementById("term-logs-box");
  const btn = document.getElementById("term-btn-ir-final");
  if (!box) return;
  box.scrollTop = 0;
  if (btn) btn.classList.add("hidden");
}

function verificarScrollTerminal() {
  const box = document.getElementById("term-logs-box");
  const btn = document.getElementById("term-btn-ir-final");
  if (!box || !btn) return;
  // Em flex-col-reverse, scrollTop === 0 é o final (mensagens mais recentes)
  const subiu = Math.abs(box.scrollTop) > 90;
  btn.classList.toggle("hidden", !subiu);
}

function renderizarAbaTerminal() {
  document.getElementById("conteudo-principal").innerHTML = `
    <div id="term-container-raiz" style="display:flex; flex-direction:column; gap:8px; overflow:hidden;">
      <div class="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2 shrink-0">
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
          <span class="text-xs sm:text-sm font-bold text-slate-100">🖥️ Console (latest.log)</span>
        </div>

        <input id="term-filtro-texto" oninput="carregarTerminalAoVivo(true)" type="text"
          placeholder="Filtrar logs (ERROR, WARN, Chunky...)"
          class="flex-1 min-w-[140px] bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500" />

        <select id="term-filtro-nivel" onchange="carregarTerminalAoVivo(true)"
          class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 focus:outline-none focus:border-emerald-500">
          <option value="TODOS">Todos</option>
          <option value="WARN_ERROR">WARN & ERROR</option>
          <option value="ERROR">ERROR</option>
        </select>

        <span id="term-status-lbl" class="text-[11px] text-slate-400">Sincronizado</span>

        <button onclick="carregarTerminalAoVivo(true)" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold transition">
          🔄
        </button>
      </div>

      <div class="bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-1.5 flex items-center gap-2 text-xs overflow-x-auto shrink-0">
        <span class="text-slate-400 font-semibold shrink-0">⚡</span>
        <button onclick="dispararComandoServidor('list')" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-sky-300 shrink-0 transition">list</button>
        <button onclick="dispararComandoServidor('save-all')" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-emerald-300 shrink-0 transition">save-all</button>
        <button onclick="dispararComandoServidor('whitelist list')" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-slate-200 shrink-0 transition">whitelist list</button>
        <button onclick="dispararComandoServidor('gamerule keepInventory true')" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-amber-300 shrink-0 transition">keepInventory true</button>
        <button onclick="preencherComandoTerminal('chunky progress')" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-purple-300 shrink-0 transition">chunky progress</button>
        <button onclick="preencherComandoTerminal('time set day')" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-slate-200 shrink-0 transition">time set day</button>
      </div>

      <div style="position:relative; flex:1; min-height:0;">
        <div id="term-logs-box" onscroll="verificarScrollTerminal()"
          style="height:100%; overflow-y:auto; display:flex; flex-direction:column-reverse;"
          class="p-3 bg-black/90 border border-slate-800 rounded-xl font-mono text-xs leading-relaxed select-text shadow-inner">
          <div id="term-logs-conteudo" class="space-y-0.5">
            <div class="text-slate-500">Conectando ao console do servidor...</div>
          </div>
        </div>

        <button id="term-btn-ir-final" type="button" onclick="rolarTerminalParaFinal()"
          class="hidden absolute bottom-3 right-3 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg border border-emerald-400/40 transition">
          ⬇ Ir para o final
        </button>
      </div>

      <form onsubmit="enviarComandoTerminal(event)" class="bg-slate-900 border border-slate-800 rounded-xl p-2 flex items-center gap-2 shrink-0">
        <span class="hidden sm:inline px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800 text-xs font-mono font-bold text-emerald-400 select-none">
          mc-server:~$
        </span>
        <input id="term-input-cmd" type="text" autocomplete="off"
          onkeydown="navegarHistoricoTerminal(event)"
          placeholder="Comando do servidor (ex: op Nick, list)..."
          class="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm font-mono text-emerald-100 focus:outline-none focus:border-emerald-500" />
        <button id="term-btn-executar" type="submit"
          class="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shrink-0 transition">
          ▶
        </button>
      </form>
    </div>
  `;

  calcularAlturaMaximaPainel("term-container-raiz");
  window.onresize = () => calcularAlturaMaximaPainel("term-container-raiz");

  ultimoHtmlTerminal = "";
  indiceHistoricoTerminal = historicoComandosTerminal.length;
  carregarTerminalAoVivo(true);
  return setInterval(() => carregarTerminalAoVivo(false), 2000);
}

function preencherComandoTerminal(cmd) {
  const input = document.getElementById("term-input-cmd");
  if (!input) return;
  input.value = cmd;
  input.focus();
}

function navegarHistoricoTerminal(e) {
  const input = e.target;
  if (e.key === "ArrowUp") {
    e.preventDefault();
    if (indiceHistoricoTerminal > 0) {
      indiceHistoricoTerminal--;
      input.value = historicoComandosTerminal[indiceHistoricoTerminal] || "";
    }
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    if (indiceHistoricoTerminal < historicoComandosTerminal.length - 1) {
      indiceHistoricoTerminal++;
      input.value = historicoComandosTerminal[indiceHistoricoTerminal] || "";
    } else {
      indiceHistoricoTerminal = historicoComandosTerminal.length;
      input.value = "";
    }
  }
}

async function enviarComandoTerminal(e) {
  e.preventDefault();
  const input = document.getElementById("term-input-cmd");
  const cmdBruto = input.value.trim().replace(/^\//, "");
  if (!cmdBruto) return;

  input.value = "";
  if (historicoComandosTerminal[historicoComandosTerminal.length - 1] !== cmdBruto) {
    historicoComandosTerminal.push(cmdBruto);
    historicoComandosTerminal = historicoComandosTerminal.slice(-50);
    localStorage.setItem("mc_terminal_hist", JSON.stringify(historicoComandosTerminal));
  }
  indiceHistoricoTerminal = historicoComandosTerminal.length;

  await dispararComandoServidor(cmdBruto);
}

async function dispararComandoServidor(cmd) {
  const resp = await fetch("/api/servidor/comando", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ comando: cmd })
  });

  if (resp.ok) {
    setTimeout(() => carregarTerminalAoVivo(true), 450);
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ Erro ao executar comando '${cmd}': ${err.detail || resp.status}`);
  }
}

async function carregarTerminalAoVivo(forcarScroll = false) {
  const conteudoEl = document.getElementById("term-logs-conteudo");
  if (!conteudoEl) return;

  const nivel = document.getElementById("term-filtro-nivel")?.value || "TODOS";
  const busca = document.getElementById("term-filtro-texto")?.value || "";
  const params = new URLSearchParams({ nivel, busca });

  let linhas;
  let total;
  try {
    const resp = await fetch(`/api/chat/console?${params.toString()}`);
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || `Falha HTTP ${resp.status}`);
    linhas = dados.linhas || [];
    total = dados.total || 0;
  } catch (erro) {
    const textoErro = `Falha ao consultar o console: ${erro.message}`;
    const htmlErro = `<div class="text-rose-400">${escaparHtmlTerm(textoErro)}</div>`;
    const statusLbl = document.getElementById("term-status-lbl");
    if (statusLbl) statusLbl.textContent = "Falha na comunicação";
    if (htmlErro !== ultimoHtmlTerminal || forcarScroll) {
      conteudoEl.innerHTML = htmlErro;
      ultimoHtmlTerminal = htmlErro;
    }
    return;
  }

  const novoHtml = linhas.length === 0
    ? `<div class="text-slate-500">Nenhuma linha correspondente no latest.log.</div>`
    : linhas.map(item =>
        `<div class="${item.classe_cor} whitespace-pre-wrap break-all hover:bg-slate-900/70 px-1.5 py-0.5 rounded">${escaparHtmlTerm(item.texto)}</div>`
      ).join("");

  const statusLbl = document.getElementById("term-status-lbl");
  if (statusLbl) statusLbl.textContent = `${total} linha(s)`;

  if (novoHtml === ultimoHtmlTerminal && !forcarScroll) return;

  conteudoEl.innerHTML = novoHtml;
  ultimoHtmlTerminal = novoHtml;

  if (forcarScroll) {
    rolarTerminalParaFinal();
  }
}
