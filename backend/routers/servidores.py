from typing import Any, Dict, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from services import modpacks_service, modrinth_search_service, servidores_service
from services.auth_service import carregar_usuarios, obter_permissoes_sistema
from services.crafty_client import CraftyClient

router = APIRouter(prefix="/api/servidores", tags=["servidores"])


class CriarServidorPayload(BaseModel):
    nome: str = Field(..., min_length=1, max_length=80)
    versao_mc: str = Field(..., min_length=1, max_length=32)
    loader: str = Field(default="fabric", max_length=32)
    aceitar_eula: bool = Field(default=False)
    visivel_comunidade: bool = Field(default=False)
    porta: Optional[int] = Field(default=None, ge=1024, le=65535)


class CriarServidorComModpackPayload(BaseModel):
    nome: str = Field(..., min_length=1, max_length=80)
    projeto_id_ou_slug: str = Field(..., min_length=1, max_length=120)
    versao_mc: str = Field(..., min_length=1, max_length=32)
    loader: str = Field(..., min_length=1, max_length=32)
    versao_id: Optional[str] = Field(default=None, max_length=120)
    aceitar_eula: bool = Field(default=False)
    visivel_comunidade: bool = Field(default=False)


class VisibilidadePayload(BaseModel):
    visivel_comunidade: bool


class NomeServidorPayload(BaseModel):
    nome: str = Field(..., min_length=1, max_length=80)


class ModeracaoAdminPayload(BaseModel):
    ocultado_por_admin: bool


class EstadoAtivoPayload(BaseModel):
    ativo: bool


class PermissoesServidorPayload(BaseModel):
    permissoes: list[str] = Field(default_factory=list)


def _obter_usuario_da_requisicao(request: Request) -> Dict[str, Any]:
    usuario = getattr(request.state, "usuario", None) or getattr(request.state, "user", None)
    if isinstance(usuario, dict) and (usuario.get("username") or usuario.get("usuario")):
        return usuario
    raise HTTPException(status_code=401, detail="Autenticação necessária.")


@router.get("")
async def listar_servidores(usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao)):
    return servidores_service.listar_servidores_para_usuario(usuario)


@router.get("/modrinth/buscar")
async def buscar_modrinth_para_criacao(
    q: str = Query(default="", max_length=120),
    versao_mc: Optional[str] = Query(default=None, max_length=32),
    loader: Optional[str] = Query(default=None, max_length=32),
    limite: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=10000),
    ordenar: Literal["relevance", "downloads", "follows", "newest", "updated"] = "relevance",
    categoria: Optional[str] = Query(default=None, max_length=40),
    ambiente: Optional[Literal["client", "server"]] = None,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        return modrinth_search_service.buscar_modrinth(
            q,
            versao_mc=versao_mc,
            loader=loader,
            limite=limite,
            offset=offset,
            tipo="modpack",
            ordenar=ordenar,
            categoria=categoria,
            ambiente=ambiente,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Erro ao consultar Modrinth: {exc}")


@router.post("")
async def criar_novo_servidor(
    body: CriarServidorPayload,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        servidor = await servidores_service.criar_servidor(usuario, body.model_dump())
        return {"ok": True, "servidor": servidores_service._resumir_servidor(servidor)}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Falha ao provisionar no Crafty: {exc}")


@router.post("/com-modpack")
async def criar_servidor_com_modpack(
    body: CriarServidorComModpackPayload,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        return await modpacks_service.criar_servidor_com_modpack(
            usuario=usuario,
            nome=body.nome,
            projeto_id_ou_slug=body.projeto_id_ou_slug,
            versao_mc=body.versao_mc,
            loader=body.loader,
            versao_id=body.versao_id,
            aceitar_eula=body.aceitar_eula,
            visivel_comunidade=body.visivel_comunidade,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Falha ao criar servidor com modpack: {exc}")


@router.delete("/{server_id}")
async def excluir_servidor(
    server_id: str,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        return await servidores_service.excluir_servidor(usuario, server_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Falha de comunicação com o Crafty: {exc}")


@router.get("/{server_id}/status")
async def obter_status_servidor(
    server_id: str,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        servidor = servidores_service.obter_servidor_para_usuario(usuario, server_id)
        permissoes = set(servidores_service.permissoes_servidor_para_usuario(servidor, usuario))
        if not {"visao-geral", "controlar-servidor"}.intersection(permissoes):
            raise PermissionError("Você não tem permissão para visualizar o status deste servidor.")
        from services.servidor_context import definir_servidor_atual, restaurar_servidor_atual

        contexto = definir_servidor_atual(servidor)
        try:
            return await CraftyClient().obter_status_servidor()
        finally:
            restaurar_servidor_atual(contexto)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Falha de comunicação com o Crafty: {exc}")


@router.get("/{server_id}/usuarios")
async def listar_acessos_servidor(
    server_id: str,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    usuarios = carregar_usuarios()
    normalizados = {
        nome: {**dados, "permissoes_sistema": obter_permissoes_sistema(dados)}
        for nome, dados in usuarios.items()
    }
    try:
        return {
            "usuarios": servidores_service.obter_acessos_servidor(
                usuario, server_id, normalizados
            ),
            "usuarios_disponiveis": servidores_service.obter_usuarios_disponiveis_para_acesso(
                usuario, server_id, normalizados
            ),
            "permissoes_disponiveis": sorted(servidores_service.PERMISSOES_SERVIDOR_VALIDAS),
        }
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.put("/{server_id}/usuarios/{username}/permissoes")
async def atualizar_acesso_servidor(
    server_id: str,
    username: str,
    body: PermissoesServidorPayload,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    usuarios = carregar_usuarios()
    normalizados = {
        nome: {**dados, "permissoes_sistema": obter_permissoes_sistema(dados)}
        for nome, dados in usuarios.items()
    }
    try:
        servidor = servidores_service.atualizar_acesso_servidor(
            usuario, server_id, username, body.permissoes, normalizados
        )
        return {"ok": True, "servidor": servidor}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/{server_id}/visibilidade")
async def alterar_visibilidade(
    server_id: str,
    body: VisibilidadePayload,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        servidor = servidores_service.alternar_visibilidade_comunidade(
            usuario, server_id, body.visivel_comunidade
        )
        return {"ok": True, "servidor": servidores_service._resumir_servidor(servidor)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.patch("/{server_id}/nome")
async def renomear_servidor(
    server_id: str,
    body: NomeServidorPayload,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        servidor = servidores_service.renomear_servidor(usuario, server_id, body.nome)
        return {"ok": True, "servidor": servidores_service._resumir_servidor(servidor)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/{server_id}/moderacao")
async def moderar_servidor(
    server_id: str,
    body: ModeracaoAdminPayload,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        servidor = servidores_service.moderar_visibilidade_admin(
            usuario, server_id, body.ocultado_por_admin
        )
        return {"ok": True, "servidor": servidores_service._resumir_servidor(servidor)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.patch("/{server_id}/estado-ativo")
async def alterar_estado_ativo(
    server_id: str,
    body: EstadoAtivoPayload,
    usuario: Dict[str, Any] = Depends(_obter_usuario_da_requisicao),
):
    try:
        servidor = servidores_service.atualizar_estado_ativo_servidor(
            usuario, server_id, body.ativo
        )
        return {"ok": True, "servidor": servidores_service._resumir_servidor(servidor)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
