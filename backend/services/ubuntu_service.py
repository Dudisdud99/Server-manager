import asyncio
import fcntl
import os
import pty
import shutil
import signal
import struct
import subprocess
import termios
from datetime import datetime
from pathlib import Path
from fastapi import HTTPException, WebSocket, WebSocketDisconnect

EXTENSOES_TEXTO = {
    ".properties", ".json", ".txt", ".yml", ".yaml", ".toml",
    ".cfg", ".conf", ".log", ".mcmeta", ".sh", ".ini", ".md",
    ".xml", ".py", ".js", ".html", ".css", ".service", ".env"
}

CAMINHOS_SISTEMA_BLOQUEADOS = {
    "/", "/bin", "/boot", "/dev", "/etc", "/lib", "/lib64",
    "/proc", "/root", "/run", "/sbin", "/sys", "/usr", "/var"
}


def resolver_caminho_ubuntu(caminho: str) -> Path:
    if not caminho or caminho.strip() == "":
        return Path.home().resolve()
    return Path(os.path.expanduser(caminho.strip())).resolve()


def _existe_e_eh_dir(alvo: Path) -> tuple[bool, bool]:
    try:
        return alvo.exists(), alvo.is_dir()
    except PermissionError:
        ex = subprocess.run(["sudo", "-n", "test", "-e", str(alvo)], check=False).returncode == 0
        dr = subprocess.run(["sudo", "-n", "test", "-d", str(alvo)], check=False).returncode == 0
        return ex, dr


def listar_diretorio_ubuntu(caminho: str = "") -> dict:
    alvo = resolver_caminho_ubuntu(caminho)
    existe, eh_diretorio = _existe_e_eh_dir(alvo)
    if not existe or not eh_diretorio:
        raise HTTPException(status_code=404, detail="Pasta não encontrada no Ubuntu.")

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
            tam_bytes = st.st_size if not eh_pasta else 0
            mod_str = datetime.fromtimestamp(st.st_mtime).strftime("%d/%m/%Y %H:%M")
        except PermissionError:
            eh_pasta = subprocess.run(["sudo", "-n", "test", "-d", str(entrada)], check=False).returncode == 0
            tam_bytes = 0
            mod_str = "Restrito (sudo)"
        except Exception:
            eh_pasta = False
            tam_bytes = 0
            mod_str = ""

        editavel = (not eh_pasta) and (entrada.suffix.lower() in EXTENSOES_TEXTO or entrada.name.startswith("."))
        itens.append({
            "nome": entrada.name,
            "caminho": str(entrada),
            "eh_pasta": eh_pasta,
            "eh_dir": eh_pasta,
            "tamanho": tam_bytes,
            "tamanho_kb": round(tam_bytes / 1024, 1) if not eh_pasta else None,
            "modificado": mod_str,
            "editavel": editavel,
        })

    itens.sort(key=lambda x: (not x["eh_dir"], x["nome"].lower()))
    pai = str(alvo.parent) if alvo != alvo.parent else "/"
    return {
        "caminho_atual": str(alvo),
        "caminho_pai": pai,
        "home": str(Path.home().resolve()),
        "itens": itens,
    }


def ler_arquivo_ubuntu(caminho: str) -> dict:
    alvo = resolver_caminho_ubuntu(caminho)
    existe, eh_diretorio = _existe_e_eh_dir(alvo)
    if not existe or eh_diretorio:
        raise HTTPException(status_code=404, detail="Arquivo não encontrado.")

    try:
        if alvo.stat().st_size > 2 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="Arquivo grande demais para abrir no editor (máx 2MB).")
    except PermissionError:
        pass

    try:
        conteudo = alvo.read_text(encoding="utf-8")
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "cat", str(alvo)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão de leitura.")
        conteudo = res.stdout
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="Arquivo binário não pode ser editado como texto.")

    return {"caminho": str(alvo), "conteudo": conteudo}


def salvar_arquivo_ubuntu(caminho: str, conteudo: str):
    alvo = resolver_caminho_ubuntu(caminho)
    try:
        alvo.write_text(conteudo, encoding="utf-8")
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "tee", str(alvo)], input=conteudo, text=True, capture_output=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail=f"Sem permissão de escrita: {res.stderr.strip()}")


