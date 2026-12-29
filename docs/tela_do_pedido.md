# A tela do Pedido

## Retorno de Corrigir Arte no NewProd · 29/12/2026

Candidata local 1.4.35 sobre a versão 1.4.34 (`ccfabe4f`). A lista de produção e a fila aberta conferem os modelos em correção a cada 60 segundos. A fila também confere ao entrar na tela. O retorno exige o mesmo pedido e modelo, arte aprovada, impressão em Aguardando e arquivos de frente e verso com as mesmas referências. Ao trocar uma referência, reabra e confira a arte. A comparação de URLs não verifica o conteúdo do arquivo.

A estação conserva em memória a confirmação do retorno para impedir que um recibo antigo de Corrigir Arte prevaleça ao reabrir. Uma confirmação de impressão ou uma correção mais recente mantém a proteção. A conferência não grava no banco, não troca os PDFs e não recria os controles da fila.

As simulações de reabertura, atraso, erro de leitura e recibos locais estão em `tests/lista_arte_atualizacao_harness.js`. A simulação de retorno individual e em lote usa as funções de validação do PDF em `tests/retorno_producao_status_harness.js`. Os contratos de painel distinguem o canal oficial dos legados. No Linux, os testes dirigidos passaram com 65 aprovações e um caso pulado em cada canal.

Ainda faltam bateria completa no Windows, compilação e auditoria do EXE e MSI, publicação e aceite. Verifique a versão pública antes de reservar 1.4.35. Preserve a distribuição vigente e a ociosidade das estações. Após instalar, confira a versão em execução na porta 9001, o retorno do modelo na fila aberta e após reabrir, a preservação das configurações e a trava de modelos impressos. Até a publicação, mantenha a 1.4.34. Depois dela, uma reversão exige pacote validado com número superior.

Referência da tela onde o operador escolhe o modelo, confere a prévia e manda
imprimir. Reformada em 28 e 29 de agosto de 2026, da **v764 à v769**.

A tela viva é **[`frontend/index.html`](../frontend/index.html)** com
**[`frontend/pedido.js`](../frontend/pedido.js)**. O `frontend/producao.html`
guarda uma cópia antiga da mesma tela e **não é a página que está no ar** — mexer
nele não muda nada para o operador. Quem for conferir alguma coisa, confira no
`index.html`.

---

## Prévia no NewProd em 17/12/2026

O NewProd 1.4.32 usa a base oficial 1.4.31. Ao abrir um modelo,
a janela mostra **Amostra**, a primeira peça ocupada da folha selecionada.
O painel usa a arte de produção, a face e a numeração daquela posição.
**Visualizar montagem** mostra a folha inteira e **Voltar à amostra**
retorna à peça. Trocar de modelo volta à amostra. A opção **Cor e layout**
mantém a antiga função da caixa AMOSTRA e só afeta o que se vê na tela.

A combinação de artes, as capas, as contracapas e o Refazer continuam com
a folha completa. Os dois modos calculam a mesma distribuição, os totais
e os limites de Refazer. É possível gerar ou imprimir a partir da amostra.
A troca de visualização dispensa uma nova leitura da arte.

A cada seleção, o agente continua conferindo e lendo o arquivo. A janela
encerra os documentos anteriores de frente e verso e reutiliza o processo
de leitura da frente (PDFWorker) na mesma revisão do pedido. Ao fechar,
libera o leitor depois da última tarefa. A primeira página já desenhada
pode ser reaproveitada quando coincidem pedido, revisão e SHA-256 da arte.
O limite é de 32 imagens e 32 MiB de pixels, com descarte das menos usadas
recentemente. O clique direto na mesma fila move a janela e o destaque.
Edições e trocas de pedido mantêm a preparação da fila.

O teste [em Chromium](../tests/previa_modelos_browser_harness.js) usa dados
sintéticos por padrão. Execute `node tests/previa_modelos_browser_harness.js`
com Puppeteer disponível. Ele verifica a permanência da linha, a alternância
dos dois modos, a numeração de exemplo, as quantidades, os limites do Refazer,
a mudança de revisão, seleções concorrentes e o fechamento durante a carga.

Na conferência da O.S. 26506 em memória, os dois modos passaram nos 70 modelos
com 30 PDFs reais e 40 reaproveitamentos. A montagem de uma coluna e sete
linhas, com blocos de 50, alocou 32.500 células ao todo. A releitura confirmou
os vínculos e parâmetros. A mediana da seleção até o desenho da amostra foi
de 138,25 ms com um leitor novo por modelo e de 23,70 ms com um leitor por
janela. Na segunda execução, o redesenho levou 2,35 ms para a amostra e
2,40 ms para a montagem. O ganho principal veio do reaproveitamento do leitor.
A entrega local dos arquivos foi simulada. O teste não mede rede, impressão,
QR ou todos os campos variáveis reais.

