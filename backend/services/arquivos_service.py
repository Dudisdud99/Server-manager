import os
import shutil
import subprocess
from pathlib import Path
from fastapi import HTTPException
from config import obter_pasta_servidor_mc

EXTENSOES_TEXTO = {
    ".properties", ".json", ".txt", ".yml", ".yaml", ".toml",
    ".cfg", ".conf", ".log", ".mcmeta", ".sh", ".ini", ".md", ".xml"
}

PASTAS_PROTEGIDAS = {"", ".", "world", "mods", "logs", "config"}


def resolver_caminho_seguro_mc(caminho_relativo: str) -> Path:
    raiz = obter_pasta_servidor_mc().resolve()
    limpo = (caminho_relativo or "").strip().lstrip("/")
    alvo = (raiz / limpo).resolve()
    if alvo != raiz and raiz not in alvo.parents:
        raise HTTPException(status_code=403, detail="Acesso negado: fora da pasta do servidor.")
    return alvo


def listar_diretorio_mc(caminho: str = "") -> dict:
    raiz = obter_pasta_servidor_mc().resolve()
    alvo = resolver_caminho_seguro_mc(caminho)
    if not alvo.exists() or not alvo.is_dir():
        raise HTTPException(status_code=404, detail="Pasta não encontrada.")

    entradas: list[Path] = []
    try:
        entradas = list(alvo.iterdir())
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "ls", "-1A", str(alvo)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para listar esta pasta.")
        entradas = [alvo / nome for nome in res.stdout.splitlines() if nome.strip()]

    itens = []
    for entrada in entradas:
        try:
            st = entrada.stat()
            eh_pasta = entrada.is_dir()
            tam_kb = round(st.st_size / 1024, 1) if not eh_pasta else None
        except PermissionError:
            chk = subprocess.run(["sudo", "-n", "test", "-d", str(entrada)], check=False)
            eh_pasta = chk.returncode == 0
            tam_kb = None

        rel = str(entrada.relative_to(raiz))
        editavel = (not eh_pasta) and (entrada.suffix.lower() in EXTENSOES_TEXTO)
        itens.append({
            "nome": entrada.name,
            "caminho": rel,
            "caminho_relativo": rel,
            "eh_pasta": eh_pasta,
            "tamanho_kb": tam_kb,
            "editavel": editavel,
        })

    itens.sort(key=lambda x: (not x["eh_pasta"], x["nome"].lower()))
    rel_atual = "" if alvo == raiz else str(alvo.relative_to(raiz))
    return {"caminho_atual": rel_atual, "itens": itens}


def ler_arquivo_mc(caminho: str) -> dict:
    alvo = resolver_caminho_seguro_mc(caminho)
    if not alvo.exists() or alvo.is_dir():
        raise HTTPException(status_code=404, detail="Arquivo não encontrado.")
    try:
        tamanho = alvo.stat().st_size
    except PermissionError:
        tamanho = 0
    if tamanho > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Arquivo grande demais para edição direta (máx 2MB).")

    try:
        conteudo = alvo.read_text(encoding="utf-8")
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "cat", str(alvo)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão de leitura.")
        conteudo = res.stdout
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="Arquivo binário não pode ser aberto como texto.")

    return {"caminho": caminho, "conteudo": conteudo}


def salvar_arquivo_mc(caminho: str, conteudo: str):
    alvo = resolver_caminho_seguro_mc(caminho)
    try:
        alvo.write_text(conteudo, encoding="utf-8")
    except PermissionError:
        res = subprocess.run(
            ["sudo", "-n", "tee", str(alvo)],
            input=conteudo, text=True, capture_output=True, check=False
        )
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail=f"Sem permissão de escrita: {res.stderr.strip()}")


def salvar_upload_mc(pasta: str, filename: str, dados: bytes):
    destino_pasta = resolver_caminho_seguro_mc(pasta)
    if not destino_pasta.is_dir():
        raise HTTPException(status_code=400, detail="Destino não é uma pasta.")

    nome_seguro = os.path.basename(filename)
    destino_arquivo = resolver_caminho_seguro_mc(str(Path(pasta) / nome_seguro))

    try:
        destino_arquivo.write_bytes(dados)
    except PermissionError:
        res = subprocess.run(
            ["sudo", "-n", "tee", str(destino_arquivo)],
            input=dados, capture_output=True, check=False
        )
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para salvar arquivo.")


def criar_pasta_mc(caminho: str):
    alvo = resolver_caminho_seguro_mc(caminho)
    if alvo.exists():
        raise HTTPException(status_code=400, detail="Já existe um item com esse nome.")
    try:
        alvo.mkdir(parents=True, exist_ok=True)
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "mkdir", "-p", str(alvo)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para criar pasta.")


def excluir_item_mc(caminho: str):
    alvo = resolver_caminho_seguro_mc(caminho)
    rel = str(alvo.relative_to(obter_pasta_servidor_mc().resolve()))
    if rel in PASTAS_PROTEGIDAS:
        raise HTTPException(status_code=403, detail="Esta pasta raiz do servidor é protegida.")
    if not alvo.exists():
        raise HTTPException(status_code=404, detail="Item não encontrado.")

    try:
        if alvo.is_dir():
            shutil.rmtree(alvo)
        else:
            alvo.unlink()
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "rm", "-rf", str(alvo)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para excluir.")
