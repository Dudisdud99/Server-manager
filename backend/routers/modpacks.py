import json
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field

from services import modpacks_service

router = APIRouter(prefix="/api/servidores/{server_id}/modpacks", tags=["modpacks"])


class InstalarModrinthPayload(BaseModel):
    projeto_id_ou_slug: str = Field(..., min_length=1, max_length=120)
    versao_mc: Optional[str] = None
    loader: Optional[str] = None
    limpar_mods_antigos: bool = True


def _usuario_atual(request: Request) -> Dict[str, Any]:
    usuario = getattr(request.state, "usuario", None) or getattr(request.state, "user", None)
    if isinstance(usuario, dict) and (usuario.get("username") or usuario.get("usuario")):
        return usuario
    raise HTTPException(status_code=401, detail="Autenticação necessária.")


@router.get("/buscar-modrinth")
async def buscar_modrinth(
    server_id: str,
    q: str = Query(default="", max_length=120),
    versao_mc: Optional[str] = Query(default=None),
    loader: Optional[str] = Query(default=None),
    limite: int = Query(default=12, ge=1, le=25),
    usuario: Dict[str, Any] = Depends(_usuario_atual),
):
    try:
        modpacks_service._obter_servidor_autorizado(server_id, usuario)
        resultados = modpacks_service.buscar_modrinth(q, versao_mc=versao_mc, loader=loader, limite=limite)
        return {"resultados": resultados}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Erro ao consultar Modrinth: {exc}")


@router.post("/instalar-modrinth")
async def instalar_modrinth(
    server_id: str,
    body: InstalarModrinthPayload,
    usuario: Dict[str, Any] = Depends(_usuario_atual),
):
    try:
        return modpacks_service.instalar_modpack_modrinth(
            usuario=usuario,
            server_id=server_id,
            projeto_id_ou_slug=body.projeto_id_ou_slug,
            versao_mc=body.versao_mc,
            loader=body.loader,
            limpar_mods_antigos=body.limpar_mods_antigos,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/montar-customizado")
async def montar_customizado(
    server_id: str,
    nome_modpack: str = Form(default="Modpack Customizado"),
    versao_mc: str = Form(default="26.2"),
    limpar_mods_antigos: bool = Form(default=False),
    jars_reaproveitados_json: str = Form(default="[]"),
    arquivos: List[UploadFile] = File(default=[]),
    usuario: Dict[str, Any] = Depends(_usuario_atual),
):
    try:
        try:
            reaproveitar = json.loads(jars_reaproveitados_json or "[]")
            if not isinstance(reaproveitar, list):
                reaproveitar = []
        except Exception:
            reaproveitar = []

        uploads_lidos: List[Dict[str, Any]] = []
        for arq in arquivos or []:
            if arq and arq.filename:
                uploads_lidos.append({
                    "filename": arq.filename,
                    "content": await arq.read(),
                })

        return modpacks_service.montar_modpack_customizado(
            usuario=usuario,
            server_id=server_id,
            nome_modpack=nome_modpack,
            versao_mc=versao_mc,
            arquivos_upload=uploads_lidos,
            jars_reaproveitados=[str(x) for x in reaproveitar],
            limpar_mods_antigos=limpar_mods_antigos,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/mods")
async def listar_mods(
    server_id: str,
    usuario: Dict[str, Any] = Depends(_usuario_atual),
):
    try:
        return modpacks_service.listar_mods_servidor(usuario, server_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.delete("/mods/{nome_arquivo}")
async def excluir_mod(
    server_id: str,
    nome_arquivo: str,
    usuario: Dict[str, Any] = Depends(_usuario_atual),
):
    try:
        return modpacks_service.remover_mod_servidor(usuario, server_id, nome_arquivo)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/jars-existentes")
async def jars_existentes(
    server_id: str,
    usuario: Dict[str, Any] = Depends(_usuario_atual),
):
    try:
        modpacks_service._obter_servidor_autorizado(server_id, usuario)
        return {
            "jars": modpacks_service.listar_jars_disponiveis_reaproveito(
                usuario, server_id
            )
        }
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
