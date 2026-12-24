import os
import re
import subprocess
from datetime import datetime
from pathlib import Path
from fastapi import HTTPException
from config import obter_pasta_servidor_mc


def _obter_pasta_backups() -> Path:
    return obter_pasta_servidor_mc() / "backups"


def _garantir_pasta_backups() -> Path:
    pasta = _obter_pasta_backups()
    try:
        pasta.mkdir(parents=True, exist_ok=True)
    except PermissionError:
        try:
            res = subprocess.run(
                ["sudo", "-n", "mkdir", "-p", str(pasta)],
                capture_output=True,
                text=True,
                check=False,
            )
        except FileNotFoundError as exc:
            raise HTTPException(
                status_code=500,
                detail="Não foi possível criar a pasta de backup: comando sudo não encontrado.",
            ) from exc
        if res.returncode != 0:
            detalhe = res.stderr.strip() or res.stdout.strip()
            raise HTTPException(
                status_code=500,
                detail=f"Sem permissão para criar a pasta de backup do servidor: {detalhe}",
            )
    return pasta


def _obter_nome_mundo() -> str:
    props = obter_pasta_servidor_mc() / "server.properties"
    if props.exists():
        try:
            for linha in props.read_text(encoding="utf-8", errors="ignore").splitlines():
                if linha.strip().startswith("level-name="):
                    val = linha.split("=", 1)[1].strip()
                    if val:
                        return val
        except Exception:
            pass
    return "world"


def _servidor_esta_rodando() -> bool:
    res = subprocess.run(["pgrep", "-f", "fabric-server"], capture_output=True, text=True, check=False)
    if res.returncode == 0 and res.stdout.strip():
        return True
    res2 = subprocess.run(["pgrep", "-f", "server.jar"], capture_output=True, text=True, check=False)
    return res2.returncode == 0 and bool(res2.stdout.strip())


def listar_backups() -> dict:
    pasta_backups = _garantir_pasta_backups()
    itens = []
    for arq in pasta_backups.glob("*.tar.gz"):
        nome = arq.name
        if nome.startswith("perfil_mods_"):
            tipo = "Perfil Mods"
        elif nome.startswith("mundo_"):
            tipo = "Mundo"
        else:
            tipo = "Completo"

        st = arq.stat()
        itens.append({
            "nome": nome,
            "tipo": tipo,
            "tamanho_mb": round(st.st_size / (1024 * 1024), 2),
            "criado_em": datetime.fromtimestamp(st.st_mtime).strftime("%d/%m/%Y %H:%M"),
            "_mtime": st.st_mtime,
        })

    itens.sort(key=lambda x: x["_mtime"], reverse=True)
    for item in itens:
        item.pop("_mtime", None)

    return {"pasta": str(pasta_backups), "backups": itens}


def criar_backup(tipo: str, rotulo: str = "") -> dict:
    pasta_servidor = obter_pasta_servidor_mc()
    pasta_backups = _garantir_pasta_backups()
    ts = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    rotulo_limpo = re.sub(r"[^a-zA-Z0-9_-]+", "-", rotulo.strip()).strip("-")
    sufixo = f"_{rotulo_limpo}" if rotulo_limpo else ""
    nome_mundo = _obter_nome_mundo()

    if tipo == "mods":
        prefixo = "perfil_mods"
        alvos = [a for a in ("mods", "config") if (pasta_servidor / a).exists()]
    elif tipo == "mundo":
        prefixo = "mundo"
        alvos = [a for a in (nome_mundo,) if (pasta_servidor / a).exists()]
    else:
        prefixo = "completo"
        alvos = [a for a in (nome_mundo, "mods", "config", "server.properties", "whitelist.json", "ops.json") if (pasta_servidor / a).exists()]

    if not alvos:
        raise HTTPException(status_code=400, detail="Nenhuma pasta alvo encontrada no servidor Minecraft.")

    nome_arquivo = f"{prefixo}_{ts}{sufixo}.tar.gz"
    destino = pasta_backups / nome_arquivo

    cmd = ["sudo", "-n", "tar", "-czf", str(destino), "-C", str(pasta_servidor), *alvos]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=500,
            detail="Não foi possível criar o backup: comando sudo não encontrado.",
        ) from exc
    if res.returncode != 0:
        detalhe = res.stderr.strip() or res.stdout.strip()
        raise HTTPException(status_code=500, detail=f"Erro ao compactar pacote: {detalhe}")

    return {"ok": True, "arquivo": nome_arquivo}


def resolver_caminho_backup(nome_arquivo: str) -> Path:
    nome_seguro = os.path.basename(nome_arquivo)
    alvo = _obter_pasta_backups() / nome_seguro
    if not alvo.exists():
        raise HTTPException(status_code=404, detail="Arquivo de backup não encontrado.")
    return alvo


def restaurar_backup(nome_arquivo: str) -> dict:
    pasta_servidor = obter_pasta_servidor_mc()
    if _servidor_esta_rodando():
        raise HTTPException(status_code=409, detail="Pare o servidor Minecraft antes de restaurar um backup ou aplicar um perfil de mods.")

    alvo = resolver_caminho_backup(nome_arquivo)
    eh_perfil_mods = alvo.name.startswith("perfil_mods_")
    nome_mundo = _obter_nome_mundo()

    # Backup automático de segurança antes de sobrescrever
    seg = criar_backup("mods" if eh_perfil_mods else "completo", "auto-pre-restauracao")

    if eh_perfil_mods:
        for sub in ("mods", "config"):
            p = pasta_servidor / sub
            if p.exists():
                subprocess.run(["sudo", "-n", "rm", "-rf", str(p)], check=True)
    elif alvo.name.startswith("mundo_"):
        p_mundo = pasta_servidor / nome_mundo
        if p_mundo.exists():
            subprocess.run(["sudo", "-n", "rm", "-rf", str(p_mundo)], check=True)
    else:
        for sub in (nome_mundo, "mods", "config"):
            p = pasta_servidor / sub
            if p.exists():
                subprocess.run(["sudo", "-n", "rm", "-rf", str(p)], check=True)

    res = subprocess.run(["sudo", "-n", "tar", "-xzf", str(alvo), "-C", str(pasta_servidor)], capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise HTTPException(status_code=500, detail=f"Falha ao extrair arquivo: {res.stderr.strip()}")

    return {"ok": True, "seguranca_criada": seg["arquivo"]}


def excluir_backup(nome_arquivo: str):
    alvo = resolver_caminho_backup(nome_arquivo)
    try:
        alvo.unlink()
    except PermissionError:
        subprocess.run(["sudo", "-n", "rm", "-f", str(alvo)], check=True)