def salvar_upload_ubuntu(pasta: str, filename: str, dados: bytes) -> str:
    destino_pasta = resolver_caminho_ubuntu(pasta)
    existe, eh_diretorio = _existe_e_eh_dir(destino_pasta)
    if not existe or not eh_diretorio:
        raise HTTPException(status_code=400, detail="Pasta de destino não encontrada.")

    nome_seguro = os.path.basename(filename)
    destino_arquivo = destino_pasta / nome_seguro
    try:
        destino_arquivo.write_bytes(dados)
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "tee", str(destino_arquivo)], input=dados, capture_output=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para gravar o arquivo enviado.")
    return nome_seguro


def criar_pasta_ubuntu(caminho: str):
    alvo = resolver_caminho_ubuntu(caminho)
    existe, _ = _existe_e_eh_dir(alvo)
    if existe:
        raise HTTPException(status_code=400, detail="Já existe um item com esse nome.")
    try:
        alvo.mkdir(parents=True, exist_ok=True)
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "mkdir", "-p", str(alvo)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para criar pasta.")


def renomear_item_ubuntu(caminho: str, novo_nome: str):
    alvo = resolver_caminho_ubuntu(caminho)
    if str(alvo) in CAMINHOS_SISTEMA_BLOQUEADOS:
        raise HTTPException(status_code=403, detail="Diretório crítico não pode ser renomeado.")
    existe, _ = _existe_e_eh_dir(alvo)
    if not existe:
        raise HTTPException(status_code=404, detail="Item não encontrado.")
    nome_limpo = os.path.basename(novo_nome.strip())
    if not nome_limpo:
        raise HTTPException(status_code=400, detail="Novo nome inválido.")
    destino = alvo.parent / nome_limpo
    try:
        alvo.rename(destino)
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "mv", str(alvo), str(destino)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para renomear este item.")


def excluir_item_ubuntu(caminho: str):
    alvo = resolver_caminho_ubuntu(caminho)
    if str(alvo) in CAMINHOS_SISTEMA_BLOQUEADOS:
        raise HTTPException(status_code=403, detail="Proteção ativa: diretório crítico do Linux não pode ser excluído.")
    existe, _ = _existe_e_eh_dir(alvo)
    if not existe:
        raise HTTPException(status_code=404, detail="Item não encontrado.")

    try:
        if alvo.is_dir():
            shutil.rmtree(alvo)
        else:
            alvo.unlink()
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "rm", "-rf", str(alvo)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para excluir este item.")


async def executar_sessao_pty_ubuntu(websocket: WebSocket):
    await websocket.accept()
    master_fd, slave_fd = pty.openpty()

    env = os.environ.copy()
    env["TERM"] = "xterm-256color"
    env["COLORTERM"] = "truecolor"

    proc = subprocess.Popen(
        ["/bin/bash", "-l"],
        preexec_fn=os.setsid,
        stdin=slave_fd,
        stdout=slave_fd,
        stderr=slave_fd,
        cwd=str(Path.home()),
        env=env,
    )
    os.close(slave_fd)

    loop = asyncio.get_running_loop()

    async def ler_pty_para_ws():
        try:
            while True:
                dados = await loop.run_in_executor(None, os.read, master_fd, 4096)
                if not dados:
                    break
                await websocket.send_text(dados.decode("utf-8", errors="ignore"))
        except Exception:
            pass

    tarefa_leitura = asyncio.create_task(ler_pty_para_ws())

    try:
        while True:
            mensagem = await websocket.receive_text()
            if mensagem.startswith("__RESIZE__:"):
                try:
                    _, cols_s, rows_s = mensagem.split(":")
                    winsize = struct.pack("HHHH", int(rows_s), int(cols_s), 0, 0)
                    fcntl.ioctl(master_fd, termios.TIOCSWINSZ, winsize)
                except Exception:
                    pass
            else:
                os.write(master_fd, mensagem.encode("utf-8"))
    except WebSocketDisconnect:
        pass
    finally:
        tarefa_leitura.cancel()
        try:
            os.close(master_fd)
        except Exception:
            pass
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except Exception:
            pass
