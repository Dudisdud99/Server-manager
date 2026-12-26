import json
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

MODRINTH_API = "https://api.modrinth.com/v2"
USER_AGENT = "CentralServidorWeb/1.0 (local-panel)"
SORT_OPTIONS = {"relevance", "downloads", "follows", "newest", "updated"}


def _http_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def buscar_modrinth(
    query: str,
    versao_mc: Optional[str] = None,
    loader: Optional[str] = None,
    limite: int = 20,
    offset: int = 0,
    tipo: str = "mod",
    ordenar: str = "relevance",
    categoria: Optional[str] = None,
    ambiente: Optional[str] = None,
) -> Dict[str, Any]:
    if tipo not in {"mod", "modpack"}:
        raise ValueError("Tipo de projeto Modrinth inválido.")
    if ordenar not in SORT_OPTIONS:
        raise ValueError("Ordenação de projetos Modrinth inválida.")

    facets: List[List[str]] = [[f"project_type:{tipo}"]]
    if versao_mc and versao_mc.strip():
        facets.append([f"versions:{versao_mc.strip()}"])
    if loader and loader.strip():
        categoria_loader = loader.strip().lower()
        if categoria_loader == "vanilla":
            categoria_loader = "minecraft"
        facets.append([f"categories:{categoria_loader}"])
    if categoria and categoria.strip():
        facets.append([f"categories:{categoria.strip().lower()}"])
    if ambiente == "client":
        facets.append(["client_side:required"])
    elif ambiente == "server":
        facets.append(["server_side:required"])

    params = {
        "query": query.strip(),
        "limit": max(1, min(int(limite or 20), 100)),
        "offset": max(0, min(int(offset or 0), 10000)),
        "facets": json.dumps(facets),
        "index": ordenar,
    }
    url = f"{MODRINTH_API}/search?{urllib.parse.urlencode(params)}"
    dados = _http_json(url)
    hits = dados.get("hits", []) if isinstance(dados, dict) else []

    resultados = [
        {
            "project_id": hit.get("project_id") or hit.get("slug"),
            "slug": hit.get("slug"),
            "titulo": hit.get("title"),
            "descricao": hit.get("description"),
            "autor": hit.get("author"),
            "downloads": hit.get("downloads", 0),
            "versoes": hit.get("versions", []),
            "icone": hit.get("icon_url"),
            "categorias": hit.get("display_categories") or hit.get("categories") or [],
        }
        for hit in hits
    ]
    total = (
        dados.get("total_hits", dados.get("total", len(hits)))
        if isinstance(dados, dict)
        else len(hits)
    )
    return {
        "resultados": resultados,
        "total": total,
        "offset": params["offset"],
        "limite": params["limit"],
    }
