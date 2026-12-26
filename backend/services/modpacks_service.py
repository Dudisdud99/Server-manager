import asyncio
import json
import re
import shutil
import subprocess
import tarfile
from datetime import datetime
import urllib.parse
import urllib.request
import zipfile
from io import BytesIO
from pathlib import Path
from typing import Any, Dict, List, Optional

from config import CRAFTY_SERVERS_DIR
from services import servidores_service
from services.crafty_client import CraftyClient
from services.servidor_context import definir_servidor_atual, restaurar_servidor_atual

MODRINTH_API = "https://api.modrinth.com/v2"
USER_AGENT = "CentralServidorWeb/1.0 (local-panel)"
MODS_APENAS_SERVIDOR = ("diorama", "chunky", "c2me", "spark", "ledger", "squaremap", "bluemap")
LOADERS_CRAFTY = {"fabric", "neoforge", "vanilla"}


def _obter_servidor_autorizado(server_id: str, usuario: Dict[str, Any]) -> Dict[str, Any]:
    alvo = servidores_service.obter_servidor_para_usuario(usuario, server_id)
    permissoes = servidores_service.permissoes_servidor_para_usuario(alvo, usuario)
    if "mods" not in permissoes:
        raise PermissionError("Você não tem permissão para acessar mods/modpacks deste servidor.")
    return alvo


def _executar_sudo(comando: List[str], mensagem: str, entrada: Optional[bytes] = None) -> None:
    try:
        resultado = subprocess.run(
            comando,
            input=entrada,
            capture_output=True,
            check=False,
        )
    except FileNotFoundError as exc:
        raise PermissionError(f"{mensagem}: comando sudo não encontrado.") from exc
    if resultado.returncode != 0:
        detalhe = resultado.stderr.decode("utf-8", errors="replace").strip()
        raise PermissionError(f"{mensagem}: {detalhe or 'sudo não autorizado'}")


def _pasta_mods_servidor(servidor: Dict[str, Any]) -> Path:
    pasta_base = Path(servidor.get("pasta") or (servidores_service.PASTA_SERVIDORES_MC / servidor["id"]))
    pasta_mods = pasta_base / "mods"
    try:
        pasta_mods.mkdir(parents=True, exist_ok=True)
    except PermissionError:
        _executar_sudo(
            ["sudo", "-n", "mkdir", "-p", str(pasta_mods)],
            f"Sem permissão para criar a pasta de mods {pasta_mods}",
        )
    return pasta_mods


def _atualizar_metadados_modpack(server_id: str, dados_modpack: Dict[str, Any]) -> Dict[str, Any]:
    todos = servidores_service.carregar_servidores()
    for srv in todos:
        if srv.get("id") == server_id:
            srv["modpack"] = dados_modpack
            servidores_service.salvar_servidores(todos)
            return srv
    raise KeyError("Servidor não encontrado.")


def _atualizar_registro_servidor(server_id: str, alteracoes: Dict[str, Any]) -> Dict[str, Any]:
    todos = servidores_service.carregar_servidores()
    for srv in todos:
        if srv.get("id") == server_id:
            srv.update(alteracoes)
            servidores_service.salvar_servidores(todos)
            return srv
    raise KeyError("Servidor não encontrado.")


def _capturar_instancia(servidor: Dict[str, Any]) -> Dict[str, Any]:
    return {
        campo: servidor.get(campo)
        for campo in ("crafty_server_id", "pasta", "versao_mc", "loader", "modpack")
    }


def _criar_backup_instancia(origem: Path, destino_base: Path) -> str:
    if not origem.is_dir():
        raise FileNotFoundError("A pasta da instância atual não foi encontrada para backup.")
    pasta_backups = destino_base / "backups"
    pasta_backups.mkdir(parents=True, exist_ok=True)
    nome = f"completo_{datetime.now().strftime('%Y-%m-%d_%H-%M-%S_%f')}_pre-modpack.tar.gz"
    destino = pasta_backups / nome
    with tarfile.open(destino, "w:gz") as arquivo:
        for item in sorted(origem.iterdir(), key=lambda p: p.name.lower()):
            if item.name != "backups":
                arquivo.add(item, arcname=item.name)
    return nome


