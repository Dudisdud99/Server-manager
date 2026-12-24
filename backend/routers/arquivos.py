from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from services.arquivos_service import (
    criar_pasta_mc,
    excluir_item_mc,
    ler_arquivo_mc,
    listar_diretorio_mc,
    resolver_caminho_seguro_mc,
    salvar_arquivo_mc,
    salvar_upload_mc,
)

router = APIRouter(prefix="/api/arquivos", tags=["Arquivos"])


class SalvarArquivoPayload(BaseModel):
    caminho: str
    conteudo: str


class NovaPastaPayload(BaseModel):
    caminho: str | None = None
    caminho_atual: str | None = None
    nome: str | None = None


@router.get("/listar")
async def listar_diretorio(caminho: str = ""):
    return listar_diretorio_mc(caminho)


@router.get("/ler")
async def ler_arquivo(caminho: str):
    return ler_arquivo_mc(caminho)


@router.post("/salvar")
async def salvar_arquivo(body: SalvarArquivoPayload):
    salvar_arquivo_mc(body.caminho, body.conteudo)
    return {"ok": True}


@router.get("/download")
async def baixar_arquivo(caminho: str):
    alvo = resolver_caminho_seguro_mc(caminho)
    if not alvo.exists() or alvo.is_dir():
        raise HTTPException(status_code=404, detail="Arquivo não encontrado.")
    return FileResponse(path=str(alvo), filename=alvo.name, media_type="application/octet-stream")


@router.post("/upload")
async def upload_arquivo(
    pasta: str = Form(""),
    caminho: str = Form(""),
    arquivo: UploadFile | None = File(None),
    arquivos: list[UploadFile] | None = File(None),
):
    destino = pasta or caminho
    lista = []
    if arquivo:
        lista.append(arquivo)
    if arquivos:
        lista.extend(arquivos)
    if not lista:
        raise HTTPException(status_code=400, detail="Nenhum arquivo enviado.")

    for item in lista:
        dados = await item.read()
        salvar_upload_mc(destino, item.filename or "arquivo", dados)
    return {"ok": True, "total": len(lista)}


@router.post("/criar-pasta")
async def criar_pasta(body: NovaPastaPayload):
    alvo = body.caminho
    if not alvo and body.nome:
        base = (body.caminho_atual or "").strip("/")
        alvo = f"{base}/{body.nome.strip()}" if base else body.nome.strip()
    if not alvo:
        raise HTTPException(status_code=400, detail="Caminho da nova pasta inválido.")
    criar_pasta_mc(alvo)
    return {"ok": True}


@router.delete("/excluir")
@router.delete("/remover")
async def excluir_item(caminho: str):
    excluir_item_mc(caminho)
    return {"ok": True}
