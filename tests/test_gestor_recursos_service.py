import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from services import gestor_recursos_service as recursos


class GestorRecursosTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.config_path = Path(self.temp_dir.name) / "gestor_recursos.json"
        self.config_patcher = patch.object(recursos, "ARQUIVO_CONFIG", self.config_path)
        self.config_patcher.start()
        recursos._pending_shutdown = None
        recursos._amostras_criticas = 0
        recursos._cooldown_servidores.clear()

    def tearDown(self):
        recursos._pending_shutdown = None
        self.config_patcher.stop()
        self.temp_dir.cleanup()

    def test_configuracao_padrao_e_validacao_de_limites(self):
        config = recursos.carregar_config()
        self.assertFalse(config["protecao_ativa"])
        self.assertEqual(config["minutos_aviso"], 1)

        atualizada = recursos.atualizar_config({
            "protecao_ativa": True,
            "limite_cpu_percent": 85,
            "prioridades": {"mundo-a": 5},
            "estimativas_ram_mb": {"mundo-a": 4096},
        })
        self.assertTrue(atualizada["protecao_ativa"])
        self.assertEqual(atualizada["prioridades"]["mundo-a"], 5)
        with self.assertRaisesRegex(ValueError, "entre 10 e 100"):
            recursos.atualizar_config({"limite_ram_percent": 101})

    def test_estimativa_usa_categoria_modded_e_override(self):
        pasta = Path(self.temp_dir.name) / "mundo"
        (pasta / "mods").mkdir(parents=True)
        (pasta / "mods" / "mod.jar").write_bytes(b"mod")
        config = recursos.carregar_config()
        status = {"online": False, "mem": "0 MB"}

        vanilla = recursos._montar_resumo_servidor(
            {"id": "vanilla", "pasta": str(self.temp_dir.name)}, status, config
        )
        modded = recursos._montar_resumo_servidor(
            {"id": "mundo", "pasta": str(pasta)}, status, config
        )
        self.assertEqual(vanilla["memoria_estimada_mb"], config["ram_vanilla_mb"])
        self.assertEqual(modded["memoria_estimada_mb"], config["ram_mods_mb"])
        self.assertEqual(vanilla["cpu_estimado_percent"], 15)
        self.assertEqual(modded["cpu_estimado_percent"], 30)
        self.assertTrue(modded["modded"])

        config["estimativas_ram_mb"]["mundo"] = 5120
        ajustado = recursos._montar_resumo_servidor(
            {"id": "mundo", "pasta": str(pasta)}, status, config
        )
        self.assertEqual(ajustado["memoria_estimada_mb"], 5120)
        self.assertEqual(ajustado["origem_estimativa"], "configurada")

    def test_memoria_crafty_numerica_e_convertida_de_bytes_para_mb(self):
        memoria_bytes = 3575396693

        self.assertAlmostEqual(
            recursos._ler_memoria_mb(memoria_bytes),
            memoria_bytes / (1024 * 1024),
        )
        self.assertAlmostEqual(
            recursos._ler_memoria_mb(str(memoria_bytes)),
            memoria_bytes / (1024 * 1024),
        )
        self.assertEqual(recursos._ler_memoria_mb("3.5 GB"), 3584)

    def test_media_historica_invalida_nao_bloqueia_inicio(self):
        recursos.atualizar_config({"protecao_ativa": True})
        config = recursos.carregar_config()
        config["media_ram_mb"]["mundo"] = 3575396693
        recursos.salvar_config(config)
        pasta = Path(self.temp_dir.name) / "mundo"
        (pasta / "mods").mkdir(parents=True)
        (pasta / "mods" / "mod.jar").write_bytes(b"mod")
        hardware = {
            "cpu": {"total_percent": 0},
            "memoria": {
                "percent": 17.8,
                "disponivel_mb": 10000,
                "total_mb": 15356,
            },
            "temperaturas": [],
        }
        cliente = AsyncMock()

        with patch.object(
            recursos,
            "_coletar_estado_recursos",
            new=AsyncMock(return_value=(hardware, [])),
        ):
            asyncio.run(
                recursos.executar_acao_segura(
                    {"id": "mundo", "pasta": str(pasta)},
                    "start_server",
                    cliente,
                )
            )

        cliente.executar_acao.assert_awaited_once_with("start_server")

    def test_selecao_de_desligamento_respeita_prioridade_e_jogadores(self):
        servidores = [
            {"id": "protegido", "online": True, "prioridade": 1, "jogadores_online": 0},
            {"id": "cheio", "online": True, "prioridade": 5, "jogadores_online": 4},
            {"id": "vazio", "online": True, "prioridade": 5, "jogadores_online": 0},
            {"id": "off", "online": False, "prioridade": 5, "jogadores_online": 0},
        ]
        alvo = recursos._selecionar_servidor_para_parar(servidores, {})
        self.assertEqual(alvo["id"], "vazio")

    def test_lista_de_instancias_ignora_servidor_guardado_como_rollback(self):
        craftys = [
            {"server_id": "atual-crafty", "server_name": "Mundo"},
            {"server_id": "anterior-crafty", "server_name": "Mundo antigo"},
        ]
        locais = [{
            "id": "mundo",
            "nome": "Mundo",
            "crafty_server_id": "atual-crafty",
            "rollback_instancia": {"crafty_server_id": "anterior-crafty"},
        }]
        instancias = recursos._juntar_instancias(craftys, locais)
        self.assertEqual([servidor["id"] for servidor in instancias], ["mundo"])

    def test_limites_detectam_cpu_ram_temperatura_e_reserva(self):
        config = recursos.carregar_config()
        hardware = {
            "cpu": {"total_percent": 91},
            "memoria": {"percent": 92, "disponivel_mb": 1024},
            "temperaturas": [{"atual": 81}],
        }
        motivos = recursos._motivos_limite(hardware, config)
        self.assertEqual(len(motivos), 4)
        self.assertTrue(any("temperatura" in motivo for motivo in motivos))

    def test_inicio_e_bloqueado_quando_carga_supera_limite(self):
        recursos.atualizar_config({"protecao_ativa": True})
        hardware = {
            "cpu": {"total_percent": 85},
            "memoria": {"percent": 50, "disponivel_mb": 10000, "total_mb": 16000},
            "temperaturas": [],
        }
        cliente = AsyncMock()
        with patch.object(
            recursos,
            "_coletar_estado_recursos",
            new=AsyncMock(return_value=(hardware, [])),
        ):
            with self.assertRaisesRegex(recursos.LimiteRecursosError, "mais 15% estimados"):
                asyncio.run(
                    recursos.executar_acao_segura(
                        {"id": "mundo", "pasta": self.temp_dir.name},
                        "start_server",
                        cliente,
                    )
                )
        cliente.executar_acao.assert_not_called()

    def test_inicio_bloqueia_ram_projetada_acima_do_limite(self):
        recursos.atualizar_config({"protecao_ativa": True})
        hardware = {
            "cpu": {"total_percent": 10},
            "memoria": {"percent": 80, "disponivel_mb": 5000, "total_mb": 8192},
            "temperaturas": [],
        }
        cliente = AsyncMock()
        with patch.object(
            recursos,
            "_coletar_estado_recursos",
            new=AsyncMock(return_value=(hardware, [])),
        ):
            with self.assertRaisesRegex(recursos.LimiteRecursosError, "RAM atual em 80%"):
                asyncio.run(
                    recursos.executar_acao_segura(
                        {"id": "mundo", "pasta": self.temp_dir.name},
                        "start_server",
                        cliente,
                    )
                )
        cliente.executar_acao.assert_not_called()

    def test_inicio_permitido_quando_protecao_desativada(self):
        cliente = AsyncMock()
        with patch.object(recursos, "_coletar_estado_recursos", new=AsyncMock()) as coletar:
            asyncio.run(
                recursos.executar_acao_segura(
                    {"id": "mundo"},
                    "start_server",
                    cliente,
                )
            )
        cliente.executar_acao.assert_awaited_once_with("start_server")
        coletar.assert_not_awaited()

    def test_monitor_agenda_aviso_e_parada_com_contagem_configurada(self):
        recursos.atualizar_config({"protecao_ativa": True, "minutos_aviso": 1})
        recursos._amostras_criticas = 2
        hardware = {
            "cpu": {"total_percent": 95},
            "memoria": {"percent": 50, "disponivel_mb": 10000},
            "temperaturas": [],
        }
        servidores = [{
            "id": "mundo",
            "online": True,
            "jogadores_online": 2,
            "memoria_atual_mb": 1024,
            "prioridade": 5,
            "crafty_server_id": "crafty-mundo",
        }]

        async def interromper(_):
            raise asyncio.CancelledError()

        with (
            patch.object(
                recursos,
                "_coletar_estado_recursos",
                new=AsyncMock(return_value=(hardware, servidores)),
            ),
            patch.object(recursos, "_enviar_aviso", new=AsyncMock()) as aviso,
            patch.object(recursos.time, "time", return_value=1000),
            patch.object(recursos.asyncio, "sleep", side_effect=interromper),
        ):
            with self.assertRaises(asyncio.CancelledError):
                asyncio.run(recursos.loop_protecao_recursos())

        aviso.assert_awaited_once()
        self.assertEqual(recursos._pending_shutdown["server_id"], "mundo")
        self.assertEqual(recursos._pending_shutdown["deadline"], 1060)

    def test_parada_manual_avisa_salva_e_encerra(self):
        class FakeCrafty:
            def __init__(self):
                self.comandos = []
                self.acoes = []

            async def enviar_comando(self, comando):
                self.comandos.append(comando)

            async def executar_acao(self, acao):
                self.acoes.append(acao)

            async def obter_status_servidor(self):
                return {"online": False}

        cliente = FakeCrafty()

        async def sem_espera(_):
            return None

        with (
            patch.object(recursos, "CraftyClient", return_value=cliente),
            patch.object(recursos.asyncio, "sleep", sem_espera),
        ):
            asyncio.run(
                recursos._parar_instancia(
                    {"id": "mundo", "crafty_server_id": "crafty-mundo"},
                    {"online": True, "jogadores_online": 2},
                    aviso_manual=True,
                )
            )

        self.assertIn("10 segundos", cliente.comandos[0])
        self.assertEqual(cliente.comandos[1], "save-all")
        self.assertEqual(cliente.acoes, ["stop_server"])


if __name__ == "__main__":
    unittest.main()
