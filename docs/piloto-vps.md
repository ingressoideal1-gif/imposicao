# Imposition na VPS e compilação Windows

[Publicação](19-Publicacao/README.md) · [Desenvolvimento](21-Desenvolvimento/README.md) · [NewProd](08-NewProd/README.md)

## Situação em 28/12/2026

Proposta sobre `691994b5`, sem integração ou publicação nesta etapa. A VPS compartilhada tem limite de um processador e 3,5 GB de RAM. O clone usa uma chave SSH de escrita exclusiva do repositório, sem token pessoal, sem credencial de publicação e sem chaves de produção do Supabase. A chave de leitura permanece disponível para recuperação.

O servidor do GitHub exige PR para a main, base atualizada, resolução das conversas e a verificação `Windows - seguranca e recuperacao` do GitHub Actions, inclusive para administradores. Não há quantidade mínima de aprovações humanas. O clone da VPS também rejeita push direto na main, exclusão e reescrita de branches. O hook local complementa a proteção do GitHub. Uma chave de escrita pode alterar outras branches. Para suspender o acesso, revogue somente a chave de desenvolvimento em Deploy keys e restaure a configuração SSH de leitura do clone. Não apague a árvore de trabalho.

## Testes em Linux

Usar uma cópia limpa da branch revisada e as dependências do piloto. Para uma nova instalação autorizada, usar Python 3.14 em venv, Node 22, Deno 2.9.5 e as restrições de versões do projeto. O arquivo de desenvolvimento traz os marcadores de plataforma. Evitar instalar o lock do Windows diretamente no Linux.

```bash
cd ~/imposition
. ~/venvs/imposition/bin/activate
uv pip install --only-binary :all: -r requirements-dev.txt -c requirements-windows.lock
uv pip check
npm ci --ignore-scripts
python ferramentas/testar_linux.py motor
python ferramentas/testar_linux.py navegador
python ferramentas/testar_linux.py completa
```

O executor copia os arquivos rastreados da pasta de trabalho para uma pasta descartável. Arquivos novos precisam estar no índice. O Bubblewrap usa perfil temporário, processos e rede separados. O teste de rede exige apenas a interface de loopback e um socket em 127.0.0.1. Uma falha nessa etapa interrompe os testes. A cópia não leva o histórico Git nem a configuração SSH. Não executar com arquivos operacionais, segredos ou um checkout que recebeu dados reais. O grupo completo pode precisar de Git, Deno com cache preparado, fontes, bancos sintéticos e componentes de plataforma.

O grupo motor inclui os testes de PDF, simulação GDI e coerência da suíte. O grupo navegador executa a regressão de integridade da portaria com requisições simuladas. Para ele, instalar antecipadamente um navegador Linux aprovado em /usr ou /opt/google/chrome e indicar o executável por `PUPPETEER_EXECUTABLE_PATH`. Em servidor sem navegador, executar esse grupo no CI. Todos os grupos usam pytest em série. A opção completa mantém visíveis as falhas e os testes pulados pelos próprios casos. Ela não equivale à seleção menor do CI.

O Windows continua responsável pela validação de DPAPI, migração, spool nativo e empacotamento. O teste GDI isolado usa substitutos em memória, sem impressão física. A ordem dos testes deixou de ser pré-requisito para o PDF de dupla numeração.

## Entrega do frontend

O script [entrega-vps.ps1](../ferramentas/entrega-vps.ps1) exige PowerShell 7, Git e Node. Na VPS use `export PATH="$HOME/.local/bin:$PATH"` para incluir o PowerShell 7.7.1 do usuário. A origem SSH usa a API pública em leitura e o navegador do responsável para abrir o PR. Se a API não confirmar a proteção ou atingir o limite de consultas, a operação para. Não configure um token pessoal para contornar a falha. A opção HTTPS com credencial continua disponível em máquina confiável.

Use somente HTML, JS e CSS diretamente em frontend. As mudanças de NewProd, CI e deste roteiro são entregas próprias. Para uma entrega web, após a integração das ferramentas, comece no clone da VPS e escolha um nome novo para cada proposta.

```bash
cd ~/imposition
export PATH="$HOME/.local/bin:$PATH"
git fetch origin main --tags
git worktree add -b vps/nome ../imposition-web origin/main
cd ../imposition-web
```

