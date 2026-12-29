# Executado na raiz da release. O controlador fica em outro checkout.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$controle = Split-Path -Parent $PSScriptRoot
if ((git rev-parse HEAD) -cne $env:FONTE -or (git status --porcelain)) { throw 'Fonte inesperada' }
& "$PSScriptRoot/conferir-segredos.ps1" -TodosRastreados
python -m venv .venv
$python = (Resolve-Path .venv/Scripts/python.exe).Path
& $python -m pip install --only-binary :all: -r requirements-windows.lock -r "$PSScriptRoot/compilacao-windows.txt"
& $python -m pip check

$zip = Join-Path $env:RUNNER_TEMP 'wix.zip'
Invoke-WebRequest https://api.nuget.org/v3-flatcontainer/wix/3.14.1/wix.3.14.1.nupkg -OutFile $zip
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne '15d50463c73dce31fbea5440ac33af47e92d54d4188166d207e9e39577b8fe0f') {
    throw 'WiX divergente'
}
Expand-Archive -LiteralPath $zip -DestinationPath "$env:RUNNER_TEMP/wix"
# A linha 1.4 não aceita -WixBin. Use o script parametrizado da main com
# a versão verificada, sem editar os arquivos rastreados da release.
$script = [IO.File]::ReadAllText("$controle/compilar_msi.ps1")
$script = $script -replace 'NewProdPiloto_Oficial_v[0-9.]+\.msi', "NewProdPiloto_Oficial_v$env:VERSAO.msi"
Set-Content -LiteralPath ./msi-vps.ps1 -Value $script -Encoding utf8BOM
./build_agent.ps1
./msi-vps.ps1 -Python $python -WixBin "$env:RUNNER_TEMP/wix/tools"
./ferramentas/compilar-piloto.ps1 -Python $python -PermitirPainel
git diff --exit-code HEAD --
$msi = "dist/NewProdPiloto_Oficial_v$env:VERSAO.msi"
& $python "$PSScriptRoot/auditar_newprod_vps.py"
$sha = (Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash.ToLowerInvariant()
"sha256=$sha" >> $env:GITHUB_OUTPUT
"NewProd $env:VERSAO · fonte $env:FONTE · SHA-256 do MSI $sha" >> $env:GITHUB_STEP_SUMMARY
