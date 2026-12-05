# ⚡ Guia: Agente Local Windows (NewProd Agent)

> Este guia detalha o NewProd original, incluindo a porta 9000 e o fluxo de
> distribuição legado. Para o perfil em uso no produto oficial, consulte a
> [transição para o NewProd oficial](docs/transicao-newprod-piloto-oficial.md).

O **NewProd Agent** roda no computador da gráfica (Windows). Ele processa as imposições
pesadas de PDF localmente — poupando banda e tempo de nuvem — e envia os arquivos gerados
para as impressoras físicas configuradas.

O executável distribuído (`NewProd.exe`) é gerado a partir do **`agent_tray.py`**, que sobe
o **`app.py`** em `127.0.0.1:9000`. O `local_print_agent.py` só é usado em desenvolvimento.

---

## 🔒 Escopo de rede

O agente escuta **apenas em `127.0.0.1`**. Cada operador imprime na própria máquina, então
ele não aceita conexões da LAN.

Versões até a 1.2.3 escutavam em `0.0.0.0` e abriam a porta 9000 no firewall a cada boot.
A partir da 1.2.4 o agente **remove** essa regra automaticamente ao iniciar. Se precisar
limpar manualmente:

```powershell
netsh advfirewall firewall delete rule name="NewProd Agent"
```

---

## 🚀 Rodar em desenvolvimento

```powershell
venv\Scripts\Activate.ps1
python local_print_agent.py     # porta 9000
```

O frontend na nuvem detecta o agente em `http://127.0.0.1:9000` e direciona imposição e
impressão para a máquina local.

Em modo desenvolvimento o auto-update é ignorado (só roda no executável compilado).

---

## ⚠️ O que persiste na estação (leia antes de "corrigir" um dado)

Estes arquivos ficam **ao lado do executável**, em `%LOCALAPPDATA%\NewProd Agent\`,
e o MSI **nunca os substitui** — ele instala apenas o `NewProd.exe`:

| Arquivo | Conteúdo |
|---|---|
| `formats_db.json` | catálogo de formatos, numerações, cores **e fontes** |
| `print_configs.json` | configuração de impressão por produto, desta estação |
| `hot_folders.json` | pastas observadas por RIP que esta estação autorizou a receber PDF |
| `agent_config.json` | identidade do agente (`AGENT_ID`) |
| `fonts_cache/` | fontes baixadas do Storage |
| `perfis_icc/` | perfis ICC (`.icm`/`.icc`) das impressoras, enviados pela box "Gerenciamento de Cores" |
| `printer_icc_map.json` | mapa impressora → perfil/intento do gerenciamento de cores |

### Gerenciamento de cores (perfis .icm)

A configuração é **por impressora**, na box "Gerenciamento de Cores" da janela de
impressão. Sem perfil configurado (ou com a chave desligada) **nada muda** — a
impressão sai como sempre saiu. Com perfil ativo:

- **GDI (padrão):** o raster sRGB passa pela transformação LittleCMS
  (`PIL.ImageCms`) do perfil antes de ir ao driver;
- **Ghostscript:** a conversão é colorimétrica via flags ICC
  (`-sOutputICCProfile`, `-sColorConversionStrategy`, `-dRenderIntent`);
- **PDF RAW:** o perfil é embutido como OutputIntent e a controladora
  (Fiery/Konica/Ricoh) converte no RIP dela;
- **Hot Folder:** intocado — o RIP da Epson já gerencia pelo preset da pasta.

Além disso, todo PDF gerado pelo `engine.py` sai com **OutputIntent sRGB**
declarando o que o RGB significa. Perfil sumido ou corrompido na hora de
imprimir vira **aviso** na mensagem de retorno e o trabalho sai sem
gerenciamento — nunca bloqueia a produção. Tudo isso é código embutido no
executável (`color_profiles.py`, `PIL.ImageCms` no `agent_tray.spec`): mexeu
aqui, **o agente publica junto com o site**.

**Corrigir o arquivo no repositório não corrige o agente instalado.** Uma migração
de dado só chega à estação se for **código que roda lá** — ver
`_migrar_fontes_para_storage()` em `db.py`, chamada no `init_db()`.

Isso já causou uma regressão em produção: as fontes foram migradas para o Storage
no repositório, mas as estações continuaram com o catálogo antigo apontando para
`/fonts_local`, pasta que deixara de ser empacotada. O sintoma foi fonte errada na
tela e no PDF, sem erro visível.

---

## 🩺 Diagnóstico remoto

O heartbeat leva o estado da estação em `print_agents.printers_json`:

```json
"version": "1.2.37",
"painel": { "versao": "537", "quando": "2026-08-12T12:58:45+00:00" },
"acesso_base": "https://vwbtitjlpelrcnsytzqw.supabase.co/functions/v1/acesso-estacao",
"fontes": { "cache_arquivos": 270, "cache_mb": 142.8,
            "catalogo_total": 316, "catalogo_relativas": 0,
            "catalogo_gstatic": 0, "catalogo_storage": 316,
            "storage_alcancavel": true }
