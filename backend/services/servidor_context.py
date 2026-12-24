from contextvars import ContextVar
from typing import Any, Dict, Optional


_servidor_atual: ContextVar[Optional[Dict[str, Any]]] = ContextVar(
    "servidor_atual", default=None
)


def obter_servidor_atual() -> Optional[Dict[str, Any]]:
    return _servidor_atual.get()


def definir_servidor_atual(servidor: Optional[Dict[str, Any]]):
    return _servidor_atual.set(servidor)


def restaurar_servidor_atual(token) -> None:
    _servidor_atual.reset(token)
