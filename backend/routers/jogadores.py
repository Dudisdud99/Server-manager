from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import re
from services.nbt_reader import listar_jogadores, ler_detalhes_jogador
from services.crafty_client import CraftyClient

router = APIRouter(prefix="/api/jogadores", tags=["Jogadores"])
crafty = CraftyClient()


class AcaoJogadorPayload(BaseModel):
    nome: str
    acao: str


@router.get("/")
async def get_jogadores():
    try:
        return {"jogadores": listar_jogadores()}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro ao listar jogadores: {e}")


@router.get("/{uuid}")
async def get_detalhes_jogador(uuid: str):
    try:
        return ler_detalhes_jogador(uuid)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro ao ler NBT do jogador: {e}")


@router.post("/acao")
async def executar_acao_jogador(body: AcaoJogadorPayload):
    nome = body.nome.strip()
    if not re.fullmatch(r"[A-Za-z0-9_]{1,16}", nome):
        raise HTTPException(status_code=400, detail="Nome inválido.")
    if body.acao not in ("op", "deop", "kick", "kill", "ban"):
        raise HTTPException(status_code=400, detail="Ação não permitida.")

    try:
        comando = f"{body.acao} {nome}"
        await crafty.enviar_comando(comando)
        return {"ok": True, "comando": comando}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Erro ao executar comando: {e}")