```

Desde agosto/2026 as duas versões vão **também** em colunas próprias,
`print_agents.versao` e `print_agents.painel_versao`
(`sql/alter_print_agents_versao.sql`). O campo no JSON continua porque o modal
"Qual é esta estação?" do painel o lê, e aquela tela pode estar desatualizada.

Enquanto o `ALTER TABLE` não tiver rodado, o heartbeat tenta com as colunas,
recebe a recusa, e **repete sem elas** — mandar coluna que o banco não tem faria
o PostgREST recusar o UPSERT inteiro, e a estação sumiria do painel por parar de
atualizar `last_seen`.

Não é preciso consultar isso à mão: `.\ferramentas\conferir.ps1` lista as onze
estações com versão, versão do painel e há quanto tempo cada uma falou, e
levanta ponto de atenção para as que estão atrás do repositório ou não informam
versão nenhuma. Quem monta a lista é `ferramentas/estacoes.py`, que só consulta.

Como ler:

| Sinal | Significa |
|---|---|
| `catalogo_relativas` ou `catalogo_gstatic` > 0 | a migração não rodou naquela máquina |
| `cache_arquivos` muito abaixo do catálogo | sync incompleto, ou em andamento |
| `storage_alcancavel: false` | **a rede daquela estação não alcança o Supabase** |
| `version` desatualizada | ver a seção de auto-update |
| `painel.versao` abaixo da `vNNN` publicada | a estação serve tela velha, com executável novo |
| `version` ausente numa estação que falou hoje | agente anterior a agosto/2026: nem a versão ele reporta |
| `acesso_base` fora da função `acesso-estacao` | aquela estação não publica faixa nenhuma: o endereço saiu de `ACESSO_BASE_URL`, e não há mais pilha antiga do outro lado |
| `painel.quando` parado há horas | `sincronizar_painel` está falhando — o download é tudo-ou-nada |

Para investigar na própria máquina, existe o `Diagnostico_Fontes.ps1` na raiz do
projeto — só consulta, não altera nada.

### Executável e painel são duas versões, não uma

`version` é o `NewProd.exe`; `painel.versao` é a tela que o operador vê. Eles se
atualizam por caminhos diferentes — MSI pelo manifesto, painel por download da
Vercel a cada 30 min — e **já divergiram em produção**.

Em 12/08/2026 uma estação com o agente 1.2.36, o mais novo, servia o painel da
v528: o operador marcava "Refazer Célula", a prévia não mudava e digitar as
posições não respondia, enquanto a mesma operação funcionava na máquina do
desenvolvedor. Nada no heartbeat mostrava isso — só a versão do executável
viajava, e ela estava certa. Foi essa investigação que criou o campo `painel`.

Duas regras nasceram daí, e as duas são cobradas por `tests/test_painel_estacao.py`:

- **Todo arquivo local que o HTML do painel carrega tem de estar em
  `security_config.PAINEL_ARQUIVOS`.** O que fica de fora nunca se atualiza na
  estação: o `_semear_painel` do `app.py` só o repõe quando a cópia embutida é
  mais nova, e o `sincronizar_painel` não o baixa. Foi assim que o
  `amostra-modal.js` passou a dar 404 em toda estação — ele nasceu depois do
  build — e que o `csv-editor.js` ficou três releases atrás.
- **O HTML do painel é servido com `Cache-Control: no-store`.** O `?v=NNN`
  protege os scripts, mas quem carrega esse carimbo é o `index.html`, e ele não
  tem como se invalidar. Sem o cabeçalho, o navegador da estação segura o HTML
  antigo por horas e continua pedindo os scripts da versão antiga do próprio
  cache — painel novo no disco, painel velho na tela.

Se mesmo assim uma estação parecer velha, **Ctrl+F5 no painel** resolve na hora.

---

## 🔢 Versão: quatro pontos que precisam bater

Este é o erro mais fácil de cometer. O número aparece em quatro lugares e **todos** precisam
ser atualizados juntos:

| Arquivo | O que é |
|---|---|
| `agent_version.py` | `AGENT_VERSION` — fonte única do lado Python (`app.py` e `local_print_agent.py` derivam dela) |
| `agent_installer.wxs` | `Version="X.Y.Z.0"` — o Windows usa isto para decidir se o upgrade se aplica |
| `compilar_msi.ps1` | nome do arquivo `.msi` gerado |
| `agent_tray.spec` | só se houver módulo Python novo, em `hiddenimports` |

Se o `Version` do MSI não subir, o Windows entende que já está instalado e **pula a
atualização**. Se o `AGENT_VERSION` não subir, o auto-update nunca detecta a versão nova.

> O `publicar_agente.ps1` escreve os **três primeiros** automaticamente e falha se não
> encontrar o padrão esperado em algum deles — errar um em silêncio é pior que parar.
> O `agent_tray.spec` continua manual: ele só muda quando entra um módulo Python novo.

---

## 🛠️ Compilar

```powershell
.\venv\Scripts\python.exe -m PyInstaller --clean --noconfirm agent_tray.spec
.\compilar_msi.ps1
```

Gera `dist/NewProd.exe` e `dist/NewProd_Setup_vX.Y.Z.msi` (~47 MB).

> **Não redirecione os fluxos de saída do build.** O PyInstaller escreve seus logs em
> stderr mesmo quando dá tudo certo e, no PowerShell 5.1, qualquer redireção transforma
> cada linha em erro terminante e aborta o build. Vale para `2>&1`, para `*>` e para
> `*> arquivo.log` — não só para a forma clássica. Se precisar do log, deixe o comando
> escrever na tela e copie de lá.

**Módulo Python novo?** Adicione em `hiddenimports` no `agent_tray.spec`. O spec lista os
módulos locais explicitamente — sem isso o executável quebra com `ImportError` em produção.

### Por que o instalador tem ~47 MB e não 125 MB

As 222 fontes TTF do catálogo ficam no bucket `fontes` do Supabase, não dentro do binário.
O `agent_tray.spec` empacota o `frontend` **sem** a pasta `fonts_local`.

O `font_cache.py` baixa cada fonte uma vez por máquina e guarda em
`%LOCALAPPDATA%\NewProd Agent\fonts_cache`, então a imposição continua funcionando offline
depois do primeiro uso de cada fonte.

⚠️ Se alguma fonte voltar a ter `arquivo_url` relativo (`/fonts_local/...`) no
`formats_db.json`, ela **não** estará no executável e a imposição falhará para ela.
Fontes novas devem ser enviadas ao bucket e registradas com URL absoluta.

---

## 📦 Publicar um release

Os arquivos ficam no bucket **`agent-releases`** (Supabase Storage), com leitura pública e
**escrita bloqueada por RLS**:

```
agent-releases/
├── latest.json                   ← manifesto lido pelos agentes
└── NewProd_Setup_vX.Y.Z.msi      ← instalador
```

Publicar exige a **`service_role` key** (Project Settings → API), colocada no `.env.local`:

```
SUPABASE_SERVICE_KEY=eyJ...
```

O `.env.local` está no `.gitignore` — confirme com `git check-ignore -v .env.local` antes de
salvar qualquer segredo ali.

Formato do manifesto:

```json
{
  "version": "1.2.5",
  "url": "https://<projeto>.supabase.co/storage/v1/object/public/agent-releases/NewProd_Setup_v1.2.5.msi",
  "sha256": "8a7a7223...",
  "size": 49045504,
  "notes": "descrição curta"
}
```

**Ordem obrigatória:** subir o MSI → conferir o sha256 baixando pela URL pública → só então
publicar o `latest.json`. Assim o manifesto nunca aponta para um arquivo ausente ou corrompido.

> ⚠️ **Nunca reaproveite o nome do arquivo.** O Storage fica atrás do CDN da Cloudflare: se
> você reconstruir e subir de novo com o mesmo nome, a borda continua servindo o binário
> anterior por um tempo (`cf-cache-status: HIT`), enquanto a origem já tem o novo. O manifesto
> apontaria um sha256 que não bate com o que os agentes baixam, e **todos recusariam a
> instalação**. Precisou refazer o build? **Suba a versão.**
>
> Pelo mesmo motivo o agente busca o `latest.json` com `?t=<timestamp>`: sem isso ele ficaria
> cego a um release novo até a borda expirar. O MSI não precisa, desde que o nome mude a cada
> versão. A conferência do MSI é feita pela URL **simples**, de propósito — é a que o agente
> usa, e é ela que precisa bater.

> ✅ **Limite de upload: 200 MB** (bucket `agent-releases`), verificado em 2026-08-09. O
> build atual gera ~51 MB, então há folga larga. O `publicar_agente.ps1` **pergunta o
> limite ao bucket** antes de compilar — não o tem gravado no código, justamente porque
> esse número já mudou uma vez.

### Como o limite funciona (isto já custou tempo)

São **dois** limites, e o menor vence:

| Onde | Valor em 2026-08-09 |
|---|---|
| Global do projeto (Storage → Settings) | 300 MB |
| Bucket `agent-releases` | **200 MB** ← o que vale |

O limite por bucket **nunca pode ultrapassar o global**. Enquanto o global esteve em
50 MB (teto do plano Free), o bucket exibia 200 MB no painel e mesmo assim recusava
envios acima de 50 MB — a configuração do bucket aparece, mas não vale. O sintoma é:

```
HTTP 400  {"statusCode":"413","error":"Payload too large",
           "message":"The object exceeded the maximum allowed size",
           "code":"EntityTooLarge"}
