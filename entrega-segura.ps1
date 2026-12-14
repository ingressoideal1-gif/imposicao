<#
.SYNOPSIS
    Prepara, verifica e publica entregas isoladas do Ideal Imposition.

.DESCRIPTION
    Orquestra worktree, escopo, validacoes, commit, integracao e comprovacao
    publica. Nao executa SQL remoto e nao distribui o NewProd.

.EXAMPLE
    .\entrega-segura.ps1 preparar -Nome retorno-arte-21396

.EXAMPLE
    .\entrega-segura.ps1 verificar -Escopo Frontend

.EXAMPLE
    .\entrega-segura.ps1 atualizar

.EXAMPLE
    .\entrega-segura.ps1 commitar -Escopo Documentacao -Mensagem "Atualiza guia" -Arquivos docs/guia.md

.EXAMPLE
    .\entrega-segura.ps1 publicar -Escopo Frontend -Mensagem "Corrige retorno para Arte"

.EXAMPLE
    .\entrega-segura.ps1 retomar
#>
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('preparar', 'atualizar', 'verificar', 'commitar', 'publicar', 'retomar', 'sincronizar')]
    [string]$Acao,

    [string]$Nome,

    [ValidateSet('Auto', 'Frontend', 'EdgeFunctions', 'Documentacao', 'Operacional', 'NewProd')]
    [string]$Escopo = 'Auto',

    [string]$Mensagem,

    [string[]]$Arquivos,

    [string]$BackupPrincipal,

    [string]$Python,

    [ValidateSet('PR', 'Direta')]
    [string]$Integracao = 'PR',

    [string[]]$Teste = @(),

    [switch]$Sim,

    [switch]$Simular,

    [switch]$Detalhar,

    [string]$Dominio = 'https://imposition.ai-ideal.com.br',

    [ValidateRange(0, 1800)]
    [int]$TimeoutIntegracaoSegundos = 900,

    [ValidateRange(30, 1800)]
    [int]$TimeoutHospedagemSegundos = 300
)

$ErrorActionPreference = 'Stop'
$script:Raiz = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:IntegracaoConcluida = $false
$script:TesteDocumentacao = 'tests/documentacao_harness.js'
$script:EfeitoRemotoIniciado = $false
$script:BranchEnviada = $false
$script:Tempos = [Collections.Generic.List[object]]::new()
$script:InicioTentativa = [DateTimeOffset]::UtcNow
$script:IdTentativa = [Guid]::NewGuid().ToString('N')
$script:TravaPublicacao = $null
$script:RegistroDaTentativa = $null

function Invoke-Etapa {
    param([string]$NomeEtapa, [scriptblock]$Executar)
    $inicio = [DateTimeOffset]::UtcNow
    $relogio = [Diagnostics.Stopwatch]::StartNew()
    $sucesso = $false
    try { & $Executar; $sucesso = $true }
    finally {
        $relogio.Stop()
        $script:Tempos.Add([pscustomobject]@{
            etapa = $NomeEtapa
            inicio_utc = $inicio.ToString('o')
            fim_utc = [DateTimeOffset]::UtcNow.ToString('o')
            segundos = [Math]::Round($relogio.Elapsed.TotalSeconds, 3)
            sucesso = $sucesso
        })
        Write-Host "  TEMPO: $NomeEtapa = $($relogio.Elapsed.TotalSeconds.ToString('F2'))s; sucesso=$sucesso"
    }
}

function Get-PythonEntrega {
    if ($Python) { return (Resolve-Path -LiteralPath $Python).Path }
    foreach ($base in @($script:Raiz, (Get-CheckoutPrincipal))) {
        foreach ($ambiente in @('.venv', 'venv')) {
            $candidato = Join-Path $base "$ambiente\Scripts\python.exe"
            if (Test-Path -LiteralPath $candidato -PathType Leaf) { return $candidato }
        }
    }
    throw 'Informe -Python com o ambiente de validacao e compilacao existente.'
}

Import-Module (Join-Path $script:Raiz 'ferramentas\Publicacao.psm1') -Force
Import-Module (Join-Path $script:Raiz 'ferramentas\EntregaSegura.psm1') -Force

function Write-Titulo {
    param([string]$Texto)
    Write-Host ''
    Write-Host "  $Texto" -ForegroundColor Cyan
}

function Invoke-Git {
    param(
        [Parameter(Mandatory)][string[]]$Argumentos,
        [switch]$PermitirFalha
    )
    # Windows PowerShell 5.1 transforma stderr nativo em ErrorRecord. Git usa
    # stderr tambem para progresso bem-sucedido; com ErrorActionPreference=Stop
    # isso interromperia um fetch/push/worktree cujo exit code e zero.
    $preferenciaAnterior = $ErrorActionPreference
    $arquivoErro = [IO.Path]::GetTempFileName()
    try {
        $ErrorActionPreference = 'Continue'
        $saida = @(& git -C $script:Raiz @Argumentos 2> $arquivoErro)
        $codigo = $LASTEXITCODE
        $errosNativos = @([IO.File]::ReadAllLines($arquivoErro))
    } finally {
        $ErrorActionPreference = $preferenciaAnterior
        Remove-Item -LiteralPath $arquivoErro -Force -ErrorAction SilentlyContinue
    }
    if ($codigo -ne 0 -and -not $PermitirFalha) {
        $detalhes = @($saida + $errosNativos) -join [Environment]::NewLine
        throw "git $($Argumentos -join ' ') falhou: $detalhes"
    }
    return $saida
}

function Get-CaminhoAbsolutoGit {
    param([Parameter(Mandatory)][string]$Caminho)
    if ([IO.Path]::IsPathRooted($Caminho)) { return [IO.Path]::GetFullPath($Caminho) }
    return [IO.Path]::GetFullPath((Join-Path $script:Raiz $Caminho))
}

function Get-CheckoutPrincipal {
    $comum = [string](Invoke-Git @('rev-parse', '--git-common-dir') | Select-Object -Last 1)
    $absoluto = Get-CaminhoAbsolutoGit $comum.Trim()
    if ((Split-Path -Leaf $absoluto) -ne '.git') {
        throw "Diretorio Git comum inesperado: $absoluto"
    }
    return [IO.Path]::GetFullPath((Split-Path -Parent $absoluto))
}

function Invoke-SincronizarPrincipal {
    param([string]$Integrado)
    $principal = Get-CheckoutPrincipal
    Invoke-Git @('fetch', 'origin', 'refs/heads/main:refs/remotes/origin/main') | Out-Null
    $alvo = ([string](Invoke-Git @('rev-parse', 'refs/remotes/origin/main'))).Trim()
    if ($Integrado -and $alvo -ne $Integrado) {
        Write-Host '  origin/main avancou depois da integracao. Confira o novo alvo antes de sincronizar.' -ForegroundColor Yellow
        return 2
    }
    $aplicar = -not $Simular -and ($Integrado -or $Sim -or $BackupPrincipal)
    $interpretador = $Python
    if (-not $interpretador) {
        foreach ($base in @($script:Raiz, $principal)) {
            foreach ($ambiente in @('.venv', 'venv')) {
                $candidato = Join-Path $base "$ambiente\Scripts\python.exe"
                if (Test-Path -LiteralPath $candidato -PathType Leaf) { $interpretador = $candidato; break }
            }
            if ($interpretador) { break }
        }
    }
    if (-not $interpretador) {
        if ($BackupPrincipal -and -not $Simular) { throw 'Informe -Python para aplicar o alinhamento com backup.' }
        $contagem = ([string](& git -C $principal rev-list --left-right --count 'HEAD...origin/main')).Trim() -split '\s+'
        if ($LASTEXITCODE -ne 0 -or $contagem.Count -ne 2) { throw 'Sincronia Git principal nao foi comprovada.' }
        $branchPrincipal = [string](& git -C $principal branch --show-current)
        if ($LASTEXITCODE -ne 0) { throw 'Branch principal nao foi comprovada.' }
        $codigo = if ([int]$contagem[0] -eq 0 -and [int]$contagem[1] -eq 0 -and $branchPrincipal.Trim() -eq 'main') { 0 } else { 2 }
        $estado = [pscustomobject]@{ estado = if ($codigo -eq 0) { 'ALINHADO' } else { 'PENDENTE' }; adiante = [int]$contagem[0]; atras = [int]$contagem[1]; motivos = @() }
    } else {
        $argumentos = @('-B', (Join-Path $script:Raiz 'ferramentas\sincronizar_git.py'), '--raiz', $principal)
        if ($aplicar) {
            $argumentos += @('--aplicar', '--alvo', $alvo)
            if ($BackupPrincipal) { $argumentos += @('--backup', $BackupPrincipal) }
            else { $argumentos += '--backup-automatico' }
        }
        $saida = @(& $interpretador @argumentos)
        $codigo = $LASTEXITCODE
        if ($codigo -notin @(0, 2)) { throw 'Falha na conferencia da pasta principal; nenhum alinhamento foi comprovado.' }
        $estado = ($saida -join [Environment]::NewLine) | ConvertFrom-Json
    }
    Write-Host "  Pasta principal: $principal"
    Write-Host "  Git: $($estado.estado); adiante $($estado.adiante); atras $($estado.atras)"
    foreach ($motivo in @($estado.motivos)) { if ($motivo) { Write-Host "  $motivo" -ForegroundColor Yellow } }
    if ($estado.backup) { Write-Host "  Backup verificado: $($estado.backup)" }
    if ($codigo -eq 0) {
        $remoto = [string](Invoke-Git @('ls-remote', '--exit-code', 'origin', 'refs/heads/main'))
        $local = [string](Invoke-Git @('-C', $principal, 'rev-parse', 'HEAD'))
        $ramo = [string](Invoke-Git @('-C', $principal, 'branch', '--show-current'))
        if ($ramo.Trim() -cne 'main' -or $local.Trim() -ne $alvo -or ($remoto -split '\s+')[0] -ne $alvo) {
            Write-Host '  A main mudou durante a sincronizacao. Confira novamente.' -ForegroundColor Yellow
            return 2
        }
        Write-Host "  main local e remota confirmadas em $alvo"
    } elseif (-not $interpretador) {
        Write-Host '  Informe -Python para aplicar o alinhamento com backup.' -ForegroundColor Yellow
    } elseif ($estado.estado -eq 'PENDENTE') {
        Write-Host '  Revise o alvo e execute sincronizar -Sim para alinhar com backup automatico.' -ForegroundColor Yellow
    }
    return $codigo
}

