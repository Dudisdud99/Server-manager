from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from services.config_service import obter_configuracoes_servidor, salvar_configuracoes_servidor
from services.crafty_client import CraftyClient

router = APIRouter(prefix="/api/config-servidor", tags=["Configurações do Servidor"])
crafty = CraftyClient()


class SalvarPropertiesPayload(BaseModel):
    propriedades: dict[str, str] | None = None
    valores: dict[str, str] | None = None


class AlterarListaJogadorPayload(BaseModel):
    nome: str
    acao: str  # adicionar | remover


@router.get("/")
async def obter_configuracoes():
    return obter_configuracoes_servidor()


@router.post("/propriedades")
@router.post("/salvar")
async def salvar_configuracoes(body: SalvarPropertiesPayload):
    mapa = body.propriedades if body.propriedades is not None else (body.valores or {})
    salvar_configuracoes_servidor(mapa)
    return {"ok": True}


@router.post("/whitelist")
async def gerenciar_whitelist(body: AlterarListaJogadorPayload):
    nome = body.nome.strip()
    if not nome:
        raise HTTPException(status_code=400, detail="Nick inválido.")
    if body.acao == "adicionar":
        cmd = f"whitelist add {nome}"
    elif body.acao == "remover":
        cmd = f"whitelist remove {nome}"
    else:
        raise HTTPException(status_code=400, detail="Ação inválida.")

    try:
        await crafty.enviar_comando(cmd)
        return {"ok": True, "comando": cmd}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Erro ao executar comando no Crafty: {e}")


@router.post("/ops")
async def gerenciar_ops(body: AlterarListaJogadorPayload):
    nome = body.nome.strip()
    if not nome:
        raise HTTPException(status_code=400, detail="Nick inválido.")
    if body.acao == "adicionar":
        cmd = f"op {nome}"
    elif body.acao == "remover":
        cmd = f"deop {nome}"
    else:
        raise HTTPException(status_code=400, detail="Ação inválida.")

    try:
        await crafty.enviar_comando(cmd)
        return {"ok": True, "comando": cmd}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Erro ao executar comando no Crafty: {e}")
