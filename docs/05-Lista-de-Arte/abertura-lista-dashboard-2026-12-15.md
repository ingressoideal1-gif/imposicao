# Abertura da Lista de Arte e do Dashboard da Arte

[Guia da Lista de Arte](README.md) · [Índice geral](../README.md)

**15/12/2026 · Revisão sobre `43b61c04`.** O fluxo de publicação atualiza as referências dos dois scripts em `index.html` e `producao.html`. O aceite operacional depende de medição após a publicação.

## O que muda

- A fila ativa da web identifica os pedidos com arte lançada ou modelo devolvido para correção. Consulta as propostas e busca produtos em lotes apenas para os candidatos ativos. Preserva a arte com produto quando falta a proposta, o retrabalho sem produto e a exclusão de cancelados. A pesquisa, os concluídos e a entrada por produto na estação mantêm seus caminhos próprios.
- O Dashboard continua consultando o histórico completo. Dispensa `amostra_arte_base64` e `arte_url` dos produtos. As prévias dos modelos permanecem na leitura porque a conferência de produtos de prateleira compara a foto persistida.
- O navegador agrupa artes e pedidos uma vez por desenho. Os índices são temporários para que o próximo desenho reflita mudanças em memória. A classificação mantém a ordem das artes e as regras de status. O Dashboard determina designer e atendente uma vez por pedido. O vínculo entre modelo e produto mantém a primeira correspondência de cada lote.

## Evidência local

Dois ensaios no Chromium sem rede compararam a base com a revisão. Cada valor é a mediana de três desenhos após um aquecimento. O HTML das áreas comparadas coincidiu em cada ensaio.

| Cenário sintético | Base | Revisão |
|---|---:|---:|
| Lista com 120 pedidos, um ignorado e 4.744 artes mais o marcador de exclusão | 40,7 e 48,5 ms | 6,6 e 6,8 ms |
| Dashboard com 4.744 pedidos | 1.788,9 e 2.001,8 ms | 16,1 e 20,7 ms |

O teste de montagem, executado pela [suíte de desempenho](../../tests/test_lista_arte_desempenho.py), mede a chamada síncrona de `renderOrdens` com dados em memória e simula componentes auxiliares, inclusive prévias e pagamentos. A medição exclui rede, carregamento de imagens e pintura final. Repetir com `node tests/arte_montagem_browser_harness.js 43b61c04`.

Em uma simulação separada, com 4.744 propostas históricas e 120 pedidos novos adicionais à massa do [teste de carga seletiva](../../tests/lista_arte_seletiva_harness.js), a fila passou de dez consultas de produtos para duas, de 4.870 linhas para 124. As duas versões devolveram as mesmas 125 ordens na Lista e 4.872 no Dashboard. O número de consultas de produtos do Dashboard permaneceu em dez. A redução de campos não foi medida em bytes reais.

O teste seletivo passou em 124 verificações. Os dez testes Python focados passaram, incluindo a retomada após F5, a paginação, o histórico de reprovações e a abertura das telas. Os testes usam dados sintéticos. Nenhum banco compartilhado foi usado para validar a revisão.

Os testes da Lista passaram a simular a janela do navegador, a fonte de reprovações e a função de leitura do banco de teatro usadas pelo código atual. A verificação de recarga da numeração examina a função de abertura do pedido inteira, sem depender do tamanho dos comentários.

A validação local por `ferramentas/conferir_duas_versoes.py` terminou com sucesso nos canais produção, Piloto e oficial. Cada canal registrou 915 testes Python aprovados, dois subtestes aprovados, dois testes ignorados e um aviso. As verificações JavaScript do roteiro passaram nos três canais. Nenhum pacote foi compilado ou publicado.

## Limites e recuperação

Na preparação da entrega, a verificação da pendência manual em `lista_arte_harness.js` passou a conferir o recibo de envio e a gravação confirmada no retorno para Arte. A expectativa anterior procurava a chamada antiga a `substituirPendenteInformacao`, já ausente na base. Duas verificações de paginação da Expedição no Acabamento em `historico_de_artes_harness.js` também falham na base e permanecem pendentes. A revisão preserva esses fluxos.

Para o aceite, cronometrar do clique até a lista utilizável e até os indicadores completos. Repetir com o mesmo usuário, período e filtros. Conferir designer, atendente, prévias, correções, concluídos e retorno do Dashboard. Em caso de falha de leitura, conferir a preservação da lista anterior e a nova tentativa.

Se houver regressão após publicação, republicar em conjunto os dois scripts e as referências anteriores nas duas páginas pelo fluxo de entrega segura, com nova versão de cache. Preservar pedidos, vínculos, fotos e estados das estações. A revisão não inclui migração de banco.
