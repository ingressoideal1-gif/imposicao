"""Publica no runner Linux apenas o MSI auditado da execução aprovada."""
import hashlib
import json
import os
from pathlib import Path
import sys
import time

# Este checkout contém só a main protegida. Nunca importar código do artefato.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ferramentas import newprod_vps as plano
from ferramentas.publicar_pacote_oficial import conferir_upload, requisicao
from manifesto_oficial import BASE, NOME_MANIFESTO, PREFIXO_MSI, PRODUTO, validar

DESTINOS = (NOME_MANIFESTO, 'latest.json')


def ler(nome):
    with requisicao(BASE + nome + '?t=' + str(time.time_ns())) as resposta:
        dados = json.load(resposta)
    validar(dados)
    return dados


def gravar(nome, dados, chave):
    url = BASE.replace('/object/public/', '/object/') + nome
    with requisicao(url, dados=json.dumps(dados).encode(), chave=chave, substituir=True) as resposta:
        resposta.read()


def registrar(pasta, nome, dados):
    (pasta / nome).write_text(json.dumps(dados, indent=2) + '\n', encoding='utf-8')


def distribuir(pedido, pasta, esperado, chave):
    plano.validar(pedido)
    if pedido['modo'] != 'producao' or not chave:
        raise ValueError('Publicação requer pedido de produção e segredo do ambiente')
    versao = pedido['versao']
    msi = pasta / 'pacote' / f'{PREFIXO_MSI}{versao}.msi'
    if msi.is_symlink() or not msi.is_file() or not 0 < msi.stat().st_size <= 512 * 1024**2:
        raise ValueError('MSI ausente ou inválido')
    dados = msi.read_bytes()
    if hashlib.sha256(dados).hexdigest() != esperado:
        raise ValueError('SHA do MSI diverge da auditoria Windows')
    novo = dict(schema=1, produto=PRODUTO, version=versao, url=BASE + msi.name,
                sha256=esperado, bytes=len(dados), size=len(dados),
                notes='NewProd oficial ' + pedido['commit'])
    validar(novo)
    anteriores = {nome: ler(nome) for nome in DESTINOS}
    for anterior in anteriores.values():
        if 'estacoes' in anterior:
            raise ValueError('Distribuição restrita requer revisão da lista de estações')
        if anterior != novo and plano.versao(anterior['version']) >= plano.versao(versao):
            raise ValueError('Versão anterior mais nova ou colisão de versão')
    if len({d['sha256'] for d in anteriores.values() if d != novo}) > 1:
        raise ValueError('Os manifestos atuais não apontam para o mesmo pacote')
    provas = pasta / 'recibos'
    provas.mkdir()
    registrar(provas, 'anteriores.json', anteriores)
    conferir_upload(msi, novo, dados, chave)
    registrar(provas, 'download.json', novo)
    # Permite retomar o mesmo artefato após interrupção entre os manifestos.
    atuais = anteriores.copy()
    for nome in DESTINOS:
        if atuais[nome] == novo:
            continue
        if {n: ler(n) for n in DESTINOS} != atuais:
            raise ValueError('Manifestos alterados durante a publicação')
        gravar(nome, novo, chave)
        if ler(nome) != novo:
            raise ValueError('Ativação não confirmada em ' + nome)
        atuais[nome] = novo
        registrar(provas, nome, novo)
    if any(ler(n) != novo for n in DESTINOS):
        raise ValueError('Conferência final divergente')
    registrar(provas, 'confirmado.json', dict(pedido=pedido, manifesto=novo))
    print('Manifestos confirmados', versao, esperado)


if __name__ == '__main__':
    if (os.environ.get('GITHUB_EVENT_NAME'), os.environ.get('GITHUB_REF'),
            os.environ.get('GITHUB_REPOSITORY')) != ('push', 'refs/heads/main', 'ingressoideal1-gif/imposicao'):
        raise SystemExit('Distribuição fora da main oficial')
    distribuir(json.loads(plano.PEDIDO.read_text()), Path(os.environ['RUNNER_TEMP']),
               os.environ['SHA256_MSI'], os.environ['SUPABASE_SERVICE_KEY'])
