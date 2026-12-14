# Ideal Imposition

Sistema de produção gráfica para montagem, imposição e impressão de ingressos, pulseiras, credenciais e outros materiais com dados variáveis.

## Fonte de verdade

- Repositório principal: `ingressoideal1-gif/imposicao`
- Branch principal: `main`
- Domínio principal: [imposition.ai-ideal.com.br](https://imposition.ai-ideal.com.br)

## Onde começar

**[Abrir a documentação por módulo e por tarefa](docs/README.md)** · [Regras críticas](docs/04-Regras-de-Negocio/README.md) · [Diagnóstico](docs/23-Diagnosticos/README.md) · [Histórico](docs/24-Historico/README.md)

O índice distingue os guias de uso dos registros de cada entrega. Para investigar um pedido, comece pelo módulo e confira o identificador do modelo antes de consultar os casos anteriores.

| Tarefa | Referência |
|---|---|
| Entender os componentes e fluxos | [Arquitetura](docs/ARQUITETURA.md) |
| Preparar a cópia de trabalho e rodar testes locais | [Desenvolvimento](#desenvolvimento) e [instruções do projeto](AGENTS.md) |
| Preparar uma entrega ou reverter uma publicação | [Publicação e recuperação](docs/PUBLICAR.md) e [entrega segura](docs/ENTREGA_SEGURA.md) |
| Diagnosticar o NewProd | [Transição para o produto oficial](docs/transicao-newprod-piloto-oficial.md) e [conferência operacional](docs/CONFERENCIA_OPERACIONAL.md) |
| Distribuir e conferir a Ponte | [Distribuição e validação da Ponte](docs/09-Ponte-Corel-TraceDraw/README.md) |
| Fazer backup ou restaurar | [Backup e restauração](docs/BACKUP_RESTAURACAO.md) |
| Consultar mudanças anteriores | [Status histórico](docs/STATUS_PROJETO.md), [changelog](CHANGELOG.md) e [manual técnico histórico](docs/README.md#manual-técnico-de-junho-de-2026) |

## Arquitetura em uma frase

O frontend roda na Cloudflare Pages, usa Supabase para dados, autenticação, arquivos e funções de nuvem, enquanto o NewProd executa localmente na estação da gráfica a imposição de PDFs e a impressão.

## Componentes ativos

| Componente | Responsabilidade | Onde roda |
|---|---|---|
| Frontend | Interface web e fluxos operacionais | Cloudflare Pages |
| Supabase Auth | Autenticação das sessões | Supabase |
| PostgreSQL e Storage | Dados e arquivos compartilhados | Supabase |
| Edge Functions | Operações de nuvem que exigem lógica ou privilégios protegidos | Supabase |
| NewProd | API local, motor de imposição, sincronização e impressão | Estação Windows |
| `app.py` | Aplicação FastAPI carregada pelo NewProd | Estação Windows |
| `engine.py` | Motor de montagem e imposição de PDFs | Estação Windows |
| `print_service.py` | Integração com impressoras | Estação Windows |
| `agent_worker.py` | Fila, sincronização, heartbeat e atualização do agente | Estação Windows |

## Login e operação local

A aplicação possui interface própria de login, com autenticação pelo Supabase Auth e autorização complementar da aplicação. Papéis, permissões e elevações internas não devem ser confundidos com a autenticação da sessão.

O modo local/offline é um fluxo separado. Ele não transforma o NewProd em backend público e não desloca a imposição para a nuvem.

O login local em `frontend/acesso-estacao.js` recebe um token temporario da
API da estacao. `autorizacao_local.py` confere identidade e permissoes em cada
operacao; novas rotas exigem autorizacao por padrao. O navegador nao guarda o
codigo permanente. Sem acesso sincronizado, a estacao nao concede entrada.
SMTP e a lista de acessos usam DPAPI da conta Windows ao serem gravados; uma
configuracao legada somente e convertida em um salvamento explicitamente
solicitado. Veja [backup e recuperacao](docs/BACKUP_RESTAURACAO.md).

## Limites desta documentação

- Não há backend Python em produção no Render.
- FastAPI faz parte do NewProd local; não é o backend de nuvem.
- Firebase é legado, exceto por compatibilidades de dados explicitamente documentadas.
- O estado de RLS deve ser confirmado no ambiente Supabase; não deve ser inferido apenas de scripts SQL históricos.

## Como confirmar uma entrega

| Etapa | Evidência |
|---|---|
| Fonte | Commit ou tag e versão declarada nos arquivos do componente |
| Pacote Windows | Identificação do instalador, hash e resultado da validação do pacote |
| Publicação | Implantação e arquivos servidos no caso do frontend. Manifesto e pacote disponível no caso do instalador |
| Instalação | Estação, versão ativa e verificação de funcionamento do componente local |
| Validação do fluxo | Cenário executado e resultado observado no fluxo afetado, incluindo impressão física quando ela fizer parte do teste |

Registre a data, a evidência de cada etapa verificada e os testes que ficaram pendentes. Use o [procedimento de publicação](docs/PUBLICAR.md) ou a [conferência operacional](docs/CONFERENCIA_OPERACIONAL.md) quando houver autorização para consultar o ambiente.

## Desenvolvimento

### Confirmar a pasta e a base

Use um clone de desenvolvimento fora de pastas sincronizadas. Para criar uma
nova cópia, execute na pasta que vai conter o clone.

```powershell
git clone https://github.com/ingressoideal1-gif/imposicao.git ideal-imposition-dev
Set-Location -LiteralPath .\ideal-imposition-dev
```

Os comandos abaixo mostram a raiz, o estado da branch e a diferença para a
referência local de `origin/main`.

```powershell
git rev-parse --show-toplevel
git status --short --branch
git rev-list --left-right --count HEAD...origin/main
```

A comparação usa a última referência gravada localmente. O primeiro número
conta os commits exclusivos do checkout atual e o segundo conta os de `origin/main`.

Preserve o trabalho que já existe na pasta principal. Para uma nova entrega, o
comando de preparação consulta o GitHub e cria uma worktree irmã baseada em
`origin/main`. Continue na pasta que ele informar.

```powershell
.\entrega-segura.ps1 preparar -Nome revisar-painel
```

### Validar a mudança localmente

Comece pela sintaxe e pelo diff. Os comandos abaixo funcionam com Git e Node
instalados, a partir da raiz da worktree.

```powershell
node --check frontend/script.js
node tests/documentacao_harness.js
git diff --check
```

A CI usa Windows, Python 3.14, Node 22 e `requirements-windows.lock`. Se a criação do ambiente e a instalação de dependências tiverem sido autorizadas, execute na pasta principal do clone.

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-windows.lock
```

Na worktree, execute os testes a partir da raiz e use o caminho absoluto do
`python.exe` se o ambiente virtual estiver em outra pasta.

```powershell
.\.venv\Scripts\python.exe -m pytest -n 0 tests/test_o_javascript_do_frontend_compila.py
```

Para os testes que dependem de pacotes Node, a CI prepara as dependências com
`npm ci --ignore-scripts`. Os harnesses de navegador podem usar Chrome ou Edge
instalado por meio de `PUPPETEER_EXECUTABLE_PATH`.

Use os testes sintéticos do fluxo alterado antes de iniciar serviços da aplicação.
A [conferência operacional](docs/CONFERENCIA_OPERACIONAL.md) usa
`ferramentas/conferir.ps1` para consultar o ambiente real, estações e RPCs. A
validação e a publicação por escopo estão no [guia de entrega segura](docs/ENTREGA_SEGURA.md).
