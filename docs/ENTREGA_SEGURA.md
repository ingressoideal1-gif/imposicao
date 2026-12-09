# `entrega-segura.ps1` — fluxo seguro de preparação e publicação

O fluxo de entrega web usa Cloudflare Pages. Cada entrega exige suas próprias
validações e comprovação pública.

Este documento define o contrato do `entrega-segura.ps1`. O procedimento
operacional está em [`PUBLICAR.md`](PUBLICAR.md). Os scripts `publicar.ps1` e
`voltar.ps1` pertencem ao fluxo Vercel legado e estão bloqueados.

## Objetivo

Automatizar a parte repetível de uma entrega sem misturar trabalhos, esconder
falhas ou anunciar uma publicação antes de comprová-la. O comando deve conduzir
o fluxo abaixo:

```text
preparar worktree isolada a partir de origin/main
  -> atualizar a base da worktree se houver avanço direto
  -> validar escopo e arquivos
  -> criar o commit local, se quiser guardar a entrega antes de publicar
  -> para publicar, atualizar a base e validar novamente
  -> versionar cache no frontend quando necessário
  -> enviar e integrar
  -> comprovar a publicação
```

O comando não substitui a análise do problema nem decide regras de negócio. Ele
começa com um escopo já definido e termina com evidências verificáveis da
entrega.

## Nome e sintaxe

O comando será executado da raiz do repositório:

```powershell
.\entrega-segura.ps1 <acao> [parametros]
```

| Ação | Finalidade | Publica? |
|---|---|---:|
| `preparar` | Atualiza as referências e cria branch/worktree isolada | Não |
| `atualizar` | Consulta a origem e avança a branch da entrega quando houver fast-forward seguro | Não |
| `verificar` | Valida com a referência local de `origin/main` | Não |
| `commitar` | Valida e cria um commit local com os arquivos informados | Não |
| `publicar` | Atualiza a base, valida, integra e comprova a publicação | Sim |
| `sincronizar` | Confere o alinhamento da pasta principal e pode aplicá-lo com backup validado | Não |

## 1. Preparar uma entrega

```powershell
.\entrega-segura.ps1 preparar -Nome retorno-arte-21396
```

Comportamento esperado:

1. validar que o comando está sendo executado no repositório correto;
2. executar `git fetch origin --prune`;
3. localizar o `origin/main` atual;
4. criar uma branch `fix/<nome>` e uma worktree irmã baseada exatamente nesse
   commit;
5. recusar um nome que produza caminho ou branch já existente;
6. mostrar o caminho absoluto criado, branch e commit-base.

O checkout principal não pode ser limpo, atualizado, guardado com `stash` ou
alterado. Mudanças existentes nele pertencem a outro trabalho e devem permanecer
intactas.

Exemplo de resultado:

```text
Worktree: C:\ProjetosLocais\ideal-imposition-retorno-arte-21396
Branch:   fix/retorno-arte-21396
Base:     origin/main @ <commit>
Nada foi publicado.
```

## 2. Atualizar a base da entrega

Execute na worktree isolada antes de começar a editar.

```powershell
.\entrega-segura.ps1 atualizar
```

O comando consulta `origin/main`, compara os históricos e só avança a branch
quando ela estiver apenas atrás e a worktree estiver limpa. O avanço é
fast-forward e protege arquivos ignorados que ocupem caminhos novos da base.
O comando interrompe a operação se houver divergência ou se o avanço for
necessário e houver alterações pendentes. Uma branch que já contém a base atual
pode continuar com seu trabalho local. A execução bem-sucedida informa
`BASE_ATUALIZADA`. Use `-Simular` para ver o plano e obter
`ATUALIZACAO_SIMULADA` sem avançar a branch.

## 3. Verificar antes de publicar

Execute dentro da worktree. A validação usa a referência local de `origin/main`.
Use `atualizar` para consultar a origem.

```powershell
.\entrega-segura.ps1 verificar -Escopo Frontend
```

O escopo pode ser `Auto`, `Frontend`, `EdgeFunctions`, `Documentacao`,
`Operacional` ou `NewProd`. `Operacional` cobre os próprios scripts de entrega.
`Auto` apenas classifica os arquivos; qualquer operação remota de maior impacto
continua exigindo escopo explícito.

Para simular a preparação de `publicar` até a confirmação, incluindo o plano
de atualização do cache:

```powershell
.\entrega-segura.ps1 publicar -Escopo Frontend `
    -Mensagem "Corrige retorno para Arte" -Simular