Para o aceite, repetir a sequência em uma estação afetada. Conferir a arte
e o primeiro número, alternar as visualizações e medir do clique até a peça
visível. A versão em execução precisa ser confirmada em cada estação.
O pacote e os manifestos oficiais comprovam a distribuição. O aceite depende
da conferência na estação. Para reverter, publicar a fonte anterior sob versão
superior pelo fluxo oficial e conferir a adoção. A mudança dispensa migração
e recuperação do banco.

## Mescla vetorial na impressão de Braceletes em 17/12/2026

NewProd 1.4.34, mudança em [engine.py](../engine.py) sobre o NewProd oficial
1.4.33 (`2c64a138`). A opção [Mesclar com a arte](pdf-mesclar-com-arte-2026-09-28.md)
continua marcada no gabarito. O operador mantém o fluxo habitual.
A prévia Amostra e o botão Visualizar montagem funcionam separadamente
da preparação do PDF de impressão.

O motor identifica cada PDF de Mescla pelo SHA-256 dos bytes, depois da
verificação do recurso. A pré-validação e as peças do mesmo trabalho
reutilizam o documento vetorial aberto, inclusive em lotes distintos.
Posição, giro, opacidade e ordem de desenho continuam sendo aplicados por
elemento. A arte comum e os PDFs sem Mescla seguem independentes. Ao sair
do processamento por conclusão, erro ou cancelamento recebido pelo motor,
os documentos são fechados e as referências liberadas.

### Medição local

A O.S. 26506 forneceu os dois gabaritos e uma arte de cada tipo.
Os dados variáveis do banco e os QR foram simulados. A comparação usou
a mesma geometria e os mesmos recursos em memória em ambas as versões.
Os tempos incluem a preparação e a gravação do PDF em memória. A leitura
pela rede, a gravação na pasta observada e a impressora ficaram fora do ensaio.

| Cenário | Aberturas da Mescla | Geração na 1.4.33 | Geração com reaproveitamento |
|---|---:|---:|---:|
| Camarote 1013155, 50 peças em 8 folhas | 51 → 1 | 9,24 s | 1,22 s |
| Sequencial, 70 peças em 10 folhas | 71 → 1 | 13,23 s | 1,29 s |

Em 350 peças sequenciais, o motor reutilizou uma única origem nos cinco
arquivos de dez folhas. A primeira entrega ficou pronta em 1,32 s e o
conjunto em 6,00 s. São medições pontuais, sujeitas à carga da estação.
A comparação RGB coincidiu nas oito folhas de Camarote a 150 dpi e nas
duas primeiras sequenciais a 300 dpi.
Em uma segunda execução, as 18 folhas coincidiram pixel a pixel em CMYK
a 300 dpi. A comparação também conferiu o texto extraído e os hashes das
imagens incorporadas, incluindo os QR de teste. A validação física de
cores e leitura dos códigos depende do equipamento.

Os 217 testes específicos passaram, incluindo cancelamento, falha na
pré-validação, isolamento dos documentos por trabalho, QR, Camarote,
opacidade e blocos. O ensaio de Camarote no navegador passou a carregar
as funções atuais de espaço do texto, ausentes no teste da 1.4.33.
Em verificação adicional, duas asserções de código-fonte em
`tests/test_gabarito_elemento_pdf.py` falharam igualmente na base e na
cópia local. O exportador web já separava os PDFs com e sem Mescla
em dois laços e ajustava a página em `adicionarArteOriginalAoPdf`.
O exportador e esses dois testes permaneceram inalterados.

### Processamento na impressora e aceite

A camada da numeração tem 26.450 segmentos vetoriais. O documento de saída
já tinha um único grupo de transparência compartilhado na amostra. O ganho
medido ocorre na geração. Em ensaio separado no MuPDF, isolar o grupo de
transparência acelerou a renderização mas mudou pixels. A conversão da
camada para imagem também alterou cores. Ambas as alternativas foram
descartadas. A Mescla continua vetorial em Multiply.

Para o aceite em estação, registrar a versão, o modo de entrega e os horários
do clique, do primeiro PDF na Hot Folder, da importação pelo RIP e da
primeira folha. Comparar trabalhos equivalentes na mesma fila, mídia,
perfil de cor e resolução. Conferir quantidade, ordem dos blocos, leitura
dos QR, numeração e cor. A ausência do arquivo na pasta não comprova impressão.

A preparação da versão 1.4.34 foi validada nos canais oficial, produção
e Piloto. A publicação exige conferir os dois manifestos e baixar o MSI
com hash e tamanho iguais aos do pacote auditado. O aceite na estação
e a impressão física são conferências separadas. Para recuperar a
geração anterior, usar a implementação de `engine.py` da base 1.4.33,
preservar as alterações posteriores e repetir os testes. Caso já distribuída,
publicar a correção pelo canal oficial com versão superior. A mudança
dispensa migração e alterações nos gabaritos.

