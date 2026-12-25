import asyncio
import subprocess
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, WebSocket
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from config import CRAFTY_SERVER_ID, PASTA_SERVIDOR_MC
from services.auth_service import exigir_sessao, verificar_token_ws
from services.crafty_client import CraftyClient
from services.ubuntu_service import (
    criar_pasta_ubuntu,
    excluir_item_ubuntu,
    executar_sessao_pty_ubuntu,
    ler_arquivo_ubuntu,
    listar_diretorio_ubuntu,
    renomear_item_ubuntu,
    resolver_caminho_ubuntu,
    salvar_arquivo_ubuntu,
    salvar_upload_ubuntu,
)
from services import servidores_service
from services import gestor_recursos_service
from services.servidor_context import definir_servidor_atual, restaurar_servidor_atual

router = APIRouter(prefix="/api/ubuntu", tags=["Administração Ubuntu"])


def exigir_acesso_ubuntu(request: Request) -> dict:
    usuario = exigir_sessao(request)
    if usuario.get("role") != "admin" and "servidor-ubuntu" not in usuario.get("permissoes_sistema", []):
        raise HTTPException(status_code=403, detail="Seu usuário não tem acesso ao ambiente Ubuntu.")
    return usuario


async def parar_servidores_minecraft():
    servidores_locais = servidores_service.carregar_servidores()
    cliente = CraftyClient()
    servidores_crafty = await cliente.listar_servidores()
    ids_crafty = set()
    alvos = []

    for item in servidores_crafty:
        server_id = str(item.get("server_id") or "").strip()
        if not server_id:
            raise RuntimeError("O Crafty retornou uma instância sem ID; não é seguro desligar o computador.")
        if server_id in ids_crafty:
            continue
        ids_crafty.add(server_id)
        servidor_local = next(
            (
                servidor for servidor in servidores_locais
                if str(servidor.get("crafty_server_id") or servidor.get("id") or "") == server_id
            ),
            {},
        )
        alvos.append({
            **servidor_local,
            "id": servidor_local.get("id") or server_id,
            "crafty_server_id": server_id,
            "nome": servidor_local.get("nome") or item.get("server_name") or server_id,
        })

    for servidor in servidores_locais:
        server_id = str(servidor.get("crafty_server_id") or "").strip()
        if server_id and server_id not in ids_crafty:
            ids_crafty.add(server_id)
            alvos.append({**servidor, "crafty_server_id": server_id})

    if not servidores_locais and not alvos:
        alvos.append({
            "id": CRAFTY_SERVER_ID,
            "crafty_server_id": CRAFTY_SERVER_ID,
            "nome": "Servidor Minecraft principal",
        })

    for servidor in alvos:
        contexto = definir_servidor_atual(servidor)
        try:
            try:
                status = await cliente.obter_status_servidor()
            except Exception as exc:
                status_code = getattr(getattr(exc, "response", None), "status_code", None)
                if status_code == 403:
                    raise PermissionError(
                        f"O Crafty recusou acesso ao servidor '{servidor.get('nome', servidor.get('id'))}'. "
                        "Verifique se o usuário do CRAFTY_TOKEN tem permissão para gerenciar esta instância."
                    ) from exc
                raise RuntimeError(
                    f"Não foi possível consultar o servidor '{servidor.get('nome', servidor.get('id'))}': {exc}"
                ) from exc
            if not status.get("online"):
                continue
            await cliente.enviar_comando("save-all")
            await asyncio.sleep(1.5)
            await cliente.executar_acao("stop_server")
            for _ in range(30):
                await asyncio.sleep(1)
                status = await cliente.obter_status_servidor()
                if not status.get("online"):
                    break
            else:
                raise TimeoutError(f"O servidor Minecraft '{servidor.get('nome', servidor.get('id'))}' não parou a tempo.")
        finally:
            restaurar_servidor_atual(contexto)


class EnergiaPayload(BaseModel):
    acao: str
    parar_mc_antes: bool = True


class NovaPastaUbuntuPayload(BaseModel):
    caminho: str | None = None
    caminho_pai: str | None = None
    nome: str | None = None


class RenomearUbuntuPayload(BaseModel):
    caminho: str
    novo_nome: str


class ExcluirUbuntuPayload(BaseModel):
    caminho: str


class SalvarArquivoUbuntuPayload(BaseModel):
    caminho: str
    conteudo: str


class ConfiguracaoRecursosPayload(BaseModel):
    protecao_ativa: bool
    limite_cpu_percent: float = Field(ge=10, le=100)
    limite_ram_percent: float = Field(ge=10, le=100)
    limite_temperatura_c: float = Field(ge=40, le=110)
    reserva_ram_mb: int = Field(ge=256, le=65536)
    minutos_aviso: int = Field(ge=1, le=30)
    ram_vanilla_mb: int = Field(ge=512, le=65536)
    ram_mods_mb: int = Field(ge=512, le=65536)
    prioridades: dict[str, int] = Field(default_factory=dict)
    estimativas_ram_mb: dict[str, int] = Field(default_factory=dict)


@router.get("/arquivos/listar")
async def get_listar_ubuntu(caminho: str = "", _user=Depends(exigir_acesso_ubuntu)):
    dados = listar_diretorio_ubuntu(caminho)
    dados["pasta_mc"] = str(PASTA_SERVIDOR_MC)
    return dados


