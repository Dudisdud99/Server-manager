let ultimoHtmlChat = "";
let jogadoresChatCache = [];

function escaparHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function calcularAlturaMaximaChat() {
  const el = document.getElementById("chat-container-raiz");
  if (!el) return;
  const topo = el.getBoundingClientRect().top;
  const ehMobile = window.innerWidth < 768 || window.location.pathname.startsWith("/mobile");
  const mainEl = document.getElementById("conteudo-principal");
  const padBottom = mainEl ? parseFloat(getComputedStyle(mainEl).paddingBottom || "0") : 0;
  const margemInferior = ehMobile ? 74 : Math.ceil(padBottom) + 8;
  const altura = Math.max(300, Math.floor(window.innerHeight - topo - margemInferior));
  el.style.height = `${altura}px`;
}

function rolarChatParaFinal() {
  const box = document.getElementById("chat-mensagens-box");
  const btn = document.getElementById("chat-btn-ir-final");
  if (!box) return;
  box.scrollTop = 0;
  if (btn) btn.classList.add("hidden");
}

function verificarScrollChat() {
  const box = document.getElementById("chat-mensagens-box");
  const btn = document.getElementById("chat-btn-ir-final");
  if (!box || !btn) return;
  const subiu = Math.abs(box.scrollTop) > 90;
  btn.classList.toggle("hidden", !subiu);
}

function renderizarAbaChat() {
  const remetenteSalvo = localStorage.getItem("chat_remetente") || "Herobrine";

  document.getElementById("conteudo-principal").innerHTML = `
    <div id="chat-container-raiz" style="display:flex; flex-direction:column; gap:8px; overflow:hidden;">
      <div class="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2 shrink-0">
        <span class="text-xs font-bold text-sky-400">💬</span>
        <select id="chat-filtro-jogador" onchange="carregarChat(true)"
          class="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs sm:text-sm font-semibold text-slate-200 focus:outline-none focus:border-sky-500">
          <option value="__TODOS__">Todos os jogadores</option>
        </select>

        <input id="chat-filtro-texto" oninput="carregarChat(true)" type="text" placeholder="Filtrar texto..."
          class="flex-1 min-w-[120px] bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-sky-500" />

        <button onclick="carregarChat(true)" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold transition">
          🔄
        </button>
      </div>

      <div style="position:relative; flex:1; min-height:0;">
        <div id="chat-mensagens-box" onscroll="verificarScrollChat()"
          style="height:100%; overflow-y:auto; display:flex; flex-direction:column-reverse;"
          class="p-3 bg-slate-900/90 border border-slate-800 rounded-xl">
          <div id="chat-mensagens-conteudo" class="space-y-1.5">
            <div class="text-sm text-slate-400">Carregando conversas...</div>
          </div>
        </div>

        <button id="chat-btn-ir-final" type="button" onclick="rolarChatParaFinal()"
          class="hidden absolute bottom-3 right-3 px-3 py-1.5 rounded-full bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-lg border border-sky-400/40 transition">
          ⬇ Ir para o final
        </button>
      </div>

      <div class="bg-slate-900 border border-slate-800 rounded-xl p-2.5 space-y-2 shrink-0">
        <div class="flex flex-wrap items-center gap-2">
          <label class="text-xs font-bold text-amber-300">🏷️ Como:</label>
          <input id="chat-remetente" type="text" value="${escaparHtml(remetenteSalvo)}"
            oninput="localStorage.setItem('chat_remetente', this.value)"
            class="w-28 sm:w-40 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs sm:text-sm font-bold text-amber-300 focus:outline-none focus:border-sky-500" />

          <label class="text-xs font-bold text-purple-400">🎯 Para:</label>
          <select id="chat-destinatario" onchange="atualizarVisualEnvioChat()"
            class="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs sm:text-sm font-bold text-purple-300 focus:outline-none focus:border-sky-500">
            <option value="">📢 Todos</option>
          </select>

          <span id="chat-status-lbl" class="ml-auto text-[11px] text-slate-400">Sincronizado</span>
        </div>

        <form onsubmit="enviarMensagemChat(event)" class="flex gap-2">
          <input id="chat-input-msg" type="text" placeholder="Digite sua mensagem pública..."
            class="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-sky-500" />
          <button id="chat-btn-enviar" type="submit"
            class="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shrink-0 transition">
            📨 Enviar
          </button>
        </form>
      </div>
    </div>
  `;

  calcularAlturaMaximaChat();
  window.onresize = calcularAlturaMaximaChat;

  ultimoHtmlChat = "";
  carregarChat(true);
  return setInterval(() => carregarChat(false), 3000);
}

function atualizarVisualEnvioChat() {
  const dest = document.getElementById("chat-destinatario")?.value || "";
  const input = document.getElementById("chat-input-msg");
  const btn = document.getElementById("chat-btn-enviar");
  if (!input || !btn) return;

  if (dest) {
    input.placeholder = `🔒 Mensagem privada para ${dest}...`;
    btn.textContent = "🔒 Privado";
    btn.className = "px-4 py-1.5 rounded-lg bg-purple-400 hover:bg-purple-300 text-slate-950 font-bold text-sm shrink-0 transition";
  } else {
    input.placeholder = "Digite sua mensagem pública...";
    btn.textContent = "📨 Enviar";
    btn.className = "px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shrink-0 transition";
  }
}

