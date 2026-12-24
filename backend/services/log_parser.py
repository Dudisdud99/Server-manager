import gzip
import json
import re
from datetime import datetime
from config import obter_pasta_servidor_mc

_PADRAO_HORA = re.compile(r"\[(\d{2}:\d{2}):(\d{2})\]")
_PADRAO_JOIN = re.compile(r"\b([A-Za-z0-9_]{2,20})\s+joined the game\b", re.IGNORECASE)
_PADRAO_JOIN_LEFT = re.compile(r"^([A-Za-z0-9_]{2,20})\s+(joined|left)\s+the game$", re.IGNORECASE)
_PADRAO_REINICIO = re.compile(r"Starting minecraft server version", re.IGNORECASE)
_PADRAO_CHAT_PLAYER = re.compile(
    r":\s+(?:\[[^\]]+\]\s*)*<(?P<autor>[A-Za-z0-9_]{2,20})>\s+(?P<mensagem>.+)$"
)
_PADRAO_SERVER_THREAD = re.compile(r"\[Server thread/INFO\]:\s+(?P<conteudo>.+)$")

_NAO_EH_MORTE = (
    "joined the game", "left the game", "lost connection",
    "has made the advancement", "has completed the challenge",
    "has reached the goal", "logged in with entity id",
    "moved wrongly", "moved too quickly", "issued server command",
    "is now", "was kicked",
)

_AUTORES_SISTEMA = {
    "server", "console", "rcon", "init", "main", "info", "warn",
    "error", "not secure", "chat", "global", "local", "system", "stdout", "stderr",
    "villager", "iron", "snow", "wolf", "cat", "horse", "donkey", "mule", "llama",
    "camel", "parrot", "fox", "axolotl", "allay", "warden", "zombie", "skeleton"
}


def _resolver_data_base(data_str: str) -> tuple[str, str]:
    if not data_str or data_str.lower() == "hoje":
        agora = datetime.now()
        return agora.strftime("%d/%m/%y"), agora.strftime("%Y-%m-%d")
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", data_str.strip())
    if m:
        ano, mes, dia = m.groups()
        return f"{dia}/{mes}/{ano[2:]}", f"{ano}-{mes}-{dia}"
    return data_str, "1970-01-01"


def _chave_ordenacao_arquivo_log(nome_arquivo: str) -> tuple:
    if nome_arquivo == "latest.log":
        return (1, "9999-99-99", 999999)
    m = re.match(r"^(\d{4}-\d{2}-\d{2})-(\d+)\.log(?:\.gz)?$", nome_arquivo)
    if m:
        return (0, m.group(1), int(m.group(2)))
    return (0, nome_arquivo, 0)


def _extrair_jogadores_de_logs(texto_bruto: str) -> set[str]:
    return {
        j for j in _PADRAO_JOIN.findall(texto_bruto)
        if j.lower() not in _AUTORES_SISTEMA
    }


