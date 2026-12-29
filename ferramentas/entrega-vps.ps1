# PowerShell 7. A publicação do site ocorre pela main depois do PR.
[CmdletBinding()]
param(
    [ValidateSet('Plano','Cache','Exportar','Enviar','Conferir')]
    [string]$Acao='Plano',
    [string]$Destino,
    [switch]$ConfirmarEnvio,
    [switch]$ConfirmarTag,
    [int]$VersaoEsperada
)
$ErrorActionPreference='Stop'
$repo='ingressoideal1-gif/imposicao'
$raiz=Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $PSScriptRoot 'EntregaSegura.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'EntregaSeguraGitHub.psm1') -Force

function GitVps {
    $out = @(& git -c core.quotepath=false @args)
    if ($LASTEXITCODE -ne 0) { throw "Git falhou em $($args[0])." }
    $out
}

function Confirmar-Origem {
    $urls = @(GitVps remote get-url --push --all origin)
    if ($urls.Count -ne 1 -or $urls[0] -cnotin @("https://github.com/$repo.git","git@github.com:$repo.git")) {
        throw 'Destino do origin inesperado.'
    }
    $leitura = @(GitVps remote get-url --all origin)
    if ($leitura.Count -ne 1 -or $leitura[0] -cne $urls[0]) { throw 'URLs de envio e leitura divergentes.' }
    return $urls[0]
}

function Confirmar-Protecao($Main) {
    $status=$Main.protection.required_status_checks
    $obrigatorio=@($status.checks | Where-Object {
        $_.context -ceq 'Windows - seguranca e recuperacao' -and $_.app_id -eq 15368
    })
    if (!$Main.protected -or !$Main.protection.enabled -or
        $status.enforcement_level -cne 'everyone' -or $obrigatorio.Count -ne 1) {
        throw 'Main sem a verificação obrigatória do GitHub Actions para todos.'
    }
}

function Publicar-TagConferida([string]$Sha, [int]$Numero) {
    $tag="v$Numero"
    $ref="refs/tags/$tag"
    $destino=@(GitVps ls-remote --tags origin $ref "$ref^{}")
    if (!$destino.Count) {
        if (!@(GitVps tag --list $tag).Count) {
            GitVps tag -a $tag $Sha -m "Imposition web $tag"
        }
        if ((GitVps cat-file -t $ref) -cne 'tag' -or (GitVps rev-parse "$ref^{}") -cne $Sha) {
            throw 'Tag local divergente. Preserve a referência e revise.'
        }
        $atual=GitVps ls-remote --exit-code origin refs/heads/main
        if (($atual -split '\s+')[0] -cne $Sha) { throw 'Main mudou durante a conferência.' }
        GitVps -c remote.origin.mirror=false -c push.followTags=false -c "imposition.tagConferida=$ref" push --no-follow-tags --recurse-submodules=no origin "${ref}:$ref"
        $destino=@(GitVps ls-remote --tags origin $ref "$ref^{}")
    }
    if ($destino.Count -ne 2 -or "$Sha`t$ref^{}" -cnotin $destino) {
        throw 'Tag remota ausente, não anotada ou divergente.'
    }
    Write-Host "Tag anotada $tag conferida em $Sha"
}

