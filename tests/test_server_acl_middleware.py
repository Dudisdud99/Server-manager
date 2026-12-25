import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from main import app
from routers import servidor as servidor_router
from routers import servidores as servidores_router
from services import auth_service, servidores_service


class ServerAclMiddlewareTests(unittest.TestCase):
    def test_usuario_com_permissao_de_controle_pode_ver_status_no_hub(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            registro = Path(temp_dir) / "servidores.json"
            registro.write_text(json.dumps([{
                "id": "servidor-alice",
                "crafty_server_id": "crafty-123",
                "dono": "alice",
                "pasta": temp_dir,
                "usuarios_minecraft": {
                    "bob": ["controlar-servidor"],
                },
            }]), encoding="utf-8")
            token = "token-status-hub"
            sessao = {
                "username": "bob",
                "role": "operador",
                "permissoes_sistema": ["minecraft"],
                "expira_em": float("inf"),
            }
            cliente_crafty = type("ClienteFake", (), {
                "obter_status_servidor": AsyncMock(return_value={
                    "online": True,
                    "jogadores_online": 3,
                    "jogadores_max": 20,
                }),
            })()

            with (
                patch.object(servidores_service, "ARQUIVO_SERVIDORES", registro),
                patch.dict(auth_service.SESSOES_ATIVAS, {token: sessao}),
                patch.object(servidores_router, "CraftyClient", return_value=cliente_crafty),
                TestClient(app) as client,
            ):
                resposta = client.get(
                    "/api/servidores/servidor-alice/status",
                    headers={"Authorization": f"Bearer {token}"},
                )

        self.assertEqual(resposta.status_code, 200)
        self.assertTrue(resposta.json()["online"])
        self.assertEqual(resposta.json()["jogadores_online"], 3)

    def test_usuario_autorizado_inicia_servidor_e_operacao_nao_concedida_e_negada(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            registro = Path(temp_dir) / "servidores.json"
            registro.write_text(json.dumps([{
                "id": "servidor-alice",
                "crafty_server_id": "crafty-123",
                "dono": "alice",
                "pasta": temp_dir,
                "usuarios_minecraft": {
                    "bob": ["controlar-servidor"],
                },
            }]), encoding="utf-8")
            token = "token-acl-teste"
            sessao = {
                "username": "bob",
                "role": "operador",
                "permissoes_sistema": ["minecraft"],
                "expira_em": float("inf"),
            }

            with (
                patch.object(servidores_service, "ARQUIVO_SERVIDORES", registro),
                patch.dict(auth_service.SESSOES_ATIVAS, {token: sessao}),
                patch.object(
                    servidor_router.crafty,
                    "executar_acao",
                    new_callable=AsyncMock,
                    return_value={"ok": True},
                ) as executar_acao,
                TestClient(app) as client,
            ):
                headers = {
                    "Authorization": f"Bearer {token}",
                    "X-Server-ID": "servidor-alice",
                }
                resposta = client.post(
                    "/api/servidor/acao/start_server", headers=headers
                )
                resposta_negada = client.get(
                    "/api/servidor/status", headers=headers
                )

        self.assertEqual(resposta.status_code, 200)
        executar_acao.assert_awaited_once_with("start_server")
        self.assertEqual(resposta_negada.status_code, 403)


if __name__ == "__main__":
    unittest.main()
