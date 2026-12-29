if ((Get-Module Pester).Version.Major -lt 5) {
    Import-Module "$PSScriptRoot\..\ferramentas\EntregaSegura.psm1" -Force
} else {
    BeforeAll { Import-Module "$PSScriptRoot\..\ferramentas\EntregaSegura.psm1" -Force }
}

Describe 'Nome e escopo da entrega segura' {
    It 'normaliza um nome para branch e pasta' {
        ConvertTo-NomeEntrega ' Retorno para Arte 21396 ' | Should -Be 'retorno-para-arte-21396'
    }

    It 'recusa nome sem letras ou numeros' {
        $mensagem = ''
        try { ConvertTo-NomeEntrega '---' | Out-Null }
        catch { $mensagem = $_.Exception.Message }
        $mensagem | Should -Match 'letras ou numeros'
    }

    It 'detecta frontend sem deixar testes e docs criarem escopo misto' {
        Get-EscopoEntrega @('frontend/script.js', 'tests/arte_harness.js', 'docs/arte.md') |
            Should -Be 'Frontend'
    }

    It 'detecta mistura de frontend e Edge Functions' {
        Get-EscopoEntrega @('frontend/script.js', 'supabase/functions/painel/index.ts') |
            Should -Be 'Misto'
    }

    It 'detecta banco e NewProd como escopos especiais' {
        Get-EscopoEntrega @('sql/migracao.sql') | Should -Be 'Banco'
        Get-EscopoEntrega @('engine.py', 'tests/test_engine.py') | Should -Be 'NewProd'
    }

    It 'aceita somente caminhos coerentes com o escopo' {
        Test-CaminhoNoEscopo 'frontend/script.js' 'Frontend' | Should -Be $true
        Test-CaminhoNoEscopo 'tests/script_harness.js' 'Frontend' | Should -Be $true
        Test-CaminhoNoEscopo 'supabase/functions/painel/index.ts' 'Frontend' | Should -Be $false
        Test-CaminhoNoEscopo 'entrega-segura.ps1' 'Operacional' | Should -Be $true
        Test-CaminhoNoEscopo 'ferramentas/sincronizar_git.py' 'Operacional' | Should -Be $true
        Test-CaminhoNoEscopo 'ferramentas/outro_backend.py' 'Operacional' | Should -Be $false
        Get-EscopoEntrega @('entrega-segura.ps1', 'ferramentas/sincronizar_git.py') | Should -Be 'Operacional'
    }

    It 'barra artefatos de build' {
        Test-ArtefatoDeBuildEntrega 'dist/NewProd.exe' | Should -Be $true
        Test-ArtefatoDeBuildEntrega 'frontend/script.js' | Should -Be $false
    }

    It 'aceita as ferramentas de impacto somente no escopo operacional' {
        foreach ($arquivo in @('ferramentas/entrega_impacto.py', 'ferramentas/conferir_duas_versoes.py', '.github/workflows/integridade.yml',
            'ferramentas/entrega-vps.ps1', 'ferramentas/testar_linux.py', 'ferramentas/compilacao-windows.txt', '.github/workflows/vps.yml')) {
            Get-EscopoEntrega @($arquivo) | Should -Be 'Operacional'
            Test-CaminhoNoEscopo $arquivo 'Operacional' | Should -Be $true
            Test-CaminhoNoEscopo $arquivo 'Frontend' | Should -Be $false
        }
        Test-CaminhoNoEscopo 'AGENTS.md' 'Operacional' | Should -Be $true
    }
}

