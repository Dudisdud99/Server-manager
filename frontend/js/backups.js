function renderizarAbaBackups() {
  const ehAdmin = usuarioLogado?.role === "admin";

  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-6">
      <!-- Painel de Criação de Snapshot / Perfil -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-bold text-white">💾 Backups, Snapshots & Perfis de Mods</h2>
            <p class="text-xs text-slate-400">
              Salve snapshots seguros do mundo ou crie perfis fechados da pasta <code class="text-amber-300">mods/</code> + <code class="text-amber-300">config/</code> antes de testar novos mods.
            </p>
          </div>
          <span id="backups-pasta-lbl" class="text-xs font-mono text-slate-500"></span>
        </div>

        <form onsubmit="criarNovoBackup(event)" class="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div class="space-y-1">
            <label class="block text-xs font-semibold text-slate-300">Tipo de Pacote</label>
            <select id="backup-tipo" class="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500">
              <option value="mods">🧩 Perfil de Mods (mods + config)</option>
              <option value="mundo">🌍 Apenas Mundo (world + players)</option>
              <option value="completo">📦 Completo (Mundo + Mods + Configs)</option>
            </select>
          </div>

          <div class="md:col-span-2 space-y-1">
            <label class="block text-xs font-semibold text-slate-300">Nome do Perfil / Rótulo</label>
            <input id="backup-rotulo" type="text" placeholder="Ex: fabric-26-2-estavel ou teste-create-mod"
              class="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500" />
          </div>

          <button id="btn-criar-backup" type="submit"
            class="w-full px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition">
            ➕ Salvar Pacote
          </button>
        </form>
      </div>

      <!-- Seção: Agendador Automático (Rotinas Diárias) -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h3 class="text-base font-bold text-cyan-300">⏰ Agendador Automático (Rotinas Diárias)</h3>
          <p class="text-xs text-slate-400">Agende backups automáticos do mundo, reinícios programados ou comandos diários com aviso no chat.</p>
        </div>

        ${ehAdmin ? `
          <form onsubmit="criarNovaTarefaAgendada(event)" class="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
            <div class="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div class="space-y-1">
                <label class="block text-xs font-semibold text-slate-300">Nome da Rotina</label>
                <input id="tar-nome" type="text" required placeholder="Ex: Backup Madrugada"
                  class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500" />
              </div>

              <div class="space-y-1">
                <label class="block text-xs font-semibold text-slate-300">Ação</label>
                <select id="tar-tipo" onchange="document.getElementById('tar-comando-wrap').classList.toggle('hidden', this.value !== 'comando')"
                  class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500">
                  <option value="backup">💾 Backup do Mundo</option>
                  <option value="reiniciar">🔄 Reiniciar Servidor</option>
                  <option value="comando">⌨️ Comando Console</option>
                </select>
              </div>

              <div class="space-y-1">
                <label class="block text-xs font-semibold text-slate-300">Horário Diário</label>
                <input id="tar-horario" type="time" required value="04:00"
                  class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500" />
              </div>

              <button type="submit" class="w-full py-2 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition">
                + Adicionar Rotina
              </button>
            </div>

            <div id="tar-comando-wrap" class="hidden space-y-1">
              <label class="block text-xs font-semibold text-slate-300">Comando do Servidor (sem barra)</label>
              <input id="tar-comando" type="text" placeholder="Ex: say Limpando itens do chão..."
                class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500" />
            </div>
          </form>
        ` : `<div class="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg p-3">Apenas administradores podem criar ou remover rotinas agendadas.</div>`}

        <div id="lista-tarefas-agendadas" class="space-y-2">
          <div class="text-xs text-slate-400">Carregando rotinas agendadas...</div>
        </div>
      </div>

      <!-- Seção: Perfis de Mods / Modpacks -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-base font-bold text-amber-300">🧩 Perfis de Mods Salvos (mods + config)</h3>
            <p class="text-xs text-slate-400">Troca apenas os mods e configurações, mantendo o mapa e inventários intactos.</p>
          </div>
          <button onclick="carregarBackups()" class="text-xs text-sky-400 hover:underline">🔄 Atualizar</button>
        </div>

        <div id="lista-perfis-mods-box" class="space-y-2">
          <div class="text-sm text-slate-400">Carregando perfis...</div>
        </div>
      </div>

      <!-- Seção: Backups de Mundo & Completos -->
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-base font-bold text-slate-100">🌍 Snapshots do Mundo & Backups Completos</h3>
            <p class="text-xs text-slate-400">Restaurar substitui o mundo salvo (um backup de segurança prévio é gerado automaticamente).</p>
          </div>
          <button onclick="carregarBackups()" class="text-xs text-sky-400 hover:underline">🔄 Atualizar</button>
        </div>

        <div id="lista-backups-box" class="space-y-2">
          <div class="text-sm text-slate-400">Carregando backups...</div>
        </div>
      </div>
    </div>
  `;

  carregarBackups();
  if (typeof carregarTarefasAgendadas === "function") {
    carregarTarefasAgendadas();
  }
}

function _renderizarCardPacote(b) {
  const ehPerfil = b.tipo === "Perfil Mods";
  const badgeCor = ehPerfil
    ? "bg-amber-500/20 text-amber-300"
    : b.tipo === "Completo"
      ? "bg-purple-500/20 text-purple-300"
      : "bg-sky-500/20 text-sky-300";

  const btnRestaurarTxt = ehPerfil ? "⚡ Aplicar Perfil" : "⏪ Restaurar";

  return `
    <div class="flex flex-wrap items-center justify-between gap-3 bg-slate-950/70 border border-slate-800 rounded-lg px-4 py-3">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded text-[11px] font-bold ${badgeCor}">${b.tipo}</span>
          <span class="font-mono text-sm font-semibold text-slate-100 truncate">${b.nome}</span>
        </div>
        <div class="text-xs text-slate-400 mt-1">📅 ${b.criado_em} &nbsp;•&nbsp; 💿 ${b.tamanho_mb} MB</div>
      </div>

      <div class="flex items-center gap-2">
        <a href="/api/backups/download/${encodeURIComponent(b.nome)}?token=${encodeURIComponent(tokenSessao)}&server_id=${encodeURIComponent(localStorage.getItem("mc_servidor_ativo_id") || "")}"
          class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition">
          ⬇️ Baixar
        </a>
        <button onclick="restaurarBackup('${b.nome}', ${ehPerfil})"
          class="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs font-bold transition">
          ${btnRestaurarTxt}
        </button>
        <button onclick="excluirBackup('${b.nome}')"
          class="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 text-xs font-bold transition">
          🗑️ Excluir
        </button>
      </div>
    </div>`;
}

async function carregarBackups() {
  const boxMundo = document.getElementById("lista-backups-box");
  const boxMods = document.getElementById("lista-perfis-mods-box");
  if (!boxMundo || !boxMods) return;

  const resp = await fetch("/api/backups/");
  if (!resp.ok) {
    boxMundo.innerHTML = `<div class="text-sm text-rose-400">Erro ao carregar lista de backups.</div>`;
    return;
  }

  const dados = await resp.json();
  const pastaLbl = document.getElementById("backups-pasta-lbl");
  if (pastaLbl && dados.pasta) pastaLbl.textContent = dados.pasta;

  const lista = dados.backups || [];
  const perfisMods = lista.filter(b => b.tipo === "Perfil Mods");
  const mundosECompletos = lista.filter(b => b.tipo !== "Perfil Mods");

  boxMods.innerHTML = perfisMods.length === 0
    ? `<div class="text-xs text-slate-500 py-3">Nenhum perfil de mods salvo ainda. Selecione "Perfil de Mods" acima para salvar sua configuração atual.</div>`
    : perfisMods.map(_renderizarCardPacote).join("");

  boxMundo.innerHTML = mundosECompletos.length === 0
    ? `<div class="text-xs text-slate-500 py-3">Nenhum snapshot de mundo criado ainda.</div>`
    : mundosECompletos.map(_renderizarCardPacote).join("");
}

async function criarNovoBackup(e) {
  e.preventDefault();
  const btn = document.getElementById("btn-criar-backup");
  const tipo = document.getElementById("backup-tipo").value;
  const rotulo = document.getElementById("backup-rotulo").value.trim();

  btn.disabled = true;
  btn.textContent = "⏳ Salvando...";

  try {
    const resp = await fetch("/api/backups/criar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo, rotulo })
    });

    if (resp.ok) {
      document.getElementById("backup-rotulo").value = "";
      await carregarBackups();
    } else {
      const err = await resp.json().catch(() => ({}));
      alert(`❌ Erro ao salvar: ${err.detail || resp.status}`);
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "➕ Salvar Pacote";
  }
}

async function restaurarBackup(nomeArquivo, ehPerfilMods) {
  const aviso = ehPerfilMods
    ? `⚡ Aplicar o perfil de mods '${nomeArquivo}'?\n\nO servidor precisa estar OFFLINE. O seu mundo NÃO será alterado, e um backup automático dos mods atuais será criado antes da troca.`
    : `⚠️ Restaurar '${nomeArquivo}'?\n\nO servidor precisa estar OFFLINE. Um backup automático de segurança do mundo atual será gerado antes de substituir os arquivos.`;

  if (!confirm(aviso)) return;

  const resp = await fetch("/api/backups/restaurar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nome_arquivo: nomeArquivo })
  });

  if (resp.ok) {
    const res = await resp.json();
    alert(`✅ Operação concluída com sucesso!\nCópia de segurança anterior salva em: ${res.seguranca_criada}`);
    carregarBackups();
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ ${err.detail || "Erro ao restaurar"}`);
  }
}

async function excluirBackup(nomeArquivo) {
  if (!confirm(`Excluir permanentemente '${nomeArquivo}'?`)) return;
  const resp = await fetch(`/api/backups/${encodeURIComponent(nomeArquivo)}`, { method: "DELETE" });
  if (resp.ok) carregarBackups();
}
