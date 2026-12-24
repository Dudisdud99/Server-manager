import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from services import auth_service
from services import servidores_service


class AuthPermissionTests(unittest.TestCase):
    def test_migra_permissoes_legadas_para_acessos_globais(self):
        permissoes = auth_service.obter_permissoes_sistema({
            "role": "operador",
            "permissoes": ["chat", "servidor-ubuntu"],
        })

        self.assertEqual(permissoes, ["minecraft", "servidor-ubuntu"])

    def test_permissoes_de_energia_sao_independentes_do_acesso_ubuntu(self):
        sessao = {
            "role": "operador",
            "permissoes_sistema": ["reiniciar-pc"],
        }

        self.assertTrue(auth_service.verificar_permissao_rota("/api/ubuntu/energia", sessao))
        self.assertFalse(auth_service.verificar_permissao_rota("/api/ubuntu/metricas", sessao))
        navegacao = auth_service.montar_navegacao_usuario(sessao)
        self.assertEqual(navegacao["abas_ubuntu"], ["ubuntu-energia"])

    def test_painel_minecraft_nao_concede_acesso_a_ubuntu(self):
        sessao = {
            "role": "operador",
            "permissoes_sistema": ["minecraft"],
        }

        self.assertTrue(auth_service.verificar_permissao_rota("/api/servidores", sessao))
        self.assertFalse(auth_service.verificar_permissao_rota("/api/ubuntu/arquivos/listar", sessao))

    def test_rotas_minecraft_exigem_permissao_especifica_do_servidor(self):
        self.assertEqual(
            servidores_service.permissao_requerida_para_rota(
                "/api/servidor/acao/start_server", "POST"
            ),
            "controlar-servidor",
        )
        self.assertEqual(
            servidores_service.permissao_requerida_para_rota(
                "/api/chat/historico", "GET"
            ),
            "chat",
        )
        self.assertEqual(
            servidores_service.permissao_requerida_para_rota(
                "/api/jogadores/uuid", "GET"
            ),
            "inventarios",
        )


if __name__ == "__main__":
    unittest.main()
