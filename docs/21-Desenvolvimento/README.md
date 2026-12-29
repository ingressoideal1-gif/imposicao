# Desenvolvimento e manutenção

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

[Testes em série no Linux](../piloto-vps.md) · Piloto em revisão, 28/12/2026.

## Preparar uma alteração e validar a documentação

Leia as instruções aplicáveis e confira branch, diferenças e arquivos não rastreados. Escolha o módulo, identifique o contrato, reproduza o caso com dados sintéticos e teste um limite. O fluxo de entrega parte de uma cópia isolada.

O encerramento de cada desenvolvimento inclui a revisão documental. Atualize a orientação afetada na mesma entrega e cite os arquivos no relatório. Se a orientação continuar válida, justifique no relatório por que nenhuma edição foi necessária. Para consultas operacionais, confirme antes o alvo e o acesso. A conferência operacional completa acessa serviços reais.

## Encerramento do leitor Git · 28/12/2026

Nas execuções #789 e #795 da `main`, o Pester encontrou uma pasta em uso na limpeza de `ConferirSegredos.Tests.ps1`. Na base `6da11f09`, a ausência de um blob em HEAD pode interromper o lote antes do fechamento da entrada de `git cat-file`. O scanner fecha a entrada também na saída por erro e aguarda até dois segundos antes de recorrer ao encerramento forçado. A verificação continua falhando quando falta um blob.

O teste local exige que seja possível renomear o repositório sintético após o erro. A regressão falhou antes da correção e passou em cinco rodadas com Pester 5.9.0 no Windows. Falta confirmar o resultado no GitHub Actions. Para recuperar o comportamento anterior, reverta a alteração de `ferramentas/conferir-segredos.ps1` junto com a asserção de renomeação.

## Onde conferir

- [Instruções do projeto](../../AGENTS.md)
- [Guia do projeto](../../README.md)
- [ENTREGA_SEGURA.md](../ENTREGA_SEGURA.md)
- [documentacao_harness.js](../../tests/documentacao_harness.js)

**Material anterior e complementar** · [agente.md](../../agente.md) · [Regras anteriores](../../.agents/AGENTS.md) · [prompt_Antigravity_jr.md](../../prompt_Antigravity_jr.md)

## Revisão antes da entrega

1. Abra o [README da raiz](../../README.md#desenvolvimento) e confirme o ambiente. Leia as instruções aplicáveis ao arquivo. Use uma worktree isolada e uma base atualizada.
2. Atualize o guia do módulo. Para uma nova página, registre data, finalidade, fonte da decisão, limites e próximo teste. Inclua um link relativo no guia ou em outra página já acessível. Use os caminhos existentes quando houver consumidores diretos.
3. Para uma entrega, diferencie preparação, publicação, instalação e aceite. Registre apenas evidências autorizadas. Se um plano já foi executado, mantenha sua data e aponte para o encerramento.
4. Confira as diferenças, os arquivos novos e a navegação. Registre as falhas encontradas. Uma revisão documental isolada dispensa o build e a consulta aos serviços de produção.

Na raiz da worktree, com Node disponível, execute o teste local sem instalar dependências.

```powershell
node tests/documentacao_harness.js
git diff --check
```

O teste verifica os links locais em Markdown, o acesso às páginas e aos anexos de `docs/` pelo índice e os caminhos usados pelas ferramentas. Os nomes de arquivo são sensíveis a maiúsculas. Não consulta sites externos nem valida o conteúdo dos anexos.

A Entrega Segura executa o teste automaticamente em todos os escopos. Para verificar uma alteração exclusivamente documental, use a cópia isolada com a referência local de `origin/main` disponível.

```powershell
.\entrega-segura.ps1 verificar -Escopo Documentacao
```

Para consultar uma pasta que contém registros particulares, use `node tests/documentacao_harness.js --somente-versionados`. O comando lê o conteúdo atual dos caminhos rastreados, inclusive edições locais, e informa quantos arquivos ficaram de fora. A Entrega Segura sempre faz a verificação completa na cópia isolada, incluindo documentos novos que o Git ainda não rastreia. Revise a privacidade de cada registro antes de incluí-lo.

### Modelo de encerramento

| Campo | O que registrar |
|---|---|
| Data, módulo e situação | Quando ocorreu o fato e qual orientação ele substitui |
| Decisão | Regra que mudou e identificador técnico relevante |
| Fonte | Commit, versão e ambiente verificados |
| Evidência | Cenário, resultado e limites da verificação |
| Recuperação | Como voltar com segurança e quais dados preservar |
| Pendência | Próximo teste, ambiente e critério de aceite |

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| — | Referência | [Docker para backup e ensaio do banco](../DOCKER_PREPARACAO.md) |
