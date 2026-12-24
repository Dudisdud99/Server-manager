from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from services.chat_service import (
    montar_payload_tellraw,
    obter_console_filtrado,
    obter_historico_chat_filtrado,
    registrar_mensagem_admin,
)
from services.crafty_client import CraftyClient

router = APIRouter(prefix="/api/chat", tags=["Chat"])
crafty = CraftyClient()


class MensagemChatPayload(BaseModel):
    mensagem: str
    remetente: str = "Admin"
    destinatario: str = ""


@router.get("/console")
async def obter_console_ao_vivo(nivel: str = "TODOS", busca: str = ""):
    return obter_console_filtrado(nivel=nivel, busca=busca, limite=300)


@router.get("/historico")
async def historico_chat(jogador: str = "__TODOS__", busca: str = ""):
    try:
        return obter_historico_chat_filtrado(jogador=jogador, busca=busca)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro ao ler chat: {e}")


@router.post("/enviar")
async def enviar_mensagem_chat(body: MensagemChatPayload):
    msg = body.mensagem.strip()
    if not msg:
        raise HTTPException(status_code=400, detail="Mensagem vazia.")

    remetente = (body.remetente or "Admin").strip()
    destinatario = (body.destinatario or "").strip()
    comando = montar_payload_tellraw(remetente, destinatario, msg)

    try:
        await crafty.enviar_comando(comando)
        registrar_mensagem_admin(remetente, destinatario, msg)
        return {"ok": True}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Erro ao enviar mensagem: {e}")
