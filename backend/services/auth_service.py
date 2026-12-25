import hashlib
import hmac
import json
import secrets
import time
from pathlib import Path
from fastapi import HTTPException, Request

ARQUIVO_USUARIOS = Path(__file__).resolve().parent.parent / "usuarios.json"

PERMISSOES_SISTEMA = [
    "minecraft",
    "servidor-ubuntu",
    "reiniciar-pc",
    "desligar-pc",
]

PERMISSOES_MINECRAFT_SERVIDOR = [
    "visao-geral",
    "controlar-servidor",
    "terminal",
    "chat",
    "inventarios",
    "gerenciar-jogadores",
    "mods",
    "arquivos",
    "config",
    "backups",
]

TODAS_PERMISSOES = PERMISSOES_SISTEMA

PERMS_MINECRAFT_LEGADAS = {
    "visao-geral",
    "terminal",
    "chat",
    "mods",
    "arquivos",
    "jogadores",
    "config",
    "backups",
}

PERMISSOES_SISTEMA_VALIDAS = set(PERMISSOES_SISTEMA)

SESSOES_ATIVAS: dict[str, dict] = {}
DURACAO_SESSAO_SEGUNDOS = 60 * 60 * 24 * 7


def gerar_hash_senha(senha: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), salt.encode("utf-8"), 260_000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verificar_senha(senha: str, hash_salvo: str) -> bool:
    try:
        algoritmo, salt, hex_esperado = hash_salvo.split("$", 2)
        if algoritmo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), salt.encode("utf-8"), 260_000)
        return hmac.compare_digest(dk.hex(), hex_esperado)
    except Exception:
        return False


def carregar_usuarios() -> dict[str, dict]:
    if not ARQUIVO_USUARIOS.exists():
        return {}
    try:
        dados = json.loads(ARQUIVO_USUARIOS.read_text(encoding="utf-8"))
        return dados if isinstance(dados, dict) else {}
    except Exception:
        return {}


