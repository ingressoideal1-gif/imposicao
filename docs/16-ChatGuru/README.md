# ChatGuru e atendimento

[Índice geral](../README.md) · Guia de consulta · Revisão de 28/12/2026

## Conferir o comprador e evitar envio duplicado

Confirme o comprador do pedido no Vibe e a conversa correspondente. Um contato mostrado no painel serve para conferência. O envio requer a conversa validada. Evite divulgar números, diálogos privados ou links individuais nos registros.

Em falha, compare reserva, tentativa e retorno do provedor antes de repetir. Verifique a fila compartilhada e a identidade do envio. Diferencie o diálogo de aprovação de um envio de texto e de uma confirmação de entrega.

**Aprovação de arte no servidor em 17/12/2026.** A [Lista de Arte](../05-Lista-de-Arte/README.md) distingue o aceite do link pelo provedor da interação no portal. O diálogo de entrega não registra envio de arte.

## Diálogo Motoboy

### Foto após o aceite do diálogo · 28/12/2026

A [função de Entregas](../../supabase/functions/vibe-entregas-chatguru/index.ts) mantém o diálogo Motoboy sem variáveis. Depois de confirmar o aceite no banco, a mesma execução revalida a baixa, a autorização e a revisão do comprador. Só o vencedor da [reserva de foto](../../sql/vibe_entregas_chatguru_foto.sql) pode assinar o JPEG privado da operação. O [envio de arquivo](../../supabase/functions/vibe-entregas-chatguru/foto.ts) usa a mesma conversa e uma URL de cinco minutos terminada em `.jpg`. A legenda identifica a OS. Os dois pedidos à API são sequenciais. A apresentação e a ordem de chegada dependem do WhatsApp. A expiração do link não apaga a cópia recebida.

A consulta interna liga `vibe_entregas_whatsapp_fotos.chave` a `imposition_whatsapp_artes.chave`. O estado `aceita` indica aceite da foto pelo provedor. Em `recusada` ou `indisponivel`, conferir o envio e a elegibilidade. Em `preparando` persistente ou `desconhecida`, conferir o CRM antes de qualquer intervenção. A ausência de reserva também pode indicar que o diálogo não foi aceito ou que o comprador mudou. O PWA atual informa o resultado do diálogo. A foto tem registro próprio no servidor. Não repetir a baixa para tentar enviar um comprovante.

**Evidência e limites.** No teste interno com JPEG fictício, a conversa cadastrada recebeu a imagem com legenda. O reenvio autorizado da imagem retornou HTTP 200, resultado de sucesso e código 201. A [documentação da API](https://wiki.chatguru.com.br/documentacao-api/parametros-obrigatorios#enviar-arquivo) exemplifica código 200. Os [testes da função](../../supabase/functions/vibe-entregas-chatguru/index_test.ts) e [do banco](../../tests/vibe_entregas_chatguru_cases.cjs) simulam falhas, autorização, troca de comprador e repetição. Nenhuma baixa foi criada no teste. O aceite completo depende de uma entrega real elegível.

**Implantação e recuperação.** Integrar a alteração, aplicar a migração aditiva no Vibe e publicar somente `vibe-entregas-chatguru` com JWT. Em caso de regressão, restaurar a versão anterior da função, preservando tabela, histórico, reservas, fotos e baixas. Não há reenvio automático ou processamento retroativo.

### Integração original · 16/12/2026

Integração de 16/12/2026 para o [PWA v15](../11-Entregas/README.md). A [função de nuvem](../../supabase/functions/vibe-entregas-chatguru/index.ts) recebe apenas a proposta e a operação. Valida a sessão e usa o remetente 3478 para executar o diálogo Motoboy `6b22821c42721fb8a250a4a9`. O modelo dispensa variáveis e a integração preserva os campos personalizados da conversa.

A [função SQL privada](../../sql/vibe_entregas_chatguru.sql) exige o entregador ativo da baixa, acesso à empresa, OS entregue por Motoboy e comprovante da mesma operação. O cliente deve estar ativo com recebimento de WhatsApp habilitado. Uma baixa importada do ERP não tem operação do celular e não dispara o diálogo. A janela de dez minutos evita disparos sobre entregas antigas. A rota pode ter acabado. A [consulta de comprador](../../sql/lista_arte_contatos_guru_contato_pedido.sql) confere a conversa do Vibe com o cliente da OS. Sem seleção no Vibe, exige uma única conversa válida do mesmo cliente com o telefone do contato do pedido. Uma seleção inválida bloqueia o envio.

A reserva confere novamente a baixa e o destinatário e compartilha a trava da conversa com a Lista de Arte. Após a reserva, a chamada de texto é `dialog_execute`. Em `imposition_whatsapp_artes`, a referência começa por `entrega:` e identifica proposta e operação. Confira o estado e a conversa antes de qualquer intervenção. O estado `aguardando` indica aceite pelo ChatGuru. Em `preparando` ou `desconhecido`, consulte o histórico no CRM. A mesma operação reservada não é disparada de novo.

**Teste isolado em 16/12/2026.** O ChatGuru aceitou o diálogo Motoboy sem variáveis às 09h35 e dois reenvios solicitados às 09h40 e às 09h43 de Brasília. A conferência mostrou três tentativas, dois registros anteriores arquivados, reserva liberada e funções temporárias removidas. O teste preservou pedidos, rotas e comprovantes.

**Recebimento confirmado.** Após o último reenvio, o usuário confirmou que recebeu a mensagem no WhatsApp. O registro técnico permaneceu em `aguardando` com `dialogo_executado=true`. A confirmação foi feita pelo usuário e vale para o teste isolado.

**Servidor em produção em 16/12/2026.** Após o [PR 412](https://github.com/ingressoideal1-gif/imposicao/pull/412), a função SQL privada foi aplicada em transação. O servidor tem permissão de execução e os perfis do celular não têm. A função de nuvem [vibe-entregas-chatguru](https://github.com/ingressoideal1-gif/imposicao/pull/413) ficou ativa com verificação de JWT. Os dois arquivos publicados coincidiram com os arquivos do commit `d0464df4`. A verificação de origem retornou HTTP 204 para os dois domínios e a chamada sem sessão retornou HTTP 401.

**Aceite no aparelho.** Na primeira baixa real elegível, conferir a versão v15, a entrega registrada, uma única execução no CRM e o recebimento pelo comprador. Atualizar o aplicativo não solicita mensagens para entregas anteriores.

**Recuperação.** Para suspender os disparos, desativar a função de nuvem em uma intervenção autorizada e voltar ao PWA anterior com uma nova versão do cache. Preservar baixas, comprovantes, histórico e reservas. Não modificar as funções compartilhadas com a aprovação de arte.

## Onde conferir

- [lista-arte-contatos-2026-11-06.md](../lista-arte-contatos-2026-11-06.md)
- [chatguru-dialogos-2026-11-07.md](../chatguru-dialogos-2026-11-07.md)
- [whatsapp_artes.ts](../../supabase/functions/_compartilhado/whatsapp_artes.ts)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-11-07 | Histórico | [Piloto de diálogo ChatGuru — 07/11/2026](../chatguru-dialogo-piloto-2026-11-07.md) |
| 2026-11-07 | Histórico | [Aprovação por diálogo no Imposition — 07/11/2026](../chatguru-dialogos-2026-11-07.md) |
| 2026-11-06 | Histórico | [Aprovação de arte pelo WhatsApp — implementação local](../chatguru-aprovacao-2026-11-06.md) |
| 2026-11-06 | Histórico | [Contato selecionado na Lista de Arte](../lista-arte-contatos-2026-11-06.md) |
