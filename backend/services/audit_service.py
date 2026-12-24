import json
from datetime import datetime
from pathlib import Path
from typing import Optional
from fastapi import Request

from services.auth_service import extrair_token_request, obter_sessao_por_token

PASTA_DADOS = Path(__file__).resolve().parent.parent / "data"
PASTA_DADOS.mkdir(parents=True, exist_ok=True)
ARQUIVO_AUDITORIA = PASTA_DADOS / "audit_log.json"
MAX_REGISTROS = 2000


def _ler_logs() -> list[dict]:
    if ARQUIVO_AUDITORIA.exists():
        try:
            dados = json.loads(ARQUIVO_AUDITORIA.read_text(encoding="utf-8"))
            if isinstance(dados, list):
                return dados
        except Exception:
            pass
    return []


def _salvar_logs(logs: list[dict]):
    ARQUIVO_AUDITORIA.write_text(
        json.dumps(logs[:MAX_REGISTROS], indent=2, ensure_ascii=False),
        encoding="utf-8",
    )


def registrar_evento_auditoria(
    usuario: str,
    categoria: str,
    acao: str,
    detalhes: str = "",
    ip: str = "",
    sucesso: bool = True,
):
    logs = _ler_logs()
    registro = {
        "id": f"ev_{int(datetime.now().timestamp() * 1000)}_{len(logs)}",
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "usuario": usuario or "sistema",
        "categoria": categoria,
        "acao": acao,
        "detalhes": detalhes,
        "ip": ip,
        "sucesso": sucesso,
    }
    logs.insert(0, registro)
    _salvar_logs(logs)


def listar_eventos_auditoria(
    usuario: str = "",
    categoria: str = "",
    busca: str = "",
    limite: int = 200,
) -> list[dict]:
    logs = _ler_logs()
    u_filtro = usuario.strip().lower()
    c_filtro = categoria.strip().lower()
    b_filtro = busca.strip().lower()

    filtrados = []
    for item in logs:
        if u_filtro and item.get("usuario", "").lower() != u_filtro:
            continue
        if c_filtro and item.get("categoria", "").lower() != c_filtro:
            continue
        if b_filtro:
            texto = f"{item.get('usuario','')} {item.get('acao','')} {item.get('detalhes','')} {item.get('ip','')}".lower()
            if b_filtro not in texto:
                continue
        filtrados.append(item)
        if len(filtrados) >= limite:
            break
    return filtrados


def limpar_eventos_auditoria():
    _salvar_logs([])


def _descrever_requisicao(metodo: str, path: str, body_dict: dict) -> Optional[tuple[str, str, str]]:
    if path == "/api/auth/login":
        return ("autenticacao", "Login no painel", f"Usuário informado: {body_dict.get('username', '?')}")
    if path == "/api/auth/logout":
        return ("autenticacao", "Logout encerrado", "")
    if path == "/api/auth/setup-inicial":
        return ("autenticacao", "Criação da conta Administrador inicial", f"Usuário: {body_dict.get('username', '?')}")

    if path.startswith("/api/usuarios"):
        alvo = path.replace("/api/usuarios", "").strip("/")
        if metodo == "POST" and not alvo:
            return ("usuarios", "Criou novo usuário", f"Usuário: {body_dict.get('username')} • Papel: {body_dict.get('role')}")
        if alvo.endswith("/permissoes"):
            nome = alvo.split("/")[0]
            permissoes = body_dict.get("permissoes_sistema", body_dict.get("permissoes", []))
            perms = ", ".join(permissoes) or "nenhuma"
            return ("usuarios", f"Alterou permissões de '{nome}'", f"Permissões: {perms}")
        if alvo.endswith("/senha"):
            nome = alvo.split("/")[0]
            return ("usuarios", f"Redefiniu senha de '{nome}'", "")
        if metodo == "DELETE" and alvo:
            return ("usuarios", f"Excluiu usuário '{alvo}'", "")

    if path.startswith("/api/servidor"):
        if "comando" in path:
            return ("minecraft", "Enviou comando no console MC", f"Comando: {body_dict.get('comando', '')}")
        if "chat" in path:
            return ("minecraft", "Enviou mensagem no chat MC", f"Mensagem: {body_dict.get('mensagem', '')}")
        acao = body_dict.get("acao") or path.split("/")[-1]
        return ("minecraft", f"Controle do servidor Minecraft ({acao})", "")

    if path.startswith("/api/mods"):
        det = body_dict.get("nome") or body_dict.get("project_id") or body_dict.get("arquivo") or path.split("/")[-1]
        return ("mods", f"Modificação de Mods ({metodo})", str(det))

    if path.startswith("/api/config"):
        return ("config", "Alterou configurações do server.properties", f"{len(body_dict)} propriedade(s) atualizada(s)")

    if path.startswith("/api/jogadores"):
        return ("jogadores", f"Ação em Jogadores ({path.split('/')[-1]})", json.dumps(body_dict, ensure_ascii=False)[:180])

    if path.startswith("/api/backups"):
        det = body_dict.get("arquivo") or body_dict.get("nome") or path.split("/")[-1]
        return ("backups", f"Operação de Backup ({metodo})", str(det))

    if path.startswith("/api/arquivos"):
        det = body_dict.get("caminho") or body_dict.get("destino") or path.split("/")[-1]
        return ("arquivos_mc", f"Arquivos Minecraft ({path.split('/')[-1]})", str(det))

    if path.startswith("/api/ubuntu"):
        if "energia" in path:
            return ("ubuntu", f"Comando de ENERGIA no Ubuntu: {body_dict.get('acao', '').upper()}", "")
        det = body_dict.get("caminho") or body_dict.get("destino") or body_dict.get("nome") or path.split("/")[-1]
        return ("ubuntu", f"Arquivos/Sistema Ubuntu ({path.split('/')[-1]})", str(det))

    if path.startswith("/api/extras"):
        if "mapa/config" in path:
            return ("config", "Alterou URL do Mapa Diorama", body_dict.get("url_diorama", ""))
        if "tarefas" in path:
            return ("automacao", f"Rotina agendada ({metodo})", body_dict.get("nome") or path.split("/")[-1])

    return None


async def middleware_auditoria_http(request: Request, call_next):
    metodo = request.method.upper()
    path = request.url.path

    if metodo not in ("POST", "PUT", "DELETE") or not path.startswith("/api/"):
        return await call_next(request)

    if path == "/api/auditoria":
        return await call_next(request)

    sessao = obter_sessao_por_token(extrair_token_request(request))
    usuario = sessao.get("username") if sessao else ""

    body_dict = {}
    ct = request.headers.get("content-type", "")
    if "application/json" in ct:
        raw = await request.body()
        if raw:
            try:
                parsed = json.loads(raw.decode("utf-8"))
                if isinstance(parsed, dict):
                    body_dict = parsed
            except Exception:
                pass

    resposta = await call_next(request)

    if not usuario and path in ("/api/auth/login", "/api/auth/setup-inicial"):
        usuario = str(body_dict.get("username", "desconhecido"))

    descricao = _descrever_requisicao(metodo, path, body_dict)
    if descricao:
        categoria, acao, detalhes = descricao
        ip_cliente = request.client.host if request.client else ""
        sucesso = resposta.status_code < 400
        if not sucesso and path == "/api/auth/login":
            acao = "Tentativa de login falhou"
        registrar_evento_auditoria(
            usuario=usuario or "anônimo",
            categoria=categoria,
            acao=acao,
            detalhes=detalhes,
            ip=ip_cliente,
            sucesso=sucesso,
        )

    return resposta
