from routers import modpacks, servidores
import asyncio
from pathlib import Path
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from routers import (
    arquivos,
    auditoria,
    auth,
    backups,
    chat,
    config_servidor,
    export_codigo,
    extras,
    jogadores,
    metricas,
    mods,
    servidor,
    ubuntu_admin,
)
from services.audit_service import middleware_auditoria_http
from services.auth_service import (
    extrair_token_request,
    obter_sessao_por_token,
    verificar_permissao_rota,
)
from services.metricas_service import ler_hardware_resumo
from services import gestor_recursos_service
from services.servidor_context import definir_servidor_atual, restaurar_servidor_atual
from services import servidores_service

app = FastAPI(title="Central do Servidor")
_tarefa_protecao_recursos: asyncio.Task | None = None
app.middleware("http")(middleware_auditoria_http)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def iniciar_servicos_segundo_plano():
    global _tarefa_protecao_recursos
    asyncio.create_task(extras.loop_agendador_tarefas())
    _tarefa_protecao_recursos = asyncio.create_task(
        gestor_recursos_service.loop_protecao_recursos()
    )


@app.on_event("shutdown")
async def encerrar_protecao_recursos():
    if _tarefa_protecao_recursos:
        _tarefa_protecao_recursos.cancel()
        try:
            await _tarefa_protecao_recursos
        except asyncio.CancelledError:
            pass


@app.middleware("http")
async def middleware_autenticacao(request: Request, call_next):
    path = request.url.path

    if path.startswith("/mapa-diorama/servidor/"):
        partes = path.split("/", 3)
        server_id = partes[3].split("/", 1)[0] if len(partes) > 3 else ""
        sessao = obter_sessao_por_token(request.cookies.get("mc_mapa_token"))
        if not server_id or not sessao:
            return JSONResponse(status_code=401, content={"detail": "Acesso ao mapa não autorizado."})
        try:
            servidor = servidores_service.obter_servidor_para_usuario(sessao, server_id)
        except KeyError:
            return JSONResponse(status_code=404, content={"detail": "Servidor selecionado não encontrado."})
        except PermissionError:
            return JSONResponse(status_code=403, content={"detail": "Você não tem acesso ao mapa deste servidor."})
        if "visao-geral" not in servidores_service.permissoes_servidor_para_usuario(servidor, sessao):
            return JSONResponse(status_code=403, content={"detail": "Você não tem permissão para visualizar o mapa deste servidor."})
        request.state.usuario = sessao
        return await call_next(request)

    if (
        path in ("/", "/mobile", "/mobile/")
        or path.startswith("/static")
        or (
            path.startswith("/mapa-diorama")
            and not path.startswith("/mapa-diorama/servidor/")
        )
        or path in ("/api/auth/estado", "/api/auth/login", "/api/auth/setup-inicial")
    ):
        return await call_next(request)

    if path.startswith("/api/"):
        token = extrair_token_request(request)
        sessao = obter_sessao_por_token(token)
        request.state.usuario = sessao
        if not sessao:
            return JSONResponse(status_code=401, content={"detail": "Sessão expirada ou não autenticada."})

        if not verificar_permissao_rota(path, sessao):
            return JSONResponse(
                status_code=403,
                content={"detail": "Seu perfil não tem permissão para acessar este recurso."},
            )

        server_id = (
            request.headers.get("X-Server-ID", "").strip()
            or request.query_params.get("server_id", "").strip()
        )
        rotas_minecraft_por_servidor = (
            "/api/servidor/",
            "/api/chat/",
            "/api/mods/",
            "/api/arquivos/",
            "/api/jogadores/",
            "/api/config-servidor/",
            "/api/backups",
            "/api/extras/modpack/",
            "/api/extras/tarefas",
            "/api/extras/mapa/",
        )
        if path.startswith(rotas_minecraft_por_servidor) and not server_id:
            return JSONResponse(
                status_code=409,
                content={"detail": "Selecione um servidor Minecraft antes de usar este recurso."},
            )
        if server_id and path.startswith("/api/") and not path.startswith(
            ("/api/auth/", "/api/servidores")
        ):
            try:
                servidor = servidores_service.obter_servidor_para_usuario(sessao, server_id)
            except KeyError:
                return JSONResponse(status_code=404, content={"detail": "Servidor selecionado não encontrado."})
            except PermissionError:
                return JSONResponse(status_code=403, content={"detail": "Você não tem acesso ao servidor selecionado."})

            eh_admin = sessao.get("role") == "admin"
            eh_dono = str(servidor.get("dono", "")) == str(sessao.get("username", ""))
            permissoes_servidor = set(
                servidores_service.permissoes_servidor_para_usuario(servidor, sessao)
            )
            rota_servidor_especifica = path.startswith(rotas_minecraft_por_servidor)
            permissao_requerida = servidores_service.permissao_requerida_para_rota(
                path, request.method
            )
            if not permissoes_servidor:
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Você não tem permissões concedidas para este servidor."},
                )
            if permissao_requerida == "__dono__" and not (eh_admin or eh_dono):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Apenas o dono do servidor ou administrador pode acessar este recurso."},
                )
            permissao_atendida = (
                bool(permissao_requerida & permissoes_servidor)
                if isinstance(permissao_requerida, set)
                else permissao_requerida in permissoes_servidor
            )
            if permissao_requerida and permissao_requerida != "__dono__" and not permissao_atendida:
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Seu usuário não tem permissão para esta ação neste servidor."},
                )
            if rota_servidor_especifica and permissao_requerida is None:
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Não há uma permissão definida para este recurso do servidor."},
                )
            token_contexto = definir_servidor_atual(servidor)
            try:
                return await call_next(request)
            finally:
                restaurar_servidor_atual(token_contexto)

    return await call_next(request)


for roteador in (
    auth.router,
    servidor.router,
    chat.router,
    mods.router,
    arquivos.router,
    jogadores.router,
    config_servidor.router,
    backups.router,
    ubuntu_admin.router,
    extras.router,
    auditoria.router,
    metricas.router,
    export_codigo.router,
):
    app.include_router(roteador)

PASTA_FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
app.mount("/static", StaticFiles(directory=PASTA_FRONTEND), name="static")


@app.websocket("/ws/monitor")
async def websocket_monitor(websocket: WebSocket):
    token = websocket.query_params.get("token")
    sessao = obter_sessao_por_token(token)
    if not sessao:
        await websocket.close(code=4401)
        return
    if (
        sessao.get("role") != "admin"
        and "servidor-ubuntu" not in sessao.get("permissoes_sistema", [])
    ):
        await websocket.close(code=4403)
        return

    await websocket.accept()
    try:
        while True:
            await websocket.send_json({
                "tipo": "hardware",
                "payload": ler_hardware_resumo(),
            })
            await asyncio.sleep(2)
    except (WebSocketDisconnect, Exception):
        pass


@app.get("/")
async def ler_index(request: Request):
    if request.query_params.get("desktop") != "1":
        ua = request.headers.get("user-agent", "").lower()
        if any(k in ua for k in ("android", "iphone", "ipad", "mobile")):
            return RedirectResponse(url="/mobile", status_code=302)
    return FileResponse(PASTA_FRONTEND / "index.html")


@app.get("/mobile")
@app.get("/mobile/")
async def ler_mobile():
    return FileResponse(PASTA_FRONTEND / "mobile.html")

app.include_router(servidores.router)
app.include_router(modpacks.router)