def _copiar_dados_instancia(origem: Path, destino: Path) -> None:
    if not origem.is_dir() or not destino.is_dir():
        raise FileNotFoundError("Não foi possível localizar as pastas da instância Minecraft.")

    def ignorar(_diretorio: str, nomes: List[str]) -> set[str]:
        ignorados = {
            "backups", "logs", "crash-reports", "libraries", "versions", "cache", "mods"
        }
        return {
            nome for nome in nomes
            if nome.lower() in ignorados
            or nome.lower().endswith((".jar", ".jar.disabled"))
        }

    shutil.copytree(origem, destino, dirs_exist_ok=True, ignore=ignorar)


def _gravar_arquivo_mod(destino: Path, conteudo: bytes) -> None:
    temporario = destino.parent / f".{destino.name}.download"
    try:
        temporario.write_bytes(conteudo)
        temporario.replace(destino)
    except PermissionError:
        _executar_sudo(
            ["sudo", "-n", "tee", str(destino)],
            f"Sem permissão para gravar {destino.name}",
            conteudo,
        )
    finally:
        try:
            temporario.unlink(missing_ok=True)
        except PermissionError:
            pass


def _remover_arquivo_mod(caminho: Path) -> None:
    try:
        caminho.unlink(missing_ok=True)
    except PermissionError:
        _executar_sudo(
            ["sudo", "-n", "rm", "-f", str(caminho)],
            f"Sem permissão para remover {caminho.name}",
        )


def _gravar_mods(pasta_mods: Path, mods: Dict[str, bytes], limpar: bool) -> List[str]:
    pasta_mods.mkdir(parents=True, exist_ok=True)
    if limpar:
        for padrao in ("*.jar", "*.jar.disabled"):
            for arquivo in pasta_mods.glob(padrao):
                _remover_arquivo_mod(arquivo)

    instalados = []
    for nome_jar, conteudo in mods.items():
        nome_seguro = Path(nome_jar).name
        if nome_seguro != nome_jar or not nome_seguro.lower().endswith(".jar"):
            raise ValueError("O pacote contém um nome de mod inválido.")
        _gravar_arquivo_mod(pasta_mods / nome_seguro, conteudo)
        instalados.append(nome_seguro)
    return instalados


def _http_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def _http_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _obter_projeto_e_versao(
    projeto_id_ou_slug: str,
    versao_mc: Optional[str],
    loader: Optional[str],
    tipo_esperado: str,
    versao_id: Optional[str] = None,
) -> tuple[Dict[str, Any], Dict[str, Any], str, str]:
    projeto = _http_json(
        f"{MODRINTH_API}/project/{urllib.parse.quote(projeto_id_ou_slug.strip())}"
    )
    if projeto.get("project_type") != tipo_esperado:
        raise ValueError(f"O projeto selecionado não é do tipo {tipo_esperado}.")

    versoes = _http_json(f"{MODRINTH_API}/project/{urllib.parse.quote(projeto['id'])}/version")
    if not isinstance(versoes, list) or not versoes:
        raise RuntimeError("Nenhuma versão disponível encontrada no Modrinth.")

    alvo_mc = (versao_mc or "").strip()
    alvo_loader = (loader or "").strip().lower()
    if alvo_loader == "vanilla":
        alvo_loader = "minecraft"

    if versao_id:
        escolhida = next((v for v in versoes if v.get("id") == versao_id), None)
        if not escolhida:
            raise ValueError("A versão selecionada não pertence a este projeto.")
        if alvo_mc and alvo_mc not in (escolhida.get("game_versions") or []):
            raise ValueError("A versão selecionada não é compatível com a versão Minecraft escolhida.")
        loaders = [str(x).lower() for x in escolhida.get("loaders") or []]
        if alvo_loader and alvo_loader not in loaders:
            raise ValueError("A versão selecionada não é compatível com o loader escolhido.")
    else:
        escolhida = next(
            (
                v for v in versoes
                if (not alvo_mc or alvo_mc in (v.get("game_versions") or []))
                and (not alvo_loader or alvo_loader in [str(x).lower() for x in v.get("loaders") or []])
            ),
            None,
        )
        if not escolhida:
            raise RuntimeError(
                f"Não há versão de {projeto.get('title') or projeto.get('slug')} "
                f"compatível com Minecraft {alvo_mc or 'qualquer'} e "
                f"{alvo_loader or 'qualquer loader'}."
            )

    versões_mc = escolhida.get("game_versions") or []
    loaders = [str(x).lower() for x in escolhida.get("loaders") or []]
    versao_final = alvo_mc if alvo_mc in versões_mc else (versões_mc[0] if versões_mc else "")
    loader_final = alvo_loader if alvo_loader in loaders else (loaders[0] if loaders else "")
    if loader_final == "minecraft":
        loader_final = "vanilla"
    return projeto, escolhida, versao_final, loader_final


