# NewProd

[Índice geral](../README.md) · Guia de consulta · Revisão de 17/12/2026

[NewProd pela VPS](../newprod-vps.md) · Proposta de distribuição pelo canal oficial, 29/12/2026.

## Compilação para revisão · 28/12/2026

Os scripts de build aceitam um caminho explícito de Python. Para a geração do MSI, informe o diretório do WiX com `-WixBin`. Se esse diretório não contiver os dois compiladores, a etapa falha. No GitHub Actions também fica bloqueado o download alternativo. A auditoria dos binários continua obrigatória. A validação local sobre `691994b5` gerou EXE e MSI com o WiX 3.11.2, sem instalação ou publicação. Para recuperação, mantenha o artefato já publicado e reverta a alteração dos scripts pelo fluxo protegido.

## Identificar o executável, a porta e a versão efetiva

O produto oficial é `NewProd.exe`, iniciado por `agent_oficial.py` em `127.0.0.1:9001`. O agente original usava a porta 9000. O Piloto independente também usou 9001. Confira executável, canal, versão ativa e identidade da estação em conjunto.

Compare fonte, pacote, manifesto liberado para a estação e versão em execução. Preserve os pedidos preparados e a identidade da fila ao migrar. Evite dois consumidores da mesma fila. Antes de reiniciar, confira ociosidade e trabalhos em andamento.

## Prévia dos modelos

Em 17/12/2026, o usuário aprovou a nova visualização do NewProd 1.4.32.
Ao abrir um modelo, a tela mostra uma peça. Use **Visualizar montagem** para
conferir a folha inteira. O [guia do Pedido](../tela_do_pedido.md) registra
o aceite e a validação técnica dos 70 modelos da O.S. 26506.

## Onde conferir

- [transicao-newprod-piloto-oficial.md](../transicao-newprod-piloto-oficial.md)
- [NEWPROD_DISTRIBUICAO_PROTEGIDA.md](../NEWPROD_DISTRIBUICAO_PROTEGIDA.md)
- [CONFERENCIA_OPERACIONAL.md](../CONFERENCIA_OPERACIONAL.md)
- [perfil_oficial.py](../../perfil_oficial.py)

**Material anterior e complementar** · [GUIA_AGENTE.md](../../GUIA_AGENTE.md)

O guia de instalação em imagem e as instruções de MSI do Piloto registram versões anteriores. Para novas instalações e atualizações, confira primeiro o perfil oficial e o canal da estação.

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-11-11 | Histórico | [Logs remotos das estações — implementação local](../logs-remotos-estacoes-20261111.md) |
| 2026-10-16 | Histórico | [NewProd 1.3.12 — Montagem no painel local](../registro-2026-10-16-newprod-1312-montagem.md) |
| 2026-10-13 | Histórico | [Compatibilidade das fontes NewProd — 13/10/2026](../compatibilidade-newprod-20261013.md) |
| 2026-10-13 | Histórico | [Montagem reconhece o agente Piloto — 1.2.398](../registro-2026-10-13-montagem-porta-piloto.md) |
| 2026-10-10 | Histórico | [Piloto 1.2.379 — layout do pedido e abertura da produção](../layout-carga-379-20261010.md) |
| 2026-10-09 | Histórico | [Atualização por qualquer operador — NewProd 1.2.376](../atualizacao-sem-administrador-20261009.md) |
| 2026-10-09 | Histórico | [Piloto 1.2.378 — downloads sem janela aberta](../coleta-segundo-plano-378-20261009.md) |
| 2026-10-09 | Histórico | [Piloto 1.2.377 — conferência por revisão nas estacoes](../piloto-estacoes-377-20261009.md) |
| 2026-10-08 | Histórico | [Atualização manual no painel](../atualizacao-manual-painel-20261008.md) |
| 2026-10-07 | Histórico | [Histórico de impressão por pedido, modelo e estacao](../historico-impressao-estacoes-20261007.md) |
| 2026-10-07 | Histórico | [Gerenciamento das estacoes — 07/10/2026](../registro-2026-10-07-gestao-estacoes.md) |
| 2026-10-07 | Histórico | [Instalador independente do NewProd Piloto](../registro-2026-10-07-msi-piloto.md) |
| 2026-10-05 | Histórico | [Piloto — conferência por revisão do pedido](../registro-2026-10-05-piloto-revisao-pedido.md) |
| 2026-10-04 | Histórico | [Registro da entrega — desempenho e conferência do Piloto](../registro-2026-10-04-piloto-desempenho-e-conferencia.md) |
| 2026-09-29 | Histórico | [NewProd 1.2.344 — campos obrigatórios dos modelos](../newprod-campos-obrigatorios-1.2.344-2026-09-29.md) |
| 2026-09-29 | Histórico | [NewProd 1.2.345 / painel v972](../newprod-prazos-1.2.345-2026-09-29.md) |
| 2026-09-09 | Histórico | [NewProd — gerenciamento de temporários e diagnóstico por estação](../registro-2026-09-09-newprod-temporarios.md) |
| — | Vigente | [Conferência operacional](../CONFERENCIA_OPERACIONAL.md) |
| — | Referência | [Distribuição do NewProd sem dados privados](../NEWPROD_DISTRIBUICAO_PROTEGIDA.md) |
| — | Histórico | [Instalar piloto MSI](../instalar-piloto-msi.txt) |
| — | Histórico | [NewProd — produção e Piloto](../newprod-producao-e-piloto.md) |
| — | Vigente | [NewProd Piloto como produto oficial](../transicao-newprod-piloto-oficial.md) |
