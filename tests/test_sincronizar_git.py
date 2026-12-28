"""Repositorios descartaveis verificam sincronizacao sem perder trabalho."""
import hashlib
import json
from pathlib import Path
import subprocess
import shutil
import sys

import pytest

from ferramentas import sincronizar_git as sync


def git(pasta, *args):
    return subprocess.check_output(['git', '-C', str(pasta), *args], stderr=subprocess.PIPE).decode().strip()


@pytest.fixture
def repos(tmp_path):
    remoto, publicador, principal = (tmp_path / n for n in ('origin.git', 'publicador', 'principal'))
    subprocess.run(['git', 'init', '--bare', str(remoto)], capture_output=True, check=True)
    subprocess.run(['git', 'init', '-b', 'main', str(publicador)], capture_output=True, check=True)
    git(publicador, 'config', 'user.email', 'teste@example.invalid')
    git(publicador, 'config', 'user.name', 'Teste Sincronia')
    (publicador / 'base.txt').write_text('base', encoding='utf-8')
    git(publicador, 'add', 'base.txt')
    git(publicador, 'commit', '-m', 'base')
    git(publicador, 'remote', 'add', 'origin', str(remoto))
    git(publicador, 'push', '-u', 'origin', 'main')
    subprocess.run(['git', 'clone', '-b', 'main', str(remoto), str(principal)], capture_output=True, check=True)
    git(principal, 'config', 'user.email', 'teste@example.invalid')
    git(principal, 'config', 'user.name', 'Teste Sincronia')
    return publicador, principal


def publicar(publicador, principal, nome='base.txt', conteudo='novo'):
    (publicador / nome).write_text(conteudo, encoding='utf-8')
    git(publicador, 'add', '-f', nome)
    git(publicador, 'commit', '-m', 'avanco remoto')
    git(publicador, 'push')
    git(principal, 'fetch', 'origin')


def test_consulta_detecta_pasta_atrasada_sem_alterar_seus_arquivos(repos):
    publicador, principal = repos
    publicar(publicador, principal)
    estado = sync.consultar(principal)
    assert (estado['adiante'], estado['atras']) == (0, 1)
    assert (principal / 'base.txt').read_text() == 'base'


def test_fast_forward_preserva_arquivo_nao_rastreado(repos, monkeypatch):
    publicador, principal = repos
    publicar(publicador, principal)
    (principal / 'rascunho.txt').write_text('preservar', encoding='utf-8')
    monkeypatch.setattr(sync, 'conferir_backup', lambda _: {})
    resultado = sync.alinhar(principal, 'backup-sintetico')
    assert resultado['estado'] == 'ALINHADO'
    assert (principal / 'base.txt').read_text() == 'novo'
    assert (principal / 'rascunho.txt').read_text() == 'preservar'


def test_modificacao_rastreada_bloqueia_sem_descartar(repos):
    publicador, principal = repos
    publicar(publicador, principal)
    anterior = git(principal, 'rev-parse', 'HEAD')
    (principal / 'base.txt').write_text('edicao local', encoding='utf-8')
    assert sync.alinhar(principal, 'nao-usar')['estado'] == 'BLOQUEADO'
    assert git(principal, 'rev-parse', 'HEAD') == anterior
    assert (principal / 'base.txt').read_text() == 'edicao local'


@pytest.mark.parametrize('ignorado', [False, True])
def test_colisao_com_arquivo_local_e_bloqueada(repos, ignorado):
    publicador, principal = repos
    nome = 'novo.local'
    if ignorado:
        (principal / '.git' / 'info' / 'exclude').write_text('*.local\n', encoding='utf-8')
    (principal / nome).write_text('original privado', encoding='utf-8')
    publicar(publicador, principal, nome)
    resultado = sync.alinhar(principal, 'nao-usar')
    assert resultado['estado'] == 'BLOQUEADO'
    assert any(nome in m for m in resultado['motivos'])
    assert (principal / nome).read_text() == 'original privado'