```

**Se aparecer esse erro, olhe o global primeiro, não o bucket.** Medido por envios reais
depois do global subir: 55 MB e 120 MB passam, 250 MB é recusado — coerente com o teto de
200 MB do bucket.

> Cuidado para não confundir buckets: existe um chamado **`NewProd`**, que **nada no
> projeto usa**. Os instaladores vão para o **`agent-releases`**. Mudar o limite do
> `NewProd` não tem efeito nenhum sobre o release do agente.

### O que estourou o orçamento: o SVG

Comparando o `NewProd.exe` **publicado na 1.2.22** com o que a máquina compila hoje
(medido dentro do executável, já comprimido — que é o número que conta):

| grupo | 1.2.22 | depois do SVG | diferença |
|---|---:|---:|---:|
| `lxml` | **0,00** | 3,32 | **+3,32** |
| runtime + módulos puros | 16,25 | 17,76 | +1,51 |
| `ppds` | 0,66 | 0,00 | −0,66 |
| **total** | **46,54** | **50,74** | **+4,19** |

O `lxml` **não existia** até a 1.2.22. Ele entrou com o `svglib`, quando os elementos SVG
foram implementados. Somado à parte Python do `svglib` no runtime, o recurso custou
~4,8 MB ao agente — e é isso, e não crescimento gradual, que rompeu o teto.

### Composição atual e o que se pode cortar

| MB | O quê | Dá para cortar? |
|---:|---|---|
| 17,5 | runtime do Python + módulos puros | não |
| 16,6 | `pymupdf` (fitz) | não — é o motor de PDF |
| 6,4 | `PIL` | não — usado pelo tray e pelo engine |
| 3,3 | `lxml` | **NÃO** — vem do `svglib`, obrigatório para impor SVG |
| 1,8 | `pydantic_core` | não — o FastAPI depende |
| 0,7 | `frontend` | não |

O `cryptography` (3,4 MB) chegou a ser excluído no `agent_tray.spec` e depois **a exclusão
foi desfeita**, no mesmo dia, quando o limite subiu para 200 MB. Vale registrar a análise
para quando o espaço apertar de novo:

- Nenhum arquivo do projeto importa `cryptography`.
- O único caminho que o alcançaria, em `requests/__init__.py`, só executa quando
  `ssl.HAS_SNI` é falso — aqui é `True` (OpenSSL 3.0.20) — e ainda está dentro de um
  `try/except ImportError`.
- O `requests/help.py` também protege o import; o `urllib3` usa o módulo `ssl` da
  biblioteca padrão, e o backend `pyopenssl` é opcional e não é injetado.
- Medido: a exclusão leva o MSI de 50,98 para **47,35 MB**.

> Se voltar a excluir, **confirme numa estação** que o agente continua alcançando o
> Supabase — uma fonte nova baixando e o heartbeat aparecendo no painel bastam. A análise
> é sólida, mas TLS quebrado é o tipo de falha que só aparece na máquina do cliente. Foi
> por não valer esse risco por 3,4 MB, com ~150 MB de folga disponível, que a exclusão foi
> desfeita.

### Duas lições, para não repetir tentativas

- **Tamanho em disco não é tamanho no pacote.** A pasta `ppds/` tinha 5,19 MB de
  temporários e removê-la economizou só **0,65 MB** — o conteúdo era altamente
  compressível. Meça dentro do `.exe`, nunca na pasta de origem.
- **`lxml` parece órfão e não é.** Nenhum arquivo do projeto o importa, mas ele chega
  pelo `svglib`. Removê-lo faria o SVG deixar de sair no papel — a mesma falha silenciosa
  corrigida na v489.

### Se a folga acabar de novo

Com o teto em 200 MB e o pacote em ~51 MB, sobram cerca de 150 MB — não é uma preocupação
hoje. Se um dia voltar a apertar, na ordem: subir o limite do bucket (o global permite até
300 MB), depois excluir o `cryptography` conforme a análise acima.

**Não** tente hospedar o MSI fora do Storage sem pensar duas vezes: a barreira
`is_allowed_release_url()` está **compilada nos agentes já instalados**, então eles
recusariam um manifesto apontando para outro host, e seria preciso reinstalar todas as
estações à mão.

---

## 🔄 Como funciona o auto-update

Modelo **pull**: o agente consulta sozinho um manifesto de endereço fixo, compilado no
binário. Nada externo escolhe o que ele baixa.

```
agent_worker.run_loop()
   ├─ 1 min após iniciar, depois a cada 6 h
   ├─ GET  <MANIFEST_URL>            ← constante em security_config.py
   ├─ versão do manifesto > a minha? senão, dorme
   ├─ a URL do MSI está dentro de agent-releases?     (2ª barreira)
   ├─ baixa → confere o sha256                        (3ª barreira)
   └─ script .bat: encerra o agente → msiexec /qn → reinicia
