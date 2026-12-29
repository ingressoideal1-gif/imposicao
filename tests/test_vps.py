"""Validação com arquivos públicos sintéticos, sem chamar a API do GitHub."""
from pathlib import Path
import os
import shutil
import subprocess
import pytest

from ferramentas.testar_linux import selecionar

ROOT = Path(__file__).resolve().parents[1]


def test_selecao_linux():
    itens = selecionar("motor", ROOT)
    assert "tests/test_engine_dual_vdp.py" in itens
    assert "tests/test_gdi_id_spool.py" in itens
    assert set(ROOT.glob("tests/test_engine_*.py")) <= {ROOT / p for p in itens}
    assert "tests/test_control_integridade_browser.py" in selecionar("navegador", ROOT)
    assert selecionar("completa", ROOT) == ["tests"]


def test_selecao_exige_arquivos(tmp_path):
    with pytest.raises(ValueError, match="ausente"):
        selecionar("motor", tmp_path)


def test_workflow_nao_concede_escrita_nem_publica():
    texto = (ROOT / ".github/workflows/vps.yml").read_text(encoding="utf-8")
    assert "contents: read" in texto
    assert "contents: write" not in texto
    assert "pull_request_target" not in texto
    assert "secrets." not in texto
    assert "publicar-oficial" not in texto
    assert "workflow_dispatch' && github.ref == 'refs/heads/main'" in texto
    assert "dist/*" not in texto
    assert "workflow_call:" in texto
    gate = (ROOT / ".github/workflows/integridade.yml").read_text(encoding="utf-8")
    assert "uses: ./.github/workflows/vps.yml" in gate
    assert "needs.vps.result" in gate
    assert '[[ "$EXIGIR_VPS" == true && "$RESULTADO_VPS" != success ]]' in gate
    for etapa in ("testar_linux.py motor", "testar_linux.py navegador",
                  "build_agent.ps1", "compilar_msi.ps1", "compilar-piloto.ps1"):
        assert etapa in texto


@pytest.fixture
def projeto(tmp_path):
    if not shutil.which("pwsh"):
        pytest.skip("O teste de entrega exige PowerShell 7 e também roda no job Windows.")
    root = tmp_path / "imposition teste"
    root.mkdir()
    (root / "ferramentas").mkdir()
    for nome in ("entrega-vps.ps1", "EntregaSegura.psm1", "EntregaSeguraGitHub.psm1",
                 "conferir-segredos.ps1", "Publicacao.psm1"):
        shutil.copyfile(ROOT / "ferramentas" / nome, root / "ferramentas" / nome)
    (root / "tests").mkdir()
    (root / "tests/documentacao_harness.js").write_text("process.exit(0)")
    (root / "frontend").mkdir()
    (root / "frontend/app.js").write_text("const teste = 1;\n", newline="\n")
    (root / "frontend/index.html").write_text('<script src="app.js?v=3"></script>\n', newline="\n")
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=root, text=True).strip()
    git("init", "-q", "-b", "main")
    git("config", "user.name", "Teste")
    git("config", "user.email", "teste@example.invalid")
    git("config", "commit.gpgsign", "false")
    git("config", "core.autocrlf", "false")
    git("add", "frontend", "tests", "ferramentas")
    git("commit", "-qm", "base")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    git("checkout", "-qb", "vps/teste")
    (root / "frontend/app.js").write_text("const teste = 2;\n", newline="\n")
    return root, git


def rodar(root, *args, sucesso=True):
    r = subprocess.run(["pwsh", "-NoProfile", "-NonInteractive", "-File",
                        "ferramentas/entrega-vps.ps1", *args],
                       cwd=root, text=True, encoding="utf8", errors="replace",
                       env={**os.environ, "GIT_ALLOW_PROTOCOL": "file", "GIT_TERMINAL_PROMPT": "0"},
                       capture_output=True, timeout=45)
    assert (r.returncode == 0) is sucesso, (r.stdout + r.stderr)[-1400:]
    return r.stdout + r.stderr


