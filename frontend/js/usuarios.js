const PERMISSOES_SISTEMA = [
  { id: "minecraft", nome: "Acessar o painel Minecraft (acessos por servidor são definidos separadamente)" },
  { id: "servidor-ubuntu", nome: "Acessar arquivos, terminal e métricas do Ubuntu" },
  { id: "reiniciar-pc", nome: "Reiniciar o computador Ubuntu" },
  { id: "desligar-pc", nome: "Desligar o computador Ubuntu" },
];

function _aplicarPresetPermissoes(prefixo, modo) {
  document.querySelectorAll(`input[name="${prefixo}"]`).forEach((cb) => {
    if (modo === "todos") cb.checked = true;
    else if (modo === "nenhum") cb.checked = false;
    else if (modo === "minecraft") cb.checked = cb.value === "minecraft";
    else if (modo === "ubuntu") cb.checked = cb.value === "servidor-ubuntu";
  });
}

function _renderizarGruposCheckboxes(prefixo, marcadas = []) {
  const setMarcadas = new Set(marcadas);

  const htmlPermissoes = PERMISSOES_SISTEMA.map((p) => `
    <label class="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 cursor-pointer hover:border-blue-500/40">
      <input type="checkbox" name="${prefixo}" value="${p.id}" ${setMarcadas.has(p.id) ? "checked" : ""} class="rounded text-blue-500" />
      <span>${p.nome}</span>
    </label>
  `).join("");

  return `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="text-xs text-slate-400 mr-1">Atalhos:</span>
        <button type="button" onclick="_aplicarPresetPermissoes('${prefixo}', 'minecraft')"
          class="px-2.5 py-1 rounded bg-blue-900/50 border border-blue-700/50 text-blue-300 text-xs font-semibold hover:bg-blue-900">
          🎮 Só Minecraft
        </button>
        <button type="button" onclick="_aplicarPresetPermissoes('${prefixo}', 'ubuntu')"
          class="px-2.5 py-1 rounded bg-green-900/50 border border-green-700/50 text-green-300 text-xs font-semibold hover:bg-green-900">
          🐧 Só Ubuntu
        </button>
        <button type="button" onclick="_aplicarPresetPermissoes('${prefixo}', 'todos')"
          class="px-2.5 py-1 rounded bg-slate-800 text-slate-200 text-xs font-semibold hover:bg-slate-700">
          ✓ Todos
        </button>
        <button type="button" onclick="_aplicarPresetPermissoes('${prefixo}', 'nenhum')"
          class="px-2.5 py-1 rounded bg-slate-800 text-slate-400 text-xs font-semibold hover:bg-slate-700">
          ✕ Limpar
        </button>
      </div>

      <div class="space-y-1.5">
        <div class="text-xs font-bold text-blue-400">🔐 Permissões globais do sistema</div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-2">${htmlPermissoes}</div>
      </div>
    </div>
  `;
}

function alternarSubAbaUsuarios(qual) {
  const secContas = document.getElementById("sec-usuarios-contas");
  const secAudit = document.getElementById("sec-usuarios-auditoria");
  const btnContas = document.getElementById("btn-sub-usuarios-contas");
  const btnAudit = document.getElementById("btn-sub-usuarios-auditoria");

  if (qual === "auditoria") {
    secContas.classList.add("hidden");
    secAudit.classList.remove("hidden");
    btnAudit.className = "px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold transition";
    btnContas.className = "px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition";
    carregarHistoricoAuditoria();
  } else {
    secAudit.classList.add("hidden");
    secContas.classList.remove("hidden");
    btnContas.className = "px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold transition";
    btnAudit.className = "px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition";
    carregarListaUsuarios();
  }
}