1. Preparar a alteração na worktree. Adicionar ao índice arquivos novos revisados.
2. Rodar `pwsh -File ferramentas/entrega-vps.ps1 Plano` para conferir a base, a sintaxe, o escopo e a versão de cache antes do commit.
3. Com autorização para editar, usar `pwsh -File ferramentas/entrega-vps.ps1 Cache`. Conferir o diff e as referências HTML. Validar os testes da mudança. Com autorização de commit, registrar os caminhos exatos em um único commit sobre origin/main.
4. Com autorização, `pwsh -File ferramentas/entrega-vps.ps1 Enviar -ConfirmarEnvio` envia apenas a branch e confere seu SHA. No celular, abra o endereço exibido pelo script e selecione a criação de PR em rascunho para a main. Em HTTPS autenticado o rascunho é criado pela API. Se a branch remota já tiver outro commit, a operação para. Como alternativa de recuperação, `Exportar -Destino ../proposta.bundle` prepara um arquivo local sem envio.
5. Revisar o diff e as provas do mesmo commit e base na [Entrega Segura](ENTREGA_SEGURA.md). Somente com autorização de publicação e testes aprovados, retirar o rascunho e usar **Create a merge commit** no GitHub. Squash e rebase não preservam os dois pais exigidos na conferência. A Cloudflare Pages acompanha a main. Não é necessário executar PowerShell no Windows local.
6. Na branch da proposta, executar `git fetch origin main --tags` e `pwsh -File ferramentas/entrega-vps.ps1 Conferir`. O script exige os pais e a árvore do merge, o CI do commit revisado, a confirmação da Cloudflare e os hashes nos dois domínios. Se a main avançou, revisar a nova base. Para registrar a tag somente após autorização específica, repetir `Conferir -ConfirmarTag -VersaoEsperada N`, substituindo N pelo número mostrado no plano, sem a letra v. Uma tag divergente interrompe o fluxo. Nunca force a substituição.

## GitHub Actions e Windows

O [fluxo proposto](../.github/workflows/vps.yml) usa permissões de leitura. Em PRs de branches `vps/`, a verificação obrigatória de [integridade](../.github/workflows/integridade.yml) também exige sucesso das provas Linux e Windows hospedadas. O executor Windows usa as versões fixadas de empacotamento, verifica o SHA-256 do WiX 3.14.1 e audita o EXE oficial, o preservador e o MSI. O pacote de compatibilidade do Piloto é separado. Nenhum instalador é executado.

Só a execução manual na main retém por cinco dias os três binários auditados e os recibos de SHA e commit. São arquivos para revisão, sem liberação para estações. Não distribuir o resultado como atualização nem reaproveitar o número de uma versão publicada. Para uma release do agente, seguir [a transição oficial](transicao-newprod-piloto-oficial.md) e as exigências do manifesto por estação.

## Encerramento do piloto local

- **Evidência.** No Windows, 360 testes passaram e dois casos que dependem do pool local de QR foram pulados. Passaram também sete testes de navegador com dados simulados, sete testes das ferramentas e 39 testes Pester da Entrega Segura. O ensaio do EXE e MSI usou o venv existente e o WiX local 3.11.2. O instalador de 197.701.632 bytes e o executável separado do Piloto passaram pelo verificador de pacote público. O ambiente fixado para Actions ainda precisa ser executado.
- **Prova de entrega web.** O cenário sintético usa Git em disco e simula a API e os domínios. Cobre envio por SSH sem token, retomada, bloqueio de verificação com origem incorreta, divergência no segundo domínio e registro idempotente da tag após o merge.
- **Limites.** A suíte completa original na VPS teve 820 falhas e 68 erros. Os grupos selecionados não comprovam a suíte completa. A extensão não distribui instaladores às estações, não lança funções ou migrações e não altera dados de produção.
- **Recuperação.** Antes do merge, preservar a pasta principal e manter a proposta na branch isolada. Depois de integrada, reverter pelo fluxo protegido em PR próprio. O acesso de leitura, a publicação atual e os artefatos das estações permanecem independentes.
- **Aceite pendente.** Executar Linux em série, revisar o resultado completo por plataforma, observar os jobs reais do PR, conferir os hashes de uma compilação manual e validar uma publicação autorizada. Conservar o fluxo atual até esse aceite.

Para a proposta de distribuição do agente por pedido Git, consulte [NewProd pela VPS](newprod-vps.md). Os artefatos de revisão deste piloto não são usados no novo fluxo.
