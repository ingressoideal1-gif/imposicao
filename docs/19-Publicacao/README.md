# Publicação e recuperação

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

[Entrega web e GitHub Actions](../piloto-vps.md) · Piloto em revisão, 28/12/2026.
[NewProd pela VPS](../newprod-vps.md) · Proposta de compilação e distribuição protegida, 29/12/2026.

## Escolher o escopo e comprovar a entrega

Prepare a alteração em uma worktree isolada. Confira base, escopo, arquivos e testes. Para o painel, confira o commit integrado, a implantação da Cloudflare Pages e os arquivos servidos nos domínios previstos.

Registre à parte cada função e migração publicada, o instalador, a adoção por estação e o resultado observado. Reverter o site não restaura banco, arquivos, funções ou executáveis. Para a rotina de documentação, veja [Desenvolvimento](../21-Desenvolvimento/README.md).

Ao encerrar, confirme que a `main` da pasta principal está no mesmo commit que o GitHub. Para PR integrado fora do comando ou sincronização pendente, siga a [sincronia da pasta principal](../ENTREGA_SEGURA.md#sincronia-da-pasta-principal).

## Guias locais e atualização da main · 28/12/2026

O bloqueio observado em `f7f6cb36` incluía guias sem alteração no remoto.
A [sincronia da pasta principal](../ENTREGA_SEGURA.md#sincronia-da-pasta-principal)
agora verifica o backup dos guias locais e mantém o bloqueio quando ambas
as versões mudaram. Confira a igualdade dos commits e a preservação das
edições locais separadamente. Os testes em `tests/test_sincronizar_git.py`
cobrem restauração, conflito e edição concorrente. Para voltar à regra
anterior, reverta a mudança do sincronizador por uma entrega operacional e
preserve os backups existentes.

## Onde conferir

- [PUBLICAR.md](../PUBLICAR.md)
- [ENTREGA_SEGURA.md](../ENTREGA_SEGURA.md)
- [CONFERENCIA_OPERACIONAL.md](../CONFERENCIA_OPERACIONAL.md)
- [entrega-segura.ps1](../../entrega-segura.ps1)

**Material anterior e complementar** · [DEPLOY.md](../../DEPLOY.md)

**Descontinuado para o site** · O fluxo da Vercel com `publicar.ps1` e `voltar.ps1` foi bloqueado. A publicação do NewProd tem instalador e manifesto próprios.

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-11-04 | Histórico | [Páginas públicas da integração Google — 04/11/2026](../integracao-google-paginas-publicas-20261104.md) |
| 2026-09-29 | Histórico | [Entrega segura — zeros de Camarote](../entrega-segura-2026-09-29-camarote-zeros.md) |
| 2026-09-29 | Histórico | [Entrega segura — Criar colunas nos bancos do pedido](../entrega-segura-2026-09-29-pedido-colunas.md) |
| 2026-09-29 | Histórico | [Camarote — frontend v975 e NewProd 1.2.346](../publicacao-2026-09-29-camarote-zeros.md) |
| 2026-09-26 | Histórico | [Entrega segura do portal — validada, aguardando publicação](../entrega-segura-2026-09-26-portal-popup.md) |
| 2026-09-25 | Histórico | [Entrega segura — recomendações imediatas, 25/09/2026](../entrega-segura-2026-09-25-recomendacoes-imediatas.md) |
| 2026-09-25 | Histórico | [Recomendações imediatas — execução em 25/09/2026](../execucao-2026-09-25-recomendacoes-imediatas.md) |
| 2026-09-25 | Histórico | [Publicação web — Cor e Formato](../publicacao-2026-09-25-cores-formatos.md) |
| 2026-09-24 | Histórico | [Entrega segura — integridade da impressão](../entrega-segura-2026-09-24-integridade-impressao.md) |
| 2026-09-24 | Histórico | [Execução local — integridade da impressão](../execucao-2026-09-24-integridade-impressao.md) |
| 2026-09-23 | Histórico | [Entrega segura — fotos na folha combinada do pedido 22241](../entrega-segura-foto-combinada-22241-2026-09-23.md) |
| 2026-09-07 | Histórico | [Auditoria da migração Cloudflare — 07/09/2026](../auditoria-cloudflare-2026-09-07.md) |
| 2026-09-07 | Histórico | [Links do cliente no domínio próprio](../links-cliente-cloudflare-2026-09-07.md) |
| 2026-09-07 | Histórico | [NewProd 1.2.324 — validação local Cloudflare](../newprod-1.2.324-cloudflare-2026-09-07.md) |
| — | Vigente | [entrega-segura.ps1 — fluxo seguro de preparação e publicação](../ENTREGA_SEGURA.md) |
| — | Vigente | [Publicação e recuperação operacional](../PUBLICAR.md) |
| — | Referência | [Entrega por impacto](../entrega-por-impacto.md) |