def test_commit_local_exclusivo_nao_e_reescrito(repos):
    publicador, principal = repos
    publicar(publicador, principal)
    (principal / 'local.txt').write_text('local', encoding='utf-8')
    git(principal, 'add', 'local.txt')
    git(principal, 'commit', '-m', 'trabalho local')
    anterior = git(principal, 'rev-parse', 'HEAD')
    assert sync.alinhar(principal, 'nao-usar')['estado'] == 'BLOQUEADO'
    assert git(principal, 'rev-parse', 'HEAD') == anterior


def test_colisao_com_nome_acentuado_nao_e_ocultada_por_escape_git(repos):
    publicador, principal = repos
    nome = ' relatório.txt'
    (principal / nome).write_text('privado', encoding='utf-8')
    publicar(publicador, principal, nome)
    assert sync.alinhar(principal, 'nao-usar')['estado'] == 'BLOQUEADO'
    assert (principal / nome).read_text(encoding='utf-8') == 'privado'


def test_outra_branch_no_mesmo_commit_nao_e_alinhada(repos):
    _, principal = repos
    git(principal, 'switch', '-c', 'rascunho')
    assert sync.alinhar(principal, 'nao-usar')['estado'] == 'BLOQUEADO'


def test_backup_adulterado_ou_ensaio_falho_nao_e_aceito(tmp_path):
    (tmp_path / 'snapshot.iib').write_bytes(b'pacote-sintetico')
    manifesto = {'algorithm': 'AES-256-GCM', 'sha256': '0' * 64}
    (tmp_path / 'manifesto.json').write_text(json.dumps(manifesto))
    (tmp_path / 'evidencia-restauracao.json').write_text('{"git_fsck":true}')
    with pytest.raises(ValueError, match='Hash'):
        sync.conferir_backup(tmp_path)
    manifesto['sha256'] = hashlib.sha256(b'pacote-sintetico').hexdigest()
    (tmp_path / 'manifesto.json').write_text(json.dumps(manifesto))
    (tmp_path / 'evidencia-restauracao.json').write_text('{"git_fsck":false}')
    with pytest.raises(ValueError, match='validado'):
        sync.conferir_backup(tmp_path)


@pytest.mark.skipif(sys.platform != 'win32', reason='Contrato do comando PowerShell Windows')
@pytest.mark.parametrize('aplicar', [False, True])
def test_entrega_segura_explica_pasta_atrasada_e_exige_backup(repos, aplicar):
    publicador, principal = repos
    publicar(publicador, principal)
    anterior = git(principal, 'rev-parse', 'HEAD')
    worktree = principal.parent / 'entrega'
    git(principal, 'worktree', 'add', '-b', 'entrega', str(worktree))
    fontes = Path(__file__).resolve().parents[1]
    shutil.copy2(fontes / 'entrega-segura.ps1', worktree)
    (worktree / 'ferramentas').mkdir()
    for nome in ('Publicacao.psm1', 'EntregaSegura.psm1', 'sincronizar_git.py'):
        shutil.copy2(fontes / 'ferramentas' / nome, worktree / 'ferramentas')
    comando = ['powershell.exe', '-NoProfile', '-NonInteractive', '-File',
               str(worktree / 'entrega-segura.ps1'), 'sincronizar', '-Python', sys.executable]
    if aplicar:
        comando += ['-BackupPrincipal', str(worktree / 'backup-ausente')]
    resultado = subprocess.run(comando, capture_output=True, timeout=60)
    assert resultado.returncode == (1 if aplicar else 2)
    assert (b'SINCRONIA_PENDENTE' in resultado.stdout if not aplicar else
            b'FALHA_ANTES_DA_PUBLICACAO' in resultado.stdout)
    assert git(principal, 'rev-parse', 'HEAD') == anterior
    assert (principal / 'base.txt').read_text() == 'base'


def preparar_config(repos):
    publicador, principal = repos
    publicar(publicador, principal, sync.CONFIG, 'base')
    git(principal, 'merge', '--ff-only', 'origin/main')
    config = principal / sync.CONFIG
    config.write_bytes(b'config local\r\n')
    return config


GUIAS = ('docs/11-Entregas/README.md', 'docs/13-Ideal-Control/README.md',
         'ferramentas/video/README.md')


