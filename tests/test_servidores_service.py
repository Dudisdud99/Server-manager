import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from services import servidores_service


class ServidoresServiceTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.arquivo = Path(self.temp_dir.name) / "servidores.json"
        self.patch_arquivo = patch.object(
            servidores_service, "ARQUIVO_SERVIDORES", self.arquivo
        )
        self.patch_arquivo.start()
        self.addCleanup(self.patch_arquivo.stop)
        self.arquivo.write_text("[]", encoding="utf-8")

    def salvar(self, servidores):
        self.arquivo.write_text(json.dumps(servidores), encoding="utf-8")

    def test_comunidade_nao_pode_alterar_estado_do_servidor(self):
        self.salvar([{
            "id": "publico",
            "dono": "alice",
            "visivel_comunidade": True,
            "ocultado_por_admin": False,
            "ativo": False,
        }])

        with self.assertRaises(PermissionError):
            servidores_service.atualizar_estado_ativo_servidor(
                {"username": "bob", "role": "operador"},
                "publico",
                True,
            )

        estado = json.loads(self.arquivo.read_text(encoding="utf-8"))
        self.assertFalse(estado[0]["ativo"])

    def test_cota_zero_impede_provisionamento(self):
        usuario = {
            "username": "alice",
            "role": "operador",
            "criar_servidores": True,
            "max_servidores": 0,
        }

        with patch.object(servidores_service, "CraftyClient") as crafty:
            with self.assertRaisesRegex(ValueError, "Limite de servidores atingido"):
                asyncio.run(servidores_service.criar_servidor(usuario, {
                    "nome": "Teste",
                    "versao_mc": "1.21.1",
                    "loader": "fabric",
                }))

        crafty.assert_not_called()

    def test_criacao_registra_instancia_confirmada_pelo_id_retornado_pelo_crafty(self):
        usuario = {
            "username": "alice",
            "role": "operador",
            "criar_servidores": True,
            "max_servidores": 2,
        }
        with (
            patch.object(servidores_service, "CraftyClient") as crafty_class,
            patch.object(servidores_service, "escolher_porta_livre", return_value=25570),
        ):
            cliente = crafty_class.return_value
            cliente.criar_servidor = AsyncMock(return_value={"new_server_id": "crafty-new"})

            servidor = asyncio.run(servidores_service.criar_servidor(usuario, {
                "nome": "Mundo novo",
                "versao_mc": "1.21.1",
                "loader": "fabric",
                "aceitar_eula": True,
            }))

        self.assertEqual(servidor["crafty_server_id"], "crafty-new")
        self.assertEqual(
            json.loads(self.arquivo.read_text(encoding="utf-8"))[0]["crafty_server_id"],
            "crafty-new",
        )
        cliente.listar_servidores.assert_not_called()

    def test_cria_servidor_vanilla_sem_escrever_na_pasta_gerenciada_pelo_crafty(self):
        usuario = {
            "username": "alice",
            "role": "operador",
            "criar_servidores": True,
            "max_servidores": 2,
        }
        pasta_servidores_crafty = Path(self.temp_dir.name) / "servers"
        with (
            patch.object(servidores_service, "CraftyClient") as crafty_class,
            patch.object(servidores_service, "escolher_porta_livre", return_value=25570),
            patch.object(servidores_service, "CRAFTY_SERVERS_DIR", pasta_servidores_crafty),
        ):
            cliente = crafty_class.return_value
            cliente.criar_servidor = AsyncMock(return_value={"new_server_id": "crafty-new"})

            servidor = asyncio.run(servidores_service.criar_servidor(usuario, {
                "nome": "Vanilla",
                "versao_mc": "1.21.1",
                "loader": "vanilla",
                "aceitar_eula": True,
            }))

        cliente.criar_servidor.assert_awaited_once_with(
            "Vanilla", "1.21.1", "vanilla", 25570, aceitar_eula=True
        )
        self.assertEqual(servidor["loader"], "vanilla")
        pasta_servidor = pasta_servidores_crafty / "crafty-new"
        self.assertEqual(servidor["pasta"], str(pasta_servidor))
        self.assertFalse(pasta_servidor.exists())
        self.assertEqual(
            json.loads(self.arquivo.read_text(encoding="utf-8"))[0]["loader"],
            "vanilla",
        )

    def test_recusa_criacao_sem_aceite_eula_antes_de_chamar_crafty(self):
        usuario = {
            "username": "alice",
            "role": "operador",
            "criar_servidores": True,
            "max_servidores": 2,
        }
        with patch.object(servidores_service, "CraftyClient") as crafty:
            with self.assertRaisesRegex(ValueError, "Aceite o EULA"):
                asyncio.run(servidores_service.criar_servidor(usuario, {
                    "nome": "Mundo",
                    "versao_mc": "1.21.1",
                    "loader": "vanilla",
                    "aceitar_eula": False,
                }))
        crafty.assert_not_called()

    def test_excluir_servidor_apaga_instancia_no_crafty_e_registro_local(self):
        self.salvar([{
            "id": "mundo-alice",
            "crafty_server_id": "crafty-123",
            "nome": "Mundo",
            "dono": "alice",
        }])
        cliente = type("Cliente", (), {
            "listar_servidores": AsyncMock(return_value=[{"server_id": "crafty-123"}]),
            "deletar_servidor": AsyncMock(return_value={"status": "ok"}),
        })()
        with patch.object(servidores_service, "CraftyClient", return_value=cliente):
            resultado = asyncio.run(servidores_service.excluir_servidor(
                {"username": "alice", "role": "operador"},
                "mundo-alice",
            ))

        cliente.deletar_servidor.assert_awaited_once_with("crafty-123")
        self.assertTrue(resultado["crafty_excluido"])
        self.assertEqual(json.loads(self.arquivo.read_text(encoding="utf-8")), [])

    def test_excluir_servidor_limpa_registro_se_instancia_ja_sumiu_do_crafty(self):
        self.salvar([{
            "id": "mundo-alice",
            "crafty_server_id": "crafty-123",
            "nome": "Mundo",
            "dono": "alice",
        }])
        cliente = type("Cliente", (), {
            "listar_servidores": AsyncMock(return_value=[]),
            "deletar_servidor": AsyncMock(),
        })()
        with patch.object(servidores_service, "CraftyClient", return_value=cliente):
            resultado = asyncio.run(servidores_service.excluir_servidor(
                {"username": "alice", "role": "operador"},
                "mundo-alice",
            ))

        cliente.deletar_servidor.assert_not_called()
        self.assertFalse(resultado["crafty_excluido"])
        self.assertEqual(json.loads(self.arquivo.read_text(encoding="utf-8")), [])

    def test_usuario_sem_permissao_nao_pode_excluir_servidor_de_outra_pessoa(self):
        self.salvar([{
            "id": "mundo-alice",
            "crafty_server_id": "crafty-123",
            "nome": "Mundo",
            "dono": "alice",
        }])
        with patch.object(servidores_service, "CraftyClient") as crafty:
            with self.assertRaisesRegex(PermissionError, "Apenas o dono"):
                asyncio.run(servidores_service.excluir_servidor(
                    {"username": "bob", "role": "operador"},
                    "mundo-alice",
                ))
        crafty.assert_not_called()
        self.assertEqual(len(json.loads(self.arquivo.read_text(encoding="utf-8"))), 1)

    def test_falha_de_comunicacao_com_crafty_preserva_registro_local(self):
        registro = [{
            "id": "mundo-alice",
            "crafty_server_id": "crafty-123",
            "nome": "Mundo",
            "dono": "alice",
        }]
        self.salvar(registro)
        cliente = type("Cliente", (), {
            "listar_servidores": AsyncMock(side_effect=RuntimeError("Crafty indisponível")),
        })()
        with patch.object(servidores_service, "CraftyClient", return_value=cliente):
            with self.assertRaisesRegex(RuntimeError, "Crafty indisponível"):
                asyncio.run(servidores_service.excluir_servidor(
                    {"username": "alice", "role": "operador"},
                    "mundo-alice",
                ))
        self.assertEqual(json.loads(self.arquivo.read_text(encoding="utf-8")), registro)

    def test_listagem_isola_servidores_e_aplica_moderacao(self):
        patch_crafty_id = patch.object(
            servidores_service, "CRAFTY_SERVER_ID", "crafty-legacy"
        )
        patch_crafty_id.start()
        self.addCleanup(patch_crafty_id.stop)
        self.salvar([
            {
                "id": "alice-privado",
                "crafty_server_id": "crafty-legacy",
                "nome": "Privado",
                "dono": "alice",
                "visivel_comunidade": False,
                "ocultado_por_admin": False,
            },
            {
                "id": "bob-publico",
                "nome": "Público",
                "dono": "bob",
                "visivel_comunidade": True,
                "ocultado_por_admin": False,
            },
            {
                "id": "bob-oculto",
                "nome": "Oculto",
                "dono": "bob",
                "visivel_comunidade": True,
                "ocultado_por_admin": True,
            },
        ])

        alice = servidores_service.listar_servidores_para_usuario({
            "username": "alice",
            "role": "operador",
        })
        self.assertEqual(
            [srv["id"] for srv in alice["meus_servidores"]],
            ["alice-privado"],
        )
        self.assertEqual(
            [srv["id"] for srv in alice["servidores_comunidade"]],
            ["bob-publico"],
        )

        admin = servidores_service.listar_servidores_para_usuario({
            "username": "root",
            "role": "admin",
        })
        self.assertEqual(
            {srv["id"] for srv in admin["servidores_comunidade"]},
            {"alice-privado", "bob-publico", "bob-oculto"},
        )

    def test_admin_importa_servidor_legado_sem_alterar_mundo_ou_mods(self):
        pasta_servidor = Path(self.temp_dir.name) / "crafty-server"
        (pasta_servidor / "world").mkdir(parents=True)
        mods = pasta_servidor / "mods"
        mods.mkdir()
        (mods / "existing-mod.jar").write_bytes(b"existing mod")
        patch_pasta = patch.object(
            servidores_service, "PASTA_SERVIDOR_MC", pasta_servidor
        )
        patch_id = patch.object(
            servidores_service, "CRAFTY_SERVER_ID", "crafty-existing-id"
        )
        patch_pasta.start()
        patch_id.start()
        self.addCleanup(patch_pasta.stop)
        self.addCleanup(patch_id.stop)

        resultado = servidores_service.listar_servidores_para_usuario({
            "username": "admin",
            "role": "admin",
        })

        servidor = resultado["meus_servidores"][0]
        self.assertEqual(servidor["id"], "crafty-existing-id")
        self.assertEqual(
            {item["id"] for item in resultado["servidores_comunidade"]},
            {"crafty-existing-id"},
        )
        self.assertTrue((pasta_servidor / "world").is_dir())
        self.assertEqual((mods / "existing-mod.jar").read_bytes(), b"existing mod")
        registro = json.loads(self.arquivo.read_text(encoding="utf-8"))
        self.assertEqual(registro[0]["pasta"], str(pasta_servidor))

    def test_apenas_admin_pode_moderar_visibilidade(self):
        self.salvar([{
            "id": "bob-publico",
            "dono": "bob",
            "visivel_comunidade": True,
            "ocultado_por_admin": False,
        }])

        with self.assertRaises(PermissionError):
            servidores_service.moderar_visibilidade_admin(
                {"username": "alice", "role": "operador"},
                "bob-publico",
                True,
            )

        atualizado = servidores_service.moderar_visibilidade_admin(
            {"username": "root", "role": "admin"},
            "bob-publico",
            True,
        )
        self.assertTrue(atualizado["ocultado_por_admin"])

    def test_resumo_publico_omite_caminho_e_id_crafty(self):
        resumo = servidores_service._resumir_servidor({
            "id": "app-id",
            "crafty_server_id": "crafty-id",
            "pasta": "/srv/crafty/server",
            "nome": "Servidor",
            "dono": "alice",
        })

        self.assertEqual(resumo["id"], "app-id")
        self.assertNotIn("crafty_server_id", resumo)
        self.assertNotIn("pasta", resumo)

    def test_dono_pode_renomear_servidor(self):
        self.salvar([{
            "id": "servidor-alice",
            "dono": "alice",
            "nome": "Nome antigo",
        }])

        atualizado = servidores_service.renomear_servidor(
            {"username": "alice", "role": "operador"},
            "servidor-alice",
            "  Mundo de Teste  ",
        )

        self.assertEqual(atualizado["nome"], "Mundo de Teste")
        estado = json.loads(self.arquivo.read_text(encoding="utf-8"))
        self.assertEqual(estado[0]["nome"], "Mundo de Teste")

    def test_usuario_sem_permissao_nao_pode_renomear_servidor(self):
        self.salvar([{
            "id": "servidor-alice",
            "dono": "alice",
            "nome": "Nome antigo",
        }])

        with self.assertRaises(PermissionError):
            servidores_service.renomear_servidor(
                {"username": "bob", "role": "operador"},
                "servidor-alice",
                "Nome novo",
            )

        estado = json.loads(self.arquivo.read_text(encoding="utf-8"))
        self.assertEqual(estado[0]["nome"], "Nome antigo")

    def test_usuario_concedido_aparece_separado_com_permissoes_do_servidor(self):
        self.salvar([{
            "id": "servidor-alice",
            "dono": "alice",
            "nome": "Servidor da Alice",
            "usuarios_minecraft": {"bob": ["chat", "backups"]},
        }])

        resultado = servidores_service.listar_servidores_para_usuario({
            "username": "bob",
            "role": "operador",
            "permissoes_sistema": ["minecraft"],
        })

        self.assertEqual(resultado["meus_servidores"], [])
        self.assertEqual(
            [servidor["id"] for servidor in resultado["servidores_autorizados"]],
            ["servidor-alice"],
        )
        self.assertEqual(
            resultado["servidores_autorizados"][0]["permissoes_usuario"],
            ["backups", "chat"],
        )
        self.assertEqual(resultado["servidores_comunidade"], [])

    def test_lista_de_acessos_separa_concedidos_de_candidatos(self):
        self.salvar([{
            "id": "servidor-alice",
            "dono": "alice",
            "usuarios_minecraft": {
                "bob": ["chat"],
                "carol": [],
                "dave": ["permissao-invalida"],
            },
        }])
        usuarios = {
            "alice": {"role": "operador", "permissoes_sistema": ["minecraft"]},
            "bob": {"role": "operador", "permissoes_sistema": ["minecraft"]},
            "carol": {"role": "operador", "permissoes_sistema": ["minecraft"]},
            "dave": {"role": "operador", "permissoes_sistema": ["minecraft"]},
            "erin": {"role": "operador", "permissoes_sistema": ["minecraft"]},
            "frank": {"role": "operador", "permissoes_sistema": []},
            "root": {"role": "admin", "permissoes_sistema": ["minecraft"]},
        }
        dono = {"username": "alice", "role": "operador"}

        acessos = servidores_service.obter_acessos_servidor(
            dono, "servidor-alice", usuarios
        )
        disponiveis = servidores_service.obter_usuarios_disponiveis_para_acesso(
            dono, "servidor-alice", usuarios
        )

        self.assertEqual([item["username"] for item in acessos], ["bob"])
        self.assertEqual(
            [item["username"] for item in disponiveis],
            ["carol", "dave", "erin"],
        )

    def test_permite_remover_acesso_servidor_apos_remocao_do_acesso_global(self):
        self.salvar([{
            "id": "servidor-alice",
            "dono": "alice",
            "usuarios_minecraft": {"bob": ["chat"]},
        }])
        usuarios = {
            "bob": {"role": "operador", "permissoes_sistema": []},
        }

        servidores_service.atualizar_acesso_servidor(
            {"username": "alice", "role": "operador"},
            "servidor-alice",
            "bob",
            [],
            usuarios,
        )

        estado = json.loads(self.arquivo.read_text(encoding="utf-8"))
        self.assertEqual(estado[0]["usuarios_minecraft"]["bob"], [])

    def test_dono_pode_conceder_acesso_a_usuario_com_permissao_global_minecraft(self):
        self.salvar([{
            "id": "servidor-alice",
            "dono": "alice",
            "nome": "Servidor da Alice",
        }])
        usuarios = {
            "bob": {
                "role": "operador",
                "permissoes_sistema": ["minecraft"],
            },
        }

        servidores_service.atualizar_acesso_servidor(
            {"username": "alice", "role": "operador"},
            "servidor-alice",
            "bob",
            ["chat", "backups"],
            usuarios,
        )

        servidor = servidores_service.obter_servidor_para_usuario(
            {"username": "bob", "role": "operador"},
            "servidor-alice",
        )
        self.assertEqual(
            servidores_service.permissoes_servidor_para_usuario(
                servidor,
                {"username": "bob", "role": "operador"},
            ),
            ["backups", "chat"],
        )

    def test_nao_concede_acesso_a_usuario_sem_permissao_global_minecraft(self):
        self.salvar([{
            "id": "servidor-alice",
            "dono": "alice",
            "nome": "Servidor da Alice",
        }])

        with self.assertRaisesRegex(ValueError, "painel Minecraft"):
            servidores_service.atualizar_acesso_servidor(
                {"username": "alice", "role": "operador"},
                "servidor-alice",
                "bob",
                ["chat"],
                {"bob": {"role": "operador", "permissoes_sistema": []}},
            )

    def test_acesso_explicitamente_removido_nao_retorna_por_servidor_publico(self):
        self.salvar([{
            "id": "publico",
            "dono": "alice",
            "visivel_comunidade": True,
            "usuarios_minecraft": {"bob": []},
        }])
        bob = {"username": "bob", "role": "operador"}

        resultado = servidores_service.listar_servidores_para_usuario(bob)

        self.assertEqual(resultado["servidores_autorizados"], [])
        self.assertEqual(resultado["servidores_comunidade"], [])
        with self.assertRaises(PermissionError):
            servidores_service.obter_servidor_para_usuario(bob, "publico")


if __name__ == "__main__":
    unittest.main()
