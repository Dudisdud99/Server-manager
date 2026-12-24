import os
import shutil
import time
from datetime import datetime
import psutil

_ultima_amostra_rede = {"ts": 0.0, "bytes_sent": 0, "bytes_recv": 0}


def formatar_velocidade_rede(bytes_por_seg: float) -> str:
    if not bytes_por_seg or bytes_por_seg < 1024:
        return f"{round(bytes_por_seg or 0)} B/s"
    if bytes_por_seg < 1024 * 1024:
        return f"{bytes_por_seg / 1024:.1f} KB/s"
    return f"{bytes_por_seg / (1024 * 1024):.2f} MB/s"


def _classe_cor_percentual(pct: float) -> str:
    if pct >= 85:
        return "bg-red-500"
    if pct >= 65:
        return "bg-amber-500"
    return "bg-emerald-500"


def _classe_cor_temperatura(temp: float) -> str:
    if temp >= 80:
        return "text-red-400 border-red-700/60 bg-red-950/40"
    if temp >= 65:
        return "text-amber-300 border-amber-700/50 bg-amber-950/30"
    return "text-emerald-300 border-emerald-800/50 bg-emerald-950/20"


def _formatar_uptime(segundos: float) -> str:
    total = int(segundos)
    dias, resto = divmod(total, 86400)
    horas, resto = divmod(resto, 3600)
    minutos, _ = divmod(resto, 60)
    partes = []
    if dias > 0:
        partes.append(f"{dias}d")
    if horas > 0 or dias > 0:
        partes.append(f"{horas}h")
    partes.append(f"{minutos}m")
    return " ".join(partes)


def ler_hardware_resumo() -> dict:
    mem = psutil.virtual_memory()
    disco = shutil.disk_usage("/")
    return {
        "ram_usada_mb": round(mem.used / (1024 * 1024)),
        "ram_total_mb": round(mem.total / (1024 * 1024)),
        "disco_usado_gb": round(disco.used / (1024 ** 3), 1),
        "disco_total_gb": round(disco.total / (1024 ** 3), 1),
    }


def _ler_temperaturas() -> list[dict]:
    sensores = []
    try:
        temps = psutil.sensors_temperatures() or {}
        for grupo, lista in temps.items():
            for idx, item in enumerate(lista):
                if item.current and item.current > 0:
                    atual = round(item.current, 1)
                    sensores.append({
                        "grupo": grupo,
                        "nome": item.label or f"{grupo} #{idx + 1}",
                        "atual": atual,
                        "classe_cor": _classe_cor_temperatura(atual),
                    })
    except Exception:
        pass

    if not sensores:
        base_thermal = "/sys/class/thermal"
        if os.path.isdir(base_thermal):
            for entrada in sorted(os.listdir(base_thermal)):
                if entrada.startswith("thermal_zone"):
                    try:
                        with open(os.path.join(base_thermal, entrada, "temp"), "r") as f:
                            val = round(int(f.read().strip()) / 1000.0, 1)
                        tipo_path = os.path.join(base_thermal, entrada, "type")
                        tipo = entrada
                        if os.path.exists(tipo_path):
                            with open(tipo_path, "r") as ft:
                                tipo = ft.read().strip()
                        if val > 0:
                            sensores.append({
                                "grupo": "thermal",
                                "nome": tipo,
                                "atual": val,
                                "classe_cor": _classe_cor_temperatura(val),
                            })
                    except Exception:
                        pass
    return sensores[:8]


