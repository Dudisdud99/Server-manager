import json
import subprocess
from datetime import datetime
from pathlib import Path
from config import CRAFTY_SERVER_ID, obter_pasta_servidor_mc
from services.log_parser import obter_historico_e_jogadores
from services.servidor_context import obter_servidor_atual

ARQUIVO_HISTORICO_ADMIN = Path(__file__).resolve().parent.parent / "historico_chat_admin.json"

PALETA_AUTORES = ["#89b4fa", "#a6e3a1", "#cba6f7", "#fab387", "#94e2d5", "#f38ba8", "#89dceb"]


def _cor_autor(autor: str, eh_admin: bool = False) -> str:
    if eh_admin:
        return "#f9e2af"
    soma = sum(ord(c) for c in (autor or ""))
    return PALETA_AUTORES[soma % len(PALETA_AUTORES)]


def _id_servidor_atual() -> str:
    servidor = obter_servidor_atual()
    return str(servidor.get("id") or CRAFTY_SERVER_ID) if servidor else CRAFTY_SERVER_ID


def _carregar_historicos_admin() -> dict[str, list[dict]]:
    if not ARQUIVO_HISTORICO_ADMIN.exists():
        return {}
    try:
        dados = json.loads(ARQUIVO_HISTORICO_ADMIN.read_text(encoding="utf-8"))
        por_servidor = dados.get("por_servidor") if isinstance(dados, dict) else None
        if isinstance(por_servidor, dict):
            return {
                str(server_id): mensagens
                for server_id, mensagens in por_servidor.items()
                if isinstance(mensagens, list)
            }
        if isinstance(dados, list):
            return {CRAFTY_SERVER_ID: dados}
        if isinstance(dados, dict):
            historico_legado = [
                mensagem
                for mensagens in dados.values()
                if isinstance(mensagens, list)
                for mensagem in mensagens
            ]
            return {CRAFTY_SERVER_ID: historico_legado}
        return {}
    except Exception:
        return {}


def _ler_historico_admin() -> list[dict]:
    return _carregar_historicos_admin().get(_id_servidor_atual(), [])


