from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from services.crafty_client import CraftyClient

router = APIRouter(prefix="/api/servidor", tags=["Servidor"])
crafty = CraftyClient()

ACOES_PERMITIDAS = {"start_server", "stop_server", "restart_server", "kill_server"}


class ComandoPayload(BaseModel):
    comando: str


@router.get("/status")
async def status_servidor():
    try:
        return await crafty.obter_status_servidor()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Erro ao comunicar com o Crafty: {e}")


@router.post("/acao/{acao}")
async def acao_servidor(acao: str):
    if acao not in ACOES_PERMITIDAS:
        raise HTTPException(status_code=400, detail="Ação inválida.")
    try:
        await crafty.executar_acao(acao)
        return {"ok": True, "acao": acao}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Falha ao executar {acao}: {e}")


@router.post("/comando")
async def enviar_comando(body: ComandoPayload):
    cmd = body.comando.strip()
    if not cmd:
        raise HTTPException(status_code=400, detail="Comando vazio.")
    try:
        await crafty.enviar_comando(cmd)
        return {"ok": True, "comando": cmd}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Falha ao enviar comando: {e}")