async function renderizarAbaUsuarios() {
  const container = document.getElementById("conteudo-principal");
  container.innerHTML = `
    <div class="space-y-5">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-lg font-bold text-white">👥 Usuários do sistema & Auditoria</h2>
          <p class="text-xs text-slate-400">Defina o acesso geral ao painel e ao Ubuntu. As permissões Minecraft são atribuídas dentro de cada servidor.</p>
        </div>

        <div class="flex items-center gap-2">
          <button id="btn-sub-usuarios-contas" onclick="alternarSubAbaUsuarios('contas')"
            class="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold transition">
            👤 Contas & Permissões
          </button>
          <button id="btn-sub-usuarios-auditoria" onclick="alternarSubAbaUsuarios('auditoria')"
            class="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition">
            📜 Histórico de Modificações
          </button>
        </div>
      </div>

      <!-- SEÇÃO 1: CONTAS E PERMISSÕES -->
      <div id="sec-usuarios-contas" class="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
        <form onsubmit="criarNovoUsuario(event)" class="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-4">
          <h3 class="text-sm font-bold text-blue-400">+ Adicionar Novo Usuário</h3>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input id="novo-user-nome" type="text" required placeholder="Nome de usuário (ex: irmao)"
              class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100" />
            <input id="novo-user-senha" type="password" required placeholder="Senha (mín. 4 caracteres)"
              class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100" />
            <select id="novo-user-role" onchange="alternarVisibilidadePermissoesNovo()"
              class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100">
              <option value="operador">Operador (Permissões Personalizadas)</option>
              <option value="admin">Administrador (Acesso Total)</option>
            </select>
          </div>

          <div class="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <label class="flex items-center gap-2">
              <input id="novo-user-criar-servidores" type="checkbox" checked class="rounded" />
              Pode criar servidores Minecraft
            </label>
            <label class="flex items-center gap-2">
              Limite de servidores
              <input id="novo-user-max-servidores" type="number" min="0" value="2"
                class="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-slate-100" />
            </label>
          </div>

          <div id="box-permissoes-novo" class="space-y-2">
            ${_renderizarGruposCheckboxes("perm-novo", ["minecraft"])}
          </div>

          <button type="submit" class="px-5 py-2 rounded-lg bg-green-600 hover:bg-green-500 text-white font-bold text-sm transition">
            Criar Usuário
          </button>
        </form>

        <div id="lista-usuarios-box" class="space-y-3">
          <div class="text-xs text-slate-400">Carregando usuários...</div>
        </div>
      </div>

      <!-- SEÇÃO 2: HISTÓRICO DE AUDITORIA -->
      <div id="sec-usuarios-auditoria" class="hidden bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-base font-bold text-amber-300">📜 Histórico de Modificações & Acessos</h3>
            <p class="text-xs text-slate-400">Registra automaticamente logins, alterações de arquivos, mods, configurações e comandos.</p>
          </div>

          <div class="flex items-center gap-2">
            <button onclick="carregarHistoricoAuditoria()"
              class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200">
              🔄 Atualizar
            </button>
            <button onclick="limparHistoricoAuditoriaUI()"
              class="px-3 py-1.5 rounded-lg bg-red-900/50 hover:bg-red-800/60 border border-red-700/50 text-xs font-bold text-red-300">
              🗑️ Limpar Histórico
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-950 border border-slate-800 rounded-xl p-3">
          <select id="filtro-audit-usuario" onchange="carregarHistoricoAuditoria()"
            class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100">
            <option value="">Todos os usuários</option>
          </select>

          <select id="filtro-audit-categoria" onchange="carregarHistoricoAuditoria()"
            class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100">
            <option value="">Todas as categorias</option>
            <option value="autenticacao">🔐 Autenticação / Logins</option>
            <option value="usuarios">👥 Usuários & Permissões</option>
            <option value="minecraft">🎮 Controle Minecraft</option>
            <option value="mods">🧩 Mods</option>
            <option value="config">⚙️ Configurações</option>
            <option value="arquivos_mc">📁 Arquivos Minecraft</option>
            <option value="backups">💾 Backups</option>
            <option value="jogadores">🧑 Jogadores</option>
            <option value="ubuntu">🐧 Servidor Ubuntu</option>
            <option value="automacao">⏰ Rotinas Agendadas</option>
          </select>

          <input id="filtro-audit-busca" type="text" placeholder="Buscar ação, arquivo ou IP..."
            oninput="carregarHistoricoAuditoria()"
            class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100" />
        </div>

        <div id="lista-auditoria-box" class="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
          <div class="text-xs text-slate-400">Carregando histórico...</div>
        </div>
      </div>
    </div>
  `;

  carregarListaUsuarios();
}

function alternarVisibilidadePermissoesNovo() {
  const role = document.getElementById("novo-user-role").value;
  document.getElementById("box-permissoes-novo").classList.toggle("hidden", role === "admin");
}

