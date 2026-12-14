# Regras de negócio

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

## Conferir quantidades, blocos e faces

**TICKET** usa a quantidade de células físicas. Para a célula `i` a partir de zero, via `pos` de 1 a N, o valor é `início + i × N + (pos − 1)`. Com início 1, 100 células e duas vias, são 100 células e 200 números. Preserve o início zero quando informado.

**Multi-Artes** exige o mesmo número de folhas por bloco em todos os modelos. Para frente e verso, confira o ID da numeração e seu `print_mode`. O texto comercial sozinho não distingue duplicação de verso, verso fixo e pares de páginas. Preserve a continuidade quando a regra for sequencial global.

## Onde conferir

- [Instruções do projeto](../../AGENTS.md)
- [regras_imposicao_ticket.md](../regras_imposicao_ticket.md)
- [verso-tipo-canonico-2026-10-06.md](../verso-tipo-canonico-2026-10-06.md)
- [engine.py](../../engine.py)

**Material anterior e complementar** · [PEDIDOS-PRODUCAO.md](../../PEDIDOS-PRODUCAO.md)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-11-13 | Histórico | [Escala do fundo no editor de numerações](../previa-fundo-numeracao-2026-11-13.md) |
| 2026-10-27 | Histórico | [Numeração compatível com frente e verso](../correcao-2026-10-27-numeracao-verso-pronto.md) |
| 2026-10-27 | Histórico | [Arte de fundo do verso no editor — 27/10/2026](../registro-2026-10-27-fundo-verso-numeracao.md) |
| 2026-10-26 | Histórico | [Faixa vazia usa a quantidade do modelo](../faixa-vazia-quantidade-20261026.md) |
| 2026-10-07 | Histórico | [verso_tipo ausente ou desconhecido — Só frente](../correcao-verso-tipo-padrao-frente-2026-10-07.md) |
| 2026-10-06 | Histórico | [Padronização de verso_tipo — implementação local](../verso-tipo-canonico-2026-10-06.md) |
| 2026-10-04 | Histórico | [Compatibilidade dos elementos de numeração](../numeracao-compatibilidade-2026-10-04.md) |
| 2026-10-04 | Histórico | [Condições para o tipo Ticket](../numeracao-ticket-condicoes-2026-10-04.md) |
| 2026-10-01 | Histórico | [Preservar modelo e BLOCO ao selecionar no Pedido](../correcao-bloco-modelo-selecao-2026-10-01.md) |
| 2026-09-29 | Histórico | [Zeros nos elementos de Camarote](../registro-2026-09-29-camarote-zeros.md) |
| 2026-09-25 | Histórico | [Pedido 22444 — falso bloqueio de integridade da numeração](../correcao-2026-09-25-numeracao-pedido-22444.md) |
| — | Referência | [Lista de Numerações (Catálogo)](../lista_de_numeracoes.md) |
| — | Referência | [Regra Geral de Centralização de Artes (PDF, JPG, PNG, SVG)](../regra_centralizacao.md) |
| — | Vigente | [Regras de Imposição e Numeração — Tipo TICKET](../regras_imposicao_ticket.md) |
