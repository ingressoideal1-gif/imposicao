# Desenvolvimento e manutenção

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

## Preparar uma alteração e validar a documentação

Leia as instruções aplicáveis e confira branch, diferenças e arquivos não rastreados. Escolha o módulo, identifique o contrato, reproduza o caso com dados sintéticos e teste um limite. O fluxo de entrega parte de uma cópia isolada.

Ao encerrar, atualize o guia afetado, registre os limites e valide os links. Para consultas operacionais, confirme antes o alvo e o acesso. A conferência operacional completa acessa serviços reais.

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

Para a validação da entrega documental, execute na worktree isolada com a referência local de `origin/main` disponível.

```powershell
.\entrega-segura.ps1 verificar -Escopo Documentacao -Teste tests/documentacao_harness.js
```

Em uma cópia com arquivos locais fora do Git, o teste pode encontrar registros sem índice ou links particulares quebrados. Compare com a base limpa. Revise a privacidade de cada registro antes de incluí-lo.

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
