# Central do Servidor

Painel web para administrar servidores Minecraft e recursos de um host Ubuntu/Linux. O projeto oferece interface web, gerenciamento de servidores via Crafty Controller, arquivos, backups, jogadores, mods, automações e ferramentas administrativas do host.

> **Atenção:** os recursos administrativos podem executar comandos e alterar arquivos no computador onde o backend está rodando. Use somente em um servidor sob seu controle e não exponha a porta diretamente à internet.

## Requisitos

- Ubuntu ou outra distribuição Linux. Alguns recursos administrativos dependem de ferramentas e permissões do próprio host.
- Python 3.10 ou superior.
- Acesso ao Crafty Controller para recursos que controlam servidores por meio dele.
- Um navegador moderno.

O frontend está incluído no repositório e não precisa de Node.js nem de um processo separado de build.

## Instalação

Clone o repositório e entre na pasta do projeto:

```bash
git clone <URL_DO_REPOSITORIO>
cd central_servidor_web
```

Crie e ative um ambiente virtual Python:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

Instale as dependências:

```bash
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

Crie o arquivo local de configuração:

```bash
cp backend/.env.example backend/.env
```

Edite `backend/.env` e configure ao menos:

- `CRAFTY_URL`: endereço da API do Crafty Controller.
- `CRAFTY_TOKEN`: token de acesso à API do Crafty.
- `PASTA_SERVIDOR_MC`: caminho de um servidor Minecraft existente, quando aplicável.
- `CRAFTY_SERVERS_DIR`: opcional; pasta na qual o Crafty armazena as instâncias.
- `CRAFTY_SERVER_ID`: opcional; ID de uma instância Crafty padrão.

Não publique o arquivo `backend/.env` nem compartilhe o token do Crafty. O arquivo não é necessário para iniciar o painel, mas os recursos que dependem do Crafty precisarão dessas configurações.

## Executar

Com o ambiente virtual ativado, na raiz do repositório:

```bash
python -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Abra <http://127.0.0.1:8000>. Na primeira abertura, crie a conta de administrador inicial pela própria tela do painel. Não há usuário ou senha padrão.

Para encerrar, use `Ctrl+C` no terminal em que o servidor está rodando.

### Acesso por outros dispositivos

Por padrão, o servidor aceita conexões somente do próprio computador. Para uso em uma rede confiável, pode-se trocar `--host 127.0.0.1` por `--host 0.0.0.0` e abrir `http://IP_DO_SERVIDOR:8000` em outro dispositivo.

Não exponha essa porta diretamente à internet. Para acesso remoto, configure uma solução de HTTPS e controle de acesso adequada, firewall e acesso restrito à rede. O painel inclui operações administrativas de alto impacto no host.

## Testes

Na raiz do repositório, com as dependências instaladas:

```bash
python -m unittest discover -s tests -v
```

## Dados locais e backups

Usuários, servidores cadastrados, histórico de chat, auditoria e configurações são armazenados em arquivos JSON dentro de `backend/`. Esses arquivos são dados locais e estão excluídos do Git; faça backups seguros deles antes de migrar ou reinstalar o painel. O repositório não contém contas ou dados iniciais de usuários.

## Estrutura

- `backend/`: API FastAPI, integração com Crafty e serviços administrativos.
- `frontend/`: interface web estática servida pelo backend.
- `tests/`: testes automatizados.
- `requirements.txt`: dependências Python da aplicação.

## Licença

Ainda não há uma licença definida neste repositório. Escolha e adicione uma licença antes de publicar se quiser definir claramente como outras pessoas podem usar, modificar ou redistribuir o projeto.