## 1. A janela de visualização abre abaixo do modelo

Antes, a janela morava num card no **fim da página**. O operador escolhia o
modelo no topo da fila e descia a tela inteira, passando por todas as caixas de
produto, para ver a prévia do que tinha acabado de escolher. O pedido do usuário
foi direto: *"os modelos após selecionados ficam distantes da janela de
visualização, a ideia era abrir a janela abaixo de cada modelo ao selecionar"* —
com a condição de **não perder nenhuma funcionalidade atual**.

Hoje ela abre numa linha-abrigo logo abaixo da linha do modelo, dentro da própria
caixa do produto.

### A janela é movida, nunca recriada

Este é o ponto que mais importa para quem for mexer aqui. Existe **uma** janela
só, `#ped-preview-card-container`, que **muda de lugar**. Ela nunca é escrita
dentro do HTML da fila.

A razão é cara de aprender e barata de respeitar. Recriar a janela custaria:

- o **canvas já pintado** — a prévia sumiria e teria de ser desenhada de novo;
- o **painel de impressão remontado**, o que significa uma ida nova ao agente
  local para ler as capacidades da impressora;
- **bandeja, papel e número de cópias** voltando ao padrão, jogando fora o que o
  operador tinha escolhido;
- todos os **ouvintes de evento** pendurados nos controles.

Mover custa **3,4 ms** e não cresce com o tamanho do pedido.

As três funções que sustentam isso:

| Função | O que faz |
|---|---|
| `janelaDeVisualizacao()` | devolve o elemento único |
| `recolherJanelaParaCasa()` | devolve a janela ao `#ped-preview-home` e apaga a linha-abrigo |
| `moverJanelaParaModelo(itemId)` | insere um `<tr>` de abrigo logo depois da linha do modelo e leva a janela para dentro dele |

O `renderPedOSQueue()` **recolhe antes** de reescrever o `innerHTML` do wrapper e
**move depois** de aplicar os filtros. Sem o recolhimento, a janela seria
destruída junto com o HTML antigo — e voltaríamos a pagar tudo que está na lista
acima.

O harness `tests/janela_do_modelo_harness.js` roda num Chrome de verdade e trava
justamente isso: pinta o canvas, escolhe uma bandeja, redesenha a fila e confere
que o canvas continua pintado e a bandeja continua escolhida.

### O clique virou interruptor

A tela **abre sem nenhum modelo selecionado**. Clicar num modelo abre a janela
dele; clicar de novo no mesmo modelo fecha e desseleciona. Antes sempre havia um
modelo carregado, e não existia estado neutro.

Três regras vieram junto, todas por causa do lugar novo da janela:

- **A prévia se apaga no instante do clique** (`limparPreviaEnquantoCarrega()`) e
  informa que o modelo está carregando. Assim a arte anterior desaparece
  antes que o cabeçalho passe a identificar o novo modelo.
- **Modelo escondido pelo filtro fecha a janela.** É a mesma razão que já o
  tirava da marcação: o que sumiu da tela não pode continuar mandando na
  impressão.
- **Vir pelo menu devolve a tela ao estado inicial** — nenhum modelo aberto,
  nenhuma liberação de senha de pé.

### A janela em três colunas

- **Cabeçalho** (`.ped-janela-cabecalho`): de que modelo é esta janela, e o selo
  da imposição — *"📄 20 folha(s) · 200 itens · a folha fecha certo, sem sobra"*.
- **A coluna esquerda** (`.ped-janela-esquerda`) reúne a troca entre amostra e
  montagem, Folha, Set, Parte, Face, Cor e layout e as
  **Opções do modelo** (modo de impressão sequencial/blocado, imprimir o número
  do modelo em cada item).
- **Centro** (`.ped-janela-centro`): a prévia, com a largura inteira.
- **Direita** (`.ped-janela-direita`): cinco grupos que abrem e fecham, nesta
  ordem — Imprimir e PDF, **Hot Folder**, Configuração de Impressão,
  Gerenciamento de Cores, Refazer Folhas.

**Um** par de Gerar PDF / Imprimir, não dois. O par próprio do Refazer saiu; com
o Refazer ligado, o par único passa a valer para a faixa escolhida. Isso obrigou
a escrever uma exceção que antes se resolvia sozinha: modelo já impresso perde o
botão Imprimir, mas **com o Refazer ligado ele volta** — reimprimir uma faixa só
faz sentido depois que a tiragem já saiu.

No Refazer Folhas, o **Set** é o que a prévia mostra e o que o nome do arquivo
diz: na montagem estrita, cada camada de um set é um set para o operador
(`_set1_01`, `_set1_02`, `_set1_03` são os Sets 1, 2 e 3), e **De/Até** contam
folhas dentro dele. O motor conta do mesmo jeito desde 02/09/2026 — antes ele
tratava as três camadas como um set só, e "Set 3, folha 10" não existia.

