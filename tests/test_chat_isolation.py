import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from config import CRAFTY_SERVER_ID
from services import chat_service


class ChatIsolationTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.historico = Path(self.temp_dir.name) / "historico.json"
        self.patch_arquivo = patch.object(
            chat_service, "ARQUIVO_HISTORICO_ADMIN", self.historico
        )
        self.patch_arquivo.start()
        self.addCleanup(self.patch_arquivo.stop)

    def test_historico_legado_so_aparece_no_servidor_principal(self):
        legado = [{"mensagem": "mensagem anterior"}]
        self.historico.write_text(json.dumps(legado), encoding="utf-8")

        with patch.object(
            chat_service, "obter_servidor_atual", return_value={"id": "servidor-teste"}
        ):
            self.assertEqual(chat_service._ler_historico_admin(), [])

        with patch.object(chat_service, "obter_servidor_atual", return_value=None):
            self.assertEqual(chat_service._ler_historico_admin(), legado)

    def test_mensagem_administrativa_fica_no_historico_do_servidor_atual(self):
        with patch.object(
            chat_service, "obter_servidor_atual", return_value={"id": "servidor-teste"}
        ):
            chat_service.registrar_mensagem_admin("Admin", "", "somente teste")
            self.assertEqual(
                chat_service._ler_historico_admin()[0]["mensagem"],
                "somente teste",
            )

        dados = json.loads(self.historico.read_text(encoding="utf-8"))
        self.assertEqual(dados["por_servidor"]["servidor-teste"][0]["mensagem"], "somente teste")
        self.assertNotIn(CRAFTY_SERVER_ID, dados["por_servidor"])


if __name__ == "__main__":
    unittest.main()
