# Ponte, CorelDRAW e TraceDraw

[Índice geral](../README.md) · Guia de consulta · Revisão de 30/12/2026

## Abrir o documento correto e conferir a publicação

O grupo inicial mantém o documento conjunto. Cada modelo acrescentado recebe um documento próprio no fluxo por modelo. O vínculo segue o ID. Uma retirada preserva o histórico e exclui as faces retiradas da próxima publicação. Confira a capacidade `documentos-arte-v2` na estação e no serviço.

Compare as revisões antes e depois de Atualizar. Verifique o recibo de cada face e o backup do nativo. A abertura no TraceDraw e a abertura no CorelDRAW são aceites distintos. Veja o [resultado da entrega e os testes pendentes](entrega-2026-12-11.md).

## Recuperação dos CDRs locais · 30/12/2026

**Serviço publicado, atualização das estações pendente.** O levantamento de 30/12 identificou 36 versões de 27 pedidos entre 15.000.000 e 30.000.000 bytes. A nova rotina usa a data de corte de 30/12/2026 às 13h08min56s UTC e considera apenas publicações concluídas com recibo local por tamanho e PDFs verificados. A contagem indica arquivos elegíveis. A presença física deles nas estações ainda precisa ser verificada.

**Publicação e conferência.** A função `ponte-drive` v37 está ativa no Supabase com validação JWT. Os dez arquivos relidos conferiram com o commit `b37054d5`. A rota `cdr-recover-list` respondeu HTTP 401 à chamada sem sessão. O limite da v36 foi preservado e o SQL anterior não foi reaplicado. A publicação do serviço não inicia a busca nas estações.

**Funcionamento após a instalação.** Ao abrir um pedido com o CorelDRAW pela Lista de Arte, a Ponte agenda a busca em segundo plano. A busca percorre apenas os diretórios de documentos e exportações do catálogo Corel da Ponte, inclusive modelos avulsos. Ignora links e junções. O serviço recebe os tamanhos encontrados e verifica o acesso do operador a cada pedido antes de devolver os dados para conferência. A estação só envia uma cópia se o tamanho e o SHA-256 coincidirem com a publicação. A sessão fica em memória. A busca volta a ser elegível em uma nova abertura após seis horas quando termina sem erros, ou após 15 minutos em caso de falha.

**Histórico e confirmação.** O [serviço de recuperação](../../supabase/functions/ponte-drive/cdr_recovery.mjs) usa a reserva por documento e conteúdo. As rotas de início e confirmação conferem novamente as permissões, o documento, o modelo e o registro de origem. A confirmação verifica o arquivo e suas pastas no Drive. Atualiza somente o recibo correspondente em `imposition_tracedraw_backups` se o recibo original ainda coincidir. O anterior fica em `recibo.recovery.previous`. A consulta pela revisão consegue conferir o novo recibo. O ponteiro do documento atual, os PDFs, as cópias locais e os estados da fila são preservados. Uma interrupção permite retomar a verificação sem duplicar o objeto. Uma composição incompatível ou um arquivo alterado exige conferência.

**Preparação e testes.** Base do serviço em `3e2e5d9e` com a alteração de 30 MB. Em cópia isolada da Ponte 1.10.50 ou 1.10.51, aplicar primeiro o [patch de 30 MB](../../ferramentas/ponte-cdr-30mb/ponte-cdr-30mb.patch), depois o [patch de recuperação](../../ferramentas/ponte-recuperar-cdr/ponte-recuperar-cdr.patch). Conferir o [manifesto](../../ferramentas/ponte-recuperar-cdr/fontes.json) com finais LF. A aplicação, a reversão e a reaplicação conferiram nas duas bases. Passaram cinco testes Python em cada base com arquivos sintéticos e transporte simulado, cinco verificações Node, os 506 testes da suíte Deno e a verificação de tipos da função. A validação final da suíte usou um núcleo após uma falha intermitente no teste de reenvio simultâneo do WhatsApp. Os testes cobriram concorrência, retomada, integridade e recusa de acesso.

**Limites e recuperação.** Sem instalação, consulta de arquivos reais ou envio ao Drive nesta etapa. Faltam conferir o lote antes da ativação, testar a integração com PostgREST, empacotar no Windows e validar a recuperação em estação autorizada. Para suspender a recuperação, interromper a distribuição, reverter o patch de recuperação em cópia isolada e, com autorização, republicar as fontes da v36 mantendo a validação JWT e o limite de 30 MB. Preservar reservas, arquivos e recibos já confirmados.

## Backup de CDR até 30 MB · 30/12/2026

