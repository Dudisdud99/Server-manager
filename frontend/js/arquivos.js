let caminhoArquivosAtual = "";
let arquivoEditandoAtual = "";

function renderizarAbaArquivos() {
  document.getElementById("conteudo-principal").innerHTML = `
    <div class="space-y-4">
      <div class="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="text-xl font-bold">Gerenciador de Arquivos</h2>
          <p class="text-xs text-slate-400 font-mono mt-0.5">Caminho: <span id="arquivos-breadcrumb" class="text-sky-400">/</span></p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div id="status-upload-container" class="hidden min-w-36 space-y-1">
            <span id="status-upload" class="block text-xs text-emerald-400" role="status" aria-live="polite"></span>
            <progress id="progresso-upload" class="w-full h-2" aria-label="Upload de arquivos"></progress>
          </div>
          <button onclick="carregarArquivos(caminhoArquivosAtual)" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium">🔄 Atualizar</button>
          <button onclick="novaPastaArquivos()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium">+ Nova Pasta</button>
          <label class="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-medium cursor-pointer transition">
            Upload de Arquivos
            <input type="file" multiple onchange="enviarUploadArquivos(this)" class="hidden" />
          </label>
        </div>
      </div>

      <!-- Editor rápido de texto/config -->
      <div id="painel-editor-arquivo" class="hidden bg-slate-900 border border-sky-500/60 rounded-xl p-5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs font-mono text-sky-300">✏️ Editando: <span id="editor-arquivo-titulo"></span></div>
          <div class="flex items-center gap-2">
            <button onclick="salvarArquivoEditado()" class="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">💾 Salvar</button>
            <button onclick="fecharEditorArquivo()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs">Fechar</button>
          </div>
        </div>
        <textarea id="editor-arquivo-conteudo" rows="16"
          class="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-xs text-slate-200 focus:outline-none focus:border-sky-500"></textarea>
      </div>

      <div class="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div class="overflow-x-auto max-h-[68vh]">
          <table class="w-full text-left border-collapse">
            <thead class="bg-slate-950/60 text-xs text-slate-400 uppercase sticky top-0">
              <tr>
                <th class="py-3 px-4">Nome</th>
                <th class="py-3 px-4">Tamanho</th>
                <th class="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody id="tabela-arquivos-body"></tbody>
          </table>
        </div>
      </div>
    </div>
  `;
  carregarArquivos("");
}

async function carregarArquivos(caminho = "") {
  caminhoArquivosAtual = caminho || "";
  const tbody = document.getElementById("tabela-arquivos-body");
  const breadcrumb = document.getElementById("arquivos-breadcrumb");
  if (!tbody) return;

  breadcrumb.textContent = "/" + caminhoArquivosAtual;
  const resp = await fetch(`/api/arquivos/listar?caminho=${encodeURIComponent(caminhoArquivosAtual)}`);
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    tbody.innerHTML = `<tr><td colspan="3" class="py-6 text-center text-rose-400 text-sm">Erro ao abrir pasta: ${err.detail || resp.status}</td></tr>`;
    return;
  }
  const dados = await resp.json();

  let linhas = "";
  if (caminhoArquivosAtual !== "") {
    const pai = caminhoArquivosAtual.includes("/")
      ? caminhoArquivosAtual.substring(0, caminhoArquivosAtual.lastIndexOf("/"))
      : "";
    linhas += `
      <tr onclick="carregarArquivos('${pai}')" class="cursor-pointer hover:bg-slate-800/50 border-b border-slate-800/60">
        <td class="py-2.5 px-4 text-sky-400 font-medium" colspan="3">📁 .. (Voltar)</td>
      </tr>`;
  }

  linhas += (dados.itens || []).map(item => {
    const rel = item.caminho || item.caminho_relativo || "";
    const relEsc = rel.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const nomeEsc = item.nome.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const icone = item.eh_pasta ? "📁" : "📄";
    const clique = item.eh_pasta
      ? `onclick="carregarArquivos('${relEsc}')"`
      : (item.editavel ? `onclick="abrirEditorArquivo('${relEsc}')"` : "");

    const acaoEditar = (!item.eh_pasta && item.editavel)
      ? `<button onclick="abrirEditorArquivo('${relEsc}')" class="px-2.5 py-1 rounded bg-sky-900/60 hover:bg-sky-800 text-sky-300 text-xs">Editar</button>`
      : "";

    const acaoDownload = !item.eh_pasta
      ? `<a href="/api/arquivos/download?caminho=${encodeURIComponent(rel)}&token=${encodeURIComponent(tokenSessao)}" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs">Baixar</a>`
      : "";

    return `
      <tr class="border-b border-slate-800/60 hover:bg-slate-800/40">
        <td ${clique} class="py-2.5 px-4 ${(item.eh_pasta || item.editavel) ? 'cursor-pointer' : ''} ${item.eh_pasta ? 'text-amber-300 font-medium' : 'text-slate-200'}">
          ${icone} ${item.nome}
        </td>
        <td class="py-2.5 px-4 text-xs text-slate-400 font-mono">${item.tamanho_kb !== null ? item.tamanho_kb + " KB" : "Pasta"}</td>
        <td class="py-2.5 px-4 text-right space-x-2">
          ${acaoEditar}
          ${acaoDownload}
          <button onclick="removerArquivo('${relEsc}', '${nomeEsc}')" class="px-2.5 py-1 rounded bg-rose-950 hover:bg-rose-800 text-rose-300 text-xs">Apagar</button>
        </td>
      </tr>`;
  }).join("");

  tbody.innerHTML = linhas || `<tr><td colspan="3" class="py-6 text-center text-slate-500">Pasta vazia.</td></tr>`;
}

