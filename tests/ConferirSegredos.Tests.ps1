Describe 'Conferencia de segredos versionados em lote' {
    BeforeAll {
        $script:scanner = Join-Path $PSScriptRoot '..\ferramentas\conferir-segredos.ps1'
        $script:tokenSintetico = ('sb' + 'p_' + ('7' * 40))

        function Invoke-GitSintetico {
            & git -C $raiz @args | Out-Null
            if ($LASTEXITCODE -ne 0) { throw 'Falha na preparacao do repositorio sintetico.' }
        }

        function Set-FixtureTexto {
            param([string]$Caminho, [string]$Texto)
            [IO.File]::WriteAllText((Join-Path $raiz $Caminho), $Texto, [Text.UTF8Encoding]::new($true))
        }

        function Invoke-ScannerSintetico {
            param([switch]$TodosRastreados)
            $diretorioAnterior = [Environment]::CurrentDirectory
            Push-Location -LiteralPath $raiz
            try {
                $saidas = [Collections.Generic.List[string]]::new()
                $falha = $false
                try {
                    & $script:scanner -TodosRastreados:$TodosRastreados |
                        ForEach-Object { $saidas.Add($_.ToString()) }
                } catch {
                    $falha = $true
                    $saidas.Add($_.Exception.Message)
                }
                return [pscustomobject]@{ Falha = $falha; Saida = ($saidas -join "`n") }
            } finally {
                Pop-Location
                [Environment]::CurrentDirectory = $diretorioAnterior
            }
        }
    }

    BeforeEach {
        $raiz = Join-Path $TestDrive ([guid]::NewGuid().ToString('N'))
        New-Item -Path $raiz -ItemType Directory | Out-Null
        Invoke-GitSintetico init --quiet
        Invoke-GitSintetico config core.hooksPath .git/hooks-fixture-ausentes
        Invoke-GitSintetico config core.autocrlf false
        Invoke-GitSintetico config commit.gpgsign false
        Invoke-GitSintetico config user.name 'Teste sintetico'
        Invoke-GitSintetico config user.email 'fixture@example.invalid'
        Set-FixtureTexto '.gitignore' ".env`n"
        Invoke-GitSintetico add -- .gitignore
        Invoke-GitSintetico commit --quiet -m 'Base sintetica'
    }

    It 'le somente blobs no indice e respeita a selecao de extensoes' {
        Set-FixtureTexto 'indice seguro.md' 'conteudo staged'
        Set-FixtureTexto 'binario.dat' $script:tokenSintetico
        Invoke-GitSintetico add -- 'indice seguro.md' 'binario.dat'
        Set-FixtureTexto 'indice seguro.md' $script:tokenSintetico
        Set-FixtureTexto '.env' $script:tokenSintetico

        $resultado = Invoke-ScannerSintetico
        if ($resultado.Falha -or $resultado.Saida -notmatch 'SEGREDOS_VERSIONADOS=') {
            throw 'A varredura deve aceitar o indice limpo.'
        }
    }

    It 'encontra segredos no indice em UTF-8 e CRLF sem exibir os valores' {
        $arquivo = 'exemplo ' + [char]0xE7 + '.md'
        $cabecalhoFalso = ('a' * 40) + ' blob 80'
        Set-FixtureTexto '0 primeiro.md' ($cabecalhoFalso + "`r`n" + [char]0xE7 + "`r`n")
        Set-FixtureTexto $arquivo ("linha anterior`r`n" + $script:tokenSintetico)
        Invoke-GitSintetico add -- '0 primeiro.md' $arquivo
        Set-FixtureTexto $arquivo 'worktree sem segredo'

        $resultado = Invoke-ScannerSintetico
        if (-not $resultado.Falha -or $resultado.Saida -notmatch ([regex]::Escape("REVISAR_SEGREDO=$arquivo")) -or
            $resultado.Saida.Contains($script:tokenSintetico)) {
            throw 'A varredura deve bloquear o blob staged e ocultar o valor.'
        }
    }

    It 'le HEAD em TodosRastreados mesmo com alteracao segura no indice' {
        Set-FixtureTexto 'historico.md' $script:tokenSintetico
        Invoke-GitSintetico add -- historico.md
        Invoke-GitSintetico commit --quiet -m 'Blob sintetico'
        Set-FixtureTexto 'historico.md' 'indice seguro'
        Invoke-GitSintetico add -- historico.md

        $resultado = Invoke-ScannerSintetico -TodosRastreados
        if (-not $resultado.Falha -or $resultado.Saida -notmatch 'REVISAR_SEGREDO=historico\.md' -or
            $resultado.Saida.Contains($script:tokenSintetico)) {
            throw 'A varredura integral deve bloquear o blob de HEAD e ocultar o valor.'
        }
    }

    It 'falha quando um caminho selecionado nao possui blob no commit' {
        Set-FixtureTexto 'fora de HEAD.md' 'arquivo so no indice'
        Invoke-GitSintetico add -- 'fora de HEAD.md'

        $resultado = Invoke-ScannerSintetico -TodosRastreados
        if (-not $resultado.Falha -or $resultado.Saida -notmatch 'Nao foi possivel ler blob' -or
            $resultado.Saida -match 'SEGREDOS_VERSIONADOS=') {
            throw 'Um blob ausente deve impedir qualquer conclusao de sucesso.'
        }
        # O leitor Git deve ter liberado o diretorio mesmo na excecao.
        Rename-Item -LiteralPath $raiz -NewName 'leitura-encerrada' -ErrorAction Stop
    }
}