Describe 'Versao e cache dos assets' {
    It 'escolhe um numero maior que tags e HTML' {
        Get-ProximaVersaoEntrega -Tags @('v873', 'v875') `
            -ConteudosHtml @('<script src="x.js?v=874"></script>') | Should -Be 876
    }

    It 'lista apenas JS e CSS diretamente versionaveis' {
        $r = @(Get-AssetsVersionaveis @(
            'frontend/script.js', 'frontend/style.css', 'frontend/modulos/x.js', 'docs/x.md'
        ))
        $r.Count | Should -Be 2
        $r -contains 'frontend/script.js' | Should -Be $true
        $r -contains 'frontend/style.css' | Should -Be $true
    }

    It 'bumpa so o asset alterado em todas as paginas que o carregam' {
        $raiz = Join-Path $TestDrive 'cache'
        $frontend = Join-Path $raiz 'frontend'
        New-Item -ItemType Directory -Path $frontend | Out-Null
        [IO.File]::WriteAllText((Join-Path $frontend 'index.html'),
            '<script src="script.js?v=874"></script><script src="pedido.js?v=874"></script>',
            [Text.UTF8Encoding]::new($false))
        [IO.File]::WriteAllText((Join-Path $frontend 'producao.html'),
            '<script src="/script.js?v=874"></script>', [Text.UTF8Encoding]::new($false))

        $mudados = @(Update-ReferenciasDeAssets -Raiz $raiz `
            -Assets @('frontend/script.js') -Versao 875)
        $mudados.Count | Should -Be 2
        (Get-Content -Raw (Join-Path $frontend 'index.html')) | Should -Match 'script\.js\?v=875'
        (Get-Content -Raw (Join-Path $frontend 'index.html')) | Should -Match 'pedido\.js\?v=874'
        (Get-Content -Raw (Join-Path $frontend 'producao.html')) | Should -Match 'script\.js\?v=875'
        $bytes = [IO.File]::ReadAllBytes((Join-Path $frontend 'index.html'))
        ($bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) | Should -Be $false
    }

    It 'recusa asset carregado sem marcador de versao' {
        $raiz = Join-Path $TestDrive 'sem-versao'
        $frontend = Join-Path $raiz 'frontend'
        New-Item -ItemType Directory -Path $frontend | Out-Null
        Set-Content -Path (Join-Path $frontend 'index.html') -Value '<script src="script.js"></script>'
        $mensagem = ''
        try {
            Update-ReferenciasDeAssets -Raiz $raiz -Assets @('frontend/script.js') -Versao 875 |
                Out-Null
        } catch { $mensagem = $_.Exception.Message }
        $mensagem | Should -Match 'sem \?v=NNN'
    }

    It 'simula o bump sem modificar o HTML' {
        $raiz = Join-Path $TestDrive 'simular-cache'
        $frontend = Join-Path $raiz 'frontend'
        New-Item -ItemType Directory -Path $frontend | Out-Null
        $pagina = Join-Path $frontend 'index.html'
        [IO.File]::WriteAllText($pagina, '<script src="script.js?v=874"></script>',
            [Text.UTF8Encoding]::new($false))
        $antes = [IO.File]::ReadAllBytes($pagina)
        $mudados = @(Update-ReferenciasDeAssets -Raiz $raiz `
            -Assets @('frontend/script.js') -Versao 875 -Simular)
        $mudados | Should -Be @('frontend/index.html')
        [Convert]::ToBase64String([IO.File]::ReadAllBytes($pagina)) |
            Should -Be ([Convert]::ToBase64String($antes))
    }
}

Describe 'Prova publica' {
    It 'normaliza BOM e finais de linha antes do hash' {
        Get-HashTextoNormalizado ([char]0xFEFF + "linha1`r`nlinha2`r`n") |
            Should -Be (Get-HashTextoNormalizado "linha1`nlinha2`n")
    }

    It 'mapeia index, pagina e asset para URLs publicas' {
        $alvos = @(Get-AlvosPublicosEntrega `
            @('frontend/index.html', 'frontend/producao.html', 'frontend/script.js', 'tests/x.js') 875)
        $alvos.Count | Should -Be 3
        ($alvos | Where-Object Local -eq 'frontend/index.html').Publico | Should -Be '/'
        ($alvos | Where-Object Local -eq 'frontend/producao.html').Publico | Should -Be '/producao.html'
        ($alvos | Where-Object Local -eq 'frontend/script.js').Publico | Should -Be '/script.js?v=875'
    }
}

Describe 'Freios do orquestrador' {
    BeforeAll {
        $raiz = Split-Path -Parent $PSScriptRoot
        $script = Get-Content -Raw -Encoding UTF8 (Join-Path $raiz 'entrega-segura.ps1')
    }

    It 'nao usa comandos que descartam o checkout' {
        $script | Should -Not -Match 'git\s+(stash|reset|clean|checkout\s+--)'
    }

    It 'recusa main e separa NewProd e banco' {
        $script | Should -Match "branch -eq 'main'"
        $script | Should -Match 'nao distribui NewProd'
        $script | Should -Match 'SQL e banco remoto nunca entram neste comando'
    }

    It 'PR sem gh para aguardando integracao em vez de empurrar main' {
        $script | Should -Match 'AGUARDANDO_INTEGRACAO'
        $script | Should -Match "Integracao -eq 'PR'"
        $script | Should -Match "'push', 'origin', 'HEAD:main'"
    }

    It 'comprova Cloudflare e hash depois da integracao' {
        $integracao = $script.IndexOf('$script:IntegracaoConcluida = $true')
        $cloudflare = $script.IndexOf('Wait-CloudflarePages -Commit')
        $hash = $script.IndexOf('Test-ArquivosPublicos -Arquivos')
        $integracao | Should -BeGreaterThan -1
        ($cloudflare -gt $integracao) | Should -Be $true
        ($hash -gt $cloudflare) | Should -Be $true
    }
}