def preparar_guias(repos):
    publicador, principal = repos
    for nome in GUIAS:
        arquivo = publicador / nome
        arquivo.parent.mkdir(parents=True)
        arquivo.write_bytes(b'guia original\n')
    git(publicador, 'add', *GUIAS)
    preparar_config(repos)
    for nome in GUIAS:
        (principal / nome).write_bytes(('edição local ' + nome + '\r\n').encode())
    return {nome: (principal / nome).read_bytes() for nome in (*GUIAS, sync.CONFIG)}


@pytest.mark.parametrize('caso', ['remoto', 'excluido', 'indice', 'outro-md'])
def test_guias_bloqueiam_conflito_ou_mudanca_fora_do_escopo(repos, caso, monkeypatch):
    publicador, principal = repos
    preparar_guias(repos)
    antes = git(principal, 'rev-parse', 'HEAD')
    if caso == 'excluido':
        (principal / GUIAS[0]).unlink()
    elif caso == 'indice':
        git(principal, 'add', GUIAS[1])
    elif caso == 'outro-md':
        publicar(publicador, principal, 'AGENTS.md')
        git(principal, 'merge', '--ff-only', 'origin/main')
        antes = git(principal, 'rev-parse', 'HEAD')
        (principal / 'AGENTS.md').write_bytes(b'instrucao local')
    publicar(publicador, principal, GUIAS[0] if caso == 'remoto' else 'base.txt')
    monkeypatch.setattr(sync, 'backup_automatico', lambda *args: pytest.fail('nao criar backup'))
    resultado = sync.alinhar(principal, automatico=True)
    assert resultado['estado'] == 'BLOQUEADO'
    if caso == 'remoto':
        assert GUIAS[0] in resultado['motivos'][0]
    assert git(principal, 'rev-parse', 'HEAD') == antes
    assert (principal / GUIAS[1]).read_text(encoding='utf-8').startswith('edição local')


@pytest.mark.skipif(sys.platform != 'win32', reason='Backup local com DPAPI')
def test_guias_e_config_preservados_e_recuperaveis_sem_commit(repos, monkeypatch, tmp_path):
    publicador, principal = repos
    monkeypatch.setenv('LOCALAPPDATA', str(tmp_path / 'perfil'))
    arquivos = preparar_guias(repos)
    publicar(publicador, principal)
    resultado = sync.alinhar(principal, automatico=True)
    assert resultado['estado'] == 'ALINHADO'
    assert git(principal, 'rev-parse', 'HEAD') == git(publicador, 'rev-parse', 'HEAD')
    assert not git(principal, 'diff', '--cached', '--name-only')
    with sync.ler_pacote(Path(resultado['backup'])) as pacote:
        for nome, esperado in arquivos.items():
            assert pacote.read(nome) == (principal / nome).read_bytes() == esperado
    assert not sync.bloqueios(principal, sync.consultar(principal))


@pytest.mark.skipif(sys.platform != 'win32', reason='Backup local com DPAPI')
@pytest.mark.parametrize('caso', ['durante', 'desatualizado', 'sem-guias'])
def test_guia_sem_cobertura_atual_bloqueia(repos, monkeypatch, tmp_path, caso):
    publicador, principal = repos
    monkeypatch.setenv('LOCALAPPDATA', str(tmp_path / 'perfil'))
    originais = preparar_guias(repos)
    publicar(publicador, principal)
    antes = git(principal, 'rev-parse', 'HEAD')
    verificar = sync.conferir_backup

    def editar(pasta):
        (principal / GUIAS[1]).write_bytes(b'nova edicao')
        return verificar(pasta)

    if caso == 'durante':
        monkeypatch.setattr(sync, 'conferir_backup', editar)
        resultado = sync.alinhar(principal, automatico=True)
    elif caso == 'sem-guias':
        pasta = sync.backup_automatico(principal, sync.consultar(principal), sync.config_local(principal), {})
        resultado = sync.alinhar(principal, pasta)
        assert 'nao cobre' in resultado['motivos'][0]
    else:
        pasta = sync.backup_automatico(principal, sync.consultar(principal), sync.config_local(principal))
        editar(pasta)
        resultado = sync.alinhar(principal, pasta)
    assert resultado['estado'] == 'BLOQUEADO'
    assert git(principal, 'rev-parse', 'HEAD') == antes
    esperado = originais[GUIAS[1]] if caso == 'sem-guias' else b'nova edicao'
    assert (principal / GUIAS[1]).read_bytes() == esperado