def test_plano_cache_bundle_sem_push(projeto, tmp_path):
    root, git = projeto
    html = root / "frontend/index.html"
    assert "v4" in rodar(root, "Plano")
    assert "app.js?v=3" in html.read_text()
    rodar(root, "Cache")
    assert "app.js?v=4" in html.read_text()
    git("commit", "-qam", "alteracao")
    destino = tmp_path / "proposta.bundle"
    rodar(root, "Exportar", "-Destino", str(destino))
    assert git("bundle", "list-heads", str(destino)).split() == [
        git("rev-parse", "HEAD"), "refs/heads/vps/teste"]
    antes = destino.read_bytes()
    rodar(root, "Exportar", "-Destino", str(destino), sucesso=False)
    assert destino.read_bytes() == antes
    assert "origin" in rodar(root, "Enviar", sucesso=False)
    assert not git("remote")
    git("remote", "add", "origin", "https://github.com/ingressoideal1-gif/imposicao.git")
    assert "ConfirmarEnvio" in rodar(root, "Enviar", sucesso=False)


def test_bloqueia_main_e_mudanca_mista(projeto):
    root, git = projeto
    git("checkout", "-q", "main")
    assert "branch vps" in rodar(root, "Plano", sucesso=False)
    git("checkout", "-q", "vps/teste")
    (root / "app.py").write_text("print('teste')")
    git("add", "app.py")
    assert "Escopo recusado" in rodar(root, "Plano", sucesso=False)


def test_bloqueia_cache_antigo(projeto, tmp_path):
    root, git = projeto
    git("commit", "-qam", "sem atualizar cache")
    destino = tmp_path / "invalido.bundle"
    assert "Cache divergente" in rodar(root, "Exportar", "-Destino",
                                      str(destino), sucesso=False)
    assert not destino.exists()


def test_rejeita_main_desprotegida_antes_do_push(projeto):
    root, git = projeto
    rodar(root, "Cache")
    git("commit", "-qam", "alteracao")
    git("remote", "add", "origin", "https://github.com/ingressoideal1-gif/imposicao.git")
    # Somente o módulo no repositório sintético responde pela API.
    # A cópia é preparada antes do teste do envio, sem usar credenciais.
    modulo = root / "ferramentas/EntregaSeguraGitHub.psm1"
    modulo.write_text("""
function Get-ContextoGitHubEntrega { return @{ Repositorio = 'teste' } }
function Invoke-ApiGitHubEntrega {
    param($Contexto, $Caminho)
    if ($Caminho -ne '/branches/main') { throw 'endpoint nao previsto' }
    return @{protected=$false;commit=@{sha=(git rev-parse origin/main)}}
}
""", encoding="utf-8", newline="\n")
    # Reconstruir o cenário com a API simulada já presente na base.
    git("add", "ferramentas/EntregaSeguraGitHub.psm1")
    git("commit", "-qm", "ambiente de teste")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    (root / "frontend/app.js").write_text("const teste = 3;\n", newline="\n")
    rodar(root, "Cache")
    git("commit", "-qam", "tentativa")
    assert "Main sem" in rodar(root, "Enviar", "-ConfirmarEnvio", sucesso=False)


