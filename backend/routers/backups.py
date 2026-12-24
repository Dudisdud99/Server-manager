from fastapi import APIRouter
from fastapi.responses import FileResponse
from pydantic import BaseModel
from services.backups_service import (
    criar_backup,
    excluir_backup,
    listar_backups,
    resolver_caminho_backup,
    restaurar_backup,
)

router = APIRouter(prefix="/api/backups", tags=["Backups"])


class CriarBackupPayload(BaseModel):
    tipo: str = "completo"
    rotulo: str = ""


class RestaurarBackupPayload(BaseModel):
    nome_arquivo: str


@router.get("/")
async def get_backups():
    return listar_backups()


@router.post("/criar")
async def post_criar_backup(body: CriarBackupPayload):
    return criar_backup(tipo=body.tipo, rotulo=body.rotulo)


@router.post("/restaurar")
async def post_restaurar_backup(body: RestaurarBackupPayload):
    return restaurar_backup(nome_arquivo=body.nome_arquivo)


@router.get("/download/{nome_arquivo}")
async def get_download_backup(nome_arquivo: str):
    alvo = resolver_caminho_backup(nome_arquivo)
    return FileResponse(path=str(alvo), filename=alvo.name, media_type="application/gzip")


@router.delete("/{nome_arquivo}")
async def delete_backup(nome_arquivo: str):
    excluir_backup(nome_arquivo)
    return {"ok": True}
