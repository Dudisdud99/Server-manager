from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from services.modrinth_service import (
    alternar_estado_mod_local,
    baixar_atualizacao_mod,
    listar_mods_locais,
    verificar_atualizacoes_modrinth,
)

router = APIRouter(prefix="/api/mods", tags=["Mods"])


class AtualizarModPayload(BaseModel):
    arquivo_atual: str
    url_download: str
    novo_nome_arquivo: str


@router.get("/")
async def get_mods(busca: str = ""):
    try:
        mods = listar_mods_locais(busca=busca)
        return {"mods": mods, "total": len(mods)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro ao ler pasta mods: {e}")


@router.get("/checar-updates")
async def checar_updates(mc_version: str = "26.2", busca: str = "", loader: str = "fabric"):
    try:
        return await verificar_atualizacoes_modrinth(
            mc_version=mc_version,
            busca=busca,
            loader=loader,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Erro na API do Modrinth: {e}")


@router.post("/alternar/{nome_arquivo}")
async def alternar_estado_mod(nome_arquivo: str):
    try:
        novo_nome = alternar_estado_mod_local(nome_arquivo)
        return {"ok": True, "novo_arquivo": novo_nome}
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro ao alternar mod: {e}")


@router.post("/atualizar")
async def atualizar_mod(body: AtualizarModPayload):
    try:
        novo = await baixar_atualizacao_mod(
            body.arquivo_atual, body.url_download, body.novo_nome_arquivo
        )
        return {"ok": True, "novo_arquivo": novo}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Falha ao atualizar mod: {e}")
