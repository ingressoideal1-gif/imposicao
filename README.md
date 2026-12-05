# Ideal Imposition

Sistema de produção gráfica para montagem, imposição e impressão de ingressos, pulseiras, credenciais e outros materiais com dados variáveis.

## Fonte de verdade

- Repositório principal: `ingressoideal1-gif/imposicao`
- Branch principal: `main`
- Domínio principal: [imposition.ai-ideal.com.br](https://imposition.ai-ideal.com.br)

## Onde começar

| Tarefa | Referência |
|---|---|
| Entender os componentes e fluxos | [Arquitetura](docs/ARQUITETURA.md) |
| Revisar alterações locais | [Desenvolvimento](#desenvolvimento) e [instruções do projeto](AGENTS.md) |
| Preparar uma entrega ou reverter uma publicação | [Publicação e recuperação](docs/PUBLICAR.md) e [entrega segura](docs/ENTREGA_SEGURA.md) |
| Diagnosticar o NewProd | [Transição para o produto oficial](docs/transicao-newprod-piloto-oficial.md) e [conferência operacional](docs/CONFERENCIA_OPERACIONAL.md) |
| Distribuir e conferir a Ponte | [Distribuição e validação da Ponte](docs/ponte-download-drive-20261029.md) |
| Fazer backup ou restaurar | [Backup e restauração](docs/BACKUP_RESTAURACAO.md) |
| Consultar mudanças anteriores | [Status histórico](docs/STATUS_PROJETO.md) e [changelog](CHANGELOG.md) |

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

Para revisar apenas as alterações locais, sem consultar os ambientes:

```powershell
git status --short
git diff --stat
git diff --check
```

Antes de publicar, execute a conferência operacional:

```powershell
.\ferramentas\conferir.ps1
```

`conferir.ps1` não publica nem cria commits, mas também não é uma verificação
exclusivamente local: consulta o Supabase real, verifica estações, chama RPCs e
executa testes Pester. Use-o quando esses acessos operacionais forem apropriados.

Consulte [docs/PUBLICAR.md](docs/PUBLICAR.md) para o fluxo oficial de publicação.
