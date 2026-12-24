import gzip
import io
import json
import re
import struct
import subprocess
from pathlib import Path
from config import obter_pasta_servidor_mc


# Durabilidade máxima padrão para equipamentos e ferramentas vanilla
DURABILIDADE_MAX_PADRAO = {
    # Armaduras
    "leather_helmet": 55, "leather_chestplate": 80, "leather_leggings": 75, "leather_boots": 65,
    "golden_helmet": 77, "golden_chestplate": 112, "golden_leggings": 105, "golden_boots": 91,
    "chainmail_helmet": 165, "chainmail_chestplate": 240, "chainmail_leggings": 225, "chainmail_boots": 195,
    "iron_helmet": 165, "iron_chestplate": 240, "iron_leggings": 225, "iron_boots": 195,
    "turtle_helmet": 275,
    "diamond_helmet": 363, "diamond_chestplate": 528, "diamond_leggings": 495, "diamond_boots": 429,
    "netherite_helmet": 407, "netherite_chestplate": 592, "netherite_leggings": 555, "netherite_boots": 481,
    "elytra": 432,
    # Ferramentas e armas
    "wooden_sword": 59, "wooden_pickaxe": 59, "wooden_axe": 59, "wooden_shovel": 59, "wooden_hoe": 59,
    "stone_sword": 131, "stone_pickaxe": 131, "stone_axe": 131, "stone_shovel": 131, "stone_hoe": 131,
    "golden_sword": 32, "golden_pickaxe": 32, "golden_axe": 32, "golden_shovel": 32, "golden_hoe": 32,
    "iron_sword": 250, "iron_pickaxe": 250, "iron_axe": 250, "iron_shovel": 250, "iron_hoe": 250,
    "diamond_sword": 1561, "diamond_pickaxe": 1561, "diamond_axe": 1561, "diamond_shovel": 1561, "diamond_hoe": 1561,
    "netherite_sword": 2031, "netherite_pickaxe": 2031, "netherite_axe": 2031, "netherite_shovel": 2031, "netherite_hoe": 2031,
    # Utilitários
    "shield": 336, "bow": 384, "crossbow": 465, "trident": 250, "mace": 500,
    "fishing_rod": 64, "shears": 238, "flint_and_steel": 64, "brush": 64,
    "carrot_on_a_stick": 25, "warped_fungus_on_a_stick": 100,
}


class LeitorNBT:
    """Leitor NBT puro em Python para ler players/data/<uuid>.dat sem falhas de versão."""

    def __init__(self, dados_bytes: bytes):
        try:
            bruto = gzip.decompress(dados_bytes)
        except OSError:
            bruto = dados_bytes
        self.buf = io.BytesIO(bruto)

    def ler_raiz(self) -> dict:
        tag_id = self._u8()
        if tag_id != 10:
            return {}
        _ = self._str()
        return self._compound()

    def _u8(self):
        return struct.unpack(">B", self.buf.read(1))[0]

    def _i8(self):
        return struct.unpack(">b", self.buf.read(1))[0]

    def _i16(self):
        return struct.unpack(">h", self.buf.read(2))[0]

    def _i32(self):
        return struct.unpack(">i", self.buf.read(4))[0]

    def _i64(self):
        return struct.unpack(">q", self.buf.read(8))[0]

    def _f32(self):
        return struct.unpack(">f", self.buf.read(4))[0]

    def _f64(self):
        return struct.unpack(">d", self.buf.read(8))[0]

    def _str(self):
        tam = struct.unpack(">H", self.buf.read(2))[0]
        return self.buf.read(tam).decode("utf-8", errors="replace")

    def _payload(self, tag_id: int):
        if tag_id == 1:
            return self._i8()
        if tag_id == 2:
            return self._i16()
        if tag_id == 3:
            return self._i32()
        if tag_id == 4:
            return self._i64()
        if tag_id == 5:
            return self._f32()
        if tag_id == 6:
            return self._f64()
        if tag_id == 7:
            n = self._i32()
            return list(self.buf.read(n))
        if tag_id == 8:
            return self._str()
        if tag_id == 9:
            sub_id = self._u8()
            n = self._i32()
            return [self._payload(sub_id) for _ in range(max(0, n))]
        if tag_id == 10:
            return self._compound()
        if tag_id == 11:
            n = self._i32()
            return [self._i32() for _ in range(max(0, n))]
        if tag_id == 12:
            n = self._i32()
            return [self._i64() for _ in range(max(0, n))]
        return None

    def _compound(self) -> dict:
        res = {}
        while True:
            tag_id = self._u8()
            if tag_id == 0:
                break
            nome = self._str()
            res[nome] = self._payload(tag_id)
        return res


