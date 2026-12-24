import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import main
from services import extras_service
from services.auth_service import criar_sessao


class ExtrasIsolationTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.config_path = Path(self.temp_dir.name) / "extras.json"
        self.patch_arquivo = patch.object(
            extras_service, "ARQUIVO_EXTRAS", self.config_path
        )
        self.patch_arquivo.start()
        self.addCleanup(self.patch_arquivo.stop)

    def test_configuracao_do_mapa_e_separada_por_servidor(self):
        async def salvar(url, server_id):
            with patch.object(
                extras_service,
                "obter_servidor_atual",
                return_value={"id": server_id},
            ):
                return await extras_service.svc_salvar_config_mapa(
                    extras_service.UrlMapaPayload(url_diorama=url)
                )

        async def obter(server_id):
            with patch.object(
                extras_service,
                "obter_servidor_atual",
                return_value={"id": server_id},
            ):
                return await extras_service.svc_obter_config_mapa()

        asyncio.run(salvar("http://127.0.0.1:8101", "servidor-a"))
        asyncio.run(salvar("http://127.0.0.1:8102", "servidor-b"))

        self.assertEqual(
            asyncio.run(obter("servidor-a"))["url_diorama"],
            "http://127.0.0.1:8101",
        )
        self.assertEqual(
            asyncio.run(obter("servidor-b"))["url_diorama"],
            "http://127.0.0.1:8102",
        )
        self.assertEqual(
            json.loads(self.config_path.read_text(encoding="utf-8"))["mapas_por_servidor"],
            {
                "servidor-a": "http://127.0.0.1:8101",
                "servidor-b": "http://127.0.0.1:8102",
            },
        )

    def test_configuracao_legada_do_mapa_fica_apenas_no_servidor_principal(self):
        self.config_path.write_text(
            json.dumps({"url_diorama": "http://mapa-principal:8100"}),
            encoding="utf-8",
        )

        with patch.object(extras_service, "obter_servidor_atual", return_value=None):
            principal = asyncio.run(extras_service.svc_obter_config_mapa())
        with patch.object(
            extras_service,
            "obter_servidor_atual",
            return_value={"id": "servidor-teste"},
        ):
            teste = asyncio.run(extras_service.svc_obter_config_mapa())

        self.assertEqual(principal["url_diorama"], "http://mapa-principal:8100")
        self.assertEqual(teste["url_diorama"], "")

    def test_exportacao_de_mods_usa_pasta_do_servidor_atual(self):
        pasta_mods = Path(self.temp_dir.name) / "mods"
        pasta_mods.mkdir()
        (pasta_mods / "mod-teste.jar").write_bytes(b"mod")

        with patch.object(extras_service, "obter_pasta_servidor_mc", return_value=Path(self.temp_dir.name)):
            dados = asyncio.run(extras_service.svc_listar_mods_pacote())

        self.assertEqual([mod["nome"] for mod in dados["mods"]], ["mod-teste.jar"])
        self.assertEqual(dados["pasta"], str(pasta_mods))

    def test_proxy_do_mapa_exige_sessao_e_emite_cookie_limitado_ao_servidor(self):
        token = criar_sessao("alice", {"role": "admin"})

        async def exercitar_rotas():
            transport = httpx.ASGITransport(app=main.app)
            async with httpx.AsyncClient(
                transport=transport, base_url="http://testserver"
            ) as client:
                sem_sessao = await client.get(
                    "/mapa-diorama/servidor/servidor-teste/"
                )
                client.cookies.set(
                    "mc_mapa_token",
                    token,
                    path="/mapa-diorama/servidor/servidor-teste/",
                )
                with (
                    patch.object(
                        main.servidores_service,
                        "obter_servidor_para_usuario",
                        side_effect=PermissionError,
                    )
                ):
                    sem_permissao = await client.get(
                        "/mapa-diorama/servidor/servidor-teste/"
                    )
                with (
                    patch.object(
                        main.servidores_service,
                        "obter_servidor_para_usuario",
                        return_value={"id": "servidor-teste", "dono": "alice"},
                    ),
                    patch.object(extras_service, "_carregar_config_extras", return_value={}),
                ):
                    mapa_sem_url = await client.get(
                        "/mapa-diorama/servidor/servidor-teste/"
                    )
                    config = await client.get(
                        "/api/extras/mapa/config",
                        headers={
                            "Authorization": f"Bearer {token}",
                            "X-Server-ID": "servidor-teste",
                        },
                    )
                return sem_sessao, sem_permissao, mapa_sem_url, config

        sem_sessao, sem_permissao, mapa_sem_url, config = asyncio.run(exercitar_rotas())

        self.assertEqual(sem_sessao.status_code, 401)
        self.assertEqual(sem_permissao.status_code, 403)
        self.assertEqual(mapa_sem_url.status_code, 409)
        self.assertIn("mc_mapa_token", config.headers["set-cookie"])
        self.assertIn("/mapa-diorama/servidor/servidor-teste/", config.headers["set-cookie"])


if __name__ == "__main__":
    unittest.main()
