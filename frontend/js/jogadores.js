let jogadorAtualDetalhes = null;
let permissoesJogadoresAtivas = new Set();
let jogadoresCachePermissoes = [];

function ehTelaMobileJogador() {
  return window.innerWidth < 768 || window.location.pathname.startsWith("/mobile");
}

function formatarMetaItemMC(dadosItem) {
  const idCompleto = dadosItem?.id_completo || "";
  const qtd = dadosItem?.qtd || 1;
  const dur = dadosItem?.durabilidade || null;
  const partesNs = idCompleto.split(":");
  const modNs = partesNs.length > 1 ? partesNs[0] : "minecraft";
  const slug = partesNs.pop().split("/").pop();
  const letra = (slug.match(/[a-zA-Z]/) || ["?"])[0].toUpperCase();
  const nomeLimpo = slug.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());

  let durTexto = "";
  let durPct = null;
  let durCorBarra = "bg-emerald-500";
  let durCorTexto = "text-emerald-300";

  if (dur) {
    if (dur.atual != null && dur.maxima != null) {
      durPct = dur.percentual != null ? dur.percentual : Math.round((dur.atual / dur.maxima) * 100);
      durTexto = `${dur.atual} / ${dur.maxima} (${durPct}%)`;
      if (durPct <= 20) {
        durCorBarra = "bg-rose-500";
        durCorTexto = "text-rose-300";
      } else if (durPct <= 50) {
        durCorBarra = "bg-amber-400";
        durCorTexto = "text-amber-300";
      }
    } else if (dur.dano != null) {
      durTexto = `Dano sofrido: ${dur.dano}`;
      durCorTexto = "text-amber-300";
    }
  }

  return { idCompleto, modNs, nomeLimpo, letra, qtd, durTexto, durPct, durCorBarra, durCorTexto };
}