```

Testes dirigidos adicionais podem ser informados com `-Teste`, desde que estejam
dentro da pasta `tests/`.

### Freios obrigatórios

O comando deve parar, sem commit ou publicação, quando:

- estiver na branch `main` ou no checkout principal;
- encontrar arquivo modificado fora do escopo declarado;
- encontrar rascunho, artefato de build ou possível segredo na entrega;
- a branch estiver atrás ou tiver divergido de `origin/main`;
- um teste obrigatório, verificação de sintaxe ou `git diff --check` falhar;
- durante a publicação, um asset alterado exigir ajuste de cache e a página
  que o carrega não tiver marcador de versão;
- não houver nenhuma mudança para entregar.

A prévia informa a branch, o commit-base, o escopo, os caminhos da entrega e os
testes executados. A confirmação da publicação acrescenta os destinos e a
versão do cache quando aplicável.

### Matriz mínima de validação

| Mudança detectada | Validação mínima |
|---|---|
| JavaScript do frontend | `node --check` nos arquivos alterados e harnesses relacionados |
| HTML/CSS do frontend | referências de assets, teste dirigido disponível e revisão do diff |
| Python local | testes relacionados e importação segura dos módulos afetados |
| Edge Function | testes Deno da função alterada |
| Documentação | links/caminhos, conteúdo e `git diff --check` |
| Qualquer escopo | caminho principal, um erro ou limite relevante e revisão de segredos |

Se o ambiente necessário não existir, o comando deve falhar com uma mensagem
objetiva. Não deve instalar dependências, pular testes ou usar produção como
substituto de uma suíte local.

## 4. Criar o commit local

```powershell
.\entrega-segura.ps1 commitar -Escopo Frontend -Mensagem "Corrige retorno para Arte" `
    -Arquivos 'frontend/pedido.js'
```

Informe em `-Arquivos` a lista exata dos arquivos pendentes da entrega,
com caminhos relativos à raiz. Inclua arquivos novos, modificados ou removidos.
Se um arquivo tiver versões diferentes no índice e na worktree, ajuste a
seleção no Git antes de repetir.
O comando consulta `origin/main`, confere a lista e o escopo, roda as validações
e mostra a prévia antes da confirmação. `-Sim` confirma a criação do commit e
mantém todas as checagens. `-Simular` encerra na prévia e preserva o índice e
o histórico.

O resultado `COMMIT_LOCAL` informa o hash do commit, que fica na branch local.
Quando a entrega já estiver toda commitada e passar nas validações, o comando
retorna `VALIDADA`. O cache público é versionado por `publicar`.

## 5. Publicar

```powershell
.\entrega-segura.ps1 publicar `
    -Escopo Frontend `
    -Mensagem "Corrige retorno de pedido impresso para Arte"
```

A ação `publicar` usa a mesma atualização da base e criação de commit das
ações locais. Ela repete as verificações mesmo quando a entrega já tem commits
locais.

### Ordem obrigatória

1. consultar `origin/main` e avançar a branch se as regras de `atualizar` permitirem.
2. validar escopo, arquivos e testes.
3. calcular a próxima versão pública e planejar o ajuste de cache nas páginas afetadas.
4. mostrar arquivos, mensagem do commit, versão, escopo e destinos.
5. pedir confirmação final.
6. gravar o ajuste de cache e revalidar, quando aplicável.
7. criar o commit com os arquivos revisados, caso haja mudanças pendentes.
8. executar as validações e preparar os artefatos aplicáveis à publicação.
9. enviar a branch remota e integrar por PR, por padrão.
10. criar e enviar a tag anotada `vNNN` no commit integrado, quando aplicável.
11. aguardar o check da hospedagem e a propagação no domínio público.
12. baixar HTML e assets com cache-buster e comparar SHA-256 após normalizar BOM e finais de linha.
13. emitir o relatório final.

O comando não deve considerar a entrega concluída apenas porque o `git push`
funcionou. Publicação concluída exige check da hospedagem bem-sucedido e os
arquivos públicos correspondentes à fonte validada.

`-Sim` responde à confirmação final e mantém todas as validações. `-Simular`
preserva a branch, os arquivos e o índice. Se a base estiver atual, a simulação
valida a entrega e calcula o próximo cache. Se houver avanço direto pendente,
ela mostra o plano e orienta executar `atualizar` antes da validação. O ajuste
de cache é gravado após a confirmação e passa pelas validações antes do commit.

### Integração no GitHub

O padrão será PR. Se não houver ferramenta autenticada capaz de criar e integrar
o PR, o comando deve enviar a branch, imprimir a URL para abertura e parar como
`AGUARDANDO_INTEGRACAO`. Ele não pode mudar silenciosamente para push direto em
`main`.

Uma integração direta poderá existir como opção separada:

```powershell
.\entrega-segura.ps1 publicar -Integracao Direta ...
```

Nesse modo, deve exigir confirmação explícita, provar que o avanço é
fast-forward e abortar se `origin/main` tiver avançado.

## Escopos e limites

### Frontend

- Publica apenas arquivos do painel hospedado.
- Atualiza o identificador `?v=NNN` das referências afetadas.
- Confirma o HTML e cada asset público alterado.
- Não publica automaticamente Edge Functions ou agente NewProd.

### Edge Functions

- Exige `-Escopo EdgeFunctions` explícito.
- Lista exatamente quais funções serão enviadas.
- Confirma projeto Supabase e testes antes do deploy.
- Não lê nem imprime valores secretos.

