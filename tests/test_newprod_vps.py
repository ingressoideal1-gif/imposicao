"""Sem rede, credenciais ou publicação real."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from ferramentas import distribuir_newprod_vps as entrega
from ferramentas import newprod_vps as plano


class EntregaVPS(unittest.TestCase):
    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.raiz = Path(pasta.name)
        self.pedido = dict(modo='producao', versao='1.4.36', commit='a'*40,
                           branch='release/newprod-1.4.36-fila')
        self.sha = hashlib.sha256(b'sintetico').hexdigest()
        (self.raiz / 'pacote').mkdir()
        (self.raiz / 'pacote/NewProdPiloto_Oficial_v1.4.36.msi').write_bytes(b'sintetico')
        self.atual = {n: dict(version='1.4.35', sha256='b'*64) for n in entrega.DESTINOS}
        self.eventos = []
        for nome, fn in [('ler', lambda n: self.atual[n]),
                         ('gravar', self.gravar), ('conferir_upload', self.upload)]:
            sim = patch.object(entrega, nome, side_effect=fn)
            sim.start()
            self.addCleanup(sim.stop)

    def gravar(self, nome, dados, chave):
        self.eventos.append(nome)
        self.atual[nome] = dados

    def upload(self, msi, manifesto, dados, chave):
        self.eventos.append('download')
        self.assertEqual(hashlib.sha256(dados).hexdigest(), manifesto['sha256'])

    def executar(self):
        entrega.distribuir(self.pedido, self.raiz, self.sha, 'simulado')

    def test_publica_so_apos_conferir(self):
        self.executar()
        self.assertEqual(self.eventos, ['download', *entrega.DESTINOS])
        prova = json.loads((self.raiz / 'recibos/confirmado.json').read_text())
        self.assertEqual(prova['pedido'], self.pedido)
        self.assertEqual(prova['manifesto']['sha256'], self.sha)

    def test_recusa_pedidos_invalidos(self):
        for campos in [dict(commit='main'), dict(branch='release/newprod-1.4.36-a\nb'),
                       dict(modo='producao', versao='1.4.35', branch='release/newprod-1.4.35-fila'),
                       dict(versao='1.4.66000'), dict(modo='ensaio'), dict(versao='1.4.37')]:
            with self.subTest(campos=campos), self.assertRaises(ValueError):
                entrega.distribuir({**self.pedido, **campos}, self.raiz, self.sha, 'simulado')
        self.assertFalse(self.eventos)

    def test_hash_ou_chave_invalida(self):
        for sha, chave in [('c'*64, 'simulado'), (self.sha, '')]:
            with self.assertRaises(ValueError):
                entrega.distribuir(self.pedido, self.raiz, sha, chave)
        self.assertFalse(self.eventos)

    def test_preserva_escopo_e_versao(self):
        for valores in [dict(estacoes=['sintetica']), dict(version='1.4.36'),
                        dict(version='1.4.37'), dict(sha256='d'*64)]:
            with patch.dict(self.atual['latest.json'], valores), self.assertRaises(ValueError):
                self.executar()
        self.assertFalse(self.eventos)

    def test_download_falhou(self):
        entrega.conferir_upload.side_effect = IOError('interrompido')
        with self.assertRaises(IOError):
            self.executar()
        self.assertFalse(self.eventos)
        self.assertFalse((self.raiz / 'recibos/confirmado.json').exists())

    def test_concorrencia(self):
        def alterar(*args):
            self.atual['latest.json'] = dict(version='1.4.38')
        entrega.conferir_upload.side_effect = alterar
        with self.assertRaisesRegex(ValueError, 'alterados'):
            self.executar()
        self.assertFalse(self.eventos)

    def test_retoma_mesmos_bytes(self):
        def interromper(nome, dados, chave):
            if nome == 'latest.json':
                raise IOError('falha simulada')
            self.gravar(nome, dados, chave)
        entrega.gravar.side_effect = interromper
        with self.assertRaises(IOError):
            self.executar()
        (self.raiz / 'recibos').rename(self.raiz / 'primeira')
        entrega.gravar.side_effect = self.gravar
        self.executar()
        self.assertEqual(self.eventos, ['download', entrega.NOME_MANIFESTO, 'download', 'latest.json'])

    def test_rejeita_branch_movida(self):
        with patch.object(plano, 'git', return_value='c'*40):
            with self.assertRaisesRegex(ValueError, 'ponta'):
                plano.conferir(self.pedido)

    def test_nao_publica_ensaio_ou_codigo_do_msi(self):
        workflow = (plano.RAIZ / '.github/workflows/newprod-vps.yml').read_text()
        build, distribuir = workflow.split('\n  distribuir:')
        self.assertNotIn('secrets.', build)
        self.assertNotIn('pull_request_target', workflow)
        self.assertIn("github.event_name == 'push'", distribuir)
        self.assertIn("github.ref == 'refs/heads/main'", distribuir)
        self.assertIn("needs.pedido.outputs.modo == 'producao'", distribuir)
        self.assertIn('environment: newprod-producao', distribuir)
        self.assertIn('needs: [pedido, validar, compilar]', distribuir)
        self.assertNotIn('ref: ${{ needs.pedido.outputs.commit }}', distribuir)
        self.assertEqual(workflow.count('secrets.'), 1)