def previsualizar_modpack_modrinth(
    usuario: Dict[str, Any],
    server_id: str,
    projeto_id_ou_slug: str,
    versao_mc: Optional[str],
    loader: Optional[str],
) -> Dict[str, Any]:
    _obter_servidor_autorizado(server_id, usuario)
    projeto, versao, versao_final, loader_final = _obter_projeto_e_versao(
        projeto_id_ou_slug, versao_mc, loader, "modpack"
    )
    return {
        "project_id": projeto.get("id"),
        "slug": projeto.get("slug"),
        "titulo": projeto.get("title") or projeto.get("slug"),
        "versao_id": versao.get("id"),
        "versao_modpack": versao.get("version_number") or versao.get("name"),
        "versao_mc": versao_final,
        "loader": loader_final,
        "versoes_mc": versao.get("game_versions") or [],
        "loaders": versao.get("loaders") or [],
    }


def instalar_mod_modrinth(
    usuario: Dict[str, Any],
    server_id: str,
    projeto_id_ou_slug: str,
    versao_mc: str,
    loader: str,
) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    projeto, versao, versao_final, loader_final = _obter_projeto_e_versao(
        projeto_id_ou_slug, versao_mc, loader, "mod"
    )
    arquivo = next(
        (
            item for item in (versao.get("files") or [])
            if item.get("primary") and str(item.get("filename", "")).lower().endswith(".jar")
        ),
        next(
            (
                item for item in (versao.get("files") or [])
                if str(item.get("filename", "")).lower().endswith(".jar")
            ),
            None,
        ),
    )
    if not arquivo or not arquivo.get("url"):
        raise RuntimeError("A versão selecionada não contém um arquivo .jar para instalar.")

    nome_jar = Path(str(arquivo.get("filename", ""))).name
    if not nome_jar.endswith(".jar") or nome_jar in {"", ".", ".."}:
        raise ValueError("O arquivo do mod tem um nome inválido.")
    pasta_mods = _pasta_mods_servidor(servidor)
    destino = pasta_mods / nome_jar
    if destino.exists():
        raise FileExistsError(f"O arquivo {nome_jar} já existe neste servidor.")

    conteudo = _http_bytes(arquivo["url"])
    _gravar_arquivo_mod(destino, conteudo)
    return {
        "ok": True,
        "arquivo": nome_jar,
        "projeto": projeto.get("title") or projeto.get("slug"),
        "versao_mc": versao_final,
        "loader": loader_final,
    }


async def _parar_instancia_se_necessario(
    cliente: CraftyClient,
    servidor: Dict[str, Any],
) -> bool:
    contexto = definir_servidor_atual(servidor)
    try:
        status = await cliente.obter_status_servidor()
        estava_rodando = bool(status.get("online"))
        if not estava_rodando:
            return False
        await cliente.executar_acao("stop_server")
        for _ in range(30):
            await asyncio.sleep(2)
            status = await cliente.obter_status_servidor()
            if not status.get("online"):
                return True
        raise RuntimeError("O servidor não parou dentro do tempo esperado.")
    finally:
        restaurar_servidor_atual(contexto)


