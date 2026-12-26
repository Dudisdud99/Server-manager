import asyncio
import json
import logging
import math
import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from services import servidores_service
from config import CRAFTY_SERVERS_DIR
from services.crafty_client import CraftyClient
from services.metricas_service import coletar_metricas_ubuntu
from services.servidor_context import definir_servidor_atual, restaurar_servidor_atual

LOGGER = logging.getLogger(__name__)
ARQUIVO_CONFIG = Path(__file__).resolve().parent.parent / "data" / "gestor_recursos.json"
INTERVALO_MONITORAMENTO_SEGUNDOS = 10
CPU_PADRAO_VANILLA_PERCENT = 15
CPU_PADRAO_MODS_PERCENT = 30
LIMITE_ESTIMATIVA_RAM_MB = 65536
_LOCK_INICIALIZACAO = asyncio.Lock()
_pending_shutdown: Optional[Dict[str, Any]] = None
_amostras_criticas = 0
_cooldown_servidores: Dict[str, float] = {}

CONFIG_PADRAO: Dict[str, Any] = {
    "protecao_ativa": False,
    "limite_cpu_percent": 90.0,
    "limite_ram_percent": 90.0,
    "limite_temperatura_c": 80.0,
    "reserva_ram_mb": 2048,
    "minutos_aviso": 1,
    "ram_vanilla_mb": 2048,
    "ram_mods_mb": 3072,
    "prioridades": {},
    "estimativas_ram_mb": {},
    "media_ram_mb": {},
    "amostras_ram": {},
    "ultima_amostra_em": 0.0,
}


class LimiteRecursosError(ValueError):
    pass