function Complete-SincroniaEntrega {
    param([Parameter(Mandatory)][string]$Integrado)
    try {
        return (Invoke-Etapa 'sincronia-principal' { Invoke-SincronizarPrincipal -Integrado $Integrado })
    } catch {
        Write-Host "  Sincronia pendente: $($_.Exception.Message)" -ForegroundColor Yellow
        return 2
    }
}

function Assert-Repositorio {
    $topo = [string](Invoke-Git @('rev-parse', '--show-toplevel') | Select-Object -Last 1)
    if ([IO.Path]::GetFullPath($topo.Trim()) -ne [IO.Path]::GetFullPath($script:Raiz)) {
        throw 'O entrega-segura.ps1 precisa estar na raiz da worktree em uso.'
    }
    if (-not (Test-Path -LiteralPath (Join-Path $script:Raiz 'frontend')) -or
        -not (Test-Path -LiteralPath (Join-Path $script:Raiz 'ferramentas\Publicacao.psm1'))) {
        throw 'Esta pasta nao tem a estrutura esperada do Ideal Imposition.'
    }
}

function Get-BranchAtual {
    return ([string](Invoke-Git @('branch', '--show-current') | Select-Object -Last 1)).Trim()
}

function Get-DivergenciaOriginMain {
    param([string]$Base = 'origin/main')
    $linha = ([string](Invoke-Git @('rev-list', '--left-right', '--count', "HEAD...$Base") |
        Select-Object -Last 1)).Trim()
    $partes = $linha -split '\s+'
    if ($partes.Count -ne 2) { throw "Nao foi possivel interpretar a divergencia: $linha" }
    return [pscustomobject]@{ Adiante = [int]$partes[0]; Atras = [int]$partes[1] }
}

function Get-CaminhosGit {
    param([Parameter(Mandatory)][string[]]$Argumentos)
    # -z entrega caminhos literais, inclusive espacos, acentos e metacaracteres.
    $codificacao = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        $saida = (Invoke-Git -Argumentos $Argumentos) -join "`n"
        return ($saida -split "`0") | Where-Object { $_ -ne '' }
    } finally {
        [Console]::OutputEncoding = $codificacao
    }
}

function Get-PendenciasDaEntrega {
    param([string[]]$BumpInterno)
    $staged = @(Get-CaminhosGit @('diff', '--cached', '--name-only', '--no-renames', '-z', '--'))
    $naoStaged = @(Get-CaminhosGit @('diff', '--name-only', '--no-renames', '-z', '--'))
    $novos = @(Get-CaminhosGit @('ls-files', '--others', '--exclude-standard', '-z'))
    $parciais = @($staged | Where-Object { ($_ -cin $naoStaged -or $_ -cin $novos) -and $_ -cnotin $BumpInterno })
    if ($parciais.Count -gt 0) {
        throw "Arquivo(s) com mudancas staged e unstaged simultaneas: $($parciais -join ', '). Resolva a selecao no Git antes de continuar."
    }
    return [pscustomobject]@{
        Staged = $staged
        Novos = $novos
        Indice = (Invoke-Git @('diff', '--cached', '--raw', '--no-renames', '--no-abbrev', '--')) -join "`n"
        Caminhos = @($staged + $naoStaged + $novos | Sort-Object -CaseSensitive -Unique)
    }
}