async def _criar_instancia_modpack(
    usuario: Dict[str, Any],
    server_id: str,
    servidor: Dict[str, Any],
    versao_mc: str,
    loader: str,
    dados_modpack: Dict[str, Any],
    mods: Dict[str, bytes],
    criar_backup: bool,
) -> tuple[Dict[str, Any], List[str], Optional[str]]:
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    if usuario.get("role") != "admin" and str(servidor.get("dono", "")).strip() != username:
        raise PermissionError("Apenas o dono ou um administrador pode alterar a versão do servidor.")
    if loader not in LOADERS_CRAFTY:
        raise ValueError(
            f"O loader {loader} não pode ser provisionado automaticamente pelo Crafty desta integração."
        )

    pasta_antiga = Path(servidor.get("pasta") or "")
    if not pasta_antiga.is_dir():
        raise FileNotFoundError("A pasta da instância atual não foi encontrada.")

    cliente = CraftyClient()
    estava_rodando = await _parar_instancia_se_necessario(cliente, servidor)
    novo_crafty_id = ""
    instancia_salva = False
    try:
        nome_crafty = f"{servidor.get('nome') or 'Servidor'} (MC {versao_mc} {loader})"[:80]
        dados_criacao = await cliente.criar_servidor(
            nome_crafty,
            versao_mc,
            loader,
            int(servidor.get("porta") or 25565),
            aceitar_eula=True,
        )
        novo_crafty_id = str(dados_criacao.get("new_server_id") or "")
        if not novo_crafty_id:
            raise RuntimeError("O Crafty não retornou o ID da nova instância.")

        nova_pasta = CRAFTY_SERVERS_DIR / novo_crafty_id
        if not nova_pasta.is_dir():
            raise FileNotFoundError("O Crafty criou a instância, mas a pasta dela não foi encontrada.")
        backup = _criar_backup_instancia(pasta_antiga, nova_pasta) if criar_backup else None
        _copiar_dados_instancia(pasta_antiga, nova_pasta)
        mods_instalados = _gravar_mods(nova_pasta / "mods", mods, limpar=True)

        alteracoes = {
            "crafty_server_id": novo_crafty_id,
            "pasta": str(nova_pasta),
            "versao_mc": versao_mc,
            "loader": loader,
            "modpack": dados_modpack,
            "rollback_instancia": _capturar_instancia(servidor),
        }
        atualizado = _atualizar_registro_servidor(server_id, alteracoes)
        instancia_salva = True
        return atualizado, mods_instalados, backup
    except Exception as exc:
        erros = [str(exc)]
        if novo_crafty_id and not instancia_salva:
            try:
                await cliente.deletar_servidor(novo_crafty_id)
            except Exception as erro_limpeza:
                erros.append(f"Não foi possível remover a instância temporária no Crafty: {erro_limpeza}")
        if estava_rodando and not instancia_salva:
            contexto = definir_servidor_atual(servidor)
            try:
                await cliente.executar_acao("start_server")
            except Exception as erro_reinicio:
                erros.append(f"Não foi possível reiniciar a instância original: {erro_reinicio}")
            finally:
                restaurar_servidor_atual(contexto)
        if len(erros) > 1:
            raise RuntimeError("; ".join(erros)) from exc
        raise