async function abrirEditorArquivo(caminho) {
  const resp = await fetch(`/api/arquivos/ler?caminho=${encodeURIComponent(caminho)}`);
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ ${err.detail || "Não foi possível abrir o arquivo."}`);
    return;
  }
  const dados = await resp.json();
  arquivoEditandoAtual = caminho;
  document.getElementById("editor-arquivo-titulo").textContent = caminho;
  document.getElementById("editor-arquivo-conteudo").value = dados.conteudo || "";
  const painel = document.getElementById("painel-editor-arquivo");
  painel.classList.remove("hidden");
  painel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function fecharEditorArquivo() {
  arquivoEditandoAtual = "";
  document.getElementById("painel-editor-arquivo").classList.add("hidden");
}

async function salvarArquivoEditado() {
  if (!arquivoEditandoAtual) return;
  const conteudo = document.getElementById("editor-arquivo-conteudo").value;
  const resp = await fetch("/api/arquivos/salvar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caminho: arquivoEditandoAtual, conteudo })
  });
  if (resp.ok) {
    alert("✅ Arquivo salvo com sucesso!");
    carregarArquivos(caminhoArquivosAtual);
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ Erro ao salvar: ${err.detail || resp.status}`);
  }
}

async function enviarUploadArquivos(input) {
  if (!input.files || input.files.length === 0) return;
  const statusEl = document.getElementById("status-upload");
  const progressoEl = document.getElementById("progresso-upload");
  const container = document.getElementById("status-upload-container");
  container.classList.remove("hidden");
  progressoEl.value = 0;
  statusEl.textContent = `Enviando ${input.files.length} arquivo(s)...`;

  const form = new FormData();
  form.append("pasta", caminhoArquivosAtual);
  for (const f of input.files) form.append("arquivos", f);

  try {
    const resp = await enviarFormularioComProgresso("/api/arquivos/upload", form, (percentual, carregado, total, envioConcluido) => {
      if (percentual !== null) {
        progressoEl.value = percentual;
        statusEl.textContent = `Enviando arquivos: ${percentual}%`;
      } else if (envioConcluido) {
        progressoEl.value = 100;
        statusEl.textContent = "Arquivos enviados; salvando no servidor...";
      }
    });
    if (resp.ok) {
      statusEl.textContent = "Upload concluído!";
      await carregarArquivos(caminhoArquivosAtual);
    } else {
      const erro = await resp.json().catch(() => ({}));
      statusEl.textContent = `Erro no upload: ${erro.detail || resp.status}`;
    }
  } catch (erro) {
    statusEl.textContent = `Erro no upload: ${erro.message}`;
  } finally {
    input.value = "";
  }
}

async function novaPastaArquivos() {
  const nome = prompt("Nome da nova pasta:");
  if (!nome) return;
  const resp = await fetch("/api/arquivos/criar-pasta", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caminho_atual: caminhoArquivosAtual, nome })
  });
  if (resp.ok) {
    carregarArquivos(caminhoArquivosAtual);
  } else {
    const err = await resp.json().catch(() => ({}));
    alert(`❌ ${err.detail || "Erro ao criar pasta."}`);
  }
}

async function removerArquivo(caminho, nome) {
  if (!confirm(`Tem certeza que deseja apagar '${nome}'?`)) return;
  const resp = await fetch(`/api/arquivos/excluir?caminho=${encodeURIComponent(caminho)}`, { method: "DELETE" });
  if (resp.ok) carregarArquivos(caminhoArquivosAtual);
}