O selo da sobra e as Opções do modelo ficavam no **topo da página**, longe do
modelo de que falavam; foram para dentro da janela por pedido do usuário. As seis
fichas de sumário que havia no topo (Formato, Grade, Total de Itens, Folhas
Estimadas, Células vazias, Saída) saíram: o selo diz numa frase o que elas diziam
em seis.

Duas coisas **voltaram a aparecer** na reforma; estavam no código e ninguém via,
escondidas dentro do bloco do formulário antigo: o **Sumário** e o botão
**Cancelar Impressão**.

> ⚠️ O `#ped-summary` continua existindo dentro do bloco escondido do
> `index.html`, com um comentário explicando por quê: a `updatePedSummary()`
> escreve nele sem conferir se ele existe. Apagar o elemento quebra a tela.

---

## 2. A fila dos modelos

### Uma escala só

A fila tinha sido desenhada contando com um `zoom: 0.8` na `#view-pedido`. Quando
o zoom saiu (porque encolhia 20% uma fonte feita grande de propósito para leitura
em pé, na frente da impressora), a fila passou a desenhar 25% maior do que sempre
tinha sido — enquanto a janela de visualização, que usa os tamanhos do
aplicativo, já estava certa.

O usuário descreveu a distorção com precisão cirúrgica: *"ao entrar na tela do
pedido ela é melhor representada quando visualizada em 80%, e ao clicar no modelo
ele fica melhor representado em 100%"*. Cada medida da fila foi multiplicada por
0,8 e o `zoom` ficou em `1`.

> **Regra geral deste projeto:** tirar um zoom de tela exige reescalar junto tudo
> o que estava dentro dele. Senão a tela fica com duas escalas convivendo.

### A largura foi repartida

| Campo | Antes | Depois |
|---|---|---|
| Qtd, N. inicial, N. final, Bloco | 110 px | **72 px** |
| Cor | 190 px | **124 px** |
| **Nome do modelo** | 150 px | **380 px** |

Os campos numéricos e o de cor foram a 65% da largura que tinham; os ~230 px
liberados foram para o nome do modelo, que é por onde o operador reconhece a
peça na bancada.

### Cada modelo é um quadro

```css
tr.fila-linha         { outline: 1px solid #918f8c; border-radius: 10px; }
tr.fila-linha.marcada { outline: 2pt solid #920fc3; background: #2c1669 !important; }
tr.fila-linha.aberta  { outline: 2pt solid #920fc3; background: #2c1669 !important; }
```

Cantos arredondados, 10 pt de respiro entre uma linha e outra
(`border-spacing: 0 10pt`), e as cores do modelo selecionado escolhidas pelo
usuário: fundo `#2c1669`, fio `#920fc3`.

O arredondamento mora nas **células das pontas**, não no `<tr>`: com
`border-collapse: separate`, o `<tr>` sozinho não arredonda as extremidades.

> O bloco de CSS desta tela fica **acima** do bloco do PAINEL DO ACABAMENTO no
> `style.css`. Um teste lê do marcador do Acabamento até o fim do arquivo para
> garantir que a paleta dele não vaza para o Painel de Produção; escrever depois
> daquele marcador quebra o teste.

### Os rótulos viraram cabeçalho

Cada linha carregava os próprios rótulos — QTD, NI, NF, Bloco, COR, Núm., Verso e
Status escritos dentro de cada célula. Oito rótulos × N linhas empurravam a
largura para ~2.130 px, e era isso que obrigava o `zoom: 0.8`.

Em grupos com **Camarote e modelos comuns**, cada linha mostra os rótulos
acima dos valores. Os campos de 82 px exibem Q_CAM, L_CAM, C_INI e Bloco
para Camarote e QTD, NI, NF e Bloco para os demais modelos. Grupos de um
único tipo mantêm o cabeçalho e as colunas numéricas de 72 px.

Em 17/12/2026, a consulta da O.S. 26506 confirmou os valores do modelo
1013155. Os rótulos laterais ocupavam toda a área de alguns números.
A correção para a web e o NewProd 1.4.33 preserva os valores, os eventos e a trava de edição.
O teste em Chromium reproduziu o corte e conferiu os oito campos em filas
de 1280, 1500 e 1920 px. Após a publicação, conferir no modelo de referência
Q_CAM 1, L_CAM 50, C_INI 1 e Bloco 50. Se for preciso reverter a mudança
visual, preservar os dados do pedido e seguir a recuperação da versão descrita
na seção de publicação.

O resumo do produto passou a dizer **três** números — *Total, Impressas, Faltam* —
no centro da linha. O nome da tinta no seletor de Cor calcula texto claro ou
escuro pela luminância (`textoLegivelSobre`), em vez de preto fixo: em tinta
escura o nome sumia dentro da própria caixa.

