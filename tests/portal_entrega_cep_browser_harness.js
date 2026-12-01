// DOM e cliques reais; todas as consultas/gravações são simuladas.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const raiz = path.resolve(__dirname, '..');
(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const page = await browser.newPage();
        const erros = [];
        page.on('pageerror', e => erros.push(e.message));
        await page.setRequestInterception(true);
        page.on('request', r => /^(data:|about:)/.test(r.url()) ? r.continue() : r.abort());
        await page.setViewport({ width: 390, height: 844 });
        await page.setContent('<html lang="pt-BR"><body><main id="secao-entrega" style="max-width:650px;margin:auto"></main></body></html>');
        await page.addStyleTag({ content: fs.readFileSync(path.join(raiz,'frontend/style.css'),'utf8').replace(/^@import[^\r\n]*$/gm, '') });
        await page.evaluate(() => {
            const local = { cep: '01001-000', endereco: 'Rua Cadastrada', numero: '80', complemento: null,
                bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' };
            const entrega = { ...local, recebedor: 'Pessoa Cadastrada', cpf_recebedor: '529.982.247-25' };
            const principal = { ...local, recebedor: 'Empresa Cadastrada', cpf_recebedor: '11.222.333/0001-81' };
            const idEntrega = '00000000-0000-0000-0000-000000000001';
            const idPrincipal = '00000000-0000-0000-0000-000000000002';
            window.portalDados = { endereco: { ...entrega, do_cadastro: false }, endereco_entrega_id: idEntrega,
                cliente: null, pedido: { frete_escolhido: 'PAC' }, enderecos_entrega: [
                    { ...entrega, id: idEntrega, tipo_endereco: 'ENTREGA' },
                    { ...principal, id: idPrincipal, tipo_endereco: 'PRINCIPAL' }
                ] };
            window.gravacoesDeEndereco = [];
            window.clienteState = { numero: '123', token: 'teste', pedidoFinalizado: false };
            window.state = {};
            window.SECOES = ['entrega','faturamento'];
            window.escapeHtml = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
            window.documentoEmMascara = documento => {
                const d = String(documento || '').replace(/\D/g, '');
                if (d.length === 11) return d.slice(0,3)+'.'+d.slice(3,6)+'.'+d.slice(6,9)+'-'+d.slice(9);
                if (d.length === 14) return d.slice(0,2)+'.'+d.slice(2,5)+'.'+d.slice(5,8)+'/'+d.slice(8,12)+'-'+d.slice(12);
                return String(documento || '').trim();
            };
            window.tipoDaPessoa = () => 'juridica';
            window.cepEmMascara = valor => String(valor || '').replace(/\D/g, '').replace(/^(\d{5})(\d{3})$/, '$1-$2');
            window.ehRetirada = () => false;
            window.redesenharSecao = qual => {
                if (qual === 'entrega') document.getElementById('secao-entrega').innerHTML = formularioEnderecoEntrega() + cartaoDeDecisaoEntrega();
            };
            window.atualizarPainelDoPedido = () => {};
            window.abrirSecao = qual => { window.avancou = qual; };
            window.gravarCorrecaoDoCliente = async () => ({ ok: true });
            window.fetch = async url => ({ ok: true, json: async () => String(url).includes('/cnpj/')
                ? { cnpj: '11222333000181', razao_social: 'Empresa Oficial', cep: '01310930',
                    logradouro: 'Avenida Paulista', numero: '100', complemento: 'Conjunto 10',
                    bairro: 'Bela Vista', municipio: 'São Paulo', uf: 'SP' }
                : { cep: '01001-000', logradouro: 'Rua de teste', bairro: 'Centro', localidade: 'São Paulo', uf: 'SP' } });
            window.supabaseClient = {
                rpc: async (nome, args) => {
                    gravacoesDeEndereco.push({ nome, ...args });
                    const endereco_id = args.p_endereco_id
                        || '00000000-0000-0000-0000-00000000000' + (gravacoesDeEndereco.length + 1);
                    const enderecos_entrega = portalDados.enderecos_entrega.filter(e =>
                        e.tipo_endereco === 'PRINCIPAL' || e.id === endereco_id);
                    if (args.p_acao === 'criar') {
                        enderecos_entrega.unshift({ ...args.p_endereco, id: endereco_id, tipo_endereco: 'ENTREGA' });
                    }
                    return { data: { ok: true, numero: '123', endereco_id,
                        endereco: { ...args.p_endereco, do_cadastro: false }, enderecos_entrega } };
                },
                functions: { invoke: async (nome, opcoes) => {
                    const d = opcoes.body.documento;
                    if (d.length === 11) return { data: { ok: true, tipo: 'cpf', cpf: d, nome: 'Pessoa Cadastrada' }, error: null };
                    return { data: { ok: true, tipo: 'cnpj', cnpj: d, nome: 'Empresa Oficial', cep: '01310930',
                        endereco: 'Avenida Paulista', numero: '100', complemento: 'Conjunto 10', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP' }, error: null };
                } }
            };
        });
        for (const name of ['cliente-confirmacoes.js','cliente-entrega-form.js'])
            await page.addScriptTag({ content: fs.readFileSync(path.join(raiz,'frontend',name),'utf8') });
        await page.evaluate(() => redesenharSecao('entrega'));
        assert.equal(await page.$('#entrega-cep'), null, 'endereço principal não usa campos editáveis');
        assert.equal(await page.$('[onclick="buscarCepEntrega()"]'), null);
        assert.ok((await page.$eval('#secao-entrega', e => e.textContent)).includes('Alterar Endereço'));
        assert.equal(await page.$eval('[onclick="abrirEnderecosEntrega()"]', e => getComputedStyle(e).backgroundColor), 'rgb(249, 115, 22)');
        await page.click('[onclick="decidirDados(\'entrega\', true)"]');
        await page.waitForFunction(() => portalConfirmacoes.entrega === true);
        await page.click('[onclick="abrirEnderecosEntrega()"]');
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open);
        const enderecoCadastrado = await page.$eval('.portal-endereco-opcao', e => e.textContent);
        assert.ok(enderecoCadastrado.includes('Rua Cadastrada, 80'));
        assert.ok(enderecoCadastrado.includes('Pessoa Cadastrada'));
        assert.ok(enderecoCadastrado.includes('529.982.247-25'));
        await page.click('[onclick="selecionarEnderecoEntrega(1)"]');
        await page.waitForFunction(() => document.getElementById('secao-entrega').textContent.includes('Empresa Cadastrada'));
        await page.waitForFunction(() => portalConfirmacoes.entrega === true);
        const gravacoesExistentes = await page.evaluate(() => gravacoesDeEndereco);
        assert.deepEqual(gravacoesExistentes.map(g => [g.nome, g.p_acao, g.p_endereco_id]), [
            ['link_cliente_definir_endereco_entrega', 'confirmar', '00000000-0000-0000-0000-000000000001'],
            ['link_cliente_definir_endereco_entrega', 'selecionar', '00000000-0000-0000-0000-000000000002']
        ]);
        assert.equal(gravacoesExistentes[1].p_endereco.cpf_recebedor, '11.222.333/0001-81');
        assert.equal(gravacoesExistentes[1].p_endereco.complemento, null);
        assert.equal((await page.$$('.portal-endereco-opcao')).length, 1, 'exibe as opções devolvidas pelo banco');
        assert.equal(await page.$('#entrega-endereco'), null);
        await page.click('[onclick="abrirEnderecosEntrega()"]');
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open);
        await page.click('[onclick="informarOutroEnderecoEntrega()"]');
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open
            && document.getElementById('entrega-cpf_recebedor'));
        await page.type('#entrega-cpf_recebedor', '52998224725');
        assert.equal(await page.$('#entrega-cep'), null, 'CEP só aparece depois do documento válido');
        await page.click('[onclick="continuarDocumentoEntrega()"]');
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open
            && document.getElementById('entrega-cep'));
        await page.click('#entrega-cep');
        await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control');
        await page.type('#entrega-cep', '01001000');
        await page.click('[onclick="buscarCepEntrega()"]');
        await page.waitForFunction(() => !dadosDoFormularioEntrega().buscando);
        const estadoBusca = await page.evaluate(() => ({
            erro: dadosDoFormularioEntrega().erro,
            consultado: dadosDoFormularioEntrega().consultado,
            cep: dadosDoFormularioEntrega().valores.cep,
            cidade: dadosDoFormularioEntrega().valores.cidade
        }));
        assert.deepEqual(estadoBusca, { erro: '', consultado: '01001000', cep: '01001000', cidade: 'São Paulo' });
        await page.waitForSelector('[onclick="usarNovoEnderecoEntrega()"]');
        await page.click('#entrega-numero');
        await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control');
        await page.type('#entrega-numero','25');
        await page.type('#entrega-complemento','Portaria');
        assert.equal(await page.$eval('#entrega-recebedor', e => e.value), 'Pessoa Cadastrada');
        assert.equal(await page.$eval('#entrega-recebedor', e => e.readOnly), true);
        assert.equal(await page.$eval('#entrega-endereco', e => e.readOnly), true);
        assert.equal(await page.$eval('#entrega-bairro', e => e.readOnly), true);
        assert.equal(await page.$eval('#entrega-cidade', e => e.readOnly), true);
        assert.equal(await page.$eval('#entrega-uf', e => e.readOnly), true);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'sem rolagem horizontal no celular');
        await page.click('[onclick="usarNovoEnderecoEntrega()"]');
        await page.waitForFunction(() => document.getElementById('secao-entrega').textContent.includes('Rua de teste, 25'));
        await page.waitForFunction(() => portalConfirmacoes.entrega === true);
        assert.equal(await page.$('#entrega-recebedor'), null, 'novo endereço volta como apresentação somente leitura');

        await page.click('[onclick="abrirEnderecosEntrega()"]');
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open);
        await page.click('[onclick="informarOutroEnderecoEntrega()"]');
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open
            && document.getElementById('entrega-cpf_recebedor'));
        await page.type('#entrega-cpf_recebedor', '11222333000181');
        await page.click('[onclick="continuarDocumentoEntrega()"]');
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open
            && document.getElementById('portal-modal-enderecos').textContent.includes('Avenida Paulista, 100'));
        assert.equal(await page.$('#entrega-endereco'), null, 'endereço do CNPJ não tem campo editável');
        assert.ok((await page.$eval('#portal-modal-enderecos', e => e.textContent)).includes('não pode ser editado'));
        await page.evaluate(() => editarCampoEntrega('endereco', 'Endereço adulterado'));
        assert.equal(await page.evaluate(() => dadosDoFormularioEntrega().valores.endereco), 'Avenida Paulista');
        await page.click('[onclick="usarNovoEnderecoEntrega()"]');
        await page.waitForFunction(() => document.getElementById('secao-entrega').textContent.includes('Avenida Paulista, 100'));
        await page.waitForFunction(() => portalConfirmacoes.entrega === true);
        await page.waitForFunction(() => window.avancou === 'faturamento');
        assert.equal(await page.evaluate(() => portalDados.endereco.numero), '100');
        assert.equal(await page.$('#entrega-recebedor'), null);
        const novosEnderecos = await page.evaluate(() => gravacoesDeEndereco.slice(2));
        assert.deepEqual(novosEnderecos.map(g => [g.p_acao, g.p_endereco_id]), [['criar', null], ['criar', null]]);

        const idEnderecoErp = '00000000-0000-0000-0000-000000000099';
        const idAlternativa = await page.evaluate(() => {
            const alternativa = portalDados.enderecos_entrega.find(e => e.tipo_endereco === 'PRINCIPAL');
            portalDados.endereco = { ...portalDados.endereco, endereco: 'Rua escolhida no ERP', cidade: 'Campinas' };
            portalDados.endereco_entrega_id = null;
            portalDados.enderecos_entrega = [alternativa];
            portalDados.pagamentos = [{ status: 'PAID' }];
            window.avisosDeMudanca = [];
            window.confirm = mensagem => { avisosDeMudanca.push(mensagem); return true; };
            gravacoesDeEndereco.length = 0;
            portalConfirmacoes.entrega = null;
            rascunhoEntrega = null;
            redesenharSecao('entrega');
            return alternativa.id;
        });
        const botaoEnderecoErp = '[onclick="confirmarEnderecoAtualEntrega()"]';
        await page.click('[onclick="abrirEnderecosEntrega()"]');
        assert.ok((await page.$eval('#portal-modal-enderecos', e => e.textContent)).includes('Rua escolhida no ERP'));
        assert.equal(await page.$(botaoEnderecoErp), null, 'endereço sem UUID só aparece para consulta');
        await page.click('[onclick="fecharEnderecosEntrega()"]');
        await page.evaluate(id => {
            portalDados.endereco_entrega_id = id;
            redesenharSecao('entrega');
        }, idEnderecoErp);
        await page.click('[onclick="abrirEnderecosEntrega()"]');
        assert.equal(await page.$eval(botaoEnderecoErp, e => e.textContent.trim()), 'Confirmar este endereço');
        await page.click(botaoEnderecoErp);
        await page.waitForFunction(() => portalConfirmacoes.entrega === true);
        const confirmacaoErp = await page.evaluate(() => ({ gravacoes: gravacoesDeEndereco, avisos: avisosDeMudanca,
            atual: portalDados.endereco.endereco, alternativas: portalDados.enderecos_entrega.map(e => e.id) }));
        assert.deepEqual(confirmacaoErp.gravacoes.map(g => [g.p_acao, g.p_endereco_id]), [['confirmar', idEnderecoErp]]);
        assert.deepEqual(confirmacaoErp.avisos, [], 'confirmar o endereço atual preserva o destino com cobrança paga');
        assert.equal(confirmacaoErp.atual, 'Rua escolhida no ERP');
        assert.deepEqual(confirmacaoErp.alternativas, [idAlternativa]);

        await page.click('[onclick="abrirEnderecosEntrega()"]');
        await page.click('[onclick="selecionarEnderecoEntrega(0)"]');
        await page.waitForFunction(id => portalDados.endereco_entrega_id === id && portalConfirmacoes.entrega === true,
            {}, idAlternativa);
        const trocaErp = await page.evaluate(() => ({ gravacoes: gravacoesDeEndereco, avisos: avisosDeMudanca }));
        assert.deepEqual(trocaErp.gravacoes.map(g => [g.p_acao, g.p_endereco_id]),
            [['confirmar', idEnderecoErp], ['selecionar', idAlternativa]]);
        assert.equal(trocaErp.avisos.length, 1, 'trocar para outra cidade com cobrança paga conserva o aviso');
        assert.deepEqual(erros, []);
        console.log('OK: navegador móvel — confirmar o endereço do ERP, selecionar por ID, criar pelo formulário e avançar.');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
