# Segurança e acessos

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

## Verificar identidade, autorização e isolamento

Identifique o ambiente, o papel e a empresa. Diferencie a autenticação online da autorização local da estação. A API local confere as permissões por operação. Para uma falha, registre o recurso e a decisão sem copiar credenciais ou dados pessoais.

No Supabase, verifique o responsável pelo objeto, os consumidores e as permissões efetivas. Scripts antigos de RLS registram decisões de uma data específica. Uma mudança compartilhada depende de escopo e autorização.

## Onde conferir

- [ARQUITETURA.md](../ARQUITETURA.md)
- [Auditoria de RLS](../../sql/auditoria_rls/README.md)
- [autorizacao_local.py](../../autorizacao_local.py)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-10-19 | Histórico | [Credencial com PDF no gabarito — preparação local](../correcao-2026-10-19-credencial-preparacao-local.md) |
| 2026-10-07 | Histórico | [Sessão local e intervalo de atualização — 07/10/2026](../sessao-e-atualizacao-20261007.md) |
| 2026-09-25 | Histórico | [Publicação das sessões pendentes — 25/09/2026](../publicacao-sessoes-2026-09-25.md) |
| 2026-09-20 | Histórico | [Consolidação das sessões — 20/09/2026](../sessoes-em-dia-2026-09-20.md) |
| 2026-09-19 | Histórico | [Migração de pedidos_bancos sem acesso anônimo](../migracao-bancos-pedido-sem-anon-2026-09-19.md) |
| 2026-09-16 | Histórico | [Aplicação de restrição RLS/ACL — e-deal](../aplicacao-rls-2026-09-16.md) |
| 2026-09-16 | Histórico | [Segunda contenção — TRUNCATE anônimo em pagamentos](../aplicacao-rls-truncate-2026-09-16.md) |
| 2026-09-16 | Histórico | [Execução do plano RLS — 16/09/2026](../execucao-rls-2026-09-16.md) |
| 2026-09-16 | Histórico | [Resultado da coleta RLS — e-deal / produção](../resultado-coleta-rls-2026-09-16.md) |
| 2026-09-16 | Histórico | [Validação isolada — bloquear DELETE anon em pagamentos](../validacao-pagamentos-rls-2026-09-16.md) |
| 2026-09-07 | Histórico | [Primeira entrega local — propostas sem anon](../entrega-propostas-sem-anon-2026-09-07.md) |
| 2026-09-07 | Histórico | [Inventário de acessos Supabase — Imposition](../inventario-supabase-acessos-2026-09-07.md) |
| — | Referência | [Acesso as configuracoes de Aproveitamento](../APROVEITAMENTO_ACESSO.md) |
| — | Referência | [Validação RLS com o mantenedor do ERP](../validacao-erp-sem-codigo-rls.md) |