function Assert-WorktreeEntrega {
    Assert-Repositorio
    $branch = Get-BranchAtual
    if (-not $branch -or $branch -eq 'main') {
        throw 'Use uma branch de entrega em worktree isolada; main e HEAD destacado sao proibidos.'
    }
    $principal = Get-CheckoutPrincipal
    if ([IO.Path]::GetFullPath($principal).TrimEnd('\') -eq [IO.Path]::GetFullPath($script:Raiz).TrimEnd('\')) {
        throw 'Esta e a worktree principal. Crie uma entrega isolada antes de continuar.'
    }
    $gitDir = [string](Invoke-Git @('rev-parse', '--absolute-git-dir') | Select-Object -Last 1)
    foreach ($marcador in @('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer')) {
        if (Test-Path -LiteralPath (Join-Path $gitDir $marcador)) {
            throw "Operacao Git em andamento ($marcador). Conclua ou aborte a operacao antes de continuar."
        }
    }
    return $branch
}

function Invoke-AtualizarBase {
    param([switch]$ExigirBaseAtual)
    Assert-WorktreeEntrega | Out-Null
    Invoke-Etapa 'fetch' { Invoke-Git @('fetch', 'origin', '--prune') | ForEach-Object { Write-Host "  $_" } }
    $base = ([string](Invoke-Git @('rev-parse', '--verify', 'origin/main'))).Trim()
    $divergencia = Get-DivergenciaOriginMain -Base $base
    if ($divergencia.Atras -eq 0) {
        Write-Host "  Base atual: origin/main @ $base"
        return
    }
    if ($divergencia.Adiante -gt 0) {
        throw "A branch divergiu de origin/main (adiante $($divergencia.Adiante); atras $($divergencia.Atras)). Integre o avanco na worktree e valide novamente."
    }
    if (@(Invoke-Git @('status', '--porcelain', '--untracked-files=normal')).Count -gt 0) {
        throw "A branch esta $($divergencia.Atras) commit(s) atras de origin/main e a worktree tem alteracoes locais. Preserve-as antes de atualizar a base."
    }
    Write-Host "  Avanco direto de $($divergencia.Atras) commit(s) para origin/main @ $base"
    if ($Simular) {
        if ($ExigirBaseAtual) { throw 'Execute atualizar antes de validar a entrega sobre a base nova.' }
        return
    }
    Invoke-Etapa 'atualizar-base' {
        Invoke-Git @('merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', $base) |
            ForEach-Object { Write-Host "  $_" }
    }
    if (([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim() -ne $base) {
        throw 'A worktree nao ficou no commit-base previsto. Confira o historico antes de prosseguir.'
    }
}

function Test-LinksMarkdown {
    param([Parameter(Mandatory)][string[]]$Arquivos)
    foreach ($relativo in @($Arquivos | Where-Object { $_ -match '\.md$' })) {
        $absoluto = Join-Path $script:Raiz $relativo
        if (-not (Test-Path -LiteralPath $absoluto -PathType Leaf)) { continue }
        $texto = [IO.File]::ReadAllText($absoluto)
        foreach ($m in [regex]::Matches($texto, '\]\((?<alvo>[^)]+)\)')) {
            $alvo = $m.Groups['alvo'].Value.Trim().Trim('<', '>')
            if (-not $alvo -or $alvo.StartsWith('#') -or $alvo -match '^[a-z]+://' -or
                $alvo.StartsWith('mailto:')) { continue }
            $semAncora = ($alvo -split '#', 2)[0]
            if (-not $semAncora) { continue }
            $resolvido = Join-Path (Split-Path -Parent $absoluto) $semAncora
            if (-not (Test-Path -LiteralPath $resolvido)) {
                throw "Link local quebrado em $relativo`: $alvo"
            }
        }
    }
}

function Test-SintaxePowerShell {
    param([Parameter(Mandatory)][string[]]$Arquivos)
    foreach ($relativo in @($Arquivos | Where-Object { $_ -match '\.ps(m1|1)$' })) {
        $absoluto = Join-Path $script:Raiz $relativo
        if (-not (Test-Path -LiteralPath $absoluto -PathType Leaf)) { continue }
        $tokens = $null
        $erros = $null
        [Management.Automation.Language.Parser]::ParseFile($absoluto, [ref]$tokens, [ref]$erros) | Out-Null
        if ($erros.Count -gt 0) {
            throw "Sintaxe PowerShell invalida em $relativo`: $($erros[0].Message)"
        }
    }
}

function Invoke-TesteDeclarado {
    param([Parameter(Mandatory)][string]$Relativo)
    $normalizado = $Relativo.Replace('\', '/').TrimStart('./')
    if ($normalizado -notlike 'tests/*') {
        throw "Teste fora da pasta tests/: $Relativo"
    }
    $absoluto = Join-Path $script:Raiz $normalizado
    if (-not (Test-Path -LiteralPath $absoluto -PathType Leaf)) {
        throw "Teste nao encontrado: $normalizado"
    }
    if ($normalizado -match '\.Tests\.ps1$') {
        $resultado = Invoke-Pester -Path $absoluto -Quiet -PassThru
        if ($resultado.FailedCount -gt 0) { throw "$($resultado.FailedCount) teste(s) falharam em $normalizado" }
        return "$normalizado ($($resultado.PassedCount) passaram)"
    }
    if ($normalizado -match '\.js$') {
        & node $absoluto
        if ($LASTEXITCODE -ne 0) { throw "Teste Node falhou: $normalizado" }
        return $normalizado
    }
    if ($normalizado -match '\.py$') {
        $interpretadorTeste = Get-PythonEntrega
        & $interpretadorTeste -m pytest -n 0 $absoluto
        if ($LASTEXITCODE -ne 0) { throw "Pytest falhou: $normalizado" }
        return $normalizado
    }
    throw "Tipo de teste nao suportado: $normalizado"
}

function Invoke-Validacao {
    param([string]$EscopoSolicitado, [string[]]$Selecao, [string[]]$BumpInterno)

    $branch = Assert-WorktreeEntrega
    $head = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
    $base = ([string](Invoke-Git @('rev-parse', '--verify', 'origin/main'))).Trim()
    $divergencia = Get-DivergenciaOriginMain -Base $base
    if ($divergencia.Atras -gt 0) {
        throw "A branch esta $($divergencia.Atras) commit(s) atras de origin/main. Execute atualizar e valide novamente."
    }

    $pendencias = Get-PendenciasDaEntrega -BumpInterno $BumpInterno
    $commitados = @(Get-CaminhosGit @('diff', '--name-only', '--no-renames', '-z', "$base...$head", '--'))
    $arquivos = @($pendencias.Caminhos + $commitados | Sort-Object -CaseSensitive -Unique)
    if ($arquivos.Count -eq 0 -and $divergencia.Adiante -eq 0) {
        throw 'Nao ha mudanca nem commit para entregar.'
    }
    if ($Selecao.Count -gt 0) {
        $validos = if ($pendencias.Caminhos.Count -gt 0) { $pendencias.Caminhos } else { $commitados }
        $foraDaSelecao = @($pendencias.Caminhos | Where-Object { $_ -cnotin $Selecao })
        $semMudanca = @($Selecao | Where-Object { $_ -cnotin $validos })
        if ($foraDaSelecao.Count -gt 0) { throw "Arquivo(s) pendente(s) fora de -Arquivos: $($foraDaSelecao -join ', ')" }
        if ($semMudanca.Count -gt 0) { throw "Arquivo(s) selecionado(s) sem mudanca para commitar: $($semMudanca -join ', ')" }
    }
    $detectado = Get-EscopoEntrega -Caminhos $arquivos
    if ($detectado -in @('Vazio', 'Misto', 'Desconhecido', 'Banco')) {
        throw "Escopo detectado '$detectado'. Separe a entrega; SQL e banco remoto nunca entram neste comando."
    }
    if ($detectado -eq 'NewProd') {
        throw 'Arquivos do motor/agente exigem o fluxo separado publicar_agente.ps1.'
    }
    $efetivo = if ($EscopoSolicitado -eq 'Auto') { $detectado } else { $EscopoSolicitado }
    if ($efetivo -eq 'NewProd') {
        throw 'O entrega-segura.ps1 nao distribui NewProd. Use publicar_agente.ps1.'
    }
    if ($detectado -ne $efetivo) {
        throw "Escopo declarado '$efetivo' difere do escopo detectado '$detectado'."
    }

    $fora = @($arquivos | Where-Object { -not (Test-CaminhoNoEscopo -Caminho $_ -Escopo $efetivo) })
    if ($fora.Count -gt 0) { throw "Arquivo(s) fora do escopo $efetivo`: $($fora -join ', ')" }

    foreach ($arquivo in $arquivos) {
        if (Test-ArquivoDeRascunho $arquivo) { throw "Rascunho bloqueado: $arquivo" }
        if (Test-ArtefatoDeBuildEntrega $arquivo) { throw "Artefato de build bloqueado: $arquivo" }
        $absoluto = Join-Path $script:Raiz $arquivo
        if (-not (Test-Path -LiteralPath $absoluto -PathType Leaf)) { continue }
        if ((Get-Item -LiteralPath $absoluto).Length -gt 3MB) { continue }
        $conteudo = Get-Content -Raw -Encoding UTF8 -LiteralPath $absoluto -ErrorAction SilentlyContinue
        if ($null -eq $conteudo) { continue }
        $segredo = Find-SegredoNoTexto $conteudo
        if ($segredo) { throw "Possivel segredo em '$arquivo': $segredo" }
    }

    $diffCheck = @()
    $diffCheck += @(Invoke-Git @('diff', '--check'))
    $diffCheck += @(Invoke-Git @('diff', '--cached', '--check'))
    $diffCheck += @(Invoke-Git @('diff', '--check', "$base...$head"))
    if ($diffCheck.Count -gt 0) { throw "git diff --check encontrou problema: $($diffCheck -join '; ')" }
    foreach ($arquivo in $pendencias.Novos) {
        $absoluto = Join-Path $script:Raiz $arquivo
        if ((Get-Content -LiteralPath $absoluto | Where-Object { $_ -match '[ \t]+$' }).Count -gt 0) {
            throw "Whitespace no fim de linha em arquivo novo: $arquivo"
        }
    }
    $conteudos = Get-HashesPendentes $pendencias.Caminhos

    Test-SintaxePowerShell -Arquivos $arquivos
    Test-LinksMarkdown -Arquivos $arquivos

    $testesExecutados = @()
    foreach ($js in @($arquivos | Where-Object { $_ -match '\.js$' })) {
        $absoluto = Join-Path $script:Raiz $js
        if (-not (Test-Path -LiteralPath $absoluto -PathType Leaf)) { continue }
        & node --check $absoluto
        if ($LASTEXITCODE -ne 0) { throw "Sintaxe JavaScript invalida: $js" }
        $testesExecutados += "node --check $js"
    }

    $automaticos = @($script:TesteDocumentacao) + @($arquivos | Where-Object { $_ -match '^tests/.+_harness\.js$' -or $_ -match '^tests/.+\.Tests\.ps1$' })
    if ($arquivos -contains 'entrega-segura.ps1' -or $arquivos -contains 'ferramentas/EntregaSegura.psm1') {
        if (Test-Path -LiteralPath (Join-Path $script:Raiz 'tests\EntregaSegura.Tests.ps1')) {
            $automaticos += 'tests/EntregaSegura.Tests.ps1'
        }
    }
    $testes = ($automaticos + $Teste) | ForEach-Object { $_.Replace('\', '/') -replace '^\./', '' } | Sort-Object -Unique
    foreach ($testeAtual in $testes) {
        $testesExecutados += Invoke-TesteDeclarado $testeAtual
    }

    if ($efetivo -eq 'EdgeFunctions') {
        if (-not (Get-Command deno -ErrorAction SilentlyContinue)) { throw 'Deno nao esta instalado; Edge Functions nao foram validadas.' }
        Push-Location (Join-Path $script:Raiz 'supabase\functions')
        try {
            & deno test --allow-env --allow-read --quiet
            if ($LASTEXITCODE -ne 0) { throw 'Os testes Deno falharam.' }
            $testesExecutados += 'deno test --allow-env --allow-read --quiet'
        } finally { Pop-Location }
    }

    $assets = @(Get-AssetsVersionaveis -Caminhos $arquivos)
    Write-Titulo 'PREVIA DA ENTREGA'
    Write-Host "  Branch : $branch"
    Write-Host "  Escopo : $efetivo"
    Write-Host "  Base   : origin/main @ $base ($($divergencia.Adiante) commit(s) adiante)"
    Write-Host '  Arquivos:'
    $arquivos | ForEach-Object { Write-Host "    $_" }
    Write-Host '  Testes:'
    $testesExecutados | ForEach-Object { Write-Host "    $_" }

    return [pscustomobject]@{
        Branch = $branch
        Head = $head
        Base = $base
        Escopo = $efetivo
        Arquivos = $arquivos
        Pendentes = $pendencias.Caminhos
        Staged = $pendencias.Staged
        Indice = $pendencias.Indice
        BumpInterno = $BumpInterno
        Conteudos = $conteudos
        Assets = $assets
        Testes = $testesExecutados
        Adiante = $divergencia.Adiante
    }
}

function Get-HashesPendentes {
    param([string[]]$Caminhos)
    $hashes = @{}
    foreach ($arquivo in $Caminhos) {
        $absoluto = Join-Path $script:Raiz $arquivo
        $hashes[$arquivo] = if (Test-Path -LiteralPath $absoluto -PathType Leaf) {
            (Get-FileHash -LiteralPath $absoluto -Algorithm SHA256).Hash
        }
    }
    return $hashes
}

function Assert-PlanoGitAtual {
    param([Parameter(Mandatory)]$Plano)
    $branch = Assert-WorktreeEntrega
    $head = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
    $base = ([string](Invoke-Git @('rev-parse', '--verify', 'origin/main'))).Trim()
    if ($branch -ne $Plano.Branch -or $head -ne $Plano.Head -or $base -ne $Plano.Base) {
        throw 'A branch ou a base mudou durante a validacao. Repita a operacao.'
    }
    $pendencias = Get-PendenciasDaEntrega -BumpInterno $Plano.BumpInterno
    if (($pendencias.Caminhos -join "`0") -cne ($Plano.Pendentes -join "`0") -or $pendencias.Indice -cne $Plano.Indice) {
        throw 'Os arquivos ou o indice da entrega mudaram durante a validacao. Revise o diff e repita a operacao.'
    }
    $conteudos = Get-HashesPendentes $pendencias.Caminhos
    foreach ($arquivo in $pendencias.Caminhos) {
        if ($conteudos[$arquivo] -ne $Plano.Conteudos[$arquivo]) {
            throw "O conteudo de '$arquivo' mudou durante a validacao. Revise o diff e repita a operacao."
        }
    }
}

function Invoke-CommitValidado {
    param([Parameter(Mandatory)]$Plano, [Parameter(Mandatory)][string]$MensagemCommit)
    Assert-PlanoGitAtual $Plano
    if ($Plano.Pendentes.Count -eq 0) { return $null }

    Invoke-Git (@('--literal-pathspecs', 'add', '--') + $Plano.Pendentes) | Out-Null
    $pendencias = Get-PendenciasDaEntrega
    if ((($pendencias.Staged | Sort-Object -CaseSensitive) -join "`0") -cne ($Plano.Pendentes -join "`0") -or
        ($pendencias.Caminhos -join "`0") -cne ($Plano.Pendentes -join "`0")) {
        throw 'O indice Git divergiu da selecao validada. Confira git status antes de repetir.'
    }
    Invoke-Git @('diff', '--cached', '--check') | Out-Null
    $arvore = ([string](Invoke-Git @('write-tree'))).Trim()
    Invoke-Etapa 'commit' {
        Invoke-Git (@('--literal-pathspecs', 'commit', '--only', '-m', $MensagemCommit, '--') + $Plano.Pendentes) |
            ForEach-Object { Write-Host "  $_" }
    }
    $commit = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
    $arvoreCommit = ([string](Invoke-Git @('rev-parse', 'HEAD^{tree}'))).Trim()
    $pai = ([string](Invoke-Git @('rev-parse', 'HEAD^'))).Trim()
    if ($arvoreCommit -ne $arvore -or $pai -ne $Plano.Head -or
        @(Invoke-Git @('status', '--porcelain', '--untracked-files=normal')).Count -gt 0) {
        throw "O commit local $commit ou a worktree divergiu do plano. Confira o commit e git status antes de continuar."
    }
    return $commit
}

function Invoke-Commitar {
    if ([string]::IsNullOrWhiteSpace($Mensagem)) { throw 'Informe -Mensagem para commitar.' }
    if (-not $Arquivos -or @($Arquivos | Where-Object { [string]::IsNullOrWhiteSpace($_) }).Count -gt 0) {
        throw 'Informe os caminhos pendentes usando -Arquivos.'
    }
    $selecao = @($Arquivos | ForEach-Object { $_.Replace('\', '/') -replace '^\./', '' } |
        Sort-Object -CaseSensitive -Unique)
    Invoke-AtualizarBase -ExigirBaseAtual
    $plano = Invoke-Etapa 'validacao' { Invoke-Validacao -EscopoSolicitado $Escopo -Selecao $selecao }
    Write-Host "  Mensagem do commit local: $Mensagem"
    if ($plano.Pendentes.Count -eq 0) {
        Write-Host "  Nenhuma alteracao pendente. Commit atual: $($plano.Head)"
    } elseif (-not $Simular -and ($Sim -or (Read-Host 'Criar commit local? (s/n)') -match '^[sS]')) {
        $commit = Invoke-CommitValidado -Plano $plano -MensagemCommit $Mensagem
        Write-Host "  Commit local: $commit" -ForegroundColor Green
        Write-Host 'ESTADO: COMMIT_LOCAL' -ForegroundColor Green
        return
    }
    Write-Host 'ESTADO: VALIDADA' -ForegroundColor Green
}

function Invoke-Preparar {
    if (-not $Nome) { throw 'Informe -Nome para preparar a entrega.' }
    Assert-Repositorio
    $slug = ConvertTo-NomeEntrega $Nome
    Write-Titulo 'PREPARANDO ENTREGA ISOLADA'
    Invoke-Git @('fetch', 'origin', '--prune') | ForEach-Object { Write-Host "  $_" }
    Invoke-Git @('rev-parse', '--verify', 'origin/main') | Out-Null

    $principal = Get-CheckoutPrincipal
    $pai = Split-Path -Parent $principal
    $base = Split-Path -Leaf $principal
    $destino = Join-Path $pai "$base-$slug"
    $branch = "fix/$slug"
    if (Test-Path -LiteralPath $destino) { throw "O caminho ja existe: $destino" }
    $existe = @(Invoke-Git @('branch', '--list', $branch))
    if ($existe.Count -gt 0) { throw "A branch ja existe: $branch" }

    $preferenciaAnterior = $ErrorActionPreference
    $arquivoErro = [IO.Path]::GetTempFileName()
    try {
        $ErrorActionPreference = 'Continue'
        $saida = @(& git -C $principal worktree add -b $branch $destino origin/main 2> $arquivoErro)
        $codigo = $LASTEXITCODE
        $errosNativos = @([IO.File]::ReadAllLines($arquivoErro))
    } finally {
        $ErrorActionPreference = $preferenciaAnterior
        Remove-Item -LiteralPath $arquivoErro -Force -ErrorAction SilentlyContinue
    }
    if ($codigo -ne 0) {
        throw "Nao foi possivel criar a worktree: $(@($saida + $errosNativos) -join [Environment]::NewLine)"
    }
    $baseCommit = ([string](& git -C $destino rev-parse HEAD)).Trim()
    Write-Host "  Worktree: $destino" -ForegroundColor Green
    Write-Host "  Branch:   $branch"
    Write-Host "  Base:     origin/main @ $baseCommit"
    Write-Host '  Nada foi publicado.'
    Write-Host 'ESTADO: PREPARADA' -ForegroundColor Green
}

function ConvertFrom-RemoteGitHub {
    param([string]$Url)
    if ($url -match '^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)(?<repo>[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+?)(?:\.git)?/?$') {
        return $Matches['repo']
    }
}

function Get-RepositorioGitHub {
    param([switch]$PermitirOutro)
    $url = ([string](Invoke-Git @('remote', 'get-url', 'origin') | Select-Object -Last 1)).Trim()
    $repositorio = ConvertFrom-RemoteGitHub $url
    if (-not $repositorio -and -not $PermitirOutro) { throw 'Remote origin nao e um repositorio GitHub reconhecido.' }
    return $repositorio
}

function Assert-DestinoPushFrontend {
    param([string]$Repositorio)
    $urls = @(Invoke-Git @('remote', 'get-url', '--push', '--all', 'origin'))
    if ($urls.Count -ne 1 -or (ConvertFrom-RemoteGitHub $urls[0]) -ne $Repositorio) {
        throw 'O destino de push de origin diverge do repositorio aprovado.'
    }
}

function Get-PastaRegistrosEntrega {
    $gitDir = ([string](Invoke-Git @('rev-parse', '--absolute-git-dir'))).Trim()
    return Join-Path $gitDir 'entrega-tempos'
}

function Write-JsonEntrega {
    param([string]$Caminho, $Dados)
    $pasta = Split-Path -Parent $Caminho
    [IO.Directory]::CreateDirectory($pasta) | Out-Null
    $temporario = Join-Path $pasta ([IO.Path]::GetRandomFileName())
    try {
        [IO.File]::WriteAllText($temporario, (ConvertTo-Json -InputObject $Dados -Depth 10), [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($Caminho)) {
            [IO.File]::Replace($temporario, $Caminho, [NullString]::Value)
        } else {
            [IO.File]::Move($temporario, $Caminho)
        }
    } finally {
        if ([IO.File]::Exists($temporario)) { [IO.File]::Delete($temporario) }
    }
}

function Enter-TravaPublicacao {
    $pasta = Get-PastaRegistrosEntrega
    [IO.Directory]::CreateDirectory($pasta) | Out-Null
    try {
        $script:TravaPublicacao = [IO.File]::Open((Join-Path $pasta 'publicacao.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        throw 'Ja existe uma publicacao ou retomada nesta worktree.'
    }
}

function Get-CaminhoRegistroFrontend {
    param([string]$Head)
    if ($Head -notmatch '^[a-f0-9]{40}$') { throw 'SHA invalido para o registro de publicacao.' }
    return Join-Path (Get-PastaRegistrosEntrega) "frontend-$Head.json"
}

function Save-RegistroFrontend {
    param($Registro)
    Write-JsonEntrega -Caminho (Get-CaminhoRegistroFrontend $Registro.Head) -Dados $Registro
}

function Assert-SnapshotFrontend {
    param($Registro)
    $branch = Assert-WorktreeEntrega
    $head = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
    $arvore = ([string](Invoke-Git @('rev-parse', 'HEAD^{tree}'))).Trim()
    $repo = Get-RepositorioGitHub
    if ($Registro.Esquema -ne 1 -or $Registro.Base -notmatch '^[a-f0-9]{40}$' -or
        ($Registro.Pr -and $Registro.Pr -notmatch '^[1-9][0-9]*$') -or
        $Registro.Branch -cne $branch -or $Registro.Head -ne $head -or $Registro.Arvore -ne $arvore -or
        $Registro.Repositorio -ne $repo -or $Registro.Versao -le 0 -or
        @(Invoke-Git @('status', '--porcelain', '--untracked-files=normal')).Count -gt 0) {
        throw 'O registro nao corresponde a worktree limpa, repositorio, commit e arvore da entrega.'
    }
    Invoke-Git @('merge-base', '--is-ancestor', $Registro.Base, $head) | Out-Null
    $paths = @(Get-CaminhosGit @('diff', '--name-only', '--no-renames', '-z', $Registro.Base, $head, '--') |
        Sort-Object -CaseSensitive)
    if (($paths -join "`0") -cne (($Registro.Arquivos | Sort-Object -CaseSensitive) -join "`0") -or
        (Get-EscopoEntrega -Caminhos $paths) -ne 'Frontend') {
        throw 'Os arquivos no registro nao correspondem ao escopo do commit.'
    }
}

function Assert-BaseFrontendAtual {
    param($Registro)
    $linhas = @(Invoke-Git @('ls-remote', '--exit-code', 'origin', 'refs/heads/main'))
    if ($linhas.Count -ne 1 -or ($linhas[0] -split '\s+')[0] -ne $Registro.Base) {
        throw 'A main remota mudou. Incorpore a nova base na branch e valide uma nova entrega.'
    }
}

function Assert-CaminhoProvaFrontend {
    param([string]$Caminho)
    $raiz = [IO.Path]::GetFullPath($script:Raiz).TrimEnd('\', '/')
    $atual = [IO.Path]::GetFullPath($Caminho)
    if (-not $atual.StartsWith($raiz + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Artefato fora da worktree de entrega.'
    }
    while ($atual -ne $raiz) {
        $item = Get-Item -LiteralPath $atual -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'O caminho do artefato passa por um link ou juncao.'
        }
        $atual = [IO.Path]::GetDirectoryName($atual)
    }
}

function Get-ProvaPacoteFrontend {
    param([string]$Pasta)
    $recibo = Join-Path $Pasta 'resultado-entrega.json'
    if (-not (Test-Path -LiteralPath $recibo -PathType Leaf)) { return }
    foreach ($item in @($Pasta, $recibo)) {
        if ((Get-Item -LiteralPath $item -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { return }
    }
    $dados = [IO.File]::ReadAllText($recibo) | ConvertFrom-Json
    $raizPacote = [IO.Path]::GetFullPath($Pasta).TrimEnd('\', '/')
    $destino = [IO.Path]::GetFullPath([string]$dados.destino)
    if ([IO.Path]::GetDirectoryName($destino) -ne $raizPacote -or
        -not (Test-Path -LiteralPath $destino -PathType Container)) { return }
    if ((Get-Item -LiteralPath $destino -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { return }
    $pastas = [Collections.Generic.Stack[string]]::new()
    $arquivos = [Collections.Generic.List[IO.FileInfo]]::new()
    $pastas.Push($destino)
    while ($pastas.Count) {
        foreach ($item in Get-ChildItem -LiteralPath ($pastas.Pop()) -Force) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { return }
            if ($item.PSIsContainer) { $pastas.Push($item.FullName) }
            else { $arquivos.Add($item) }
        }
    }
    if ($arquivos.Count -eq 0) { return }
    $linhas = @((Get-FileHash -LiteralPath $recibo -Algorithm SHA256).Hash)
    $linhas += foreach ($item in ($arquivos | Sort-Object FullName -CaseSensitive)) {
        $hash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash
        "$($item.FullName.Substring($destino.Length)) $hash"
    }
    return Get-HashBytes ([Text.Encoding]::UTF8.GetBytes(($linhas -join "`n")))
}

function Invoke-ProvasLocaisFrontend {
    param($Registro, [switch]$SomenteConferir)
    $pasta = Join-Path $script:Raiz "dist\entrega\$($Registro.Head)"
    $relatorio = Join-Path $pasta 'tempos-canais.json'
    $saidaPiloto = Join-Path $pasta 'piloto'
    $relatorioAtual = Join-Path $script:Raiz 'dist\entrega\tempos-canais.json'
    $reciboAtual = Join-Path $script:Raiz 'dist\piloto\resultado-entrega.json'
    foreach ($caminho in @($relatorio, $saidaPiloto, $relatorioAtual, $reciboAtual)) {
        Assert-CaminhoProvaFrontend $caminho
    }
    $hashTeste = if (Test-Path -LiteralPath $relatorio -PathType Leaf) {
        (Get-FileHash -LiteralPath $relatorio -Algorithm SHA256).Hash
    }
    $hashPacote = if ($Registro.ProvaPacote) { Get-ProvaPacoteFrontend $saidaPiloto }
    if ($Registro.ProvaTestes -and $hashTeste -eq $Registro.ProvaTestes -and
        $Registro.ProvaPacote -and $hashPacote -eq $Registro.ProvaPacote) {
        Write-Host '  Testes locais e artefato conferidos para o mesmo commit e base.'
        return
    }
    if ($SomenteConferir) { throw 'As provas locais do PR integrado estao ausentes ou divergentes.' }
    $pythonCanais = Get-PythonEntrega
    if (-not $Registro.ProvaTestes -or $hashTeste -ne $Registro.ProvaTestes) {
        Invoke-Etapa 'testes-dois-canais' {
            & $pythonCanais (Join-Path $script:Raiz 'ferramentas\conferir_duas_versoes.py') --base $Registro.Base --relatorio $relatorio | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Entrega bloqueada por regressao na producao ou Piloto.' }
            $Registro.ProvaTestes = (Get-FileHash -LiteralPath $relatorio -Algorithm SHA256).Hash
            $dados = [IO.File]::ReadAllText($relatorio) | ConvertFrom-Json
            Write-JsonEntrega -Caminho $relatorioAtual -Dados $dados
            Save-RegistroFrontend $Registro
        }
    }
    if (-not $Registro.ProvaPacote -or $hashPacote -ne $Registro.ProvaPacote) {
        Invoke-Etapa 'pacote-piloto' {
            & (Join-Path $script:Raiz 'ferramentas\compilar-piloto.ps1') -Python $pythonCanais -PermitirPainel -Saida $saidaPiloto | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Artefato atualizado do Piloto nao foi preparado.' }
            $Registro.ProvaPacote = Get-ProvaPacoteFrontend $saidaPiloto
            if (-not $Registro.ProvaPacote) { throw 'Artefato preparado do Piloto nao foi comprovado.' }
            $dados = [IO.File]::ReadAllText((Join-Path $saidaPiloto 'resultado-entrega.json')) | ConvertFrom-Json
            Write-JsonEntrega -Caminho $reciboAtual -Dados $dados
            Save-RegistroFrontend $Registro
        }
    }
    Assert-SnapshotFrontend $Registro
}

function Invoke-DeployEdge {
    param([Parameter(Mandatory)][string[]]$Arquivos)
    $refEsperado = ''
    $config = Get-Content -Raw -Encoding UTF8 (Join-Path $script:Raiz 'security_config.py')
    if ($config -match 'https://([a-z0-9]+)\.supabase\.co') { $refEsperado = $Matches[1] }
    $arquivoRef = Join-Path $script:Raiz 'supabase\.temp\project-ref'
    $refLigado = if (Test-Path -LiteralPath $arquivoRef) { Get-Content -Raw -Encoding UTF8 $arquivoRef } else { '' }
    $problema = Find-ProjetoSupabaseErrado -RefEsperado $refEsperado -RefLigado $refLigado
    if ($problema) { throw $problema }

    $funcoes = @()
    if (@($Arquivos | Where-Object { $_ -like 'supabase/functions/_*' }).Count -gt 0) {
        $funcoes = @(Get-FuncoesEdgeDoRepo -Raiz $script:Raiz)
    } else {
        $funcoes = @($Arquivos | Where-Object { $_ -like 'supabase/functions/*' } |
            ForEach-Object { ($_ -split '/')[2] } | Where-Object { $_ -and -not $_.StartsWith('_') } |
            Sort-Object -Unique)
    }
    if ($funcoes.Count -eq 0) { throw 'Nenhuma Edge Function publicavel foi identificada.' }
    foreach ($funcao in $funcoes) {
        Write-Host "  Publicando Edge Function: $funcao"
        & npx supabase functions deploy $funcao --project-ref $refEsperado --use-api
        if ($LASTEXITCODE -ne 0) { throw "A Edge Function '$funcao' nao foi publicada." }
        $script:EfeitoRemotoIniciado = $true
    }
}

function Wait-CloudflarePages {
    param([Parameter(Mandatory)][string]$Commit)
    $repo = Get-RepositorioGitHub
    $headers = @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'entrega-segura' }
    $limite = (Get-Date).AddSeconds($TimeoutHospedagemSegundos)
    do {
        $resposta = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$repo/commits/$Commit/check-runs"
        $check = @($resposta.check_runs | Where-Object { $_.name -eq 'Cloudflare Pages' } |
            Sort-Object started_at -Descending | Select-Object -First 1)
        if ($check.Count -gt 0) {
            if ($check[0].status -eq 'completed' -and $check[0].conclusion -eq 'success') { return $check[0].details_url }
            if ($check[0].status -eq 'completed') { throw "Cloudflare Pages terminou como $($check[0].conclusion)." }
        }
        Start-Sleep -Seconds 10
    } while ((Get-Date) -lt $limite)
    throw "Cloudflare Pages nao confirmou sucesso em $TimeoutHospedagemSegundos segundos."
}

function Get-HashBytes {
    param([Parameter(Mandatory)][byte[]]$Bytes)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return -join ($sha.ComputeHash($Bytes) | ForEach-Object { $_.ToString('x2') }) }
    finally { $sha.Dispose() }
}

function Test-ArquivosPublicos {
    param(
        [Parameter(Mandatory)][string[]]$Arquivos,
        [int]$Versao
    )
    $alvos = @(Get-AlvosPublicosEntrega -Caminhos $Arquivos -Versao $Versao)
    if ($alvos.Count -eq 0) { return @() }
    $http = [Net.Http.HttpClient]::new()
    $http.DefaultRequestHeaders.UserAgent.ParseAdd('Mozilla/5.0 entrega-segura')
    try {
        $resultados = @()
        foreach ($alvo in $alvos) {
            $separador = if ($alvo.Publico.Contains('?')) { '&' } else { '?' }
            $url = $Dominio.TrimEnd('/') + $alvo.Publico + $separador + '_entrega=' +
                [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $bytesPublicos = $http.GetByteArrayAsync($url).GetAwaiter().GetResult()
            $bytesLocais = [IO.File]::ReadAllBytes((Join-Path $script:Raiz $alvo.Local))
            if ($alvo.Local -match '\.(html|js|css|json|txt|svg)$') {
                $local = Get-HashTextoNormalizado ([Text.Encoding]::UTF8.GetString($bytesLocais))
                $publico = Get-HashTextoNormalizado ([Text.Encoding]::UTF8.GetString($bytesPublicos))
            } else {
                $local = Get-HashBytes $bytesLocais
                $publico = Get-HashBytes $bytesPublicos
            }
            if ($local -ne $publico) { throw "Hash publico difere do local: $($alvo.Local) ($url)" }
            $resultados += [pscustomobject]@{ Arquivo = $alvo.Local; Url = $url; Sha256 = $local }
            Write-Host "  CONFERE: $($alvo.Local)  $local" -ForegroundColor Green
        }
        return $resultados
    } finally { $http.Dispose() }
}

function Publish-TagFrontendConferida {
    param($Registro)
    $tag = "v$($Registro.Versao)"
    $ref = "refs/tags/$tag"
    $remota = @(Invoke-Git @('ls-remote', '--tags', 'origin', $ref, "$ref^{}"))
    if ($remota.Count -gt 0) {
        $alvo = @($remota | Where-Object { ($_ -split '\s+')[1] -ceq "$ref^{}" })
        if ($alvo.Count -ne 1 -or ($alvo[0] -split '\s+')[0] -ne $Registro.Integrado) {
            throw "A tag remota $tag pertence a outro resultado ou nao e anotada."
        }
        return
    }
    if (@(Invoke-Git @('tag', '--list', $tag)).Count -gt 0) {
        Invoke-Git @('rev-parse', '--verify', "$ref^{tag}") | Out-Null
        if (([string](Invoke-Git @('rev-parse', '--verify', "$ref^{}"))).Trim() -ne $Registro.Integrado) {
            throw "A tag local $tag aponta para outro commit."
        }
    } else {
        Invoke-Git @('tag', '-a', $tag, $Registro.Integrado, '-m', $Registro.Mensagem) | Out-Null
    }
    Assert-DestinoPushFrontend $Registro.Repositorio
    Invoke-Git @('push', 'origin', $ref) | ForEach-Object { Write-Host "  $_" }
}

function Complete-PublicacaoFrontend {
    param($Registro, $Pr)
    Assert-SnapshotFrontend $Registro
    $script:IntegracaoConcluida = $true
    $script:EfeitoRemotoIniciado = $true
    if ($Pr.merge_commit_sha -notmatch '^[a-f0-9]{40}$') { throw 'GitHub nao informou o SHA integrado.' }
    Invoke-Git @('fetch', 'origin', '--prune') | Out-Null
    $integrado = $Pr.merge_commit_sha
    Invoke-Git @('merge-base', '--is-ancestor', $Registro.Head, $integrado) | Out-Null
    Invoke-Git @('merge-base', '--is-ancestor', $integrado, 'origin/main') | Out-Null
    if (([string](Invoke-Git @('rev-parse', "$integrado^1"))).Trim() -ne $Registro.Base -or
        ([string](Invoke-Git @('rev-parse', "$integrado^{tree}"))).Trim() -ne $Registro.Arvore) {
        throw 'A base ou a arvore integrada diverge das provas da entrega.'
    }
    if ($Registro.Integrado -and $Registro.Integrado -ne $integrado) { throw 'SHA integrado diverge do registro.' }
    $Registro.Integrado = $integrado
    $Registro.MergedUtc = $Pr.merged_at
    Save-RegistroFrontend $Registro

    if (-not $Registro.VerificadoUtc) {
        Invoke-Etapa 'tag-publica' { Publish-TagFrontendConferida $Registro }
        $detalhes = Invoke-Etapa 'propagacao-cloudflare' { Wait-CloudflarePages -Commit $integrado }
        Write-Host "  Cloudflare Pages: sucesso ($detalhes)" -ForegroundColor Green
        $Dominio = $Registro.Dominio
        $Registro.HashesPublicos = @(Invoke-Etapa 'hashes-publicos' {
            Test-ArquivosPublicos -Arquivos $Registro.Arquivos -Versao $Registro.Versao
        })
        $Registro.VerificadoUtc = [DateTimeOffset]::UtcNow.ToString('o')
        Save-RegistroFrontend $Registro
    }
    Write-Host "  Commit integrado: $integrado" -ForegroundColor Green
    Write-Host "  Tag: v$($Registro.Versao)" -ForegroundColor Green
    $sincronia = Complete-SincroniaEntrega $integrado
    if ($sincronia -ne 0) {
        Write-Host 'ESTADO: PUBLICADA_E_VERIFICADA_SINCRONIA_PENDENTE' -ForegroundColor Yellow
        return 2
    }
    Write-Host 'ESTADO: PUBLICADA_E_VERIFICADA' -ForegroundColor Green
    return 0
}

function Invoke-FluxoFrontendPr {
    param($Registro, [hashtable]$Contexto)
    $script:RegistroDaTentativa = $Registro
    Assert-SnapshotFrontend $Registro
    $pr = Get-PrFrontendEntrega $Contexto $Registro
    if ($pr) { $script:BranchEnviada = $true }
    if ($pr -and ($pr.merged -or $pr.merged_at)) {
        $script:IntegracaoConcluida = $true
        if (-not $Registro.ProvaTestes -or -not $Registro.ProvaPacote -or -not $Registro.Ci) {
            throw 'GitHub encontrou o PR integrado, mas faltam provas anteriores registradas.'
        }
        Invoke-ProvasLocaisFrontend $Registro -SomenteConferir
        return (Complete-PublicacaoFrontend $Registro $pr)
    }
    Assert-BaseFrontendAtual $Registro
    if ($pr -and $pr.state -ne 'open') { throw 'O PR do registro foi encerrado sem integracao.' }
    if ($pr -and -not $pr.draft) {
        if (-not $Registro.Ci) { throw 'O PR ja esta pronto sem CI registrado. Volte o PR ao rascunho antes de retomar.' }
        Invoke-ProvasLocaisFrontend $Registro -SomenteConferir
    }

    # A verificacao do commit inteiro precede sua exposicao no GitHub.
    if (-not $Registro.SegredosUtc) {
        Invoke-Etapa 'segredos-antes-do-pr' {
            & (Join-Path $script:Raiz 'ferramentas\conferir-segredos.ps1') -TodosRastreados | Out-Host
        }
        $Registro.SegredosUtc = [DateTimeOffset]::UtcNow.ToString('o')
        Save-RegistroFrontend $Registro
    }
    if (-not $pr) {
        $owner = ($Contexto.Repositorio -split '/', 2)[0]
        $seletor = [Uri]::EscapeDataString("${owner}:$($Registro.Branch)")
        $abertos = Invoke-ApiGitHubEntrega $Contexto -Caminho "/pulls?state=open&base=main&head=$seletor&per_page=50"
        if (@($abertos | Where-Object { $_.number -and -not $_.draft }).Count -gt 0) {
            throw 'A branch ja tem PR pronto. Volte o PR ao rascunho antes do envio antecipado.'
        }
        Assert-SnapshotFrontend $Registro
        Assert-BaseFrontendAtual $Registro
        Assert-DestinoPushFrontend $Registro.Repositorio
        Invoke-Etapa 'push-branch' {
            Invoke-Git @('push', 'origin', "$($Registro.Head):refs/heads/$($Registro.Branch)") |
                ForEach-Object { Write-Host "  $_" }
        }
        $script:BranchEnviada = $true
        $pr = Invoke-Etapa 'pr-rascunho' { Get-PrFrontendEntrega $Contexto $Registro -Criar }
    }
    if (-not $pr.number -or $pr.state -ne 'open') { throw 'GitHub nao confirmou um PR aberto.' }
    $Registro.Pr = $pr.number
    $Registro.PrCriadoUtc = $pr.created_at
    Save-RegistroFrontend $Registro
    Write-Host "  PR #$($Registro.Pr): https://github.com/$($Contexto.Repositorio)/pull/$($Registro.Pr)"

    Invoke-ProvasLocaisFrontend $Registro
    $ci = Invoke-Etapa 'aguardar-ci' {
        $limite = [DateTimeOffset]::UtcNow.AddSeconds($TimeoutIntegracaoSegundos)
        do {
            $corrente = Get-PrFrontendEntrega $Contexto $Registro
            if ($corrente.state -ne 'open' -or $corrente.base.sha -ne $Registro.Base) {
                throw 'O PR ou sua base mudou enquanto o CI estava em execucao.'
            }
            $resultado = Get-CiFrontendEntrega $Contexto $Registro
            if ($resultado) { return $resultado }
            $restante = ($limite - [DateTimeOffset]::UtcNow).TotalSeconds
            if ($restante -le 0) { return }
            Start-Sleep -Seconds ([int][Math]::Min(10, [Math]::Ceiling($restante)))
        } while ($true)
    }
    if (-not $ci) {
        Write-Host '  CI pendente. Use retomar para conferir este mesmo commit.' -ForegroundColor Yellow
        Write-Host 'ESTADO: AGUARDANDO_INTEGRACAO' -ForegroundColor Yellow
        return 2
    }
    $Registro.Ci = $ci
    Save-RegistroFrontend $Registro
    Assert-SnapshotFrontend $Registro
    Invoke-ProvasLocaisFrontend $Registro -SomenteConferir
    Assert-BaseFrontendAtual $Registro
    $pr = Get-PrFrontendEntrega $Contexto $Registro
    if ($pr.state -ne 'open' -or $pr.base.sha -ne $Registro.Base) { throw 'O PR ou sua base mudou antes do merge.' }

    Invoke-Etapa 'integracao-pr' {
        Set-PrFrontendPronto $Contexto $pr
        $atual = Get-PrFrontendEntrega $Contexto $Registro
        if ($atual.merged) { return }
        if ($atual.draft -ne $false -or $atual.state -ne 'open' -or $atual.base.sha -ne $Registro.Base) {
            throw 'O PR mudou apos sair do rascunho.'
        }
        Assert-BaseFrontendAtual $Registro
        $script:EfeitoRemotoIniciado = $true
        $r = Invoke-ApiGitHubEntrega $Contexto -Metodo Put -Caminho "/pulls/$($Registro.Pr)/merge" -Dados @{
            sha = $Registro.Head
            merge_method = 'merge'
        }
        if (-not $r.merged) { throw 'O GitHub nao confirmou o merge protegido.' }
    }
    $pr = Get-PrFrontendEntrega $Contexto $Registro
    if (-not $pr.merged) { throw 'GitHub ainda nao comprovou a integracao do PR.' }
    return (Complete-PublicacaoFrontend $Registro $pr)
}

function Invoke-Retomar {
    Assert-WorktreeEntrega | Out-Null
    $head = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
    $caminho = Get-CaminhoRegistroFrontend $head
    if (-not (Test-Path -LiteralPath $caminho -PathType Leaf)) {
        throw 'Este commit nao tem registro de publicacao frontend para retomar.'
    }
    $registro = [IO.File]::ReadAllText($caminho) | ConvertFrom-Json
    Assert-SnapshotFrontend $registro
    Invoke-TesteDeclarado $script:TesteDocumentacao | ForEach-Object { Write-Host "    $_" }
    Write-Host "  Retomada do commit $head, base $($registro.Base), versao v$($registro.Versao)."
    if ($registro.Pr) { Write-Host "  PR #$($registro.Pr); prova publica registrada: $([bool]$registro.VerificadoUtc)" }
    if ($Simular) {
        Write-Host 'ESTADO: VALIDADA'
        return 0
    }
    if (-not $Sim -and (Read-Host 'Retomar a publicacao autorizada? (s/n)') -notmatch '^[sS]') {
        Write-Host 'ESTADO: AGUARDANDO_INTEGRACAO'
        return 2
    }
    Import-Module (Join-Path $script:Raiz 'ferramentas\EntregaSeguraGitHub.psm1') -Force
    $contexto = Get-ContextoGitHubEntrega $registro.Repositorio $script:Raiz
    if (-not $contexto) { throw 'Autenticacao do GitHub indisponivel para retomar este PR.' }
    return (Invoke-FluxoFrontendPr $registro $contexto)
}

function Invoke-Publicar {
    if (-not $Mensagem) { throw 'Informe -Mensagem para publicar.' }
    $headInicial = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
    if (Test-Path -LiteralPath (Get-CaminhoRegistroFrontend $headInicial) -PathType Leaf) {
        throw 'Este commit ja tem registro de publicacao. Use retomar para preservar o PR e a versao.'
    }
    Write-Titulo 'SINCRONIZANDO ANTES DA PUBLICACAO'
    Invoke-AtualizarBase -ExigirBaseAtual
    $plano = Invoke-Etapa 'validacao' { Invoke-Validacao $Escopo }
    if ($plano.Escopo -eq 'Frontend' -and (-not $Simular -or $Python)) {
        $pythonCanais = Get-PythonEntrega
        & $pythonCanais (Join-Path $script:Raiz 'ferramentas\entrega_impacto.py') plano --base origin/main | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel determinar o impacto.' }
    }
    $versao = 0
    $bumpados = @()

    if ($plano.Escopo -eq 'Frontend') {
        $html = @(Get-ChildItem (Join-Path $script:Raiz 'frontend') -Filter '*.html' -File |
            ForEach-Object { [IO.File]::ReadAllText($_.FullName) })
        $tags = @(Invoke-Git @('tag', '--list', 'v*'))
        $versao = Get-ProximaVersaoEntrega -Tags $tags -ConteudosHtml $html
        $remota = @(Invoke-Git -Argumentos @('ls-remote', '--tags', 'origin', "refs/tags/v$versao") -PermitirFalha)
        if ($remota.Count -gt 0) { throw "A tag v$versao ja existe no remoto." }
        $bumpados = @(Update-ReferenciasDeAssets -Raiz $script:Raiz -Assets $plano.Assets `
            -Versao $versao -Simular)
        if ($bumpados.Count -gt 0) {
            Write-Host "  Cache planejado em v$versao`: $($bumpados -join ', ')"
        }
    }

    Write-Titulo 'CONFIRMACAO FINAL'
    Write-Host "  Mensagem  : $Mensagem"
    Write-Host "  Escopo    : $($plano.Escopo)"
    Write-Host "  Integracao: $Integracao"
    if ($versao -gt 0) { Write-Host "  Versao    : v$versao" }
    Write-Host "  Destino   : origin/main e $Dominio"

    if ($Simular) {
        Write-Host '  Simulacao encerrada antes de commit, push ou deploy.' -ForegroundColor Yellow
        Write-Host 'ESTADO: VALIDADA' -ForegroundColor Green
        return 0
    }
    if (-not $Sim) {
        $resposta = Read-Host 'Publicar? (s/n)'
        if ($resposta -notmatch '^[sS]') {
            Write-Host 'Cancelado. Nada foi publicado.'
            Write-Host 'ESTADO: VALIDADA' -ForegroundColor Yellow
            return 0
        }
    } else {
        Write-Host '  Publicar? (s/n) s  [confirmado por -Sim]'
    }

    Assert-PlanoGitAtual $plano
    if ($plano.Escopo -eq 'Frontend' -and $bumpados.Count -gt 0) {
        # O cache pode alterar um HTML cuja versao anterior ja estava no indice.
        $bumpEmStaged = @($bumpados | Where-Object { $_ -cin $plano.Staged })
        $indiceAntesDoCache = $plano.Indice
        Update-ReferenciasDeAssets -Raiz $script:Raiz -Assets $plano.Assets -Versao $versao |
            Out-Null
        Write-Host "  Cache preparado em v$versao. Revalidando a entrega..."
        $plano = Invoke-Etapa 'validacao-cache' { Invoke-Validacao -EscopoSolicitado $Escopo -BumpInterno $bumpEmStaged }
        if ($plano.Indice -cne $indiceAntesDoCache) {
            throw 'O indice Git mudou durante o preparo do cache. Revise o diff e repita a operacao.'
        }
    }

    $arquivos = $plano.Arquivos
    $mensagemCommit = if ($versao -gt 0) { "$Mensagem (v$versao)" } else { $Mensagem }
    $commitLocal = Invoke-CommitValidado -Plano $plano -MensagemCommit $mensagemCommit
    if (-not $commitLocal) { $commitLocal = $plano.Head }

    if ($plano.Escopo -eq 'Frontend' -and $Integracao -eq 'PR') {
        $repoFrontend = Get-RepositorioGitHub -PermitirOutro
        $contexto = if ($repoFrontend) {
            Import-Module (Join-Path $script:Raiz 'ferramentas\EntregaSeguraGitHub.psm1') -Force
            Get-ContextoGitHubEntrega $repoFrontend $script:Raiz
        }
        if ($contexto) {
            $registro = [pscustomobject]@{
                Esquema = 1
                Head = $commitLocal
                Arvore = ([string](Invoke-Git @('rev-parse', "$commitLocal^{tree}"))).Trim()
                Base = $plano.Base
                Repositorio = $repoFrontend
                Branch = $plano.Branch
                Arquivos = $arquivos
                Mensagem = $Mensagem
                Dominio = $Dominio
                Versao = $versao
                SegredosUtc = $null
                ProvaTestes = $null
                ProvaPacote = $null
                Pr = $null
                PrCriadoUtc = $null
                Ci = $null
                Integrado = $null
                MergedUtc = $null
                VerificadoUtc = $null
                HashesPublicos = @()
            }
            Assert-SnapshotFrontend $registro
            Save-RegistroFrontend $registro
            return (Invoke-FluxoFrontendPr $registro $contexto)
        }
    }

    if ($plano.Escopo -eq 'Frontend') {
        Invoke-Etapa 'testes-dois-canais' {
            & $pythonCanais (Join-Path $script:Raiz 'ferramentas\conferir_duas_versoes.py') --base origin/main --relatorio (Join-Path $script:Raiz 'dist\entrega\tempos-canais.json') | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Entrega bloqueada por regressao na producao ou Piloto.' }
        }
        Invoke-Etapa 'pacote-piloto' {
            & (Join-Path $script:Raiz 'ferramentas\compilar-piloto.ps1') -Python $pythonCanais -PermitirPainel | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Artefato atualizado do Piloto nao foi preparado.' }
        }
    }
    Invoke-Etapa 'fetch-antes-do-envio' { Invoke-Git @('fetch', 'origin', '--prune') | Out-Null }
    $baseEnvio = ([string](Invoke-Git @('rev-parse', '--verify', 'origin/main'))).Trim()
    if ($baseEnvio -ne $plano.Base) {
        throw 'origin/main mudou apos a validacao. Integre a base atual e revalide antes de enviar.'
    }

    $branch = Assert-WorktreeEntrega
    $headEnvio = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
    if ($branch -ne $plano.Branch -or $headEnvio -ne $commitLocal -or
        @(Invoke-Git @('status', '--porcelain', '--untracked-files=normal')).Count -gt 0) {
        throw 'A worktree mudou depois da validacao. Confira a branch, o commit e git status antes de enviar.'
    }
    if ($plano.Escopo -eq 'EdgeFunctions') { Invoke-Etapa 'deploy-edge' { Invoke-DeployEdge -Arquivos $arquivos } }

    Invoke-Etapa 'push-branch' { Invoke-Git @('push', '-u', 'origin', $branch) | ForEach-Object { Write-Host "  $_" } }
    $script:BranchEnviada = $true

    if ($Integracao -eq 'PR') {
        if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
            $repo = Get-RepositorioGitHub
            $url = "https://github.com/$repo/pull/new/$([Uri]::EscapeDataString($branch))"
            Write-Host "  Branch enviada. Abra e integre o PR: $url" -ForegroundColor Yellow
            Write-Host 'ESTADO: AGUARDANDO_INTEGRACAO' -ForegroundColor Yellow
            return 2
        }
        $urlPr = [string](& gh pr view $branch --json url --jq .url 2>$null)
        if ($LASTEXITCODE -ne 0 -or -not $urlPr.Trim()) {
            $urlPr = [string](& gh pr create --base main --head $branch --title $Mensagem `
                --body 'Entrega preparada e validada por entrega-segura.ps1.')
            if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel criar o pull request.' }
        }
        Invoke-Etapa 'integracao-pr' {
            & gh pr merge $urlPr.Trim() --merge
            if ($LASTEXITCODE -ne 0) { throw "Nao foi possivel integrar o PR: $($urlPr.Trim())" }
        }
    } else {
        Invoke-Git @('fetch', 'origin', '--prune') | Out-Null
        $divergencia = Get-DivergenciaOriginMain
        if ($divergencia.Atras -gt 0) { throw 'origin/main avancou antes da integracao direta; nada foi empurrado para main.' }
        $ancestral = @(Invoke-Git -Argumentos @('merge-base', '--is-ancestor', 'origin/main', 'HEAD') -PermitirFalha)
        if ($LASTEXITCODE -ne 0) { throw 'A integracao direta nao seria fast-forward.' }
        Invoke-Etapa 'integracao-direta' { Invoke-Git @('push', 'origin', 'HEAD:main') | ForEach-Object { Write-Host "  $_" } }
    }

    Invoke-Git @('fetch', 'origin', '--prune') | Out-Null
    $head = ([string](Invoke-Git @('rev-parse', 'HEAD') | Select-Object -Last 1)).Trim()
    Invoke-Git @('merge-base', '--is-ancestor', $head, 'origin/main') | Out-Null
    if ($Integracao -eq 'Direta') {
        # Um novo commit pode entrar em main logo depois do nosso push. A tag
        # desta entrega continua pertencendo ao nosso HEAD, nao ao sucessor.
        $integrado = $head
    } else {
        # Em PR com merge commit, acha o primeiro descendente de HEAD no caminho
        # ate main. Assim um avanco posterior nao rouba a tag da entrega.
        $caminho = @(Invoke-Git @('rev-list', '--ancestry-path', '--reverse', "$head..origin/main"))
        $integrado = if ($caminho.Count -gt 0) { ([string]$caminho[0]).Trim() } else { $head }
    }
    $script:IntegracaoConcluida = $true
    $script:EfeitoRemotoIniciado = $true

    if ($versao -gt 0) {
        $tagRemota = @(Invoke-Git @('ls-remote', '--tags', 'origin', "refs/tags/v$versao"))
        if ($tagRemota.Count -gt 0) { throw "A tag v$versao passou a existir durante a publicacao." }
        Invoke-Git @('tag', '-a', "v$versao", $integrado, '-m', $Mensagem) | Out-Null
        Invoke-Git @('push', 'origin', "v$versao") | ForEach-Object { Write-Host "  $_" }
    }

    if ($plano.Escopo -eq 'Frontend') {
        Write-Titulo 'AGUARDANDO CLOUDFLARE PAGES'
        $detalhes = Invoke-Etapa 'propagacao-cloudflare' { Wait-CloudflarePages -Commit $integrado }
        Write-Host "  Cloudflare Pages: sucesso ($detalhes)" -ForegroundColor Green
        Write-Titulo 'COMPARANDO ARQUIVOS PUBLICOS'
        Invoke-Etapa 'hashes-publicos' { Test-ArquivosPublicos -Arquivos $arquivos -Versao $versao | Out-Null }
    }

    Write-Host ''
    Write-Host "  Commit integrado: $integrado" -ForegroundColor Green
    if ($versao -gt 0) { Write-Host "  Tag: v$versao" -ForegroundColor Green }
    Write-Host '  Frontend publicado nao comprova NewProd nem impressao fisica.'
    $sincronia = Complete-SincroniaEntrega $integrado
    if ($sincronia -ne 0) {
        Write-Host 'ESTADO: PUBLICADA_E_VERIFICADA_SINCRONIA_PENDENTE' -ForegroundColor Yellow
        return 2
    }
    Write-Host 'ESTADO: PUBLICADA_E_VERIFICADA' -ForegroundColor Green
    return 0
}

try {
    Set-Location $script:Raiz
    if ($PSBoundParameters.ContainsKey('Arquivos') -and $Acao -ne 'commitar') {
        throw 'Use -Arquivos somente com a acao commitar.'
    }
    switch ($Acao) {
        'preparar' { Invoke-Preparar; exit 0 }
        'atualizar' {
            Invoke-AtualizarBase
            if ($Simular) { Write-Host 'ESTADO: ATUALIZACAO_SIMULADA' }
            else { Write-Host 'ESTADO: BASE_ATUALIZADA' -ForegroundColor Green }
            exit 0
        }
        'sincronizar' {
            $codigo = Invoke-SincronizarPrincipal
            if ($codigo -eq 0) { Write-Host 'ESTADO: PRINCIPAL_ALINHADA' }
            else { Write-Host 'ESTADO: SINCRONIA_PENDENTE' }
            exit $codigo
        }
        'verificar' {
            Invoke-Validacao $Escopo | Out-Null
            Write-Host 'ESTADO: VALIDADA' -ForegroundColor Green
            exit 0
        }
        'commitar' { Invoke-Commitar; exit 0 }
        'publicar' {
            if (-not $Simular) { Enter-TravaPublicacao }
            $codigo = Invoke-Publicar
            exit $codigo
        }
        'retomar' {
            if (-not $Simular) { Enter-TravaPublicacao }
            $codigo = Invoke-Retomar
            exit $codigo
        }
    }
} catch {
    Write-Host ''
    Write-Host "  ERRO: $($_.Exception.Message)" -ForegroundColor Red
    if ($Detalhar) { Write-Host "  $($_.ScriptStackTrace)" -ForegroundColor DarkGray }
    if ($script:EfeitoRemotoIniciado -or $script:IntegracaoConcluida) {
        Write-Host '  Pode haver efeito remoto. Nao repita no escuro; confira GitHub, hospedagem e o resumo acima.' -ForegroundColor Yellow
        Write-Host 'ESTADO: FALHA_APOS_INTEGRACAO' -ForegroundColor Red
    } elseif ($script:BranchEnviada) {
        Write-Host '  A branch foi enviada, mas main nao foi confirmada como integrada.' -ForegroundColor Yellow
        Write-Host 'ESTADO: AGUARDANDO_INTEGRACAO' -ForegroundColor Yellow
    } else {
        Write-Host '  Nenhum efeito remoto foi iniciado. Pode existir commit local; confira git status e git log.' -ForegroundColor Gray
        Write-Host 'ESTADO: FALHA_ANTES_DA_PUBLICACAO' -ForegroundColor Red
    }
    exit 1
} finally {
    if ($script:TravaPublicacao) { $script:TravaPublicacao.Dispose() }
    if ($script:Tempos.Count -gt 0) {
        try {
            $pastaTempos = Get-PastaRegistrosEntrega
            $shaTempos = ([string](Invoke-Git @('rev-parse', 'HEAD'))).Trim()
            $baseTempos = @(Invoke-Git -Argumentos @('rev-parse', '--verify', 'origin/main') -PermitirFalha)
            $prefixo = $script:InicioTentativa.ToString('yyyyMMddTHHmmssfffffff')
            $nomeTempos = "$prefixo-$shaTempos-$script:IdTentativa.json"
            Write-JsonEntrega -Caminho (Join-Path $pastaTempos "tentativas\$nomeTempos") -Dados @{
                esquema = 1
                acao = $Acao
                simulacao = [bool]$Simular
                head = $shaTempos
                origin_main_ao_terminar = $baseTempos | Select-Object -Last 1
                base_validada = $script:RegistroDaTentativa.Base
                pr = $script:RegistroDaTentativa.Pr
                pr_criado_utc = $script:RegistroDaTentativa.PrCriadoUtc
                ci = $script:RegistroDaTentativa.Ci
                merge_utc = $script:RegistroDaTentativa.MergedUtc
                hashes_publicos_utc = $script:RegistroDaTentativa.VerificadoUtc
                inicio_utc = $script:InicioTentativa.ToString('o')
                fim_utc = [DateTimeOffset]::UtcNow.ToString('o')
                etapas = $script:Tempos.ToArray()
            }
            Write-JsonEntrega -Caminho (Join-Path $pastaTempos 'tempos-entrega.json') -Dados $script:Tempos.ToArray()
        } catch { Write-Warning 'Nao foi possivel salvar os tempos; consulte a saida do comando.' }
    }
}
