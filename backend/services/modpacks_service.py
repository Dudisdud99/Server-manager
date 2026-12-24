import json
import re
import urllib.parse
import urllib.request
import zipfile
from io import BytesIO
from pathlib import Path
from typing import Any, Dict, List, Optional

from services import servidores_service

MODRINTH_API = "https://api.modrinth.com/v2"
USER_AGENT = "CentralServidorWeb/1.0 (local-panel)"


def _obter_servidor_autorizado(server_id: str, usuario: Dict[str, Any]) -> Dict[str, Any]:
    alvo = servidores_service.obter_servidor_para_usuario(usuario, server_id)
    permissoes = servidores_service.permissoes_servidor_para_usuario(alvo, usuario)
    if "mods" not in permissoes:
        raise PermissionError("Você não tem permissão para acessar mods/modpacks deste servidor.")
    return alvo


def _pasta_mods_servidor(servidor: Dict[str, Any]) -> Path:
    pasta_base = Path(servidor.get("pasta") or (servidores_service.PASTA_SERVIDORES_MC / servidor["id"]))
    pasta_mods = pasta_base / "mods"
    pasta_mods.mkdir(parents=True, exist_ok=True)
    return pasta_mods


def _atualizar_metadados_modpack(server_id: str, dados_modpack: Dict[str, Any]) -> Dict[str, Any]:
    todos = servidores_service.carregar_servidores()
    for srv in todos:
        if srv.get("id") == server_id:
            srv["modpack"] = dados_modpack
            servidores_service.salvar_servidores(todos)
            return srv
    raise KeyError("Servidor não encontrado.")


def _http_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _http_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def buscar_modrinth(query: str, versao_mc: Optional[str] = None, loader: Optional[str] = None, limite: int = 12) -> List[Dict[str, Any]]:
    facets: List[List[str]] = [["project_type:modpack"]]
    if versao_mc and versao_mc.strip():
        facets.append([f"versions:{versao_mc.strip()}"])
    if loader and loader.strip():
        facets.append([f"categories:{loader.strip().lower()}"])

    params = {
        "query": query.strip(),
        "limit": max(1, min(int(limite or 12), 25)),
        "facets": json.dumps(facets),
    }
    url = f"{MODRINTH_API}/search?{urllib.parse.urlencode(params)}"
    dados = _http_json(url)
    hits = dados.get("hits", []) if isinstance(dados, dict) else []

    resultados: List[Dict[str, Any]] = []
    for h in hits:
        resultados.append({
            "project_id": h.get("project_id") or h.get("slug"),
            "slug": h.get("slug"),
            "titulo": h.get("title"),
            "descricao": h.get("description"),
            "autor": h.get("author"),
            "downloads": h.get("downloads", 0),
            "versoes": h.get("versions", []),
            "icone": h.get("icon_url"),
        })
    return resultados