def _serializar_item_nbt(item: dict) -> dict | None:
    if not isinstance(item, dict) or not item.get("id"):
        return None
    id_completo = str(item["id"])
    qtd = int(item.get("count", item.get("Count", 1)))
    if qtd <= 0:
        return None

    slug = id_completo.split(":")[-1].split("/")[-1].lower()
    comp = item.get("components") if isinstance(item.get("components"), dict) else {}
    tag_legado = item.get("tag") if isinstance(item.get("tag"), dict) else {}

    dano = None
    if "minecraft:damage" in comp:
        dano = int(comp["minecraft:damage"])
    elif "Damage" in tag_legado:
        dano = int(tag_legado["Damage"])

    max_dur = None
    if "minecraft:max_damage" in comp:
        max_dur = int(comp["minecraft:max_damage"])
    elif slug in DURABILIDADE_MAX_PADRAO:
        max_dur = DURABILIDADE_MAX_PADRAO[slug]

    # Se o item é equipável/ferramenta conhecida sem dano sofrido, ainda possui durabilidade cheia
    if dano is None and max_dur is not None:
        dano = 0

    durabilidade = None
    if dano is not None:
        if max_dur and max_dur > 0:
            atual = max(0, max_dur - dano)
            pct = round((atual / max_dur) * 100)
            durabilidade = {"atual": atual, "maxima": max_dur, "percentual": pct}
        else:
            durabilidade = {"dano": dano}

    return {
        "id_completo": id_completo,
        "qtd": qtd,
        "durabilidade": durabilidade,
    }


def _ler_texto_arquivo(caminho: Path) -> str:
    try:
        return caminho.read_text(encoding="utf-8", errors="ignore")
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "cat", str(caminho)], capture_output=True, text=True, check=False)
        return res.stdout if res.returncode == 0 else ""
    except Exception:
        return ""


def _ler_bytes_arquivo(caminho: Path) -> bytes:
    try:
        return caminho.read_bytes()
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "cat", str(caminho)], capture_output=True, check=False)
        if res.returncode == 0 and res.stdout:
            return res.stdout
        raise FileNotFoundError(f"Sem permissão para ler {caminho.name}.")


def _listar_arquivos_dat(pasta_players: Path) -> list[str]:
    try:
        return sorted(p.name for p in pasta_players.glob("*.dat") if not p.name.endswith("_old"))
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "ls", "-1", str(pasta_players)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            return []
        return sorted(
            linha.strip() for linha in res.stdout.splitlines()
            if linha.strip().endswith(".dat") and not linha.strip().endswith("_old")
        )
    except Exception:
        return []


def _obter_pasta_players() -> Path:
    nome_mundo = "world"
    conteudo_props = _ler_texto_arquivo(obter_pasta_servidor_mc() / "server.properties")
    if conteudo_props:
        for linha in conteudo_props.splitlines():
            linha = linha.strip()
            if linha.startswith("level-name="):
                val = linha.split("=", 1)[1].strip()
                if val:
                    nome_mundo = val
                break

    pasta_mundo = obter_pasta_servidor_mc() / nome_mundo
    for sub in ("players/data", "playerdata"):
        candidata = pasta_mundo / sub
        if _listar_arquivos_dat(candidata):
            return candidata

    return pasta_mundo / "players" / "data"


