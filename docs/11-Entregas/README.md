# Entregas e coletas

[Índice geral](../README.md) · Guia de consulta · Revisão de 14/12/2026

## Identificar uma OS, uma avulsa e sua rota

Localize o pedido pela OS. Nas entregas e coletas avulsas, preserve o identificador AV pesquisável e a identificação do solicitante. Confira modalidade, categoria, atribuição e rota antes de interpretar a fila.

Separe as decisões do portal das ações do entregador. Confira o lote e o histórico do comprovante antes de repetir uma entrega ou repasse. As operações comerciais de frete pertencem à integração com o Vibe.

## Painel de operação · 14/12/2026

**Escopo.** Implementação web sobre `b7f12582`, sem mudança de banco. Consulte o registro da Entrega Segura para confirmar a integração e a publicação. Em cada estação, confira se a aba Operação está disponível antes de seguir este procedimento.

1. Em **Operação**, filtre a fila sem entregador por modalidade. **Prontos** reúne os itens em expedição com endereço disponível. **Produção** reúne os previstos para o dia ainda em preparo. **Conferir** separa endereços incompletos ou sem localização precisa. A busca por OS ou AV mostra o item na fila ou na respectiva rota. Se o item não estiver na operação carregada, confira o período no histórico.
2. Escolha o cartão do entregador. Use **+** para incluir no fim da rota planejada e confirme a inclusão. Sem rota selecionada, escolha o entregador no seletor. A seleção direta de entregador atribui imediatamente. Em **Pedidos**, consulte atribuições, retire um entregador com confirmação ou abra os detalhes de uma avulsa. Preserve o login, o horário e o identificador AV.
3. Compare as cores em **Ver todas**. O número corresponde à posição na sequência. O ponto pode reunir vários pedidos. Veppo e Aéreo só compartilham a parada quando consecutivos, da mesma modalidade e no mesmo endereço. Cada item conserva a própria identificação e conta para o limite de 20 por rota. O filtro da fila preserva a rota mista completa.
4. Use as setas ou **Otimizar rota**. Confira a proposta, entre no editor e salve explicitamente. A sugestão usa as coordenadas já localizadas e compara distâncias em linha reta com origem na Ideal e retorno quando marcado. Não considera trânsito, sentidos de via ou restrições de horário. Sem localização suficiente, mantenha a ordem manual.
5. Em **Revisar saída**, confira os agendamentos em horário de Brasília e as previsões do serviço existente. Um aviso indica chegada prevista após o agendamento. A confirmação inicia a rota inteira. Em deslocamento, a sequência fica bloqueada. Use **Atualizar** para consultar o progresso. O mapa representa o percurso planejado, sem GPS contínuo.
6. Em **Histórico**, consulte conclusões e tentativas por período, recebedores e comprovantes. Um repasse encerra o trecho local e mantém o transporte até o cliente sob responsabilidade da transportadora. O aplicativo do entregador continua com o fluxo de confirmação individual ou agrupada já existente.

**Divergência entre fila e rota · correção de 14/12/2026.** Na versão `v20261205`, uma parada pendente ausente da fila ou com vínculo diferente interrompia todo o carregamento. A aba Operação agora repete as duas leituras uma vez. Se a divergência persistir, o cartão **Conferir** identifica o entregador e as OS ou AV envolvidas. As outras rotas e a fila válida permanecem disponíveis. A rota divergente fica fora do traçado, sem edição ou início pelo cartão. Confira os vínculos em **Pedidos** e use **Atualizar operação**. O aviso não altera pedidos nem libera itens para nova atribuição.

A regressão de navegador reproduz a perda da fila e verifica conflito persistente, recuperação automática, preservação de rotas válidas e ausência de escritas. Sem consulta aos registros reais do incidente. Em caso de reversão, preservar todas as atribuições e considerar que a versão anterior pode voltar a interromper a tela. No aceite autenticado, conferir a fila e as referências indicadas antes de agir.

**Evidência e limites.** Os testes de navegador em `tests/entregas_*browser_harness.cjs` usam dados sintéticos. O cenário integrado em `tests/entregas_operacao_browser_harness.cjs` exercita fila, mapa, sequência, agenda, conflitos e permissões. A consulta administrativa retorna até 50 rotas. Para uma atribuição sem sequência visível, confira **Pedidos** antes de repetir a ação.

**Recuperação e aceite.** Reverter em conjunto o HTML, os estilos e os scripts de Entregas da mesma versão. Preservar as atribuições, saídas, tentativas e comprovantes já gravados. Após publicação autorizada, validar o carregamento do painel na estação, uma rota mista, a revisão de uma coleta e as previsões com o ambiente autenticado. A instalação e a saída real seguem pendentes de confirmação.

## Onde conferir

- [vibe-entregas-2026-10-17.md](../vibe-entregas-2026-10-17.md)
- [entregas-avulsas-20261020.md](../entregas-avulsas-20261020.md)
- [Planejamento e mapa](../../frontend/entregas-mapa.js)
- [entregas-avulsas.js](../../frontend/entregas-avulsas.js)
- [rotas.js](../../frontend/entregas/rotas.js)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-10-20 | Histórico | [Entregas avulsas e locais reutilizáveis](../entregas-avulsas-20261020.md) |
| 2026-10-20 | Histórico | [Entregas aéreas por categoria do ERP — 20/10/2026](../entregas-categoria-aereo-20261020.md) |
| 2026-10-20 | Histórico | [Entregas por modalidade — 20/10/2026](../entregas-modalidades-20261020.md) |
| 2026-10-20 | Histórico | [Entregas — pedidos individuais e rotas mistas](../entregas-rotas-mistas-20261020.md) |
| 2026-10-20 | Histórico | [Fretes — reconhecer ADM do ERP](../fretes-perfil-erp-20261020.md) |
| 2026-10-19 | Histórico | [Previsões automáticas — 19/10/2026](../entregas-previsoes-automaticas-20261019.md) |
| 2026-10-19 | Histórico | [Retirar entregador — 19/10/2026](../entregas-retirar-entregador-2026-10-19.md) |
| 2026-10-18 | Histórico | [Correção da fila operacional do mapa - 18/10/2026](../entregas-fila-operacional-2026-10-18.md) |
| 2026-10-18 | Histórico | [Mapa de planejamento das entregas](../entregas-mapa-2026-10-18.md) |
| 2026-10-18 | Histórico | [Entregas v1079 - mapa, atribuicao e retorno](../entregas-mapa-atribuicao-2026-10-18.md) |
| 2026-10-18 | Histórico | [Vibe Entregas — execução da rota](../pwa-minha-rota-2026-10-18.md) |
| 2026-10-17 | Histórico | [Ativação real do Vibe Entregas — prévia revisável](../ativacao-vibe-entregas-2026-10-17.md) |
| 2026-10-17 | Histórico | [Entregas — atribuição e deslocamento (web v1076)](../entregas-atribuicao-deslocamento-2026-10-17.md) |
| 2026-10-17 | Histórico | [Entregas — gestão administrativa (web v1075)](../entregas-gestao-adm-2026-10-17.md) |
| 2026-10-17 | Histórico | [Cadastro de entregadores corrigido (web v1077)](../entregas-pin-cadastro-2026-10-17.md) |
| 2026-10-17 | Histórico | [Consulta e edição de fretes no ADM](../fretes-adm-2026-10-17.md) |
| 2026-10-17 | Histórico | [Vibe Entregas — implementação e preparação da integração](../vibe-entregas-2026-10-17.md) |