def instalar_modpack_modrinth(
    usuario: Dict[str, Any],
    server_id: str,
    projeto_id_ou_slug: str,
    versao_mc: Optional[str] = None,
    loader: Optional[str] = None,
    limpar_mods_antigos: bool = True,
) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    pasta_mods = _pasta_mods_servidor(servidor)

    projeto = _http_json(f"{MODRINTH_API}/project/{urllib.parse.quote(projeto_id_ou_slug.strip())}")
    versoes = _http_json(f"{MODRINTH_API}/project/{urllib.parse.quote(projeto['id'])}/version")
    if not isinstance(versoes, list) or not versoes:
        raise RuntimeError("Nenhuma versão disponível encontrada no Modrinth para este modpack.")

    alvo_mc = (versao_mc or servidor.get("versao_mc") or "").strip()
    alvo_loader = (loader or servidor.get("loader") or "").strip().lower()

    escolhida = None
    for v in versoes:
        gv = v.get("game_versions") or []
        ld = [str(x).lower() for x in (v.get("loaders") or [])]
        if (not alvo_mc or alvo_mc in gv) and (not alvo_loader or alvo_loader in ld):
            escolhida = v
            break
    if not escolhida:
        escolhida = versoes[0]

    arquivos = escolhida.get("files") or []
    arquivo_principal = next((f for f in arquivos if f.get("primary")), arquivos[0] if arquivos else None)
    if not arquivo_principal or not arquivo_principal.get("url"):
        raise RuntimeError("Arquivo de instalação não encontrado na versão selecionada do Modrinth.")

    nome_arquivo = Path(arquivo_principal.get("filename") or f"{projeto.get('slug')}.mrpack").name
    conteudo = _http_bytes(arquivo_principal["url"])
    mods_a_instalar: Dict[str, bytes] = {}

    if nome_arquivo.endswith(".mrpack"):
        with zipfile.ZipFile(BytesIO(conteudo)) as zf:
            if "modrinth.index.json" in zf.namelist():
                index_data = json.loads(zf.read("modrinth.index.json").decode("utf-8"))
                for item in index_data.get("files", []):
                    caminho_rel = str(item.get("path", "")).replace("\\", "/")
                    if caminho_rel.startswith("mods/") and caminho_rel.endswith(".jar"):
                        urls_item = item.get("downloads") or []
                        if urls_item:
                            nome_jar = Path(caminho_rel).name
                            mods_a_instalar[nome_jar] = _http_bytes(urls_item[0])
            # Copia overrides/mods se existirem no pacote
            for membro in zf.namelist():
                norm = membro.replace("\\", "/")
                if "/mods/" in norm and norm.endswith(".jar") and not norm.endswith("/"):
                    mods_a_instalar[Path(norm).name] = zf.read(membro)
    elif nome_arquivo.endswith(".jar"):
        mods_a_instalar[nome_arquivo] = conteudo
    else:
        raise RuntimeError("O arquivo selecionado do Modrinth não é um .mrpack nem um .jar.")

    if limpar_mods_antigos:
        for padrao in ("*.jar", "*.jar.disabled"):
            for arq in pasta_mods.glob(padrao):
                arq.unlink(missing_ok=True)

    mods_instalados: List[str] = []
    for nome_jar, jar_bytes in mods_a_instalar.items():
        (pasta_mods / nome_jar).write_bytes(jar_bytes)
        mods_instalados.append(nome_jar)

    dados_mp = {
        "origem": "modrinth",
        "nome_modpack": projeto.get("title") or projeto.get("slug"),
        "versao_mc": alvo_mc or (escolhida.get("game_versions") or [None])[0],
        "slug_ou_arquivo": projeto.get("slug") or nome_arquivo,
        "versao_modpack": escolhida.get("version_number") or escolhida.get("name"),
        "total_mods": len(mods_instalados),
    }
    servidor_atualizado = _atualizar_metadados_modpack(server_id, dados_mp)
    return {
        "ok": True,
        "servidor": servidores_service._resumir_servidor(servidor_atualizado),
        "mods_instalados": mods_instalados,
    }


def montar_modpack_customizado(
    usuario: Dict[str, Any],
    server_id: str,
    nome_modpack: str,
    versao_mc: str,
    arquivos_upload: List[Dict[str, Any]],
    jars_reaproveitados: List[str],
    limpar_mods_antigos: bool = False,
) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    pasta_mods = _pasta_mods_servidor(servidor)
    servidores = servidores_service.carregar_servidores()
    servidores_selecionados = []
    for caminho_str in jars_reaproveitados:
        partes = Path(caminho_str).parts
        if len(partes) != 2 or any(parte in ("", ".", "..") for parte in partes):
            raise ValueError("Seleção de mod inválida.")
        servidor_origem = next(
            (s for s in servidores if str(s.get("id")) == partes[0]),
            None,
        )
        if not servidor_origem:
            raise KeyError("O servidor de origem do mod não foi encontrado.")
        if "mods" not in servidores_service.permissoes_servidor_para_usuario(servidor_origem, usuario):
            raise PermissionError("Você não tem permissão para reaproveitar mods deste servidor.")
        origem = (Path(servidor_origem.get("pasta", "")) / "mods" / partes[1]).resolve()
        pasta_origem = (Path(servidor_origem.get("pasta", "")) / "mods").resolve()
        if origem.parent != pasta_origem or origem.suffix != ".jar":
            raise ValueError("Seleção de mod inválida.")
        if not origem.is_file():
            raise FileNotFoundError(f"O mod selecionado não existe: {partes[1]}")
        servidores_selecionados.append((servidor_origem, origem))

    if limpar_mods_antigos:
        jars_a_preservar = {
            origem.name
            for origem_servidor, origem in servidores_selecionados
            if str(origem_servidor.get("id")) == server_id
        }
        for arq in pasta_mods.glob("*.jar"):
            if arq.name not in jars_a_preservar:
                arq.unlink(missing_ok=True)

    salvos: List[str] = []

    # 1) Arquivos .jar enviados diretamente
    for item in arquivos_upload:
        nome_limpo = Path(re.sub(r"[^a-zA-Z0-9._-]+", "_", str(item.get("filename", "")))).name
        if not nome_limpo.endswith(".jar"):
            continue
        dados_bytes = item.get("content", b"")
        if dados_bytes:
            (pasta_mods / nome_limpo).write_bytes(dados_bytes)
            salvos.append(nome_limpo)

    # 2) Reaproveitamento explícito de mods autorizados no servidor de origem.
    for _, origem in servidores_selecionados:
        destino = pasta_mods / origem.name
        destino.write_bytes(origem.read_bytes())
        if destino.name not in salvos:
            salvos.append(destino.name)

    dados_mp = {
        "origem": "customizado",
        "nome_modpack": nome_modpack.strip() or "Modpack Customizado",
        "versao_mc": (versao_mc or servidor.get("versao_mc") or "").strip(),
        "slug_ou_arquivo": re.sub(r"[^a-zA-Z0-9._-]+", "-", (nome_modpack or "custom").lower()).strip("-") + ".custom",
        "total_mods": len(list(pasta_mods.glob("*.jar"))),
    }
    servidor_atualizado = _atualizar_metadados_modpack(server_id, dados_mp)
    return {
        "ok": True,
        "servidor": servidores_service._resumir_servidor(servidor_atualizado),
        "mods_adicionados": salvos,
    }


