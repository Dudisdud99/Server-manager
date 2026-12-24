import asyncio
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from main import app
from services import auth_service
from services.servidor_context import obter_servidor_atual
from routers import ubuntu_admin


class UbuntuPowerTests(unittest.TestCase):
    def test_desligamento_nao_consulta_registro_local_sem_instancia_no_crafty(self):
        class FakeCraftyClient:
            def __init__(self):
                self.status_ids = []
                self.saved = []
                self.actions = []

            async def listar_servidores(self):
                return [{"server_id": "crafty-online", "server_name": "Mundo ativo"}]

            async def obter_status_servidor(self):
                self.status_ids.append(obter_servidor_atual()["crafty_server_id"])
                return {"online": len(self.status_ids) == 1}

            async def enviar_comando(self, comando):
                self.saved.append(comando)

            async def executar_acao(self, acao):
                self.actions.append(acao)

        crafty = FakeCraftyClient()

        async def sem_espera(_):
            return None

        registro_local = [
            {"id": "mundo-ativo", "nome": "Mundo ativo", "crafty_server_id": "crafty-online"},
            {"id": "mundo-nao-inicializado", "nome": "Mundo não inicializado"},
        ]
        with (
            patch.object(ubuntu_admin.servidores_service, "carregar_servidores", return_value=registro_local),
            patch.object(ubuntu_admin, "CraftyClient", return_value=crafty),
            patch.object(ubuntu_admin.asyncio, "sleep", sem_espera),
        ):
            asyncio.run(ubuntu_admin.parar_servidores_minecraft())

        self.assertEqual(crafty.status_ids, ["crafty-online", "crafty-online"])
        self.assertEqual(crafty.saved, ["save-all"])
        self.assertEqual(crafty.actions, ["stop_server"])

    def test_nao_desliga_computador_se_parada_dos_servidores_falhar(self):
        token = "token-energia-teste"
        sessao = {
            "username": "admin",
            "role": "admin",
            "permissoes_sistema": ["reiniciar-pc", "desligar-pc"],
            "expira_em": float("inf"),
        }

        with (
            patch.dict(auth_service.SESSOES_ATIVAS, {token: sessao}),
            patch(
                "routers.ubuntu_admin.parar_servidores_minecraft",
                new_callable=AsyncMock,
                side_effect=PermissionError(
                    "O Crafty recusou acesso ao servidor. Verifique o CRAFTY_TOKEN."
                ),
            ),
            patch("routers.ubuntu_admin.subprocess.run") as executar_shutdown,
            TestClient(app) as client,
        ):
            resposta = client.post(
                "/api/ubuntu/energia",
                headers={"Authorization": f"Bearer {token}"},
                json={"acao": "desligar", "parar_mc_antes": True},
            )

        self.assertEqual(resposta.status_code, 502)
        self.assertIn("CRAFTY_TOKEN", resposta.json()["detail"])
        executar_shutdown.assert_not_called()


if __name__ == "__main__":
    unittest.main()