def _mapa_uuids_e_ops() -> tuple[dict[str, str], set[str]]:
    mapa = {}
    ops_uuids = set()

    for nome_arq in ("usercache.json", "ops.json", "whitelist.json"):
        conteudo = _ler_texto_arquivo(obter_pasta_servidor_mc() / nome_arq)
        if not conteudo:
            continue
        try:
            lista = json.loads(conteudo)
            for entry in lista:
                uuid_val = str(entry.get("uuid", "")).strip()
                nick_val = str(entry.get("name", "")).strip()
                if uuid_val and nick_val:
                    mapa[uuid_val.lower()] = nick_val
                    mapa[uuid_val.replace("-", "").lower()] = nick_val
                    if nome_arq == "ops.json":
                        ops_uuids.add(uuid_val.lower())
                        ops_uuids.add(uuid_val.replace("-", "").lower())
        except Exception:
            pass

    pasta_logs = obter_pasta_servidor_mc() / "logs"
    padrao_uuid = re.compile(r"UUID of player ([A-Za-z0-9_]{2,20}) is ([0-9a-fA-F-]{32,36})", re.IGNORECASE)
    if pasta_logs.exists():
        for arq_log in sorted(pasta_logs.iterdir()):
            if not arq_log.is_file():
                continue
            try:
                if arq_log.name.endswith(".log.gz"):
                    bruto = _ler_bytes_arquivo(arq_log)
                    texto = gzip.decompress(bruto).decode("utf-8", errors="ignore")
                elif arq_log.name.endswith(".log"):
                    texto = _ler_texto_arquivo(arq_log)
                else:
                    continue
                for nick_m, uid_m in padrao_uuid.findall(texto):
                    mapa.setdefault(uid_m.lower(), nick_m)
                    mapa.setdefault(uid_m.replace("-", "").lower(), nick_m)
            except Exception:
                pass

    return mapa, ops_uuids


def _extrair_acessorios_mods(nbt: dict) -> list[dict]:
    acessorios = []

    def varrer(obj, contexto=""):
        if isinstance(obj, dict):
            if "id" in obj and isinstance(obj["id"], str) and ":" in obj["id"]:
                serializado = _serializar_item_nbt(obj)
                if serializado:
                    rotulo = contexto.split("/")[-1].replace("_", " ").title() if contexto else "Acessório"
                    serializado["local"] = rotulo
                    acessorios.append(serializado)
                    return
            for k, v in obj.items():
                novo_ctx = f"{contexto}/{k}" if contexto else str(k)
                varrer(v, novo_ctx)
        elif isinstance(obj, list):
            for idx, elem in enumerate(obj):
                varrer(elem, f"{contexto} #{idx + 1}")

    cc = nbt.get("cardinal_components", {})
    if isinstance(cc, dict):
        for mod_key, mod_val in cc.items():
            if any(t in mod_key.lower() for t in ("trinket", "accessor", "backpack", "curio", "slot")):
                varrer(mod_val, mod_key.split(":")[-1])

    return acessorios


def _buscar_logs_jogador(nome: str) -> list[str]:
    if not nome or "-" in nome:
        return []
    pasta_logs = obter_pasta_servidor_mc() / "logs"
    if not pasta_logs.exists():
        return []

    alvo = nome.lower()
    linhas = []
    for arq_log in sorted(pasta_logs.iterdir()):
        if not arq_log.is_file():
            continue
        try:
            if arq_log.name.endswith(".log.gz"):
                texto = gzip.decompress(_ler_bytes_arquivo(arq_log)).decode("utf-8", errors="ignore")
            elif arq_log.name.endswith(".log"):
                texto = _ler_texto_arquivo(arq_log)
            else:
                continue
            for linha in texto.splitlines():
                if alvo in linha.lower():
                    linhas.append(f"[{arq_log.name}] {linha.strip()}")
        except Exception:
            pass
    return linhas[-100:]