---

## 3. Os seletores só se enchem quando alguém os abre

Os seletores de **Cor** e **Numeração** nasciam com a lista inteira: 124 opções
por linha, quase três quartos de todos os elementos da tela, para o operador ver
uma linha de cada vez.

Hoje nascem com **a opção escolhida** e se enchem no gesto de abrir
(`encherSeletorDaFila`, `encherSeletoresDaLinha`).

Medido num Chrome de verdade, com a `renderPedOSQueue` real dos dois lados, no
pedido 21202 (52 modelos — o maior real):

| máquina | antes | depois | ganho |
|---|---|---|---|
| esta estação | 179,5 ms | 43,7 ms | 4,1× |
| 2× mais lenta | 396,7 ms | 100,8 ms | 3,9× |
| 4× mais lenta | 934 ms | 212,1 ms | 4,4× |
| elementos na tela | 8.932 | 2.033 | |

Isso importa porque a fila se redesenha a cada clique num modelo — e o clique
acabou de virar um interruptor que o operador usa mais vezes que antes.

### A rede de segurança que desfazia a própria economia

A primeira versão tinha uma rede: 1,5 s depois de cada redesenho, encher **todos**
os seletores que ninguém tinha aberto, porque cada estação da gráfica usa um
navegador diferente e eu não queria depender de um evento só.

O usuário trouxe um INP do navegador — *"Event handlers on this element blocked
UI updates for 368,6ms"* — e a medição mostrou que a rede era o culpado:

| | com a rede | sem ela |
|---|---|---|
| encher tudo em lote | **121 ms** de interface travada | não acontece |
| redesenho seguinte | **158 ms** (fila de volta a 8.533 elementos) | **44 ms** |

Ela devolvia a fila ao tamanho de antes, e o clique seguinte pagava a demolição
daqueles elementos. Saiu. No lugar ficaram cinco gatilhos que cobrem teclado,
toque e qualquer navegador, sem lote nenhum:

- **passar o mouse pela linha** prepara os dois seletores dela (~2 ms);
- no próprio seletor: `mousedown`, `focus`, `keydown`, `touchstart`.

---

## 4. O Hot Folder

A Epson SureColor F9470H não recebe trabalho pela fila do Windows: quem a conduz
é o RIP Epson Edge Print, que **observa uma pasta**, importa o PDF que aparece
ali e aplica a ele o preset daquela pasta. Escolhido um hot folder, o material
imposto é gravado na pasta em vez de ir para a impressora.

> Pedido do usuário em 29/08/2026: *"vamos tirar as opções de Hot Folder de
> dentro das configurações de impressão, será um botão à parte, ao clicar e
> selecionar ele já estará ativo e vai mostrar abaixo do botão ícones de pastas
> coloridas e com nomes das pastas, selecioná-las escolhe o hot folder"*.

### Grupo próprio, e antes da Configuração de Impressão

Ele decide **para onde** o material vai, e o resto daquele grupo só faz sentido
depois dessa escolha: com hot folder ligado, bandeja, papel, frente/verso, cor e
cópias vêm do preset da pasta no RIP, e o painel do driver fica inerte.

**Impressão Reversa e Folha a Folha continuam valendo** — elas são aplicadas ao
PDF pelo navegador antes do envio, e por isso o `#ped-print-modes-box` fica de
fora da desabilitação, de propósito.

### Escolher a pasta É ativar

Não existe mais caixa de "ativar". Antes eram **dois** estados guardados
separados — uma caixa e um caminho — e eles podiam discordar: caixa marcada sem
pasta atravessava a tela inteira e só era barrada no botão Imprimir. Agora:

| Gesto | O que acontece |
|---|---|
| clicar num ladrilho | aquela pasta passa a ser o destino, **na hora** |
| clicar no ladrilho já escolhido | desliga, e a impressora volta a valer |
| clicar em outro ladrilho | troca a escolha (nunca duas ativas) |

O botão do grupo carrega um **selo com o nome da pasta** enquanto está ativo —
o estado não se esconde ao fechar o grupo, mesma regra do Gerenciamento de Cores.

### Os ladrilhos

A lista de pastas autorizadas **sempre existiu** na estação, no `hot_folders.json`
— mas era invisível. Cada trabalho recomeçava do seletor nativo do Windows, e o
operador tinha de reencontrar no disco uma pasta que a máquina já conhecia.

Cada ladrilho traz:

- **o ícone de pasta**, colorido;
- **o nome**, que é o último trecho do caminho (`C:\RIP\Epson\Sublimação 160g` →
  *Sublimação 160g*). O caminho inteiro não caberia nos 342 px da coluna, e fica
  na dica do ladrilho;
- **um ✕**, que aparece ao passar o mouse e tira a pasta da lista.