function atualizarCombosJogadoresChat(jogadores) {
  const selFiltro = document.getElementById("chat-filtro-jogador");
  const selDest = document.getElementById("chat-destinatario");
  if (!selFiltro || !selDest) return;

  if (jogadores.join("|") === jogadoresChatCache.join("|")) return;
  jogadoresChatCache = jogadores;

  const valFiltro = selFiltro.value || "__TODOS__";
  const valDest = selDest.value || "";

  selFiltro.innerHTML = `<option value="__TODOS__">Todos os jogadores</option>` +
    jogadores.map(j => `<option value="${escaparHtml(j)}">🧑 ${escaparHtml(j)}</option>`).join("");
  selFiltro.value = jogadores.includes(valFiltro) ? valFiltro : "__TODOS__";

  selDest.innerHTML = `<option value="">📢 Todos</option>` +
    jogadores.map(j => `<option value="${escaparHtml(j)}">🔒 ${escaparHtml(j)}</option>`).join("");
  selDest.value = jogadores.includes(valDest) ? valDest : "";
  atualizarVisualEnvioChat();
}

async function carregarChat(forcarScroll = false) {
  const conteudoEl = document.getElementById("chat-mensagens-conteudo");
  if (!conteudoEl) return;

  const jogador = document.getElementById("chat-filtro-jogador")?.value || "__TODOS__";
  const busca = document.getElementById("chat-filtro-texto")?.value || "";
  const params = new URLSearchParams({ jogador, busca });

  const resp = await fetch(`/api/chat/historico?${params.toString()}`);
  if (!resp.ok) return;
  const dados = await resp.json();

  atualizarCombosJogadoresChat(dados.jogadores || []);
  const eventos = dados.eventos || [];

  const novoHtml = eventos.length === 0
    ? `<div class="text-sm text-slate-500 text-center py-12">Nenhuma mensagem encontrada.</div>`
    : eventos.map(m => {
        const tipo = m.tipo || "chat";
        const ts = escaparHtml(m.timestamp);
        const autor = escaparHtml(m.autor);
        const dest = escaparHtml(m.destinatario);
        const texto = escaparHtml(m.mensagem);

        if (tipo === "reinicio") {
          return `<div class="my-3 text-center text-xs text-slate-500">────────── 🔄 ${texto} ──────────</div>`;
        }
        if (tipo === "entrada") {
          return `
            <div class="px-3 py-1 rounded-lg bg-emerald-950/15 border-l-2 border-emerald-500/60 text-xs">
              <span class="text-slate-500 font-mono mr-2">[${ts}]</span>
              <span class="text-emerald-400">➔ ${texto}</span>
            </div>`;
        }
        if (tipo === "saida") {
          return `
            <div class="px-3 py-1 rounded-lg bg-amber-950/15 border-l-2 border-amber-500/60 text-xs">
              <span class="text-slate-500 font-mono mr-2">[${ts}]</span>
              <span class="text-amber-400">← ${texto}</span>
            </div>`;
        }
        if (tipo === "morte") {
          return `
            <div class="px-3 py-1.5 rounded-lg bg-slate-950/80 border-l-4 border-rose-400 text-sm">
              <span class="text-xs text-slate-500 font-mono mr-2">[${ts}]</span>
              <span class="text-rose-400">💀 ${texto}</span>
            </div>`;
        }

        const tagPrivado = dest
          ? `<span class="text-xs font-bold text-purple-300 mr-1">[Privado → ${dest}]</span>`
          : "";

        return `
          <div class="px-3 py-1.5 rounded-lg ${m.classe_fundo} text-sm leading-relaxed" style="border-left: 3px solid ${m.cor_borda};">
            <span class="text-xs text-slate-500 font-mono mr-2">[${ts}]</span>
            ${tagPrivado}
            <span class="font-bold" style="color: ${m.cor_autor};">${autor}:</span>
            <span class="text-slate-200">${texto}</span>
          </div>`;
      }).join("");

  const statusLbl = document.getElementById("chat-status-lbl");
  if (statusLbl) statusLbl.textContent = `${dados.total_registros || 0} reg.`;

  if (novoHtml === ultimoHtmlChat && !forcarScroll) return;

  conteudoEl.innerHTML = novoHtml;
  ultimoHtmlChat = novoHtml;

  if (forcarScroll) {
    rolarChatParaFinal();
  }
}

async function enviarMensagemChat(e) {
  e.preventDefault();
  const inputRem = document.getElementById("chat-remetente");
  const inputMsg = document.getElementById("chat-input-msg");
  const selectDest = document.getElementById("chat-destinatario");
  const msg = inputMsg.value.trim();
  if (!msg) return;

  const remetente = inputRem.value.trim() || "Admin";
  localStorage.setItem("chat_remetente", remetente);

  const resp = await fetch("/api/chat/enviar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mensagem: msg,
      remetente: remetente,
      destinatario: selectDest.value || ""
    })
  });

  if (resp.ok) {
    inputMsg.value = "";
    await carregarChat(true);
  }
}