def listar_jogadores() -> list[dict]:
    pasta_players = _obter_pasta_players()
    nomes_dat = _listar_arquivos_dat(pasta_players)
    if not nomes_dat:
        return []

    mapa_nicks, ops_uuids = _mapa_uuids_e_ops()
    jogadores = []

    for nome_arq in nomes_dat:
        uuid_str = nome_arq[:-4]
        nick = (
            mapa_nicks.get(uuid_str.lower())
            or mapa_nicks.get(uuid_str.replace("-", "").lower())
            or uuid_str
        )
        eh_op = uuid_str.lower() in ops_uuids or uuid_str.replace("-", "").lower() in ops_uuids
        jogadores.append({
            "uuid": uuid_str,
            "nome": nick,
            "op": eh_op,
        })

    jogadores.sort(key=lambda j: j["nome"].lower())
    return jogadores


def ler_detalhes_jogador(uuid_str: str) -> dict:
    pasta_players = _obter_pasta_players()
    arq_dat = pasta_players / f"{uuid_str}.dat"

    dados_brutos = _ler_bytes_arquivo(arq_dat)
    nbt = LeitorNBT(dados_brutos).ler_raiz()

    mapa_nicks, ops_uuids = _mapa_uuids_e_ops()
    nick = (
        mapa_nicks.get(uuid_str.lower())
        or mapa_nicks.get(uuid_str.replace("-", "").lower())
        or uuid_str
    )
    eh_op = uuid_str.lower() in ops_uuids or uuid_str.replace("-", "").lower() in ops_uuids

    modos = {0: "Sobrevivência", 1: "Criativo", 2: "Aventura", 3: "Espectador"}
    pos = nbt.get("Pos", [0.0, 0.0, 0.0])

    equipamentos = {"head": None, "chest": None, "legs": None, "feet": None, "offhand": None}

    # 1. Formato moderno (1.21.5+ / 26.2): compound "equipment" ou "Equipment"
    equip_nbt = nbt.get("equipment") or nbt.get("Equipment")
    if isinstance(equip_nbt, dict):
        for chave in equipamentos:
            serializado = _serializar_item_nbt(equip_nbt.get(chave))
            if serializado:
                equipamentos[chave] = serializado
    elif isinstance(equip_nbt, list):
        ordem = ["feet", "legs", "chest", "head", "offhand"]
        for idx, chave in enumerate(ordem):
            if idx < len(equip_nbt):
                serializado = _serializar_item_nbt(equip_nbt[idx])
                if serializado:
                    equipamentos[chave] = serializado

    # 2. Formato via Inventory (slots 0..35, 100..103 ou signed byte -156..-153 / -106)
    slots_grade = {}
    mapa_legado = {
        103: "head", -153: "head",
        102: "chest", -154: "chest",
        101: "legs", -155: "legs",
        100: "feet", -156: "feet",
        -106: "offhand", 150: "offhand",
    }
    for item in nbt.get("Inventory", []):
        serializado = _serializar_item_nbt(item)
        if not serializado:
            continue
        slot = int(item.get("Slot", 0))
        if slot in mapa_legado:
            equipamentos[mapa_legado[slot]] = serializado
        elif 0 <= slot <= 35:
            slots_grade[str(slot)] = serializado

    acessorios = _extrair_acessorios_mods(nbt)
    total_pilhas = len(slots_grade) + sum(1 for v in equipamentos.values() if v is not None) + len(acessorios)

    return {
        "uuid": uuid_str,
        "nome": nick,
        "op": eh_op,
        "dimensao": str(nbt.get("Dimension", "minecraft:overworld")),
        "coordenadas": {
            "x": round(float(pos[0]), 1) if len(pos) > 0 else 0.0,
            "y": round(float(pos[1]), 1) if len(pos) > 1 else 0.0,
            "z": round(float(pos[2]), 1) if len(pos) > 2 else 0.0,
        },
        "vida": round(float(nbt.get("Health", 20.0)), 1),
        "fome": int(nbt.get("foodLevel", 20)),
        "nivel_xp": int(nbt.get("XpLevel", 0)),
        "modo_jogo": modos.get(nbt.get("playerGameType", 0), "Sobrevivência"),
        "equipamentos": equipamentos,
        "acessorios": acessorios,
        "slots": slots_grade,
        "total_pilhas": total_pilhas,
        "logs_recentes": _buscar_logs_jogador(nick),
    }
