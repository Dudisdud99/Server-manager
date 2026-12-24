import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from fastapi import HTTPException
from services import backups_service


class BackupsServiceTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.servidor = Path(self.temp_dir.name) / "servidor-teste"
        self.servidor.mkdir()

    def test_listagem_usa_a_pasta_de_backup_do_servidor_atual(self):
        pasta_backups = self.servidor / "backups"
        pasta_backups.mkdir()
        (pasta_backups / "completo_teste.tar.gz").write_bytes(b"backup")

        with patch.object(
            backups_service, "obter_pasta_servidor_mc", return_value=self.servidor
        ):
            dados = backups_service.listar_backups()

        self.assertEqual(dados["pasta"], str(pasta_backups))
        self.assertEqual([item["nome"] for item in dados["backups"]], ["completo_teste.tar.gz"])

    def test_criacao_grava_o_arquivo_na_pasta_do_servidor_selecionado(self):
        (self.servidor / "world").mkdir()
        with (
            patch.object(
                backups_service,
                "obter_pasta_servidor_mc",
                return_value=self.servidor,
            ),
            patch.object(
                backups_service.subprocess,
                "run",
                return_value=subprocess.CompletedProcess([], 0, "", ""),
            ) as executar,
        ):
            resultado = backups_service.criar_backup("mundo", "teste")

        self.assertTrue(resultado["ok"])
        comando = executar.call_args.args[0]
        self.assertEqual(Path(comando[4]).parent, self.servidor / "backups")
        self.assertEqual(comando[6], str(self.servidor))

    def test_criacao_da_pasta_sem_permissao_usa_sudo_e_exibe_falha(self):
        pasta_backups = self.servidor / "backups"
        mkdir_original = Path.mkdir

        def negar_mkdir_sem_privilegio(caminho, *args, **kwargs):
            if caminho == pasta_backups:
                raise PermissionError("sem permissão")
            return mkdir_original(caminho, *args, **kwargs)

        def negar_sudo(comando, **kwargs):
            return subprocess.CompletedProcess(comando, 1, "", "sudo não autorizado")

        with (
            patch.object(Path, "mkdir", new=negar_mkdir_sem_privilegio),
            patch.object(backups_service.subprocess, "run", side_effect=negar_sudo),
            patch.object(
                backups_service,
                "obter_pasta_servidor_mc",
                return_value=self.servidor,
            ),
        ):
            with self.assertRaises(HTTPException) as erro:
                backups_service._garantir_pasta_backups()

        self.assertEqual(erro.exception.status_code, 500)
        self.assertIn("sudo não autorizado", erro.exception.detail)


if __name__ == "__main__":
    unittest.main()