def _extrair_eventos_arquivo(texto_bruto: str, data_prefixo: str, jogadores_conhecidos: set[str]) -> list[dict]:
    eventos = []
    data_curta, data_iso = _resolver_data_base(data_prefixo)

    nicks_validos = {
        j.lower(): j for j in jogadores_conhecidos
        if j.lower() not in _AUTORES_SISTEMA
    }
    for j in _PADRAO_JOIN.findall(texto_bruto):
        if j.lower() not in _AUTORES_SISTEMA:
            nicks_validos.setdefault(j.lower(), j)

    for idx_linha, linha in enumerate(texto_bruto.splitlines()):
        linha = linha.strip()
        if not linha:
            continue

        m_hora = _PADRAO_HORA.search(linha)
        if m_hora:
            hora_min = m_hora.group(1)
            hora_seg = f"{m_hora.group(1)}:{m_hora.group(2)}"
        else:
            hora_min = "--:--"
            hora_seg = "00:00:00"

        timestamp = f"{data_curta} {hora_min}".strip()
        chave_tempo = f"{data_iso} {hora_seg}"

        # 1. Separador de reinício
        if _PADRAO_REINICIO.search(linha):
            eventos.append({
                "tipo": "reinicio",
                "timestamp": timestamp,
                "chave_tempo": chave_tempo,
                "ordem_linha": idx_linha,
                "autor": "",
                "destinatario": "",
                "mensagem": f"Servidor iniciado ({timestamp})",
                "eh_admin": False,
            })
            continue

        # 2. Mensagem de chat de jogador: <Nick> Mensagem
        if "<" in linha and ">" in linha:
            m_chat = _PADRAO_CHAT_PLAYER.search(linha)
            if m_chat:
                autor = m_chat.group("autor").strip()
                mensagem = m_chat.group("mensagem").strip()
                if mensagem and autor.lower() not in _AUTORES_SISTEMA:
                    nicks_validos.setdefault(autor.lower(), autor)
                    eventos.append({
                        "tipo": "chat",
                        "timestamp": timestamp,
                        "chave_tempo": chave_tempo,
                        "ordem_linha": idx_linha,
                        "autor": autor,
                        "destinatario": "",
                        "mensagem": mensagem,
                        "eh_admin": False,
                    })
                    continue

        # 3. Entrada/Saída e Mortes de jogadores reais
        m_srv = _PADRAO_SERVER_THREAD.search(linha)
        if m_srv:
            conteudo = m_srv.group("conteudo").strip()
            if conteudo.startswith("[") or conteudo.startswith("<"):
                continue

            m_jl = _PADRAO_JOIN_LEFT.match(conteudo)
            if m_jl:
                nick = m_jl.group(1).strip()
                if nick.lower() not in _AUTORES_SISTEMA:
                    autor_real = nicks_validos.setdefault(nick.lower(), nick)
                    entrou = m_jl.group(2).lower() == "joined"
                    acao = "entrou no servidor" if entrou else "saiu do servidor"
                    eventos.append({
                        "tipo": "entrada" if entrou else "saida",
                        "timestamp": timestamp,
                        "chave_tempo": chave_tempo,
                        "ordem_linha": idx_linha,
                        "autor": autor_real,
                        "destinatario": "",
                        "mensagem": f"{autor_real} {acao}",
                        "eh_admin": False,
                    })
                continue

            partes = conteudo.split(" ", 1)
            if len(partes) == 2:
                primeiro_token, resto = partes[0].strip(), partes[1].strip()
                if any(ign in resto.lower() for ign in _NAO_EH_MORTE):
                    continue

                if primeiro_token.lower() in nicks_validos:
                    autor_real = nicks_validos[primeiro_token.lower()]
                    eventos.append({
                        "tipo": "morte",
                        "timestamp": timestamp,
                        "chave_tempo": chave_tempo,
                        "ordem_linha": idx_linha,
                        "autor": autor_real,
                        "destinatario": "",
                        "mensagem": f"{autor_real} {resto}",
                        "eh_admin": False,
                    })

    return eventos


def obter_historico_e_jogadores() -> tuple[list[dict], list[str]]:
    jogadores_conhecidos: set[str] = set()

    for arq_json in ("usercache.json", "ops.json", "whitelist.json"):
        caminho_json = obter_pasta_servidor_mc() / arq_json
        if caminho_json.exists():
            try:
                lista = json.loads(caminho_json.read_text(encoding="utf-8", errors="ignore"))
                for item in lista:
                    nome = item.get("name", "").strip()
                    if nome and nome.lower() not in _AUTORES_SISTEMA:
                        jogadores_conhecidos.add(nome)
            except Exception:
                pass

    pasta_logs = obter_pasta_servidor_mc() / "logs"
    if not pasta_logs.exists():
        return [], sorted(jogadores_conhecidos, key=lambda x: x.lower())

    arquivos = sorted(
        [p.name for p in pasta_logs.iterdir() if p.is_file() and (p.name.endswith(".log.gz") or p.name.endswith(".log"))],
        key=_chave_ordenacao_arquivo_log,
    )

    arquivos_lidos = []
    for nome in arquivos:
        caminho = pasta_logs / nome
        try:
            if nome.endswith(".gz"):
                with gzip.open(caminho, "rt", encoding="utf-8", errors="ignore") as f:
                    texto = f.read()
            else:
                texto = caminho.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue

        if nome == "latest.log":
            data_arq = datetime.fromtimestamp(caminho.stat().st_mtime).strftime("%Y-%m-%d")
        else:
            partes = nome.split("-")
            data_arq = "-".join(partes[:3]) if len(partes) >= 3 else partes[0]

        jogadores_conhecidos.update(_extrair_jogadores_de_logs(texto))
        arquivos_lidos.append((data_arq, texto))

    todos_eventos = []
    for data_arq, texto in arquivos_lidos:
        todos_eventos.extend(_extrair_eventos_arquivo(texto, data_arq, jogadores_conhecidos))

    return todos_eventos, sorted(jogadores_conhecidos, key=lambda x: x.lower())