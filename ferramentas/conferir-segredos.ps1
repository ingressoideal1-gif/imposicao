param([switch]$TodosRastreados)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Publicacao.psm1') -Force

function Read-BlobGit {
    param([IO.BinaryReader]$Leitor)

    $cabecalho = [Text.StringBuilder]::new()
    while ($cabecalho.Length -lt 128) {
        $byte = $Leitor.BaseStream.ReadByte()
        if ($byte -lt 0) { throw 'Leitura incompleta de arquivo selecionado.' }
        if ($byte -eq 10) { break }
        [void]$cabecalho.Append([char]$byte)
    }

    $tamanho = 0
    if ($byte -ne 10 -or $cabecalho.ToString() -cnotmatch '^(?:[0-9a-f]{40}|[0-9a-f]{64}) blob (\d+)$' -or
        -not [int]::TryParse($Matches[1], [ref]$tamanho)) {
        throw 'Nao foi possivel ler blob do arquivo selecionado.'
    }
    $bytes = $Leitor.ReadBytes($tamanho)
    if ($bytes.Length -ne $tamanho -or $Leitor.BaseStream.ReadByte() -ne 10) {
        throw 'Leitura incompleta de arquivo selecionado.'
    }
    return [Text.Encoding]::UTF8.GetString($bytes)
}

$prefixo = ':'
$utf8 = [Text.UTF8Encoding]::new($false)
$codificacao = [Console]::OutputEncoding
try {
    [Console]::OutputEncoding = $utf8
    if ($TodosRastreados) {
        $lista = (git ls-files -z) -join "`n"
    } else {
        $lista = (git diff --cached --name-only --diff-filter=ACM -z) -join "`n"
    }
    if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel selecionar arquivos Git.' }
} finally {
    [Console]::OutputEncoding = $codificacao
}
$arquivos = @($lista -split "`0" | Where-Object {
    $_ -match '\.(py|js|mjs|ts|ps1|psm1|md|yml|yaml|html|css|spec|sql)$' -or
    $_ -in @('package.json','package-lock.json','permissoes_padroes.json')
})

$problemas = @()
if ($arquivos.Count -gt 0) {
    if ($TodosRastreados) {
        $commit = [string](git rev-parse --verify HEAD)
        if ($LASTEXITCODE -ne 0 -or $commit -cnotmatch '^(?:[0-9a-f]{40}|[0-9a-f]{64})$') {
            throw 'Nao foi possivel confirmar o commit Git.'
        }
        $prefixo = $commit + ':'
    }
    $inicio = [Diagnostics.ProcessStartInfo]::new()
    $inicio.FileName = (Get-Command git -CommandType Application | Select-Object -First 1).Source
    $inicio.Arguments = 'cat-file --batch'
    $inicio.WorkingDirectory = (Get-Location).ProviderPath
    $inicio.UseShellExecute = $false
    $inicio.RedirectStandardInput = $true
    $inicio.RedirectStandardOutput = $true
    $inicio.RedirectStandardError = $true
    $inicio.CreateNoWindow = $true
    $git = [Diagnostics.Process]::Start($inicio)
    $leitor = $null
    try {
        # O stderr pode conter detalhes de um blob ausente. Escoe sem exibir.
        $stderr = $git.StandardError.ReadToEndAsync()
        $entrada = $git.StandardInput.BaseStream
        $leitor = [IO.BinaryReader]::new([IO.BufferedStream]::new($git.StandardOutput.BaseStream))
        foreach ($arquivo in $arquivos) {
            if ($arquivo -match '[\r\n]') { throw 'Caminho Git invalido para leitura em lote.' }
            # Uma requisicao por vez evita bloquear os pipes. As respostas
            # seguem o tamanho em bytes, inclusive quando o blob contem LF/CRLF.
            $pedido = $utf8.GetBytes($prefixo + $arquivo + "`n")
            $entrada.Write($pedido, 0, $pedido.Length)
            $entrada.Flush()
            if (Find-SegredoNoTexto (Read-BlobGit $leitor)) { $problemas += $arquivo }
        }
        $entrada.Close()
        if ($leitor.BaseStream.ReadByte() -ne -1) { throw 'Resposta inesperada do leitor Git.' }
        $git.WaitForExit()
        $null = $stderr.GetAwaiter().GetResult()
        if ($git.ExitCode -ne 0) { throw 'Nao foi possivel concluir a leitura dos arquivos Git.' }
    } finally {
        # Um blob ausente interrompe o lote antes do fechamento normal.
        # Sinalize EOF ao cat-file antes de encerrar o lancador do Git no Windows.
        if (-not $git.HasExited) {
            $git.StandardInput.BaseStream.Close()
            if (-not $git.WaitForExit(2000)) { $git.Kill(); $git.WaitForExit() }
        }
        if ($leitor) { $leitor.Dispose() }
        $git.Dispose()
    }
}
if ($problemas.Count) {
    $problemas | ForEach-Object { Write-Output ('REVISAR_SEGREDO=' + $_) }
    throw 'Material suspeito em arquivos versionados; valores nao foram exibidos.'
}
Write-Output 'SEGREDOS_VERSIONADOS=nenhum detectado pelos padroes configurados'
