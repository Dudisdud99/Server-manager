import json
import re
import socket
import uuid
import asyncio
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from services.crafty_client import CraftyClient
from config import CRAFTY_SERVER_ID, CRAFTY_SERVERS_DIR, PASTA_SERVIDOR_MC
from services.auth_service import PERMISSOES_MINECRAFT_SERVIDOR

BASE_DIR = Path(__file__).resolve().parent.parent
ARQUIVO_SERVIDORES = BASE_DIR / "servidores_mc.json"
PASTA_SERVIDORES_MC = Path.home() / "servidores_mc"
MAX_SERVIDORES_ATIVOS = 2
PORTA_PADRAO_MC = 25565
_LOCK_CRIACAO_SERVIDOR = asyncio.Lock()
PERMISSOES_SERVIDOR_VALIDAS = set(PERMISSOES_MINECRAFT_SERVIDOR)


def _agora_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slug_nome(nome: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", nome.strip().lower()).strip("-")
    return slug[:32] or "servidor"


def _porta_livre_sistema(porta: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.2)
        return sock.connect_ex(("127.0.0.1", porta)) != 0


def carregar_servidores() -> List[Dict[str, Any]]:
    if not ARQUIVO_SERVIDORES.exists():
        ARQUIVO_SERVIDORES.write_text("[]", encoding="utf-8")
        return []
    try:
        dados = json.loads(ARQUIVO_SERVIDORES.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise RuntimeError("O registro de servidores Minecraft contém JSON inválido.") from exc
    if not isinstance(dados, list):
        raise RuntimeError("O registro de servidores Minecraft deve ser uma lista.")
    return dados


def salvar_servidores(servidores: List[Dict[str, Any]]) -> None:
    temporario = ARQUIVO_SERVIDORES.with_suffix(".tmp")
    temporario.write_text(
        json.dumps(servidores, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    temporario.replace(ARQUIVO_SERVIDORES)


def salvar_mapeamento_crafty(server_id: str, crafty_server_id: str) -> str:
    servidores = carregar_servidores()
    servidor = next((item for item in servidores if item.get("id") == server_id), None)
    if not servidor:
        raise KeyError("Servidor não encontrado no registro local.")
    mapeamento_atual = str(servidor.get("crafty_server_id") or "").strip()
    if mapeamento_atual and mapeamento_atual != crafty_server_id:
        raise RuntimeError("O ID do servidor Crafty foi alterado durante a resolução.")
    if not mapeamento_atual:
        servidor["crafty_server_id"] = crafty_server_id
        salvar_servidores(servidores)
    return crafty_server_id


def escolher_porta_livre(servidores: List[Dict[str, Any]], porta_preferida: Optional[int] = None) -> int:
    portas_usadas = {int(s.get("porta", 0)) for s in servidores if s.get("porta")}
    candidatos: List[int] = []
    if porta_preferida and 1024 <= int(porta_preferida) <= 65535:
        candidatos.append(int(porta_preferida))
    candidatos.append(PORTA_PADRAO_MC)
    for p in range(25566, 25666):
        candidatos.append(p)

    for porta in candidatos:
        if porta not in portas_usadas and _porta_livre_sistema(porta):
            return porta

    for porta in range(25666, 25766):
        if porta not in portas_usadas:
            return porta
    raise RuntimeError("Nenhuma porta livre disponível no intervalo de servidores MC.")


def _normalizar_permissoes_usuario(usuario: Dict[str, Any]) -> Dict[str, Any]:
    role = str(usuario.get("role", usuario.get("perfil", "usuario"))).lower()
    eh_admin = role == "admin" or bool(usuario.get("is_admin"))
    perms = usuario.get("permissoes")
    if isinstance(perms, dict):
        pode_criar = perms.get(
            "criar_servidores",
            usuario.get("criar_servidores", usuario.get("pode_criar_servidores", True)),
        )
        max_srv = usuario.get("max_servidores", perms.get("max_servidores"))
    else:
        pode_criar = usuario.get(
            "criar_servidores",
            usuario.get("pode_criar_servidores", True),
        )
        max_srv = usuario.get("max_servidores")

    if eh_admin:
        max_srv_normalizado: Optional[int] = None
    else:
        try:
            max_srv_normalizado = int(max_srv) if max_srv is not None else 2
        except (TypeError, ValueError):
            max_srv_normalizado = 2
        if max_srv_normalizado < 0:
            max_srv_normalizado = 0

    return {
        "eh_admin": eh_admin,
        "pode_criar": True if eh_admin else bool(pode_criar),
        "max_servidores": max_srv_normalizado,
    }


def listar_servidores_para_usuario(usuario: Dict[str, Any]) -> Dict[str, Any]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    info = _normalizar_permissoes_usuario(usuario)
    todos = carregar_servidores()
    if info["eh_admin"] and not any(
        str(s.get("crafty_server_id") or s.get("id")) == CRAFTY_SERVER_ID for s in todos
    ):
        legado = {
            "id": CRAFTY_SERVER_ID,
            "crafty_server_id": CRAFTY_SERVER_ID,
            "nome": "Servidor Minecraft principal",
            "dono": username,
            "criado_em": _agora_iso(),
            "visivel_comunidade": False,
            "ocultado_por_admin": False,
            "ativo": False,
            "porta": PORTA_PADRAO_MC,
            "versao_mc": "26.2",
            "loader": "fabric",
            "pasta": str(PASTA_SERVIDOR_MC),
            "modpack": {
                "origem": "nenhum",
                "nome_modpack": None,
                "versao_mc": "26.2",
                "slug_ou_arquivo": None,
            },
        }
        todos.append(legado)
        salvar_servidores(todos)

    meus_ids = {
        str(s.get("id"))
        for s in todos
        if str(s.get("dono", "")).strip() == username
    }
    ids_concedidos = {
        str(s.get("id"))
        for s in todos
        if username in _usuarios_minecraft(s)
        and isinstance(_usuarios_minecraft(s).get(username), list)
        and any(
            isinstance(permissao, str) and permissao in PERMISSOES_SERVIDOR_VALIDAS
            for permissao in _usuarios_minecraft(s).get(username, [])
        )
        and str(s.get("id")) not in meus_ids
    }
    ids_com_acl = {
        str(s.get("id"))
        for s in todos
        if username in _usuarios_minecraft(s)
    }
    meus = [
        _resumir_servidor(s, usuario)
        for s in todos
        if str(s.get("id")) in meus_ids
    ]
    autorizados = [
        _resumir_servidor(s, usuario)
        for s in todos
        if str(s.get("id")) in ids_concedidos
    ]

    comunidade = (
        [_resumir_servidor(s, usuario) for s in todos]
        if info["eh_admin"]
        else [
            _resumir_servidor(s, usuario)
            for s in todos
            if bool(s.get("visivel_comunidade", False)) and not bool(s.get("ocultado_por_admin", False))
            and str(s.get("id")) not in meus_ids | ids_com_acl
        ]
    )

    ativos = sum(1 for s in todos if bool(s.get("ativo", False)))

    return {
        "meus_servidores": meus,
        "servidores_autorizados": autorizados,
        "servidores_comunidade": comunidade,
        "eh_admin": info["eh_admin"],
        "cota": {
            "criados": len(meus),
            "max_servidores": info["max_servidores"],
            "pode_criar": info["pode_criar"],
            "ativos_globais": ativos,
            "max_ativos_globais": MAX_SERVIDORES_ATIVOS,
        },
    }


def _usuarios_minecraft(servidor: Dict[str, Any]) -> Dict[str, List[str]]:
    usuarios = servidor.get("usuarios_minecraft")
    return usuarios if isinstance(usuarios, dict) else {}


def permissoes_servidor_para_usuario(
    servidor: Dict[str, Any], usuario: Dict[str, Any]
) -> List[str]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    info = _normalizar_permissoes_usuario(usuario)
    if info["eh_admin"] or str(servidor.get("dono", "")).strip() == username:
        return sorted(PERMISSOES_SERVIDOR_VALIDAS)

    usuarios = _usuarios_minecraft(servidor)
    if username in usuarios:
        concedidas = usuarios[username]
        if not isinstance(concedidas, list):
            return []
        return sorted({p for p in concedidas if p in PERMISSOES_SERVIDOR_VALIDAS})

    eh_comunidade = bool(servidor.get("visivel_comunidade")) and not bool(
        servidor.get("ocultado_por_admin")
    )
    return ["visao-geral"] if eh_comunidade else []


def _resumir_servidor(
    servidor: Dict[str, Any], usuario: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    campos_publicos = (
        "id",
        "nome",
        "dono",
        "criado_em",
        "visivel_comunidade",
        "ocultado_por_admin",
        "ativo",
        "porta",
        "versao_mc",
        "loader",
        "modpack",
    )
    resumo = {campo: servidor[campo] for campo in campos_publicos if campo in servidor}
    resumo["rollback_disponivel"] = bool(servidor.get("rollback_instancia"))
    if usuario is not None:
        username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
        resumo["permissoes_usuario"] = permissoes_servidor_para_usuario(servidor, usuario)
        resumo["pode_gerenciar_usuarios"] = (
            usuario.get("role") == "admin"
            or str(servidor.get("dono", "")).strip() == username
        )
    return resumo


def obter_servidor_para_usuario(
    usuario: Dict[str, Any], server_id: str
) -> Dict[str, Any]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    info = _normalizar_permissoes_usuario(usuario)
    alvo = next((s for s in carregar_servidores() if s.get("id") == server_id), None)
    if not alvo:
        raise KeyError("Servidor não encontrado.")

    eh_dono = str(alvo.get("dono", "")).strip() == username
    if not permissoes_servidor_para_usuario(alvo, usuario):
        raise PermissionError("Você não tem acesso a este servidor.")
    return alvo


def obter_acessos_servidor(
    usuario: Dict[str, Any], server_id: str, usuarios_sistema: Dict[str, Dict[str, Any]]
) -> List[Dict[str, Any]]:
    servidor = obter_servidor_para_usuario(usuario, server_id)
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    if usuario.get("role") != "admin" and str(servidor.get("dono", "")).strip() != username:
        raise PermissionError("Apenas o dono do servidor ou administrador pode gerenciar acessos.")

    acessos = _usuarios_minecraft(servidor)
    return [
        {
            "username": nome,
            "role": usuarios_sistema.get(nome, {}).get("role", "operador"),
            "permissoes": sorted(
                permissao
                for permissao in permissoes
                if permissao in PERMISSOES_SERVIDOR_VALIDAS
            ),
            "acesso_minecraft": "minecraft" in usuarios_sistema.get(nome, {}).get(
                "permissoes_sistema", []
            ),
        }
        for nome, permissoes in sorted(acessos.items())
        if nome in usuarios_sistema
        if nome != str(servidor.get("dono", "")).strip()
        and usuarios_sistema.get(nome, {}).get("role") != "admin"
        and isinstance(permissoes, list)
        and any(p in PERMISSOES_SERVIDOR_VALIDAS for p in permissoes)
    ]


def obter_usuarios_disponiveis_para_acesso(
    usuario: Dict[str, Any],
    server_id: str,
    usuarios_sistema: Dict[str, Dict[str, Any]],
) -> List[Dict[str, str]]:
    servidor = obter_servidor_para_usuario(usuario, server_id)
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    if usuario.get("role") != "admin" and str(servidor.get("dono", "")).strip() != username:
        raise PermissionError("Apenas o dono do servidor ou administrador pode gerenciar acessos.")

    acessos = _usuarios_minecraft(servidor)
    return [
        {"username": nome}
        for nome, dados in sorted(usuarios_sistema.items())
        if nome != str(servidor.get("dono", "")).strip()
        and dados.get("role") != "admin"
        and "minecraft" in (dados.get("permissoes_sistema") or [])
        and not (
            isinstance(acessos.get(nome), list)
            and any(p in PERMISSOES_SERVIDOR_VALIDAS for p in acessos[nome])
        )
    ]


def atualizar_acesso_servidor(
    usuario: Dict[str, Any],
    server_id: str,
    username_alvo: str,
    permissoes: List[str],
    usuarios_sistema: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    servidor = obter_servidor_para_usuario(usuario, server_id)
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    if usuario.get("role") != "admin" and str(servidor.get("dono", "")).strip() != username:
        raise PermissionError("Apenas o dono do servidor ou administrador pode gerenciar acessos.")
    if username_alvo not in usuarios_sistema:
        raise KeyError("Usuário do sistema não encontrado.")
    if usuarios_sistema[username_alvo].get("role") == "admin":
        raise ValueError("Administradores já têm acesso total a todos os servidores.")
    if permissoes and "minecraft" not in usuarios_sistema[username_alvo].get(
        "permissoes_sistema", []
    ):
        raise ValueError("Conceda primeiro o acesso ao painel Minecraft nas permissões do sistema.")

    invalidas = sorted(set(permissoes) - PERMISSOES_SERVIDOR_VALIDAS)
    if invalidas:
        raise ValueError(f"Permissões de servidor inválidas: {', '.join(invalidas)}.")

    todos = carregar_servidores()
    alvo = next((s for s in todos if s.get("id") == server_id), None)
    if not alvo:
        raise KeyError("Servidor não encontrado.")
    acessos = _usuarios_minecraft(alvo)
    acessos[username_alvo] = sorted(set(permissoes))
    alvo["usuarios_minecraft"] = acessos
    salvar_servidores(todos)
    return _resumir_servidor(alvo, usuario)


def permissao_requerida_para_rota(path: str, method: str) -> Optional[str | set[str]]:
    if path == "/api/servidor/status":
        return "visao-geral"
    if path.startswith("/api/servidor/acao/"):
        return "controlar-servidor"
    if path == "/api/servidor/comando":
        return "terminal"
    if path == "/api/chat/console":
        return "terminal"
    if path.startswith("/api/chat"):
        return "chat"
    if path.startswith("/api/mods") or path.startswith("/api/extras/modpack"):
        return "mods"
    if path.startswith("/api/arquivos"):
        return "arquivos"
    if path.startswith("/api/jogadores/acao"):
        return "gerenciar-jogadores"
    if path == "/api/jogadores/":
        return {"inventarios", "gerenciar-jogadores"}
    if path.startswith("/api/jogadores/") and path.rstrip("/").count("/") >= 3:
        return "inventarios"
    if path.startswith("/api/jogadores"):
        return "gerenciar-jogadores"
    if path.startswith("/api/config-servidor"):
        return "config"
    if path.startswith("/api/backups"):
        return "backups"
    if path.startswith("/api/extras/mapa"):
        return "config" if method not in ("GET", "HEAD") else "visao-geral"
    if path.startswith("/api/extras/tarefas"):
        return "__dono__"
    return None


async def _criar_servidor(usuario: Dict[str, Any], payload: Dict[str, Any]) -> Dict[str, Any]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    if not username:
        raise PermissionError("Usuário não identificado.")

    info = _normalizar_permissoes_usuario(usuario)
    if not info["pode_criar"]:
        raise PermissionError("Seu usuário não tem permissão para criar servidores.")

    todos = carregar_servidores()
    servidores_do_dono = [s for s in todos if str(s.get("dono", "")).strip() == username]
    if info["max_servidores"] is not None and len(servidores_do_dono) >= info["max_servidores"]:
        raise ValueError(
            f"Limite de servidores atingido ({len(servidores_do_dono)}/{info['max_servidores']})."
        )

    nome = str(payload.get("nome", "")).strip()
    if not nome:
        raise ValueError("O nome do servidor é obrigatório.")

    versao_mc = str(payload.get("versao_mc", "")).strip()
    loader = str(payload.get("loader", "fabric")).strip().lower() or "fabric"
    if not versao_mc:
        raise ValueError("A versão do Minecraft é obrigatória.")
    if payload.get("aceitar_eula") is not True:
        raise ValueError("Aceite o EULA do Minecraft para criar o servidor.")
    if loader not in {"vanilla", "fabric", "neoforge"}:
        raise ValueError("Loader inválido.")
    visivel_comunidade = bool(payload.get("visivel_comunidade", False))
    porta_solicitada = payload.get("porta")

    curto_id = uuid.uuid4().hex[:8]
    server_id = f"{_slug_nome(nome)}-{curto_id}"
    porta = escolher_porta_livre(todos, porta_solicitada)
    craft_client = CraftyClient()
    dados_criacao = await craft_client.criar_servidor(
        nome, versao_mc, loader, porta, aceitar_eula=True
    )
    crafty_server_id = str(dados_criacao["new_server_id"])
    pasta_servidor = CRAFTY_SERVERS_DIR / crafty_server_id

    novo_servidor: Dict[str, Any] = {
        "id": server_id,
        "nome": nome,
        "dono": username,
        "criado_em": _agora_iso(),
        "visivel_comunidade": visivel_comunidade,
        "ocultado_por_admin": False,
        "ativo": False,
        "porta": porta,
        "versao_mc": versao_mc,
        "loader": loader,
        "crafty_server_id": crafty_server_id,
        "pasta": str(pasta_servidor),
        "modpack": {
            "origem": "nenhum",
            "nome_modpack": None,
            "versao_mc": versao_mc,
            "slug_ou_arquivo": None,
        },
    }

    todos.append(novo_servidor)
    salvar_servidores(todos)
    return novo_servidor


async def criar_servidor(usuario: Dict[str, Any], payload: Dict[str, Any]) -> Dict[str, Any]:
    async with _LOCK_CRIACAO_SERVIDOR:
        return await _criar_servidor(usuario, payload)


async def excluir_servidor(usuario: Dict[str, Any], server_id: str) -> Dict[str, Any]:
    async with _LOCK_CRIACAO_SERVIDOR:
        username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
        info = _normalizar_permissoes_usuario(usuario)
        servidores = carregar_servidores()
        servidor = next((item for item in servidores if item.get("id") == server_id), None)
        if not servidor:
            raise KeyError("Servidor não encontrado.")
        if not info["eh_admin"] and str(servidor.get("dono", "")).strip() != username:
            raise PermissionError("Apenas o dono do servidor ou administrador pode excluí-lo.")

        crafty_server_id = str(
            servidor.get("crafty_server_id") or servidor.get("id") or ""
        ).strip()
        if not crafty_server_id:
            raise RuntimeError("O registro não contém o ID da instância no Crafty.")

        cliente = CraftyClient()
        instancias = await cliente.listar_servidores()
        existe_no_crafty = any(
            str(instancia.get("server_id") or "") == crafty_server_id
            for instancia in instancias
        )
        if existe_no_crafty:
            await cliente.deletar_servidor(crafty_server_id)

        servidores = [item for item in servidores if item.get("id") != server_id]
        salvar_servidores(servidores)
        return {
            "ok": True,
            "crafty_excluido": existe_no_crafty,
            "nome": servidor.get("nome", server_id),
        }


def alternar_visibilidade_comunidade(
    usuario: Dict[str, Any], server_id: str, visivel_comunidade: bool
) -> Dict[str, Any]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    info = _normalizar_permissoes_usuario(usuario)
    todos = carregar_servidores()

    for srv in todos:
        if srv.get("id") == server_id:
            if not info["eh_admin"] and srv.get("dono") != username:
                raise PermissionError("Apenas o dono do servidor pode alterar a visibilidade na comunidade.")
            srv["visivel_comunidade"] = bool(visivel_comunidade)
            salvar_servidores(todos)
            return srv

    raise KeyError("Servidor não encontrado.")


def renomear_servidor(
    usuario: Dict[str, Any], server_id: str, nome: str
) -> Dict[str, Any]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    info = _normalizar_permissoes_usuario(usuario)
    nome_limpo = str(nome).strip()
    if not nome_limpo:
        raise ValueError("O nome do servidor é obrigatório.")
    if len(nome_limpo) > 80:
        raise ValueError("O nome do servidor deve ter no máximo 80 caracteres.")

    todos = carregar_servidores()
    for srv in todos:
        if srv.get("id") == server_id:
            if not info["eh_admin"] and str(srv.get("dono", "")).strip() != username:
                raise PermissionError("Apenas o dono do servidor ou administrador pode renomeá-lo.")
            srv["nome"] = nome_limpo
            salvar_servidores(todos)
            return srv

    raise KeyError("Servidor não encontrado.")


def moderar_visibilidade_admin(
    usuario: Dict[str, Any], server_id: str, ocultado_por_admin: bool
) -> Dict[str, Any]:
    info = _normalizar_permissoes_usuario(usuario)
    if not info["eh_admin"]:
        raise PermissionError("Apenas administradores podem ocultar ou exibir servidores da comunidade.")

    todos = carregar_servidores()
    for srv in todos:
        if srv.get("id") == server_id:
            srv["ocultado_por_admin"] = bool(ocultado_por_admin)
            salvar_servidores(todos)
            return srv

    raise KeyError("Servidor não encontrado.")


def atualizar_estado_ativo_servidor(
    usuario: Dict[str, Any], server_id: str, ativo: bool
) -> Dict[str, Any]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    info = _normalizar_permissoes_usuario(usuario)
    todos = carregar_servidores()

    alvo = None
    for srv in todos:
        if srv.get("id") == server_id:
            alvo = srv
            break

    if not alvo:
        raise KeyError("Servidor não encontrado.")

    eh_dono = str(alvo.get("dono", "")) == username
    if not (info["eh_admin"] or eh_dono):
        raise PermissionError("Apenas o dono do servidor ou administrador pode alterar seu estado.")

    if ativo and not bool(alvo.get("ativo", False)):
        ativos_atuais = sum(1 for s in todos if bool(s.get("ativo", False)) and s.get("id") != server_id)
        if ativos_atuais >= MAX_SERVIDORES_ATIVOS:
            raise ValueError(
                f"Limite de {MAX_SERVIDORES_ATIVOS} servidores ativos atingido. Pare um servidor antes de iniciar outro."
            )

    alvo["ativo"] = bool(ativo)
    salvar_servidores(todos)
    return alvo