```

O `.bat` é necessário porque o MSI não substitui o executável em uso e o pacote não tem
`CloseApplication` configurado.

O endpoint `POST /api/update` **não aceita parâmetro** — apenas dispara a checagem
imediatamente. O botão "Atualizar Agora" do frontend continua funcionando: o corpo que ele
envia é ignorado.

### Formas de forçar a atualização

| Caminho | Quando usar |
|---|---|
| Menu da bandeja → "Verificar atualizacoes" / "Atualizar agora" | a partir da 1.2.13 |
| Botão ao lado da versão no rodapé do painel | a partir da 1.2.13 |
| Banner "Atualizar Agora" ao abrir o painel | a partir da 1.2.15 |
| Reiniciar o agente | qualquer versão — ele checa 60 s após subir |
| Abrir `https://ideal-imposition.vercel.app` na estação | quando o painel local é antigo demais |

O intervalo automático é de **30 minutos** (`INTERVALO_UPDATE_S`). Era 6 h, e num dia
de correção cinco versões saíram dentro de uma única janela — as estações ficaram
cegas a todas.

> O banner comparava com `fetch('/api/version')`, URL **relativa**: servida pelo próprio
> agente, ela resolvia para ele mesmo e o aviso nunca aparecia na estação. Hoje a
> comparação é com o manifesto. Se mexer nisso, não volte a usar caminho relativo.

