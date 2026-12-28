# `entrega-segura.ps1` — fluxo seguro de preparação e publicação

> **Vigente** · [Guia do módulo](19-Publicacao/README.md) · [Índice](README.md)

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
  -> confirmar o commit e iniciar CI e provas locais em paralelo no PR web autenticado
  -> integrar após confirmar as provas do mesmo commit e base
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
| `retomar` | Continua uma publicação web registrada para o `HEAD` da worktree | Sim |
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
Use `atualizar` para consultar a origem. Para revisar somente a documentação, use `.\entrega-segura.ps1 verificar -Escopo Documentacao`.

Em todos os escopos, `verificar`, `commitar` e `publicar` executam `node tests/documentacao_harness.js` em cada validação. A ação `retomar` repete o teste depois de conferir a árvore do commit e antes de prosseguir com o PR. Uma falha interrompe a operação. Não é preciso indicar o teste com `-Teste`.

Revise o conteúdo com o [guia de desenvolvimento](21-Desenvolvimento/README.md). O teste verifica se o README da raiz e o AGENTS.md apontam para o índice, se os guias, páginas e anexos são acessíveis e se os caminhos usados pelas ferramentas continuam disponíveis.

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

O comando bloqueia a publicação quando:

- estiver na branch `main` ou no checkout principal;
- encontrar arquivo modificado fora do escopo declarado;
- encontrar rascunho, artefato de build ou possível segredo na entrega;
- a branch estiver atrás ou tiver divergido de `origin/main`;
- um teste obrigatório, verificação de sintaxe ou `git diff --check` falhar;
- durante a publicação, um asset alterado exigir ajuste de cache e a página
  que o carrega não tiver marcador de versão;
- não houver nenhuma mudança para entregar.

Quando um teste executado após o commit falha, o commit local pode existir e o
PR web continua sem integração pelo comando.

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
| Documentação | revisão do conteúdo e do histórico, links e `git diff --check` |
| Qualquer escopo | validação documental automática, caminho principal, um erro ou limite relevante e revisão de segredos |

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

### Preparação comum

1. consultar `origin/main` e avançar a branch se as regras de `atualizar` permitirem.
2. validar escopo, arquivos e testes.
3. calcular a próxima versão pública e planejar o ajuste de cache nas páginas afetadas.
4. mostrar arquivos, mensagem do commit, versão, escopo e destinos.
5. pedir confirmação final.
6. gravar o ajuste de cache e revalidar, quando aplicável.
7. criar o commit com os arquivos revisados, caso haja mudanças pendentes.

O comando não deve considerar a entrega concluída apenas porque o `git push`
funcionou. Publicação concluída exige check da hospedagem bem-sucedido e os
arquivos públicos correspondentes à fonte validada.

`-Sim` responde à confirmação final e mantém todas as validações. `-Simular`
preserva a branch, os arquivos e o índice. Se a base estiver atual, a simulação
valida a entrega e calcula o próximo cache. Se houver avanço direto pendente,
ela mostra o plano e orienta executar `atualizar` antes da validação. O ajuste
de cache é gravado após a confirmação e passa pelas validações antes do commit.

### Frontend por PR autenticado

O comando usa a credencial GitHub do `gh` ou do Git Credential Manager, quando
disponível. A credencial fica em memória. O scanner verifica o `HEAD` inteiro
antes de enviar o commit. Um novo PR abre em rascunho para o CI rodar junto com
os testes locais de Produção/Piloto e a preparação do artefato do Piloto.

O comando exige worktree limpa e confirma repositório, branch, commit, árvore e
base do PR. Confere os hashes das provas locais e o sucesso explícito do CI do
mesmo PR, commit e base. Só então marca o PR como pronto e solicita o merge
protegido. Depois, confirma o commit integrado, cria a tag anotada aplicável,
aguarda o check Cloudflare Pages e compara os hashes públicos com cache-buster.
Registra o resultado da publicação e sincroniza a pasta principal com backup verificado.

### Retomar o mesmo PR

O registro `entrega-tempos/frontend-<SHA>.json` fica no diretório Git da
worktree. Ele vincula o PR, a versão do cache e as provas ao commit e à base.
Quando o CI ainda estiver pendente ao atingir `-TimeoutIntegracaoSegundos`, o
comando retorna `AGUARDANDO_INTEGRACAO`. O padrão é 900 segundos. Use `0` para
consultar o CI uma vez, após a etapa de provas locais.

```powershell
.\entrega-segura.ps1 retomar -Simular
.\entrega-segura.ps1 retomar -TimeoutIntegracaoSegundos 900
```

`-Simular` confere a correspondência do registro com a worktree e mostra os
dados da retomada. `-Sim` responde à confirmação para continuar. `retomar`
preserva o PR, o commit e a versão já escolhidos. Provas ainda ausentes ou
divergentes precisam ser obtidas novamente antes do merge. Se a `main` mudou,
incorpore a nova base na branch e valide uma nova entrega. Para um PR já
integrado, o comando confirma as provas e completa a verificação pública.

### Demais modos de integração

