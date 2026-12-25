const PERMISSOES_POR_SERVIDOR = [
  { id: "visao-geral", nome: "Visualizar status e mapa" },
  { id: "controlar-servidor", nome: "Iniciar, parar e reiniciar o servidor" },
  { id: "terminal", nome: "Usar terminal e comandos do Minecraft" },
  { id: "chat", nome: "Ler e enviar mensagens no chat" },
  { id: "inventarios", nome: "Visualizar inventários dos jogadores" },
  { id: "gerenciar-jogadores", nome: "Gerenciar jogadores (OP, kick, kill e ban)" },
  { id: "mods", nome: "Gerenciar mods e modpacks" },
  { id: "arquivos", nome: "Gerenciar arquivos do servidor" },
  { id: "config", nome: "Alterar configurações do servidor" },
  { id: "backups", nome: "Criar, baixar e restaurar backups" },
];

function criarEditorPermissoesServidor(username, permissoesIniciais, aoSalvar, acessoMinecraft = true) {
  const editor = document.createElement("div");
  editor.className = "grid grid-cols-1 gap-2 sm:grid-cols-2";
  editor.dataset.username = username;
  for (const permissao of PERMISSOES_POR_SERVIDOR) {
    const label = document.createElement("label");
    label.className = `flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2.5 text-xs text-slate-200 ${acessoMinecraft ? "cursor-pointer hover:border-slate-600" : "opacity-50"}`;
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = permissao.id;
    input.checked = permissoesIniciais.includes(permissao.id);
    input.disabled = !acessoMinecraft;
    input.className = "mt-0.5 rounded text-emerald-500";
    const texto = document.createElement("span");
    texto.textContent = permissao.nome;
    label.append(input, texto);
    editor.appendChild(label);
  }

  const acoes = document.createElement("div");
  acoes.className = "flex flex-wrap gap-2";
  const salvar = document.createElement("button");
  salvar.type = "button";
  salvar.className = "min-h-10 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400";
  salvar.textContent = acessoMinecraft ? "Salvar permissões" : "Remover acesso";
  salvar.addEventListener("click", async () => {
    const selecionadas = acessoMinecraft
      ? Array.from(editor.querySelectorAll('input[type="checkbox"]:checked')).map((input) => input.value)
      : [];
    await aoSalvar(selecionadas);
  });
  acoes.appendChild(salvar);

  return { editor, acoes };
}

