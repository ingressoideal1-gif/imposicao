# Piloto: conferencia por revisao do pedido

## 15/12/2026 · Fotos compartilhadas na abertura do NewProd 1.4.31

Versão baseada na 1.4.30 (`195b194b`). No pedido 26626 havia
13 modelos listados e 12 pacotes a preparar. A estação consultou 113 imagens
12 vezes cada entre 16h23min11s e 16h25min18s. As 1.356 respostas HTTP 304
indicaram que as cópias continuavam válidas. Ao final, a revisão do pedido
havia mudado e o agente recusou a abertura.

Quando vários modelos precisam de preparação, o agente agrupa pela URL exata
os recursos auxiliares sem versão que se repetem. Valida empresa, aprovação e
origem antes da consulta. Confere até quatro URLs em paralelo e usa o resultado
somente nessa abertura, em cada posição indicada pelo modelo. O agente preserva
os vínculos do banco, a conferência SHA-256, o limite de 300 MiB por modelo e
a confirmação final da revisão. Se a foto falhar ou a revisão mudar, a abertura
continua bloqueada. Uma revisão posterior exige nova conferência.

No ensaio sintético com 12 modelos e 113 fotos, uma mudança de revisão passou
de 1.356 consultas de imagem para 113. Com 80 ms de espera simulada por
consulta condicional, a abertura passou de 37,52 s para 6,92 s. Com revisão
idêntica, os 12 pacotes foram reutilizados sem consultar as fotos. Esses tempos
medem o agente local com HTTP simulado. Outro ensaio separou as fotos em
grupos de 66, 39 e 8, verificou os hashes de cada modelo e confirmou a recusa
de um arquivo corrompido do mesmo tamanho.
Os testes de regressão estão em [test_abertura_persistida.py](../tests/test_abertura_persistida.py).

Conferir o commit da tag, os manifestos oficial e legado, o SHA-256 do MSI
e a versão em execução em cada estação. No aceite operacional, conferir
uma abertura com revisão alterada, a reabertura sem mudança e as fotos na
prévia dos modelos vinculados. Comparar os eventos de resposta por arquivo
e medir do clique até a liberação do painel. Para reverter após distribuição,
publicar a lógica anterior com versão superior, preservando o cache e a fila.

## Histórico de 05/10/2026

Data: 05/10/2026. Escopo autorizado: alterar e instalar o fluxo de verificacao
do Piloto, preservando o NewProd padrao e os dados comerciais.

## Diagnostico e decisao

A abertura anterior lista modelos e, para cada modelo, consulta a nuvem antes
e depois da preparacao. A Edge repete consultas de proposta, produto e banco.
A antecipacao e a consulta local tambem recalculam hashes de arquivos completos.
Quatro workers reduzem espera, mas nao eliminam essas repeticoes.

A .27 usa uma RPC somente de leitura que calcula uma revisao a partir de um
snapshot consistente do pedido. Nao ha coluna de controle comercial nem
triggers nas tabelas do ERP. A revisao e calculada na consulta; nao e um contador
persistente. Assim, alteracoes de qualquer consumidor do banco entram na
conferencia sem depender de esse consumidor avisar o Piloto.

O snapshot inclui modelos completos, bancos das numeracoes, bancos proprios do
pedido e seus vinculos, produto efetivo,
status da proposta, prazos e metadados de objetos do Storage usados nas fontes.
Leitura de Storage e somente de metadados; nenhuma tabela desse schema e alterada.
O digest do modelo/banco continua integral e compativel com a forma bruta do
frontend; METADATA so e normalizado na copia usada pela tela.

## Fluxo e garantias

1. Toda abertura consulta a revisao autenticada do pedido.
2. Revisao igual retorna apenas um recibo compacto. O cache da estacao fornece
   os modelos e referencias de pacotes ja conferidos.
3. Mudanca retorna o catalogo atual do pedido. Copias de modelos cujos digest,
   fontes e versoes dos objetos nao mudaram sao reutilizadas.
4. Modelos afetados ou arquivos ausentes sao preparados com ate quatro workers.
   A revisao e consultada novamente ao terminar. Mudanca durante download bloqueia.
5. Existencia/tamanho sao suficientes para decidir reutilizacao na abertura.
A leitura usada pelo painel e pelo motor obrigatoriamente confere os bytes
   com SHA-256, impedindo geracao com arquivo local corrompido.

Quando a revisao muda, a marca de banco ja carregado e invalidada no Piloto.
A montagem seguinte usa a carga existente do pedido para trazer os bancos
atuais; trocar modelos depois dessa carga continua aproveitando o mesmo banco.

URLs sem objeto/versao/ETag verificavel mantem a revalidacao HTTP. Objetos
versionados sao comparados com o ETag do Storage; um download com versao
divergente ou cache remoto antigo e recusado. Um validador forte anterior que
coincide com o atual permite reaproveitar bytes locais integralmente conferidos.
Num arquivo substituido na mesma URL, version/metadados mudam a revisao.

Nao foi introduzida tolerancia de alguns minutos, dispensa de autorizacao,
alteracao de quantidades/NI/NF/TICKET ou liberacao offline. Os modos sincrono e
streaming continuam usando as mesmas referencias imutaveis de pacote.

## Instalacao, validacao e recuperacao

A RPC e exclusiva de service_role; anon e authenticated nao podem chama-la.
A Edge exige a identidade da estacao, vinculo de empresa e permissoes existentes.
Endpoint antigo e descoberta autonoma permanecem compativeis. Um servidor sem
a RPC nova recusa a nova conferencia; nao libera usando cache desatualizado.

Regressoes sinteticas cobrem revisao igual com uma consulta/zero downloads,
persistencia apos reinicio, alteracao seletiva, mesma URL, corrida, ETag
divergente, ausencia/corrupcao local, recurso sem versao e recibo invalido.
O SQL foi ensaiado em PostgreSQL local com tabelas e dados exclusivamente
sinteticos. Evidencias autenticadas da estacao e medidas ficam em pasta privada.

Entrega exige testes dos dois canais, checks GitHub, publicacao da Edge e da RPC,
backup cifrado e instalacao do pacote independente .27. A instalacao padrao nao
deve ser reiniciada nem receber esses arquivos.

Rollback: aguardar o Piloto ocioso, pausar coleta e restaurar o manifesto do
pacote .26 pelo inicializador exclusivo. As duas funcoes novas de leitura
podem permanecer sem consumidores; nenhuma restauracao comercial e necessaria.
O endpoint anterior da Edge permanece disponivel. Preservar dados, diario e spool.

Avisos Realtime e pre-copia independente de jobs antigos no spool sao melhorias
separadas. Esta entrega reduz o trabalho no clique; a primeira copia de um
arquivo ausente continua dependendo da rede. Aceite visual e impressao fisica
permanecem separados dos ensaios automatizados.
