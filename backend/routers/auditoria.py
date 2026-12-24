from fastapi import APIRouter, Depends, Request
from services.audit_service import limpar_eventos_auditoria, listar_eventos_auditoria
from services.auth_service import exigir_admin

router = APIRouter(prefix="/api/auditoria", tags=["Auditoria"])


@router.get("")
@router.get("/")
async def obter_auditoria(request: Request, _: dict = Depends(exigir_admin)):
    params = dict(request.query_params)
    try:
        resultado = listar_eventos_auditoria(**params)
    except TypeError:
        resultado = listar_eventos_auditoria()

    if isinstance(resultado, dict):
        return resultado
    return {"registros": resultado, "eventos": resultado, "total": len(resultado)}


@router.delete("")
@router.delete("/")
async def apagar_auditoria(_: dict = Depends(exigir_admin)):
    limpar_eventos_auditoria()
    return {"ok": True}
