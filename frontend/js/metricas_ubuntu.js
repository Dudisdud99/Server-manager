let _historicoCpuPontos = [];

function renderizarAbaUbuntuMetricas() {
  _historicoCpuPontos = [];
  const container = document.getElementById("conteudo-principal");
  container.innerHTML = `
    <div class="space-y-5">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-lg font-bold text-white">📊 Métricas & Telemetria do Servidor Ubuntu</h2>
          <p class="text-xs text-slate-400">Monitoramento em tempo real de CPU, núcleos, temperatura, memória, rede e processos.</p>
        </div>

        <div class="flex flex-wrap items-center gap-3 text-xs">
          <div class="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-slate-300">
            ⏱️ Uptime: <span id="met-uptime" class="font-bold text-emerald-400">--</span>
            <span id="met-boot" class="text-slate-500 ml-1"></span>
          </div>
          <button onclick="atualizarMetricasUbuntuAgora()"
            class="px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-500 text-white font-bold transition">
            🔄 Atualizar Agora
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span>⚙️ Uso Total de CPU</span>
            <span id="met-cpu-freq" class="font-mono text-slate-300">-- MHz</span>
          </div>
          <div id="met-cpu-total" class="text-2xl font-bold text-white">--%</div>
          <div class="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div id="met-cpu-barra" class="h-full bg-emerald-500 transition-all" style="width: 0%"></div>
          </div>
          <div id="met-load-avg" class="text-xs text-slate-400 font-mono">Load: -- / -- / --</div>
        </div>

        <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span>🧠 Memória RAM</span>
            <span id="met-ram-pct" class="font-bold text-blue-300">--%</span>
          </div>
          <div id="met-ram-valor" class="text-2xl font-bold text-white">-- / -- MB</div>
          <div class="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div id="met-ram-barra" class="h-full bg-blue-500 transition-all" style="width: 0%"></div>
          </div>
          <div id="met-swap-info" class="text-xs text-slate-400">Swap: -- / -- MB</div>
        </div>

        <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span>💾 Armazenamento (/)</span>
            <span id="met-disco-pct" class="font-bold text-purple-300">--%</span>
          </div>
          <div id="met-disco-valor" class="text-2xl font-bold text-white">-- / -- GB</div>
          <div class="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div id="met-disco-barra" class="h-full bg-purple-500 transition-all" style="width: 0%"></div>
          </div>
          <div id="met-disco-livre" class="text-xs text-slate-400">Livre: -- GB</div>
        </div>

        <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span>🌐 Tráfego de Rede</span>
            <span id="met-net-hora" class="font-mono text-slate-500">--:--:--</span>
          </div>
          <div class="space-y-1">
            <div class="text-sm font-bold text-cyan-300">⬇ Download: <span id="met-net-down">--</span></div>
            <div class="text-sm font-bold text-amber-300">⬆ Upload: <span id="met-net-up">--</span></div>
          </div>
          <div id="met-net-totais" class="text-xs text-slate-400 pt-1">Sessão: ↓ -- GB • ↑ -- GB</div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 class="text-sm font-bold text-white">🔲 Carga por Núcleo de CPU</h3>
          <div id="met-nucleos-grid" class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div class="text-xs text-slate-400">Lendo núcleos...</div>
          </div>
          <div class="pt-2 border-t border-slate-800 space-y-1.5">
            <div class="text-xs text-slate-400">Histórico recente da CPU (últimas leituras):</div>
            <div id="met-cpu-sparkline" class="flex items-end gap-1 h-14 bg-slate-950 border border-slate-800 rounded-lg p-2"></div>
          </div>
        </div>

        <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div class="space-y-2">
            <h3 class="text-sm font-bold text-white">🌡️ Sensores de Temperatura</h3>
            <div id="met-temperaturas-box" class="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div class="text-xs text-slate-400">Lendo sensores...</div>
            </div>
          </div>

          <div class="space-y-2 pt-2 border-t border-slate-800">
            <h3 class="text-sm font-bold text-white">🔌 Interfaces de Rede Ativas (LAN / Tailscale)</h3>
            <div id="met-interfaces-box" class="flex flex-wrap gap-2">
              <div class="text-xs text-slate-400">Lendo interfaces...</div>
            </div>
          </div>
        </div>
      </div>

      <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <h3 class="text-sm font-bold text-white">📋 Processos com Maior Uso de Memória / CPU</h3>
        <div id="met-processos-box" class="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div class="text-xs text-slate-400">Carregando processos...</div>
        </div>
      </div>
    </div>
  `;

  atualizarMetricasUbuntuAgora();
  return setInterval(atualizarMetricasUbuntuAgora, 3000);
}

