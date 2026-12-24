from datetime import datetime
from fastapi import APIRouter, Depends, Response
from services.auth_service import exigir_admin
from services.export_codigo_service import gerar_snapshot_codigo, listar_arquivos_projeto

router = APIRouter(prefix="/api/ubuntu/codigo", tags=["Exportação de Código"])


@router.get("/listar")
async def listar_codigo_projeto(pasta: str = "", _: dict = Depends(exigir_admin)):
    arquivos = listar_arquivos_projeto()
    if pasta:
        arquivos = [a for a in arquivos if a.get("caminho", "").startswith(pasta)]
    return {"arquivos": arquivos, "total": len(arquivos)}


@router.get("/snapshot")
async def obter_snapshot_texto(pasta: str = "", _: dict = Depends(exigir_admin)):
    conteudo, qtd = gerar_snapshot_codigo(filtro_pasta=pasta)
    return {"conteudo": conteudo, "total_arquivos": qtd}


@router.get("/baixar")
async def baixar_snapshot_arquivo(pasta: str = "", _: dict = Depends(exigir_admin)):
    conteudo, _ = gerar_snapshot_codigo(filtro_pasta=pasta)
    sufixo = f"_{pasta.strip('/').replace('/', '_')}" if pasta else "_completo"
    nome_arq = f"codigo_central_servidor{sufixo}_{datetime.now().strftime('%Y%m%d_%H%M')}.txt"
    return Response(
        content=conteudo.encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nome_arq}"'},
    )