### Não tem auto-update quem está abaixo da 1.2.5

Estações em versões anteriores **precisam do MSI instalado à mão** uma vez. Não há
caminho remoto: o agente antigo escuta em `0.0.0.0` mas não conhece o manifesto.

> **Histórico:** até a 1.2.3 esse endpoint recebia a URL de download no corpo da requisição.
> Qualquer site aberto no navegador do operador podia mandar o agente baixar e executar um
> binário arbitrário. Não reintroduza parâmetro de origem nesse endpoint.

---

## 💿 Instalar manualmente

Necessário na primeira vez e sempre que a estação estiver numa versão **anterior** à que
introduziu o auto-update (1.2.5). Não precisa de administrador — a instalação é `perUser`,
em `%LOCALAPPDATA%`.

```powershell
taskkill /IM NewProd.exe /F          # o MSI não substitui o exe em uso
msiexec /i NewProd_Setup_vX.Y.Z.msi  # ou duplo-clique
```

O `MajorUpgrade` do pacote desinstala a versão anterior automaticamente — não é preciso
remover à mão.

### Conferir se a estação ficou correta

```powershell
# 1. versão
(Invoke-WebRequest http://127.0.0.1:9000/api/status).Content

# 2. bind — precisa ser 127.0.0.1:9000, NUNCA 0.0.0.0:9000
netstat -ano | Select-String ":9000.*LISTENING"

# 3. firewall — deve dizer que nenhuma regra corresponde
netsh advfirewall firewall show rule name="NewProd Agent"
```