def test_fluxo_ssh_sem_token_pr_merge_e_tag(projeto, tmp_path, monkeypatch):
    """Simula a API, os dois sites e o transporte, mantendo Git real em disco."""
    root, git = projeto
    destino = tmp_path / "remoto.git"
    git("init", "--bare", "-q", str(destino))
    monkeypatch.setenv("GIT_SINTETICO", str(destino))
    # O módulo sintético entra na base antes da mudança web.
    modulo = root / "ferramentas/EntregaSeguraGitHub.psm1"
    modulo.write_text(r"""
function global:git {
    $cmd=@($args)
    if ($cmd -contains 'push' -or $cmd -contains 'ls-remote') {
        $i=[array]::IndexOf($cmd,'origin')
        if ($i -lt 0) { throw 'Destino inesperado' }
        $cmd[$i]=$env:GIT_SINTETICO
    }
    & (Get-Command git -CommandType Application | Select-Object -First 1) @cmd
}
function Get-ContextoGitHubEntrega { throw 'Nao buscar credencial' }
function Invoke-ApiGitHubEntrega {
    param($Contexto, $Caminho)
    if ($Contexto.Cabecalhos.Authorization) { throw 'Token indevido' }
    $sha=git rev-parse origin/main
    $head=git rev-parse HEAD
    if ($Caminho -eq '/branches/main') {
        $app=if ($env:APP_ERRADO) { 1 } else { 15368 }
        $checks=@(@{context='Windows - seguranca e recuperacao';app_id=$app})
        return @{protected=$true;commit=@{sha=$sha};protection=@{
            enabled=$true;required_status_checks=@{checks=$checks;enforcement_level='everyone'}
        }}
    }
    if ($Caminho -like "/commits/$sha/check-runs*") {
        return @{check_runs=@(@{name='Cloudflare Pages';head_sha=$sha;app=@{id=85455};status='completed';conclusion='success'})}
    }
    if ($Caminho -like "/commits/$head/check-runs*") {
        return @{check_runs=@(@{name='Windows - seguranca e recuperacao';head_sha=$head;app=@{id=15368};status='completed';conclusion='success'})}
    }
    throw 'API inesperada'
}
function Get-PrFrontendEntrega {
    param($Contexto, $Registro, [switch]$Criar)
    if ($Criar) { throw 'Nao criar PR por API sem token' }
    return @{merged_at='2026-12-28';merge_commit_sha=(git rev-parse origin/main)}
}
function global:Invoke-WebRequest {
    param($Uri,$TimeoutSec,$MaximumRedirection)
    $caminho=([uri]$Uri).AbsolutePath.TrimStart('/')
    if (!$caminho) { $caminho='index.html' }
    $bytes=[IO.File]::ReadAllBytes((Join-Path (Get-Location).Path "frontend/$caminho"))
    if ($env:HASH_ERRADO -and $Uri -like '*pages.dev*') { $bytes=[byte[]]@(0) }
    return @{StatusCode=200;RawContentStream=[IO.MemoryStream]::new($bytes)}
}
""", encoding="utf-8", newline="\n")
    git("add", "ferramentas/EntregaSeguraGitHub.psm1")
    git("commit", "-qm", "simuladores")
    base = git("rev-parse", "HEAD")
    git("update-ref", "refs/remotes/origin/main", base)
    git("remote", "add", "origin", "git@github.com:ingressoideal1-gif/imposicao.git")
    rodar(root, "Cache")
    git("commit", "-qam", "web")
    head = git("rev-parse", "HEAD")
    monkeypatch.setenv("APP_ERRADO", "1")
    assert "Main sem" in rodar(root, "Enviar", "-ConfirmarEnvio", sucesso=False)
    assert not git("ls-remote", str(destino))
    monkeypatch.delenv("APP_ERRADO")
    for _ in range(2):
        log = rodar(root, "Enviar", "-ConfirmarEnvio")
        assert "/compare/main...vps/teste?expand=1" in log
        assert "AGUARDANDO_INTEGRACAO" in log
    assert git("ls-remote", str(destino)).split() == [head, "refs/heads/vps/teste"]
    merge = git("commit-tree", "HEAD^{tree}", "-p", base, "-p", head, "-m", "merge")
    git("update-ref", "refs/remotes/origin/main", merge)
    git("push", str(destino), f"{merge}:refs/heads/main")
    tag = ("Conferir", "-ConfirmarTag", "-VersaoEsperada", "4")
    monkeypatch.setenv("HASH_ERRADO", "1")
    assert "divergente" in rodar(root, *tag, sucesso=False)
    monkeypatch.delenv("HASH_ERRADO")
    assert "Commit integrado" in rodar(root, "Conferir")
    assert not git("ls-remote", "--tags", str(destino))
    for _ in range(2):
        assert "Tag anotada v4 conferida" in rodar(root, *tag)
    assert git("ls-remote", str(destino), "refs/tags/v4^{}").split()[0] == merge
