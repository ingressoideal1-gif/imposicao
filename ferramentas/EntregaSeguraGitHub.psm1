function Get-ContextoGitHubEntrega {
    param([string]$Repositorio, [string]$Raiz)

    if ($Repositorio -notmatch '^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$') { return }
    $ErrorActionPreference = 'Continue'
    $token = $null
    if (Get-Command gh -ErrorAction SilentlyContinue) {
        $saida = @(& gh auth token --hostname github.com 2>$null)
        if ($LASTEXITCODE -eq 0 -and $saida.Count -eq 1) { $token = $saida[0] }
    }
    if (-not $token) {
        $promptAnterior = $env:GIT_TERMINAL_PROMPT
        $interativoAnterior = $env:GCM_INTERACTIVE
        try {
            $env:GIT_TERMINAL_PROMPT = '0'
            $env:GCM_INTERACTIVE = 'Never'
            $entrada = "url=https://github.com/$Repositorio.git`n`n"
            $credencial = @($entrada | & git -C $Raiz credential fill 2>$null)
            if ($LASTEXITCODE -eq 0) {
                $senha = $credencial | Where-Object { $_ -like 'password=*' } | Select-Object -First 1
                if ($senha) { $token = $senha.Substring(9) }
            }
        } finally {
            $env:GIT_TERMINAL_PROMPT = $promptAnterior
            $env:GCM_INTERACTIVE = $interativoAnterior
        }
    }
    if ($token -notmatch '\A\S+\z') { return }

    return @{
        Repositorio = $Repositorio
        Cabecalhos = @{
            Authorization = "Bearer $token"
            Accept = 'application/vnd.github+json'
            'X-GitHub-Api-Version' = '2022-11-28'
            'User-Agent' = 'entrega-segura'
        }
    }
}

function Invoke-ApiGitHubEntrega {
    param(
        [Parameter(Mandatory)][hashtable]$Contexto,
        [ValidateSet('Get', 'Post', 'Put')][string]$Metodo = 'Get',
        [Parameter(Mandatory)][string]$Caminho,
        [hashtable]$Dados,
        [switch]$GraphQL
    )
    if ($Contexto.Repositorio -notmatch '^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$' -or
        $Caminho -notmatch '^/[a-zA-Z0-9]' -or $Caminho -match '[\r\n]') {
        throw 'Destino invalido para a API da entrega.'
    }
    $url = if ($GraphQL) { 'https://api.github.com/graphql' }
        else { "https://api.github.com/repos/$($Contexto.Repositorio)$Caminho" }
    $parametros = @{
        Uri = $url
        Method = $Metodo
        Headers = $Contexto.Cabecalhos
        TimeoutSec = 30
        MaximumRedirection = 0
        ErrorAction = 'Stop'
    }
    if ($Dados) {
        $parametros.ContentType = 'application/json; charset=utf-8'
        $parametros.Body = $Dados | ConvertTo-Json -Depth 8 -Compress
    }
    try {
        return Invoke-RestMethod @parametros
    } catch {
        $status = [int]$_.Exception.Response.StatusCode
        # Nao propague respostas ou cabecalhos da API autenticada para o log.
        throw "GitHub nao confirmou $Metodo $Caminho (HTTP $status)."
    }
}