A checagem 2 é a decisiva: `0.0.0.0` significa que a versão antiga ainda está rodando.

---

## ✅ Publicar um release

```powershell
.\publicar_agente.ps1 1.2.23 -Notas "corrige a fonte no verso"
```

O script executa a lista inteira e **para** no primeiro passo que falhar:

1. Recusa versão que não seja maior que a atual — com a mesma comparação numérica que o
   agente usa (`agent_version.como_tupla()`), para que `1.2.9` não passe por maior que
   `1.2.22`.
2. Escreve o número em `agent_version.py`, `agent_installer.wxs` e `compilar_msi.ps1`.
3. Compila o executável e o MSI.
4. Confere o tamanho (< 50 MB).
5. Sobe o MSI para o `agent-releases`.
6. **Baixa de volta pela URL pública** — a mesma que o agente usa — e confere o sha256.
7. Só então publica o `latest.json`.
8. Commita, cria a tag `agente-v1.2.23` e empurra.

A ordem 5 → 6 → 7 é a razão de o script existir: invertida, o manifesto aponta para um
arquivo ausente ou corrompido e **todas** as estações recusam a instalação.

Use `-Simular` para executar tudo menos os envios, o commit e a tag. As seções acima
continuam descrevendo o processo manual, para quando for preciso entender ou depurar o
que o script faz.

