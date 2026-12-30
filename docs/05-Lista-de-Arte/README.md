# Lista de Arte

[Índice geral](../README.md) · Guia de consulta · Revisão de 30/12/2026

## Entender o cartão, as correções e as prévias

Compare o status de `pedidos_artes`, os modelos e a etapa do link ativo. Identifique a ação de correção e sua origem registrada. O rótulo `REPROVADA_CLIENTE` sozinho não identifica quem pediu a mudança. Uma recarga deve recuperar o que foi salvo.

Confira o ID, a cor, a numeração e as referências de frente e verso. Uma amostra renderizada pode existir sem o PDF da face. Para arte nativa, confira a [Ponte](../09-Ponte-Corel-TraceDraw/README.md). Se houver conflito de revisão, reabra o pedido e confira os modelos antes de repetir a ação.

## Backup de CDR · 30/12/2026

Para confirmar a cópia editável, confira o recibo do nativo. Um backup concluído pode abranger só os PDFs quando a estação conservou o CDR localmente. O [limite de 30 MB](../09-Ponte-Corel-TraceDraw/README.md#backup-de-cdr-até-30-mb--30122026) já está disponível no serviço central e depende da versão da Ponte na estação. Um cancelamento manual encerrado como `failed` aparece como falha quando o cartão ainda corresponde àquela revisão.

A [recuperação automática das versões locais](../09-Ponte-Corel-TraceDraw/README.md#recuperação-dos-cdrs-locais--30122026) está disponível no serviço central desde a versão 37 de `ponte-drive`. A distribuição da Ponte para Windows ainda está pendente. Após instalar a atualização, abrir um pedido pelo CorelDRAW inicia a busca em segundo plano nas estações elegíveis. A recuperação preserva a arte atual e dispensa republicar os PDFs.

## Edição de Entrega e Faturamento · 28/12/2026

Na Lista de Arte, a edição exige permissão e confirmação do valor em `pedidos_artes`. A tela só indica sucesso integral depois de reconciliar o pedido e conferir as linhas. Se o retorno for parcial, confira os registros identificados e reabra o pedido antes de editar de novo. Linhas sem ID só acompanham uma confirmação completa. Se a gravação for confirmada e a reconciliação falhar, confira o pedido antes de repetir a operação.

A correção parte de `43a330d6` e amplia o PR #370. O teste `tests/status_pedidos_artes_harness.js` simula a edição sem acessar o banco. Falta validar a recarga em sessão autorizada. Para recuperar o comportamento anterior, reverta a alteração da tela e do teste. Isso preserva gravações já efetuadas.

## Posição dos cartões no Vibe · 21/12/2026

Ao abrir ou recarregar o pedido, a Lista de Arte apresenta os cartões por `pedidos_modelos.ordem` crescente. Empates usam o ID crescente e modelos sem posição ficam no fim. Os controles de arte, rascunhos e botões da Ponte mantêm a associação ao mesmo modelo. Uma mudança no Vibe durante a edição aparece após nova leitura do pedido.

A posição do cartão pode diferir da página de um documento salvo. Confira o ID e as faces antes de atualizar. A ordem da impressão e a distribuição de um PDF em lote permanecem independentes da nova apresentação. Veja a [regra da Ponte para documentos salvos](../09-Ponte-Corel-TraceDraw/README.md#ordem-dos-modelos-e-das-páginas--21122026).

**Validação e recuperação.** O teste `tests/aviso_arte_vibe_harness.js` conferiu no navegador a ordenação de cinco modelos, incluindo posição zero, empate, ausência de posição e nova ordem, com o ID correto no controle de upload. Para recuperar o desenho anterior, reverta a alteração de `renderAmostrasOSItens` na versão do painel. A alteração visual dispensa gravação no pedido.

## Status do link de aprovação

Revisão de 17/12/2026 sobre a base `16ec518b`. A [Fila de Aprovação](../../frontend/script.js) agrupa as etapas abaixo. O nome da fila, por si só, não indica abertura pelo cliente.

| Status | Critério |
|---|---|
| Em Arte | Falta concluir um modelo ou ainda não há modelos. Um status geral de envio não libera o pedido. |
| Enviar Arte | A arte está pronta para compartilhar e falta o registro de envio do link. Copiar o endereço ou enviar apenas imagens no corpo do e-mail não registra o envio do link. |
| Arte Enviada (azul) | O ChatGuru confirmou a execução do diálogo, informou o envio da mensagem legada ou o SMTP aceitou o e-mail com o link. O aceite não comprova entrega ou leitura. |
| Em Aprovação | O portal registrou a primeira interação com o link, mesmo se o atendimento o compartilhou por fora do painel. |

O retorno explícito ao designer, a alteração solicitada, a correção de produção, a aprovação parcial entre modelos concluídos e as pendências de dados mantêm suas regras. A prévia na aba interna do painel não registra abertura. O link público aberto fora dessa aba não identifica a pessoa que interagiu.

**Servidor em produção em 17/12/2026.** Após o [PR 424](https://github.com/ingressoideal1-gif/imposicao/pull/424), a migração [arte_link_envio.sql](../../sql/arte_link_envio.sql) foi aplicada em transação. A releitura confirmou 3.421 links e nenhum envio retroativo. A função `painel` v295 ficou ativa com JWT, 26 fontes conferidas, HTTP 204 nas duas origens e HTTP 401 sem sessão. O SQL inclui `pedidos_links_cliente.arte_enviada_em` e restringe o registro do aceite ao servidor. A classificação é visual e preserva o vocabulário do ERP. Uma nova versão limpa a marca. A mudança não preenche envios antigos nem reescreve o histórico das filas. Se o provedor aceitar e faltar a marca, conferir o envio antes de repetir.

**Evidência local.** O cenário de cinco modelos prontos e um pendente fica em Em Arte. O teste `tests/card_arte_alteracao.mjs` cobre troca de versão, abertura, permissões e reenvio. O teste `tests/tempo_etapas_sql.cjs` confirmou 3.240 classificações na tela e no PostgreSQL em memória. A suíte Deno passou nos 502 testes. A publicação web depende do PR do frontend e da conferência dos arquivos nos dois domínios. No aceite, conferir após recarga em outra estação as três etapas da mesma versão e repetir após correção. Nenhum envio real faz parte desses testes.

**Recuperação.** Retornar a web para a versão anterior e restaurar o código da função `painel` v294, conferido na base `c1362c2d`. Preservar os registros de envio. Se necessário, restaurar a definição anterior conferida de `imposition_card_arte_calcular` sem apagar dados.

## Conferir a demora na abertura

Separe a espera pelas consultas do tempo de montagem no navegador. Na Lista, confira a fila ativa, os pedidos que voltaram para correção e as prévias. No Dashboard, compare o mesmo período e os mesmos filtros após terminar a carga do histórico. A [revisão de 15/12](abertura-lista-dashboard-2026-12-15.md) descreve a medição local, os limites e o roteiro de aceite.

## Onde conferir

- [lista_de_arte.md](../lista_de_arte.md)
- [arte-transicao-concorrente-20261112.md](../arte-transicao-concorrente-20261112.md)
- [distribuicao-designers-operacao.md](../distribuicao-designers-operacao.md)
- [arte-de-impressao.js](../../frontend/arte-de-impressao.js)

**Material anterior e complementar** · [documentacao_artes.md](../../documentacao_artes.md)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-12-15 | Revisão local | [Abertura da Lista e do Dashboard da Arte](abertura-lista-dashboard-2026-12-15.md) |
| 2026-11-12 | Histórico | [Arte pronta e concorrência entre telas](../arte-transicao-concorrente-20261112.md) |
| 2026-11-11 | Histórico | [Copiar e colar modelos — correção local de 11/11/2026](../correcao-copiar-colar-modelos-20261111.md) |
| 2026-10-31 | Histórico | [Dashboard de Arte — modelos e reprovações](../dashboard-arte-modelos-reprovacoes-20261031.md) |
| 2026-10-31 | Histórico | [Entrega web da distribuição de designers — 31/10/2026](../entrega-distribuicao-designers-2026-10-31.md) |
| 2026-10-31 | Histórico | [Carregamento do dashboard da Lista de Arte](../registro-2026-10-31-dashboard-arte-carga.md) |
| 2026-10-31 | Histórico | [Revisão de interação com gatilhos — correções locais validadas](../revisao-distribuicao-gatilhos-2026-10-31.md) |
| 2026-10-23 | Histórico | [Motivo da correção solicitado pela produção](../corrigir-arte-motivo-producao-20261023.md) |
| 2026-10-13 | Histórico | [Consulta de modelos sem aprovação — NewProd 1.2.390](../correcao-consulta-modelos-20261013.md) |
| 2026-10-13 | Histórico | [Complemento da consulta — NewProd 1.2.391](../correcao-consulta-modelos-391-20261013.md) |
| 2026-10-12 | Histórico | [Cache de artes — NewProd 1.2.389](../correcao-cache-artes-20261012.md) |
| 2026-10-05 | Histórico | [Arte pronta — quantidade e páginas do PDF](../registro-2026-10-05-arte-pronta-pdf.md) |
| 2026-09-30 | Histórico | [Lista de Arte — concluídos sob demanda](../lista-arte-leitura-seletiva-2026-09-30.md) |
| 2026-09-30 | Histórico | [Pesquisa pontual e investigação dos downloads](../lista-arte-pesquisa-direta-2026-09-30.md) |
| 2026-09-29 | Histórico | [Artes presas ao abrir pedido com atualização da lista em andamento](../correcao-2026-09-29-artes-lista-concorrente.md) |
| 2026-09-29 | Histórico | [Campos obrigatórios dos modelos — pedido 22770](../correcao-campos-obrigatorios-modelo-22770-2026-09-29.md) |
| 2026-09-29 | Histórico | [Janela combinada — carregamento e recuperação](../registro-2026-09-29-amostras-carga-recuperacao.md) |
| 2026-09-28 | Histórico | [PDF da numeração — MESCLAR COM A ARTE](../pdf-mesclar-com-arte-2026-09-28.md) |
| 2026-09-26 | Histórico | [Avanço após aprovar as artes](../registro-2026-09-26-avanço-apos-aprovar-arte.md) |
| 2026-09-25 | Histórico | [Combinação de modelos — upload não declarado](../correcao-2026-09-25-uploads-combinados.md) |
| 2026-09-25 | Histórico | [Retorno ao card Em Arte](../correcao-voltar-para-arte-2026-09-25.md) |
| 2026-09-25 | Histórico | [Duplicar para Verso sem Modo PDF](../registro-2026-09-25-duplicar-verso-sem-modo-pdf.md) |
| 2026-09-23 | Histórico | [Pedido 22404 — prévia de Duplicar para Verso no Link do Cliente](../registro-2026-09-23-amostra-duplicar-verso-22404.md) |
| 2026-09-22 | Histórico | [Editor das observações do briefing](../editor-briefing-proposta-2026-09-22.md) |
| 2026-09-22 | Histórico | [Recuperação do carregamento da Lista de Arte — 22/09/2026](../registro-2026-09-22-carga-lista-arte.md) |
| 2026-09-21 | Histórico | [Lista de Arte — páginas do PDF antes de marcar Pronto](../arte-pronta-validacao-pdf-2026-09-21.md) |
| 2026-09-21 | Histórico | [Lista de Arte — carregamento e atualização das amostras](../registro-2026-09-21-desempenho-lista-arte.md) |
| 2026-09-20 | Histórico | [Dropdown Produto — Produção por Cor](../correcao-dropdown-produto-2026-09-20.md) |
| 2026-09-15 | Histórico | [Persistência dos status da arte — 15/09/2026](../registro-2026-09-15-persistencia-status-arte.md) |
| 2026-09-15 | Histórico | [Pedido 21894 — arte compartilhada entre frente e verso no multi_artes](../registro-2026-09-15-verso-mesma-arte-21894.md) |
| 2026-09-11 | Histórico | [Pedido 21869 — arte do verso na impressão individual](../registro-2026-09-11-verso-individual-21869.md) |
| 2026-09-09 | Histórico | [Modelos novos sem arte — pedido 21826](../registro-2026-09-09-modelos-novos-sem-arte.md) |
| — | Referência | [Como a arte entra na peça — e por que a tela tem de copiar a impressora](../como_a_arte_entra_na_peca.md) |
| — | Referência | [Prioridade da alteração na Lista de Arte](../correcao-card-arte-24537.md) |
| — | Referência | [Dashboard da Lista de Arte](../dashboard-lista-arte.md) |
| — | Referência | [Distribuição automática — instalação e operação](../distribuicao-designers-operacao.md) |
| — | Referência | [Criador de Arte (Editor 2D) — documento técnico](../editor_de_arte.md) |
| — | Referência | [Editor de CSV da numeração](../editor_de_csv.md) |
| — | Referência | [Fluxo dos elementos PDF e SVG da numeração](../fluxo_elementos_pdf_svg.md) |
| — | Referência | [Gerenciador de Fotos — a foto como dado variável](../gerenciador_de_fotos.md) |
| — | Referência | [Lista de Arte](../lista_de_arte.md) |