def carregar_config() -> Dict[str, Any]:
    if not ARQUIVO_CONFIG.exists():
        return json.loads(json.dumps(CONFIG_PADRAO))
    try:
        dados = json.loads(ARQUIVO_CONFIG.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise RuntimeError("A configuração de gerenciamento de recursos está inválida.") from exc
    if not isinstance(dados, dict):
        raise RuntimeError("A configuração de gerenciamento de recursos deve ser um objeto.")
    return {**json.loads(json.dumps(CONFIG_PADRAO)), **dados}


def salvar_config(config: Dict[str, Any]) -> None:
    ARQUIVO_CONFIG.parent.mkdir(parents=True, exist_ok=True)
    temporario = ARQUIVO_CONFIG.with_suffix(".tmp")
    temporario.write_text(
        json.dumps(config, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    temporario.replace(ARQUIVO_CONFIG)


def atualizar_config(alteracoes: Dict[str, Any]) -> Dict[str, Any]:
    config = carregar_config()
    campos = {
        "protecao_ativa": bool,
    }
    for campo, tipo in campos.items():
        if campo in alteracoes:
            if not isinstance(alteracoes[campo], tipo):
                raise ValueError(f"O campo {campo} deve ser booleano.")
            config[campo] = alteracoes[campo]

    limites = {
        "limite_cpu_percent": (10, 100),
        "limite_ram_percent": (10, 100),
        "limite_temperatura_c": (40, 110),
        "reserva_ram_mb": (256, 65536),
        "minutos_aviso": (1, 30),
        "ram_vanilla_mb": (512, 65536),
        "ram_mods_mb": (512, 65536),
    }
    for campo, (minimo, maximo) in limites.items():
        if campo not in alteracoes:
            continue
        try:
            valor = float(alteracoes[campo])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"O campo {campo} deve ser numérico.") from exc
        if not minimo <= valor <= maximo:
            raise ValueError(f"O campo {campo} deve estar entre {minimo} e {maximo}.")
        config[campo] = int(valor) if campo in {"reserva_ram_mb", "minutos_aviso", "ram_vanilla_mb", "ram_mods_mb"} else valor

    for campo, minimo, maximo in (
        ("prioridades", 1, 5),
        ("estimativas_ram_mb", 0, 65536),
    ):
        if campo not in alteracoes:
            continue
        valores = alteracoes[campo]
        if not isinstance(valores, dict):
            raise ValueError(f"O campo {campo} deve ser um objeto.")
        atualizados = {}
        for server_id, valor in valores.items():
            try:
                numero = int(valor)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Valor inválido para o servidor {server_id}.") from exc
            if not minimo <= numero <= maximo:
                raise ValueError(f"Valor para {server_id} deve estar entre {minimo} e {maximo}.")
            atualizados[str(server_id)] = numero
        config[campo] = atualizados

    salvar_config(config)
    return config


def _ler_memoria_mb(valor: Any) -> float:
    if isinstance(valor, (int, float)):
        return max(0.0, float(valor)) / (1024 * 1024)
    texto = str(valor or "").strip().replace(",", ".")
    match = re.search(r"(\d+(?:\.\d+)?)\s*(B|KB|KIB|MB|MIB|GB|GIB)?", texto, re.IGNORECASE)
    if not match:
        return 0.0
    numero = float(match.group(1))
    unidade = (match.group(2) or "MB").upper()
    fatores = {
        "B": 1 / (1024 * 1024),
        "KB": 1 / 1024,
        "KIB": 1 / 1024,
        "MB": 1,
        "MIB": 1,
        "GB": 1024,
        "GIB": 1024,
    }
    if not match.group(2):
        return numero / (1024 * 1024)
    return numero * fatores[unidade]


def _ler_media_ram_mb(config: Dict[str, Any], server_id: str) -> float:
    try:
        media = float(config.get("media_ram_mb", {}).get(server_id, 0) or 0)
    except (TypeError, ValueError):
        return 0.0
    return media if 0 < media <= LIMITE_ESTIMATIVA_RAM_MB else 0.0


def _quantidade_jogadores(status: Dict[str, Any]) -> int:
    online = status.get("jogadores_online", 0)
    if isinstance(online, list):
        return len(online)
    try:
        return max(0, int(online or 0))
    except (TypeError, ValueError):
        return 0


def _obter_mods_instalados(servidor: Dict[str, Any]) -> int:
    identificador = str(servidor.get("crafty_server_id") or servidor.get("id") or "")
    pasta = Path(str(servidor.get("pasta") or CRAFTY_SERVERS_DIR / identificador))
    pasta_mods = pasta / "mods"
    if pasta_mods.is_dir():
        return sum(
            1 for arquivo in pasta_mods.glob("*.jar")
            if arquivo.is_file()
        )
    modpack = servidor.get("modpack")
    if isinstance(modpack, dict):
        try:
            return max(0, int(modpack.get("total_mods") or 0))
        except (TypeError, ValueError):
            return 0
    return 0


def _juntar_instancias(
    itens_crafty: List[Dict[str, Any]],
    locais: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    instancias = []
    vistos = set()
    locais_associados = set()
    ids_rollback = {
        str(anterior.get("crafty_server_id") or "")
        for servidor in locais
        if isinstance((anterior := servidor.get("rollback_instancia")), dict)
        and anterior.get("crafty_server_id")
    }
    for item in itens_crafty:
        crafty_id = str(item.get("server_id") or "").strip()
        if not crafty_id or crafty_id in vistos or crafty_id in ids_rollback:
            continue
        vistos.add(crafty_id)
        nome_crafty = str(item.get("server_name") or item.get("name") or "").strip().casefold()
        local = next(
            (
                servidor for servidor in locais
                if str(servidor.get("crafty_server_id") or servidor.get("id") or "") == crafty_id
            ),
            {},
        )
        if not local and nome_crafty:
            correspondencias = [
                servidor for servidor in locais
                if not str(servidor.get("crafty_server_id") or "").strip()
                and str(servidor.get("nome") or "").strip().casefold() == nome_crafty
            ]
            if len(correspondencias) == 1:
                local = correspondencias[0]
        id_local = str(local.get("id") or "")
        if id_local:
            locais_associados.add(id_local)
        pasta = local.get("pasta") or str(CRAFTY_SERVERS_DIR / crafty_id)
        instancias.append({
            **local,
            "id": str(local.get("id") or crafty_id),
            "crafty_server_id": crafty_id,
            "nome": str(local.get("nome") or item.get("server_name") or item.get("name") or crafty_id),
            "versao_mc": str(local.get("versao_mc") or item.get("version") or ""),
            "loader": str(local.get("loader") or ""),
            "pasta": str(pasta),
        })
    for local in locais:
        crafty_id = str(local.get("crafty_server_id") or "").strip()
        chave = crafty_id or str(local.get("id") or "")
        id_local = str(local.get("id") or "")
        if chave and chave not in vistos and id_local not in locais_associados:
            vistos.add(chave)
            instancias.append({
                **local,
                "id": str(local.get("id") or chave),
                "crafty_server_id": crafty_id or chave,
                "nome": str(local.get("nome") or chave),
                "pasta": str(local.get("pasta") or CRAFTY_SERVERS_DIR / chave),
            })
    return instancias


async def _listar_instancias() -> List[Dict[str, Any]]:
    cliente = CraftyClient()
    crafty = await cliente.listar_servidores()
    return _juntar_instancias(crafty, servidores_service.carregar_servidores())


async def _obter_status_instancia(
    cliente: CraftyClient,
    servidor: Dict[str, Any],
) -> Dict[str, Any]:
    contexto = definir_servidor_atual(servidor)
    try:
        return await cliente.obter_status_servidor()
    finally:
        restaurar_servidor_atual(contexto)


def _montar_resumo_servidor(
    servidor: Dict[str, Any],
    status: Dict[str, Any],
    config: Dict[str, Any],
) -> Dict[str, Any]:
    server_id = str(servidor.get("id") or servidor.get("crafty_server_id") or "")
    online = bool(status.get("online"))
    memoria_atual = _ler_memoria_mb(status.get("mem"))
    memoria_media = _ler_media_ram_mb(config, server_id)
    override = int(config.get("estimativas_ram_mb", {}).get(server_id, 0) or 0)
    mods = _obter_mods_instalados(servidor)
    modded = mods > 0
    estimativa_padrao = int(
        config["ram_mods_mb"] if modded else config["ram_vanilla_mb"]
    )
    if override:
        memoria_estimativa = override
        fonte = "configurada"
    elif online and memoria_atual > 0:
        memoria_estimativa = max(
            estimativa_padrao,
            round(memoria_atual * 1.35),
            round(memoria_media * 1.2),
        )
        fonte = "uso atual com margem"
    elif memoria_media > 0:
        memoria_estimativa = max(estimativa_padrao, round(memoria_media * 1.35))
        fonte = "histórico observado"
    else:
        memoria_estimativa = estimativa_padrao
        fonte = "padrão com mods" if modded else "padrão vanilla"

    cpu_atual = status.get("cpu", 0)
    try:
        cpu_atual = round(float(cpu_atual or 0), 1)
    except (TypeError, ValueError):
        correspondencia = re.search(r"\d+(?:[.,]\d+)?", str(cpu_atual))
        cpu_atual = round(float(correspondencia.group(0).replace(",", ".")), 1) if correspondencia else 0.0
    cpu_estimado = CPU_PADRAO_MODS_PERCENT if modded else CPU_PADRAO_VANILLA_PERCENT
    if online:
        cpu_estimado = max(cpu_estimado, round(cpu_atual * 1.35))
    return {
        "id": server_id,
        "crafty_server_id": str(servidor.get("crafty_server_id") or ""),
        "nome": servidor.get("nome") or server_id,
        "online": online,
        "cpu_percent": cpu_atual,
        "cpu_estimado_percent": cpu_estimado,
        "memoria_atual_mb": round(memoria_atual),
        "memoria_estimada_mb": memoria_estimativa,
        "origem_estimativa": fonte,
        "jogadores_online": _quantidade_jogadores(status),
        "jogadores_max": status.get("jogadores_max", 0),
        "versao": status.get("versao") or servidor.get("versao_mc") or "",
        "loader": servidor.get("loader") or "",
        "modded": modded,
        "mods_instalados": mods,
        "prioridade": int(config.get("prioridades", {}).get(server_id, 3)),
    }


def _registrar_observacoes_memoria(
    config: Dict[str, Any],
    servidores: List[Dict[str, Any]],
) -> None:
    agora = time.time()
    if agora - float(config.get("ultima_amostra_em", 0) or 0) < 30:
        return
    medias = dict(config.get("media_ram_mb", {}))
    amostras = dict(config.get("amostras_ram", {}))
    for servidor in servidores:
        if not servidor["online"] or servidor["memoria_atual_mb"] <= 0:
            continue
        server_id = servidor["id"]
        atual = float(servidor["memoria_atual_mb"])
        anterior = _ler_media_ram_mb(config, server_id)
        medias[server_id] = round(atual if anterior <= 0 else anterior * 0.75 + atual * 0.25)
        amostras[server_id] = int(amostras.get(server_id, 0) or 0) + 1
    config["media_ram_mb"] = medias
    config["amostras_ram"] = amostras
    config["ultima_amostra_em"] = agora
    salvar_config(config)


async def obter_metricas_servidores() -> Dict[str, Any]:
    config = carregar_config()
    instancias = await _listar_instancias()
    cliente = CraftyClient()
    resumos = []
    for servidor in instancias:
        status = await _obter_status_instancia(cliente, servidor)
        resumos.append(_montar_resumo_servidor(servidor, status, config))
    _registrar_observacoes_memoria(config, resumos)

    hardware = coletar_metricas_ubuntu()
    ram_disponivel = hardware["memoria"]["disponivel_mb"]
    ram_utilizavel = max(0, ram_disponivel - int(config["reserva_ram_mb"]))
    cpu_disponivel = max(0.0, float(config["limite_cpu_percent"]) - hardware["cpu"]["total_percent"])
    vanilla_ram = int(config["ram_vanilla_mb"])
    modded_ram = int(config["ram_mods_mb"])
    vanilla_cpu = CPU_PADRAO_VANILLA_PERCENT
    modded_cpu = CPU_PADRAO_MODS_PERCENT
    ativos = sum(1 for servidor in resumos if servidor["online"])
    servidores_online = [servidor for servidor in resumos if servidor["online"]]
    capacidade = {
        "servidores_online": ativos,
        "memoria_atual_mc_mb": sum(s["memoria_atual_mb"] for s in servidores_online),
        "memoria_estimada_mc_mb": sum(s["memoria_estimada_mb"] for s in servidores_online),
        "ram_disponivel_mb": ram_disponivel,
        "ram_reservada_mb": int(config["reserva_ram_mb"]),
        "novos_vanilla_estimados": min(
            math.floor(ram_utilizavel / vanilla_ram),
            math.floor(cpu_disponivel / vanilla_cpu),
        ),
        "novos_com_mods_estimados": min(
            math.floor(ram_utilizavel / modded_ram),
            math.floor(cpu_disponivel / modded_cpu),
        ),
        "cpu_atual_percent": hardware["cpu"]["total_percent"],
        "ram_atual_percent": hardware["memoria"]["percent"],
        "temperatura_max_c": max(
            (sensor["atual"] for sensor in hardware["temperaturas"]),
            default=None,
        ),
        "estimativa_aproximada": True,
    }
    return {
        "servidores": resumos,
        "capacidade": capacidade,
        "protecao_ativa": bool(config["protecao_ativa"]),
    }


async def obter_config_com_servidores() -> Dict[str, Any]:
    config = carregar_config()
    instancias = await _listar_instancias()
    servidores = []
    for servidor in instancias:
        server_id = str(servidor.get("id") or "")
        servidores.append({
            "id": server_id,
            "nome": servidor.get("nome") or server_id,
            "versao_mc": servidor.get("versao_mc") or "",
            "loader": servidor.get("loader") or "",
            "mods_instalados": _obter_mods_instalados(servidor),
            "prioridade": int(config.get("prioridades", {}).get(server_id, 3)),
            "estimativa_ram_mb": int(config.get("estimativas_ram_mb", {}).get(server_id, 0) or 0),
            "media_ram_mb": round(_ler_media_ram_mb(config, server_id)),
        })
    campos_publicos = {
        chave: valor for chave, valor in config.items()
        if chave not in {"media_ram_mb", "amostras_ram", "ultima_amostra_em"}
    }
    return {"config": campos_publicos, "servidores": servidores}


async def _coletar_estado_recursos() -> tuple[Dict[str, Any], List[Dict[str, Any]]]:
    hardware = coletar_metricas_ubuntu()
    instancias = await _listar_instancias()
    cliente = CraftyClient()
    resumos = []
    config = carregar_config()
    for servidor in instancias:
        status = await _obter_status_instancia(cliente, servidor)
        resumos.append(_montar_resumo_servidor(servidor, status, config))
    return hardware, resumos


def _motivos_limite(hardware: Dict[str, Any], config: Dict[str, Any]) -> List[str]:
    motivos = []
    cpu = float(hardware["cpu"]["total_percent"])
    ram = float(hardware["memoria"]["percent"])
    if cpu >= float(config["limite_cpu_percent"]):
        motivos.append(f"CPU em {cpu}% (limite {config['limite_cpu_percent']}%)")
    if ram >= float(config["limite_ram_percent"]):
        motivos.append(f"RAM em {ram}% (limite {config['limite_ram_percent']}%)")
    temperaturas = [sensor["atual"] for sensor in hardware.get("temperaturas", [])]
    temperatura = max(temperaturas, default=None)
    if temperatura is not None and temperatura >= float(config["limite_temperatura_c"]):
        motivos.append(
            f"temperatura em {temperatura} °C (limite {config['limite_temperatura_c']} °C)"
        )
    if hardware["memoria"]["disponivel_mb"] <= int(config["reserva_ram_mb"]):
        motivos.append(
            f"RAM disponível abaixo da reserva de {config['reserva_ram_mb']} MB"
        )
    return motivos


def _selecionar_servidor_para_parar(
    servidores: List[Dict[str, Any]],
    cooldown: Dict[str, float],
) -> Optional[Dict[str, Any]]:
    agora = time.time()
    candidatos = [
        servidor for servidor in servidores
        if servidor["online"] and cooldown.get(servidor["id"], 0) <= agora
    ]
    if not candidatos:
        return None
    return sorted(
        candidatos,
        key=lambda servidor: (-servidor["prioridade"], servidor["jogadores_online"]),
    )[0]


async def _enviar_aviso(
    servidor: Dict[str, Any],
    mensagem: str,
) -> None:
    if not servidor.get("crafty_server_id"):
        raise RuntimeError("Não foi possível avisar os jogadores sem o ID Crafty do servidor.")
    contexto = definir_servidor_atual(servidor)
    try:
        await CraftyClient().enviar_comando(f"say §c[Painel] {mensagem}")
    finally:
        restaurar_servidor_atual(contexto)


async def _parar_instancia(
    servidor: Dict[str, Any],
    status: Dict[str, Any],
    aviso_manual: bool = False,
) -> None:
    cliente = CraftyClient()
    contexto = definir_servidor_atual(servidor)
    try:
        if not status.get("online"):
            return
        jogadores = _quantidade_jogadores(status)
        if aviso_manual and jogadores:
            await cliente.enviar_comando(
                "say §e[Painel] Parada solicitada pelo administrador. O servidor será desligado em 10 segundos."
            )
            await asyncio.sleep(10)
        await cliente.enviar_comando("save-all")
        await asyncio.sleep(1.5)
        await cliente.executar_acao("stop_server")
        for _ in range(30):
            await asyncio.sleep(1)
            status_atual = await cliente.obter_status_servidor()
            if not status_atual.get("online"):
                return
        raise TimeoutError(
            f"O servidor Minecraft '{servidor.get('nome') or servidor.get('id')}' não parou a tempo."
        )
    finally:
        restaurar_servidor_atual(contexto)


async def _cancelar_parada_pendente() -> None:
    global _pending_shutdown
    pendente = _pending_shutdown
    _pending_shutdown = None
    if not pendente:
        return
    try:
        hardware, servidores = await _coletar_estado_recursos()
        del hardware
        alvo = next((s for s in servidores if s["id"] == pendente["server_id"]), None)
        if alvo and alvo["online"] and alvo["jogadores_online"]:
            await _enviar_aviso(
                alvo,
                "A proteção automática foi desativada; a parada agendada foi cancelada.",
            )
    except Exception:
        LOGGER.exception("Não foi possível avisar os jogadores sobre o cancelamento da parada.")


async def parar_servidor(server_id: str) -> Dict[str, Any]:
    instancias = await _listar_instancias()
    servidor = next((item for item in instancias if item.get("id") == server_id), None)
    if not servidor:
        raise KeyError("Servidor Minecraft não encontrado no Crafty.")
    cliente = CraftyClient()
    status = await _obter_status_instancia(cliente, servidor)
    if not status.get("online"):
        raise ValueError("O servidor selecionado já está parado.")
    await _parar_instancia(servidor, status, aviso_manual=True)
    return {"ok": True, "servidor": servidor.get("nome") or server_id}


async def _verificar_inicio_seguro(servidor: Dict[str, Any]) -> None:
    config = carregar_config()
    if not config.get("protecao_ativa"):
        return
    hardware, _servidores = await _coletar_estado_recursos()
    motivos = _motivos_limite(hardware, config)
    if motivos:
        raise LimiteRecursosError(
            "Inicialização bloqueada por proteção de recursos: " + "; ".join(motivos) + "."
        )
    resumo = _montar_resumo_servidor(servidor, {}, config)
    memoria_livre = hardware["memoria"]["disponivel_mb"]
    necessaria = resumo["memoria_estimada_mb"] + int(config["reserva_ram_mb"])
    cpu_projetada = hardware["cpu"]["total_percent"] + resumo["cpu_estimado_percent"]
    memoria_total = float(hardware["memoria"].get("total_mb", 0) or 0)
    memoria_projetada = float(hardware["memoria"]["percent"])
    if memoria_total > 0:
        memoria_projetada += resumo["memoria_estimada_mb"] * 100 / memoria_total
    if cpu_projetada >= float(config["limite_cpu_percent"]):
        raise LimiteRecursosError(
            f"Inicialização bloqueada: CPU atual em {hardware['cpu']['total_percent']}% "
            f"mais {resumo['cpu_estimado_percent']}% estimados para o servidor excederia "
            f"o limite de {config['limite_cpu_percent']}%."
        )
    if memoria_projetada >= float(config["limite_ram_percent"]):
        raise LimiteRecursosError(
            f"Inicialização bloqueada: RAM atual em {hardware['memoria']['percent']}% "
            f"mais {resumo['memoria_estimada_mb']} MB estimados para o servidor excederia "
            f"o limite de {config['limite_ram_percent']}%."
        )
    if memoria_livre < necessaria:
        raise LimiteRecursosError(
            f"Inicialização bloqueada: há {memoria_livre} MB de RAM disponível, "
            f"mas são estimados {resumo['memoria_estimada_mb']} MB para este servidor "
            f"e {config['reserva_ram_mb']} MB de reserva."
        )


async def executar_acao_segura(
    servidor: Dict[str, Any],
    acao: str,
    cliente: CraftyClient,
) -> Dict[str, Any]:
    if acao != "start_server":
        return await cliente.executar_acao(acao)
    async with _LOCK_INICIALIZACAO:
        await _verificar_inicio_seguro(servidor)
        return await cliente.executar_acao(acao)


async def loop_protecao_recursos() -> None:
    global _pending_shutdown, _amostras_criticas
    while True:
        try:
            config = carregar_config()
            if not config.get("protecao_ativa"):
                _amostras_criticas = 0
                await _cancelar_parada_pendente()
                await asyncio.sleep(INTERVALO_MONITORAMENTO_SEGUNDOS)
                continue

            hardware, servidores = await _coletar_estado_recursos()
            _registrar_observacoes_memoria(config, servidores)
            motivos = _motivos_limite(hardware, config)
            agora = time.time()

            if not motivos:
                _amostras_criticas = 0
                if _pending_shutdown:
                    pendente = next(
                        (s for s in servidores if s["id"] == _pending_shutdown["server_id"]),
                        None,
                    )
                    if pendente and pendente["online"] and pendente["jogadores_online"]:
                        await _enviar_aviso(
                            pendente,
                            "A carga voltou a níveis seguros; a parada agendada foi cancelada.",
                        )
                    _pending_shutdown = None
            else:
                _amostras_criticas += 1

            if _pending_shutdown:
                pendente = next(
                    (s for s in servidores if s["id"] == _pending_shutdown["server_id"]),
                    None,
                )
                if not pendente or not pendente["online"]:
                    _pending_shutdown = None
                elif agora >= _pending_shutdown["deadline"]:
                    try:
                        await _parar_instancia(pendente, {"online": True})
                        _cooldown_servidores[pendente["id"]] = agora + 600
                        _pending_shutdown = None
                        _amostras_criticas = 0
                    except Exception:
                        _cooldown_servidores[pendente["id"]] = agora + 600
                        _pending_shutdown = None
                        LOGGER.exception("Falha ao parar servidor por limite de recursos.")
                        if pendente["jogadores_online"]:
                            try:
                                await _enviar_aviso(
                                    pendente,
                                    "Não foi possível concluir o desligamento automático. Entre em contato com a administração.",
                                )
                            except Exception:
                                LOGGER.exception("Falha ao notificar sobre o erro no desligamento.")
                else:
                    restante = int(_pending_shutdown["deadline"] - agora)
                    aviso = None
                    if restante <= 10 and not _pending_shutdown["avisou_10"]:
                        aviso = "Desligamento automático em 10 segundos. Salve seu progresso."
                        _pending_shutdown["avisou_10"] = True
                    elif restante <= 30 and not _pending_shutdown["avisou_30"]:
                        aviso = "Desligamento automático em 30 segundos. Salve seu progresso."
                        _pending_shutdown["avisou_30"] = True
                    if aviso and pendente["jogadores_online"]:
                        await _enviar_aviso(pendente, aviso)

            if motivos and _amostras_criticas >= 3 and not _pending_shutdown:
                alvo = _selecionar_servidor_para_parar(servidores, _cooldown_servidores)
                if alvo:
                    minutos = int(config["minutos_aviso"])
                    if alvo["jogadores_online"]:
                        await _enviar_aviso(
                            alvo,
                            f"Uso crítico do computador detectado ({'; '.join(motivos)}). "
                            f"Este servidor será desligado em {minutos} minuto(s) para proteger a máquina. Salve seu progresso.",
                        )
                    _pending_shutdown = {
                        "server_id": alvo["id"],
                        "deadline": agora + minutos * 60,
                        "avisou_30": False,
                        "avisou_10": False,
                    }
        except asyncio.CancelledError:
            raise
        except Exception:
            LOGGER.exception("Falha no ciclo de proteção de recursos.")
        await asyncio.sleep(INTERVALO_MONITORAMENTO_SEGUNDOS)
