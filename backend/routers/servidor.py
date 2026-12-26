from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from services import gestor_recursos_service
from services.crafty_client import CraftyClient
from services.servidor_context import obter_servidor_atual

router = APIRouter(prefix="/api/servidor", tags=["Servidor"])
crafty = CraftyClient()

ACOES_PERMITIDAS = {"start_server", "stop_server", "restart_server", "kill_server"}


class ComandoPayload(BaseModel):
    comando: str


@router.get("/status")
async def status_servidor():
    try:
        status = await crafty.obter_status_servidor()
        status["pronto_para_conexoes"] = (
            await crafty.servidor_pronto_para_conexoes()
            if status["online"]
            else False
        )
        return status
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Erro ao comunicar com o Crafty: {e}")


@router.post("/acao/{acao}")
async def acao_servidor(acao: str):
    if acao not in ACOES_PERMITIDAS:
        raise HTTPException(status_code=400, detail="Ação inválida.")
    try:
        servidor = obter_servidor_atual() or {}
        await gestor_recursos_service.executar_acao_segura(servidor, acao, crafty)
        return {"ok": True, "acao": acao}
    except gestor_recursos_service.LimiteRecursosError as e:
        raise HTTPException(status_code=409, detail=str(e))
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