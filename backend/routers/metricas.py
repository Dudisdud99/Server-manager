from fastapi import APIRouter, HTTPException, Request
from services.auth_service import extrair_token_request, obter_sessao_por_token
from services.metricas_service import coletar_metricas_ubuntu

router = APIRouter(prefix="/api/ubuntu/metricas", tags=["Métricas Ubuntu"])


@router.get("")
async def obter_metricas_servidor(request: Request):
    sessao = obter_sessao_por_token(extrair_token_request(request))
    if not sessao:
        raise HTTPException(status_code=401, detail="Não autenticado.")
    eh_admin = sessao.get("role") == "admin"
    perms = sessao.get("permissoes_sistema") or []
    if not eh_admin and "servidor-ubuntu" not in perms:
        raise HTTPException(status_code=403, detail="Sem permissão para visualizar métricas do Ubuntu.")
    return coletar_metricas_ubuntu()
