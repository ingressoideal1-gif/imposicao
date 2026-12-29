"""Somente arquivos sintéticos no tmp_path. Nenhum acesso ao TEMP operacional."""
from contextlib import contextmanager, nullcontext
import os
from pathlib import Path
import time
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

import canais_newprod
from controle_producao import ControleProducao
import controle_producao
import gestao_estacoes as gestao
import gestao_estacoes_api as api
import newprod_legados as leg

FONTE = b'\x00\x01\x00\x00fonte sintetica'
ROTA = '/api/gestao-estacoes/temporarios-antigos'


def vazia():
    return {'disponivel': True, 'trabalhos': []}


def gravar(path, conteudo=FONTE):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_bytes(conteudo)
    return path


def pacote(path):
    for nome in ('agent_icon.ico', 'Logo Ideal Dark.png', 'python314.dll', 'motor.pyd',
                 'pymupdf/motor.dll', 'formats_db.json', 'imprimir.pdf'):
        gravar(path / nome, nome.encode())
    return path


@pytest.fixture
def estacao(tmp_path, monkeypatch):
    raiz = tmp_path.resolve() / 'Temp'
    atual = pacote(raiz / '_MEIativo')
    cache = tmp_path / 'NewProd Piloto' / 'fonts_cache'
    copia = gravar(cache / ('a'*64 + '.fonte'))
    fonte = gravar(raiz / 'tmpabcd1234.ttf')
    controle = ControleProducao()
    monkeypatch.setattr(controle_producao, 'controle', controle)
    monkeypatch.setattr(leg, '_previa', None)
    monkeypatch.setattr(leg, '_pastas', lambda: (raiz, cache, atual))
    # Simula também a idade de criação NTFS sem alterar o relógio do sistema.
    monkeypatch.setattr(leg, 'time', SimpleNamespace(
        time=lambda: time.time() + 31*86400, monotonic=time.monotonic))
    bloqueados = set()
    if os.name != 'nt':
        @contextmanager
        def abrir(p):
            if p in bloqueados:
                raise PermissionError()
            with p.open('rb') as f:
                yield f

        def excluir(f):
            p = Path(f.name)
            assert p.is_relative_to(raiz) and not p.is_relative_to(atual)
            p.unlink()

        monkeypatch.setattr(leg, '_exclusivo', abrir)
        monkeypatch.setattr(leg, '_excluir', excluir)
    return SimpleNamespace(raiz=raiz, fonte=fonte, copia=copia, atual=atual,
                           controle=controle, bloqueados=bloqueados)


def test_fonte_exige_formato_idade_copia_e_pasta_exata(estacao):
    e = estacao
    fora = [gravar(e.raiz / nome) for nome in ('tmp123.ttf', 'tmp12345678.pdf', 'config.json',
            'job-123/tmpabcd1234.ttf', 'cache/tmpabcdefgh.ttf', 'tmpabcd1234.ttf.bak')]
    fora.append(gravar(e.raiz / 'tmpabcdefgh.ttf', b'outra'))
    recente = gravar(e.raiz / 'tmp12345678.ttf')
    futuro = leg.time.time() - 29*86400
    os.utime(recente, (futuro, futuro))
    p = leg.prever('fontes', 'admin')
    assert p['arquivos'] == 1 and p['bytes'] == len(FONTE) and e.fonte.exists()
    depois = gravar(e.raiz / 'tmpdepois12.ttf')
    r = leg.executar(p['previa'], 'admin', vazia)
    assert r['arquivos'] == 1 and not e.fonte.exists()
    assert all(a.exists() for a in fora + [e.copia, depois, recente])


@pytest.mark.parametrize('alteracao', ['outro', 'conteudo', 'cache', 'vinculo', 'recente', 'em_uso'])
def test_revalida_mudancas_apos_previa(estacao, alteracao):
    e = estacao
    p = leg.prever('fontes', 'admin')
    antes = e.fonte.stat()
    if alteracao == 'outro':
        e.fonte.rename(e.raiz / 'original')
        gravar(e.fonte)
        os.utime(e.fonte, ns=(antes.st_atime_ns, antes.st_mtime_ns))
    elif alteracao == 'conteudo':
        gravar(e.fonte, b'x'*len(FONTE))
        os.utime(e.fonte, ns=(antes.st_atime_ns, antes.st_mtime_ns))
    elif alteracao == 'cache':
        e.copia.unlink()
    elif alteracao == 'vinculo':
        os.link(e.fonte, e.raiz / 'outra')
    elif alteracao == 'recente':
        os.utime(e.fonte, (leg.time.time(), leg.time.time()))
    else:
        e.bloqueados.add(e.fonte)
    with e.fonte.open('rb') if alteracao == 'em_uso' else nullcontext():
        r = leg.executar(p['previa'], 'admin', vazia)
    assert r['preservados'] == 1 and r['bytes'] == 0 and e.fonte.exists()


