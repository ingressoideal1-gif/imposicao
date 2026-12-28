# Entregas e coletas

**Conferência em produção.** Em 16/12/2026, após a integração do [PR 412](https://github.com/ingressoideal1-gif/imposicao/pull/412), os dois gatilhos ficaram ativos no Vibe. O acerto autorizado de cinco OS Veppo em uma rota preservou os cinco horários de entrega do ERP de 15/12 e encerrou a rota. A releitura confirmou cinco baixas, sem gerar repasses, comprovantes ou avisos do PWA. A migração versionada não executa o acerto retroativo.

[Índice geral](../README.md) · Guia de consulta · Revisão de 18/12/2026

## Identificar uma OS, uma avulsa e sua rota

Localize o pedido pela OS. Nas entregas e coletas avulsas, preserve o identificador AV pesquisável e a identificação do solicitante. Confira modalidade, categoria, atribuição e rota antes de interpretar a fila.

Separe as decisões do portal das ações do entregador. Confira o lote e o histórico do comprovante antes de repetir uma entrega ou repasse. As operações comerciais de frete pertencem à integração com o Vibe.

## Trajeto parcial e pontos compartilhados · 18/12/2026

Na **Operação**, o mapa liga a Ideal às paradas localizadas na ordem salva e respeita o retorno à gráfica. Se a parada 3 estiver imprecisa, o mapa pode ligar 2 a 4 e exibe **Trajeto incompleto**. A parada 3 continua na sequência com destaque vermelho. Sem nenhum destino localizado não há linha. O traçado é uma previsão pelas ruas, independente da posição do celular.

O marcador verde com ✓ indica que todos os itens visíveis naquele ponto estão concluídos, inclusive repasses e coletas. Um ponto com pendência conserva a cor da rota ou a cor de grupo. Confira o tipo de conclusão na sequência.

1. Na rota, use **Corrigir ponto**. Confira a parada, clique no mapa e ajuste a prévia com outro clique. **Cancelar** descarta a prévia.
2. **Salvar ponto** compartilha o destino com a expedição apenas nessa rota. Outra tela recebe a mudança em **Atualizar** ou na atualização automática. Os repasses do mesmo destino fixo usam o mesmo ponto.
3. Use **Ajustar ponto** e **Restaurar automático** para voltar à busca por endereço. Se outra pessoa alterou o ponto, atualize a operação antes de decidir. Uma mudança de endereço invalida a correção anterior.

A edição exige permissão da expedição e rota ativa sem divergência. A alteração é exclusiva do mapa administrativo. Endereço no ERP, ordem, previsões, navegação do PWA, GPS e comprovantes permanecem independentes.

**Validação e recuperação.** A [migração do mapa](../../sql/vibe_entregas_pontos_mapa.sql) depende da segunda tentativa. Os [testes em banco local](../../tests/vibe_entregas_pontos_cases.cjs) cobrem autorização, revisão concorrente e invalidação. O [teste de operação](../../tests/entregas_operacao_browser_harness.cjs) simula mapa, cores, trecho ausente, correção e retorno. Para aceite, conferir a rota real em duas sessões da expedição. Em caso de regressão, republicar o painel anterior e restaurar a definição anterior de `ve_admin_rotas` com a cópia verificada, preservando a tabela e a auditoria. Integração, aplicação no Vibe e publicação dependem dos respectivos registros de execução.

## Segunda tentativa e localização pontual · PWA v17

**Entrega de 18/12/2026.** A [migração](../../sql/vibe_entregas_segunda_tentativa.sql) do [PR 426](https://github.com/ingressoideal1-gif/imposicao/pull/426) foi aplicada ao Vibe. A publicação das telas depende da Entrega Segura. No celular, termine o registro em andamento, toque em **Verificar atualização** e confira **v17** no rodapé.

### Registrar e reatribuir uma entrega

Na parada de Motoboy em deslocamento, use **Não entregue** em Operação ou na linha de Pedidos. No PWA, abra **Minha rota → Não consegui entregar**. Escolha destinatário ausente, endereço incorreto ou recusa. Registre uma orientação de até 500 caracteres, revise a referência e selecione **Confirmar e devolver à fila**. A ação vale para OS e entregas avulsas. Coletas e repasses mantêm seus fluxos. Para corrigir apenas a atribuição, use **Retirar entregador**.

Após a confirmação do servidor, a parada volta à expedição sem entregador, sem baixa ou WhatsApp de entrega. As demais paradas mantêm a ordem e aguardam novas previsões. A última pendência encerra a rota. Em caso de perda de conexão, mantenha o formulário e repita o mesmo envio. Antes de abrir outro registro, atualize a lista e consulte **Histórico → Tentativas**.

Na Fila pendente, **Novas tentativas** filtra as linhas em âmbar dentro da modalidade. O contador inclui os prazos ocultos pelo período. Use **Ver todas as datas** para revelá-los. Confira o entregador anterior, o motivo e a observação. Resolva o impedimento e confirme com quem estão os volumes ao atribuir pelo **+** ou pelo seletor de Pedidos. O motorista não pode assumir o retorno por conta própria. O novo responsável vê a orientação e o número da tentativa em Minha rota. A próxima falha aumenta o número. Uma troca administrativa mantém a contagem. A entrega efetiva encerra o destaque.

### Localizar o aparelho da rota

Em **Operação**, selecione uma rota em deslocamento e use **Localizar entregador**. A consulta exige acesso de edição da expedição. Com a v17 aberta em primeiro plano e conectada, o PWA verifica solicitações a cada 15 segundos. Só consulta o GPS em resposta a uma solicitação válida. Informa o envio na tela e responde automaticamente, sem confirmação adicional no aplicativo. O navegador e o sistema do aparelho precisam permitir localização. Se a consulta expirar, confira a conexão, o GPS e a permissão do site. Com o PWA fechado, bloqueado ou em segundo plano, não há garantia de resposta.

O marcador mostra a posição informada pelo aparelho, com horário de Brasília e precisão estimada. A solicitação vence em 60 segundos e a resposta fica disponível ao solicitante por até 60 segundos. Uma nova consulta substitui a anterior. A tabela privada mantém um registro por rota e a tarefa `ve-expirar-posicao` limpa coordenadas expiradas a cada minuto. Não há acompanhamento contínuo. A localização não altera a ordem das paradas ou o registro de tentativa.

**Validação e recuperação.** A [suíte local de banco](../../tests/vibe_entregas_segunda_cases.cjs) simula reenvio, troca de rota, permissões e expiração. Os testes de [Operação](../../tests/entregas_operacao_browser_harness.cjs) e [celular](../../tests/vibe_entregas_browser_harness.cjs) usam GPS e serviços simulados. No Vibe, a releitura conferiu contratos, acesso e execução da limpeza. O aceite real exige conferir a posição em aparelho corporativo durante uma rota e acompanhar uma tentativa legítima até a nova entrega. Em incidente, restringir a função afetada e preservar a limpeza, a auditoria e as tentativas. Para reversão autorizada, comparar os contratos com as definições salvas antes da migração, conciliar pendências e publicar a versão compatível. Não reabrir rotas ou desfazer baixas automaticamente.

## Histórico por horário de confirmação · 16/12/2026

Em **Entregas → Histórico → Concluídas**, a primeira linha é a confirmação mais recente do período. Entregas, repasses e coletas avulsas ficam na mesma sequência. Para horários idênticos, o desempate é pelo número da OS e pela chave do registro. O filtro de tentativas e a aba Pedidos mantêm a ordem anterior.

**Decisão e evidência.** Na base `32f28be1`, a consulta separava as páginas pelo número da OS. A [migração do Histórico](../../sql/vibe_entregas_historico_ordem.sql) usa `concluida_em` antes do limite da página e na montagem da resposta. O [teste em PostgreSQL local](../../tests/vibe_entregas_historico_ordem_cases.cjs) confere 53 registros em dois dias, empate entre páginas, modalidade, coleta e acesso restrito.

**Aceite e recuperação.** Ao consultar o período, compare os horários confirmados inclusive entre a última linha de uma página e a primeira da próxima. Se houver novas confirmações durante a consulta, atualize a primeira página. Para reverter, restaure em transação a definição anterior de `ve_acompanhar_modalidades(text,text,date,date,integer,text)` e confira as permissões. Nenhum pedido ou comprovante precisa ser alterado.

## Destino de repasse Aéreo · 16/12/2026

O ponto de entrega de Aéreo é **Avenida Protásio Alves, 3908, Três Figueiras, Porto Alegre – RS, CEP 91310-000**. A [função de destino fixo](../../sql/vibe_entregas_destino_aereo.sql) atende a categoria Aéreo do ERP e os fretes Aéreo e Aéreo Expresso. O ponto de Veppo e os endereços individuais de Motoboy permanecem iguais. O repasse não confirma a entrega final do cliente nem dispara o diálogo Motoboy.

**Imposition e Vibe Entregas v16.** Em Pedidos, selecione Aéreo. No celular, termine o registro em andamento, toque em **Verificar atualização** no rodapé e confira a v16. Selecione Aéreo e verifique o destino no cartão antes de usar **Navegar agora**. Reinicie a navegação se o mapa externo ainda exibir o endereço anterior. O [teste móvel](../../tests/vibe_entregas_browser_harness.cjs) confere o aviso e o endereço enviado ao Maps, sem testar o trajeto físico.

**Validação e recuperação.** A [simulação de Aéreo](../../tests/vibe_entregas_categoria_aereo_cases.cjs) confere o endereço completo na consulta do mapa, no aplicativo e na previsão de rota. Na publicação, conferir a função e as permissões no Vibe e atualizar o aplicativo. A alteração vale nas novas consultas, sem regravar pedidos ou comprovantes. Para reverter, restaurar em transação a definição anterior de `ve_destino_fixo(text)` e os avisos correspondentes do painel e do aplicativo.

## Confirmação de entrega pelo ERP · 16/12/2026

**Decisão.** Quando a OS vinculada a uma entrega atribuída tem status `ENTREGUE` e a expedição correspondente possui `data_entrega`, o Imposition usa esse horário para concluir a parada. A [sincronização](../../sql/vibe_entregas_confirmacao_erp.sql) funciona tanto quando o ERP grava primeiro a data quanto quando grava primeiro o status. Uma confirmação parcial preserva as outras paradas. Uma rota concluída sai da fila. Em um grupo Veppo ou Aéreo, a indicação **Entregue no ERP** diferencia essa confirmação de um repasse à transportadora.

**Limites.** A sincronização exige vínculo único da proposta e da expedição. Não cria entregas para pedidos sem atribuição, não altera avulsas, baixas anteriores, repasses, comprovantes ou operações do celular. Não atribui recebedor ou foto e não envia WhatsApp. Em caso de divergência, confira a OS no ERP e no Histórico antes de intervir. A busca pelo número da OS também mostra entregas de outros dias.

**Validação e recuperação.** Os [testes de banco](../../tests/vibe_entregas_confirmacao_erp_cases.cjs) conferem a ordem das gravações, duplicidade, foto, repasse, horário, encerramento e histórico. O [teste de Operação](../../tests/entregas_operacao_browser_harness.cjs) verifica a distinção entre repasse e confirmação pelo ERP. Em incidente, suspender os dois gatilhos em ação autorizada. Conferir o histórico privado `vibe_entregas_baixas_erp` antes de qualquer reversão. Ele guarda o vínculo anterior, a previsão, o horário e a rota encerrada. Não reabrir rota com nova atribuição ou desfazer baixas com movimentação posterior.

## Comprovante pelo WhatsApp · 28/12/2026

Na entrega de OS Motoboy, o entregador registra a foto e confirma a baixa como de costume. Após o aceite do diálogo pelo ChatGuru, o servidor tenta enviar o JPEG na mesma conversa com o número da OS. Use a foto apenas para documentar a entrega e evite incluir documentos ou dados de terceiros.

O aviso no PWA continua indicando o resultado do diálogo. A expedição deve consultar o [registro separado da foto](../16-ChatGuru/README.md#diálogo-motoboy) em caso de dúvida. Uma falha na foto não altera a entrega. Não refaça a baixa. Avulsas, coletas, tentativas, repasses e baixas importadas do ERP permanecem fora do envio.

## Vibe Entregas v15 · Aviso ao comprador · 16/12/2026

**Versão.** A v15 parte da versão web v20261220. No teste isolado de 16/12/2026, o usuário confirmou o recebimento da mensagem do diálogo Motoboy sem variáveis pelo WhatsApp. Falta confirmar o disparo automático na primeira baixa real elegível com o PWA atualizado.

**Uso.** Em uma OS de Motoboy, a revisão informa que o aplicativo tentará avisar o comprador pelo WhatsApp. O cliente deve estar ativo, com recebimento por WhatsApp habilitado no Vibe e conversa validada. Ao confirmar a entrega, o [PWA](../../frontend/entregas/api.js) aguarda a baixa com comprovante e solicita o diálogo **Motoboy**. O entregador não precisa tocar em outro botão. Simulações, tentativas, coletas, avulsas e repasses à transportadora ficam fora desse fluxo.

**Resultado.** A tela identifica a OS e mostra o retorno do aviso separado da confirmação da entrega. O aceite do ChatGuru ainda depende da entrega da mensagem pelo WhatsApp. Se faltar contato, houver recusa ou o resultado for incerto, informe a expedição. Não refaça a baixa. O envio parte do aparelho logo após o retorno de `ve_registrar`. Se ele perder a conexão ou fechar antes de solicitar o aviso, a entrega pode ficar sem mensagem. Não há fila de reenvio automático.

**Validação.** Os testes locais de [banco](../../tests/vibe_entregas_chatguru_cases.cjs), [API](../../tests/vibe_entregas_api_harness.cjs), [função de nuvem](../../supabase/functions/vibe-entregas-chatguru/index_test.ts) e [navegador móvel](../../tests/vibe_entregas_browser_harness.cjs) usam dados sintéticos. Conferem a baixa, a identificação do comprador, o conflito de conversa, a repetição da operação e falhas de comunicação. Veja a [implantação, o aceite e a recuperação](../16-ChatGuru/README.md#diálogo-motoboy).

## Vibe Entregas v14 · Prazos e saída · 16/12/2026

**Situação.** Implementação local sobre `v20261219` (`9ddb4822`). A orientação do aplicativo complementa o planejamento de 15/12. A aplicação do SQL, a publicação e o aceite em celular real estão pendentes.

**Disponíveis.** O aplicativo abre a lista em **Até hoje e sem horário**. Use **Atrasados**, **Hoje**, **Próximos dias** ou **Todas as datas** para mudar o período. A busca combina referência, modalidade e período. Os itens aparecem por prazo antes da paginação. OS em produção continuam limitadas à expedição do dia. O prazo da OS vem da data do ERP e da primeira hora informada pelos setores. Avulsas usam o agendamento. Vale o dia de Brasília, inclusive para a virada de data. Uma data sem hora vence no dia seguinte. A chegada prevista é a estimativa da rota.

**Antecipação.** Só a expedição pode antecipar uma parada de outro dia, atribuindo-a pelo Imposition. Em **Disponíveis**, o entregador pode consultá-la, mas não assumi-la. Em **Minha rota**, o aplicativo confere todas as modalidades antes da saída e mostra as antecipações com a referência e o prazo. Cancele se houver dúvida. Um compromisso para mais tarde hoje continua disponível. Se o ERP transferir para outro dia uma OS que o próprio entregador assumiu, confira a atribuição com a expedição. Para autorizar a antecipação nesse caso, a expedição precisa retirar e atribuir novamente o item.

**Conferência.** Uma divergência na sequência, na atribuição, no acesso ou na situação de uma parada impede assumir novos itens e iniciar a rota. Confira a rota em **Operação** e toque em **Atualizar** no celular após a regularização. A busca e os filtros não promovem outra parada à primeira posição. Para voltar a vê-la, limpe a busca e selecione **Todas** em **Minha rota**. As etiquetas distinguem entrega, coleta e repasse.

**Atualização.** Confira a versão no rodapé. Na v14, **Verificar atualização** consulta o serviço do aplicativo e pede confirmação antes de reabrir. Termine os registros em andamento. Para a primeira passagem da v13 à v14, feche as janelas do aplicativo e abra novamente com conexão. Confira a versão e a rota. Preserve os rascunhos e os dados locais.

**Implantação e recuperação.** Antes de aplicar no Vibe, comparar e guardar as definições e permissões atuais de `ve_assumir` e `ve_previsao_contexto`. Conferir o contrato de [data e hora do ERP](../registro-2026-09-16-prazo-hora-erp.md) e as consultas de agenda de 15/12. Em implantação autorizada, aplicar [o SQL de prazos](../../sql/vibe_entregas_pwa_prazos.sql) em transação antes de publicar os seis arquivos do PWA. O script cria duas consultas do aplicativo e três funções auxiliares de uso interno, atualiza as duas funções existentes e preserva os registros. A conferência de autoatribuição usa o evento da mesma operação, com autor, referência e instante de atribuição. Conferir esse vínculo em rotas antigas antes da implantação. A função de previsões em nuvem permanece igual. Para reverter a interface, restaurar os arquivos anteriores com versão de cache nova e manter os contratos acessíveis aos celulares ainda na v14. Se for necessário desfazer a regra após revisão, restaurar as duas definições e permissões salvas. Preservar rotas, registros, fotos e auditoria.

**Evidências e aceite.** Os testes locais de [banco](../../tests/vibe_entregas_pwa_cases.cjs), [API](../../tests/vibe_entregas_api_harness.cjs) e [navegador móvel](../../tests/vibe_entregas_browser_harness.cjs) usam dados sintéticos. Cobrem OS e AV futuras, reagendamento, rota divergente, paginação, filtro da segunda parada, cancelamento da saída, comprovantes e atualização com outra aba aberta. No aceite autorizado, conferir o prazo de uma OS e de uma AV em ambos os dispositivos, o aviso de antecipação, a primeira parada e a versão. Uma simulação não confirma a atualização dos aparelhos nem o tempo de consulta do banco real.

## Filtrar o período na Fila pendente · 15/12/2026

**Identificação na Operação · 16/12/2026.** Na fila, a referência da OS ou AV aparece em amarelo e negrito, com 150% do tamanho anterior. No mapa, confira os números na etiqueta do ponto. A sequência da parada aparece separada, na cor da rota. Se vários pedidos têm a mesma localização, a etiqueta acompanha os filtros e o clique abre apenas as referências visíveis.

**Validação e recuperação.** Sobre a base web `v20261221`, o [teste de navegador](../../tests/entregas_operacao_browser_harness.cjs) confere a tipografia da fila, o número da parada e as referências nos pontos individuais e compartilhados com o mapa simulado. No aceite no mapa real, confira a leitura em pontos próximos e alterne entre as rotas e as pendências. Para reverter a apresentação, volte o JS do mapa e o CSS com as respectivas versões de cache.

O período e a modalidade combinam-se nas abas **Prontos**, **Produção** e **Conferir**. Quando não há resultados na aba selecionada, o painel indica se outras abas têm pedidos. No mapa, **Sem entregador** e **Ver todas** respeitam o período das pendências. As rotas dos entregadores permanecem completas.

| Opção | Pedidos sem entregador incluídos |
|---|---|
| Até hoje e sem horário | Prazos anteriores, de hoje ou sem data definida |
| Atrasados | Prazos vencidos, inclusive os de hoje com hora ultrapassada |
| Hoje | Todos os prazos de hoje, mesmo os vencidos |
| Próximos dias | Datas posteriores a hoje |
| Todas as datas | Toda a fila disponível, inclusive os pedidos sem prazo |

**Evidência.** Na base `1f8bffbf`, as OS sem agendamento de avulsa eram tratadas como sem data. O teste de navegador combina OS e avulsas, mudança de período pelo teclado, modalidade, recebimento tardio dos prazos, contagens das abas e mapa com várias rotas. A validação é local. A recuperação acompanha a versão da fila descrita abaixo.

**Correção de 16/12/2026.** Na base web `v20261221`, a consulta administrativa restringia a produção à data de hoje antes do filtro da tela. A [migração de períodos](../../sql/vibe_entregas_mapa_periodos.sql) permite que a fila receba também as OS sem entregador com prazo anterior, futuro ou sem data. Em Novo, Aguardando e Em produção exige o vínculo com `propostas_os` para evitar propostas sem OS aberta. A regra de expedição, as atribuições, a saída pelo PWA e a confirmação de entrega permanecem iguais.

**Validação e recuperação.** O [teste da consulta](../../tests/vibe_entregas_mapa_periodos_cases.cjs) verifica períodos, paginação, acesso administrativo, propostas sem OS, expedição duplicada e baixa no ERP. No aceite, conferir a soma das três abas por período e comparar com as pendências sem entregador no Vibe. Uma falha de localização pode deslocar a OS de Produção para Conferir. Para reverter, restaurar em transação a definição anterior de `ve_admin_mapa_modalidades(uuid,text)` e conferir os totais e as permissões. A migração não grava pedidos nem rotas.

## Prazos na Fila pendente · 15/12/2026

**Operação.** As abas **Prontos**, **Produção** e **Conferir** ordenam os itens do prazo mais antigo para o mais recente. O vencimento aparece em vermelho com a etiqueta **ATRASADA**. O horário segue Brasília. Uma data sem hora fica depois dos horários daquele dia e só vence no dia seguinte. Meia-noite informada pelo ERP vale como horário. Itens sem previsão ficam no fim.

**Fontes.** Para uma OS sem entregador, a tela combina a data de `propostas_os.data_termino` com a primeira hora preenchida em `propostas_os_setores.hora`, conforme o [contrato do prazo do ERP](../registro-2026-09-16-prazo-hora-erp.md). Se faltar a data do ERP, a tela usa a previsão já recebida da entrega, quando disponível. Entregas e coletas avulsas usam o agendamento. A ordem da fila não altera as sequências salvas nem recalcula a previsão de chegada das rotas.

**Atualização.** A fila abre enquanto os prazos são consultados em lotes de até cem OS. Após a leitura, os filtros de data e a ordem refletem o prazo exibido. O indicador **Atrasados** soma as OS vencidas da fila e as avulsas com agendamento vencido, inclusive em rota. Se a consulta falhar, o indicador mostra um traço e a fila avisa sobre os prazos incompletos. A falha das horas preserva as datas. Use **Atualizar** para tentar de novo.

**Validação e recuperação.** Em Chromium com serviços simulados, `tests/entregas_operacao_browser_harness.cjs` cobre OS e avulsas, prazos sem hora, filtros, atualização automática, falhas, resposta antiga e 101 OS em dois lotes por tabela. Em três aberturas no cenário descrito abaixo, com mais 1,5 s de espera simulada nas duas leituras do ERP em paralelo, as medianas desde a abertura foram 438 ms para visualizar a fila, 692 ms para liberar os controles e 1.946 ms para mostrar os prazos. A publicação e o aceite na estação são etapas separadas. Confira uma OS com hora conhecida e uma avulsa no filtro **Todas as datas**. Para reverter, volte as mudanças da fila em `frontend/entregas-mapa.js` e `frontend/style.css` e as referências de cache pela Entrega Segura. As consultas são de leitura e não exigem migração.

## Recarregar Entregas com F5 · 15/12/2026

**Uso.** F5 consulta os dados novamente e mantém a aba **Operação**, **Pedidos** ou **Histórico**. A página espera a confirmação de acesso antes de restaurar Entregas. Se a conta mudar ou a consulta for negada, vale a tela inicial permitida. Escolher outra tela durante a espera cancela a restauração. A aba fica no histórico desta janela. Filtros, busca, rota selecionada, comprovantes e formulários não são gravados para a recarga.

**Carregamento.** Os indicadores, as rotas e a fila aparecem conforme as respostas chegam. Durante a conferência, as prévias são somente para leitura. As avulsas da fila aguardam a validação dos agendamentos. A edição das rotas depende da conferência das atribuições e do acesso do operador. Em **Pedidos** e **Histórico**, os registros aparecem antes dos seletores de entregador.

**Decisão e evidência.** Na base `1f8bffbf`, a navegação descartava Entregas antes da resposta da permissão. O teste `tests/entregas_operacao_browser_harness.cjs` reproduziu o retorno à tela inicial nessa base. A correção aguarda a mesma consulta e evita reabrir Entregas quando o catálogo geral fica pronto. O teste recarrega as três abas no Chromium, confere a leitura única das rotas, a troca de tela e de conta, a negativa de acesso e as prévias sem ações de edição.

Em três aberturas simuladas, as medianas até a primeira rota, a fila e os controles da operação passaram de 939 ms para 129, 435 e 700 ms, respectivamente. O cenário usou 90 ms para as rotas, 400 ms para a fila, 650 ms para o cadastro de entregadores, 240 ms para cada consulta de agenda e 40 ms para os demais serviços. O tempo na estação depende das respostas reais.

**Limites e recuperação.** Validação local com dados sintéticos. O teste geral `tests/navegacao_seguranca_harness.js` já falhava na base por não carregar `preencherFaixaDoModelo` no simulador. Também pressupõe a mensagem anterior para um modelo removido. Esse teste de modelos permanece pendente. Confira integração e publicação no registro da Entrega Segura. Após publicar, recarregue cada aba na estação e compare a primeira informação visível com a liberação dos controles. Para reverter, volte em conjunto `frontend/navegacao-painel.js`, `frontend/entregas-mapa.js`, `frontend/script.js`, `frontend/style.css` e as referências de cache pelo fluxo protegido. Não há migração de dados.

## Em deslocamento — horário e foto · 15/12/2026

**Operação.** Em **Entregas → Operação**, selecione uma rota em andamento. Cada entrega, coleta ou repasse concluído mostra a data e o horário de conclusão no fuso de São Paulo. Em paradas agrupadas, confira a OS ao lado do horário. Clique na câmera para abrir o comprovante daquele pedido. **Sem foto** indica um registro sem imagem. Se aparecer **Horário indisponível**, use **Tentar novamente**. A previsão e o status do ERP não comprovam a conclusão.

**Decisão.** A fila e o itinerário podem aparecer antes dos totais diários e dos comprovantes. As consultas de agendamentos independentes ocorrem em paralelo. O mapa reutiliza endereços e localiza até três por vez, mantendo a ordem das paradas. A tela consulta as conclusões da rota selecionada pelo Histórico do dia e busca por referência o que ficou fora da primeira página ou do período. Para uma única conclusão, consulta diretamente a referência. A chave do item, a OS ou AV e o entregador precisam coincidir. A imagem usa o acesso temporário de 60 segundos do Histórico, solicitado somente no clique.

**Evidência e limites.** No Chromium local com os serviços simulados de `tests/entregas_operacao_browser_harness.cjs`, a mediana de três aberturas passou de 221 para 133 ms até a primeira parada e de 774 para 365 ms até o traçado das duas rotas. A comparação com `9d320ed6` usou 40 ms por consulta, localização e cálculo de rota, com sete consultas e nove localizações por abertura, sem paradas concluídas nessa medição. Em três aberturas com uma parada pendente e três concluídas na rota selecionada, as medianas passaram de 221 para 141 ms na primeira parada e de 821 para 418 ms no mapa. Uma consulta adicional trouxe os três horários e as câmeras em 178 ms desde a abertura, sem baixar imagens. As medições são locais e podem variar conforme a rede e os serviços.

O teste funcional cobre espera do histórico, AV, repasse agrupado, virada de dia, ausência de foto, referência divergente, falha de acesso e revogação de permissão.

**Situação e recuperação.** A mudança é exclusiva do frontend. Confira a integração e a publicação no registro da Entrega Segura. Para o aceite em uma rota real, verifique na estação se a OS e a AV mostram o mesmo horário e comprovante do Histórico. Para reverter, restaurar em conjunto a versão anterior de `frontend/entregas-mapa.js`, `frontend/script.js`, `frontend/style.css` e suas referências em `frontend/index.html`, `frontend/producao.html` e `frontend/cliente.html` pela Entrega Segura.

## Consultar uma rota com divergências · 15/12/2026

**Decisão.** Sobre a versão `v20261213`, o cartão **Conferir** passa a exibir a sequência registrada em **Somente consulta**. A lista e o mapa mantêm a ordem das paradas, inclusive quando uma OS saiu da fila por já constar como entregue no ERP. Esse percurso serve para conferência. A edição, a transferência e a saída pela rota divergente continuam bloqueadas. Se faltar uma localização precisa, confira o aviso no mapa. Desde 18/12, o mapa liga os pontos localizados e avisa quando o trajeto está incompleto.

**Operação.** Abra um pedido pronto em **Sem entregador**. É possível abrir a lista de entregadores autorizados mesmo se todos estiverem impedidos. As opções bloqueadas indicam o motivo. Só a escolha de um nome disponível atribui o pedido. Quando não há rotas ativas, a tela abre nas pendências. Os cartões de rota aparecem após a atribuição. Encerrar rotas antigas é uma ação de produção separada da publicação web.

**Evidência e limites.** Com duas rotas divergentes, o teste de navegador `tests/entregas_operacao_browser_harness.cjs` reproduziu apenas a origem. A correção mostra a origem e as três paradas esperadas da primeira rota, permite trocar de entregador e preserva a fila. O teste também verifica os dois nomes disponíveis após o encerramento simulado. Os serviços são simulados. Valide a publicação no registro da Entrega Segura e o aceite na estação com uma rota ativa.

**Recuperação.** Reverter conjuntamente a mudança em `frontend/entregas-mapa.js` e `frontend/script.js` pelo fluxo protegido. Uma reversão web não reativa rotas.

## Mapa por entregador e disponibilidade · 15/12/2026

**Situação.** Correção web sobre `3162418e`. Confira a publicação no registro da Entrega Segura e valide a adoção na estação.

- Na aba **Operação**, selecione um entregador para ver a rota dele. O mapa conserva a saída da Ideal e mostra apenas os pedidos dessa rota, inclusive ao abrir um endereço compartilhado. **Ver todas** reúne as rotas e os pontos da fila, com indicação de quais rotas são apenas para consulta.
- Selecione **Sem entregador** para ver as pendências do período e da modalidade da fila. As abas **Prontos**, **Produção** e **Conferir** separam a lista lateral. No mapa aparecem juntos os pedidos pendentes localizados. Confira no rodapé os problemas de endereço. Os filtros da fila preservam a rota inteira quando um entregador está selecionado.
- Para atribuir, abra um pedido pronto na fila ou no mapa. Selecionar o nome confirma a atribuição imediatamente. Entregadores ativos autorizados com rota em andamento, lotada ou com divergência aparecem bloqueados com o motivo. Quando ninguém pode receber o pedido, leia o aviso e use **Atualizar disponibilidade** para consultar a equipe novamente. Valem os mesmos acessos por empresa e as regras de avulsas.

**Evidência e limites.** O teste de navegador `tests/entregas_operacao_browser_harness.cjs` reproduziu oito pontos visíveis em vez dos quatro da seleção. A regressão cobre endereços compartilhados, filtros, recarga, permissões e a passagem de um pedido da fila para a rota escolhida. O mapa e os serviços são simulados. A consulta de disponibilidade foi retomada após a manutenção do Supabase e identificou duas rotas com divergências. Nenhum pedido foi alterado.

**Recuperação e aceite.** Para desfazer, reverta em conjunto a mudança em `frontend/index.html`, `frontend/entregas-mapa.js`, `frontend/script.js` e `frontend/style.css`. Após publicar, confira com sessão autorizada duas rotas e a fila pendente e compare as opções de um pedido pronto com a equipe disponível. Não confirme uma atribuição apenas para testar.

## Agenda, busca e rotas · 15/12/2026

**Situação.** Implementação local sobre `a0b481b3`. A orientação abaixo atualiza os passos de busca, planejamento e acompanhamento de 14/12. A adoção depende da implantação conjunta e da atualização das estações e do aplicativo.

- Em **Operação**, a fila sem entregador abre em **Até hoje e sem horário**. Use **Atrasados** para prazos de OS e agendamentos já vencidos, **Hoje** para todo o dia de Brasília, **Próximos dias** para datas futuras ou **Todas as datas**. As datas afetam a fila. A rota permanece inteira. A busca também revela OS e avulsas com prazo futuro.
- Use a busca do cabeçalho com o número da OS ou `AV-123`. Em Operação, ela destaca o item carregado. Se estiver fora do painel ou se a pesquisa partir das outras abas, consulta **Pedidos** em todas as datas e situações das modalidades atendidas. A tabela continua com filtros próprios para consultas por período e situação.
- Os indicadores consideram toda a operação disponível, inclusive avulsas futuras. **Pendentes** exclui os itens em rota. **Atrasados** conta OS vencidas sem entregador e avulsas pendentes de conclusão com horário vencido. Pode se sobrepor a **Em rota**. **Concluídas hoje** inclui repasses e coletas. **Tentativas hoje** conta registros de tentativa. O dia segue Brasília. Um traço sinaliza dado indisponível.
- A consulta automática roda a cada minuto na aba Operação visível e pausa em edição ou atribuição. A hora indica a última leitura. A atualização manual continua disponível. Se só houver rotas em andamento ou lotadas, o **+** permite selecionar um entregador livre. A escolha direta confirma a atribuição.
- **Otimizar rota** compara o percurso atual com alternativas pelo Google Routes, usando trânsito, cinco minutos de atendimento entre paradas e retorno quando marcado. Dá prioridade a menos agendamentos perdidos, depois ao menor atraso acumulado e ao menor tempo. O cálculo assume saída agora e considera o agendamento como prazo de chegada. A proposta depende de revisão e salvamento no editor. Uma falha preserva a ordem. Há duas ou três consultas ao Google por clique, com recálculo se paradas de repasse forem combinadas. A comparação é limitada às alternativas avaliadas.
- No **Vibe Entregas**, o entregador vê o tipo e o horário nas avulsas disponíveis. Após atribuição, também recebe solicitante e instruções. Ao coletar, informe quem entregou os volumes, confirme a quantidade e faça a foto. O registro usa o contrato atual de comprovante. Quando a agenda da rota está incompleta, atualize antes de sair. Avulsas antigas com horário explicitamente vazio continuam permitidas.

**Validação local.** PostgreSQL em memória com `TEST_AVULSAS=1` e `tests/vibe_entregas_modalidades_pglite.cjs`, testes de navegador do painel e do aplicativo com serviços simulados e testes Deno de `vibe-entregas-previsoes`. Cobertura de visibilidade por atribuição, busca fora do dia, agenda indisponível, sugestão com trânsito, atraso e retorno, edição manual e conflitos. Nenhuma chamada real a pedidos, entregadores ou faturamento do Google.

**Implantação e recuperação.** Após autorização, revisar e aplicar `sql/vibe_entregas_operacao.sql` no Vibe após os contratos de avulsas e categoria aérea. O script adiciona quatro consultas sem alterar registros. Implantar a função `vibe-entregas-previsoes` e depois publicar o painel e o PWA juntos pela Entrega Segura. Confirmar versão do cache, acesso por perfil, agenda no celular, estimativa real, atualização e comprovante em aceite autorizado. Para recuperação, voltar painel e PWA em conjunto, depois a função anterior. Preservar as consultas aditivas até a saída dos clientes atualizados, bem como todas as atribuições, comprovantes e tentativas.

## Painel de operação · 14/12/2026

**Escopo.** Implementação web sobre `b7f12582`, sem mudança de banco. Consulte o registro da Entrega Segura para confirmar a integração e a publicação. Em cada estação, confira se a aba Operação está disponível antes de seguir este procedimento.

1. Em **Operação**, filtre a fila sem entregador por modalidade. **Prontos** reúne os itens em expedição com endereço disponível. **Produção** reúne os previstos para o dia ainda em preparo. **Conferir** separa endereços incompletos ou sem localização precisa. A busca por OS ou AV mostra o item na fila ou na respectiva rota. Se o item não estiver na operação carregada, confira o período no histórico.
2. Escolha o cartão do entregador. Use **+** para incluir no fim da rota planejada e confirme a inclusão. Sem rota selecionada, escolha o entregador no seletor. A seleção direta de entregador atribui imediatamente. Em **Pedidos**, consulte atribuições, retire um entregador com confirmação ou abra os detalhes de uma avulsa. Preserve o login, o horário e o identificador AV.
3. Compare as cores em **Ver todas**. O número corresponde à posição na sequência. O ponto pode reunir vários pedidos. Veppo e Aéreo só compartilham a parada quando consecutivos, da mesma modalidade e no mesmo endereço. Cada item conserva a própria identificação e conta para o limite de 20 por rota. O filtro da fila preserva a rota mista completa.
4. Use as setas ou **Otimizar rota**. Confira a proposta, entre no editor e salve explicitamente. A sugestão usa as coordenadas já localizadas e compara distâncias em linha reta com origem na Ideal e retorno quando marcado. Não considera trânsito, sentidos de via ou restrições de horário. Sem localização suficiente, mantenha a ordem manual.
5. Em **Revisar saída**, confira os agendamentos em horário de Brasília e as previsões do serviço existente. Um aviso indica chegada prevista após o agendamento. A confirmação inicia a rota inteira. Em deslocamento, a sequência fica bloqueada. Use **Atualizar** para consultar o progresso. O mapa representa o percurso planejado, sem GPS contínuo.
6. Em **Histórico**, consulte conclusões e tentativas por período, recebedores e comprovantes. Um repasse encerra o trecho local e mantém o transporte até o cliente sob responsabilidade da transportadora. O aplicativo do entregador continua com o fluxo de confirmação individual ou agrupada já existente.

**Divergência entre fila e rota · correção de 14/12/2026.** Na versão `v20261205`, uma parada pendente ausente da fila ou com vínculo diferente interrompia todo o carregamento. A aba Operação agora repete as duas leituras uma vez. Se a divergência persistir, o cartão **Conferir** identifica o entregador e as OS ou AV envolvidas. As outras rotas e a fila válida permanecem disponíveis. Na correção de 14/12 a rota divergente ficava fora do traçado. A revisão de 15/12 permite consultar sua sequência, mantendo o bloqueio de edição e início pelo cartão. Confira os vínculos em **Pedidos** e use **Atualizar operação**. O aviso não altera pedidos nem libera itens para nova atribuição.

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