@router.get("/arquivos/ler")
async def get_ler_ubuntu(caminho: str, _user=Depends(exigir_acesso_ubuntu)):
    return ler_arquivo_ubuntu(caminho)


@router.post("/arquivos/salvar")
async def post_salvar_ubuntu(body: SalvarArquivoUbuntuPayload, _user=Depends(exigir_acesso_ubuntu)):
    salvar_arquivo_ubuntu(body.caminho, body.conteudo)
    return {"ok": True}


@router.get("/arquivos/download")
async def get_download_ubuntu(caminho: str, _user=Depends(exigir_acesso_ubuntu)):
    alvo = resolver_caminho_ubuntu(caminho)
    if not alvo.exists() or alvo.is_dir():
        raise HTTPException(status_code=404, detail="Arquivo não encontrado.")
    return FileResponse(path=str(alvo), filename=alvo.name, media_type="application/octet-stream")


@router.post("/arquivos/upload")
async def post_upload_ubuntu(
    destino: str = Form(""),
    pasta: str = Form(""),
    arquivo: UploadFile | None = File(None),
    arquivos: list[UploadFile] | None = File(None),
    _user=Depends(exigir_acesso_ubuntu),
):
    alvo_pasta = destino or pasta
    lista = []
    if arquivo:
        lista.append(arquivo)
    if arquivos:
        lista.extend(arquivos)
    if not lista:
        raise HTTPException(status_code=400, detail="Nenhum arquivo enviado.")
    for item in lista:
        dados = await item.read()
        salvar_upload_ubuntu(alvo_pasta, item.filename or "arquivo", dados)
    return {"ok": True, "total": len(lista)}


@router.post("/arquivos/nova-pasta")
@router.post("/arquivos/criar-pasta")
async def post_nova_pasta_ubuntu(body: NovaPastaUbuntuPayload, _user=Depends(exigir_acesso_ubuntu)):
    alvo = body.caminho
    if not alvo and body.nome:
        pai = (body.caminho_pai or "").rstrip("/")
        alvo = f"{pai}/{body.nome.strip()}" if pai else f"/{body.nome.strip()}"
    if not alvo:
        raise HTTPException(status_code=400, detail="Caminho inválido.")
    criar_pasta_ubuntu(alvo)
    return {"ok": True}


@router.post("/arquivos/renomear")
async def post_renomear_ubuntu(body: RenomearUbuntuPayload, _user=Depends(exigir_acesso_ubuntu)):
    renomear_item_ubuntu(body.caminho, body.novo_nome)
    return {"ok": True}


@router.post("/arquivos/excluir")
async def post_excluir_ubuntu(body: ExcluirUbuntuPayload, _user=Depends(exigir_acesso_ubuntu)):
    excluir_item_ubuntu(body.caminho)
    return {"ok": True}


@router.get("/recursos/config")
async def obter_config_recursos(_user=Depends(exigir_acesso_ubuntu)):
    try:
        return await gestor_recursos_service.obter_config_com_servidores()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Não foi possível carregar servidores e políticas: {exc}")


@router.put("/recursos/config")
async def salvar_config_recursos(
    body: ConfiguracaoRecursosPayload,
    _user=Depends(exigir_acesso_ubuntu),
):
    try:
        config = gestor_recursos_service.atualizar_config(body.model_dump())
        return {"ok": True, "config": config}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.get("/metricas/servidores")
async def metricas_servidores_minecraft(_user=Depends(exigir_acesso_ubuntu)):
    try:
        return await gestor_recursos_service.obter_metricas_servidores()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Não foi possível consultar os servidores Minecraft: {exc}")


@router.post("/metricas/servidores/{server_id}/parar")
async def parar_servidor_minecraft(
    server_id: str,
    _user=Depends(exigir_acesso_ubuntu),
):
    try:
        return await gestor_recursos_service.parar_servidor(server_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Não foi possível parar o servidor: {exc}")


@router.post("/energia")
async def post_energia_ubuntu(body: EnergiaPayload, request: Request):
    usuario = exigir_sessao(request)
    if body.acao not in ("reiniciar", "desligar"):
        raise HTTPException(status_code=400, detail="Ação de energia inválida.")
    permissao = "reiniciar-pc" if body.acao == "reiniciar" else "desligar-pc"
    if usuario.get("role") != "admin" and permissao not in usuario.get("permissoes_sistema", []):
        raise HTTPException(status_code=403, detail="Seu usuário não tem permissão para esta ação de energia.")
    if body.parar_mc_antes:
        try:
            await parar_servidores_minecraft()
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Ação cancelada: não foi possível salvar e confirmar a parada de todos os servidores Minecraft: {exc}",
            ) from exc
    cmd = ["sudo", "-n", "shutdown", "-r" if body.acao == "reiniciar" else "-h", "now"]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError) as exc:
        raise HTTPException(status_code=503, detail=f"Não foi possível executar a ação de energia: {exc}")
    msg = "Comando de reinicialização enviado ao Ubuntu." if body.acao == "reiniciar" else "Comando de desligamento enviado ao Ubuntu."
    return {"ok": True, "mensagem": msg}


@router.websocket("/ws/terminal")
async def ws_terminal_ubuntu(websocket: WebSocket, token: str = ""):
    user = verificar_token_ws(token)
    if not user or (
        user.get("role") != "admin"
        and "servidor-ubuntu" not in user.get("permissoes_sistema", [])
    ):
        await websocket.close(code=1008)
        return
    await executar_sessao_pty_ubuntu(websocket)
