"""Pedido de release revisável na main. A VPS só usa Git, sem chaves de produção."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree

RAIZ = Path(__file__).resolve().parents[1]
PEDIDO = RAIZ / 'newprod-vps.json'
BASE = 'b66f04d7e52b1ad35e29cdd0711390a1c2410c34'


def git(*args):
    return subprocess.check_output(['git', *args], cwd=RAIZ, encoding='utf-8').strip()


def versao(texto):
    if not re.fullmatch(r'(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,4})', texto):
        raise ValueError('Versão inválida')
    a, b, c = map(int, texto.split('.'))
    if a > 255 or b > 255 or c > 65535:
        raise ValueError('Versão fora dos limites MSI')
    return a, b, c


def validar(p):
    if set(p) != {'modo', 'versao', 'branch', 'commit'} or p['modo'] not in ('ensaio', 'producao'):
        raise ValueError('Pedido inválido')
    v = versao(p['versao'])
    if p['modo'] == 'producao' and v <= (1, 4, 35):
        raise ValueError('Versão já publicada')
    if not re.fullmatch('release/newprod-' + re.escape(p['versao']) + r'-[a-z0-9][a-z0-9-]{0,60}', p['branch']):
        raise ValueError('Branch de release incompatível')
    if not re.fullmatch('[0-9a-f]{40}', p['commit']):
        raise ValueError('Informe o SHA completo')


def conferir(p):
    validar(p)
    sha = p['commit']
    if git('rev-parse', '--verify', 'refs/remotes/origin/' + p['branch']) != sha:
        raise ValueError('A ponta da branch diverge do pedido')
    git('merge-base', '--is-ancestor', BASE, sha)
    v = p['versao']
    fonte = git('show', sha + ':agent_version.py')
    wix = ElementTree.fromstring(git('show', sha + ':agent_installer.wxs')).find('{*}Product')
    script = git('show', sha + ':compilar_msi.ps1')
    if (re.findall(r'^AGENT_VERSION = "([^"]+)"', fonte, re.M) != [v]
            or wix is None or wix.get('Version') != v or wix.get('Name') != 'NewProd'
            or wix.get('UpgradeCode') != 'A7F3C2D1-8B4E-4F6A-9C2D-1E5F7A8B3C4D'
            or re.findall(r'NewProdPiloto_Oficial_v([\d.]+)\.msi', script) != [v]):
        raise ValueError('Divergência entre versão do agente, identidade e instalador')


def preparar(branch, modo):
    nome = re.fullmatch(r'release/newprod-([0-9.]+)-[a-z0-9-]+', branch)
    if not nome or git('status', '--porcelain') or git('rev-parse', 'HEAD') != git('rev-parse', 'origin/main'):
        raise ValueError('Use uma cópia limpa de origin/main e uma branch release/newprod-VERSAO-nome')
    if git('branch', '--show-current') in ('', 'main'):
        raise ValueError('Crie uma branch para revisar o pedido')
    p = dict(modo=modo, versao=nome[1], branch=branch, commit=git('rev-parse', 'refs/remotes/origin/' + branch))
    conferir(p)
    PEDIDO.write_text(json.dumps(p, indent=2) + '\n', encoding='utf-8')
    print('Pedido preparado para revisão', p)


def plano():
    p = json.loads(PEDIDO.read_text(encoding='utf-8'))
    conferir(p)
    if p['modo'] == 'producao':
        base = os.environ['BASE_PEDIDO']
        if not re.fullmatch('[0-9a-f]{40}', base) or git('diff', '--name-only', base, 'HEAD') != PEDIDO.name:
            raise ValueError('Separe a solicitação de produção das alterações de código')
        anterior = json.loads(git('show', base + ':' + PEDIDO.name))
        git('merge-base', '--is-ancestor', anterior['commit'], p['commit'])
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as saida:
        for campo in ('commit', 'versao', 'modo'):
            print(campo + '=' + p[campo], file=saida)
    print('Fonte conferida', p)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('acao', choices=['ensaio', 'producao', 'conferir'])
    parser.add_argument('branch', nargs='?')
    args = parser.parse_args()
    if args.acao == 'conferir':
        plano()
    elif args.branch:
        preparar(args.branch, args.acao)
    else:
        parser.error('Falta a branch de release')
