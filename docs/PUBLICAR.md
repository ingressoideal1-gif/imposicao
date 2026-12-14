# Publicação e recuperação operacional

> **Vigente** · [Guia do módulo](19-Publicacao/README.md) · [Índice](README.md)

A hospedagem operacional é **Cloudflare Pages**, no domínio
https://imposition.ai-ideal.com.br. A entrega deve confirmar também a origem
Pages configurada. Vercel é uma referência histórica; `publicar.ps1` e
`voltar.ps1` estão bloqueados antes de qualquer efeito para evitar uma entrega
no ambiente errado. O código legado permanece para consulta.

## Preparar e verificar

Para documentação, consulte a [verificação local](21-Desenvolvimento/README.md). O exemplo de publicação desta página é para o frontend. Use [Entrega Segura](ENTREGA_SEGURA.md) para escolher a ação e o escopo de cada entrega.

Crie uma worktree a partir de `origin/main` para preservar o trabalho na pasta
operacional.

```powershell
.\entrega-segura.ps1 preparar -Nome retorno-arte
```

Na worktree criada, execute `atualizar` antes de editar se precisar consultar
novos commits da base. A branch só avança automaticamente quando estiver
apenas atrás e sem alterações pendentes.

```powershell
.\entrega-segura.ps1 atualizar
```

Depois de editar, revise a entrega e execute as validações da worktree.

```powershell
.\entrega-segura.ps1 verificar -Escopo Frontend
```

Use `commitar` se quiser salvar o trabalho na branch antes de publicar.
Informe os caminhos exatos dos arquivos pendentes. Use `-Simular` para ver
a prévia e `-Sim` para confirmar o commit após as validações.

```powershell
.\entrega-segura.ps1 commitar -Escopo Frontend -Mensagem "Corrige retorno para Arte" `
    -Arquivos 'frontend/pedido.js'
```

O contrato completo e os escopos ficam em [ENTREGA_SEGURA.md](ENTREGA_SEGURA.md).
O escopo NewProd exige build próprio. A importação de `app.py` pode iniciar
serviços ou acessar o banco remoto.

## Entregar

Simule a publicação para revisar a versão de cache e as validações antes de
confirmar a entrega web.

```powershell
.\entrega-segura.ps1 publicar -Escopo Frontend -Mensagem "Corrige retorno para Arte" -Simular
```

Quando a entrega estiver autorizada, o comando atualiza a base, repete os
testes e cria o commit de alterações pendentes, incluindo o ajuste de cache
quando aplicável.

```powershell
.\entrega-segura.ps1 publicar -Escopo Frontend -Mensagem "Corrige retorno para Arte"
```

Com credencial GitHub do `gh` ou Git Credential Manager, o comando verifica o
commit com o scanner e abre o PR web em rascunho. Os testes locais e o pacote
do Piloto avançam enquanto o CI executa. O PR só fica pronto para o merge
protegido quando as provas locais e o CI confirmam o mesmo commit e a mesma
base.

Se a execução parar em `AGUARDANDO_INTEGRACAO`, use `retomar` na mesma worktree
para manter o PR e a versão. Use `-Simular` para conferir o registro ou `-Sim`
para confirmar a retomada. `-TimeoutIntegracaoSegundos` ajusta o tempo de
espera do CI.

```powershell
.\entrega-segura.ps1 retomar -Simular
.\entrega-segura.ps1 retomar -TimeoutIntegracaoSegundos 900
```

O fluxo autenticado confirma o commit integrado, o check Cloudflare Pages e os
hashes normalizados dos arquivos públicos. Em integração manual, acompanhe o
check, consulte os domínios com parâmetro único para evitar cache e compare
conteúdo ou hashes com a fonte entregue. Registre commit, versão, horário,
arquivos, resultados e limites das provas. Edge Functions saem apenas
quando alteradas e autorizadas, no projeto identificado por `security_config.py`;
SQL remoto é uma operação separada, com prévia e recuperação.

## Voltar a uma versão

Para emergência somente no site, escolha no painel Cloudflare Pages o projeto
operacional, a implantação de **produção** comprovadamente boa e a opção de
rollback. Registre o deployment e commit escolhidos, execute somente com
alvo autorizado e confira os mesmos domínios e assets após a propagação.
Isso não restaura banco, Storage, Edge Functions nem agente instalado.

Para recuperação permanente do código, prepare um **novo commit** que reverta
apenas a mudança problemática em uma worktree da base atual. Revise migrações,
contratos entre tela e agente, e alterações posteriores antes de integrar.
Não substitua todo o frontend por uma tag antiga; não reescreva o histórico.

Para NewProd, uma versão anterior precisa ser recompilada com número **maior**
que o instalado, validada, distribuída e instalada. Download público e hash
não comprovam instalação ou impressão física. Banco e Storage exigem procedimentos próprios de backup e restauração,
com alvo autorizado e validação dos dados recuperados.

Referência do fornecedor: [rollback no Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/).

## Mudança de autenticação de outubro de 2026

O novo painel local exige tokens emitidos pelo novo backend. Antes de publicar
esse painel ou permitir sua sincronização, instale e valide o NewProd
compatível em todas as estações afetadas. Confirme acessos sincronizados e
permissões de cada perfil. Uma instalação sem lista sincronizada fica bloqueada;
a falta de rede não concede acesso. A entrega do código nesta branch não
comprova essa implantação.