Describe 'CI e retomada da publicacao frontend' {
    BeforeAll {
        $raiz = Split-Path -Parent $PSScriptRoot
        Import-Module (Join-Path $raiz 'ferramentas\EntregaSeguraGitHub.psm1') -Force
        $tokens = $null
        $erros = $null
        $ast = [Management.Automation.Language.Parser]::ParseFile((Join-Path $raiz 'entrega-segura.ps1'), [ref]$tokens, [ref]$erros)
        foreach ($funcao in $ast.FindAll({
            param($no)
            $no -is [Management.Automation.Language.FunctionDefinitionAst] -and
                $no.Name -in @('Invoke-FluxoFrontendPr', 'Invoke-Etapa', 'Assert-SnapshotFrontend', 'Assert-BaseFrontendAtual',
                    'Assert-DestinoPushFrontend', 'ConvertFrom-RemoteGitHub',
                    'Save-RegistroFrontend', 'Invoke-ProvasLocaisFrontend', 'Complete-PublicacaoFrontend', 'Write-JsonEntrega',
                    'Get-ProvaPacoteFrontend', 'Get-HashBytes', 'Publish-TagFrontendConferida')
        }, $false)) {
            . ([scriptblock]::Create($funcao.Extent.Text))
        }
        function Invoke-Git {
            param([string[]]$Argumentos)
            throw 'O ensaio exige Git simulado.'
        }
    }

    It 'nao aceita CI de outra base ainda que o SHA da branch seja o mesmo' {
        Mock Invoke-ApiGitHubEntrega -ModuleName EntregaSeguraGitHub {
            @{ workflow_runs = @(@{ id = 7; event = 'pull_request'; head_sha = 'head'; status = 'completed'; conclusion = 'success'
                pull_requests = @(@{ number = 1; base = @{ sha = 'outra-base' }; head = @{ sha = 'head' } }) }) }
        }
        $registro = @{ Pr = 1; Head = 'head'; Base = 'base' }
        Get-CiFrontendEntrega @{ Repositorio = 'teste/repo' } $registro | Should -BeNullOrEmpty
    }

    It 'recusa check pulado ainda que o workflow seja verde' {
        Mock Invoke-ApiGitHubEntrega -ModuleName EntregaSeguraGitHub {
            @{ workflow_runs = @(@{ id = 7; run_attempt = 2; event = 'pull_request'; head_sha = 'head'; status = 'completed'; conclusion = 'success'
                pull_requests = @(@{ number = 1; base = @{ sha = 'base' }; head = @{ sha = 'head' } }) }) }
        } -ParameterFilter { $Caminho -like '/actions/workflows/*' }
        Mock Invoke-ApiGitHubEntrega -ModuleName EntregaSeguraGitHub {
            @{ jobs = @(@{ name = 'Windows - seguranca e recuperacao'; status = 'completed'; conclusion = 'skipped' }) }
        } -ParameterFilter { $Caminho -like '/actions/runs/7/attempts/2/*' }
        { Get-CiFrontendEntrega @{ Repositorio = 'teste/repo' } @{ Pr = 1; Head = 'head'; Base = 'base' } } |
            Should -Throw '*sem sucesso explicito*'
    }

    It 'aceita apenas os cinco checks bem-sucedidos da tentativa selecionada' {
        Mock Invoke-ApiGitHubEntrega -ModuleName EntregaSeguraGitHub {
            @{ workflow_runs = @(@{ id = 7; run_attempt = 2; event = 'pull_request'; head_sha = 'head'; status = 'completed'; conclusion = 'success'
                pull_requests = @(@{ number = 1; base = @{ sha = 'base' }; head = @{ sha = 'head' } }) }) }
        } -ParameterFilter { $Caminho -like '/actions/workflows/*' }
        Mock Invoke-ApiGitHubEntrega -ModuleName EntregaSeguraGitHub {
            $nomes = @('Windows - seguranca e recuperacao', 'Piloto - consulta autenticada sem escrita',
                'NewProd e Piloto - producao', 'NewProd e Piloto - piloto', 'NewProd e Piloto - oficial')
            @{ jobs = @($nomes | ForEach-Object { @{ name = $_; status = 'completed'; conclusion = 'success' } }) }
        } -ParameterFilter { $Caminho -like '/actions/runs/7/attempts/2/*' }
        $resultado = Get-CiFrontendEntrega @{ Repositorio = 'teste/repo' } @{ Pr = 1; Head = 'head'; Base = 'base' }
        $resultado.Id | Should -Be 7
        $resultado.Tentativa | Should -Be 2
    }

    It 'preserva recibos atomicos e detecta alteracao nos bytes do pacote' {
        $pasta = Join-Path $TestDrive 'prova-piloto'
        $destino = Join-Path $pasta 'painel'
        New-Item -ItemType Directory -Path $destino -Force | Out-Null
        $asset = Join-Path $destino 'index.html'
        Set-Content -LiteralPath $asset -Value 'antes'
        $recibo = Join-Path $pasta 'resultado-entrega.json'
        Write-JsonEntrega $recibo @{ destino = $destino; acao = 'painel' }
        $prova = Get-ProvaPacoteFrontend $pasta
        $prova | Should -Match '^[a-f0-9]{64}$'
        Set-Content -LiteralPath $asset -Value 'depois'
        (Get-ProvaPacoteFrontend $pasta) | Should -Not -Be $prova
        Write-JsonEntrega $recibo @{ destino = $TestDrive }
        Get-ProvaPacoteFrontend $pasta | Should -BeNullOrEmpty
    }

    It 'reconhece a tag anotada do mesmo merge em vez de enviar de novo' {
        Mock Invoke-Git { "111 refs/tags/v100"; "222 refs/tags/v100^{}" }
        Publish-TagFrontendConferida @{ Versao = 100; Integrado = '222' }
        Should -Invoke Invoke-Git -Times 0 -ParameterFilter { $Argumentos[0] -eq 'push' }
        { Publish-TagFrontendConferida @{ Versao = 100; Integrado = '333' } } | Should -Throw '*outro resultado*'
    }

    It 'recusa pushurl adicional ou divergente do repositorio conferido' {
        Mock Invoke-Git { 'git@github.com:teste/repo.git' }
        { Assert-DestinoPushFrontend 'teste/repo' } | Should -Not -Throw
        Mock Invoke-Git { 'https://github.com/teste/repo.git'; 'https://github.com/fora/repo.git' }
        { Assert-DestinoPushFrontend 'teste/repo' } | Should -Throw '*destino de push*'
    }

    Context 'publicacao isolada com servicos simulados' {
        BeforeEach {
            $script:Tempos = [Collections.Generic.List[object]]::new()
            $script:TimeoutIntegracaoSegundos = 0
            $script:historicoEntrega = [Collections.Generic.List[string]]::new()
            $script:ciAprovado = $false
            $script:gerouMerge = $false
            $script:prPronto = $false
            $script:baseMudou = $false
            $script:basePr = 'base'
            Mock Assert-SnapshotFrontend {}
            Mock Assert-DestinoPushFrontend {}
            Mock Assert-BaseFrontendAtual { if ($script:baseMudou) { throw 'Base mudou.' } }
            Mock Save-RegistroFrontend {}
            Mock Get-PrFrontendEntrega {
                if ($Criar) { $script:historicoEntrega.Add('rascunho') }
                if ($Criar -or $Registro.Pr) {
                    return [pscustomobject]@{ number = 1; state = 'open'; draft = -not $script:prPronto; base = @{ sha = $script:basePr }; merged = $script:gerouMerge }
                }
            }
            Mock Invoke-Git { $script:historicoEntrega.Add('push') } -ParameterFilter { $Argumentos[0] -eq 'push' }
            Mock Invoke-ProvasLocaisFrontend {
                if ($SomenteConferir) { $script:historicoEntrega.Add('rever-provas') }
                else { $script:historicoEntrega.Add('conferir-provas') }
            }
            Mock Get-CiFrontendEntrega { if ($script:ciAprovado) { return @{ Id = 7 } } }
            Mock Set-PrFrontendPronto { $script:prPronto = $true; $script:historicoEntrega.Add('pronto') }
            Mock Complete-PublicacaoFrontend { $script:historicoEntrega.Add('provas-publicas'); return 0 }
            Mock Invoke-ApiGitHubEntrega {
                if ($Metodo -eq 'Put') {
                    $script:historicoEntrega.Add('merge')
                    $script:gerouMerge = $true
                    return @{ merged = $true }
                }
            }
            $registro = [pscustomobject]@{
                Head = 'head'; Branch = 'fix/caso'; Base = 'base'; SegredosUtc = '2026-12-09T15:00:00Z'
                Pr = $null; PrCriadoUtc = $null; Ci = $null
            }
            $contexto = @{ Repositorio = 'teste/repo' }
        }

        It 'abre o rascunho antes do trabalho local e retoma o mesmo PR sem novo push' {
            (Invoke-FluxoFrontendPr $registro $contexto) | Should -Be 2
            ($script:historicoEntrega -join ',') | Should -Be 'push,rascunho,conferir-provas'
            $script:ciAprovado = $true
            (Invoke-FluxoFrontendPr $registro $contexto) | Should -Be 0
            ($script:historicoEntrega -join ',') | Should -Be 'push,rascunho,conferir-provas,conferir-provas,rever-provas,pronto,merge,provas-publicas'
        }

        It 'nao libera PR quando a base mudou' {
            $registro.Pr = 1
            $script:baseMudou = $true
            { Invoke-FluxoFrontendPr $registro $contexto } | Should -Throw '*Base mudou*'
            $script:historicoEntrega.Count | Should -Be 0
        }

        It 'encerra a espera quando o PR ja aponta para outra base' {
            $registro.Pr = 1
            $script:basePr = 'base-nova'
            { Invoke-FluxoFrontendPr $registro $contexto } | Should -Throw '*mudou enquanto o CI*'
            ($script:historicoEntrega -join ',') | Should -Be 'conferir-provas'
        }

        It 'exige rascunho enquanto faltarem provas registradas' {
            $registro.Pr = 1
            $script:prPronto = $true
            { Invoke-FluxoFrontendPr $registro $contexto } | Should -Throw '*Volte o PR ao rascunho*'
            $script:historicoEntrega.Count | Should -Be 0
        }
    }
}

