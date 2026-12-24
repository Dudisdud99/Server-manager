from datetime import datetime
from pathlib import Path

PASTA_PROJETO = Path(__file__).resolve().parent.parent.parent
PASTAS_IGNORADAS = {"venv", "__pycache__", ".git", "vendor", "data", "node_modules"}
EXTENSOES_PERMITIDAS = {".py", ".js", ".html", ".css", ".json"}
ARQUIVOS_SENSIVEIS = {"usuarios.json", "audit_log.json", "extras_config.json", "config_servidor.json"}


def listar_arquivos_projeto() -> list[dict]:
    itens = []
    for p in sorted(PASTA_PROJETO.rglob("*")):
        if any(parte in PASTAS_IGNORADAS for parte in p.parts):
            continue
        if p.is_file() and p.suffix.lower() in EXTENSOES_PERMITIDAS and p.name not in ARQUIVOS_SENSIVEIS:
            rel = str(p.relative_to(PASTA_PROJETO))
            itens.append({
                "caminho": rel,
                "tamanho_kb": round(p.stat().st_size / 1024, 1),
            })
    return itens


def gerar_snapshot_codigo(filtro_pasta: str = "") -> tuple[str, int]:
    linhas = [
        f"# SNAPSHOT DO PROJETO: {PASTA_PROJETO.name}",
        f"# GERADO EM: {datetime.now().strftime('%d/%m/%Y %H:%M:%S')}",
        "",
        "## ESTRUTURA DE ARQUIVOS",
    ]

    arquivos = listar_arquivos_projeto()
    if filtro_pasta:
        arquivos = [a for a in arquivos if a["caminho"].startswith(filtro_pasta)]

    for arq in arquivos:
        linhas.append(f"- {arq['caminho']} ({arq['tamanho_kb']} KB)")

    linhas.append("")

    for arq in arquivos:
        caminho_abs = PASTA_PROJETO / arq["caminho"]
        conteudo = caminho_abs.read_text(encoding="utf-8", errors="replace")
        linhas.append(f"\n==================== {arq['caminho']} ====================")
        linhas.append(conteudo)

    return "\n".join(linhas), len(arquivos)