def test_links_ficam_fora(estacao):
    e = estacao
    try:
        (e.raiz / 'tmpabcdabcd.ttf').symlink_to(e.copia)
        (e.raiz / '_MEI99999').symlink_to(e.atual, target_is_directory=True)
    except OSError:
        pytest.skip('Criação de links não disponível')
    assert leg.prever('fontes', 'a')['arquivos'] == 1
    assert not leg.prever('pacotes', 'a')['previa']
    assert e.copia.exists() and e.atual.exists()


def test_pacote_exige_identidade_runtime_inativo_e_binarios_identicos(estacao):
    e = estacao
    antigo = pacote(e.raiz / '_MEI12345')
    estranho = pacote(e.raiz / '_MEI67890')
    gravar(estranho / 'agent_icon.ico', b'nao pertence ao NewProd')
    marcado = pacote(e.raiz / '_MEI56789')
    gravar(marcado / leg.MARCADOR)
    incompleto = pacote(e.raiz / '_MEI00000')
    gravar(incompleto / leg.INCOMPLETO)
    gravar(antigo / 'pymupdf/motor.dll', b'nova versao')
    gravar(antigo / 'outro.dll')
    p = leg.prever('pacotes', 'a')
    assert p['arquivos'] == 1
    r = leg.executar(p['previa'], 'a', vazia)
    assert r['arquivos'] == 1 and not (antigo / 'motor.pyd').exists()
    for pasta in (e.atual, estranho, marcado, incompleto):
        assert (pasta / 'motor.pyd').exists()
    for nome in ('formats_db.json', 'imprimir.pdf', 'python314.dll', 'outro.dll', 'pymupdf/motor.dll'):
        assert (antigo / nome).exists()


def test_runtime_ativo_apos_previa_protege_todo_pacote(estacao):
    e = estacao
    antigo = pacote(e.raiz / '_MEI12345')
    p = leg.prever('pacotes', 'a')
    assert p['arquivos'] == 2
    e.bloqueados.add(antigo / 'python314.dll')
    with (antigo / 'python314.dll').open('rb'):
        assert leg.executar(p['previa'], 'a', vazia)['preservados'] == 2
    assert (antigo / 'motor.pyd').exists()


def test_producao_e_spool_impedem_exclusao(estacao):
    e = estacao
    reserva = e.controle.reservar()
    try:
        with pytest.raises(leg.Recusado):
            leg.prever('fontes', 'a')
    finally:
        reserva.liberar()
    p = leg.prever('fontes', 'a')
    reserva = e.controle.reservar()
    try:
        with pytest.raises(leg.Recusado):
            leg.executar(p['previa'], 'a', vazia)
    finally:
        reserva.liberar()
    for spool in ({'disponivel': False}, {'disponivel': True, 'trabalhos': [{}]}, {}):
        p = leg.prever('fontes', 'a')
        with pytest.raises(leg.Recusado):
            leg.executar(p['previa'], 'a', lambda: spool)
        assert not e.controle.ocupado() and e.fonte.exists()


def test_lote_limitado_previa_expira_e_nao_se_repete(estacao, monkeypatch):
    e = estacao
    gravar(e.raiz / 'tmpabcde123.ttf')
    monkeypatch.setattr(leg, 'MAX_ARQUIVOS', 1)
    p = leg.prever('fontes', 'a')
    assert p['parcial'] and p['arquivos'] == 1
    with pytest.raises(leg.Recusado):
        leg.executar(p['previa'], 'outro', vazia)
    monkeypatch.setattr(leg.time, 'monotonic', lambda: time.monotonic()+301)
    with pytest.raises(leg.Recusado):
        leg.executar(p['previa'], 'a', vazia)
    assert e.fonte.exists()
    p = leg.prever('fontes', 'a')
    assert leg.executar(p['previa'], 'a', vazia)['arquivos'] == 1
    with pytest.raises(leg.Recusado):
        leg.executar(p['previa'], 'a', vazia)