Sem credencial para o fluxo autenticado, as validações locais e os artefatos
aplicáveis precedem o envio da branch. Se `gh` estiver ausente, o comando
apresenta a URL para integração manual e retorna `AGUARDANDO_INTEGRACAO`.
Os demais escopos mantêm sua sequência própria.
O push direto exige a opção explícita:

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
| `PRINCIPAL_ALINHADA` | Commit da pasta principal confirmado com o remoto, sem comprovar implantação |
| `SINCRONIA_PENDENTE` | Pasta principal atrasada, divergente ou bloqueada por trabalho local |
| `FALHA_ANTES_DA_PUBLICACAO` | Nenhuma mudança pública ocorreu |
| `FALHA_APOS_INTEGRACAO` | Código integrou, mas implantação ou prova pública falhou |

O relatório deve incluir:

- worktree e branch;
- hash do commit local ou integrado e tag, quando houver;
- arquivos incluídos;
- testes executados e resultados;
- documentos atualizados ou justificativa para manter a orientação atual;
- hospedagem e URLs conferidas;
- hashes locais e públicos;
- limites da comprovação;
- ação de recuperação indicada, se necessária.

## Recuperação

- PR web autenticado em andamento: use `retomar` na worktree com o mesmo `HEAD`.
- CI reprovado: investigue a execução registrada antes de retomar. Qualquer
  alteração no commit ou na base exige novas provas.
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

Ao concluir uma publicação ou retomada, a Entrega Segura busca a `main` do remoto.
Se ela continua no commit integrado, o comando tenta atualizar a pasta principal
por avanço direto e confirma novamente o commit no servidor. Uma entrega só
termina com `PUBLICADA_E_VERIFICADA` quando as duas pontas coincidem, sem
commits à frente ou atrás. A branch isolada pode ficar um commit atrás pelo
próprio merge do PR.

A conferência distingue a posição dos commits das edições locais. Com a
`main` já alinhada, nenhuma edição precisa ser movida e nenhum backup novo é
gerado. Desde 28/12/2026, o avanço admite edições locais fora do índice em
`formats_db.json`, arquivos Markdown sob `docs/` e guias `README.md` sob
`ferramentas/`. Arquivos de instruções `AGENTS.md` ficam fora da exceção.
Os guias precisam ser arquivos regulares já rastreados. O sincronizador
mantém cada edição no lugar, fora do commit, e confere seus bytes antes e
depois do avanço.

Se o remoto também mudou um dos guias editados, a sincronização para e
informa o caminho. Confira as duas versões antes de reconciliar o conteúdo.
O comando não escolhe entre versões nem combina trechos automaticamente.
Uma edição durante a criação do backup também interrompe a operação.

Commits exclusivos, outra branch, alterações preparadas para commit, outras
edições rastreadas e colisões com arquivos locais, inclusive ignorados,
impedem o avanço. Se o remoto avançar novamente ou a proteção falhar, confira
o motivo e preserve o trabalho antes de repetir. A publicação comprovada
continua registrada como `PUBLICADA_E_VERIFICADA_SINCRONIA_PENDENTE`.

### Concluir um PR integrado fora do comando

Na cópia de entrega, consulte primeiro a situação. Se o alvo estiver correto,
execute a segunda linha para alinhar com backup automático.

```powershell
.\entrega-segura.ps1 sincronizar
.\entrega-segura.ps1 sincronizar -Sim
```

`-Simular` impede o avanço, inclusive com `-Sim` ou `-BackupPrincipal`.
Se necessário, informe `-Python` com o interpretador do projeto. O código 2
indica sincronia pendente. Verifique `PRINCIPAL_ALINHADA` e o commit
confirmado antes de encerrar. Essa ação não publica nem instala aplicativos.

### Recuperação

Antes de avançar, o modo automático cria um pacote local em
`%LOCALAPPDATA%\Ideal Imposition\BackupSincronia`. O pacote contém o histórico
da `main` anterior, a configuração local quando editada e os guias modificados
nos caminhos indicados em `guias_locais` no manifesto. Exige Python
com `cryptography` e `pywin32`. A chave AES-256-GCM fica protegida pela DPAPI da
conta Windows. O ensaio abre o pacote salvo, restaura os objetos Git em
pasta temporária, executa `git fsck` e compara os bytes da configuração e
dos guias em memória. Com guias locais, um pacote fornecido por
`-BackupPrincipal` precisa conter as mesmas versões e corresponder ao avanço.
A ferramenta não apaga pacotes antigos.

Para recuperar, use a mesma conta, valide a pasta com `conferir_backup` e abra
o ZIP com `ler_pacote` de [sincronizar_git.py](../ferramentas/sincronizar_git.py).
Extraia `main.bundle` para uma pasta privada e faça um clone separado com
`git clone -b main main.bundle recuperacao`. Confira o commit anterior no
manifesto. Recupere os guias em pasta separada, pelos caminhos relativos
registrados, e compare cada arquivo e a configuração antes de restaurar.

A opção `-BackupPrincipal` continua aceitando um backup fornecido com hash
e ensaio validados. Confira a cobertura do clone e das edições locais.
Para as demais cópias de trabalho, arquivos particulares e dados da estação,
siga o [procedimento de backup completo](BACKUP_RESTAURACAO.md).
