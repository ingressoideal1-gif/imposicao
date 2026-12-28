"""Alinha somente a main principal por fast-forward, com backup e sem descartar trabalho."""
import argparse
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile


CONFIG = 'formats_db.json'


def git_bytes(raiz, *args, entrada=None):
    return subprocess.run(['git', '-C', str(raiz), *args], input=entrada, capture_output=True,
                          check=True, timeout=180).stdout


def git(raiz, *args):
    texto = git_bytes(raiz, *args).decode('utf-8', errors='strict')
    return texto if '-z' in args else texto.strip()


def consultar(raiz):
    raiz = Path(raiz).resolve()
    head = git(raiz, 'rev-parse', 'HEAD')
    remoto = git(raiz, 'rev-parse', 'refs/remotes/origin/main')
    adiante, atras = map(int, git(raiz, 'rev-list', '--left-right', '--count', head + '...' + remoto).split())
    return {'raiz': str(raiz), 'branch': git(raiz, 'branch', '--show-current'),
            'head': head, 'remoto': remoto, 'adiante': adiante, 'atras': atras}


def guias_modificados(raiz):
    """Aceita apenas edicoes de documentacao rastreada fora do indice."""
    campos = git(raiz, 'diff', '--name-status', '--no-renames', '-z').split('\0')[:-1]
    guias = []
    for status, nome in zip(campos[::2], campos[1::2], strict=True):
        if status == 'M' and nome == CONFIG:
            continue
        path = Path(nome)
        guia = ((nome.startswith('docs/') and path.suffix.lower() == '.md')
                or (nome.startswith('ferramentas/') and path.name == 'README.md'))
        if status != 'M' or not guia or path.name.lower() == 'agents.md':
            raise ValueError('Alteracao rastreada fora do escopo de sincronizacao: ' + nome)
        arquivo = raiz / path
        if (arquivo.is_symlink() or not arquivo.is_file() or arquivo.resolve() != arquivo
                or any(os.path.isjunction(raiz / pai) for pai in path.parents)):
            raise ValueError('Guia local nao e arquivo regular: ' + nome)
        guias.append(nome)
    return guias


def bloqueios(raiz, estado):
    raiz = Path(raiz).resolve()
    if estado['branch'] != 'main':
        return ['A pasta principal precisa estar na branch main.']
    if estado['adiante']:
        return ['Ha commits locais exclusivos; integracao manual necessaria.']
    if not estado['atras']:
        return []  # A igualdade de commits independe das edicoes na pasta.
    if git(raiz, 'diff', '--cached', '--name-only', '-z'):
        return ['Ha alteracoes no indice da pasta principal. Preserve-as antes de alinhar.']
    try:
        guias = guias_modificados(raiz)
    except ValueError as erro:
        return [str(erro)]
    origem, alvo = estado['head'], estado['remoto']
    remotos = git(raiz, 'diff', '--name-only', '--no-renames', '-z', origem, alvo).split('\0')
    alterados = {nome.casefold() for nome in remotos}
    if CONFIG in alterados and git(raiz, 'diff', '--name-only', '--', CONFIG):
        return ['formats_db.json mudou localmente e na entrega. Preserve as duas versoes.']
    conflitos = [nome for nome in guias if nome.casefold() in alterados]
    if conflitos:
        return ['Guia alterado localmente e na entrega: ' + nome for nome in conflitos]
    for nome in git(raiz, 'diff', '--name-only', '--no-renames', '-z', '--diff-filter=A', origem, alvo).split('\0'):
        if not nome:
            continue
        caminho = raiz / nome
        pai = raiz
        for parte in Path(nome).parts[:-1]:
            pai /= parte
            if pai.is_symlink() or os.path.isjunction(pai) or (pai.exists() and not pai.is_dir()):
                return ['Caminho local impede a criacao de ' + nome]
        if caminho.exists() or caminho.is_symlink() or os.path.isjunction(caminho):
            return ['Arquivo local ocupa um caminho novo da main: ' + nome]
    return []


def config_local(raiz):
    if git(raiz, 'diff', '--name-only', '--', CONFIG):
        path = Path(raiz) / CONFIG
        if path.is_symlink() or not path.is_file():
            raise ValueError('Configuracao local nao e arquivo regular.')
        return path.read_bytes()
    return None


