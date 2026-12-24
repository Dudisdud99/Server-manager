import asyncio
import io
import json
import zipfile
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse
import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from config import CRAFTY_SERVER_ID, obter_pasta_servidor_mc
from services.auth_service import extrair_token_request, obter_sessao_por_token
from services.crafty_client import CraftyClient
from services.servidor_context import obter_servidor_atual

crafty = CraftyClient()

PASTA_DADOS = Path(__file__).resolve().parent.parent / "data"
PASTA_DADOS.mkdir(parents=True, exist_ok=True)
ARQUIVO_EXTRAS = PASTA_DADOS / "extras_config.json"

MODS_APENAS_SERVIDOR = ("diorama", "chunky", "c2me", "spark", "ledger", "squaremap", "bluemap")

SCRIPT_ZOOM_DIORAMA = """
<script>
(function() {
  let tentativas = 0;
  const timer = setInterval(function() {
    tentativas++;
    if (typeof window.limits === 'function' && window.map && window.dim) {
      window.limits = function() {
        const native = window.map ? window.map.tilePixels / window.map.tileUnits : 4;
        const coarsest = window.dim ? window.dim.zoomLevels - 1 : 0;
        return { min: native / (1 << coarsest) / 8, max: native * 4 };
      };
      clearInterval(timer);
    } else if (tentativas > 40) {
      clearInterval(timer);
    }
  }, 250);
})();
</script>
</body>
"""


def _carregar_config_extras() -> dict:
    if ARQUIVO_EXTRAS.exists():
        try:
            return json.loads(ARQUIVO_EXTRAS.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"tarefas": []}


def _salvar_config_extras(dados: dict):
    ARQUIVO_EXTRAS.write_text(json.dumps(dados, indent=2, ensure_ascii=False), encoding="utf-8")


class UrlMapaPayload(BaseModel):
    url_diorama: str


def _id_servidor_atual() -> str:
    servidor = obter_servidor_atual()
    return str(servidor.get("id") or CRAFTY_SERVER_ID) if servidor else CRAFTY_SERVER_ID


def _url_mapa_servidor(config: dict, server_id: str) -> str:
    mapas = config.get("mapas_por_servidor")
    if isinstance(mapas, dict) and isinstance(mapas.get(server_id), str):
        return mapas[server_id]
    if server_id == CRAFTY_SERVER_ID:
        return str(config.get("url_diorama") or "http://127.0.0.1:8100")
    return ""


async def svc_obter_config_mapa():
    cfg = _carregar_config_extras()
    return {"url_diorama": _url_mapa_servidor(cfg, _id_servidor_atual())}



async def svc_salvar_config_mapa(body: UrlMapaPayload):
    url = body.url_diorama.strip().rstrip("/")
    if not url:
        raise HTTPException(status_code=400, detail="Informe a URL do mapa deste servidor.")
    if not url.startswith("http"):
        url = f"http://{url}"
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(status_code=400, detail="A URL do mapa deve ser HTTP ou HTTPS e incluir o host.")
    cfg = _carregar_config_extras()
    mapas = cfg.setdefault("mapas_por_servidor", {})
    if not isinstance(mapas, dict):
        mapas = {}
        cfg["mapas_por_servidor"] = mapas
    server_id = _id_servidor_atual()
    mapas[server_id] = url
    if server_id == CRAFTY_SERVER_ID:
        cfg["url_diorama"] = url
    _salvar_config_extras(cfg)
    return {"ok": True, "url_diorama": url}



async def svc_proxy_mapa_diorama(
    caminho: str, request: Request, server_id: str | None = None
):
    cfg = _carregar_config_extras()
    server_id = server_id or _id_servidor_atual()
    base_url = _url_mapa_servidor(cfg, server_id).rstrip("/")
    if not base_url:
        return Response(
            content="<h3>Mapa não configurado para este servidor</h3><p>Informe a URL própria do mapa web na aba Mapa Diorama.</p>",
            status_code=409,
            media_type="text/html; charset=utf-8",
        )
    destino = f"{base_url}/{caminho}"
    if request.url.query:
        destino = f"{destino}?{request.url.query}"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(destino)
            headers = {}
            ct = resp.headers.get("content-type", "")
            if ct:
                headers["content-type"] = ct

            conteudo = resp.content
            if "text/html" in ct.lower():
                html_txt = conteudo.decode("utf-8", errors="replace")
                if "</body>" in html_txt:
                    html_txt = html_txt.replace("</body>", SCRIPT_ZOOM_DIORAMA)
                else:
                    html_txt += SCRIPT_ZOOM_DIORAMA
                conteudo = html_txt.encode("utf-8")

            return Response(content=conteudo, status_code=resp.status_code, headers=headers)
    except Exception as exc:
        return Response(
            content=f"<h3>Mapa Diorama indisponível em {base_url}</h3><p>Verifique se o servidor Minecraft está ligado e se a porta do Diorama está correta ({exc}).</p>",
            status_code=502,
            media_type="text/html; charset=utf-8",
        )



