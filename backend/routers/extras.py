from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from services.auth_service import exigir_admin, extrair_token_request
router = APIRouter(tags=["Mapa Diorama, Pacote de Mods e Agendador"])
from services import extras_service
from services.extras_service import UrlMapaPayload, TarefaAgendadaPayload

loop_agendador_tarefas = extras_service.loop_agendador_tarefas


@router.get("/api/extras/mapa/config")
async def obter_config_mapa(request: Request):
    resposta = JSONResponse(content=await extras_service.svc_obter_config_mapa())
    token = extrair_token_request(request)
    server_id = request.headers.get("X-Server-ID", "").strip()
    if token and server_id:
        resposta.set_cookie(
            key="mc_mapa_token",
            value=token,
            max_age=60 * 60 * 24 * 7,
            path=f"/mapa-diorama/servidor/{server_id}/",
            secure=request.url.scheme == "https",
            httponly=True,
            samesite="lax",
        )
    return resposta

@router.post("/api/extras/mapa/config")
async def salvar_config_mapa(body: UrlMapaPayload):
    return await extras_service.svc_salvar_config_mapa(body=body)

@router.api_route("/mapa-diorama/servidor/{server_id}/{caminho:path}", methods=["GET", "HEAD"])
async def proxy_mapa_diorama_servidor(
    server_id: str, caminho: str, request: Request
):
    return await extras_service.svc_proxy_mapa_diorama(
        caminho=caminho, request=request, server_id=server_id
    )

@router.api_route("/mapa-diorama/{caminho:path}", methods=["GET", "HEAD"])
async def proxy_mapa_diorama(caminho: str, request: Request):
    return await extras_service.svc_proxy_mapa_diorama(caminho=caminho, request=request)

@router.get("/api/extras/modpack/listar")
async def listar_mods_pacote():
    return await extras_service.svc_listar_mods_pacote()

@router.get("/api/extras/modpack/baixar")
async def baixar_modpack_zip(incluir_todos: bool = False):
    return await extras_service.svc_baixar_modpack_zip(incluir_todos=incluir_todos)

@router.get("/api/extras/tarefas")
async def listar_tarefas_agendadas():
    return await extras_service.svc_listar_tarefas_agendadas()

@router.post("/api/extras/tarefas")
async def adicionar_tarefa_agendada(body: TarefaAgendadaPayload, request: Request):
    return await extras_service.svc_adicionar_tarefa_agendada(body=body, request=request)

@router.post("/api/extras/tarefas/{tarefa_id}/alternar")
async def alternar_tarefa_agendada(tarefa_id: str, request: Request):
    return await extras_service.svc_alternar_tarefa_agendada(tarefa_id=tarefa_id, request=request)

@router.delete("/api/extras/tarefas/{tarefa_id}")
async def remover_tarefa_agendada(tarefa_id: str, request: Request):
    return await extras_service.svc_remover_tarefa_agendada(tarefa_id=tarefa_id, request=request)