**Produção na v36, mantida na v37.** A [restrição da fila](../../sql/ponte_cdr_30mb_20261230.sql) foi aplicada e relida no Supabase. A função [ponte-drive](../../supabase/functions/ponte-drive/backup.mjs) v36 aceita CDR de até 30.000.000 bytes, inclusive, no envio direto e em segundo plano. O limite de TraceDraw e PDFs permanece em 30 MiB. A versão anterior da função era a 35. As nove fontes conferiram com a base de trabalho em `3e2e5d9e` antes da edição, com finais LF. Após a publicação, os nove arquivos conferiram com a candidata e a validação JWT permaneceu ativa. A fila ficou vazia após dois cancelamentos manuais. O agendador continua a cada minuto e dispensa a chamada ao serviço quando não há trabalho.

**Estações.** A decisão de enviar parte da Ponte. As fontes 1.10.50 e 1.10.51 ainda mantêm CDRs a partir de 15.000.000 bytes na estação. O serviço aceita esses registros locais para preservar a publicação dos PDFs. O [patch da Ponte](../../ferramentas/ponte-cdr-30mb/ponte-cdr-30mb.patch) prepara o envio até 30 MB e mantém arquivos maiores apenas na estação. A instalação e a distribuição do executável permanecem pendentes. A versão 1.10.51 foi identificada em uma cópia de fonte, sem confirmação de distribuição.

**Como conferir.** Conte uma vez cada publicação com `publicado_em` preenchido. Confira o estado `done`, o recibo verificado, o Drive, o tamanho e o SHA-256 do nativo. Um recibo `station-local` com `skipped_size` confirma apenas o backup dos PDFs. A ampliação não reenvia arquivos antigos. Na consulta de 30/12, 36 das 75 versões locais tinham até 30 MB, em 27 pedidos. Eram 23 últimas publicações e 13 anteriores. Para recuperar, localizar a cópia original, conferir tamanho e SHA-256 e preservar o histórico sem substituir revisões mais novas.

**Evidência e aceite.** Antes da edição, a rota recusava 30.000.000 bytes. Passaram cinco testes Node da Ponte, 12 testes Deno e a verificação de tipos da função. O Drive simulado confirmou a leitura de 30.000.000 bytes e a recusa de 30.000.001. Em cópias isoladas das duas bases, conferiram a aplicação, a reversão e a reaplicação do patch com o [manifesto](../../ferramentas/ponte-cdr-30mb/fontes.json). Três testes por base exercitaram os métodos selecionados com SQLite temporário, transporte e proteção de credenciais simulados. Faltam a suíte integral no Windows, o empacotamento e o aceite na estação com envio real, recibo e reabertura em outro equipamento.

**Recuperação.** Preserve os CDRs, PDFs, mapas, filas e recibos. Para recuperar a fonte da estação, reverta o patch em cópia isolada e confira os hashes da base. Antes de voltar à v35, confira os envios a partir de 15 MB e a leitura dos CDRs a partir de 25 MB, incompatíveis com os limites anteriores. Mantenha a leitura das versões já gravadas. Uma migração inversa só pode restaurar o limite antigo após conferir que nenhum registro com `native_ready = false` o ultrapassa ou iguala.

## Ordem dos modelos e das páginas · 21/12/2026

