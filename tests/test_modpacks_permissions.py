import json
import sys
import tempfile
import unittest
import urllib.parse
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from services import modpacks_service, servidores_service


class ModpackPermissionTests(unittest.TestCase):
    def test_busca_modrinth_envia_facetas_sem_aspas_extras(self):
        with patch.object(
            modpacks_service,
            "_http_json",
            return_value={
                "hits": [{
                    "project_id": "project-id",
                    "slug": "adrenaline",
                    "title": "Adrenaline",
                }]
            },
        ) as http_json:
            resultados = modpacks_service.buscar_modrinth(
                "Adrenaline",
                versao_mc="1.20.1",
                loader="fabric",
            )

        url = http_json.call_args.args[0]
        facets = json.loads(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["facets"][0])
        self.assertEqual(
            facets,
            [["project_type:modpack"], ["versions:1.20.1"], ["categories:fabric"]],
        )
        self.assertEqual(resultados[0]["project_id"], "project-id")

    def test_instalacao_substitui_mods_ativos_e_desativados(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "antigo.jar").write_bytes(b"old")
            (pasta_mods / "desativado.jar.disabled").write_bytes(b"disabled")
            servidor = {"id": "teste", "pasta": temp_dir, "versao_mc": "1.20.1"}
            respostas = [
                {"id": "projeto", "slug": "modpack-teste", "title": "Modpack Teste"},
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
                patch.object(modpacks_service, "_http_bytes", return_value=b"novo mod"),
                patch.object(modpacks_service, "_atualizar_metadados_modpack", return_value=servidor),
                patch.object(servidores_service, "_resumir_servidor", return_value=servidor),
            ):
                resultado = modpacks_service.instalar_modpack_modrinth(
                    usuario={"username": "alice"},
                    server_id="teste",
                    projeto_id_ou_slug="modpack-teste",
                    limpar_mods_antigos=True,
                )

            self.assertEqual(resultado["mods_instalados"], ["modpack.jar"])
            self.assertEqual(sorted(path.name for path in pasta_mods.iterdir()), ["modpack.jar"])

    def test_falha_no_download_preserva_mods_atuais(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            pasta_mods = Path(temp_dir) / "mods"
            pasta_mods.mkdir()
            (pasta_mods / "atual.jar").write_bytes(b"current")
            servidor = {"id": "teste", "pasta": temp_dir, "versao_mc": "1.20.1"}
            respostas = [
                {"id": "projeto", "slug": "modpack-teste", "title": "Modpack Teste"},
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
                    modpacks_service.instalar_modpack_modrinth(
                        usuario={"username": "alice"},
                        server_id="teste",
                        projeto_id_ou_slug="modpack-teste",
                        limpar_mods_antigos=True,
                    )

            self.assertEqual([path.name for path in pasta_mods.iterdir()], ["atual.jar"])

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