async def svc_listar_mods_pacote():
    dir_mods = obter_pasta_servidor_mc() / "mods"
    if not dir_mods.is_dir():
        return {"mods": [], "pasta": ""}

    lista = []
    for arq in sorted(dir_mods.glob("*.jar"), key=lambda p: p.name.lower()):
        nome_low = arq.name.lower()
        incluir_cliente = not any(tag in nome_low for tag in MODS_APENAS_SERVIDOR)
        lista.append({
            "nome": arq.name,
            "tamanho_kb": round(arq.stat().st_size / 1024, 1),
            "incluir_cliente": incluir_cliente,
        })
    return {"mods": lista, "pasta": str(dir_mods)}



async def svc_baixar_modpack_zip(incluir_todos: bool = False):
    dir_mods = obter_pasta_servidor_mc() / "mods"
    if not dir_mods.is_dir():
        raise HTTPException(status_code=404, detail="Pasta mods do servidor não encontrada.")

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for arq in sorted(dir_mods.glob("*.jar")):
            nome_low = arq.name.lower()
            if not incluir_todos and any(tag in nome_low for tag in MODS_APENAS_SERVIDOR):
                continue
            zf.write(arq, arcname=arq.name)

    buffer.seek(0)
    nome_zip = f"mods_servidor_{datetime.now().strftime('%Y%m%d')}.zip"
    return Response(
        content=buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{nome_zip}"'},
    )



class TarefaAgendadaPayload(BaseModel):
    nome: str
    tipo: str
    horario: str
    comando: str = ""
    ativa: bool = True


async def svc_listar_tarefas_agendadas():
    cfg = _carregar_config_extras()
    return {"tarefas": cfg.get("tarefas", [])}



async def svc_adicionar_tarefa_agendada(body: TarefaAgendadaPayload, request: Request):
    sessao = obter_sessao_por_token(extrair_token_request(request))
    if not sessao or sessao.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Apenas administradores podem criar tarefas agendadas.")

    cfg = _carregar_config_extras()
    tarefas = cfg.get("tarefas", [])
    nova = {
        "id": f"t_{int(datetime.now().timestamp() * 1000)}",
        "nome": body.nome.strip() or "Tarefa Automática",
        "tipo": body.tipo,
        "horario": body.horario.strip(),
        "comando": body.comando.strip(),
        "ativa": body.ativa,
        "ultima_execucao": "",
    }
    tarefas.append(nova)
    cfg["tarefas"] = tarefas
    _salvar_config_extras(cfg)
    return {"ok": True, "tarefa": nova}



async def svc_alternar_tarefa_agendada(tarefa_id: str, request: Request):
    sessao = obter_sessao_por_token(extrair_token_request(request))
    if not sessao or sessao.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Apenas administradores podem alterar tarefas.")

    cfg = _carregar_config_extras()
    for t in cfg.get("tarefas", []):
        if t["id"] == tarefa_id:
            t["ativa"] = not t.get("ativa", True)
            break
    _salvar_config_extras(cfg)
    return {"ok": True}



async def svc_remover_tarefa_agendada(tarefa_id: str, request: Request):
    sessao = obter_sessao_por_token(extrair_token_request(request))
    if not sessao or sessao.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Apenas administradores podem remover tarefas.")

    cfg = _carregar_config_extras()
    cfg["tarefas"] = [t for t in cfg.get("tarefas", []) if t["id"] != tarefa_id]
    _salvar_config_extras(cfg)
    return {"ok": True}



async def _executar_tarefa(tarefa: dict):
    tipo = tarefa.get("tipo")
    try:
        status = await crafty.obter_status_servidor()
        online = status.get("online", False)

        if tipo == "backup":
            if online:
                await crafty.enviar_comando("say §e[Painel] Iniciando backup automático do mundo...")
                await asyncio.sleep(2)
            await crafty.executar_acao("backup_server")
            if online:
                await crafty.enviar_comando("say §a[Painel] Backup concluído com sucesso!")

        elif tipo == "reiniciar" and online:
            await crafty.enviar_comando("say §c[Painel] Reinício programado do servidor em 30 segundos!")
            await asyncio.sleep(20)
            await crafty.enviar_comando("say §c[Painel] Reiniciando em 10 segundos...")
            await asyncio.sleep(10)
            await crafty.executar_acao("restart_server")

        elif tipo == "comando" and online and tarefa.get("comando"):
            await crafty.enviar_comando(tarefa["comando"])
    except Exception:
        pass


async def loop_agendador_tarefas():
    while True:
        try:
            agora = datetime.now()
            hh_mm = agora.strftime("%H:%M")
            data_hoje = agora.strftime("%Y-%m-%d")

            cfg = _carregar_config_extras()
            alterou = False
            for t in cfg.get("tarefas", []):
                if not t.get("ativa"):
                    continue
                if t.get("horario") == hh_mm and t.get("ultima_execucao") != data_hoje:
                    t["ultima_execucao"] = data_hoje
                    alterou = True
                    asyncio.create_task(_executar_tarefa(dict(t)))

            if alterou:
                _salvar_config_extras(cfg)
        except Exception:
            pass
        await asyncio.sleep(20)
