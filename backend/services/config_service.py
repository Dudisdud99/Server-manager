import json
import subprocess
from pathlib import Path
from fastapi import HTTPException
from config import obter_pasta_servidor_mc


def _ler_texto_arquivo(caminho: Path, obrigatorio: bool = False) -> str:
    if not caminho.exists():
        if obrigatorio:
            raise HTTPException(status_code=404, detail=f"{caminho.name} não encontrado.")
        return ""
    try:
        return caminho.read_text(encoding="utf-8")
    except PermissionError:
        res = subprocess.run(["sudo", "-n", "cat", str(caminho)], capture_output=True, text=True, check=False)
        if res.returncode != 0:
            if obrigatorio:
                raise HTTPException(status_code=403, detail=f"Sem permissão para ler {caminho.name}.")
            return ""
        return res.stdout


def _ler_lista_json(caminho: Path) -> list[dict]:
    bruto = _ler_texto_arquivo(caminho, obrigatorio=False).strip()
    if not bruto:
        return []
    try:
        dados = json.loads(bruto)
        return dados if isinstance(dados, list) else []
    except Exception:
        return []


def obter_configuracoes_servidor() -> dict:
    pasta = obter_pasta_servidor_mc()
    linhas = _ler_texto_arquivo(pasta / "server.properties", obrigatorio=True).splitlines()
    propriedades = {}
    for linha in linhas:
        l = linha.strip()
        if not l or l.startswith("#") or "=" not in l:
            continue
        k, v = l.split("=", 1)
        propriedades[k.strip()] = v.strip()

    whitelist = sorted(_ler_lista_json(pasta / "whitelist.json"), key=lambda x: str(x.get("name", "")).lower())
    ops = sorted(_ler_lista_json(pasta / "ops.json"), key=lambda x: str(x.get("name", "")).lower())

    return {
        "propriedades": propriedades,
        "whitelist": whitelist,
        "ops": ops,
    }


def salvar_configuracoes_servidor(valores: dict[str, str]):
    arquivo_properties = obter_pasta_servidor_mc() / "server.properties"
    linhas_originais = _ler_texto_arquivo(arquivo_properties, obrigatorio=True).splitlines()
    chaves_atualizadas = set()
    novas_linhas = []

    for linha in linhas_originais:
        stripped = linha.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            novas_linhas.append(linha)
            continue

        chave, _ = stripped.split("=", 1)
        chave = chave.strip()
        if chave in valores:
            novas_linhas.append(f"{chave}={valores[chave]}")
            chaves_atualizadas.add(chave)
        else:
            novas_linhas.append(linha)

    for chave, val in valores.items():
        if chave not in chaves_atualizadas:
            novas_linhas.append(f"{chave}={val}")

    novo_texto = "\n".join(novas_linhas) + "\n"
    try:
        arquivo_properties.write_text(novo_texto, encoding="utf-8")
    except PermissionError:
        res = subprocess.run(
            ["sudo", "-n", "tee", str(arquivo_properties)],
            input=novo_texto, text=True, capture_output=True, check=False
        )
        if res.returncode != 0:
            raise HTTPException(status_code=403, detail="Sem permissão para salvar server.properties.")
