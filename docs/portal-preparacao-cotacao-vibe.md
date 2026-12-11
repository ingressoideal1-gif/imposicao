# Troca de endereço e prévia de frete no Link do Cliente

Etapa de preparação para Everton. A análise usa a referência `421736ef` do Imposition. O Vibe calcula o frete do pedido e cuida da cobrança. A prévia do Imposition só apresenta o resultado da consulta.

## Fluxo de endereço

| Momento | Arquivo e comportamento |
| --- | --- |
| Abertura | [cliente-dados.js](../frontend/cliente-dados.js) carrega o pedido com `link_cliente_pedido`. A resposta traz `endereco`, `endereco_entrega_id` e `enderecos_entrega`. [cliente-entrega.js](../frontend/cliente-entrega.js) exibe o formulário para envio e tem um fluxo próprio para retirada. |
| Selecionar um endereço cadastrado | `selecionarEnderecoEntrega` em [cliente-entrega-form.js](../frontend/cliente-entrega-form.js) recebe a opção escolhida, com UUID e campos do cadastro. A ação enviada ao banco é `selecionar`. |
| Cadastrar um novo endereço | `informarOutroEnderecoEntrega` abre o formulário. `usarNovoEnderecoEntrega` valida o endereço preenchido, com CEP e documento em dígitos. A ação é `criar` e o UUID enviado é nulo. |
| Confirmar o endereço atual | `confirmarEnderecoAtualEntrega` ou o botão **Confirmar entrega** usa a ação `confirmar`. A confirmação exata de um endereço já vinculado pode retornar o comprovante sem escrever no pedido. |
| Gravação | `persistirEnderecoEntrega` chama `link_cliente_definir_endereco_entrega` e só atualiza a tela após validar o recibo do endereço. [cliente-confirmacoes.js](../frontend/cliente-confirmacoes.js) grava a confirmação de Entrega depois desse recibo e avança após o sucesso. |

O navegador envia ao wrapper o número do pedido, o token do link, a ação, o UUID do endereço quando aplicável, os campos de destino e o endereço anterior exibido. Os campos de destino são recebedor, documento do recebedor, CEP, logradouro, número, complemento, bairro, cidade e UF. A consulta de frete usará somente número do pedido, token do link e CEP novo.

[link_cliente_definir_endereco_entrega](../sql/revisao_vibe/20261125_portal_selecionar_endereco.up.sql) chama [link_cliente_salvar_entrega](../sql/link_cliente_salvar_entrega.sql) no ramo `criar`, antes de reler o destino persistido. No ramo `selecionar`, o próprio wrapper grava o vínculo com o endereço existente. A regra futura para a troca de CEP com frete já calculado precisa alcançar esses dois caminhos.

## O que ficou preparado

- A prévia fica entre a escolha do destino e as operações que alteram ou confirmam o endereço. O ponto de entrada `window.consultarPreviaFreteImposition` recebe `{numero, token, cep}` com o novo CEP normalizado e aguarda uma lista de opções de consulta. Com o ponto de entrada instalado, a tela apresenta transportadora, serviço, prazo e valor antes de o cliente decidir se continua. Nesta etapa ele fica desativado no fluxo normal.
- O formulário pode exibir a mensagem de recusa devolvida pelo banco no próprio cartão de Entrega. O fluxo só registra a confirmação e avança após a gravação ser aceita.
- O módulo `supabase/functions/_compartilhado/cotacao_frete_vibe.ts` preparou a chamada do servidor na Etapa 1. A chave seria lida de `VIBE_IMPOSITION_FRETE_KEY` quando o contrato de integração chegasse.

Somente testes locais com respostas sintéticas fizeram parte da preparação.

## Etapa 2 — Consulta conforme o contrato

O portal usa a Edge Function `cotacao-frete-vibe` antes de confirmar um destino com CEP diferente. O navegador envia número do pedido, token do link e CEP. O servidor envia esses campos no formato do Vibe em `POST /api/v1/parceiros/frete/cotar`. A origem HTTPS vem de `VIBE_IMPOSITION_FRETE_ORIGEM`. A chave vem do segredo `VIBE_IMPOSITION_FRETE_KEY` e segue no cabeçalho `x-api-key` da chamada ao Vibe. A consulta dispensa sessão Supabase porque o Vibe verifica o vínculo entre o pedido e o token do link ativo.