### Banco de dados

O comando nunca executa automaticamente `UPDATE`, `DELETE`, migração ou SQL
remoto. Uma correção de dados reais é uma operação separada, com ambiente,
tabela, filtro, quantidade esperada, prévia, recuperação e pós-validação
apresentados antes da escrita.

### NewProd

`entrega-segura.ps1` não compila nem distribui o agente. Ao
detectar arquivos do motor ou do agente, deve parar e orientar o fluxo próprio
de `publicar_agente.ps1`. Publicar o frontend não comprova atualização da estação
nem impressão física.

### Documentação

Uma entrega somente de documentação não recebe número de asset nem tag pública,
a menos que exista uma decisão explícita de versioná-la como release. Ainda deve
usar branch isolada, revisão do diff e integração rastreável.

## Saída e estados finais

O resumo deve terminar em exatamente um dos estados:

| Estado | Significado |
|---|---|
| `PREPARADA` | Worktree isolada criada |
| `BASE_ATUALIZADA` | Branch da entrega contém a base atual consultada |
| `ATUALIZACAO_SIMULADA` | Plano mostrado e branch preservada |
| `VALIDADA` | Verificações passaram |
| `COMMIT_LOCAL` | Commit criado na branch local da entrega |
| `AGUARDANDO_INTEGRACAO` | Branch enviada, mas ainda fora de `main` |
| `PUBLICADA_E_VERIFICADA` | Integração, prova pública aplicável e Git principal alinhado |
| `PUBLICADA_E_VERIFICADA_SINCRONIA_PENDENTE` | Entrega comprovada; a pasta principal ainda exige preservação/alinhamento |
| `PRINCIPAL_ALINHADA` | Main principal alinhada por avanço direto, sem comprovar implantação |
| `SINCRONIA_PENDENTE` | Pasta principal atrasada, divergente ou bloqueada por trabalho local |
| `FALHA_ANTES_DA_PUBLICACAO` | Nenhuma mudança pública ocorreu |
| `FALHA_APOS_INTEGRACAO` | Código integrou, mas implantação ou prova pública falhou |

O relatório deve incluir:

- worktree e branch;
- hash do commit local ou integrado e tag, quando houver;
- arquivos incluídos;
- testes executados e resultados;
- hospedagem e URLs conferidas;
- hashes locais e públicos;
- limites da comprovação;
- ação de recuperação indicada, se necessária.

## Recuperação

- Antes da integração: corrigir na própria branch e repetir `verificar`.
- Depois da integração, antes da propagação: não declarar sucesso; acompanhar ou
  investigar o check da hospedagem.
- Versão web defeituosa: criar `git revert` rastreável e publicar uma versão
  nova. Nunca usar `reset --hard` ou push forçado.
- NewProd: rollback exige código anterior sob um número de versão superior; não
  é feito por este comando.

## Critérios para considerar o comando implementado

O `entrega-segura.ps1` somente poderá substituir o procedimento atual quando:

- possuir testes automatizados para as decisões e estados que podem ser
  ensaiados sem serviços reais;
- provar que preserva o checkout principal e só o atualiza por avanço direto com backup validado;
- abortar diante de branch divergente e arquivo fora do escopo;
- cobrir sucesso e falha de versionamento, push, hospedagem e comparação pública;
- não vazar segredos nos logs;
- ter sido ensaiado com repositório e serviços simulados;
- ter uma primeira execução real acompanhada e documentada.

Os ensaios em repositório temporário cobrem preparação, atualização da base,
commit local, simulação e freios da entrega. A comprovação de uma publicação
exige as evidências do remoto e da hospedagem daquela entrega.

## Sincronia da pasta principal

O comando confere a pasta principal ao terminar a publicação. Compara os dois
sentidos do histórico; enviar uma branch ou publicar o site não basta para
declarar esta pasta alinhada. Sem `-BackupPrincipal`, a conferência não altera
seus arquivos. Com esse parâmetro, tenta apenas avanço direto da `main`, após
conferir hash AES-256-GCM e evidência de restauração com `git fsck`.

Commits locais exclusivos, alterações rastreadas e arquivos locais ocupando
caminhos novos da `main` impedem a atualização. Não usa stash, reset, limpeza
nem sobrescrita. Preserve cada colisão antes de repetir a operação.

Para conferir ou concluir o alinhamento separadamente, na worktree da entrega:

```powershell
.\entrega-segura.ps1 sincronizar -Python .\.venv\Scripts\python.exe
.\entrega-segura.ps1 sincronizar -Python .\.venv\Scripts\python.exe -BackupPrincipal C:\ProjectBackups\IdealImpositionProtegido\backup-AAAAMMDD-HHMMSS-ID
```

`-Simular` impede o avanço direto, inclusive quando há `-BackupPrincipal`.
O comando consulta o remoto antes de comparar. Código de saída 2 significa
sincronia pendente, sem desfazer uma publicação já comprovada. O alinhamento
Git não instala NewProd, não executa SQL e não valida impressão física.