def test_commits_iguais_com_edicoes_locais_nao_exigem_backup(repos):
    config = preparar_config(repos)
    principal = repos[1]
    git(principal, 'add', sync.CONFIG)
    assert sync.alinhar(principal, automatico=True)['estado'] == 'ALINHADO'
    assert git(principal, 'diff', '--cached', '--name-only') == sync.CONFIG
    assert config.read_bytes() == b'config local\r\n'


@pytest.mark.parametrize('caso', ['conflito', 'indice', 'alvo', 'outra-edicao'])
def test_nao_avanca_nem_cria_backup_se_houver_risco(repos, caso):
    publicador, principal = repos
    config = preparar_config(repos)
    inicial = git(principal, 'rev-parse', 'HEAD')
    publicar(publicador, principal, sync.CONFIG if caso == 'conflito' else 'novo.txt')
    if caso == 'indice':
        git(principal, 'add', sync.CONFIG)
    if caso == 'outra-edicao':
        (principal / 'base.txt').write_bytes(b'alterado')
    resultado = sync.alinhar(principal, automatico=True, alvo=inicial if caso == 'alvo' else None)
    assert resultado['estado'] == 'BLOQUEADO'
    assert git(principal, 'rev-parse', 'HEAD') == inicial
    assert config.read_bytes() == b'config local\r\n'


def test_bloqueia_arquivo_ignorado_no_pai_de_caminho_novo(repos):
    publicador, principal = repos
    (principal / '.git/info/exclude').write_text('pasta\n')
    (principal / 'pasta').write_bytes(b'local')
    (publicador / 'pasta').mkdir()
    publicar(publicador, principal, 'pasta/arquivo.txt')
    assert sync.alinhar(principal, automatico=True)['estado'] == 'BLOQUEADO'
    assert (principal / 'pasta').read_bytes() == b'local'


def test_reconfere_alteracoes_durante_backup(repos, monkeypatch):
    publicador, principal = repos
    config = preparar_config(repos)
    anterior = git(principal, 'rev-parse', 'HEAD')
    publicar(publicador, principal)

    def alterar_config(_):
        config.write_bytes(b'nova edicao')
        return {}

    monkeypatch.setattr(sync, 'conferir_backup', alterar_config)
    assert sync.alinhar(principal, 'sintetico')['estado'] == 'BLOQUEADO'
    assert config.read_bytes() == b'nova edicao'
    assert git(principal, 'rev-parse', 'HEAD') == anterior


