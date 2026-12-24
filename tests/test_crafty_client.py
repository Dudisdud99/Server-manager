import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from services.crafty_client import CraftyClient
from services import servidores_service
from services.servidor_context import definir_servidor_atual, restaurar_servidor_atual


class CraftyClientTests(unittest.TestCase):
    def test_token_ausente_gera_erro_de_configuracao_acionavel(self):
        with patch("services.crafty_client.CRAFTY_TOKEN", "  "):
            with self.assertRaisesRegex(RuntimeError, r"CRAFTY_TOKEN não configurado"):
                CraftyClient().headers

    def test_token_e_removido_de_espacos_externos_antes_de_montar_header(self):
        with patch("services.crafty_client.CRAFTY_TOKEN", "  token-teste  "):
            self.assertEqual(
                CraftyClient().headers["Authorization"],
                "Bearer token-teste",
            )

    def test_erro_http_do_crafty_inclui_detalhe_da_resposta(self):
        resposta = Mock()
        resposta.is_error = True
        resposta.status_code = 403
        resposta.reason_phrase = "Forbidden"
        resposta.json.return_value = {"error_data": "Permissão de configuração necessária"}
        cliente_http = Mock()
        cliente_http.request = AsyncMock(return_value=resposta)
        contexto_http = Mock()
        contexto_http.__aenter__ = AsyncMock(return_value=cliente_http)
        contexto_http.__aexit__ = AsyncMock(return_value=False)
        cliente = CraftyClient()

        with (
            patch("services.crafty_client.CRAFTY_TOKEN", "token-teste"),
            patch("services.crafty_client.httpx.AsyncClient", return_value=contexto_http),
            self.assertRaisesRegex(
                RuntimeError,
                "HTTP 403 ao testar: Permissão de configuração necessária",
            ),
        ):
            asyncio.run(cliente._request("GET", "/api/v2/servers", "testar", 5.0))

    def test_exclusao_crafty_solicita_remocao_dos_arquivos(self):
        resposta = Mock()
        resposta.is_error = False
        resposta.status_code = 200
        resposta.json.return_value = {"status": "ok"}
        cliente_http = Mock()
        cliente_http.request = AsyncMock(return_value=resposta)
        contexto_http = Mock()
        contexto_http.__aenter__ = AsyncMock(return_value=cliente_http)
        contexto_http.__aexit__ = AsyncMock(return_value=False)
        cliente = CraftyClient()

        with (
            patch("services.crafty_client.CRAFTY_TOKEN", "token-teste"),
            patch("services.crafty_client.httpx.AsyncClient", return_value=contexto_http),
        ):
            resultado = asyncio.run(cliente.deletar_servidor("crafty-123"))

        self.assertEqual(resultado, {"status": "ok"})
        self.assertEqual(
            cliente_http.request.await_args.args[:2],
            ("DELETE", f"{cliente.base_url}/api/v2/servers/crafty-123?files=true"),
        )

    def test_comando_do_console_e_enviado_com_content_type_de_texto(self):
        resposta = Mock()
        resposta.is_error = False
        resposta.status_code = 200
        resposta.json.return_value = {"status": "ok"}
        cliente_http = Mock()
        cliente_http.request = AsyncMock(return_value=resposta)
        contexto_http = Mock()
        contexto_http.__aenter__ = AsyncMock(return_value=cliente_http)
        contexto_http.__aexit__ = AsyncMock(return_value=False)
        cliente = CraftyClient()
        contexto_servidor = definir_servidor_atual({
            "id": "mundo-teste",
            "crafty_server_id": "crafty-123",
        })

        try:
            with (
                patch("services.crafty_client.CRAFTY_TOKEN", "token-teste"),
                patch("services.crafty_client.httpx.AsyncClient", return_value=contexto_http),
            ):
                asyncio.run(cliente.enviar_comando("list"))
        finally:
            restaurar_servidor_atual(contexto_servidor)

        chamada = cliente_http.request.await_args
        self.assertEqual(chamada.kwargs["headers"]["Content-Type"], "text/plain")
        self.assertEqual(chamada.kwargs["content"], "list")

    def test_resolve_e_persiste_id_crafty_de_registro_legado_pelo_nome(self):
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "servidores.json"
            arquivo.write_text(json.dumps([{
                "id": "mundo-teste-123",
                "nome": "Mundo de Teste",
            }]), encoding="utf-8")
            cliente = CraftyClient()
            cliente.listar_servidores = AsyncMock(return_value=[{
                "server_id": "crafty-uuid",
                "name": "Mundo de Teste",
            }])
            contexto = definir_servidor_atual({
                "id": "mundo-teste-123",
                "nome": "Mundo de Teste",
            })
            try:
                with patch.object(servidores_service, "ARQUIVO_SERVIDORES", arquivo):
                    server_id = asyncio.run(cliente.obter_id_servidor())
            finally:
                restaurar_servidor_atual(contexto)

            self.assertEqual(server_id, "crafty-uuid")
            salvo = json.loads(arquivo.read_text(encoding="utf-8"))
            self.assertEqual(salvo[0]["crafty_server_id"], "crafty-uuid")

    def test_nao_escolhe_instancia_quando_nome_crafty_nao_e_unico(self):
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "servidores.json"
            arquivo.write_text(json.dumps([{
                "id": "mundo-teste-123",
                "nome": "Mundo de Teste",
            }]), encoding="utf-8")
            cliente = CraftyClient()
            cliente.listar_servidores = AsyncMock(return_value=[
                {"server_id": "crafty-1", "name": "Mundo de Teste"},
                {"server_id": "crafty-2", "name": "Mundo de Teste"},
            ])
            contexto = definir_servidor_atual({
                "id": "mundo-teste-123",
                "nome": "Mundo de Teste",
            })
            try:
                with (
                    patch.object(servidores_service, "ARQUIVO_SERVIDORES", arquivo),
                    self.assertRaisesRegex(RuntimeError, "mais de uma instância"),
                ):
                    asyncio.run(cliente.obter_id_servidor())
            finally:
                restaurar_servidor_atual(contexto)

            salvo = json.loads(arquivo.read_text(encoding="utf-8"))
            self.assertNotIn("crafty_server_id", salvo[0])


if __name__ == "__main__":
    unittest.main()