Describe 'Ensaio em repositorio temporario' {
    It 'preparar preserva checkout principal sujo e cria base em origin/main' {
        $fonte = Split-Path -Parent $PSScriptRoot
        $area = Join-Path $TestDrive 'ensaio'
        $principal = Join-Path $area 'ideal-imposition'
        $remoto = Join-Path $area 'origin.git'
        New-Item -ItemType Directory -Path $area | Out-Null
        & git init --bare $remoto | Out-Null
        & git init $principal | Out-Null
        & git -C $principal config user.email 'teste@example.invalid'
        & git -C $principal config user.name 'Teste Entrega Segura'
        New-Item -ItemType Directory -Path (Join-Path $principal 'frontend') | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $principal 'ferramentas') | Out-Null
        Copy-Item (Join-Path $fonte 'entrega-segura.ps1') $principal
        Copy-Item (Join-Path $fonte 'ferramentas\EntregaSegura.psm1') (Join-Path $principal 'ferramentas')
        Copy-Item (Join-Path $fonte 'ferramentas\EntregaSeguraGitHub.psm1') (Join-Path $principal 'ferramentas')
        Copy-Item (Join-Path $fonte 'ferramentas\Publicacao.psm1') (Join-Path $principal 'ferramentas')
        Set-Content (Join-Path $principal 'frontend\placeholder.txt') 'painel'
        New-Item -ItemType Directory -Path (Join-Path $principal 'tests') | Out-Null
        Set-Content -LiteralPath (Join-Path $principal 'tests/documentacao_harness.js') -Encoding Ascii -Value 'console.log("DOCS_AUTO");'
        Set-Content (Join-Path $principal 'README.md') 'base'
        & git -C $principal add .
        & git -C $principal commit -m 'base' | Out-Null
        & git -C $principal branch -M main
        & git -C $principal remote add origin $remoto
        & git -C $principal push -u origin main | Out-Null
        Set-Content (Join-Path $principal 'mudanca-local.txt') 'nao tocar'

        $comando = Join-Path $principal 'entrega-segura.ps1'
        $saida = @(& powershell -NoProfile -ExecutionPolicy Bypass -File $comando `
            preparar -Nome 'Teste Seguro' 2>&1)
        if ($LASTEXITCODE -ne 0) { Write-Host ($saida -join "`n") }
        $LASTEXITCODE | Should -Be 0
        ($saida -join "`n") | Should -Match 'ESTADO: PREPARADA'
        Test-Path (Join-Path $principal 'mudanca-local.txt') | Should -Be $true
        (& git -C $principal status --porcelain) | Should -Match 'mudanca-local.txt'

        $isolada = Join-Path $area 'ideal-imposition-teste-seguro'
        Test-Path $isolada | Should -Be $true
        (& git -C $isolada branch --show-current) | Should -Be 'fix/teste-seguro'
        (& git -C $isolada rev-parse HEAD) | Should -Be (& git -C $principal rev-parse origin/main)

        Set-Content (Join-Path $isolada 'docs.md') 'documentacao local'
        $antes = & git -C $principal rev-parse origin/main
        $simulacao = @(& powershell -NoProfile -ExecutionPolicy Bypass -File `
            (Join-Path $isolada 'entrega-segura.ps1') publicar -Escopo Documentacao `
            -Mensagem 'Documenta teste' -Simular -Detalhar 2>&1)
        if ($LASTEXITCODE -ne 0) { Write-Host ($simulacao -join "`n") }
        $LASTEXITCODE | Should -Be 0
        ($simulacao -join "`n") | Should -Match 'ESTADO: VALIDADA'
        ($simulacao -join "`n") | Should -Match 'DOCS_AUTO'
        (& git -C $principal rev-parse origin/main) | Should -Be $antes
        (& git -C $isolada status --porcelain) | Should -Match 'docs.md'

        $publicacao = @(& powershell -NoProfile -ExecutionPolicy Bypass -File `
            (Join-Path $isolada 'entrega-segura.ps1') publicar -Escopo Documentacao `
            -Mensagem 'Documenta teste' -Integracao Direta -Sim -Detalhar 2>&1)
        if ($LASTEXITCODE -ne 0) { Write-Host ($publicacao -join "`n") }
        $LASTEXITCODE | Should -Be 2
        ($publicacao -join "`n") | Should -Match 'ESTADO: PUBLICADA_E_VERIFICADA_SINCRONIA_PENDENTE'
        (& git -C $principal rev-parse origin/main) | Should -Not -Be $antes
        (& git -C $remoto rev-parse main) | Should -Be (& git -C $isolada rev-parse HEAD)
        Test-Path (Join-Path $principal 'mudanca-local.txt') | Should -Be $true

        $pagina = Join-Path $isolada 'frontend\index.html'
        $javascript = Join-Path $isolada 'frontend\script.js'
        [IO.File]::WriteAllText($pagina, '<script src="script.js?v=10"></script>',
            [Text.UTF8Encoding]::new($false))
        [IO.File]::WriteAllText($javascript, 'console.log("teste");',
            [Text.UTF8Encoding]::new($false))
        $paginaAntes = [Convert]::ToBase64String([IO.File]::ReadAllBytes($pagina))
        $mainAntes = & git -C $remoto rev-parse main
        $frontendSimulado = @(& powershell -NoProfile -ExecutionPolicy Bypass -File `
            (Join-Path $isolada 'entrega-segura.ps1') publicar -Escopo Frontend `
            -Mensagem 'Simula frontend' -Simular -Detalhar 2>&1)
        if ($LASTEXITCODE -ne 0) { Write-Host ($frontendSimulado -join "`n") }
        $LASTEXITCODE | Should -Be 0
        ($frontendSimulado -join [Environment]::NewLine) | Should -Match 'DOCS_AUTO'
        ($frontendSimulado -join "`n") | Should -Match 'Cache planejado em v11'
        [Convert]::ToBase64String([IO.File]::ReadAllBytes($pagina)) | Should -Be $paginaAntes
        (& git -C $remoto rev-parse main) | Should -Be $mainAntes
    }
}