def listar_mods_servidor(usuario: Dict[str, Any], server_id: str) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    pasta_mods = _pasta_mods_servidor(servidor)

    mods: List[Dict[str, Any]] = []
    for arq in sorted(pasta_mods.glob("*.jar"), key=lambda x: x.name.lower()):
        st = arq.stat()
        mods.append({
            "arquivo": arq.name,
            "tamanho_bytes": st.st_size,
            "atualizado_em": st.st_mtime,
        })

    return {
        "server_id": server_id,
        "modpack": servidor.get("modpack") or {"origem": "nenhum", "nome_modpack": None, "versao_mc": servidor.get("versao_mc")},
        "mods": mods,
    }


def remover_mod_servidor(usuario: Dict[str, Any], server_id: str, nome_arquivo: str) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    pasta_mods = _pasta_mods_servidor(servidor)

    nome_seguro = Path(nome_arquivo).name
    if nome_seguro != nome_arquivo or not nome_seguro.endswith(".jar"):
        raise ValueError("Nome de arquivo de mod inválido.")

    alvo_jar = (pasta_mods / nome_seguro).resolve()
    if alvo_jar.parent != pasta_mods.resolve() or not alvo_jar.exists():
        raise FileNotFoundError("Mod não encontrado neste servidor.")

    alvo_jar.unlink()
    total_restante = len(list(pasta_mods.glob("*.jar")))

    todos = servidores_service.carregar_servidores()
    for srv in todos:
        if srv.get("id") == server_id and isinstance(srv.get("modpack"), dict):
            srv["modpack"]["total_mods"] = total_restante
            if total_restante == 0 and srv["modpack"].get("origem") == "customizado":
                srv["modpack"]["origem"] = "nenhum"
                srv["modpack"]["nome_modpack"] = None
            servidores_service.salvar_servidores(todos)
            break

    return {"ok": True, "removido": nome_seguro, "total_mods": total_restante}


def listar_jars_disponiveis_reaproveito(
    usuario: Dict[str, Any], server_id: str
) -> List[Dict[str, str]]:
    _obter_servidor_autorizado(server_id, usuario)
    itens: List[Dict[str, str]] = []
    servidores = servidores_service.carregar_servidores()
    for servidor in servidores:
        if "mods" not in servidores_service.permissoes_servidor_para_usuario(servidor, usuario):
            continue
        pasta_mods = Path(servidor.get("pasta", "")) / "mods"
        for jar in sorted(pasta_mods.glob("*.jar"), key=lambda p: p.name.lower()):
            itens.append({
                "servidor_id": str(servidor.get("id")),
                "arquivo": jar.name,
                "caminho": f"{servidor.get('id')}/{jar.name}",
            })
            if len(itens) >= 200:
                return itens
    return itens