### Quando o envio falha no meio (e os arquivos ficam na versão nova)

Aconteceu em 20/08/2026, publicando a 1.2.161: o passo 5 caiu com
`A conexão subjacente estava fechada` — erro de rede, no meio do upload de 68 MB.

**O que fica para trás**, e por que a rede de segurança não pega este caso:

O script guarda os bytes originais dos três arquivos de versão para desfazer o passo 2
se algo falhar (`Restore-Versao`). Mas ele **descarta esse backup ao passar do ponto de
simulação**, antes do passo 5, com o argumento de que "daqui para frente o release é
real". Quando o envio falha, o release **não** é real — e os três arquivos ficam
gravados com o número novo sem MSI nenhum publicado. A próxima tentativa com o mesmo
número é então recusada por *"não é maior que a atual"*, que é uma mensagem que não
explica nada a quem só quer tentar de novo.

**Antes de repetir, confira o estrago.** O script avisa para nunca reaproveitar nome de
arquivo, e a razão é o CDN: se o objeto já existir, a borda continuaria servindo o
binário anterior, o sha256 não bateria e todas as estações recusariam a instalação.

```powershell
# 1. O objeto chegou ao bucket? HTTP 400 = não chegou (o nome está livre).
curl.exe -s -o NUL -w "%{http_code}`n" `
  "https://vwbtitjlpelrcnsytzqw.supabase.co/storage/v1/object/public/agent-releases/NewProd_Setup_v1.2.161.msi"

# 2. O manifesto mudou? Se ainda mostra a versão anterior, nenhuma estação foi afetada.
#    Use o cache-buster: pelo endereço simples a Cloudflare devolve a cópia velha.
curl.exe -s "https://vwbtitjlpelrcnsytzqw.supabase.co/storage/v1/object/public/agent-releases/latest.json?t=1"
```

**Se o objeto NÃO chegou** (o caso comum numa queda de rede), devolva os três arquivos e
repita com o mesmo número:

```powershell
git checkout -- agent_version.py agent_installer.wxs compilar_msi.ps1
.\publicar_agente.ps1 1.2.161
```

Confira o `git diff` antes de descartar: as três mudanças devem ser **só** o número da
versão. Se houver qualquer outra coisa, é trabalho seu no meio — não descarte.

**Se o objeto CHEGOU** mas o manifesto não foi publicado, não repita com o mesmo número:
suba para o seguinte. O nome no bucket já está queimado.

> [!NOTE]
> O conserto de verdade é mover o `$script:Backup = @{}` para depois da publicação do
> manifesto — o ponto sem volta é o passo 7, não o 4. Enquanto isso não for feito, o
> procedimento acima é a saída.

### O manifesto "não mudou" — é a borda, não o script

Depois de publicar, `latest.json` pelo endereço simples pode continuar mostrando a versão
anterior por um tempo: a Cloudflare serve uma cópia em cache (`CF-Cache-Status: HIT`).
**Isso não afeta as estações** — o agente pede o manifesto com cache-buster e
`Cache-Control: no-cache` (`agent_worker.py`, em `verificar_atualizacao` e na checagem
periódica). Para conferir a olho, acrescente `?t=1` ao endereço.

## ⏮️ Voltar a versão do agente

**Republicar o MSI antigo com o número antigo não faz nada.** O agente só instala versão
**maior** que a dele, então todas as estações ignoram — e o sintoma é o pior possível:
nenhum erro, nenhuma mudança, e a impressão de que o release funcionou.

Voltar é compilar o código antigo com um número **novo**:

```powershell
.\publicar_agente.ps1 1.2.24 -Codigo agente-v1.2.22
```

O `-Codigo` traz os arquivos do agente daquela tag; o `1.2.24` é o número que faz as
estações aceitarem. O resultado é a 1.2.22 rodando sob o nome 1.2.24.