async def instalar_modpack_modrinth(
    usuario: Dict[str, Any],
    server_id: str,
    projeto_id_ou_slug: str,
    versao_mc: Optional[str] = None,
    loader: Optional[str] = None,
    limpar_mods_antigos: bool = True,
    versao_id: Optional[str] = None,
    trocar_instancia: bool = False,
    criar_backup: bool = True,
) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    alvo_mc = (versao_mc or servidor.get("versao_mc") or "").strip()
    alvo_loader = (loader or servidor.get("loader") or "").strip().lower()
    projeto, escolhida, versao_final, loader_final = _obter_projeto_e_versao(
        projeto_id_ou_slug,
        alvo_mc,
        alvo_loader,
        "modpack",
        versao_id=versao_id,
    )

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
                    if (item.get("env") or {}).get("server") == "unsupported":
                        continue
                    caminho_rel = str(item.get("path", "")).replace("\\", "/")
                    if caminho_rel.startswith("mods/") and caminho_rel.endswith(".jar"):
                        urls_item = item.get("downloads") or []
                        if urls_item:
                            nome_jar = Path(caminho_rel).name
                            mods_a_instalar[nome_jar] = _http_bytes(urls_item[0])
            # Copia overrides/mods se existirem no pacote
            for membro in zf.namelist():
                norm = membro.replace("\\", "/")
                if (norm.startswith("overrides/mods/") or "/mods/" in norm) and norm.endswith(".jar") and not norm.endswith("/"):
                    mods_a_instalar[Path(norm).name] = zf.read(membro)
    elif nome_arquivo.endswith(".jar"):
        mods_a_instalar[nome_arquivo] = conteudo
    else:
        raise RuntimeError("O arquivo selecionado do Modrinth não é um .mrpack nem um .jar.")

    dados_mp = {
        "origem": "modrinth",
        "nome_modpack": projeto.get("title") or projeto.get("slug"),
        "versao_mc": versao_final,
        "loader": loader_final,
        "slug_ou_arquivo": projeto.get("slug") or nome_arquivo,
        "versao_modpack": escolhida.get("version_number") or escolhida.get("name"),
        "total_mods": len(mods_a_instalar),
    }
    exige_nova_instancia = (
        versao_final != str(servidor.get("versao_mc") or "")
        or loader_final != str(servidor.get("loader") or "").lower()
    )
    if exige_nova_instancia and not trocar_instancia:
        raise ValueError("A versão ou loader mudou; confirme a criação de uma nova instância Crafty.")

    backup = None
    if exige_nova_instancia:
        servidor_atualizado, mods_instalados, backup = await _criar_instancia_modpack(
            usuario,
            server_id,
            servidor,
            versao_final,
            loader_final,
            dados_mp,
            mods_a_instalar,
            criar_backup,
        )
    else:
        pasta_mods = _pasta_mods_servidor(servidor)
        if criar_backup:
            backup = _criar_backup_instancia(
                Path(servidor.get("pasta") or ""), Path(servidor.get("pasta") or "")
            )
        mods_instalados = _gravar_mods(pasta_mods, mods_a_instalar, limpar=limpar_mods_antigos)
        dados_mp["total_mods"] = len(list(pasta_mods.glob("*.jar")))
        servidor_atualizado = _atualizar_metadados_modpack(server_id, dados_mp)
    return {
        "ok": True,
        "servidor": servidores_service._resumir_servidor(servidor_atualizado),
        "mods_instalados": mods_instalados,
        "backup": backup,
        "rollback_disponivel": bool(servidor_atualizado.get("rollback_instancia")),
    }


async def criar_servidor_com_modpack(
    usuario: Dict[str, Any],
    nome: str,
    projeto_id_ou_slug: str,
    versao_mc: str,
    loader: str,
    versao_id: Optional[str],
    aceitar_eula: bool,
    visivel_comunidade: bool,
) -> Dict[str, Any]:
    projeto, versao, versao_final, loader_final = _obter_projeto_e_versao(
        projeto_id_ou_slug, versao_mc, loader, "modpack", versao_id=versao_id
    )
    servidor = await servidores_service.criar_servidor(usuario, {
        "nome": nome,
        "versao_mc": versao_final,
        "loader": loader_final,
        "aceitar_eula": aceitar_eula,
        "visivel_comunidade": visivel_comunidade,
    })
    try:
        instalacao = await instalar_modpack_modrinth(
            usuario=usuario,
            server_id=str(servidor["id"]),
            projeto_id_ou_slug=str(projeto.get("slug") or projeto["id"]),
            versao_mc=versao_final,
            loader=loader_final,
            limpar_mods_antigos=True,
            versao_id=str(versao["id"]),
            criar_backup=False,
        )
    except Exception as exc:
        try:
            await servidores_service.excluir_servidor(usuario, str(servidor["id"]))
        except Exception as erro_limpeza:
            raise RuntimeError(
                f"Falha ao instalar o modpack {projeto.get('title') or projeto.get('slug')}: "
                f"{exc}. A instância criada não pôde ser removida: {erro_limpeza}"
            ) from exc
        raise

    return {
        "ok": True,
        "servidor": instalacao["servidor"],
        "mods_instalados": instalacao["mods_instalados"],
        "modpack": projeto.get("title") or projeto.get("slug"),
    }