async function criarNovoUsuario(event) {
  event.preventDefault();
  const username = document.getElementById("novo-user-nome").value.trim();
  const password = document.getElementById("novo-user-senha").value;
  const role = document.getElementById("novo-user-role").value;
  const permissoes_sistema = Array.from(document.querySelectorAll('input[name="perm-novo"]:checked')).map((el) => el.value);
  const criar_servidores = document.getElementById("novo-user-criar-servidores").checked;
  const max_servidores = Number(document.getElementById("novo-user-max-servidores").value);

  const resp = await fetch("/api/usuarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, role, permissoes_sistema, criar_servidores, max_servidores }),
  });

  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    alert(`Erro: ${dados.detail || "Não foi possível criar o usuário."}`);
    return;
  }

  document.getElementById("novo-user-nome").value = "";
  document.getElementById("novo-user-senha").value = "";
  carregarListaUsuarios();
}

async function carregarListaUsuarios() {
  const box = document.getElementById("lista-usuarios-box");
  if (!box) return;

  const resp = await fetch("/api/usuarios");
  if (!resp.ok) return;

  const dados = await resp.json();
  const usuarios = dados.usuarios || [];

  const selectFiltro = document.getElementById("filtro-audit-usuario");
  if (selectFiltro) {
    const atual = selectFiltro.value;
    selectFiltro.innerHTML =
      `<option value="">Todos os usuários</option>` +
      usuarios.map((u) => `<option value="${u.username}">${u.username}</option>`).join("");
    selectFiltro.value = atual;
  }

  box.innerHTML = usuarios.map((u) => {
    const ehAdmin = u.role === "admin";
    const ehProprio = u.username === usuarioLogado?.username;
    const permissoesSistema = u.permissoes_sistema || [];
    const temUbuntu = ehAdmin || permissoesSistema.includes("servidor-ubuntu");
    const temMc = ehAdmin || permissoesSistema.includes("minecraft");

    return `
      <div class="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-base font-bold text-white">${ehAdmin ? "👑" : "👤"} ${u.username}</span>
            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${ehAdmin ? "bg-yellow-500/20 text-yellow-300" : "bg-blue-500/20 text-blue-300"}">
              ${ehAdmin ? "Administrador" : "Operador"}
            </span>
            ${temMc ? `<span class="px-2 py-0.5 rounded bg-blue-950 border border-blue-800 text-blue-300 text-xs">🎮 Minecraft</span>` : ""}
            ${temUbuntu ? `<span class="px-2 py-0.5 rounded bg-green-950 border border-green-800 text-green-300 text-xs">🐧 Ubuntu</span>` : ""}
            ${(ehAdmin || permissoesSistema.includes("reiniciar-pc")) ? `<span class="px-2 py-0.5 rounded bg-amber-950 border border-amber-800 text-amber-300 text-xs">🔄 Reiniciar PC</span>` : ""}
            ${(ehAdmin || permissoesSistema.includes("desligar-pc")) ? `<span class="px-2 py-0.5 rounded bg-rose-950 border border-rose-800 text-rose-300 text-xs">⏻ Desligar PC</span>` : ""}
            ${ehProprio ? `<span class="text-xs text-slate-400">(Você)</span>` : ""}
          </div>

          <div class="flex items-center gap-2">
            <button onclick="redefinirSenhaUsuario('${u.username}')"
              class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200">
              🔑 Alterar Senha
            </button>
            ${!ehProprio ? `
              <button onclick="excluirUsuario('${u.username}')"
                class="px-3 py-1 rounded bg-red-600/80 hover:bg-red-500 text-xs text-white font-semibold">
                🗑️ Excluir
              </button>
            ` : ""}
          </div>
        </div>

        ${!ehAdmin ? `
          <div class="space-y-3 pt-2 border-t border-slate-800">
            <div class="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <label class="flex items-center gap-2">
                <input id="perm-criar-servidores-${u.username}" type="checkbox" ${u.criar_servidores ? "checked" : ""} class="rounded" />
                Pode criar servidores Minecraft
              </label>
              <label class="flex items-center gap-2">
                Limite
                <input id="perm-max-servidores-${u.username}" type="number" min="0" value="${u.max_servidores ?? 2}"
                  class="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-slate-100" />
              </label>
            </div>
            ${_renderizarGruposCheckboxes(`perm-edit-${u.username}`, permissoesSistema)}
            <button onclick="salvarPermissoesUsuario('${u.username}')"
              class="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white">
              💾 Salvar Permissões de ${u.username}
            </button>
          </div>
        ` : `        <p class="text-xs text-slate-400">Administradores têm acesso total. Permissões detalhadas de cada servidor Minecraft são configuradas no próprio servidor.</p>`}
      </div>
    `;
  }).join("");
}

