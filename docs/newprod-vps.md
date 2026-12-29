# Publicar o NewProd pela VPS

[Publicação](19-Publicacao/README.md) · Proposta de infraestrutura de 29/12/2026

A VPS prepara um pedido Git. O [workflow do NewProd](../.github/workflows/newprod-vps.yml) usa Windows no GitHub Actions para compilar e um executor Linux separado para distribuir. O site e o instalador têm entregas distintas. O fluxo de revisão de [piloto-vps.md](piloto-vps.md) continua sem publicação.

## Configuração única antes de liberar qualquer versão

Um administrador deve criar o ambiente `newprod-producao` em Settings → Environments do repositório. Permita **somente a branch main**, sem tags, e configure revisor obrigatório. Desative o desvio administrativo das proteções. Confira as [regras de ambientes do GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments). Se as proteções estiverem indisponíveis, mantenha o ambiente sem credencial.

Somente após conferir essas restrições, cadastre no ambiente o segredo `NEWPROD_STORAGE_KEY` com a credencial do serviço de publicação já autorizado para o Storage oficial. A chave de serviço usada pelo publicador é privilegiada. Nunca a coloque na VPS, no pedido, no chat, em variáveis de repositório ou nos artefatos. O nome do ambiente no YAML por si só não configura suas proteções. No primeiro uso, revise também quais outros workflows da main podem solicitar o ambiente.

## Conferir o limite do Storage antes de integrar

Compare o tamanho do MSI da execução do PR com o limite de arquivo de `agent-releases` e confirme novamente na execução da main. Em 29/12/2026, o MSI da 1.4.36 mediu 203,02 MiB para um limite de 200 MiB. A [operação pontual de 250 MiB](../.github/workflows/newprod-limite-250.yml) fica restrita ao push na main sobre a base `9baf1a51` que inclui esse workflow e depende de aprovação em `newprod-producao`.

O ajuste usa a API do Storage. Somente `file_size_limit` passa de 209715200 a 262144000 bytes, com releitura do resultado. A validação local usa respostas simuladas. Confirme a execução e o limite efetivo antes de liberar a distribuição. Se o serviço recusar o pedido, confira o limite global e a credencial sem ampliar o escopo automaticamente. Para recuperação após interrupção, consulte o valor atual. A mesma execução aceita o valor de destino sem nova gravação. Restaurar o limite anterior exige autorização e impede novos envios maiores que 200 MiB. Esta operação não publica o MSI nem altera manifestos.

## Preparar a versão

1. Comece na última release oficial do NewProd. A main do site possui uma linha de agente mais antiga. A base mínima deste fluxo é a 1.4.35, commit `b66f04d7`. Mantenha a versão em `agent_version.py`, `agent_installer.wxs` e `compilar_msi.ps1` consistente e superior à distribuída. Envie a release revisada à branch `release/newprod-X.Y.Z-nome` do repositório oficial, com autorização para envio.
2. Na VPS, crie outra worktree para o pedido. Substitua os nomes do exemplo pela release e pelo diretório novos. O comando gera somente [newprod-vps.json](../newprod-vps.json). Para apenas ensaiar, use `ensaio` no lugar de `producao`.

```bash
git fetch origin
git worktree add -b pedidos/newprod-1.4.36 ../pedido-newprod-1436 origin/main
cd ../pedido-newprod-1436
python3 ferramentas/newprod_vps.py producao release/newprod-1.4.36-fila
git diff -- newprod-vps.json
```

3. Confira o diff da **fonte do agente** desde a última versão distribuída, inclusive arquivos de build e dependências. O pedido contém o SHA completo. Registre só o JSON e abra PR para a main. O PR testa e compila sem acessar o segredo de distribuição. Exija os resultados de NewProd pela VPS e da integridade do repositório antes de integrar. O pedido de produção deve ser a única alteração. Não mova a branch da fonte até o fim da publicação.
4. Depois da integração, o push na main repete a validação e a compilação com o SHA solicitado. No ambiente protegido confira versão, commit e SHA-256 do MSI no resumo da **execução de push**. O pacote do PR é de ensaio e pode ter hash diferente. Só aprove a distribuição com autorização de produção. O canal de teste fica fora deste fluxo.
5. Confira o recibo `confirmado.json` e releia os manifestos públicos `newprod-piloto-oficial.json` e `latest.json`. A distribuição conserva o alcance universal confirmado na 1.4.35 e recusa listas restritas. Acompanhe a adoção por estação, respeitando a ociosidade. Confirme versão efetiva e painel na porta 9001 antes de declarar instalação.

## Falhas e recuperação

O binário fica disponível por cinco dias e os recibos por 30. O trabalho de distribuição baixa pelo ID do artefato da mesma execução e compara o SHA-256 antes de chamar o publicador. O upload imutável é conferido por download integral. As duas atualizações de manifesto não são atômicas. Evite publicação Windows simultânea. Se falhar depois do envio, confira os recibos e repita apenas o trabalho de distribuição com os mesmos bytes. Um MSI diferente com o mesmo número é recusado. Não recompile sobre uma versão já enviada. Para recuperar uma instalação liberada, use uma versão superior validada. Para interromper novas publicações, retire o segredo do ambiente e desative o workflow.

## Evidência e limites

O pedido inicial usa o modo ensaio sobre a 1.4.35. Os testes em [test_newprod_vps.py](../tests/test_newprod_vps.py) usam dados sintéticos para simular falha de download, versão repetida, escopo restrito, concorrência e retomada. A integração deste PR não publica um MSI. Ficam pendentes a configuração administrativa, o primeiro envio autorizado e o aceite nas estações.