A prévia exibe transportadora, serviço, prazo, valor e a orientação de retirada da Azul, quando presente. Fontes que falharam aparecem como indisponíveis na consulta. Quando só há Retira no Balcão, o portal informa que não encontrou frete para o novo CEP. Os erros de formato, autorização, pedido, peso, CEP e indisponibilidade recebem mensagens no portal. Em HTTP 429, a mensagem usa o intervalo de `Retry-After` se estiver disponível. O endereço permanece como está até a confirmação explícita do cliente e a execução do fluxo de gravação existente. A Edge Function só consulta a cotação.

Quando os dados do link indicam uma cobrança gerada, o portal orienta o cliente a pedir a troca ao atendente e mantém a opção de confirmar o endereço vinculado. A proteção na gravação pertence à correção de bloqueio de troca por cobrança, mantida em um worktree próprio. Ela cobre cobranças geradas enquanto a página está aberta e situações que o payload do portal não revela.

O teste local usou o CEP `13010-000` e um pedido fictício. Chromium abriu a prévia usando o SDK do portal e a Edge Function local. Um simulador respondeu em lugar do Vibe. O contrato entregue usa uma origem ilustrativa. A consulta em homologação depende da origem HTTPS confirmada, de um link de pedido aprovado pelo Everton e do segredo provisionado no servidor de teste pelo canal seguro. A publicação em produção depende da aprovação do Everton após esse teste.

Posteriormente, a rota de cotação do Vibe retornou HTTP 200 para um pedido de teste autorizado. A captura usou a prévia do portal em ambiente local com a resposta real. A consulta não gravou o endereço.

## Etapa 3 — Aplicação do frete

O fluxo informado pelo Vibe começa na cotação para o novo CEP e na escolha do frete. Em seguida, o portal grava o endereço com `link_cliente_definir_endereco_entrega`. O servidor envia a opção escolhida a `POST /api/v1/parceiros/frete/aplicar`. O preço fica fora da requisição. O Vibe recota e grava o frete do pedido. A confirmação de Entrega depende do sucesso dessa aplicação.

A regra informada pelo Vibe exige que o pedido esteja no status novo e sem cobrança ativa. Cobrança cancelada não entra nessa verificação. A antiga proposta local de guarda por qualquer cobrança precisa ser compatibilizada antes de ser usada com a Etapa 3.

A versão atualizada do contrato especifica `{pedido, token, opcao: {transportadora, servico}}` para a chamada ao Vibe. A Edge Function aplica a opção pelo servidor e confere o pedido, o CEP e a opção devolvidos. O CEP esperado fica na chamada entre o portal e a Edge Function. O preço mostrado ao cliente fica fora da requisição ao Vibe, conforme a instrução da Etapa 3. A retirada no balcão permanece disponível pelo fluxo próprio.

O recibo de `/aplicar` traz o frete gravado. O total oficial vem de uma releitura do pedido com `link_cliente_pedido`. A confirmação de Entrega e o pagamento no portal ficam pendentes enquanto faltar aplicar ou reler o frete. O Imposition usa as observações das confirmações para manter essa pendência visível ao reabrir o link. A rota não fornece uma chave de idempotência, então uma falha de comunicação não dispara nova aplicação automática. O orçamento mantém os itens do resumo do ERP e usa frete e total oficiais depois da aplicação. O Vibe mantém a responsabilidade por gravar o frete e pelas cobranças.

O caso real sem cobrança ativa foi concluído. A aplicação devolveu HTTP 200 para o CEP salvo e a releitura confirmou o serviço, o frete, o total e a Entrega. O valor do frete coincidiu com o anterior. A recusa com cobrança ativa foi validada localmente com dados sintéticos e aguarda um pedido de teste autorizado. A publicação depende da aprovação dos dois testes e da configuração das duas Edge Functions no ambiente autorizado.