async def restaurar_instancia_anterior(
    usuario: Dict[str, Any], server_id: str
) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    username = str(usuario.get("username", usuario.get("usuario", ""))).strip()
    if usuario.get("role") != "admin" and str(servidor.get("dono", "")).strip() != username:
        raise PermissionError("Apenas o dono ou um administrador pode restaurar a instância anterior.")
    anterior = servidor.get("rollback_instancia")
    if not isinstance(anterior, dict) or not anterior.get("crafty_server_id") or not anterior.get("pasta"):
        raise ValueError("Não há uma versão anterior disponível para restaurar.")

    cliente = CraftyClient()
    estava_rodando = await _parar_instancia_se_necessario(cliente, servidor)
    atual = _capturar_instancia(servidor)
    alteracoes = {
        **anterior,
        "rollback_instancia": atual,
    }
    restaurado = _atualizar_registro_servidor(server_id, alteracoes)
    return {
        "ok": True,
        "servidor": servidores_service._resumir_servidor(restaurado),
        "servidor_parado": estava_rodando,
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
    if str(versao_mc or "").strip() != str(servidor.get("versao_mc") or "").strip():
        raise ValueError(
            "Modpacks personalizados devem usar a versão Minecraft atual desta instância."
        )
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

    backup = None
    if limpar_mods_antigos:
        backup = _criar_backup_instancia(
            Path(servidor.get("pasta") or ""), Path(servidor.get("pasta") or "")
        )
        jars_a_preservar = {
            origem.name
            for origem_servidor, origem in servidores_selecionados
            if str(origem_servidor.get("id")) == server_id
        }
        for arq in pasta_mods.glob("*.jar"):
            if arq.name not in jars_a_preservar:
                _remover_arquivo_mod(arq)

    salvos: List[str] = []

    # 1) Arquivos .jar enviados diretamente
    for item in arquivos_upload:
        nome_limpo = Path(re.sub(r"[^a-zA-Z0-9._-]+", "_", str(item.get("filename", "")))).name
        if not nome_limpo.endswith(".jar"):
            continue
        dados_bytes = item.get("content", b"")
        if dados_bytes:
            _gravar_arquivo_mod(pasta_mods / nome_limpo, dados_bytes)
            salvos.append(nome_limpo)

    # 2) Reaproveitamento explícito de mods autorizados no servidor de origem.
    for _, origem in servidores_selecionados:
        destino = pasta_mods / origem.name
        _gravar_arquivo_mod(destino, origem.read_bytes())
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
        "backup": backup,
    }