def ler_pacote(pasta):
    """Abre o ZIP do ensaio somente para a conta Windows que criou o pacote."""
    import win32crypt
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    pasta = Path(pasta)
    _, chave = win32crypt.CryptUnprotectData((pasta / 'chave.dpapi').read_bytes(), None, None, None, 1)
    pacote = (pasta / 'snapshot.iib').read_bytes()
    return ZipFile(BytesIO(AESGCM(chave).decrypt(pacote[:12], pacote[12:], None)))


def ler_guias(raiz):
    return {nome: (raiz / nome).read_bytes() for nome in guias_modificados(raiz)}


def backup_automatico(raiz, estado, config, guias=None):
    """Protege a main anterior e as edicoes admitidas, sem copiar outras worktrees."""
    import win32crypt
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    if guias is None:
        guias = ler_guias(raiz)
    perfil = Path(os.environ['LOCALAPPDATA'])
    area = (perfil / 'Ideal Imposition' / 'BackupSincronia').resolve()
    if not perfil.is_absolute() or not area.is_relative_to(perfil.resolve()) or area.is_relative_to(raiz):
        raise ValueError('O backup deve ficar fora do repositorio.')
    area.mkdir(parents=True, exist_ok=True)
    pasta = Path(tempfile.mkdtemp(prefix=estado['head'][:12] + '-', dir=area))
    with BytesIO() as buffer:
        with ZipFile(buffer, 'w') as zipado:
            zipado.writestr('main.bundle', git_bytes(raiz, 'bundle', 'create', '-', 'refs/heads/main'))
            if config is not None:
                zipado.writestr(CONFIG, config)
            for nome, dados in guias.items():
                zipado.writestr(nome, dados)
        chave = AESGCM.generate_key(bit_length=256)
        nonce = os.urandom(12)
        (pasta / 'chave.dpapi').write_bytes(win32crypt.CryptProtectData(chave, None, None, None, None, 1))
        pacote = nonce + AESGCM(chave).encrypt(nonce, buffer.getvalue(), None)
        (pasta / 'snapshot.iib').write_bytes(pacote)
        digest = hashlib.sha256(pacote).hexdigest()
        del pacote

    # Restaurar apenas objetos Git em pasta descartavel. Nao extrair configuracao em disco.
    with ler_pacote(pasta) as zipado, tempfile.TemporaryDirectory(dir=pasta) as ensaio:
        if config is not None and zipado.read(CONFIG) != config:
            raise ValueError('Configuracao divergente no ensaio do backup.')
        if any(zipado.read(nome) != dados for nome, dados in guias.items()):
            raise ValueError('Guia divergente no ensaio do backup.')
        git(ensaio, 'init', '--bare')
        refs = git_bytes(ensaio, 'bundle', 'unbundle', '-', entrada=zipado.read('main.bundle'))
        if refs.decode().strip() != estado['head'] + ' refs/heads/main':
            raise ValueError('O backup nao corresponde a main anterior.')
        git(ensaio, 'fsck', '--full', estado['head'])
    manifesto = {'algorithm': 'AES-256-GCM', 'sha256': digest, 'source_root': str(raiz),
                 'head': estado['head'], 'target': estado['remoto'], 'config_local': config is not None,
                 'guias_locais': sorted(guias)}
    (pasta / 'manifesto.json').write_text(json.dumps(manifesto), encoding='utf-8')
    (pasta / 'evidencia-restauracao.json').write_text(json.dumps({'git_fsck': True}), encoding='utf-8')
    return pasta


def conferir_backup(pasta):
    pasta = Path(pasta).resolve()
    pacote = pasta / 'snapshot.iib'
    manifesto = json.loads((pasta / 'manifesto.json').read_text(encoding='utf-8-sig'))
    if not (pasta / 'evidencia-restauracao.json').is_file():
        raise ValueError('Backup exige evidencia de ensaio da restauracao.')
    evidencia = json.loads((pasta / 'evidencia-restauracao.json').read_text(encoding='utf-8-sig'))
    if evidencia.get('git_fsck') is not True or manifesto.get('algorithm') != 'AES-256-GCM':
        raise ValueError('Backup ou ensaio nao foi validado.')
    with pacote.open('rb') as arquivo:
        sha = hashlib.file_digest(arquivo, 'sha256').hexdigest()
    esperado = manifesto.get('sha256') or manifesto.get('sha256_cifrado')
    if sha != esperado:
        raise ValueError('Hash do backup cifrado diverge do manifesto.')
    return manifesto