def registrar_mensagem_admin(remetente: str, destinatario: str, mensagem: str):
    historicos = _carregar_historicos_admin()
    lista = historicos.setdefault(_id_servidor_atual(), [])
    agora = datetime.now()
    lista.append({
        "tipo": "chat",
        "timestamp": agora.strftime("%d/%m/%y %H:%M"),
        "chave_tempo": agora.strftime("%Y-%m-%d %H:%M:%S"),
        "ordem_linha": 999999,
        "autor": remetente,
        "destinatario": destinatario,
        "mensagem": mensagem,
        "eh_admin": True,
    })
    lista = lista[-500:]
    historicos[_id_servidor_atual()] = lista
    ARQUIVO_HISTORICO_ADMIN.write_text(
        json.dumps({"por_servidor": historicos}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def montar_payload_tellraw(remetente: str, destinatario: str, mensagem: str) -> str:
    if destinatario:
        alvo_cmd = destinatario
        payload_json = json.dumps([
            "",
            {"text": "[Privado] ", "color": "light_purple", "italic": True},
            {"text": "<", "color": "gray"},
            {"text": remetente, "color": "gold", "bold": True},
            {"text": "> ", "color": "gray"},
            {"text": mensagem, "color": "white"},
        ], ensure_ascii=False)
    else:
        alvo_cmd = "@a"
        payload_json = json.dumps([
            "",
            {"text": "<", "color": "gray"},
            {"text": remetente, "color": "gold", "bold": True},
            {"text": "> ", "color": "gray"},
            {"text": mensagem, "color": "white"},
        ], ensure_ascii=False)

    return f"tellraw {alvo_cmd} {payload_json}"


def obter_historico_chat_filtrado(jogador: str = "__TODOS__", busca: str = "") -> dict:
    eventos_logs, jogadores = obter_historico_e_jogadores()
    eventos_admin = _ler_historico_admin()

    vistas = set()
    combinados = []
    for idx_seq, m in enumerate(eventos_logs + eventos_admin):
        chave = (
            m.get("tipo", "chat"),
            m.get("timestamp", ""),
            m.get("autor", ""),
            m.get("destinatario", ""),
            m.get("mensagem", ""),
        )
        if chave in vistas:
            continue
        vistas.add(chave)
        item = dict(m)
        item["_seq"] = idx_seq
        combinados.append(item)

    combinados.sort(key=lambda x: (x.get("chave_tempo", ""), x.get("ordem_linha", 0), x["_seq"]))

    termo = busca.strip().lower()
    filtrados = []
    for m in combinados:
        tipo = m.get("tipo", "chat")
        if tipo == "reinicio":
            if jogador == "__TODOS__" and not termo:
                if not filtrados or filtrados[-1].get("tipo") != "reinicio":
                    filtrados.append(m)
            continue

        autor = m.get("autor", "")
        dest = m.get("destinatario", "")
        msg = m.get("mensagem", "")

        if jogador != "__TODOS__" and autor != jogador and dest != jogador:
            continue
        if termo and termo not in msg.lower() and termo not in autor.lower() and termo not in dest.lower():
            continue

        eh_admin = bool(m.get("eh_admin"))
        cor = "#cba6f7" if dest else _cor_autor(autor, eh_admin)
        borda = "#cba6f7" if dest else ("#f9e2af" if eh_admin else cor)
        fundo = "bg-purple-950/20" if dest else ("bg-amber-950/15" if eh_admin else "bg-slate-950/70")

        enriquecido = dict(m)
        enriquecido.pop("_seq", None)
        enriquecido["cor_autor"] = cor
        enriquecido["cor_borda"] = borda
        enriquecido["classe_fundo"] = fundo
        filtrados.append(enriquecido)

    while filtrados and filtrados[0].get("tipo") == "reinicio":
        filtrados.pop(0)
    while filtrados and filtrados[-1].get("tipo") == "reinicio":
        filtrados.pop()

    total_registros = sum(1 for item in filtrados if item.get("tipo") != "reinicio")
    return {
        "eventos": filtrados,
        "jogadores": jogadores,
        "total_registros": total_registros,
    }


def _classificar_linha_console(linha: str) -> str:
    if "/ERROR]" in linha or "Exception" in linha or "[Erro]" in linha:
        return "text-rose-400"
    if "/WARN]" in linha or "[Aviso]" in linha:
        return "text-amber-300"
    if "Done (" in linha or "joined the game" in linha:
        return "text-emerald-400"
    if "issued server command:" in linha:
        return "text-sky-300"
    return "text-slate-300"


def obter_console_filtrado(nivel: str = "TODOS", busca: str = "", limite: int = 300) -> dict:
    caminho_log = obter_pasta_servidor_mc() / "logs" / "latest.log"
    if not caminho_log.exists():
        linhas_brutas = ["[Aviso] Arquivo logs/latest.log ainda não foi criado pelo servidor."]
    else:
        try:
            linhas_brutas = caminho_log.read_text(encoding="utf-8", errors="ignore").splitlines()[-limite:]
        except PermissionError:
            res = subprocess.run(
                ["sudo", "-n", "tail", "-n", str(limite), str(caminho_log)],
                capture_output=True, text=True, check=False,
            )
            if res.returncode != 0:
                linhas_brutas = [f"[Erro] Sem permissão para ler latest.log: {res.stderr.strip()}"]
            else:
                linhas_brutas = res.stdout.splitlines()
        except Exception as e:
            linhas_brutas = [f"[Erro] Falha ao ler latest.log: {e}"]

    if nivel == "ERROR":
        linhas_brutas = [l for l in linhas_brutas if "/ERROR]" in l or "Exception" in l or "[Erro]" in l]
    elif nivel == "WARN_ERROR":
        linhas_brutas = [
            l for l in linhas_brutas
            if "/WARN]" in l or "/ERROR]" in l or "Exception" in l or "[Erro]" in l
        ]

    termo = busca.strip().lower()
    if termo:
        linhas_brutas = [l for l in linhas_brutas if termo in l.lower()]

    linhas_formatadas = [
        {"texto": l, "classe_cor": _classificar_linha_console(l)}
        for l in linhas_brutas
    ]
    return {"linhas": linhas_formatadas, "total": len(linhas_formatadas)}
