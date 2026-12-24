from urllib.parse import quote

import httpx
from config import CRAFTY_URL, CRAFTY_TOKEN, CRAFTY_SERVER_ID
from services.servidor_context import obter_servidor_atual


class CraftyClient:
    def __init__(self):
        self.base_url = CRAFTY_URL.rstrip("/")

    @property
    def headers(self):
        token = CRAFTY_TOKEN.strip()
        if not token:
            raise RuntimeError(
                "CRAFTY_TOKEN não configurado. Defina-o no ambiente ou em backend/.env."
            )
        return {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }

    async def _request(
        self,
        method: str,
        path: str,
        operacao: str,
        timeout: float,
        **kwargs,
    ) -> dict:
        url = f"{self.base_url}{path}"
        headers = self.headers
        headers.update(kwargs.pop("headers", {}))
        try:
            async with httpx.AsyncClient(verify=False, timeout=timeout) as client:
                resp = await client.request(
                    method,
                    url,
                    headers=headers,
                    **kwargs,
                )
        except httpx.TimeoutException as exc:
            raise RuntimeError(
                f"Tempo limite de {timeout:g}s ao {operacao} no Crafty."
            ) from exc
        except httpx.RequestError as exc:
            raise RuntimeError(
                f"Falha de comunicação com o Crafty ao {operacao}: {exc}."
            ) from exc

        if resp.is_error:
            try:
                erro = resp.json()
            except ValueError:
                erro = resp.text
            if isinstance(erro, dict):
                detalhe = (
                    erro.get("error_data")
                    or erro.get("detail")
                    or erro.get("error")
                    or erro.get("message")
                )
            else:
                detalhe = erro
            detalhe = str(detalhe or resp.reason_phrase).strip()
            raise RuntimeError(
                f"Crafty respondeu HTTP {resp.status_code} ao {operacao}: {detalhe}"
            )

        if resp.status_code == 204:
            return {}
        try:
            resultado = resp.json()
        except ValueError as exc:
            raise RuntimeError(
                f"O Crafty retornou uma resposta inválida ao {operacao}."
            ) from exc
        if isinstance(resultado, dict) and resultado.get("status") == "error":
            detalhe = resultado.get("error_data") or resultado.get("error") or "erro não informado"
            raise RuntimeError(f"Crafty recusou {operacao}: {detalhe}")
        if not isinstance(resultado, dict):
            raise RuntimeError(f"O Crafty retornou dados inválidos ao {operacao}.")
        return resultado

    async def obter_id_servidor(self) -> str:
        servidor = obter_servidor_atual()
        if not servidor:
            return CRAFTY_SERVER_ID
        crafty_server_id = str(servidor.get("crafty_server_id") or "").strip()
        if crafty_server_id:
            return crafty_server_id

        servidores_crafty = await self.listar_servidores()
        server_id_local = str(servidor.get("id", ""))
        por_id = [
            item for item in servidores_crafty
            if str(item.get("server_id", "")) == server_id_local
        ]
        if len(por_id) == 1:
            crafty_server_id = str(por_id[0]["server_id"])
        else:
            nome_local = str(servidor.get("nome", "")).strip()
            por_nome = [
                item for item in servidores_crafty
                if str(item.get("name") or item.get("server_name") or "").strip() == nome_local
            ]
            if len(por_nome) != 1:
                if por_nome:
                    raise RuntimeError(
                        f"Há mais de uma instância Crafty chamada '{nome_local}'. "
                        "Defina o crafty_server_id correto no registro do servidor."
                    )
                raise RuntimeError(
                    f"Não foi possível localizar '{nome_local}' na lista do Crafty. "
                    "Verifique se o servidor existe e se o CRAFTY_TOKEN pode listá-lo."
                )
            crafty_server_id = str(por_nome[0].get("server_id", "")).strip()
            if not crafty_server_id:
                raise RuntimeError(
                    f"O Crafty não retornou o ID da instância '{nome_local}'."
                )

        from services import servidores_service

        servidor["crafty_server_id"] = servidores_service.salvar_mapeamento_crafty(
            server_id_local, crafty_server_id
        )
        return crafty_server_id

    async def obter_status_servidor(self) -> dict:
        server_id = await self.obter_id_servidor()
        dados_resp = await self._request(
            "GET",
            f"/api/v2/servers/{quote(server_id, safe='')}/stats",
            "consultar status",
            timeout=5.0,
        )
        dados = dados_resp.get("data")
        if not isinstance(dados, dict) or not isinstance(dados.get("running"), bool):
            raise RuntimeError("O Crafty retornou dados de status incompletos.")
        return {
            "online": dados["running"],
            "cpu": dados.get("cpu", 0),
            "mem": dados.get("mem", "0 MB"),
            "mem_percent": dados.get("mem_percent", 0),
            "jogadores_online": dados.get("online", 0),
            "jogadores_max": dados.get("max", 20),
            "lista_jogadores": dados.get("players", []),
            "versao": dados.get("version", "Desconhecida"),
        }

    async def listar_servidores(self) -> list[dict]:
        resultado = await self._request(
            "GET", "/api/v2/servers", "listar servidores", timeout=15.0
        )
        dados = resultado.get("data")
        if not isinstance(dados, list) or not all(isinstance(item, dict) for item in dados):
            raise RuntimeError("O Crafty retornou uma lista de servidores inválida.")
        return dados

    async def criar_servidor(
        self, nome: str, versao_mc: str, loader: str, porta: int, aceitar_eula: bool
    ) -> dict:
        payload = {
            "name": nome,
            "monitoring_type": "minecraft_java",
            "minecraft_java_monitoring_data": {
                "host": "127.0.0.1",
                "port": porta,
            },
            "create_type": "minecraft_java",
            "minecraft_java_create_data": {
                "create_type": "download_jar",
                "download_jar_create_data": {
                    "category": "mc_java_servers",
                    "type": loader,
                    "version": versao_mc,
                    "mem_min": 1,
                    "mem_max": 2,
                    "server_properties_port": porta,
                    "agree_to_eula": aceitar_eula,
                },
            },
        }
        resultado = await self._request(
            "POST",
            "/api/v2/servers",
            "criar servidor",
            timeout=60.0,
            json=payload,
        )
        dados = resultado.get("data", {})
        if not isinstance(dados, dict) or not dados.get("new_server_id"):
            raise RuntimeError("Crafty não retornou o ID da nova instância.")
        return dados

    async def executar_acao(self, acao: str) -> dict:
        """Ações suportadas pelo Crafty: start_server, stop_server, restart_server, kill_server."""
        server_id = await self.obter_id_servidor()
        return await self._request(
            "POST",
            f"/api/v2/servers/{quote(server_id, safe='')}/action/{quote(acao, safe='')}",
            f"executar {acao}",
            timeout=10.0,
        )

    async def enviar_comando(self, comando: str) -> dict:
        server_id = await self.obter_id_servidor()
        return await self._request(
            "POST",
            f"/api/v2/servers/{quote(server_id, safe='')}/stdin",
            "enviar comando",
            timeout=5.0,
            headers={"Content-Type": "text/plain"},
            content=comando,
        )

    async def deletar_servidor(self, server_id: str) -> dict:
        return await self._request(
            "DELETE",
            f"/api/v2/servers/{quote(server_id, safe='')}?files=true",
            "excluir servidor e arquivos",
            timeout=30.0,
        )