function Get-PrFrontendEntrega {
    param([hashtable]$Contexto, $Registro, [switch]$Criar)

    if ($Registro.Pr) {
        $pr = Invoke-ApiGitHubEntrega $Contexto -Caminho "/pulls/$($Registro.Pr)"
    } else {
        $owner = ($Contexto.Repositorio -split '/', 2)[0]
        $branch = [Uri]::EscapeDataString("${owner}:$($Registro.Branch)")
        $lista = Invoke-ApiGitHubEntrega $Contexto -Caminho "/pulls?state=all&base=main&head=$branch&per_page=50"
        $identicos = @($lista | Where-Object { $_.head.sha -eq $Registro.Head -and ($_.state -eq 'open' -or $_.merged_at) })
        if ($identicos.Count -gt 1) { throw 'Mais de um PR corresponde ao commit da entrega.' }
        $pr = $identicos | Select-Object -First 1
        if (-not $pr -and $Criar) {
            $pr = Invoke-ApiGitHubEntrega $Contexto -Metodo Post -Caminho '/pulls' -Dados @{
                title = $Registro.Mensagem
                body = 'Entrega Segura: CI sobre o commit final. O PR fica em rascunho ate a comprovacao local.'
                head = $Registro.Branch
                base = 'main'
                draft = $true
            }
        }
    }
    if ($pr -and ($pr.head.repo.full_name -ne $Contexto.Repositorio -or $pr.base.repo.full_name -ne $Contexto.Repositorio -or
        $pr.head.ref -cne $Registro.Branch -or $pr.base.ref -cne 'main' -or $pr.head.sha -ne $Registro.Head)) {
        throw 'O PR diverge do repositorio, branch ou commit aprovados.'
    }
    return $pr
}

function Get-CiFrontendEntrega {
    param([hashtable]$Contexto, $Registro)

    $resposta = Invoke-ApiGitHubEntrega $Contexto -Caminho "/actions/workflows/integridade.yml/runs?event=pull_request&head_sha=$($Registro.Head)&per_page=30"
    $run = $resposta.workflow_runs | Where-Object {
        $_.event -eq 'pull_request' -and $_.head_sha -eq $Registro.Head -and
        @($_.pull_requests | Where-Object {
            $_.number -eq $Registro.Pr -and $_.base.sha -eq $Registro.Base -and $_.head.sha -eq $Registro.Head
        }).Count -gt 0
    } | Sort-Object id -Descending | Select-Object -First 1
    if (-not $run -or $run.status -ne 'completed') { return }
    if ($run.conclusion -ne 'success') {
        throw "CI do PR #$($Registro.Pr) terminou como $($run.conclusion). Revise a execucao $($run.id) e retome."
    }
    $tarefas = Invoke-ApiGitHubEntrega $Contexto -Caminho "/actions/runs/$($run.id)/attempts/$($run.run_attempt)/jobs?per_page=100"
    foreach ($nome in @('Windows - seguranca e recuperacao', 'Piloto - consulta autenticada sem escrita',
        'NewProd e Piloto - producao', 'NewProd e Piloto - piloto', 'NewProd e Piloto - oficial')) {
        $job = @($tarefas.jobs | Where-Object { $_.name -ceq $nome })
        if ($job.Count -ne 1 -or $job[0].status -ne 'completed' -or $job[0].conclusion -ne 'success') {
            throw "CI sem sucesso explicito em '$nome' na execucao $($run.id)."
        }
    }
    return [pscustomobject]@{
        Id = $run.id
        Tentativa = $run.run_attempt
        CriadoUtc = $run.created_at
        IniciadoUtc = $run.run_started_at
        FinalizadoUtc = $run.updated_at
    }
}

function Set-PrFrontendPronto {
    param([hashtable]$Contexto, $Pr)

    if (-not $Pr.draft) { return }
    if (-not $Pr.node_id) { throw 'PR em rascunho sem identificador do GitHub.' }
    $r = Invoke-ApiGitHubEntrega $Contexto -GraphQL -Metodo Post -Caminho '/graphql' -Dados @{
        query = 'mutation($id: ID!) { markPullRequestReadyForReview(input: {pullRequestId: $id}) { pullRequest { isDraft } } }'
        variables = @{ id = $Pr.node_id }
    }
    if ($r.errors -or $r.data.markPullRequestReadyForReview.pullRequest.isDraft -ne $false) {
        throw 'GitHub nao confirmou que o PR saiu do rascunho.'
    }
}

Export-ModuleMember -Function Get-ContextoGitHubEntrega, Invoke-ApiGitHubEntrega, Get-PrFrontendEntrega,
    Get-CiFrontendEntrega, Set-PrFrontendPronto
