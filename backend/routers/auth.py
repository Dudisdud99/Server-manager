import re
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from services.auth_service import (
    SESSOES_ATIVAS,
    TODAS_PERMISSOES,
    carregar_usuarios,
    criar_sessao,
    exigir_admin,
    extrair_token_request,
    gerar_hash_senha,
    invalidar_sessoes_usuario,
    montar_navegacao_usuario,
    obter_sessao_por_token,
    obter_permissoes_sistema,
    salvar_usuarios,
    verificar_senha,
)

router = APIRouter(tags=["Autenticação e Usuários"])


class LoginPayload(BaseModel):
    username: str
    password: str


class CriarUsuarioPayload(BaseModel):
    criar_servidores: bool = True
    max_servidores: int = Field(default=2, ge=0)
    username: str
    password: str
    role: str = "operador"
    permissoes_sistema: list[str] | None = None
    permissoes: list[str] = Field(default_factory=list)


class AtualizarPermissoesPayload(BaseModel):
    criar_servidores: bool = True
    max_servidores: int = Field(default=2, ge=0)
    role: str = "operador"
    permissoes_sistema: list[str] | None = None
    permissoes: list[str] = Field(default_factory=list)


class AtualizarSenhaPayload(BaseModel):
    criar_servidores: bool = True
    max_servidores: int = 2
    nova_senha: str


def _validar_nome_usuario(username: str) -> str:
    nome = username.strip()
    if not re.match(r"^[A-Za-z0-9_.-]{3,24}$", nome):
        raise HTTPException(
            status_code=400,
            detail="Nome de usuário inválido (use 3 a 24 caracteres: letras, números, _, - ou .).",
        )
    return nome


@router.get("/api/auth/estado")
async def estado_autenticacao(request: Request):
    usuarios = carregar_usuarios()
    sessao = obter_sessao_por_token(extrair_token_request(request))
    return {
        "precisa_setup": len(usuarios) == 0,
        "autenticado": sessao is not None,
        "usuario": sessao,
        "navegacao": montar_navegacao_usuario(sessao),
    }


@router.post("/api/auth/setup-inicial")
async def setup_inicial(body: LoginPayload):
    usuarios = carregar_usuarios()
    if len(usuarios) > 0:
        raise HTTPException(status_code=409, detail="O administrador inicial já foi configurado.")

    username = _validar_nome_usuario(body.username)
    if len(body.password) < 4:
        raise HTTPException(status_code=400, detail="A senha deve ter pelo menos 4 caracteres.")

    dados_admin = {
        "password_hash": gerar_hash_senha(body.password),
        "role": "admin",
        "permissoes_sistema": TODAS_PERMISSOES,
    }
    usuarios[username] = dados_admin
    salvar_usuarios(usuarios)

    token = criar_sessao(username, dados_admin)
    sessao = obter_sessao_por_token(token)
    return {"ok": True, "token": token, "usuario": sessao, "navegacao": montar_navegacao_usuario(sessao)}


@router.post("/api/auth/login")
async def login(body: LoginPayload):
    usuarios = carregar_usuarios()
    username = body.username.strip()
    dados_user = usuarios.get(username)

    if not dados_user or not verificar_senha(body.password, dados_user.get("password_hash", "")):
        raise HTTPException(status_code=401, detail="Usuário ou senha incorretos.")

    token = criar_sessao(username, dados_user)
    sessao = obter_sessao_por_token(token)
    return {"ok": True, "token": token, "usuario": sessao, "navegacao": montar_navegacao_usuario(sessao)}


@router.post("/api/auth/logout")
async def logout(request: Request):
    token = extrair_token_request(request)
    if token:
        SESSOES_ATIVAS.pop(token, None)
    return {"ok": True}