async function renderizarAbaUsuariosServidor(mensagem = "") {
  const container = document.getElementById("conteudo-principal");
  const servidor = window.__SERVIDOR_ATIVO__;
  if (!servidor) {
    container.innerHTML = `<div class="text-sm text-red-400">Selecione um servidor Minecraft antes de gerenciar acessos.</div>`;
    return;
  }
  if (!servidor.pode_gerenciar_usuarios) {
    container.innerHTML = `<div class="text-sm text-red-400">Apenas o dono do servidor ou um administrador pode gerenciar acessos.</div>`;
    return;
  }

  container.innerHTML = `
    <div class="space-y-4">
      <header class="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="titulo-acessos-servidor" class="text-lg font-bold text-white"></h2>
          <p class="mt-1 text-xs text-slate-400">Gerencie as permissões das pessoas autorizadas a acessar este servidor.</p>
        </div>
        <button id="btn-adicionar-acesso-servidor" type="button" class="rounded-lg bg-blue-600 hover:bg-blue-500 px-4 py-2.5 text-sm font-bold text-white">+ Adicionar usuário</button>
      </header>
      <div id="acessos-servidor-feedback" class="min-h-5 text-sm text-slate-400" role="status">Carregando acessos...</div>
      <div id="acessos-servidor-lista" class="space-y-3"></div>
      <div id="modal-adicionar-acesso-servidor" class="hidden fixed inset-0 z-50 bg-slate-950/80 p-4 flex items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="modal-acesso-titulo">
        <section class="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-6 space-y-4">
          <header class="flex items-start justify-between gap-3">
            <div>
              <h3 id="modal-acesso-titulo" class="text-lg font-bold text-white">Adicionar acesso</h3>
              <p class="mt-1 text-xs text-slate-400">Pesquise uma conta com acesso ao painel Minecraft e escolha as permissões.</p>
            </div>
            <button id="btn-fechar-modal-acesso" type="button" class="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200" aria-label="Fechar">✕</button>
          </header>
          <label class="block">
            <span class="mb-1 block text-xs font-semibold text-slate-300">Pesquisar usuário</span>
            <input id="pesquisa-usuario-acesso" type="search" autocomplete="off" placeholder="Digite o nome do usuário"
              class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" />
          </label>
          <div id="lista-usuarios-disponiveis" class="max-h-40 space-y-2 overflow-y-auto"></div>
          <div id="editor-novo-acesso" class="hidden space-y-3 border-t border-slate-800 pt-4"></div>
        </section>
      </div>
    </div>
  `;

  const feedback = document.getElementById("acessos-servidor-feedback");
  const lista = document.getElementById("acessos-servidor-lista");
  const modal = document.getElementById("modal-adicionar-acesso-servidor");
  const candidatosEl = document.getElementById("lista-usuarios-disponiveis");
  const pesquisa = document.getElementById("pesquisa-usuario-acesso");
  const editorNovo = document.getElementById("editor-novo-acesso");
  let candidatos = [];
  document.getElementById("titulo-acessos-servidor").textContent = `👥 Acessos de ${servidor.nome}`;

  function fecharModal() {
    modal.classList.add("hidden");
    editorNovo.replaceChildren();
    editorNovo.classList.add("hidden");
  }

  function desenharCandidatos() {
    const termo = pesquisa.value.trim().toLocaleLowerCase();
    const filtrados = candidatos.filter((u) => u.username.toLocaleLowerCase().includes(termo));
    candidatosEl.replaceChildren();
    if (!filtrados.length) {
      const vazio = document.createElement("p");
      vazio.className = "text-xs text-slate-500";
      vazio.textContent = candidatos.length
        ? "Nenhum usuário corresponde à pesquisa."
        : "Não há novos usuários disponíveis. A conta precisa ter acesso global ao painel Minecraft.";
      candidatosEl.appendChild(vazio);
      return;
    }

    filtrados.forEach((usuario) => {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-left text-sm text-slate-200 hover:border-blue-500";
      botao.textContent = usuario.username;
      botao.addEventListener("click", () => selecionarCandidato(usuario));
      candidatosEl.appendChild(botao);
    });
  }

  function selecionarCandidato(usuario) {
    editorNovo.replaceChildren();
    const selecionado = document.createElement("p");
    selecionado.className = "text-sm font-bold text-white";
    selecionado.textContent = `Permissões para ${usuario.username}`;
    const { editor, acoes } = criarEditorPermissoesServidor(
      usuario.username,
      [],
      async (permissoes) => {
        if (!permissoes.length) {
          document.getElementById("acessos-servidor-feedback").textContent =
            "Selecione ao menos uma permissão para conceder acesso.";
          return;
        }
        const salvo = await salvarAcessoServidor(usuario.username, permissoes);
        if (salvo) fecharModal();
      },
    );
    editorNovo.append(selecionado, editor, acoes);
    editorNovo.classList.remove("hidden");
  }

  function desenharAcessos(usuarios) {
    lista.replaceChildren();
    if (!usuarios.length) {
      const vazio = document.createElement("p");
      vazio.className = "rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-6 text-center text-sm text-slate-400";
      vazio.textContent = "Nenhum usuário recebeu acesso a este servidor ainda.";
      lista.appendChild(vazio);
      return;
    }

    usuarios.forEach((usuario, indice) => {
      const card = document.createElement("article");
      card.className = "overflow-hidden rounded-xl border border-slate-800 bg-slate-950 transition hover:border-slate-700";
      const abrir = document.createElement("button");
      abrir.type = "button";
      abrir.className = "flex w-full items-center gap-3 p-4 text-left transition hover:bg-slate-900/70";
      abrir.setAttribute("aria-expanded", "false");
      const painelId = `painel-permissoes-acesso-${indice}`;
      abrir.setAttribute("aria-controls", painelId);

      const avatar = document.createElement("span");
      avatar.className = "grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-sm font-bold uppercase text-emerald-300";
      avatar.textContent = (usuario.username || "?").trim().charAt(0) || "?";
      const info = document.createElement("span");
      info.className = "min-w-0 flex-1";
      const nome = document.createElement("span");
      nome.className = "block truncate text-sm font-bold text-white";
      nome.textContent = usuario.username;
      const resumo = document.createElement("span");
      resumo.className = `mt-1 block truncate text-xs ${usuario.acesso_minecraft ? "text-slate-400" : "text-amber-300"}`;
      resumo.textContent = usuario.acesso_minecraft
        ? `${(usuario.permissoes || []).length} permissões atribuídas`
        : "Acesso global ao painel Minecraft removido";
      info.append(nome, resumo);

      const contagem = document.createElement("span");
      contagem.className = "hidden rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 sm:inline-flex";
      contagem.textContent = usuario.acesso_minecraft
        ? `${(usuario.permissoes || []).length} / ${PERMISSOES_POR_SERVIDOR.length}`
        : "Inativo";
      const chevron = document.createElement("span");
      chevron.className = "text-slate-500 transition-transform";
      chevron.textContent = "⌄";
      abrir.append(avatar, info, contagem, chevron);

      const painel = document.createElement("div");
      painel.id = painelId;
      painel.className = "hidden border-t border-slate-800 bg-slate-900/40 p-4 sm:p-5";
      let editorMontado = false;
      abrir.addEventListener("click", () => {
        const expandido = abrir.getAttribute("aria-expanded") !== "true";
        abrir.setAttribute("aria-expanded", String(expandido));
        painel.classList.toggle("hidden", !expandido);
        chevron.classList.toggle("rotate-180", expandido);
        if (!expandido || editorMontado) return;

        const explicacao = document.createElement("p");
        explicacao.className = `mb-3 text-xs leading-5 ${usuario.acesso_minecraft ? "text-slate-400" : "text-amber-300"}`;
        explicacao.textContent = usuario.acesso_minecraft
          ? "Permissões marcadas já estão atribuídas. Altere as opções e salve para atualizar o acesso."
          : "Este usuário perdeu o acesso global ao painel Minecraft. As permissões estão desativadas; remova o acesso antigo se não for mais necessário.";
        const { editor, acoes } = criarEditorPermissoesServidor(
          usuario.username,
          usuario.permissoes || [],
          (permissoes) => salvarAcessoServidor(usuario.username, permissoes),
          usuario.acesso_minecraft,
        );
        if (usuario.acesso_minecraft) {
          const remover = document.createElement("button");
          remover.type = "button";
          remover.className = "min-h-10 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500/20";
          remover.textContent = "Remover acesso";
          remover.addEventListener("click", () => salvarAcessoServidor(usuario.username, []));
          acoes.appendChild(remover);
        }
        acoes.classList.add("mt-4");
        painel.append(explicacao, editor, acoes);
        editorMontado = true;
      });

      card.append(abrir, painel);
      lista.appendChild(card);
    });
  }

  document.getElementById("btn-adicionar-acesso-servidor").addEventListener("click", () => {
    modal.classList.remove("hidden");
    pesquisa.focus();
    desenharCandidatos();
  });
  document.getElementById("btn-fechar-modal-acesso").addEventListener("click", fecharModal);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) fecharModal();
  });
  pesquisa.addEventListener("input", desenharCandidatos);

  try {
    const resp = await fetch(`/api/servidores/${encodeURIComponent(servidor.id)}/usuarios`);
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || "Não foi possível carregar os acessos.");
    candidatos = dados.usuarios_disponiveis || [];
    desenharAcessos(dados.usuarios || []);
    feedback.textContent = mensagem;
  } catch (erro) {
    feedback.textContent = erro.message;
    feedback.className = "min-h-5 text-sm text-red-400";
  }
}

async function salvarAcessoServidor(username, permissoes) {
  const servidor = window.__SERVIDOR_ATIVO__;
  if (!servidor) return false;
  if (!permissoes.length && !window.confirm(`Remover o acesso de ${username} a este servidor?`)) return false;
  const feedback = document.getElementById("acessos-servidor-feedback");
  try {
    const resp = await fetch(
      `/api/servidores/${encodeURIComponent(servidor.id)}/usuarios/${encodeURIComponent(username)}/permissoes`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissoes }),
      }
    );
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(dados.detail || "Não foi possível salvar as permissões.");
    feedback.className = "min-h-5 text-sm text-emerald-400";
    const mensagem = permissoes.length
      ? `Acessos de ${username} atualizados.`
      : `Acesso de ${username} removido deste servidor.`;
    await renderizarAbaUsuariosServidor(mensagem);
    return true;
  } catch (erro) {
    feedback.className = "min-h-5 text-sm text-red-400";
    feedback.textContent = erro.message;
    return false;
  }
}
