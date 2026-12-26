(function () {
  const fila = [];
  let modalAtivo = false;
  let resolverAtual = null;
  let focoAnterior = null;
  let overflowAnterior = "";

  function criarModal() {
    let overlay = document.getElementById("notificacao-global");
    if (overlay) return overlay;

    overlay = document.createElement("div");
    overlay.id = "notificacao-global";
    overlay.className = "notificacao-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <section class="notificacao-modal" role="dialog" aria-modal="true"
        aria-labelledby="notificacao-titulo" aria-describedby="notificacao-mensagem">
        <header class="notificacao-cabecalho">
          <div class="notificacao-icone" aria-hidden="true"></div>
          <div class="min-w-0 flex-1">
            <p class="notificacao-tipo"></p>
            <h2 id="notificacao-titulo"></h2>
          </div>
          <button type="button" class="notificacao-fechar" aria-label="Fechar notificação">×</button>
        </header>
        <div class="notificacao-corpo">
          <p id="notificacao-mensagem"></p>
        </div>
        <footer class="notificacao-acoes">
          <button type="button" class="notificacao-confirmar">Entendi</button>
        </footer>
      </section>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector(".notificacao-fechar").addEventListener("click", fecharModal);
    overlay.querySelector(".notificacao-confirmar").addEventListener("click", fecharModal);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) fecharModal();
    });
    document.addEventListener("keydown", (event) => {
      if (!modalAtivo) return;
      if (event.key === "Escape") {
        fecharModal();
        return;
      }
      if (event.key === "Tab") {
        const botoes = Array.from(overlay.querySelectorAll("button:not(:disabled)"));
        const primeiro = botoes[0];
        const ultimo = botoes[botoes.length - 1];
        if (event.shiftKey && document.activeElement === primeiro) {
          event.preventDefault();
          ultimo.focus();
        } else if (!event.shiftKey && document.activeElement === ultimo) {
          event.preventDefault();
          primeiro.focus();
        }
      }
    });
    return overlay;
  }

  function exibirProxima() {
    if (modalAtivo || !fila.length || !document.body) return;
    const item = fila.shift();
    const overlay = criarModal();
    const modal = overlay.querySelector(".notificacao-modal");
    const icone = overlay.querySelector(".notificacao-icone");
    const tipoTexto = overlay.querySelector(".notificacao-tipo");
    modal.dataset.tipo = item.tipo;
    icone.textContent = item.tipo === "erro" ? "!" : item.tipo === "sucesso" ? "✓" : "i";
    tipoTexto.textContent = item.tipo === "erro"
      ? "Falha"
      : item.tipo === "sucesso" ? "Concluído" : "Aviso";
    overlay.querySelector("#notificacao-titulo").textContent = item.titulo;
    overlay.querySelector("#notificacao-mensagem").textContent = item.mensagem;
    focoAnterior = document.activeElement;
    overflowAnterior = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    overlay.hidden = false;
    modalAtivo = true;
    overlay.querySelector(".notificacao-confirmar").focus();
    resolverAtual = item.resolver;
  }

  function fecharModal() {
    if (!modalAtivo) return;
    const overlay = document.getElementById("notificacao-global");
    if (overlay) overlay.hidden = true;
    document.documentElement.style.overflow = overflowAnterior;
    modalAtivo = false;
    const resolver = resolverAtual;
    resolverAtual = null;
    if (typeof resolver === "function") resolver();
    if (focoAnterior instanceof HTMLElement) focoAnterior.focus();
    exibirProxima();
  }

  function notificarGlobal(titulo, mensagem, tipo = "info") {
    const tipagem = ["sucesso", "erro"].includes(tipo) ? tipo : "info";
    return new Promise((resolver) => {
      fila.push({
        titulo: String(titulo || "Notificação"),
        mensagem: String(mensagem ?? ""),
        tipo: tipagem,
        resolver,
      });
      exibirProxima();
    });
  }

  function classificarAlerta(mensagem) {
    const texto = String(mensagem ?? "");
    if (/❌|\berro\b|\bfalha\b|não foi possível|nao foi possivel|não foi possível|error/i.test(texto)) {
      return { titulo: "Não foi possível concluir", tipo: "erro" };
    }
    if (/✅|sucesso|concluíd[oa]|adicionado|atualizado|instalado|salvo|restaurado|removido/i.test(texto)) {
      return { titulo: "Operação concluída", tipo: "sucesso" };
    }
    return { titulo: "Aviso", tipo: "info" };
  }

  window.notificarGlobal = notificarGlobal;
  window.alert = (mensagem) => {
    const aviso = classificarAlerta(mensagem);
    return notificarGlobal(aviso.titulo, String(mensagem ?? ""), aviso.tipo);
  };
})();