async function atualizarMetricasUbuntuAgora() {
  if (!document.getElementById("met-cpu-total")) return;
  const resp = await fetch("/api/ubuntu/metricas");
  if (!resp.ok) return;
  const d = await resp.json();

  document.getElementById("met-uptime").textContent = d.uptime;
  document.getElementById("met-boot").textContent = `(desde ${d.boot_em})`;

  const cpuPct = d.cpu.total_percent;
  document.getElementById("met-cpu-total").textContent = `${cpuPct}%`;
  document.getElementById("met-cpu-freq").textContent = d.cpu.freq_mhz ? `${d.cpu.freq_mhz} MHz` : `${d.cpu.qtd_nucleos} threads`;
  const cpuBarra = document.getElementById("met-cpu-barra");
  cpuBarra.style.width = `${Math.min(100, cpuPct)}%`;
  cpuBarra.className = `h-full transition-all ${d.cpu.classe_cor}`;
  document.getElementById("met-load-avg").textContent = `Load: ${d.cpu.load_avg.join(" / ")}`;

  const ramPct = d.memoria.percent;
  document.getElementById("met-ram-pct").textContent = `${ramPct}%`;
  document.getElementById("met-ram-valor").textContent = `${d.memoria.usada_mb} / ${d.memoria.total_mb} MB`;
  const ramBarra = document.getElementById("met-ram-barra");
  ramBarra.style.width = `${Math.min(100, ramPct)}%`;
  ramBarra.className = `h-full transition-all ${d.memoria.classe_cor}`;
  document.getElementById("met-swap-info").textContent = `Swap: ${d.memoria.swap_usada_mb} / ${d.memoria.swap_total_mb} MB (${d.memoria.swap_percent}%)`;

  const discoPct = d.disco.percent;
  document.getElementById("met-disco-pct").textContent = `${discoPct}%`;
  document.getElementById("met-disco-valor").textContent = `${d.disco.usado_gb} / ${d.disco.total_gb} GB`;
  const discoBarra = document.getElementById("met-disco-barra");
  discoBarra.style.width = `${Math.min(100, discoPct)}%`;
  discoBarra.className = `h-full transition-all ${d.disco.classe_cor}`;
  document.getElementById("met-disco-livre").textContent = `Livre: ${d.disco.livre_gb} GB`;

  document.getElementById("met-net-hora").textContent = d.timestamp;
  document.getElementById("met-net-down").textContent = d.rede.download_fmt;
  document.getElementById("met-net-up").textContent = d.rede.upload_fmt;
  document.getElementById("met-net-totais").textContent = `Desde o boot: ↓ ${d.rede.total_recebido_gb} GB • ↑ ${d.rede.total_enviado_gb} GB`;

  const nucBox = document.getElementById("met-nucleos-grid");
  nucBox.innerHTML = (d.cpu.nucleos || []).map((n) => `
    <div class="bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-1">
      <div class="flex justify-between text-xs">
        <span class="text-slate-400 font-mono">Core ${n.indice}</span>
        <span class="font-bold text-slate-200">${n.percent}%</span>
      </div>
      <div class="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
        <div class="h-full ${n.classe_cor}" style="width: ${Math.min(100, n.percent)}%"></div>
      </div>
    </div>
  `).join("");

  _historicoCpuPontos.push({ percent: cpuPct, classe_cor: d.cpu.classe_cor });
  if (_historicoCpuPontos.length > 30) _historicoCpuPontos.shift();
  const sparkBox = document.getElementById("met-cpu-sparkline");
  sparkBox.innerHTML = _historicoCpuPontos.map((p) => `
    <div title="${p.percent}%" class="flex-1 rounded-t ${p.classe_cor}" style="height: ${Math.max(8, Math.min(100, p.percent))}%"></div>
  `).join("");

  const tempBox = document.getElementById("met-temperaturas-box");
  if (!d.temperaturas || d.temperaturas.length === 0) {
    tempBox.innerHTML = `<div class="col-span-full text-xs text-slate-500">Nenhum sensor térmico exposto pelo kernel.</div>`;
  } else {
    tempBox.innerHTML = d.temperaturas.map((t) => `
      <div class="border rounded-lg px-3 py-2 ${t.classe_cor}">
        <div class="text-xs opacity-80 truncate">${t.nome}</div>
        <div class="text-base font-bold font-mono">${t.atual}°C</div>
      </div>
    `).join("");
  }

  const ifBox = document.getElementById("met-interfaces-box");
  ifBox.innerHTML = (d.rede.interfaces || []).map((inf) => `
    <div class="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs flex items-center gap-2">
      <span class="w-2 h-2 rounded-full ${inf.ativa ? "bg-emerald-400" : "bg-slate-500"}"></span>
      <span class="font-bold text-slate-200">${inf.nome}:</span>
      <span class="font-mono text-cyan-300">${inf.ip}</span>
    </div>
  `).join("");

  const procBox = document.getElementById("met-processos-box");
  procBox.innerHTML = (d.processos || []).map((p) => `
    <div class="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs">
      <div class="truncate">
        <span class="font-mono text-slate-500 mr-1.5">#${p.pid}</span>
        <span class="font-semibold text-slate-200">${p.nome}</span>
      </div>
      <div class="flex items-center gap-3 shrink-0 font-mono">
        <span class="text-emerald-400">CPU ${p.cpu_percent}%</span>
        <span class="text-blue-400 font-bold">${p.ram_mb} MB</span>
      </div>
    </div>
  `).join("");
}