def listar_mods_servidor(usuario: Dict[str, Any], server_id: str) -> Dict[str, Any]:
    servidor = servidores_service.obter_servidor_para_usuario(usuario, server_id)
    permissoes = servidores_service.permissoes_servidor_para_usuario(servidor, usuario)
    if "visao-geral" not in permissoes:
        raise PermissionError("Você não tem permissão para visualizar os mods deste servidor.")
    pasta_mods = _pasta_mods_servidor(servidor)

    mods: List[Dict[str, Any]] = []
    arquivos = [*pasta_mods.glob("*.jar"), *pasta_mods.glob("*.jar.disabled")]
    for arq in sorted(arquivos, key=lambda x: x.name.lower()):
        st = arq.stat()
        ativo = not arq.name.lower().endswith(".disabled")
        mods.append({
            "arquivo": arq.name,
            "nome": arq.name.removesuffix(".disabled"),
            "ativo": ativo,
            "tamanho_mb": st.st_size / (1024 * 1024),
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

    _remover_arquivo_mod(alvo_jar)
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


def limpar_modpack_servidor(usuario: Dict[str, Any], server_id: str) -> Dict[str, Any]:
    servidor = _obter_servidor_autorizado(server_id, usuario)
    pasta_mods = _pasta_mods_servidor(servidor)
    removidos = []
    for padrao in ("*.jar", "*.jar.disabled"):
        for arquivo in pasta_mods.glob(padrao):
            _remover_arquivo_mod(arquivo)
            removidos.append(arquivo.name)

    dados_modpack = {
        "origem": "nenhum",
        "nome_modpack": None,
        "versao_mc": servidor.get("versao_mc"),
        "slug_ou_arquivo": None,
        "total_mods": 0,
    }
    servidor_atualizado = _atualizar_metadados_modpack(server_id, dados_modpack)
    return {
        "ok": True,
        "removidos": removidos,
        "servidor": servidores_service._resumir_servidor(servidor_atualizado),
    }


def exportar_modpack_cliente(
    usuario: Dict[str, Any], server_id: str
) -> tuple[bytes, str, int]:
    servidor = servidores_service.obter_servidor_para_usuario(usuario, server_id)
    permissoes = servidores_service.permissoes_servidor_para_usuario(servidor, usuario)
    if not {"visao-geral", "controlar-servidor", "mods"}.intersection(permissoes):
        raise PermissionError("Você não tem permissão para baixar o modpack deste servidor.")
    pasta_mods = _pasta_mods_servidor(servidor)
    mods = [
        arquivo for arquivo in sorted(pasta_mods.glob("*.jar"), key=lambda p: p.name.lower())
        if not any(tag in arquivo.name.lower() for tag in MODS_APENAS_SERVIDOR)
    ]
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as pacote:
        for arquivo in mods:
            pacote.write(arquivo, arcname=arquivo.name)
        versao = servidor.get("versao_mc") or "não informada"
        loader = servidor.get("loader") or "não informado"
        pacote.writestr(
            "LEIA-ME.txt",
            (
                f"Mods para {servidor.get('nome') or 'servidor Minecraft'}\n"
                f"Minecraft: {versao}\n"
                f"Loader: {loader}\n\n"
                "Instale o loader indicado e extraia os arquivos .jar na pasta .minecraft/mods.\n"
                "Mods exclusivos de servidor não são incluídos.\n"
            ),
        )
    nome = re.sub(
        r"[^a-zA-Z0-9_-]+", "-", str(servidor.get("nome") or "modpack")
    ).strip("-") or "modpack"
    versao_nome = re.sub(r"[^a-zA-Z0-9._-]+", "-", str(versao)).strip("-")
    return buffer.getvalue(), f"{nome}_{versao_nome}_cliente.zip", len(mods)


def verificar_diorama(usuario: Dict[str, Any], server_id: str) -> Dict[str, bool]:
    servidor = servidores_service.obter_servidor_para_usuario(usuario, server_id)
    permissoes = servidores_service.permissoes_servidor_para_usuario(servidor, usuario)
    if "visao-geral" not in permissoes:
        raise PermissionError("Você não tem permissão para visualizar o mapa deste servidor.")
    pasta_mods = Path(servidor.get("pasta") or "") / "mods"
    instalado = pasta_mods.is_dir() and any(
        arquivo.is_file()
        and "diorama" in arquivo.name.lower()
        and arquivo.name.lower().endswith((".jar", ".jar.disabled"))
        for arquivo in pasta_mods.iterdir()
    )
    return {"instalado": instalado}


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
                "servidor_nome": str(servidor.get("nome") or servidor.get("id") or ""),
                "arquivo": jar.name,
                "caminho": f"{servidor.get('id')}/{jar.name}",
            })
            if len(itens) >= 200:
                return itens
    return itens