def salvar_usuarios(usuarios: dict[str, dict]):
    ARQUIVO_USUARIOS.write_text(
        json.dumps(usuarios, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def obter_permissoes_sistema(usuario: dict) -> list[str]:
    if usuario.get("role") == "admin":
        return list(PERMISSOES_SISTEMA)

    novas_permissoes = usuario.get("permissoes_sistema")
    if isinstance(novas_permissoes, list):
        return [p for p in novas_permissoes if p in PERMISSOES_SISTEMA_VALIDAS]

    legadas = usuario.get("permissoes", [])
    if not isinstance(legadas, list):
        return []

    migradas = []
    if any(p in PERMS_MINECRAFT_LEGADAS for p in legadas):
        migradas.append("minecraft")
    if "servidor-ubuntu" in legadas:
        migradas.append("servidor-ubuntu")
    return migradas


def criar_sessao(username: str, dados_usuario: dict) -> str:
    token = secrets.token_urlsafe(32)
    role = dados_usuario.get("role", "operador")
    permissoes_sistema = obter_permissoes_sistema(dados_usuario)
    SESSOES_ATIVAS[token] = {
        "username": username,
        "role": role,
        "permissoes_sistema": permissoes_sistema,
        "criar_servidores": bool(dados_usuario.get("criar_servidores", True)),
        "max_servidores": dados_usuario.get("max_servidores", 2),
        "expira_em": time.time() + DURACAO_SESSAO_SEGUNDOS,
    }
    return token


def obter_sessao_por_token(token: str | None) -> dict | None:
    if not token:
        return None
    sessao = SESSOES_ATIVAS.get(token)
    if not sessao:
        return None
    if time.time() > sessao["expira_em"]:
        SESSOES_ATIVAS.pop(token, None)
        return None
    return sessao


def extrair_token_request(request: Request) -> str | None:
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        return auth[7:].strip()
    return request.query_params.get("token")


def exigir_sessao(request: Request) -> dict:
    sessao = obter_sessao_por_token(extrair_token_request(request))
    if not sessao:
        raise HTTPException(status_code=401, detail="Sessão expirada ou não autenticada.")
    return sessao


def exigir_admin(request: Request) -> dict:
    sessao = exigir_sessao(request)
    if sessao.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Acesso restrito a administradores.")
    return sessao


def invalidar_sessoes_usuario(username: str):
    tokens_remover = [t for t, s in SESSOES_ATIVAS.items() if s.get("username") == username]
    for t in tokens_remover:
        SESSOES_ATIVAS.pop(t, None)


def montar_navegacao_usuario(sessao: dict | None) -> dict | None:
    if not sessao:
        return None
    eh_admin = sessao.get("role") == "admin"
    perms = set(obter_permissoes_sistema(sessao))

    abas_mc = []
    if eh_admin or "minecraft" in perms:
        abas_mc = [
            "visao-geral",
            "terminal",
            "chat",
            "mods",
            "arquivos",
            "jogadores",
            "config",
            "backups",
            "mapa-diorama",
            "automacao",
        ]

    abas_ubuntu = []
    if eh_admin or "servidor-ubuntu" in perms:
        abas_ubuntu.extend([
            "ubuntu-arquivos",
            "ubuntu-terminal",
            "ubuntu-metricas",
            "ubuntu-recursos",
        ])
    if eh_admin:
        abas_ubuntu.extend(["ubuntu-codigo", "usuarios-sistema"])
    if eh_admin or perms & {"reiniciar-pc", "desligar-pc"}:
        abas_ubuntu.append("ubuntu-energia")

    ambientes = []
    if abas_mc:
        ambientes.append("minecraft")
    if abas_ubuntu:
        ambientes.append("ubuntu")

    return {
        "eh_admin": eh_admin,
        "ambientes": ambientes,
        "pode_minecraft": bool(abas_mc),
        "pode_ubuntu": bool(abas_ubuntu),
        "pode_gerenciar_usuarios": eh_admin,
        "permissoes_sistema": list(perms),
        "abas_minecraft": abas_mc,
        "abas_ubuntu": abas_ubuntu,
    }


def verificar_permissao_rota(path: str, sessao: dict) -> bool:
    if sessao.get("role") == "admin":
        return True

    perms = set(sessao.get("permissoes_sistema", []))

    if path == "/api/servidores" or path.startswith("/api/servidores/"):
        return "minecraft" in perms
    if path.startswith("/api/usuarios") or path.startswith("/api/auditoria") or path.startswith("/api/ubuntu/codigo"):
        return False
    if path == "/api/ubuntu/energia":
        return bool(perms & {"reiniciar-pc", "desligar-pc"})
    if path.startswith("/api/ubuntu"):
        return "servidor-ubuntu" in perms
    if path.startswith((
        "/api/servidor",
        "/api/chat",
        "/api/mods",
        "/api/arquivos",
        "/api/jogadores",
        "/api/config-servidor",
        "/api/backups",
        "/api/extras",
    )):
        return "minecraft" in perms

    return True


def verificar_token_ws(token: str | None) -> dict | None:
    return obter_sessao_por_token(token)


def normalizar_cota_usuario(usuario: dict) -> dict:
    """Garante permissao criar_servidores e limite max_servidores sem quebrar usuarios antigos."""
    if not isinstance(usuario, dict):
        return usuario
    role = str(usuario.get("role", usuario.get("perfil", "usuario"))).strip().lower()
    eh_admin = role == "admin" or bool(usuario.get("is_admin", False))

    perms = usuario.get("permissoes")
    if not isinstance(perms, dict):
        perms = {}

    if "criar_servidores" not in perms:
        perms["criar_servidores"] = True if eh_admin else bool(usuario.get("criar_servidores", True))

    if eh_admin:
        max_srv = None
    else:
        bruto = usuario.get("max_servidores", perms.get("max_servidores", 2))
        try:
            max_srv = int(bruto) if bruto is not None else 2
        except (TypeError, ValueError):
            max_srv = 2
        if max_srv < 0:
            max_srv = 0

    usuario["permissoes"] = perms
    usuario["max_servidores"] = max_srv
    return usuario