Describe 'Atualizacao da base e commit local da entrega' {
    BeforeAll {
        function Invoke-GitEnsaio {
            param([string]$Raiz, [string[]]$Argumentos)

            $ErrorActionPreference = 'Continue'
            $encoding = [Console]::OutputEncoding
            try {
                [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
                $saida = @(& git -C $Raiz @Argumentos 2>&1)
                $codigo = $LASTEXITCODE
            } finally {
                [Console]::OutputEncoding = $encoding
            }
            if ($codigo -ne 0) {
                throw "Git do ensaio falhou ($($Argumentos -join ' ')): $($saida -join ' ')"
            }
            return $saida
        }

        function Invoke-AcaoEnsaio {
            param([string]$Raiz, [string]$Comando)

            $scriptEntrega = (Join-Path $Raiz 'entrega-segura.ps1').Replace("'", "''")
            $invocacao = "& '$scriptEntrega' $Comando" + [Environment]::NewLine + 'exit $LASTEXITCODE'
            $codificado = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($invocacao))
            $saida = @(& powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $codificado 2>&1)
            return [pscustomobject]@{
                Codigo = $LASTEXITCODE
                Texto = $saida -join [Environment]::NewLine
            }
        }

        function New-EntregaEnsaio {
            param([string]$Fonte, [string]$Area)

            $principal = Join-Path $Area 'ideal-imposition'
            $remoto = Join-Path $Area 'origin.git'
            $emissor = Join-Path $Area 'emissor'
            $hooks = Join-Path $Area 'hooks-vazios'
            New-Item -ItemType Directory -Path $Area, $hooks | Out-Null
            Invoke-GitEnsaio $Area @('init', '--bare', $remoto) | Out-Null
            Invoke-GitEnsaio $Area @('init', '-b', 'main', $principal) | Out-Null
            foreach ($pasta in @('frontend', 'ferramentas', 'docs', 'tests')) {
                New-Item -ItemType Directory -Path (Join-Path $principal $pasta) | Out-Null
            }
            foreach ($arquivo in @('entrega-segura.ps1', 'ferramentas/EntregaSegura.psm1', 'ferramentas/EntregaSeguraGitHub.psm1', 'ferramentas/Publicacao.psm1')) {
                Copy-Item -LiteralPath (Join-Path $Fonte $arquivo) -Destination (Join-Path $principal $arquivo)
            }
            Set-Content -LiteralPath (Join-Path $principal 'tests/documentacao_harness.js') -Encoding Ascii -Value 'console.log("DOCS_AUTO"); if (require("node:fs").existsSync("docs/sem-indice.md")) process.exit(1);'
            Set-Content -LiteralPath (Join-Path $principal '.gitignore') -Value '/docs/colisao.md'
            Set-Content -LiteralPath (Join-Path $principal 'frontend/index.html') -Value '<main>base</main><script src="script.js?v=10"></script>'
            Set-Content -LiteralPath (Join-Path $principal 'frontend/script.js') -Value 'console.log("base");'
            Set-Content -LiteralPath (Join-Path $principal 'ferramentas/entrega_impacto.py') -Value 'raise SystemExit(0)'
            Set-Content -LiteralPath (Join-Path $principal 'ferramentas/conferir_duas_versoes.py') -Value 'raise SystemExit(42)'
            Set-Content -LiteralPath (Join-Path $principal 'docs/alterar.md') -Value 'base alterar'
            Set-Content -LiteralPath (Join-Path $principal 'docs/remover.md') -Value 'base remover'
            Invoke-GitEnsaio $principal @('config', 'user.name', 'Teste Entrega Segura')
            Invoke-GitEnsaio $principal @('config', 'user.email', 'teste@example.invalid')
            Invoke-GitEnsaio $principal @('config', 'commit.gpgsign', 'false')
            Invoke-GitEnsaio $principal @('config', 'core.hooksPath', $hooks)
            Invoke-GitEnsaio $principal @('add', '.')
            Invoke-GitEnsaio $principal @('commit', '-m', 'base') | Out-Null
            Invoke-GitEnsaio $principal @('remote', 'add', 'origin', $remoto)
            Invoke-GitEnsaio $principal @('push', '-u', 'origin', 'main') | Out-Null

            $preparar = Invoke-AcaoEnsaio $principal 'preparar -Nome teste-git'
            if ($preparar.Codigo -ne 0) { throw $preparar.Texto }

            Invoke-GitEnsaio $Area @('clone', '--branch', 'main', $remoto, $emissor) | Out-Null
            Invoke-GitEnsaio $emissor @('config', 'user.name', 'Teste Entrega Segura')
            Invoke-GitEnsaio $emissor @('config', 'user.email', 'teste@example.invalid')
            Invoke-GitEnsaio $emissor @('config', 'commit.gpgsign', 'false')
            Invoke-GitEnsaio $emissor @('config', 'core.hooksPath', $hooks)
            Set-Content -LiteralPath (Join-Path $principal 'docs/alterar.md') -Value 'mudanca local principal'
            Set-Content -LiteralPath (Join-Path $principal 'mudanca-local.txt') -Value 'arquivo local principal'
            return [pscustomobject]@{
                Principal = $principal
                Isolada = Join-Path $Area 'ideal-imposition-teste-git'
                Remoto = $remoto
                Emissor = $emissor
                Base = Invoke-GitEnsaio $principal @('rev-parse', 'HEAD')
            }
        }

        function Add-AvancoRemoto {
            param($Ensaio, [string]$Arquivo = 'docs/upstream.md')

            Set-Content -LiteralPath (Join-Path $Ensaio.Emissor $Arquivo) -Value 'mudanca remota'
            Invoke-GitEnsaio $Ensaio.Emissor @('add', '-f', '--', $Arquivo)
            Invoke-GitEnsaio $Ensaio.Emissor @('commit', '-m', 'avanco remoto') | Out-Null
            Invoke-GitEnsaio $Ensaio.Emissor @('push', 'origin', 'main') | Out-Null
            return Invoke-GitEnsaio $Ensaio.Emissor @('rev-parse', 'HEAD')
        }
    }

    BeforeEach {
        $ensaio = New-EntregaEnsaio (Split-Path -Parent $PSScriptRoot) (Join-Path $TestDrive ([Guid]::NewGuid().ToString('N')))
    }

    It 'valida a documentacao uma vez mesmo com o teste declarado e bloqueia erros antes do commit' {
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'docs/alterar.md') -Value 'revisao'
        $ok = Invoke-AcaoEnsaio $ensaio.Isolada 'verificar -Escopo Documentacao -Teste .\tests\documentacao_harness.js'
        $ok.Codigo | Should -Be 0
        ([regex]::Matches($ok.Texto, 'DOCS_AUTO')).Count | Should -Be 1

        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'docs/sem-indice.md') -Value 'sem indice'
        $erro = Invoke-AcaoEnsaio $ensaio.Isolada "commitar -Escopo Documentacao -Mensagem 'Teste' -Arquivos @('docs/alterar.md','docs/sem-indice.md') -Sim"
        $erro.Codigo | Should -Not -Be 0
        $erro.Texto | Should -Match 'Teste Node falhou: tests/documentacao_harness.js'
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        (Invoke-GitEnsaio $ensaio.Isolada @('diff', '--cached', '--name-only')) | Should -BeNullOrEmpty
    }

    It 'simula e aplica o avanco direto somente na worktree isolada' {
        $estadoPrincipal = @(Invoke-GitEnsaio $ensaio.Principal @('status', '--porcelain')) -join ','
        $avanco = Add-AvancoRemoto $ensaio

        $simulacao = Invoke-AcaoEnsaio $ensaio.Isolada 'atualizar -Simular'
        $simulacao.Texto | Should -Match 'ESTADO: ATUALIZACAO_SIMULADA'
        $simulacao.Codigo | Should -Be 0
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'origin/main')) | Should -Be $avanco
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        (Test-Path -LiteralPath (Join-Path $ensaio.Isolada 'docs/upstream.md')) | Should -Be $false

        foreach ($tentativa in 1..2) {
            $atualizacao = Invoke-AcaoEnsaio $ensaio.Isolada 'atualizar'
            $atualizacao.Texto | Should -Match 'ESTADO: BASE_ATUALIZADA'
            $atualizacao.Codigo | Should -Be 0
            (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $avanco
        }
        (Get-Content -LiteralPath (Join-Path $ensaio.Isolada 'docs/upstream.md')) | Should -Be 'mudanca remota'
        (Invoke-GitEnsaio $ensaio.Principal @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        (@(Invoke-GitEnsaio $ensaio.Principal @('status', '--porcelain')) -join ',') | Should -Be $estadoPrincipal
        (Get-Content -LiteralPath (Join-Path $ensaio.Principal 'docs/alterar.md')) | Should -Be 'mudanca local principal'
        (Get-Content -LiteralPath (Join-Path $ensaio.Principal 'mudanca-local.txt')) | Should -Be 'arquivo local principal'
    }

    It 'preserva um arquivo modificado ou preparado ao bloquear o avanco' {
        Add-AvancoRemoto $ensaio | Out-Null
        $documento = Join-Path $ensaio.Isolada 'docs/alterar.md'
        Set-Content -LiteralPath $documento -Value 'trabalho em andamento'

        foreach ($preparado in @($false, $true)) {
            if ($preparado) {
                Invoke-GitEnsaio $ensaio.Isolada @('add', '--', 'docs/alterar.md')
            }
            $estadoAntes = @(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain')) -join ','
            $resultado = Invoke-AcaoEnsaio $ensaio.Isolada 'atualizar'
            $resultado.Codigo | Should -Be 1
            (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
            (@(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain')) -join ',') | Should -Be $estadoAntes
            (Get-Content -LiteralPath $documento) | Should -Be 'trabalho em andamento'
        }
    }

    It 'bloqueia historicos divergentes sem merge nem reescrita' {
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'docs/alterar.md') -Value 'mudanca independente'
        Invoke-GitEnsaio $ensaio.Isolada @('add', '--', 'docs/alterar.md')
        Invoke-GitEnsaio $ensaio.Isolada @('commit', '-m', 'mudanca independente') | Out-Null
        $antes = Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')
        $avanco = Add-AvancoRemoto $ensaio

        $resultado = Invoke-AcaoEnsaio $ensaio.Isolada 'atualizar'
        $resultado.Codigo | Should -Be 1
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $antes
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'origin/main')) | Should -Be $avanco
        (@(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain'))).Count | Should -Be 0
    }

    It 'preserva arquivo ignorado que colide com caminho novo de origin/main' {
        $colisao = Join-Path $ensaio.Isolada 'docs/colisao.md'
        Set-Content -LiteralPath $colisao -Value 'arquivo ignorado local'
        Add-AvancoRemoto $ensaio 'docs/colisao.md' | Out-Null
        (@(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain'))).Count | Should -Be 0

        $resultado = Invoke-AcaoEnsaio $ensaio.Isolada 'atualizar'
        $resultado.Codigo | Should -Be 1
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        (Get-Content -LiteralPath $colisao) | Should -Be 'arquivo ignorado local'
    }

    It 'simula e cria um unico commit com inclusao, alteracao e exclusao selecionadas' {
        $novo = "docs/novo [texto] e a$([char]0xE7)$([char]0xE3)o.md"
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada $novo) -Value 'novo documento'
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'docs/alterar.md') -Value 'documento alterado'
        Remove-Item -LiteralPath (Join-Path $ensaio.Isolada 'docs/remover.md')
        Invoke-GitEnsaio $ensaio.Isolada @('add', '--', 'docs/alterar.md')
        $estadoAntes = @(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain')) -join ','
        $selecao = "commitar -Escopo Documentacao -Mensagem 'Documenta alteracoes' -Arquivos @('$novo','docs/alterar.md','docs/remover.md')"

        $simulacao = Invoke-AcaoEnsaio $ensaio.Isolada "$selecao -Simular"
        $simulacao.Texto | Should -Match 'ESTADO: VALIDADA'
        $simulacao.Codigo | Should -Be 0
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        (@(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain')) -join ',') | Should -Be $estadoAntes

        $commit = Invoke-AcaoEnsaio $ensaio.Isolada "$selecao -Sim"
        $commit.Texto | Should -Match 'ESTADO: COMMIT_LOCAL'
        $commit.Codigo | Should -Be 0
        $head = Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD^')) | Should -Be $ensaio.Base
        (Invoke-GitEnsaio $ensaio.Isolada @('log', '-1', '--format=%s')) | Should -Be 'Documenta alteracoes'
        $nomes = @(Invoke-GitEnsaio $ensaio.Isolada @('-c', 'core.quotePath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'))
        ($nomes -join ',') | Should -Be "docs/alterar.md,$novo,docs/remover.md"
        (@(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain'))).Count | Should -Be 0

        $repeticao = Invoke-AcaoEnsaio $ensaio.Isolada "$selecao -Sim"
        $repeticao.Texto | Should -Match 'ESTADO: VALIDADA'
        $repeticao.Codigo | Should -Be 0
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $head
        (Invoke-GitEnsaio $ensaio.Principal @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        ((Invoke-GitEnsaio $ensaio.Remoto @('for-each-ref', '--format=%(refname):%(objectname)')) -join ',') |
            Should -Be "refs/heads/main:$($ensaio.Base)"
    }

    It 'inclui no commit local o cache do HTML previamente staged' {
        $html = '<main>edicao staged</main><script src="script.js?v=10"></script>'
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'frontend/index.html') -Value $html
        Invoke-GitEnsaio $ensaio.Isolada @('add', '--', 'frontend/index.html') | Out-Null
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'frontend/script.js') -Value 'console.log("teste do bump");'
        $python = (Get-Command python -CommandType Application | Select-Object -First 1).Source.Replace("'", "''")

        $resultado = Invoke-AcaoEnsaio $ensaio.Isolada "publicar -Escopo Frontend -Mensagem 'Publica edicao' -Python '$python' -Sim"
        $resultado.Texto | Should -Match 'Entrega bloqueada por regressao na producao ou Piloto'
        $resultado.Codigo | Should -Be 1
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD^')) | Should -Be $ensaio.Base
        (Invoke-GitEnsaio $ensaio.Isolada @('show', 'HEAD:frontend/index.html')) |
            Should -Be ($html -replace 'v=10', 'v=11')
        (@(Invoke-GitEnsaio $ensaio.Isolada @('status', '--porcelain'))).Count | Should -Be 0
        ((Invoke-GitEnsaio $ensaio.Remoto @('for-each-ref', '--format=%(refname):%(objectname)')) -join ',') |
            Should -Be "refs/heads/main:$($ensaio.Base)"
    }

    It 'recusa arquivo preparado fora da selecao sem modificar o indice' {
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'docs/alterar.md') -Value 'arquivo selecionado'
        Set-Content -LiteralPath (Join-Path $ensaio.Isolada 'docs/remover.md') -Value 'trabalho fora da selecao'
        Invoke-GitEnsaio $ensaio.Isolada @('add', '--', 'docs/remover.md')
        $indiceAntes = Invoke-GitEnsaio $ensaio.Isolada @('write-tree')

        $resultado = Invoke-AcaoEnsaio $ensaio.Isolada "commitar -Escopo Documentacao -Mensagem 'Documenta alteracoes' -Arquivos @('docs/alterar.md') -Sim"
        $resultado.Codigo | Should -Be 1
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        (Invoke-GitEnsaio $ensaio.Isolada @('write-tree')) | Should -Be $indiceAntes
    }

    It 'recusa preparar o arquivo se o conteudo do indice difere da pasta' {
        $documento = Join-Path $ensaio.Isolada 'docs/alterar.md'
        Set-Content -LiteralPath $documento -Value 'versao preparada'
        Invoke-GitEnsaio $ensaio.Isolada @('add', '--', 'docs/alterar.md')
        $indiceAntes = Invoke-GitEnsaio $ensaio.Isolada @('write-tree')
        Set-Content -LiteralPath $documento -Value 'base alterar'

        $resultado = Invoke-AcaoEnsaio $ensaio.Isolada "commitar -Escopo Documentacao -Mensagem 'Documenta alteracoes' -Arquivos @('docs/alterar.md') -Sim"
        $resultado.Codigo | Should -Be 1
        (Invoke-GitEnsaio $ensaio.Isolada @('rev-parse', 'HEAD')) | Should -Be $ensaio.Base
        (Invoke-GitEnsaio $ensaio.Isolada @('write-tree')) | Should -Be $indiceAntes
        (Get-Content -LiteralPath $documento) | Should -Be 'base alterar'
    }
}
