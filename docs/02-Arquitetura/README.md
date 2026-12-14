# Arquitetura

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

## Localizar a camada responsável por uma falha

O painel HTML, CSS e JavaScript roda na Cloudflare Pages. Supabase Auth identifica a sessão. PostgreSQL, Storage e Edge Functions atendem ao trabalho compartilhado. Na estação Windows, o NewProd monta o PDF e o envia para impressão.

Se o painel abre mas a geração falha, confira em qual estação o pedido foi preparado e qual perfil está ativo. Para falhas de dados, identifique se a leitura usa o painel, uma função ou uma RPC. Compare o arquivo servido com a fonte da entrega.

## Onde conferir

- [ARQUITETURA.md](../ARQUITETURA.md)
- [script.js](../../frontend/script.js)
- [app.py](../../app.py)
- [agent_oficial.py](../../agent_oficial.py)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-09-30 | Histórico | [Tempo por entrada no card — implantação](../tempo-etapas-servidor-2026-09-30.md) |
| — | Vigente | [Arquitetura atual](../ARQUITETURA.md) |