def alinhar(raiz, backup=None, *, automatico=False, alvo=None):
    raiz = Path(raiz).resolve()
    estado = consultar(raiz)
    motivos = bloqueios(raiz, estado)
    if alvo and estado['remoto'] != alvo:
        motivos.append('origin/main mudou desde a conferencia. Revise o novo alvo.')
    if motivos:
        return {**estado, 'estado': 'BLOQUEADO', 'motivos': motivos}
    if not estado['atras']:
        return {**estado, 'estado': 'ALINHADO'}
    config = config_local(raiz)
    guias = ler_guias(raiz)
    if automatico:
        backup = backup_automatico(raiz, estado, config, guias)
    if not backup:
        raise ValueError('Avanco exige backup verificado.')
    manifesto = conferir_backup(backup)
    if (Path(manifesto.get('source_root', raiz)).resolve() != raiz
            or manifesto.get('head', estado['head']) != estado['head']
            or manifesto.get('target', estado['remoto']) != estado['remoto']):
        raise ValueError('O backup pertence a outra pasta ou a outro avanco da main.')
    if guias and (not manifesto.get('source_root') or manifesto.get('guias_locais') != sorted(guias)
                  or manifesto.get('head') != estado['head'] or manifesto.get('target') != estado['remoto']):
        return {**estado, 'estado': 'BLOQUEADO', 'motivos': ['Backup nao cobre os guias locais.']}
    if guias and not automatico:
        # Um pacote fornecido pode ser anterior a uma edicao no mesmo caminho.
        with ler_pacote(Path(backup)) as pacote:
            locais = dict(guias)
            if config is not None:
                locais[CONFIG] = config
            if any(nome not in pacote.namelist() or pacote.read(nome) != dados for nome, dados in locais.items()):
                return {**estado, 'estado': 'BLOQUEADO', 'motivos': ['Backup difere das edicoes locais.']}
    if (consultar(raiz) != estado or bloqueios(raiz, estado) or config_local(raiz) != config
            or ler_guias(raiz) != guias):
        return {**consultar(raiz), 'estado': 'BLOQUEADO', 'motivos': ['Pasta ou base mudou durante a conferencia.']}
    # Nunca deslocar o arquivo local nem deixar o Git sobrescrever itens ignorados.
    git(raiz, 'merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', estado['remoto'])
    posterior = consultar(raiz)
    if (posterior['branch'] != 'main' or posterior['head'] != estado['remoto']
            or config_local(raiz) != config or ler_guias(raiz) != guias):
        raise RuntimeError('Confira o commit, os guias e a configuracao local antes de continuar.')
    return {**posterior, 'estado': 'ALINHADO' if posterior['head'] == posterior['remoto'] else 'PENDENTE',
            'anterior': estado['head'], 'backup': str(backup)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--raiz', required=True)
    parser.add_argument('--aplicar', action='store_true')
    parser.add_argument('--alvo')
    modo = parser.add_mutually_exclusive_group()
    modo.add_argument('--backup')
    modo.add_argument('--backup-automatico', action='store_true')
    parser.add_argument('--buscar-remoto', action='store_true')
    args = parser.parse_args()
    if args.buscar_remoto:
        git(args.raiz, 'fetch', 'origin', '--prune')
    if args.aplicar:
        if not (args.backup or args.backup_automatico):
            parser.error('--aplicar exige --backup ou --backup-automatico')
        resultado = alinhar(args.raiz, args.backup, automatico=args.backup_automatico, alvo=args.alvo)
    else:
        resultado = consultar(args.raiz)
        resultado['motivos'] = bloqueios(args.raiz, resultado)
        resultado['estado'] = ('BLOQUEADO' if resultado['motivos'] else
                               'PENDENTE' if resultado['adiante'] or resultado['atras'] else 'ALINHADO')
    print(json.dumps(resultado))
    raise SystemExit(0 if resultado['estado'] == 'ALINHADO' else 2)