Push-Location $raiz
try {
    if (($ConfirmarTag -or $VersaoEsperada) -and
        ($Acao -ne 'Conferir' -or !$ConfirmarTag -or $VersaoEsperada -le 0)) {
        throw 'Use Conferir -ConfirmarTag -VersaoEsperada N somente após autorizar a tag.'
    }
    if ((Get-Item -LiteralPath 'frontend' -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Diretório frontend redirecionado.'
    }
    $branch=GitVps symbolic-ref --short HEAD
    if ($branch -cnotmatch '^vps/[a-z0-9][a-z0-9-]{0,62}$') { throw 'Use uma branch vps/nome em worktree isolada.' }
    $head=GitVps rev-parse --verify HEAD
    $base=GitVps rev-parse --verify refs/remotes/origin/main
    if ($Acao -eq 'Conferir') {
        # Mesmo após atualizar origin/main, usar o pai do commit revisado.
        $base=GitVps rev-parse "$head^"
    }
    if (@(GitVps ls-files --others --exclude-standard).Count) { throw 'Há arquivos novos fora do índice.' }
    if ($Acao -in @('Plano','Cache')) {
        if ($head -ne $base) { throw 'Prepare o cache antes do commit, partindo de origin/main.' }
        $intervalo=@($base)
    } else {
        if (@(GitVps status --porcelain).Count) { throw 'Envio e conferência exigem uma worktree limpa.' }
        if ((GitVps rev-list --parents -n 1 $head) -cne "$head $base") { throw 'Exigido um commit único e linear sobre a base.' }
        $intervalo=@($base,$head)
    }
    $arquivos=@(GitVps diff --no-renames --name-only @intervalo --)
    if (!$arquivos.Count -or @(GitVps diff --no-renames --diff-filter=D --name-only @intervalo --).Count) {
        throw 'A entrega requer alterações sem exclusões.'
    }
    foreach ($f in $arquivos) {
        if ($f -cnotmatch '^frontend/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(html|js|css)$' -or
            !(Test-Path -LiteralPath $f -PathType Leaf) -or
            ((Get-Item -LiteralPath $f -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Escopo recusado. Somente HTML, JS e CSS regulares na raiz de frontend.'
        }
        if ($f.EndsWith('.js')) {
            & node --check $f
            if ($LASTEXITCODE) { throw "Sintaxe inválida em $f." }
        }
    }
    GitVps diff --check @intervalo --
    $paginas=@(GitVps ls-tree -r --name-only $base -- frontend | Where-Object {$_ -match '^frontend/[^/]+\.html$'})
    $html=@(foreach($f in $paginas){(GitVps show "${base}:$f") -join "`n"})
    $rastreados=@(GitVps ls-files -- frontend)
    if (Get-ChildItem -LiteralPath frontend -File -Force -Filter '*.html' | Where-Object {
        ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        ('frontend/' + $_.Name) -cnotin $rastreados
    }) { throw 'HTML não rastreado ou redirecionado.' }
    $tags=@(GitVps tag --list 'v*')
    if ($ConfirmarTag) { $tags=@($tags | Where-Object { $_ -cne "v$VersaoEsperada" }) }
    $versao=Get-ProximaVersaoEntrega -Tags $tags -ConteudosHtml $html
    $assets=@(Get-AssetsVersionaveis -Caminhos $arquivos)
    if ($Acao -ne 'Conferir' -or $ConfirmarTag) {
        if ($ConfirmarTag -and $versao -ne $VersaoEsperada) { throw 'Versão esperada divergente.' }
        $cache=@(Update-ReferenciasDeAssets -Raiz $raiz -Assets $assets -Versao $versao -Simular)
        Write-Host "Base $base | versão v$versao | $($arquivos.Count) arquivos | HTML a atualizar $($cache.Count)"
        if ($Acao -eq 'Plano') { return }
        if ($Acao -eq 'Cache') {
            Update-ReferenciasDeAssets -Raiz $raiz -Assets $assets -Versao $versao
            return
        }
        if ($cache.Count) { throw 'Cache divergente. Revise a versão sobre a base atual.' }
    }
    & (Join-Path $PSScriptRoot 'conferir-segredos.ps1') -TodosRastreados
    & node tests/documentacao_harness.js
    if ($LASTEXITCODE) { throw 'Documentação inválida.' }
    if ($Acao -eq 'Exportar') {
        if (!$Destino) { throw 'Informe -Destino fora do repositório.' }
        $arquivo=[IO.Path]::GetFullPath($Destino,$raiz)
        if (!$arquivo.EndsWith('.bundle') -or $arquivo.StartsWith($raiz,[StringComparison]::OrdinalIgnoreCase) -or
            (Test-Path -LiteralPath $arquivo)) { throw 'Use um arquivo .bundle novo fora do projeto.' }
        GitVps bundle create $arquivo "$base..refs/heads/$branch"
        GitVps bundle verify $arquivo
        Write-Host "Bundle $head para revisão. Nenhum envio."
        return
    }
    $origem=Confirmar-Origem
    if ($Acao -eq 'Enviar' -and !$ConfirmarEnvio) { throw 'Envio remoto exige -ConfirmarEnvio.' }
    $ssh=$origem -ceq "git@github.com:$repo.git"
    if ($ssh) {
        # A deploy key autentica o Git. Nenhum token de conta na máquina compartilhada.
        $ctx=@{Repositorio=$repo; Cabecalhos=@{
            Accept='application/vnd.github+json'; 'User-Agent'='imposition-vps'
        }}
    } else {
        $ctx=Get-ContextoGitHubEntrega -Repositorio $repo -Raiz $raiz
    }
    if (!$ctx) { throw 'Credencial GitHub indisponível. Use Exportar em ambiente somente leitura.' }
    $reg=[pscustomobject]@{Head=$head;Base=$base;Branch=$branch;Mensagem=(GitVps log -1 --format=%s);Pr=$null}
    $main=Invoke-ApiGitHubEntrega $ctx -Caminho '/branches/main'
    Confirmar-Protecao $main
    if ($Acao -eq 'Enviar') {
        if ($main.commit.sha -cne $base) { throw 'Main desatualizada.' }
        if (@(GitVps ls-remote --tags origin "refs/tags/v$versao").Count) { throw 'Versão já utilizada.' }
        $ref="refs/heads/$branch"
        $existing=@(GitVps ls-remote --heads origin $ref)
        if ($existing.Count -eq 0) {
            GitVps -c remote.origin.mirror=false -c push.followTags=false push --no-follow-tags --recurse-submodules=no origin "${head}:$ref"
        } elseif (($existing[0] -split '\s+')[0] -cne $head) {
            throw 'Branch remota já contém outro commit.'
        }
        $enviada=@(GitVps ls-remote --exit-code --heads origin $ref)
        if ($enviada.Count -ne 1 -or ($enviada[0] -split '\s+')[0] -cne $head) { throw 'SHA remoto divergente.' }
        if ($ssh) {
            Write-Host "Branch conferida $head. Abra ou consulte o PR em rascunho pelo GitHub:"
            Write-Host "https://github.com/$repo/compare/main...${branch}?expand=1"
            Write-Host 'AGUARDANDO_INTEGRACAO'
            return
        }
        $pr=Get-PrFrontendEntrega $ctx $reg -Criar
        if ($pr.base.sha -cne $base -or !$pr.draft -or $pr.state -ne 'open') { throw 'Verifique o PR e a base antes de prosseguir.' }
        Write-Host "Rascunho $($pr.html_url) | $head | integração pendente"
        return
    }
    $pr=Get-PrFrontendEntrega $ctx $reg
    if (!$pr -or !$pr.merged_at -or $pr.merge_commit_sha -cne $main.commit.sha) { throw 'PR ainda não integrado na ponta da main.' }
    $sha=$main.commit.sha
    if ($sha -cnotmatch '^[a-f0-9]{40}$' -or (GitVps rev-parse origin/main) -cne $sha -or
        (GitVps rev-list --parents -n 1 $sha) -cne "$sha $base $head" -or
        (GitVps rev-parse "$sha^{tree}") -cne (GitVps rev-parse "$head^{tree}")) {
        throw 'Confira o fetch da main, os pais e a árvore do merge revisado.'
    }
    $ci=Invoke-ApiGitHubEntrega $ctx -Caminho "/commits/$head/check-runs?per_page=100"
    $gate=$ci.check_runs | Where-Object {
        $_.name -ceq 'Windows - seguranca e recuperacao' -and $_.app.id -eq 15368 -and $_.head_sha -ceq $head
    } | Sort-Object id -Descending | Select-Object -First 1
    if ($gate.status -ne 'completed' -or $gate.conclusion -ne 'success') { throw 'CI do PR sem confirmação.' }
    $checks=Invoke-ApiGitHubEntrega $ctx -Caminho "/commits/$sha/check-runs"
    $pages=$checks.check_runs | Where-Object {
        $_.name -ceq 'Cloudflare Pages' -and $_.app.id -eq 85455 -and $_.head_sha -ceq $sha
    } | Sort-Object id -Descending | Select-Object -First 1
    if ($pages.conclusion -ne 'success' -or $pages.status -ne 'completed') { throw 'Cloudflare Pages sem confirmação.' }
    foreach ($alvo in Get-AlvosPublicosEntrega -Caminhos $arquivos) {
        $esperado=Get-HashTextoNormalizado ([IO.File]::ReadAllText((Join-Path $raiz $alvo.Local)))
        foreach ($site in 'https://imposition.ai-ideal.com.br','https://imposicao.pages.dev') {
            $rota=$alvo.Publico -creplace '\.html$',''
            $res=Invoke-WebRequest -Uri "$site${rota}?_entrega=$sha" -TimeoutSec 30 -MaximumRedirection 0
            if ($res.StatusCode -ne 200 -or (Get-HashTextoNormalizado ([Text.Encoding]::UTF8.GetString($res.RawContentStream.ToArray()))) -cne $esperado) {
                throw "Conteúdo divergente em $site$($alvo.Publico)"
            }
            Write-Host "Conferido $site$($alvo.Publico) $esperado"
        }
    }
    if ((Invoke-ApiGitHubEntrega $ctx -Caminho '/branches/main').commit.sha -cne $sha) {
        throw 'Main avançou durante a conferência.'
    }
    Write-Host "Commit integrado e conteúdo público conferido $sha"
    if ($ConfirmarTag) { Publicar-TagConferida $sha $versao }
} finally { Pop-Location }