def test_api_somente_admin_local_mesma_sessao_confirmacao_e_auditoria(estacao, monkeypatch, tmp_path):
    h = gestao.Historico(tmp_path / 'gestao')
    monkeypatch.setattr(gestao, '_historico', h)
    monkeypatch.setattr(api, 'spool_do_windows', vazia)
    app = FastAPI()
    app.include_router(api.router)
    permissoes = {'perm_admin_view': True}
    @app.middleware('http')
    async def identificar(request, call_next):
        request.scope['client'] = (request.headers.get('host-teste', '127.0.0.1'), 5000)
        request.state.operador = {'uid':'teste', 'permissoes':permissoes}
        return await call_next(request)
    with TestClient(app) as c:
        dados = {'tipo':'fontes'}
        c.headers['x-newprod-sessao'] = 'sintetico'
        assert c.post(ROTA, json=dados).status_code == 403
        permissoes['perm_admin_edit'] = True
        assert c.post(ROTA, json=dados, headers={'host-teste':'192.0.2.1'}).status_code == 403
        assert c.post(ROTA, json={'tipo':'outros'}).status_code == 422
        p = c.post(ROTA, json=dados).json()
        assert p['arquivos'] == 1
        post = {'previa':p['previa'], 'confirmacao':True}
        for d in ({'confirmacao':True}, dict(post, caminho='x'), dict(post, confirmacao=1)):
            assert c.post(ROTA, json=d).status_code == 422
        assert c.post(ROTA, json=post, headers={'x-newprod-sessao':'outra'}).status_code == 409
        assert estacao.fonte.exists()
        assert c.post(ROTA, json=post).json()['arquivos'] == 1
        assert c.post(ROTA, json=post).status_code == 409
        assert h.controle('manutencao')['resultado']['bytes'] == len(FONTE)
        assert str(tmp_path) not in str(h.relatorio()['eventos'])


def test_desabilitado_fora_do_oficial(monkeypatch):
    monkeypatch.setattr(canais_newprod, 'OFICIAL', False)
    assert not leg.disponivel()
    with pytest.raises(leg.Recusado):
        leg.prever('fontes', 'a')


def test_interrompe_lote_se_fila_mudar(estacao, monkeypatch):
    e = estacao
    outra = gravar(e.raiz / 'tmpabcde123.ttf')
    p = leg.prever('fontes', 'a')
    assert p['arquivos'] == 2
    sinais = iter([vazia(), {'disponivel':True, 'trabalhos':[{}]}])
    tempo = [time.monotonic()]
    monkeypatch.setattr(leg.time, 'monotonic', lambda: tempo[0])
    excluir = leg._excluir
    def remover(f):
        assert e.controle.reservar() is None
        excluir(f)
        tempo[0] += 6
    monkeypatch.setattr(leg, '_excluir', remover)
    r = leg.executar(p['previa'], 'a', lambda: next(sinais))
    assert r['interrompido_fila'] and r['arquivos'] == r['preservados'] == 1
    assert e.fonte.exists() != outra.exists()
    assert not e.controle.ocupado()


def test_sem_copia_valida_ou_lote_excessivo_nao_exclui(estacao, monkeypatch):
    e = estacao
    monkeypatch.setattr(leg, 'MAX_BYTES', len(FONTE)-1)
    p = leg.prever('fontes', 'a')
    assert p['parcial'] and not p['previa']
    monkeypatch.setattr(leg, 'MAX_BYTES', 100)
    gravar(e.copia, b'nao e uma fonte')
    gravar(e.fonte, b'nao e uma fonte')
    assert leg.prever('fontes', 'a')['arquivos'] == 0
    assert e.fonte.exists() and e.copia.exists()


def test_apenas_um_lote_por_vez_e_validacao_de_origem_no_uso(estacao):
    e = estacao
    pasta = pacote(e.raiz / '_MEI12345')
    p = leg.prever('pacotes', 'a')
    gravar(pasta / leg.INCOMPLETO)
    with leg._operacao:
        with pytest.raises(leg.Recusado):
            leg.executar(p['previa'], 'a', vazia)
        with pytest.raises(leg.Recusado):
            leg.prever('fontes', 'a')
    r = leg.executar(p['previa'], 'a', vazia)
    assert r['arquivos'] == 0 and r['preservados'] == 2