@router.get("/api/usuarios")
@router.get("/api/usuarios/")
async def listar_usuarios(_: dict = Depends(exigir_admin)):
    usuarios = carregar_usuarios()
    lista = []
    for nome, info in usuarios.items():
        eh_admin = info.get("role") == "admin"
        perms = obter_permissoes_sistema(info)
        lista.append({
            "username": nome,
            "role": info.get("role", "operador"),
            "permissoes_sistema": perms,
            "acesso_minecraft": eh_admin or "minecraft" in perms,
            "acesso_ubuntu": eh_admin or ("servidor-ubuntu" in perms),
            "pode_reiniciar_pc": eh_admin or "reiniciar-pc" in perms,
            "pode_desligar_pc": eh_admin or "desligar-pc" in perms,
            "criar_servidores": bool(info.get("criar_servidores", True)),
            "max_servidores": info.get("max_servidores", 2),
        })
    return {"usuarios": lista, "permissoes_disponiveis": TODAS_PERMISSOES}


@router.post("/api/usuarios")
@router.post("/api/usuarios/")
async def criar_usuario(body: CriarUsuarioPayload, _: dict = Depends(exigir_admin)):
    username = _validar_nome_usuario(body.username)
    if len(body.password) < 4:
        raise HTTPException(status_code=400, detail="A senha deve ter no mínimo 4 caracteres.")
    if body.role not in ("admin", "operador"):
        raise HTTPException(status_code=400, detail="Perfil inválido.")

    usuarios = carregar_usuarios()
    if username in usuarios:
        raise HTTPException(status_code=409, detail="Este nome de usuário já existe.")

    dados_permissoes = {"role": body.role, "permissoes": body.permissoes}
    if body.permissoes_sistema is not None:
        dados_permissoes["permissoes_sistema"] = body.permissoes_sistema
    permissoes_validas = obter_permissoes_sistema(dados_permissoes)
    usuarios[username] = {
        "password_hash": gerar_hash_senha(body.password),
        "role": body.role,
        "permissoes_sistema": permissoes_validas,
        "criar_servidores": body.criar_servidores,
        "max_servidores": body.max_servidores,
    }
    salvar_usuarios(usuarios)
    return {"ok": True}


@router.put("/api/usuarios/{username}/permissoes")
async def atualizar_permissoes_usuario(
    username: str,
    body: AtualizarPermissoesPayload,
    sessao_admin: dict = Depends(exigir_admin),
):
    usuarios = carregar_usuarios()
    if username not in usuarios:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")
    if username == sessao_admin["username"] and body.role != "admin":
        raise HTTPException(status_code=400, detail="Você não pode remover seu próprio status de administrador.")

    role_novo = body.role if body.role in ("admin", "operador") else "operador"
    usuarios[username]["role"] = role_novo
    dados_permissoes = {"role": role_novo, "permissoes": body.permissoes}
    if body.permissoes_sistema is not None:
        dados_permissoes["permissoes_sistema"] = body.permissoes_sistema
    usuarios[username]["permissoes_sistema"] = obter_permissoes_sistema(dados_permissoes)
    usuarios[username].pop("permissoes", None)
    usuarios[username]["criar_servidores"] = body.criar_servidores
    usuarios[username]["max_servidores"] = body.max_servidores
    salvar_usuarios(usuarios)
    invalidar_sessoes_usuario(username)
    return {"ok": True}


@router.put("/api/usuarios/{username}/senha")
async def redefinir_senha_usuario(
    username: str,
    body: AtualizarSenhaPayload,
    _: dict = Depends(exigir_admin),
):
    usuarios = carregar_usuarios()
    if username not in usuarios:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")
    nova = body.nova_senha.strip()
    if len(nova) < 4:
        raise HTTPException(status_code=400, detail="A nova senha deve ter no mínimo 4 caracteres.")

    usuarios[username]["password_hash"] = gerar_hash_senha(nova)
    salvar_usuarios(usuarios)
    invalidar_sessoes_usuario(username)
    return {"ok": True}


@router.delete("/api/usuarios/{username}")
async def excluir_usuario(username: str, sessao_admin: dict = Depends(exigir_admin)):
    if username == sessao_admin["username"]:
        raise HTTPException(status_code=400, detail="Você não pode excluir a sua própria conta logada.")
    usuarios = carregar_usuarios()
    if username not in usuarios:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")

    del usuarios[username]
    salvar_usuarios(usuarios)
    invalidar_sessoes_usuario(username)
    return {"ok": True}
