import hashlib
import json
import zipfile
from pathlib import Path
import httpx
from config import obter_pasta_servidor_mc

MODRINTH_API = "https://api.modrinth.com/v2"
HEADERS_MODRINTH = {
    "User-Agent": "CentralServidorMinecraft/1.0 (admin@local)"
}


def calcular_sha1(caminho: Path) -> str:
    h = hashlib.sha1()
    with open(caminho, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def ler_metadados_jar(caminho: Path) -> dict:
    info = {
        "arquivo": caminho.name,
        "ativo": not caminho.name.endswith(".disabled"),
        "id": caminho.stem,
        "nome": caminho.stem,
        "versao": "Desconhecida",
        "descricao": "",
        "tamanho_mb": round(caminho.stat().st_size / (1024 * 1024), 2),
        "sha1": calcular_sha1(caminho),
        "atualizacao": None,
    }

    try:
        with zipfile.ZipFile(caminho, "r") as zf:
            if "fabric.mod.json" in zf.namelist():
                raw = zf.read("fabric.mod.json").decode("utf-8", errors="ignore")
                dados = json.loads(raw, strict=False)
                info["id"] = dados.get("id", info["id"])
                info["nome"] = dados.get("name", info["nome"])
                info["versao"] = dados.get("version", info["versao"])
                info["descricao"] = dados.get("description", "")
    except Exception:
        pass

    return info


def listar_mods_locais(busca: str = "") -> list[dict]:
    pasta_mods = obter_pasta_servidor_mc() / "mods"
    if not pasta_mods.exists():
        return []

    termo = busca.strip().lower()
    mods = []
    for arq in sorted(pasta_mods.iterdir(), key=lambda p: p.name.lower()):
        if arq.is_file() and (arq.name.endswith(".jar") or arq.name.endswith(".jar.disabled")):
            meta = ler_metadados_jar(arq)
            if (
                not termo
                or termo in meta["nome"].lower()
                or termo in meta["id"].lower()
                or termo in meta["arquivo"].lower()
            ):
                mods.append(meta)
    return mods


def alternar_estado_mod_local(nome_arquivo: str) -> str:
    pasta_mods = obter_pasta_servidor_mc() / "mods"
    caminho = (pasta_mods / nome_arquivo).resolve()

    if not caminho.exists() or caminho.parent != pasta_mods.resolve():
        raise FileNotFoundError("Mod não encontrado.")

    if nome_arquivo.endswith(".disabled"):
        novo_caminho = pasta_mods / nome_arquivo.removesuffix(".disabled")
    else:
        novo_caminho = pasta_mods / f"{nome_arquivo}.disabled"

    caminho.rename(novo_caminho)
    return novo_caminho.name


async def verificar_atualizacoes_modrinth(
    mc_version: str = "26.2",
    busca: str = "",
    loader: str = "fabric",
) -> dict:
    todos_mods = listar_mods_locais(busca="")
    if not todos_mods:
        return {"mods": [], "total_updates": 0}

    hashes = [m["sha1"] for m in todos_mods]
    payload = {
        "hashes": hashes,
        "algorithm": "sha1",
        "loaders": [loader.strip().lower() or "fabric"],
        "game_versions": [mc_version],
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{MODRINTH_API}/version_files/update",
            json=payload,
            headers=HEADERS_MODRINTH,
        )
        resp.raise_for_status()
        updates_raw = resp.json()

    total_updates = 0
    for mod in todos_mods:
        ver_info = updates_raw.get(mod["sha1"])
        if not ver_info:
            continue
        arquivos = ver_info.get("files", [])
        arq_principal = next((f for f in arquivos if f.get("primary")), arquivos[0] if arquivos else None)
        if arq_principal and arq_principal.get("hashes", {}).get("sha1") != mod["sha1"]:
            mod["atualizacao"] = {
                "nova_versao": ver_info.get("version_number"),
                "nome_versao": ver_info.get("name"),
                "url_download": arq_principal.get("url"),
                "novo_arquivo": arq_principal.get("filename"),
            }
            total_updates += 1

    termo = busca.strip().lower()
    if termo:
        todos_mods = [
            m for m in todos_mods
            if termo in m["nome"].lower() or termo in m["id"].lower() or termo in m["arquivo"].lower()
        ]

    return {"mods": todos_mods, "total_updates": total_updates}


async def baixar_atualizacao_mod(arquivo_atual: str, url_download: str, novo_nome_arquivo: str) -> str:
    pasta_mods = obter_pasta_servidor_mc() / "mods"
    caminho_antigo = pasta_mods / arquivo_atual
    caminho_novo = pasta_mods / novo_nome_arquivo

    if not caminho_antigo.exists():
        raise FileNotFoundError("Arquivo de mod original não encontrado.")

    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        resp = await client.get(url_download, headers=HEADERS_MODRINTH)
        resp.raise_for_status()
        with open(caminho_novo, "wb") as f:
            f.write(resp.content)

    if caminho_antigo != caminho_novo and caminho_antigo.exists():
        caminho_antigo.unlink()

    return novo_nome_arquivo