async function carregarHistoricoAuditoria() {
  const box = document.getElementById("lista-auditoria-box");
  if (!box) return;

  const usuario = document.getElementById("filtro-audit-usuario")?.value || "";
  const categoria = document.getElementById("filtro-audit-categoria")?.value || "";
  const busca = document.getElementById("filtro-audit-busca")?.value || "";

  const params = new URLSearchParams({ usuario, categoria, busca, limite: "250" });
  const resp = await fetch(`/api/auditoria?${params.toString()}`);
  if (!resp.ok) {
    box.innerHTML = `<div class="text-xs text-red-400">Erro ao carregar histórico de auditoria.</div>`;
    return;
  }

  const dados = await resp.json();
  const eventos = dados.eventos || [];

  if (eventos.length === 0) {
    box.innerHTML = `<div class="text-xs text-slate-500 text-center py-8">Nenhum registro encontrado para os filtros atuais.</div>`;
    return;
  }

  const badges = {
    autenticacao: "🔐 Auth",
    usuarios: "👥 Usuários",
    minecraft: "🎮 Minecraft",
    mods: "🧩 Mods",
    config: "⚙️ Config",
    arquivos_mc: "📁 Arquivos MC",
    backups: "💾 Backups",
    jogadores: "🧑 Jogadores",
    ubuntu: "🐧 Ubuntu",
    automacao: "⏰ Rotinas",
  };

  box.innerHTML = eventos.map((ev) => `
    <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-950 border ${ev.sucesso ? "border-slate-800" : "border-red-800/70"} rounded-xl px-3.5 py-2.5 text-xs">
      <div class="space-y-0.5 min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono text-slate-400">${ev.timestamp}</span>
          <span class="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-bold">${badges[ev.categoria] || ev.categoria}</span>
          <span class="font-bold text-amber-300">👤 ${ev.usuario}</span>
          <span class="font-semibold ${ev.sucesso ? "text-white" : "text-red-400"}">${ev.acao}</span>
        </div>
        ${ev.detalhes ? `<div class="text-slate-400 font-mono truncate">${ev.detalhes}</div>` : ""}
      </div>
      <div class="text-right shrink-0">
        <span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-slate-400">${ev.ip || "local"}</span>
      </div>
    </div>
  `).join("");
}

async function limparHistoricoAuditoriaUI() {
  if (!confirm("Apagar todo o histórico de auditoria registrado até agora?")) return;
  const resp = await fetch("/api/auditoria", { method: "DELETE" });
  if (resp.ok) carregarHistoricoAuditoria();
}

async function salvarPermissoesUsuario(username) {
  const permissoes_sistema = Array.from(document.querySelectorAll(`input[name="perm-edit-${username}"]:checked`)).map((el) => el.value);
  const criar_servidores = document.getElementById(`perm-criar-servidores-${username}`).checked;
  const max_servidores = Number(document.getElementById(`perm-max-servidores-${username}`).value);
  const resp = await fetch(`/api/usuarios/${encodeURIComponent(username)}/permissoes`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "operador", permissoes_sistema, criar_servidores, max_servidores }),
  });
  if (resp.ok) {
    alert(`Permissões de '${username}' atualizadas com sucesso!`);
    carregarListaUsuarios();
  }
}

async function redefinirSenhaUsuario(username) {
  const nova = prompt(`Digite a nova senha para '${username}' (mínimo 4 caracteres):`);
  if (!nova) return;
  const resp = await fetch(`/api/usuarios/${encodeURIComponent(username)}/senha`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nova_senha: nova }),
  });
  const dados = await resp.json().catch(() => ({}));
  alert(resp.ok ? `Senha de '${username}' alterada!` : `Erro: ${dados.detail || "Falha ao alterar senha."}`);
}

async function excluirUsuario(username) {
  if (!confirm(`Remover definitivamente o usuário '${username}'?`)) return;
  const resp = await fetch(`/api/usuarios/${encodeURIComponent(username)}`, { method: "DELETE" });
  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    alert(`Erro: ${dados.detail || "Não foi possível excluir."}`);
    return;
  }
  carregarListaUsuarios();
}
