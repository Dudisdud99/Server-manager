import os
from pathlib import Path

from dotenv import load_dotenv

from services.servidor_context import obter_servidor_atual

load_dotenv(Path(__file__).resolve().parent / ".env")

PASTA_SERVIDOR_MC = Path(os.getenv(
    "PASTA_SERVIDOR_MC",
    "/var/opt/minecraft/servers",
))
CRAFTY_URL = os.getenv("CRAFTY_URL", "https://127.0.0.1:8443")
CRAFTY_TOKEN = os.getenv("CRAFTY_TOKEN", "")
CRAFTY_SERVER_ID = os.getenv("CRAFTY_SERVER_ID", "")
CRAFTY_SERVERS_DIR = Path(os.getenv("CRAFTY_SERVERS_DIR", str(PASTA_SERVIDOR_MC.parent)))

# Porta onde o painel web vai rodar
WEB_HOST = "0.0.0.0"
WEB_PORT = 8000


def obter_pasta_servidor_mc() -> Path:
    servidor = obter_servidor_atual()
    if servidor and servidor.get("pasta"):
        return Path(servidor["pasta"])
    return PASTA_SERVIDOR_MC