@pytest.mark.skipif(sys.platform != 'win32', reason='Backup local com DPAPI')
def test_publicacao_local_sincroniza_main_e_confere_backup(repos, monkeypatch, tmp_path):
    publicador, principal = repos
    config = preparar_config(repos)
    monkeypatch.setenv('LOCALAPPDATA', str(tmp_path / 'perfil'))
    fontes = Path(__file__).resolve().parents[1]
    for pasta in ('frontend', 'ferramentas', 'tests'):
        (publicador / pasta).mkdir()
    for nome in ('Publicacao.psm1', 'EntregaSegura.psm1', 'EntregaSeguraGitHub.psm1', 'sincronizar_git.py'):
        shutil.copy2(fontes / 'ferramentas' / nome, publicador / 'ferramentas')
    shutil.copy2(fontes / 'entrega-segura.ps1', publicador)
    (publicador / 'frontend/base.txt').write_bytes(b'base')
    (publicador / 'tests/documentacao_harness.js').write_bytes(b'console.log("teste");')
    git(publicador, 'add', '.')
    publicar(publicador, principal, 'guia.md')
    git(principal, 'merge', '--ff-only', 'origin/main')
    anterior = git(principal, 'rev-parse', 'HEAD')
    (principal / 'rascunho.local').write_bytes(b'preservar')
    entrega = tmp_path / 'entrega'
    git(principal, 'worktree', 'add', '-b', 'fix/teste-sync', str(entrega))
    (entrega / 'guia.md').write_bytes(b'atualizado')
    comando = ['pwsh.exe', '-NoProfile', '-NonInteractive', '-File',
               str(entrega / 'entrega-segura.ps1'), 'publicar', '-Escopo', 'Documentacao',
               '-Mensagem', 'Teste', '-Integracao', 'Direta', '-Sim', '-Python', sys.executable]
    resultado = subprocess.run(comando, capture_output=True, timeout=90)
    assert resultado.returncode == 0, (resultado.stdout + resultado.stderr).decode(errors='replace')
    assert b'ESTADO: PUBLICADA_E_VERIFICADA' in resultado.stdout
    assert git(principal, 'rev-parse', 'HEAD') == git(entrega, 'rev-parse', 'HEAD') != anterior
    assert (principal / 'guia.md').read_bytes() == b'atualizado'
    assert (principal / 'rascunho.local').read_bytes() == b'preservar'
    assert config.read_bytes() == b'config local\r\n'
    [pasta] = (tmp_path / 'perfil/Ideal Imposition/BackupSincronia').iterdir()
    sync.conferir_backup(pasta)
    with sync.ler_pacote(pasta) as zipado:
        assert zipado.read(sync.CONFIG) == config.read_bytes()
        assert anterior.encode() in zipado.read('main.bundle')[:128]
    assert not any(p.is_dir() for p in pasta.iterdir())


@pytest.mark.skipif(sys.platform != 'win32', reason='PowerShell e DPAPI locais')
def test_sincronizar_simula_aplica_e_reconhece_main_atual(repos, monkeypatch, tmp_path):
    publicador, principal = repos
    monkeypatch.setenv('LOCALAPPDATA', str(tmp_path / 'perfil'))
    config = preparar_config(repos)
    publicar(publicador, principal)
    anterior = git(principal, 'rev-parse', 'HEAD')
    entrega = tmp_path / 'entrega'
    git(principal, 'worktree', 'add', '-b', 'fix/alinhamento', str(entrega))
    fontes = Path(__file__).resolve().parents[1]
    shutil.copy2(fontes / 'entrega-segura.ps1', entrega)
    (entrega / 'ferramentas').mkdir()
    for nome in ('Publicacao.psm1', 'EntregaSegura.psm1', 'sincronizar_git.py'):
        shutil.copy2(fontes / 'ferramentas' / nome, entrega / 'ferramentas')
    comando = ['powershell.exe', '-NoProfile', '-NonInteractive', '-File',
               str(entrega / 'entrega-segura.ps1'), 'sincronizar', '-Python', sys.executable]
    simulado = subprocess.run(comando + ['-Sim', '-Simular'], capture_output=True, timeout=60)
    assert simulado.returncode == 2 and b'SINCRONIA_PENDENTE' in simulado.stdout
    assert git(principal, 'rev-parse', 'HEAD') == anterior
    assert not (tmp_path / 'perfil/Ideal Imposition/BackupSincronia').exists()
    for args in (['-Sim'], []):
        r = subprocess.run(comando + args, capture_output=True, timeout=60)
        assert r.returncode == 0 and b'PRINCIPAL_ALINHADA' in r.stdout, (r.stdout + r.stderr).decode(errors='replace')
    assert git(principal, 'rev-parse', 'HEAD') == git(publicador, 'rev-parse', 'HEAD')
    assert config.read_bytes() == b'config local\r\n'


def test_falha_ao_preparar_backup_nao_move_a_main(repos, monkeypatch):
    publicador, principal = repos
    publicar(publicador, principal)
    anterior = git(principal, 'rev-parse', 'HEAD')

    def falhar(*args):
        raise OSError('backup indisponivel')

    monkeypatch.setattr(sync, 'backup_automatico', falhar)
    with pytest.raises(OSError, match='backup indisponivel'):
        sync.alinhar(principal, automatico=True)
    assert git(principal, 'rev-parse', 'HEAD') == anterior
    assert (principal / 'base.txt').read_text() == 'base'
