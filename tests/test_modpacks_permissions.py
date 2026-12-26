import asyncio
import io
import json
import subprocess
import sys
import tempfile
import unittest
import urllib.parse
import zipfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from services import modpacks_service, modrinth_search_service, servidores_service


class ModpackPermissionTests(unittest.TestCase):
    def test_busca_modrinth_envia_facetas_sem_aspas_extras(self):
        with patch.object(
            modrinth_search_service,
            "_http_json",
            return_value={
                "hits": [{
                    "project_id": "project-id",
                    "slug": "adrenaline",
                    "title": "Adrenaline",
                }],
                "total_hits": 37,
            },
        ) as http_json:
            resultados = modrinth_search_service.buscar_modrinth(
                "Adrenaline",
                versao_mc="1.20.1",
                loader="fabric",
                limite=10,
                offset=10,
                tipo="modpack",
            )

        url = http_json.call_args.args[0]
        params = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        facets = json.loads(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["facets"][0])
        self.assertEqual(
            facets,
            [["project_type:modpack"], ["versions:1.20.1"], ["categories:fabric"]],
        )
        self.assertEqual((params["limit"], params["offset"]), (["10"], ["10"]))
        self.assertEqual(resultados["total"], 37)
        self.assertEqual(resultados["resultados"][0]["project_id"], "project-id")

    def test_busca_de_mods_usa_faceta_de_tipo_mod(self):
        with patch.object(modrinth_search_service, "_http_json", return_value={"hits": []}) as http_json:
            modrinth_search_service.buscar_modrinth(
                "Sodium",
                versao_mc="1.20.1",
                loader="fabric",
                tipo="mod",
            )

        url = http_json.call_args.args[0]
        facets = json.loads(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["facets"][0])
        self.assertEqual(
            facets,
            [["project_type:mod"], ["versions:1.20.1"], ["categories:fabric"]],
        )

    def test_busca_modrinth_aplica_categoria_ambiente_e_ordenacao(self):
        with patch.object(
            modrinth_search_service,
            "_http_json",
            return_value={
                "hits": [{"title": f"Mod {i}"} for i in range(20)],
                "total_hits": 301,
            },
        ) as http_json:
            resultado = modrinth_search_service.buscar_modrinth(
                "create",
                versao_mc="26.2",
                loader="fabric",
                categoria="technology",
                ambiente="server",
                limite=20,
                offset=280,
                ordenar="downloads",
            )

        params = urllib.parse.parse_qs(urllib.parse.urlparse(http_json.call_args.args[0]).query)
        self.assertEqual(params["index"], ["downloads"])
        self.assertEqual((params["limit"], params["offset"]), (["20"], ["280"]))
        self.assertEqual(
            json.loads(params["facets"][0]),
            [
                ["project_type:mod"],
                ["versions:26.2"],
                ["categories:fabric"],
                ["categories:technology"],
                ["server_side:required"],
            ],
        )
        self.assertEqual((len(resultado["resultados"]), resultado["total"]), (20, 301))

    def test_gravacao_de_mod_faz_fallback_para_sudo_quando_pasta_nao_permite_escrita(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir)
            destino_temporario = pasta_mods / ".teste.jar.download"
            write_bytes_original = Path.write_bytes

            def negar_temporario(caminho, conteudo):
                if caminho == destino_temporario:
                    raise PermissionError("sem permissão")
                return write_bytes_original(caminho, conteudo)

            with (
                patch.object(Path, "write_bytes", new=negar_temporario),
                patch.object(
                    modpacks_service.subprocess,
                    "run",
                    return_value=subprocess.CompletedProcess([], 0, b"", b""),
                ) as executar,
            ):
                modpacks_service._gravar_mods(pasta_mods, {"teste.jar": b"conteudo"}, limpar=False)

        self.assertEqual(executar.call_args.args[0][:3], ["sudo", "-n", "tee"])
        self.assertTrue(executar.call_args.args[0][3].endswith("teste.jar"))
        self.assertEqual(executar.call_args.kwargs["input"], b"conteudo")

    def test_instalacao_substitui_mods_ativos_e_desativados(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "antigo.jar").write_bytes(b"old")
            (pasta_mods / "desativado.jar.disabled").write_bytes(b"disabled")
            servidor = {"id": "teste", "pasta": temp_dir, "versao_mc": "1.20.1", "loader": "fabric"}
            arquivo_modpack = io.BytesIO()
            with zipfile.ZipFile(arquivo_modpack, "w") as pacote:
                pacote.writestr("modrinth.index.json", json.dumps({
                    "files": [
                        {
                            "path": "mods/modpack.jar",
                            "downloads": ["https://example.test/modpack.jar"],
                        },
                        {
                            "path": "mods/client-only.jar",
                            "downloads": ["https://example.test/client-only.jar"],
                            "env": {"server": "unsupported"},
                        },
                    ]
                }))
            respostas = [
                {"id": "projeto", "slug": "modpack-teste", "title": "Modpack Teste", "project_type": "modpack"},
                [{
                    "game_versions": ["1.20.1"],
                    "loaders": ["fabric"],
                    "files": [{
                        "primary": True,
                        "filename": "modpack.mrpack",
                        "url": "https://example.test/modpack.jar",
                    }],
                }],
            ]
            with (
                patch.object(modpacks_service, "_obter_servidor_autorizado", return_value=servidor),
                patch.object(modpacks_service, "_http_json", side_effect=respostas),
                patch.object(
                    modpacks_service,
                    "_http_bytes",
                    side_effect=[arquivo_modpack.getvalue(), b"novo mod"],
                ) as http_bytes,
                patch.object(modpacks_service, "_atualizar_metadados_modpack", return_value=servidor),
                patch.object(servidores_service, "_resumir_servidor", return_value=servidor),
            ):
                resultado = asyncio.run(modpacks_service.instalar_modpack_modrinth(
                    usuario={"username": "alice"},
                    server_id="teste",
                    projeto_id_ou_slug="modpack-teste",
                    limpar_mods_antigos=True,
                ))

            self.assertEqual(resultado["mods_instalados"], ["modpack.jar"])
            self.assertEqual(sorted(path.name for path in pasta_mods.iterdir()), ["modpack.jar"])
            self.assertEqual(http_bytes.call_count, 2)

    def test_falha_no_download_preserva_mods_atuais(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "atual.jar").write_bytes(b"current")
            servidor = {"id": "teste", "pasta": temp_dir, "versao_mc": "1.20.1", "loader": "fabric"}
            respostas = [
                {"id": "projeto", "slug": "modpack-teste", "title": "Modpack Teste", "project_type": "modpack"},
                [{
                    "game_versions": ["1.20.1"],
                    "loaders": ["fabric"],
                    "files": [{
                        "primary": True,
                        "filename": "modpack.jar",
                        "url": "https://example.test/modpack.jar",
                    }],
                }],
            ]
            with (
                patch.object(modpacks_service, "_obter_servidor_autorizado", return_value=servidor),
                patch.object(modpacks_service, "_http_json", side_effect=respostas),
                patch.object(modpacks_service, "_http_bytes", side_effect=RuntimeError("download failed")),
            ):
                with self.assertRaisesRegex(RuntimeError, "download failed"):
                    asyncio.run(modpacks_service.instalar_modpack_modrinth(
                        usuario={"username": "alice"},
                        server_id="teste",
                        projeto_id_ou_slug="modpack-teste",
                        limpar_mods_antigos=True,
                    ))

            self.assertEqual([path.name for path in pasta_mods.iterdir()], ["atual.jar"])

    def test_limpar_modpack_remove_jars_e_preserva_arquivos_nao_mod(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "ativo.jar").write_bytes(b"mod")
            (pasta_mods / "desativado.jar.disabled").write_bytes(b"mod desativado")
            (pasta_mods / "notas.txt").write_text("keep", encoding="utf-8")
            servidor = {"id": "teste", "pasta": temp_dir, "versao_mc": "1.20.1"}
            with (
                patch.object(modpacks_service, "_obter_servidor_autorizado", return_value=servidor),
                patch.object(modpacks_service, "_atualizar_metadados_modpack", return_value=servidor),
                patch.object(servidores_service, "_resumir_servidor", return_value=servidor),
            ):
                resultado = modpacks_service.limpar_modpack_servidor({"username": "alice"}, "teste")

            self.assertCountEqual(
                resultado["removidos"], ["ativo.jar", "desativado.jar.disabled"]
            )
            self.assertEqual([path.name for path in pasta_mods.iterdir()], ["notas.txt"])

    def test_exportacao_cliente_exclui_mods_de_servidor(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "sodium.jar").write_bytes(b"client")
            (pasta_mods / "diorama.jar").write_bytes(b"server")
            servidor = {
                "id": "teste",
                "nome": "Servidor Teste",
                "pasta": temp_dir,
                "versao_mc": "1.20.1",
                "loader": "fabric",
            }
            with (
                patch.object(servidores_service, "obter_servidor_para_usuario", return_value=servidor),
                patch.object(
                    servidores_service,
                    "permissoes_servidor_para_usuario",
                    return_value=["visao-geral"],
                ),
            ):
                conteudo, nome, total = modpacks_service.exportar_modpack_cliente(
                    {"username": "alice"}, "teste"
                )

            with zipfile.ZipFile(io.BytesIO(conteudo)) as pacote:
                self.assertEqual(set(pacote.namelist()), {"sodium.jar", "LEIA-ME.txt"})
                self.assertIn("1.20.1", pacote.read("LEIA-ME.txt").decode())
            self.assertEqual(total, 1)
            self.assertTrue(nome.endswith("_cliente.zip"))

    def test_exportacao_cliente_permite_apenas_permissao_de_controle(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "sodium.jar").write_bytes(b"client")
            servidor = {
                "id": "teste",
                "nome": "Servidor Teste",
                "pasta": temp_dir,
                "versao_mc": "1.20.1",
                "loader": "fabric",
            }
            with (
                patch.object(servidores_service, "obter_servidor_para_usuario", return_value=servidor),
                patch.object(
                    servidores_service,
                    "permissoes_servidor_para_usuario",
                    return_value=["controlar-servidor"],
                ),
            ):
                conteudo, _, total = modpacks_service.exportar_modpack_cliente(
                    {"username": "alice"}, "teste"
                )

            with zipfile.ZipFile(io.BytesIO(conteudo)) as pacote:
                self.assertIn("sodium.jar", pacote.namelist())
            self.assertEqual(total, 1)

    def test_criar_servidor_com_modpack_usa_versao_compativel_selecionada(self):
        servidor = {"id": "novo-servidor", "nome": "Novo"}
        resumo = {"id": "novo-servidor", "nome": "Novo", "versao_mc": "1.20.1"}
        projeto = {"id": "project-id", "slug": "pack-teste", "title": "Pack de teste"}
        versao = {"id": "version-id"}
        instalacao = {
            "servidor": resumo,
            "mods_instalados": ["mod.jar"],
        }
        with (
            patch.object(
                modpacks_service,
                "_obter_projeto_e_versao",
                return_value=(projeto, versao, "1.20.1", "fabric"),
            ),
            patch.object(
                servidores_service,
                "criar_servidor",
                new=AsyncMock(return_value=servidor),
            ) as criar_servidor,
            patch.object(
                modpacks_service,
                "instalar_modpack_modrinth",
                new=AsyncMock(return_value=instalacao),
            ) as instalar_modpack,
        ):
            resultado = asyncio.run(modpacks_service.criar_servidor_com_modpack(
                usuario={"username": "alice"},
                nome="Novo",
                projeto_id_ou_slug="pack-teste",
                versao_mc="1.20.1",
                loader="fabric",
                versao_id="version-id",
                aceitar_eula=True,
                visivel_comunidade=False,
            ))

        self.assertEqual(resultado["servidor"], resumo)
        self.assertEqual(resultado["modpack"], "Pack de teste")
        self.assertEqual(resultado["mods_instalados"], ["mod.jar"])
        instalar_modpack.assert_awaited_once()
        self.assertEqual(instalar_modpack.call_args.kwargs["server_id"], "novo-servidor")
        self.assertEqual(instalar_modpack.call_args.kwargs["versao_id"], "version-id")

    def test_lista_mods_permite_visualizacao_sem_permissao_de_edicao(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "ativo.jar").write_bytes(b"mod")
            (pasta_mods / "desativado.jar.disabled").write_bytes(b"mod")
            servidor = {"id": "teste", "pasta": temp_dir, "versao_mc": "1.20.1"}
            with (
                patch.object(servidores_service, "obter_servidor_para_usuario", return_value=servidor),
                patch.object(
                    servidores_service,
                    "permissoes_servidor_para_usuario",
                    return_value=["visao-geral"],
                ),
            ):
                resultado = modpacks_service.listar_mods_servidor({"username": "bob"}, "teste")

        self.assertEqual(
            [(mod["arquivo"], mod["ativo"]) for mod in resultado["mods"]],
            [("ativo.jar", True), ("desativado.jar.disabled", False)],
        )

    def test_criar_nova_instancia_preserva_rollback_e_copia_mundo(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            raiz = Path(temp_dir)
            pasta_antiga = raiz / "old"
            (pasta_antiga / "world").mkdir(parents=True)
            (pasta_antiga / "mods").mkdir()
            (pasta_antiga / "world" / "level.dat").write_bytes(b"world")
            (pasta_antiga / "mods" / "old.jar").write_bytes(b"old")
            servidor = {
                "id": "teste",
                "nome": "Teste",
                "dono": "alice",
                "pasta": str(pasta_antiga),
                "crafty_server_id": "old-crafty",
                "versao_mc": "1.20.1",
                "loader": "fabric",
                "porta": 25565,
                "modpack": {"nome_modpack": "Antigo"},
            }

            class CraftyMock:
                async def obter_status_servidor(self):
                    return {"online": False}

                async def criar_servidor(self, *_args, **_kwargs):
                    (raiz / "new-crafty" / "mods").mkdir(parents=True)
                    return {"new_server_id": "new-crafty"}

                async def deletar_servidor(self, _server_id):
                    return {}

            with (
                patch.object(modpacks_service, "CRAFTY_SERVERS_DIR", raiz),
                patch.object(modpacks_service, "CraftyClient", return_value=CraftyMock()),
                patch.object(
                    modpacks_service,
                    "_atualizar_registro_servidor",
                    side_effect=lambda _server_id, changes: {**servidor, **changes},
                ),
            ):
                novo, mods, backup = asyncio.run(
                    modpacks_service._criar_instancia_modpack(
                        {"username": "alice"},
                        "teste",
                        servidor,
                        "1.21.1",
                        "fabric",
                        {"nome_modpack": "Novo"},
                        {"new.jar": b"new"},
                        True,
                    )
                )

            self.assertEqual(novo["versao_mc"], "1.21.1")
            self.assertEqual(novo["rollback_instancia"]["crafty_server_id"], "old-crafty")
            self.assertEqual(mods, ["new.jar"])
            self.assertTrue((pasta_antiga / "world" / "level.dat").is_file())
            self.assertTrue((pasta_antiga / "mods" / "old.jar").is_file())
            self.assertTrue((raiz / "new-crafty" / "world" / "level.dat").is_file())
            self.assertTrue((raiz / "new-crafty" / "mods" / "new.jar").is_file())
            self.assertFalse((raiz / "new-crafty" / "mods" / "old.jar").exists())
            self.assertTrue((raiz / "new-crafty" / "backups" / backup).is_file())

    def test_lista_reutilizacao_mostra_apenas_mods_de_servidores_autorizados(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            raiz = Path(temp_dir)
            registro = raiz / "servidores.json"
            servidores = []
            for server_id in ("permitido", "negado"):
                pasta = raiz / server_id
                mods = pasta / "mods"
                mods.mkdir(parents=True)
                (mods / f"{server_id}.jar").write_bytes(b"mod")
                servidores.append({
                    "id": server_id,
                    "dono": "alice",
                    "pasta": str(pasta),
                    "usuarios_minecraft": (
                        {"bob": ["mods"]} if server_id == "permitido" else {}
                    ),
                })
            registro.write_text(json.dumps(servidores), encoding="utf-8")
            with patch.object(servidores_service, "ARQUIVO_SERVIDORES", registro):
                jars = modpacks_service.listar_jars_disponiveis_reaproveito(
                    {
                        "username": "bob",
                        "role": "operador",
                        "permissoes_sistema": ["minecraft"],
                    },
                    "permitido",
                )

        self.assertEqual(
            [(jar["servidor_id"], jar["arquivo"]) for jar in jars],
            [("permitido", "permitido.jar")],
        )


if __name__ == "__main__":
    unittest.main()