**A cor é derivada do caminho**, não escolhida: um hash do próprio caminho
escolhe entre 12 matizes espaçadas de 30°. Cor guardada seria mais um campo para
alguém preencher, mais uma tela para editá-lo, e um valor a menos que a estação
responde sozinha. Derivada, a mesma pasta tem sempre a mesma cor — hoje, amanhã e
na estação do lado —, e é isso que faz o operador reconhecer o ladrilho sem ler.
O hash usa o caminho em minúsculas, porque no Windows o mesmo caminho aparece
escrito de vários jeitos.

> ⚠️ **O ícone é SVG, e não emoji — de propósito.** A primeira versão usava 📁.
> O emoji vem colorido pela fonte do sistema, **ignora `color` e ignora
> `filter`**: as pastas sairiam todas do mesmo amarelo, e "ícones coloridos"
> viraria "ícones iguais", sem erro nenhum na tela. O SVG pinta com
> `fill="currentColor"`, então a cor do ladrilho chega ao desenho. O harness
> confere a **cor do pixel que o Chrome pintou**, e não a existência da regra
> de CSS — foi assim que o erro apareceu.

Dois ladrilhos especiais:

- **Pasta que a estação não acha** aparece tracejada, em vermelho, com o nome
  riscado (`.hf-sumiu`). Se ela só falhasse na hora do envio, o operador
  descobriria com o material pronto e a impressora parada.
- **`＋ Adicionar pasta…`** abre o seletor nativo pela estação. Sem ele, pasta
  nova nunca entraria.

A altura do ladrilho é **fixa**: o ícone de adicionar é menor que o de pasta, e
nome de uma linha é mais baixo que o de duas. Deixados ao natural, os ladrilhos
ficariam desencontrados e a grade pareceria quebrada.

### A saída quando o agente não responde

O seletor nativo depende do agente local, e a lista também. Estação com o agente
parado, ou painel servido pela nuvem: os ladrilhos nascem vazios. Por isso existe
o campo **"ou cole o caminho da pasta…"** — sem ele a tela seria uma trava sem
saída. O caminho colado passa pela mesma validação (`/api/hotfolder/validar`):
só pasta que existe e aceita escrita entra na lista.

### O que o agente responde

| Rota | Para quê |
|---|---|
| `GET /api/hotfolder/listar` | as pastas registradas, com `nome` e `existe` |
| `POST /api/hotfolder/escolher` | abre o seletor nativo **na estação** e registra |
| `POST /api/hotfolder/validar` | valida um caminho colado e registra |
| `POST /api/hotfolder/esquecer` | tira da lista (nada é apagado do disco) |
| `POST /api/hotfolder/drop` | grava o PDF — **exige** que a pasta esteja registrada |
| `POST /api/hotfolder/conferir` | o RIP consumiu o arquivo? |

> ⚠️ **A listagem tem prazo, e o prazo tem uma armadilha.** `os.path.isdir` num
> caminho de rede cujo servidor não responde **não devolve `false` — ele trava**,
> até o timeout do SMB: 26,64 s medidos. Essa rota é esperada ao abrir o modelo.
> As pastas são conferidas em paralelo com prazo **total** de 1,5 s, e quem não
> responde volta como `existe: null` — *"não sei"*, que a tela não marca como
> quebrada.
>
> O prazo sozinho não bastava: com o pool num `with`, o `__exit__` chama
> `shutdown(wait=True)` e espera **todas** as threads, inclusive a travada — a
> resposta continuava saindo 26 s depois. Sem o `with`, com
> `shutdown(wait=False)`: **1,52 s**.

> ⚠️ **O nome da pasta é calculado nos dois lados, e eles têm de concordar.** O
> agente responde `nome` para as pastas da lista; o `_nomeDaPasta` do frontend
> responde pela pasta gravada num produto que a estação não lista. Numa **raiz de
> compartilhamento** (`\\servidor\travada`) o Windows trata o caminho inteiro
> como raiz e `os.path.basename` devolve `''` — o agente dizia o caminho completo
> e a tela dizia *travada*. O agente passou a espelhar a regra do frontend:
> separar por barra e pegar o último trecho não vazio.

> ⚠️ **O `hot_folders.json` é uma autorização, não um histórico.** Ele existe
> porque gravar num caminho qualquer é uma primitiva de escrita em disco, e o
> agente aceita requisição de origem externa por CORS. Sem a lista, uma página
> aberta no navegador do operador poderia gravar arquivos na estação. Mostrar a
> lista na tela **não afrouxou nada**: o `/drop` continua exigindo o registro, e
> o registro continua saindo só do seletor nativo ou da validação explícita.

### O que o envio lê

O caminho da impressão está aprovado e rodando na gráfica, e não mudou. As duas
funções que ele consulta continuam com o mesmo nome e o mesmo contrato:

| Função | Devolve |
|---|---|
| `_hotFolderPath()` | o caminho escolhido, ou `''` |
| `_hotFolderAtivo()` | se há caminho escolhido |

O `#ped-hotfolder-path` continua sendo o campo que as duas leem — agora
escondido. Trocá-lo por uma variável obrigaria a mexer nos quatro pontos do
envio, e é o material da gráfica que paga um engano ali.

---

## 5. A trava da gerência

> Pedido do usuário, textual: *"os imputs, drops, cores, etc... da linha do modelo
> só podem ser alteradas mediante apresentação da senha da gerência, mesma senha
> apresentada na divergência de peso no painel do acabamento"* — e, logo em
> seguida: *"o status da impressão continua livre"*.

### O que fica travado

Na linha do modelo, atrás da senha:

| Campo | Como é travado |
|---|---|
| Qtd, N. inicial, N. final, Bloco | `readonly data-trancado="1"` + porteiro no `mousedown`/`keydown` |
| Campos de camarote (q_cam, l_cam, c_ini) | idem |
| **Cor** e **Numeração** (seletores) | `portaDoSeletor` nos quatro eventos |
| **Verso** | porteiro |

Um **cadeado (🔒)** aparece na linha travada, com o texto que explica a regra e
abre a caixa da senha ao ser clicado — a trava tem saída visível, não é um campo
que simplesmente não responde.

### O que NÃO fica travado

- **O Status da impressão.** Marcar o que já saiu é o trabalho normal do
  operador; pedir senha para isso pararia a produção. Decisão explícita do
  usuário.
- **A caixinha de marcar para a folha combinada**, que escolhe o que imprimir e
  não altera dado nenhum do modelo.

### O alcance

Liberado um modelo, ele fica liberado **até a janela dele ser fechada**. Abrir
outro modelo, fechar a janela ou sair da tela tranca tudo de novo
(`trancarCamposDoModelo`). Estado guardado em `state.modeloLiberado`, que é o id
do único modelo liberado por vez.

### Onde a senha é conferida

**No servidor, nunca no navegador.** A `liberarCamposDoModelo()` chama
`window.conferirSenhaDeLiberacao(senha)`, que é a **mesma função do Painel do
Acabamento** — exportada de lá justamente para não existirem duas políticas de
senha no produto. Ela bate na Edge Function `senha-liberacao`.

Duas posturas herdadas do popup do Acabamento:

- **Senha errada ou rede fora:** a caixa fica aberta com o motivo e **nada é
  liberado**.
- **Sem quem conferir** (a função não carregou): também nada é liberado. Uma
  trava que se abre sozinha quando a conferência falha não é trava.

### O defeito que essa trava teve ao nascer

A trava nasceu **inerte**. Os seletores de Cor e Numeração acabaram com **dois
atributos `onmousedown`** — um do preenchimento tardio, outro da trava. O
navegador guarda o primeiro e ignora o segundo **em silêncio**: nenhum erro,
nenhum aviso, e o seletor abria normalmente com a trava supostamente de pé.

O harness pegou. A correção foi unificar os dois cuidados numa função só,
`portaDoSeletor(evento, el, itemId)` — primeiro a trava, depois a lista — porque
os dois moram no mesmo gesto.

**Lição que fica:** dois atributos de evento iguais no mesmo elemento não é um
erro que o navegador reporte. Se dois recursos precisam do mesmo gesto, eles
precisam da mesma função.

---

## 6. O box "Últimos Pedidos do Cliente"

A coluna da direita do Pedido tem um box com o histórico do cliente: cada cartão
é um pedido dele, com o número, a data e o nome do evento, e clicar num cartão
troca a tela para aquele pedido (`selecionarPedidoDoCliente`). O pedido aberto
fica marcado com o selo **ATUAL**, para haver caminho de volta.

Ele mostrava **os 6 últimos e parava ali**. Pedido do usuário em 01/09/2026, na
mesma conversa que tirou o recorte do card "Pedidos Concluídos": *"o box
'Últimos Pedidos do Cliente' deve ter todos os pedidos do cliente disponíveis
para consulta e visualização"*.

Hoje o histórico inteiro vem numa consulta só e fica na memória do box
(`state.historicoCliente[osId]`); **página e busca são recorte de desenho**. São
duas colunas por linha, e o maior cliente da casa tem 326 pedidos: cabe de
sobra, e evita uma ida ao banco a cada clique em "Próximos".

| Controle | O que faz |
|---|---|
| Campo de busca | Procura por **número do pedido** ou **nome do evento**, em todos os pedidos do cliente — não só na página aberta. Casa sem acento: `sao joao` acha `São João` |
| ← Anteriores / Próximos → | 6 por página (`ULTIMOS_PEDIDOS_POR_PAGINA`), com `N/M · X pedidos` no meio |

### Quem é "o cliente"

