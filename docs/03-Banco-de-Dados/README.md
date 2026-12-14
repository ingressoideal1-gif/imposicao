# Banco de dados

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

## Distinguir os dados do Vibe dos dados de produção

No banco compartilhado, identifique o proprietário da tabela, o filtro de empresa, a chave e quem grava. Relacione o item comercial a `pedidos_modelos.id_produto_proposta_origem`. Consulte as exceções por campo antes de considerar uma mudança.

Para uma escrita autorizada, apresente o ambiente, os registros atingidos, a prévia, a recuperação e a releitura. Um arquivo SQL descreve uma intenção. A confirmação de aplicação exige evidência do ambiente correto.

## Onde conferir

- [REGRAS_BANCO.md](../REGRAS_BANCO.md)
- [Contratos de revisão do Vibe](../../sql/revisao_vibe/README.md)
- [Auditoria de RLS](../../sql/auditoria_rls/README.md)

**Exemplo de limite** · A autorização documentada para preencher o peso real de um setor não permite alterar a quantidade de volumes no ERP. Identifique a tabela e a coluna antes de propor uma correção.

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-10-13 | Histórico | [Contorno em Texto — Banco de Dados](../entrega-contorno-texto-banco-20261013.md) |
| 2026-09-09 | Histórico | [Texto — Banco de Dados (09/09/2026)](../registro-2026-09-09-texto-banco-dados.md) |
| — | Referência | [Regras de Banco de Dados — Ideal Imposition + Vibecode](../REGRAS_BANCO.md) |
| — | Referência | [O banco de dados do pedido](../banco_do_pedido.md) |