def _ler_rede() -> dict:
    global _ultima_amostra_rede
    agora = time.monotonic()
    io = psutil.net_io_counters()
    rx_rate = 0.0
    tx_rate = 0.0

    if _ultima_amostra_rede["ts"] > 0:
        dt = agora - _ultima_amostra_rede["ts"]
        if dt > 0.1:
            rx_rate = max(0.0, (io.bytes_recv - _ultima_amostra_rede["bytes_recv"]) / dt)
            tx_rate = max(0.0, (io.bytes_sent - _ultima_amostra_rede["bytes_sent"]) / dt)

    _ultima_amostra_rede = {
        "ts": agora,
        "bytes_sent": io.bytes_sent,
        "bytes_recv": io.bytes_recv,
    }

    interfaces = []
    addrs = psutil.net_if_addrs()
    stats = psutil.net_if_stats()
    for iface, lista_addrs in addrs.items():
        if iface == "lo":
            continue
        ipv4 = next((a.address for a in lista_addrs if getattr(a.family, "name", "") == "AF_INET"), "")
        if ipv4:
            ativa = stats[iface].isup if iface in stats else True
            interfaces.append({"nome": iface, "ip": ipv4, "ativa": ativa})

    return {
        "download_bytes_s": round(rx_rate, 1),
        "upload_bytes_s": round(tx_rate, 1),
        "download_fmt": formatar_velocidade_rede(rx_rate),
        "upload_fmt": formatar_velocidade_rede(tx_rate),
        "total_recebido_gb": round(io.bytes_recv / (1024 ** 3), 2),
        "total_enviado_gb": round(io.bytes_sent / (1024 ** 3), 2),
        "interfaces": interfaces,
    }


def _ler_top_processos(limite: int = 8) -> list[dict]:
    lista = []
    for proc in psutil.process_iter(["pid", "name", "cpu_percent", "memory_info"]):
        try:
            info = proc.info
            mem_mb = (info["memory_info"].rss / (1024 * 1024)) if info.get("memory_info") else 0.0
            lista.append({
                "pid": info["pid"],
                "nome": info.get("name") or "?",
                "cpu_percent": round(info.get("cpu_percent") or 0.0, 1),
                "ram_mb": round(mem_mb, 1),
            })
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue

    lista.sort(key=lambda p: (p["ram_mb"], p["cpu_percent"]), reverse=True)
    return lista[:limite]


def coletar_metricas_ubuntu() -> dict:
    cpu_total = round(psutil.cpu_percent(interval=0.15), 1)
    cpu_nucleos = [round(n, 1) for n in psutil.cpu_percent(interval=None, percpu=True)]
    freq = psutil.cpu_freq()
    load1, load5, load15 = os.getloadavg() if hasattr(os, "getloadavg") else (0.0, 0.0, 0.0)

    mem = psutil.virtual_memory()
    swap = psutil.swap_memory()
    disco = psutil.disk_usage("/")
    boot_ts = psutil.boot_time()
    uptime_seg = time.time() - boot_ts

    ram_pct = round(mem.percent, 1)
    disco_pct = round(disco.percent, 1)

    return {
        "timestamp": datetime.now().strftime("%H:%M:%S"),
        "uptime": _formatar_uptime(uptime_seg),
        "boot_em": datetime.fromtimestamp(boot_ts).strftime("%d/%m/%Y %H:%M"),
        "cpu": {
            "total_percent": cpu_total,
            "classe_cor": _classe_cor_percentual(cpu_total),
            "nucleos": [
                {"indice": idx, "percent": val, "classe_cor": _classe_cor_percentual(val)}
                for idx, val in enumerate(cpu_nucleos)
            ],
            "qtd_nucleos": len(cpu_nucleos),
            "freq_mhz": round(freq.current, 0) if freq else None,
            "load_avg": [round(load1, 2), round(load5, 2), round(load15, 2)],
        },
        "memoria": {
            "usada_mb": round(mem.used / (1024 * 1024)),
            "total_mb": round(mem.total / (1024 * 1024)),
            "disponivel_mb": round(mem.available / (1024 * 1024)),
            "percent": ram_pct,
            "classe_cor": _classe_cor_percentual(ram_pct),
            "swap_usada_mb": round(swap.used / (1024 * 1024)),
            "swap_total_mb": round(swap.total / (1024 * 1024)),
            "swap_percent": round(swap.percent, 1),
        },
        "disco": {
            "usado_gb": round(disco.used / (1024 ** 3), 1),
            "total_gb": round(disco.total / (1024 ** 3), 1),
            "livre_gb": round(disco.free / (1024 ** 3), 1),
            "percent": disco_pct,
            "classe_cor": _classe_cor_percentual(disco_pct),
        },
        "temperaturas": _ler_temperaturas(),
        "rede": _ler_rede(),
        "processos": _ler_top_processos(8),
    }