Pelo **número** do cliente no ERP (`id_cliente` e `id_faturado`) **e** pelo
nome, unidos. Só pelo nome erraria nos dois sentidos: `ilike '%Silva%'` traz o
pedido de outro Silva, e perde o pedido do mesmo cliente cadastrado com o nome
escrito de outro jeito. Só pelo número perderia a proposta antiga, gravada antes
de o parceiro preencher `id_cliente`. A união é o que responde "todos" sem
mentir.

> [!NOTE]
> A barra de busca é desenhada **uma vez**, e só a lista embaixo dela se
> redesenha (`desenharUltimosPedidos`). Refazer o container inteiro a cada
> página tiraria o cursor de dentro do campo no meio da digitação.

---

## 7. O que foi retirado da tela

- **Regra de Paginação** (o seletor no topo) e o **Formato do produto** — o
  usuário circulou os dois numa captura e disse: *"esses 2 drops não devem
  aparecer nesta página"*.
- **As seis fichas de sumário** do topo — substituídas pelo selo dentro da
  janela.
- **O botão "Mostrar"** de dentro do Gerenciamento de Cores: com o grupo já
  abrindo e fechando, eram dois interruptores para a mesma coisa. A trave
  continua de pé — o **estado** não se esconde com os controles, e um selo no
  botão do grupo diz que há conversão de cor ligada mesmo com o grupo fechado.
- `selectStyleDisabled`, `selectHeaderStyleDisabled`,
  `agendarRedeDosSeletores`, `encherSeletoresPendentes`,
  `alternarGerenciamentoDeCores` — código que ficou sem uso.

---

## 8. Testes que travam esta tela

| Harness (Chrome de verdade) | Verificações | O que trava |
|---|---|---|
| `tests/janela_do_modelo_harness.js` | 24 | a janela é **movida**, não recriada: canvas ainda pintado, bandeja ainda escolhida, e sobrevive ao redesenho da fila |
| `tests/janela_tres_colunas_harness.js` | 19 | desenha a janela real com o CSS real e confere o layout mais os **62 controles** que ela não pode perder |
| `tests/fila_do_pedido_harness.js` | 51 | roda a `renderPedOSQueue` de verdade com os 52 modelos, mede se a fila cabe em 100%, e confere a trava da gerência |
| `tests/hot_folder_ladrilhos_harness.js` | 48 | os ladrilhos das pastas: nome, cor derivada do caminho, clique que ativa, pasta que sumiu, e se a grade cabe na coluna |

Os arquivos `tests/test_janela_do_modelo.py`, `tests/test_janela_tres_colunas.py`,
`tests/test_fila_do_pedido.py`, `tests/test_senha_da_gerencia_no_pedido.py` e
`tests/test_hot_folder_ladrilhos.py` embrulham os harnesses no pytest e somam
asserções de código-fonte.

Todos os harnesses **extraem as funções do arquivo de verdade pelo nome**
(`extrairFuncao`), para nunca aprovarem uma cópia velha.

---

## 9. Armadilha conhecida: um dado com dois nomes

`state.pedidoAberto` (o pedido) e `activeOSItem` (o modelo aberto) são coisas
diferentes e foram confundidas uma vez. O `renderPedOSQueue()` lê
`state.pedidoAberto` — se ler `activeOSItem`, a fila some quando nenhum modelo
está aberto, que é exatamente o estado inicial da tela depois da reforma.

---

## 10. O que ficou em aberto

**Um INP de 2.105 ms num clique de `span`.** O usuário capturou no DevTools da
estação: `span click 2.105,3ms · render 52,2ms · total 2.157,9ms`. Investigação
e o que já foi descartado com medição estão em
[`docs/conferencia_pedido_21202.md`](conferencia_pedido_21202.md#5-o-inp-de-2105-ms-ainda-em-aberto).

**A divergência entre contratado e banco não é mostrada na janela.** A função
`divergenciaDeCelulasDoModelo` já existe e já está ligada em quatro lugares — mas
**todos na tela de Amostras**: o card do modelo, o bloqueio da aprovação, o
bloqueio da promoção do pedido e o relatório do botão *🔎 Conferência de dados*.

Na tela do Pedido, onde o operador manda imprimir, o selo da janela diz *"20
folha(s) · 200 itens · a folha fecha certo"* e **nunca compara com o contratado**.
Trazer a verificação para esse selo foi oferecido ao usuário e ainda não foi
decidido. O sintoma concreto que motivou a oferta está no documento acima: o
número de folhas que **muda sozinho** segundos depois de abrir o modelo, quando a
faixa contratada e o banco ligado não falam da mesma quantidade.

> Quem for fazer isso: a função só varre o banco quando a tiragem ficou **curta**,
> de propósito, porque roda a cada redesenho de card. Numa tela que redesenha 52
> linhas a cada clique, esse cuidado é obrigatório.