**Ponte 1.10.50 e Lista de Arte.** A primeira criação usa a ordem do Vibe, com desempate por ID. O CorelDRAW e o TraceDraw conservam a sequência do respectivo documento salvo, inclusive ao recuperar o nativo de outra estação. Os [cartões](../05-Lista-de-Arte/README.md#posição-dos-cartões-no-vibe--21122026) podem aparecer em outra ordem. Por exemplo, se B passar à frente de A no Vibe, a frente e o verso de A continuam nas mesmas páginas do documento já salvo.

**Como conferir.** Reabra o pedido para carregar a posição comercial. Confira o ID do modelo e as faces no editor. Pode salvar e usar **Atualizar** sem mover páginas quando a única mudança no Vibe for a posição. O mapa exige os mesmos IDs sem duplicidade na mesma empresa, pedido e produto. A Ponte aplica a sequência salva aos dados atuais antes de conferir faces, arte, medidas e numeração. O botão de anexo continua conferindo a página ativa. A limpeza de arte conserva a validação própria e pode bloquear diante de divergência.

**Limites.** Alterações de participantes, origens, revisões ou páginas físicas seguem as validações anteriores. Não renomeie abas nem remova marcadores para forçar uma abertura. Na confirmação do lote, a Ponte pode atualizar a posição esperada por ID se os demais dados persistidos permanecerem iguais, exceto o horário de atualização. A transação conserva as verificações de concorrência. Se o pedido mudar durante o envio, confira o recibo antes de repetir a operação.

**Fonte e evidência.** Painel baseado em `71406129`. O [patch](../../ferramentas/ponte-1.10.50/ponte-1.10.50.patch) parte da 1.10.49. A aplicação, reversão e reaplicação em cópia isolada conferiram os 11 arquivos do [manifesto](../../ferramentas/ponte-1.10.50/fontes.json) com finais LF. Os testes usam dados sintéticos, o conversor do TraceDraw, CorelDRAW simulado e serviços simulados. Cobrem nova abertura, disco, recuperação do Drive, modelos duplex, envio por ID com irmão protegido, recusa de vínculo divergente e retomada de confirmação. A verificação local de inicialização usou configuração sintética.

**Recuperação e aceite.** Para recuperar a fonte, reverta o patch em uma cópia isolada e confira os hashes da 1.10.49. Preserve os nativos, mapas, rascunhos e recibos. A fonte foi integrada no [PR #430](https://github.com/ingressoideal1-gif/imposicao/pull/430). Passaram 456 testes. O instalador e o executável passaram na verificação isolada. O download integral no Drive conferiu com o [SHA-256 do instalador](../../frontend/ponte-download.json), com a revisão 1.10.49 preservada para recuperação. A instalação e o aceite precisam de conferência em cada estação. Após ativar, compare em cada editor um documento A/B salvo e um novo B/A. Confirme as faces e a numeração, depois valide em atualização autorizada que apenas o modelo editado recebeu revisão e que o outro conservou o PDF.

## Abertura sem banco na Ponte 1.10.49 · 17/12/2026

O CorelDRAW e o TraceDraw podem abrir o documento mesmo quando um modelo ainda aguarda o banco, uma seleção de linhas ou o vínculo das colunas. O cartão avisa sobre a pendência. A referência desse modelo omite os dados variáveis e mantém os elementos fixos. Os demais modelos conservam suas referências. A Ponte continua exigindo acesso autorizado e as conferências de atualização e impressão permanecem em vigor.

**Conferência na estação.** Verifique a versão ativa e abra o pedido pela Lista de Arte. Para o 26852, confira as 20 páginas em ordem nos dois editores. Salve o trabalho e feche o documento antes de reabrir com as colunas vinculadas. Confira os dados antes de usar **Atualizar**. Preserve os rascunhos individuais existentes.

**Validação e recuperação.** O [patch](../../ferramentas/ponte-1.10.49/ponte-1.10.49.patch) parte da versão pública 1.10.47. Confira os nove hashes de fonte do [manifesto](../../ferramentas/ponte-1.10.49/fontes.json) com finais de linha LF. Os testes usam dados sintéticos, o conversor do TraceDraw e automação simulada do CorelDRAW. Cobrem a falta do banco, 100 linhas sem duas colunas vinculadas, seleção vazia, proteção da prévia e recusa de acesso. A instalação e a abertura real precisam de conferência em cada estação. Para recuperar a instalação, aguarde o serviço ficar livre e reative a versão anterior verificada, preservando a pasta de dados.

## Atualizar uma frente quando o verso usa só o gabarito · 15/12/2026

**Ponte 1.10.47.** O pedido 26731, modelo 1013248, mostrou o bloqueio da 1.10.46 em um documento com sete modelos. O modo de impressão era frente e verso. O desenho estava na primeira frente. A prévia de verso não tinha um PDF de arte vinculado.

**Como usar após a instalação.** Salve no TraceDraw ou no CorelDRAW. Mantenha a segunda página, mesmo sem desenho. Clique em **Atualizar** no cartão do modelo com a frente pronta. Confira a frente e a prévia de verso, inclusive a cor e a numeração, antes de usar **Marcar Pronto**. Marcar Pronto sozinho não envia o desenho local.

**Seleção.** No duplex comum de uma folha, a Ponte mantém o PDF de verso sem desenho para que o painel componha a prévia com o gabarito. Uma prévia isolada não comprova arte vinculada. Modelos comuns sem desenho e sem original vinculado ficam fora do envio e conservam o estado anterior. O editável mantém todas as páginas na ordem original. Se nenhum modelo tiver arte, a Ponte orienta inserir a frente e não publica um lote vazio. As regras de PDF paginado, verso fixo, aprovação e impressão continuam em vigor.

**Proteção do verso.** A Ponte bloqueia o envio de uma página vazia sobre uma arte de verso vinculada. Nos documentos por modelo, uma nova edição da frente pode manter um verso vazio que já foi publicado. Para isso, o endereço do PDF deve corresponder ao hash do recibo e o arquivo deve coincidir por conteúdo ou pela estrutura registrada. Sem comprovação, confira o verso original antes de atualizar.

**Evidência.** Seis testes reproduziram o bloqueio anterior. Passaram 426 testes da Ponte e seis verificações do painel. Em um documento sintético de 14 páginas, só o primeiro modelo gerou recibo. Os seis restantes continuaram pendentes. A próxima alteração da frente foi aceita e a tentativa de apagar um verso vinculado foi recusada. A suíte usou o conversor local do TraceDraw, automação simulada do CorelDRAW e publicação simulada.

**Recuperação e aceite.** O [patch 1.10.47](../../ferramentas/ponte-1.10.47/ponte-1.10.47.patch) parte da 1.10.46, com o painel em `a297c5e8`. Aplicação e reversão em cópia isolada reproduziram os 13 arquivos do [manifesto](../../ferramentas/ponte-1.10.47/fontes.json) com finais de linha LF. Para recuperar a fonte anterior, reverta o patch em cópia isolada e confira os hashes da base. Preserve o editável, os mapas e os recibos. Conferir a versão no manifesto público e o serviço ativo na estação. Após a ativação, validar em cada editor a prévia das duas faces, o recibo apenas do modelo editado e a permanência dos demais pendentes.

## Passar de só frente para frente e verso · 15/12/2026

**Ponte 1.10.46 validada localmente.** No pedido 26698, o CDR da revisão 1 do modelo 1013020 contém uma página de frente. A numeração atual pede duas faces. A prévia do verso não fornece um PDF de arte. O modelo 1013296 foi acrescentado sem originais próprios.

**Como trabalhar.** Salve e feche o documento anterior. Abra o modelo pela Lista de Arte no CorelDRAW ou no TraceDraw. Confira a frente editável na primeira página e o verso sem arte na segunda. As referências de cor e numeração podem aparecer. A 1.10.46 exigia desenho no verso para atualizar. A partir da 1.10.47, siga a orientação acima para o verso que usa só o gabarito.

**Quando criar a página.** A transição exige um modelo comum de uma folha, de `front` para `duplex`, sem arte de verso vinculada. O mapa precisa confirmar a origem da frente. Na recuperação do CDR do Drive, se o mapa anteceder o link da frente, a Ponte confere o SHA-256 do PDF contra a exportação antes de aproveitar a página nativa. A frente permanece editável em outra cópia. Para o avulso sem arte, a herança exige um único modelo de origem do mesmo pedido e produto. Uma edição local já vinculada ao avulso tem prioridade. Os modos paginados, o verso fixo e as proteções de aprovação e impressão conservam as regras anteriores.

**Validação.** Sete cenários reproduziram o bloqueio na 1.10.45. A regressão cobre disco, Drive simulado, herança, reabertura sem duplicar páginas, divergência de origem, recusa de verso vazio e preparação depois de inserir a arte. Passaram 419 testes da Ponte, incluindo 19 novos casos, 12 testes de cópia e escopo do Drive e a verificação dos cartões. Usamos documentos sintéticos, o conversor local do TraceDraw e automação simulada do CorelDRAW.

**Fonte e recuperação.** O [patch da Ponte](../../ferramentas/ponte-1.10.46/ponte-1.10.46.patch) parte da 1.10.45, painel `5e5e9244`. Aplicar e reverter o patch em cópia isolada reproduziu os doze arquivos do [manifesto](../../ferramentas/ponte-1.10.46/fontes.json) com finais de linha LF. Para recuperar a fonte, inverta o patch e confira os hashes de base. Preserve o documento original, as novas cópias, os mapas e os recibos.

**Aceite pendente.** Após distribuição autorizada e confirmação da versão ativa na estação, conferir os dois modelos do pedido 26698 em cada editor, caso os vínculos permaneçam iguais. Verificar a frente e o verso de cada documento, sem publicar no pedido durante o teste de abertura.

## Atualizar após a regeneração de prévias · 14/12/2026

**Ponte 1.10.45.** No pedido 26707, os oito modelos compartilhavam um documento. A Lista de Arte regenerou as oito prévias após a publicação da revisão 1. Os vínculos dos PDFs permaneceram iguais. Na 1.10.44, a simples troca do endereço da prévia de um único modelo já podia bloquear **Atualizar** em todos os cartões do documento.

**Regra de abertura.** No CorelDRAW e no TraceDraw, a prévia derivada de um PDF pode ser regenerada entre a abertura e **Atualizar**, inclusive na releitura após um recibo confirmado. Quando a amostra é o único vínculo da face, ela continua na comparação. A Ponte confere a operação, a revisão, os links de frente e verso e os hashes dos PDFs disponíveis no manifesto. Também verifica os modelos e seus vínculos de pedido, produto, cor e numeração.

**Proteções.** A retomada de um envio sem confirmação ainda compara as prévias da base original. Continuam valendo as verificações de aprovação, impressão, recibos e concorrência na publicação. Se houver aviso de revisão, salve o trabalho e reabra pelo cartão antes de tentar novamente. A primeira atualização de uma abertura registrada na versão anterior exige reabertura para registrar os vínculos no novo formato.

**Evidência.** Com oito modelos sintéticos, os dois editores reproduziram o aviso anterior. Após a correção, a preparação prosseguiu com oito prévias novas e parou quando mudou o PDF de outro modelo. Os testes também cobrem revisão, operação, verso, vínculos, prévia sem PDF e envio pendente. Passaram os 400 testes da Ponte, os cinco testes de escopo do Drive e a verificação dos cartões. Os serviços e os editores foram simulados.

**Fonte e recuperação.** O [patch da Ponte](../../ferramentas/ponte-1.10.45/ponte-1.10.45.patch) parte da 1.10.44, painel `550608eb`. A aplicação e a reversão reproduziram os quatro arquivos do [manifesto](../../ferramentas/ponte-1.10.45/fontes.json) com finais de linha LF. Para recuperar a fonte anterior, inverta o patch em cópia isolada e confira os hashes de base. Preserve os documentos locais e os recibos. Após mudança de versão, reabra o documento pelo cartão.

**Aceite pendente.** Após distribuição e confirmação da versão ativa, reabrir o documento do pedido 26707 pela Lista de Arte. Na próxima atualização autorizada, conferir os oito modelos e verificar que a regeneração das prévias, por si só, permite preparar a atualização. Uma troca de PDF ou revisão deve exigir nova abertura.

## Recuperar as identificações das páginas do CDR · 14/12/2026

**Ponte 1.10.44.** Na segunda gravação do pedido 26290, o CorelDRAW exibiu frente e verso do cordão. Ao reabrir, a Ponte detectou que a identificação interna de pelo menos uma página divergia do mapa. Por isso a abertura ficou pendente e **Atualizar** pediu que o modelo fosse aberto. A gravação não permite distinguir uma camada ausente de outra duplicada ou conflitante.

**Como retomar.** Salve o trabalho, feche apenas o CDR desse modelo e reabra pelo botão **CorelDRAW** do cartão. Se a Ponte informar que recuperou as identificações em outra cópia, confira a arte das duas faces, as medidas e a numeração antes de atualizar. Se houver conflito, preserve o CDR e o mapa local para conferência. Não troque os nomes das abas nem apague camadas para forçar a abertura.

**Limites da recuperação.** Ao montar novas cópias, a Ponte identifica cada página depois de retirar as antigas e confere a ordem antes de salvar. Ao reabrir uma cópia nativa local com numeração pendente, só recupera marcadores ausentes ou duplicatas idênticas, vazias, protegidas e não imprimíveis. Exige modelos e vínculos inalterados, nomes de aba únicos na ordem prevista e medidas compatíveis com o mapa. Uma identificação de outra página, camada mestre, conteúdo no marcador ou ambiguidade interrompe a recuperação.

A Ponte trabalha em outro CDR, sem mover páginas, importar PDFs ou redimensionar a arte. Confere o arquivo depois de salvá-lo e reabri-lo e verifica novamente após inserir as referências. Antes de trocar o mapa, confere se a origem continua fechada e se o CDR e o mapa anteriores permanecem iguais. **Atualizar** continua exigindo a identificação correta de cada página.

**Evidência.** A versão 1.10.43 reproduziu a divergência com marcadores ausentes em teste sintético. Passaram os 374 testes da Ponte, incluindo 90 testes focados, além dos cinco testes de escopo do Drive e da verificação dos cartões. A simulação incluiu o cordão de 850 × 27 mm, inversão das faces, perda de marcador ao salvar, edição concorrente e a tentativa de atualizar após nova perda de identificação. A automação do CorelDRAW foi simulada.

**Recuperação.** O CDR anterior permanece no catálogo. A Ponte guarda o mapa anterior em `antes-mapa-<id>.json` antes de substituir `documento.json`. Para recuperar o vínculo anterior, com os documentos fechados, preserve o mapa atual e confira o arquivo indicado no mapa anterior antes de restaurá-lo. Para reverter a fonte, inverta o [patch da Ponte](../../ferramentas/ponte-1.10.44/ponte-1.10.44.patch) em cópia isolada. A aplicação e a reversão na base 1.10.43, painel `5e87f3ea`, reproduziram os seis arquivos do [manifesto](../../ferramentas/ponte-1.10.44/fontes.json) em UTF-8 com finais de linha LF.

**Aceite pendente.** Após distribuição e confirmação da versão na estação, retomar o modelo 1013030 do pedido 26290. Conferir a frente na primeira página, o verso na segunda, as medidas de 850 × 27 mm e a arte em relação ao rascunho preservado. A abertura não autoriza publicar a arte do pedido.

## Recuperar frente e verso de um cordão no CorelDRAW · 14/12/2026

**Ponte 1.10.43.** No pedido 26290, o aviso de operação não confirmada apareceu ao clicar em **CorelDRAW**, antes de **Atualizar**. O tamanho do caminho é uma possível causa. A gravação da estação não identifica a exceção.

A Ponte cria uma pasta exclusiva de nome curto e usa nomes sequenciais para as cópias temporárias. Continua conferindo o tamanho e o SHA-256 completo de cada CDR. Frente e verso podem usar páginas distintas do mesmo arquivo ou origens diferentes. O nome do documento de trabalho, as regras de escolha da origem e os recibos permanecem iguais.

Se a abertura falhar, confira a etapa indicada no cartão e se o CorelDRAW deixou o documento aberto antes de repetir. Para erros inesperados, a Ponte informa a etapa e, quando disponível, o código do Windows, sem exibir o caminho nem o texto interno da exceção. O código 206 indica caminho longo. As mensagens específicas de integridade, versão e revisão continuam disponíveis.

**Evidência local.** Na simulação com um cordão avulso de 850 × 27 mm, o caminho de origem caiu de 295 para 203 caracteres. A montagem recebeu as páginas de índice 0 e 1 e preservou o CDR anterior. Os oito testes de regressão incluem falhas de download, gravação, montagem, referências e abertura, além da recusa de conteúdo adulterado. O CorelDRAW foi simulado. Passaram os 355 testes da Ponte, os cinco testes de escopo do Drive e a verificação dos cartões.

**Fonte e recuperação.** O [patch da Ponte](../../ferramentas/ponte-1.10.43/ponte-1.10.43.patch) parte da 1.10.42, com o painel na base `7ef96179`. Para recuperar a fonte anterior, aplique o patch ao contrário em uma cópia isolada e confira os hashes de base do [manifesto](../../ferramentas/ponte-1.10.43/fontes.json). A aplicação e a reversão reproduziram os quatro arquivos em UTF-8 com finais de linha LF.

**Aceite pendente na estação.** Após distribuição e confirmação da versão ativa, abra o modelo 1013030 do pedido 26290 pelo botão **CorelDRAW**. Se o modelo continuar sem PDFs próprios e com a mesma origem, confira a indicação do modelo 1011557, a frente, o verso e as medidas de 850 × 27 mm. Encerre o teste de abertura antes de **Atualizar**.

## Atualizar um documento com arte aprovada · 14/12/2026

**Ponte 1.10.42.** No cenário do pedido 26693, salve o documento no editor e clique em **Atualizar** pelo cartão em alteração. Com a nova versão e a capacidade `documentos-arte-v2`, uma diferença na arte de uma página aprovada ou impressa deixa de exigir a criação de uma cópia pelos PDFs vigentes. O fluxo legado permanece igual.

O CorelDRAW e o TraceDraw mantêm o documento completo e a posição das páginas. A Ponte usa a proteção consultada no pedido ao separar os PDFs. Só os modelos editáveis com mudanças entram na composição das amostras e na publicação. As páginas protegidas ficam fora do lote mesmo quando o desenho no editor mudou. O PDF, a amostra, o status e a revisão dessas páginas permanecem vinculados à publicação anterior. Para conferir a arte aprovada, use o arquivo da revisão do modelo. O rascunho compartilhado pode conter diferenças locais.

A conferência do mapa, das dimensões e das revisões continua ativa. Se o modelo que seria publicado passar a aprovado ou impresso durante a operação, a publicação é recusada. O banco e o painel já aceitam o envio parcial do documento.

**Evidência.** A base 1.10.41 reproduziu o bloqueio nos dois editores com PDFs sintéticos. Passaram 347 testes da Ponte e cinco testes do serviço de armazenamento, além dos testes dos cartões e da publicação em PGlite. Os cenários incluem alteração visível na página protegida, modelo duplex protegido antes da página editável, aprovação concorrente e recuperação de recibo. A exportação seletiva com o conversor do TraceDraw foi verificada em teste específico. A automação do CorelDRAW foi simulada.

**Fonte e recuperação.** O [patch da Ponte](../../ferramentas/ponte-1.10.42/ponte-1.10.42.patch) parte da fonte 1.10.41, com o painel na base `44991bcd`. A aplicação e a reversão em cópia isolada reproduziram os seis arquivos do [manifesto de hashes](../../ferramentas/ponte-1.10.42/fontes.json) em UTF-8 com finais de linha LF. Para recuperar a fonte anterior, inverter o patch em cópia isolada e conferir os hashes de base. Preservar os rascunhos locais e os recibos existentes.

**Aceite pendente.** Após integração, distribuição e conferência da versão ativa, validar em cada editor um documento com dois modelos. Em atualização autorizada do pedido 26693, se mantidos os estados originais, esperar recibo apenas para 1012995. Conferir que 1012996 manteve aprovação, PDF, amostra, revisão e CDR de conferência, inclusive em outra estação.

## Reutilização de numeração do cliente · 14/12/2026

**Candidata local 1.10.41.** O pedido 26701 mostrou que a Lista de Arte pode exibir o nome de uma numeração criada para outro modelo do mesmo cliente enquanto o ID ainda está vazio. A Ponte mantém a prioridade do ID salvo no modelo ou no produto de origem. Um ID informado que não existe no catálogo continua bloqueando a abertura.

Na falta de ID, a Ponte permite reutilizar a numeração personalizada de outro modelo quando há uma única correspondência pelo nome normalizado, com modo de impressão e formato compatíveis e cor confirmada. O cliente comercial da proposta (`id_cliente`) deve coincidir com `Cli_Num` da numeração. Coincidência apenas com o cliente de faturamento não basta. Se o nome ainda for o ID do modelo de origem (`os_item_id`), a numeração continua reservada àquele modelo, conforme `numeracaoEhCompartilhadaDoCliente` no [painel](../../frontend/script.js).

A regra vale na abertura pelo CorelDRAW e pelo TraceDraw. A consulta usa a proposta já autorizada e descarta `Cli_Num` antes de armazenar o catálogo local. A Ponte não grava vínculos no pedido nem altera a planilha. Uma nova abertura de pedido anterior também usa essa regra.

O [patch](../../ferramentas/ponte-1.10.41/ponte-1.10.41.patch) e o [manifesto de hashes](../../ferramentas/ponte-1.10.41/fontes.json) partem da [fonte 1.10.40](../ponte-documentos-arte-2026-12-11.md), com o painel na base `8ef02a99`. Para recuperar a fonte anterior, aplicar o patch em sentido inverso em cópia isolada e conferir os hashes de base em UTF-8 com finais de linha LF.

**Validação local.** O cenário sintético reproduziu o bloqueio na base. Na candidata passaram 330 testes, com um aviso de depreciação do cliente de testes. Dez comparações da regra de compartilhamento coincidiram com o painel. A aplicação e a reversão do patch reproduziram os quatro arquivos esperados. Para repetir a suíte, incluir `frontend/script.js` da base do painel e criar a pasta Documentos no perfil temporário. A conversão usou arquivos sintéticos e a automação do CorelDRAW foi simulada.

**Pendente.** Integrar, empacotar e distribuir a versão. Após confirmar a versão ativa na estação, abrir um pedido com essa condição em cada editor e conferir frente, verso, cor e referência de numeração antes de salvar.

## Origem dos PDFs do Vibe · 14/12/2026

Na abertura pelo CorelDRAW, a Ponte confere primeiro a revisão publicada e o mapa de origens do CDR. Se esses registros não identificarem a origem, a [função ponte-drive](../../supabase/functions/ponte-drive/copy.mjs) reconhece os PDFs enviados pela Lista de Arte e os gerados pelo Criador de Arte. Para dispensar o aviso de colagem, pedido, modelo e face do arquivo precisam coincidir com o destino.

Uma arte de outro modelo só pode fornecer páginas nativas com origem confirmada. Entre pedidos, a Ponte verifica também a permissão de acesso. Se a origem for ambígua ou faltar o CDR confirmado de uma cópia, o operador ainda pode cancelar ou criar pelo PDF atual.

Na base `59e746a3`, os [testes de origem](../../supabase/functions/ponte-drive/copy_test.mjs) reproduziram o aviso indevido dos dois formatos do pedido 26583 com dados sintéticos. Com a correção, os dois modelos passaram com suas próprias frentes e mantiveram o aviso ao trocar os PDFs sem CDR confirmado.

Após publicar `ponte-drive`, conferir na estação a abertura de um documento com os dois formatos e de uma colagem sem origem confirmada. Para recuperar o comportamento anterior, reverter apenas esta alteração de `copy.mjs` e republicar a função. Os vínculos, PDFs e CDRs permanecem intactos.

## Onde conferir

Para o instalador, confira o canal e a versão oferecidos no painel. O registro de distribuição pelo Drive descreve a entrega de outubro.

- [ponte-documentos-arte-2026-12-11.md](../ponte-documentos-arte-2026-12-11.md)
- [ponte-download-drive-20261029.md](../ponte-download-drive-20261029.md)
- [tracedraw-integracao.js](../../frontend/tracedraw-integracao.js)
- [tracedraw_documentos_arte_20261211.sql](../../sql/tracedraw_documentos_arte_20261211.sql)

## Acervo por data

A data vem do nome do arquivo. O traço indica que o nome não informa a data completa.

| Data | Uso | Documento |
|---|---|---|
| 2026-12-11 | Implementado | [Arquivos de arte após mudanças de modelos](../ponte-documentos-arte-2026-12-11.md) |
| 2026-11-17 | Histórico | [Ponte 1.10.10 — observações e CDR no Drive](../ponte-1110-observacoes-cdr25-20261117.md) |
| 2026-11-17 | Histórico | [Ponte 1.10.11 — proteção das referencias de numeração e cor](../ponte-1111-referencias-20261117.md) |
| 2026-11-17 | Histórico | [Ponte 1.10.12 — somente alterações por modelo no Corel](../ponte-1112-observacoes-20261117.md) |
| 2026-11-05 | Histórico | [Ponte 1.10.6 — limpeza pendente com arte reposta](../ponte-1106-limpezas-pendentes-20261105.md) |
| 2026-11-05 | Histórico | [Ponte 1.10.7 — limpeza de documentos com modelos adicionados](../ponte-1107-mapa-limpeza-20261105.md) |
| 2026-11-04 | Histórico | [Ponte 1.10.4 — tolerancia de recorte e memoria do backup](../ponte-1104-memoria-recorte-20261104.md) |
| 2026-11-04 | Histórico | [Ponte 1.10.5 — abertura do pedido 24707](../ponte-1105-nomes-24707-20261104.md) |
| 2026-11-04 | Histórico | [Correção da conferência de PDF Corel — 04/11/2026](../ponte-recorte-1103-20261104.md) |
| 2026-11-03 | Histórico | [Correção local da ponte — margens da cor — 03/11/2026](../corel-margens-24596-20261103.md) |
| 2026-11-03 | Histórico | [Inclusao de modelos no CDR salvo — 03/11/2026](../corel-modelos-novos-24617-20261103.md) |
| 2026-11-01 | Histórico | [Anexos do Pedido → CorelDRAW — candidata Ponte 1.10.0](../corel-anexos-20261101.md) |
| 2026-10-31 | Histórico | [Abertura automática e troca de PDF — 31/10/2026](../abertura-origem-20261031.md) |
| 2026-10-31 | Histórico | [CorelDRAW — fontes na importação de PDF — entrega 1.9.1](../corel-fontes-pdf-191-20261031.md) |
| 2026-10-31 | Histórico | [Entrega CorelDRAW / Ponte 1.9.0 — 31/10/2026](../entrega-corel-190-20261031.md) |
| 2026-10-31 | Histórico | [Exclusão da arte e CDR — correção local](../exclusao-arte-cdr-20261031.md) |
| 2026-10-31 | Histórico | [Biblioteca interna de fontes CorelDRAW — 31/10/2026](../fontes-corel-20261031.md) |
| 2026-10-31 | Histórico | [Destaque das anotações de alteração](../observacoes-alteracao-20261031.md) |
| 2026-10-30 | Histórico | [Cor de referência no CorelDRAW](../coreldraw-camada-cor-20261030.md) |
| 2026-10-30 | Histórico | [CorelDRAW em produção — 30/10/2026](../coreldraw-producao-20261030.md) |
| 2026-10-30 | Histórico | [Gabaritos por produto — entrega 1.8.0](../gabaritos-corel-20261030.md) |
| 2026-10-30 | Histórico | [Ponte 1.7.3 — dimensões de páginas importadas](../ponte-coreldraw-173-20261030.md) |
| 2026-10-30 | Histórico | [Ponte 1.7.4 — salvamento compatível entre estacoes](../ponte-coreldraw-174-20261030.md) |
| 2026-10-30 | Histórico | [Entrega consolidada — Ponte 1.7.5](../ponte-coreldraw-175-20261030.md) |
| 2026-10-30 | Histórico | [Ponte 1.7.8 — consulta das observações](../ponte-observacoes-178-20261030.md) |
| 2026-10-30 | Histórico | [Ponte 1.7.9 — posicao e destaque das observações](../ponte-observacoes-179-20261030.md) |
| 2026-10-29 | Histórico | [Ponte 1.6.6 - atualização direta autorizada](../ponte-direta-166-20261029.md) |
| 2026-10-29 | Histórico | [Distribuição da Ponte pelo Google Drive](../ponte-download-drive-20261029.md) |
| 2026-10-29 | Histórico | [Ponte 1.6.8 — exportação sem reconversao corretiva](../ponte-exportacao-nativa-168-20261029.md) |
| 2026-10-29 | Histórico | [TraceDraw para designers — entrega da interface](../tracedraw-designers-publico-20261029.md) |