function inspecionarItemJogador(dadosItemJson, local) {
  const dadosItem = typeof dadosItemJson === "string" ? JSON.parse(decodeURIComponent(dadosItemJson)) : dadosItemJson;
  const box = document.getElementById("inspetor-item-jogador");
  if (!box || !dadosItem) return;

  const { idCompleto, modNs, nomeLimpo, qtd, durTexto, durPct, durCorBarra, durCorTexto } = formatarMetaItemMC(dadosItem);

  const blocoDur = durTexto
    ? `<div class="pt-1 space-y-1">
         <div class="flex items-center justify-between text-xs">
           <span class="text-slate-400">Durabilidade:</span>
           <span class="font-mono font-bold ${durCorTexto}">${durTexto}</span>
         </div>
         ${durPct != null ? `<div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden"><div class="h-full ${durCorBarra}" style="width:${durPct}%"></div></div>` : ""}
       </div>`
    : "";

  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0 flex-1 space-y-1">
        <div class="text-sm font-bold text-white break-words">${nomeLimpo} <span class="text-amber-300 font-mono">x${qtd}</span></div>
        <div class="text-xs text-slate-400">Mod: <span class="text-cyan-300 font-semibold">${modNs}</span> • <span class="text-slate-400">${local}</span></div>
        ${blocoDur}
        <div class="text-[11px] font-mono text-slate-200 bg-slate-900 border border-slate-700 rounded px-2 py-1 break-all select-text">${idCompleto}</div>
      </div>
      <button type="button" onclick="document.getElementById('inspetor-item-jogador').classList.add('hidden')"
        class="px-2.5 py-1 rounded bg-slate-800 text-xs text-slate-300 shrink-0">✕</button>
    </div>
  `;
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderizarAbaJogadores() {
  permissoesJogadoresAtivas = new Set(window.__SERVIDOR_ATIVO__?.permissoes_usuario || []);
  jogadoresCachePermissoes = [];
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-4 gap-4 lg:gap-6">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 h-fit">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-bold">Jogadores</h2>
          <button onclick="carregarJogadores()" class="text-xs text-sky-400 hover:underline">🔄 Atualizar</button>
        </div>
        <div id="lista-jogadores-cards" class="space-y-2"></div>
      </div>

      <div id="detalhes-jogador-painel" class="lg:col-span-3 bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-6">
        <div class="text-sm text-slate-400">Selecione um jogador ao lado.</div>
      </div>
    </div>
  `;
  carregarJogadores();
}

async function carregarJogadores() {
  const listaEl = document.getElementById("lista-jogadores-cards");
  if (!listaEl) return;

  const resp = await fetch("/api/jogadores/");
  if (!resp.ok) return;
  const dados = await resp.json();
  const jogadores = dados.jogadores || [];
  jogadoresCachePermissoes = jogadores;

  if (jogadores.length === 0) {
    listaEl.innerHTML = `<div class="text-sm text-slate-400">Nenhum arquivo .dat encontrado em players/data.</div>`;
    return;
  }

  listaEl.innerHTML = jogadores.map(j => `
    <button onclick="selecionarJogador('${j.uuid}')"
      class="w-full text-left px-4 py-3 rounded-lg bg-slate-950/70 hover:bg-slate-800 border border-slate-800 transition flex items-center justify-between">
      <div class="min-w-0 pr-2">
        <div class="font-semibold text-slate-100 truncate">🧑 ${j.nome}</div>
        <div class="text-xs text-slate-500 font-mono truncate">${j.uuid}</div>
      </div>
      ${j.op ? `<span class="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-xs font-bold shrink-0">👑 OP</span>` : ""}
    </button>
  `).join("");

  selecionarJogador(jogadores[0].uuid);
}

function criarHtmlSlotMC(dadosItem, tituloExtra = "", destaqueHotbar = false) {
  const borda = destaqueHotbar ? "border-slate-600 bg-slate-800/80" : "border-slate-800 bg-slate-950";
  if (!dadosItem) {
    return `
      <div title="${tituloExtra || "Slot vazio"}"
        class="w-12 h-12 rounded-md border ${borda} flex items-center justify-center text-slate-700 text-xs select-none">
      </div>`;
  }

  const { idCompleto, modNs, nomeLimpo, letra, qtd, durTexto, durPct, durCorBarra } = formatarMetaItemMC(dadosItem);
  const localLabel = tituloExtra || "Inventário";
  const linhaDur = durTexto ? `\nDurabilidade: ${durTexto}` : "";
  const tooltip = `${nomeLimpo}${linhaDur}\nID: ${idCompleto}\nMod: ${modNs}\nLocal: ${localLabel}\nQuantidade: ${qtd}`;
  const payloadEnc = encodeURIComponent(JSON.stringify(dadosItem));
  const localEsc = localLabel.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

  const barraDurSlot = durPct != null
    ? `<div class="absolute bottom-0.5 left-1 right-1 h-1 bg-slate-900 rounded-full overflow-hidden"><div class="h-full ${durCorBarra}" style="width:${durPct}%"></div></div>`
    : "";

  return `
    <div title="${tooltip}"
      onclick="inspecionarItemJogador('${payloadEnc}', '${localEsc}')"
      class="relative w-12 h-12 rounded-md border ${borda} flex items-start justify-start p-1.5 hover:bg-slate-800 hover:border-sky-400 transition cursor-pointer select-none">
      <span class="text-sm font-extrabold text-sky-300 leading-none">${letra}</span>
      ${qtd > 1 ? `<span class="absolute bottom-1 right-1 px-1 rounded bg-slate-950/90 text-[10px] font-mono font-bold text-amber-300 leading-tight">${qtd}</span>` : ""}
      ${barraDurSlot}
    </div>`;
}

function criarCardItemMobileMC(dadosItem, localLabel, destaque = false) {
  const { modNs, nomeLimpo, letra, qtd, durTexto, durPct, durCorBarra, durCorTexto } = formatarMetaItemMC(dadosItem);
  const payloadEnc = encodeURIComponent(JSON.stringify(dadosItem));
  const localEsc = localLabel.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const borda = destaque ? "border-sky-700/80 bg-slate-900" : "border-slate-800 bg-slate-950";

  const blocoDurCard = durTexto
    ? `<div class="mt-1.5 space-y-1">
         <div class="text-[11px] font-mono ${durCorTexto}">Durabilidade: ${durTexto}</div>
         ${durPct != null ? `<div class="w-full h-1 bg-slate-800 rounded-full overflow-hidden"><div class="h-full ${durCorBarra}" style="width:${durPct}%"></div></div>` : ""}
       </div>`
    : "";

  return `
    <button type="button"
      onclick="inspecionarItemJogador('${payloadEnc}', '${localEsc}')"
      class="w-full text-left flex items-center justify-between gap-3 ${borda} border rounded-xl px-3.5 py-3 active:bg-slate-800 transition">
      <div class="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-sm font-extrabold text-sky-300 shrink-0">
        ${letra}
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-sm font-bold text-white leading-snug break-words">${nomeLimpo}</div>
        <div class="text-[11px] text-slate-400 truncate mt-0.5"><span class="text-cyan-300 font-medium">${modNs}</span> • ${localLabel}</div>
        ${blocoDurCard}
      </div>
      ${qtd > 1 ? `<span class="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-amber-300 font-mono text-xs font-bold shrink-0">x${qtd}</span>` : ""}
    </button>
  `;
}

function construirInventarioMobileHTML(j) {
  const itensEquip = [];
  const mapaEquip = [
    ["head", "Capacete"],
    ["chest", "Peitoral"],
    ["legs", "Calças"],
    ["feet", "Botas"],
    ["offhand", "Mão Secundária"],
  ];
  for (const [chave, rotulo] of mapaEquip) {
    if (j.equipamentos?.[chave]) {
      itensEquip.push(criarCardItemMobileMC(j.equipamentos[chave], rotulo, true));
    }
  }

  const itensAcessorios = (j.acessorios || [])
    .filter(Boolean)
    .map(ac => criarCardItemMobileMC(ac, `Acessório (${ac.local || "Mod"})`));

  const itensHotbar = [];
  for (let s = 0; s <= 8; s++) {
    const it = j.slots?.[String(s)];
    if (it) itensHotbar.push(criarCardItemMobileMC(it, `Barra Rápida • Slot ${s + 1}`, true));
  }

  const itensInventario = [];
  for (let s = 9; s <= 35; s++) {
    const it = j.slots?.[String(s)];
    if (it) itensInventario.push(criarCardItemMobileMC(it, `Inventário • Slot ${s}`));
  }

  const secao = (titulo, lista, corTitulo = "text-slate-300") => `
    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold ${corTitulo}">${titulo}</span>
        <span class="text-[11px] text-slate-500">${lista.length} item(ns)</span>
      </div>
      ${lista.length > 0
        ? `<div class="space-y-2">${lista.join("")}</div>`
        : `<div class="text-xs text-slate-500 bg-slate-950/60 border border-slate-800/80 rounded-lg px-3 py-2">Nenhum item nesta seção.</div>`}
    </div>
  `;

  return `
    <div class="space-y-4">
      <p class="text-xs text-slate-400">Toque em qualquer item para inspecionar o ID completo do mod.</p>
      <div id="inspetor-item-jogador" class="hidden bg-slate-950 border border-sky-500 rounded-xl p-3.5 shadow-lg"></div>
      ${secao("🛡️ Armaduras & Mão Secundária", itensEquip, "text-amber-300")}
      ${itensAcessorios.length > 0 ? secao("💍 Acessórios / Mods", itensAcessorios, "text-cyan-400") : ""}
      ${secao("⚡ Barra Rápida (Hotbar)", itensHotbar, "text-sky-400")}
      ${secao("🎒 Inventário", itensInventario, "text-slate-300")}
    </div>
  `;
}

function construirInventarioDesktopHTML(j) {
  const nomesArmadura = [
    ["head", "Armadura — Capacete"],
    ["chest", "Armadura — Peitoral"],
    ["legs", "Armadura — Calças"],
    ["feet", "Armadura — Botas"],
  ];
  const htmlArmadura = nomesArmadura.map(([k, rot]) => criarHtmlSlotMC(j.equipamentos?.[k], rot)).join("");

  const acessorios = j.acessorios || [];
  let htmlAcessorios = "";
  for (let i = 0; i < 8; i++) {
    const ac = acessorios[i];
    htmlAcessorios += criarHtmlSlotMC(ac, ac ? `Acessório (${ac.local})` : "Slot de Acessório (Vazio)");
  }

  let htmlInventario = "";
  for (let s = 9; s <= 35; s++) {
    htmlInventario += criarHtmlSlotMC(j.slots?.[String(s)], `Inventário (Slot ${s})`);
  }

  let htmlHotbar = "";
  for (let s = 0; s <= 8; s++) {
    htmlHotbar += criarHtmlSlotMC(j.slots?.[String(s)], `Hotbar (Slot ${s + 1})`, true);
  }

  return `
    <div class="space-y-4">
      <p class="text-xs text-slate-400">Passe o mouse ou clique em qualquer slot para ver o nome, durabilidade, ID e mod.</p>
      <div id="inspetor-item-jogador" class="hidden bg-slate-950 border border-sky-500 rounded-xl p-3.5 max-w-xl shadow-lg"></div>

      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-5 w-fit space-y-4">
        <div class="flex flex-wrap items-start gap-5">
          <div class="flex flex-col gap-1">${htmlArmadura}</div>

          <div class="flex flex-col justify-between h-[204px] w-36 bg-slate-900 border border-slate-800 rounded-lg p-3">
            <div class="text-center">
              <div class="text-xs font-bold text-sky-400 truncate">🧑 ${j.nome}</div>
              <div class="text-[11px] text-slate-400 mt-2">❤️ ${j.vida} &nbsp; 🍗 ${j.fome}</div>
              <div class="text-[11px] text-emerald-400 mt-1">✨ Nível XP: ${j.nivel_xp}</div>
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-slate-800">
              <span class="text-[11px] font-bold text-slate-400">Mão Sec.:</span>
              ${criarHtmlSlotMC(j.equipamentos?.offhand, "Mão Secundária")}
            </div>
          </div>

          <div class="space-y-1.5">
            <div class="text-[11px] font-bold text-cyan-400">Acessórios / Mods</div>
            <div class="grid grid-cols-2 gap-1">${htmlAcessorios}</div>
          </div>
        </div>

        <hr class="border-slate-800" />

        <div class="space-y-1.5">
          <div class="text-[11px] font-bold text-slate-400">Inventário</div>
          <div class="grid grid-cols-9 gap-1.5">${htmlInventario}</div>
        </div>

        <div class="space-y-1.5">
          <div class="text-[11px] font-bold text-sky-400">Barra Rápida (Hotbar)</div>
          <div class="grid grid-cols-9 gap-1.5">${htmlHotbar}</div>
        </div>
      </div>
    </div>
  `;
}

async function selecionarJogador(uuid) {
  const painel = document.getElementById("detalhes-jogador-painel");
  if (!painel) return;
  if (!permissoesJogadoresAtivas.has("inventarios")) {
    const jogador = jogadoresCachePermissoes.find((item) => item.uuid === uuid);
    if (!jogador || !permissoesJogadoresAtivas.has("gerenciar-jogadores")) return;
    painel.innerHTML = renderizarAcoesBasicasJogador(jogador);
    return;
  }
  painel.innerHTML = `<div class="text-sm text-slate-400">Lendo dados NBT de ${uuid}...</div>`;

  const resp = await fetch(`/api/jogadores/${encodeURIComponent(uuid)}`);
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    painel.innerHTML = `<div class="text-sm text-rose-400">Erro ao ler dados do jogador: ${err.detail || resp.status}</div>`;
    return;
  }

  const j = await resp.json();
  jogadorAtualDetalhes = j;

  const htmlInventario = ehTelaMobileJogador()
    ? construirInventarioMobileHTML(j)
    : construirInventarioDesktopHTML(j);

  const logsTxt = (j.logs_recentes && j.logs_recentes.length > 0)
    ? j.logs_recentes.join("\n")
    : "Nenhum registro encontrado nos logs recentes ou históricos.";

  painel.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div class="flex items-center gap-2.5">
            <h3 class="text-xl font-bold text-white">🧑 ${j.nome}</h3>
            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${j.op ? "bg-amber-500/20 text-amber-300" : "bg-slate-800 text-slate-400"}">
              ${j.op ? "👑 OP" : "Jogador"}
            </span>
          </div>
          <p class="text-xs text-slate-400 font-mono mt-0.5 break-all">${j.uuid}</p>
        </div>

        <div class="flex flex-wrap gap-2 text-xs">
          <div class="bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">❤️ Vida: <span class="font-bold text-rose-400">${j.vida} / 20</span></div>
          <div class="bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">🍗 Fome: <span class="font-bold text-amber-400">${j.fome} / 20</span></div>
          <div class="bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">✨ XP: <span class="font-bold text-emerald-400">Nv. ${j.nivel_xp}</span></div>
          <div class="bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">🎮 Modo: <span class="font-bold text-sky-400">${j.modo_jogo}</span></div>
        </div>
      </div>

      <div class="flex flex-wrap gap-2 border-b border-slate-800 pb-2">
        <button onclick="trocarSubAbaJogador('inventario')" id="subtab-btn-inventario" class="px-3.5 py-1.5 rounded-lg bg-slate-800 text-sky-400 text-xs font-bold">🎒 Inventário (${j.total_pilhas})</button>
        <button onclick="trocarSubAbaJogador('registros')" id="subtab-btn-registros" class="px-3.5 py-1.5 rounded-lg text-slate-400 hover:bg-slate-800/60 text-xs font-bold">📋 Registros & Logs</button>
        ${permissoesJogadoresAtivas.has("gerenciar-jogadores") ? `<button onclick="trocarSubAbaJogador('opcoes')" id="subtab-btn-opcoes" class="px-3.5 py-1.5 rounded-lg text-slate-400 hover:bg-slate-800/60 text-xs font-bold">⚙️ Opções</button>` : ""}
      </div>

      <div id="subtab-conteudo-inventario">
        ${htmlInventario}
      </div>

      <div id="subtab-conteudo-registros" class="hidden space-y-4">
        <div class="bg-slate-950 border border-slate-800 rounded-lg p-4 text-sm space-y-1.5">
          <div><span class="text-slate-400">Dimensão:</span> <span class="font-mono text-sky-400">${j.dimensao}</span></div>
          <div><span class="text-slate-400">Coordenadas:</span> <span class="font-mono text-slate-200">X: ${j.coordenadas.x}, Y: ${j.coordenadas.y}, Z: ${j.coordenadas.z}</span></div>
        </div>
        <div>
          <div class="text-xs font-bold text-cyan-400 mb-2">📜 Registros recentes deste jogador nos logs:</div>
          <pre class="bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-300 max-h-64 overflow-y-auto whitespace-pre-wrap">${logsTxt}</pre>
        </div>
      </div>

      ${permissoesJogadoresAtivas.has("gerenciar-jogadores") ? `<div id="subtab-conteudo-opcoes" class="hidden space-y-3">
        <div class="bg-slate-950 border border-slate-800 rounded-lg p-4 flex items-center justify-between gap-4">
          <div>
            <div class="font-bold text-sm text-slate-100">👑 Permissão de Operador (OP)</div>
            <div class="text-xs text-slate-400">Concede ou remove acesso aos comandos administrativos no servidor.</div>
          </div>
          <button onclick="acaoJogadorPainel('${j.nome}', '${j.op ? "deop" : "op"}')"
            class="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition shrink-0">
            ${j.op ? "Tirar OP" : "Dar OP"}
          </button>
        </div>

        <div class="bg-slate-950 border border-slate-800 rounded-lg p-4 flex items-center justify-between gap-4">
          <div>
            <div class="font-bold text-sm text-slate-100">👢 Desconectar Jogador (Kick)</div>
            <div class="text-xs text-slate-400">Expulsa o jogador da sessão atual.</div>
          </div>
          <button onclick="acaoJogadorPainel('${j.nome}', 'kick')"
            class="px-4 py-2 rounded-lg bg-rose-400 hover:bg-rose-300 text-slate-950 font-bold text-xs transition shrink-0">
            Desconectar
          </button>
        </div>

        <div class="bg-slate-950 border border-slate-800 rounded-lg p-4 flex items-center justify-between gap-4">
          <div>
            <div class="font-bold text-sm text-slate-100">💀 Eliminar Jogador (/kill)</div>
            <div class="text-xs text-slate-400">Envia o comando /kill para o jogador no servidor.</div>
          </div>
          <button onclick="acaoJogadorPainel('${j.nome}', 'kill')"
            class="px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-bold text-xs transition shrink-0">
            Matar Jogador
          </button>
        </div>
        <div class="bg-slate-950 border border-slate-800 rounded-lg p-4 flex items-center justify-between gap-4">
          <div>
            <div class="font-bold text-sm text-slate-100">🔨 Banir jogador</div>
            <div class="text-xs text-slate-400">Impede que o jogador entre novamente neste servidor.</div>
          </div>
          <button onclick="acaoJogadorPainel('${j.nome}', 'ban')"
            class="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold text-xs transition shrink-0">
            Banir
          </button>
        </div>
      </div>` : ""}
    </div>
  `;
}

function renderizarAcoesBasicasJogador(jogador) {
  const nome = escaparHtmlJogador(jogador.nome);
  return `
    <div class="space-y-4">
      <h3 class="text-lg font-bold text-white">Gerenciar ${nome}</h3>
      <p class="text-xs text-slate-400">A visualização de inventário não está habilitada para sua conta neste servidor.</p>
      <div class="flex flex-wrap gap-2">
        <button onclick="acaoJogadorPainel('${nome}', '${jogador.op ? "deop" : "op"}')" class="rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950">${jogador.op ? "Tirar OP" : "Dar OP"}</button>
        <button onclick="acaoJogadorPainel('${nome}', 'kick')" class="rounded-lg bg-rose-400 px-3 py-2 text-xs font-bold text-slate-950">Kick</button>
        <button onclick="acaoJogadorPainel('${nome}', 'kill')" class="rounded-lg bg-rose-500 px-3 py-2 text-xs font-bold text-slate-950">Kill</button>
        <button onclick="acaoJogadorPainel('${nome}', 'ban')" class="rounded-lg bg-rose-700 px-3 py-2 text-xs font-bold text-white">Banir</button>
      </div>
    </div>
  `;
}

function escaparHtmlJogador(valor) {
  return String(valor || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function trocarSubAbaJogador(aba) {
  ["inventario", "registros", "opcoes"].forEach(id => {
    const el = document.getElementById(`subtab-conteudo-${id}`);
    const btn = document.getElementById(`subtab-btn-${id}`);
    if (!el || !btn) return;
    if (id === aba) {
      el.classList.remove("hidden");
      btn.className = "px-3.5 py-1.5 rounded-lg bg-slate-800 text-sky-400 text-xs font-bold";
    } else {
      el.classList.add("hidden");
      btn.className = "px-3.5 py-1.5 rounded-lg text-slate-400 hover:bg-slate-800/60 text-xs font-bold";
    }
  });
}

async function acaoJogadorPainel(nome, acao) {
  if ((acao === "kick" || acao === "kill" || acao === "ban") && !confirm(`Confirmar '${acao} ${nome}'?`)) return;
  const resp = await fetch("/api/jogadores/acao", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nome, acao })
  });
  if (resp.ok) {
    alert(`Comando '${acao} ${nome}' enviado com sucesso!`);
    if (acao === "op" || acao === "deop") carregarJogadores();
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`Erro: ${err.detail || "Falha ao enviar comando"}`);
  }
}
