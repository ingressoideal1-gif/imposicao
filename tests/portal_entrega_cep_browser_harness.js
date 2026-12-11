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
                cliente: null, pedido: { numero: '123', frete_escolhido: 'PAC' }, enderecos_entrega: [
                    { ...entrega, id: idEntrega, tipo_endereco: 'ENTREGA' },
                    { ...principal, id: idPrincipal, tipo_endereco: 'PRINCIPAL' }
                ] };
            window.gravacoesDeEndereco = [];
            window.passosFrete = [];
            window.aplicarFreteMock = async body => {
                passosFrete.push('aplicar');
                window.ultimaAplicacao = body;
                const frete = { ...body.opcao, valor: 31.25, prazo: '2 dias úteis' };
                window.freteOficialMock = frete;
                return { data: { ok: true, pedido: 123, cep: body.cep, frete } };
            };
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
                    if (nome === 'link_cliente_pedido') {
                        passosFrete.push('reler');
                        return { data: { ...portalDados, pedido: { ...portalDados.pedido, valor_frete: freteOficialMock.valor,
                            valor_total: 150.25 }, frete: freteOficialMock } };
                    }
                    gravacoesDeEndereco.push({ nome, ...args });
                    passosFrete.push(args.p_acao);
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
                    if (nome === 'aplicar-frete-vibe') return aplicarFreteMock(opcoes.body);
                    const d = opcoes.body.documento;
                    if (d.length === 11) return { data: { ok: true, tipo: 'cpf', cpf: d, nome: 'Pessoa Cadastrada' }, error: null };
                    return { data: { ok: true, tipo: 'cnpj', cnpj: d, nome: 'Empresa Oficial', cep: '01310930',
                        endereco: 'Avenida Paulista', numero: '100', complemento: 'Conjunto 10', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP' }, error: null };
                } }
            };
        });
        for (const name of ['pagamento-do-pedido.js', 'cliente-confirmacoes.js', 'cliente-entrega-form.js'])
            await page.addScriptTag({ content: fs.readFileSync(path.join(raiz,'frontend',name),'utf8') });
        await page.evaluate(() => {
            window.previaComContrato = confirmarPreviaFreteEntrega;
            confirmarPreviaFreteEntrega = async () => ({ transportadora: 'Transportadora de teste', servico: 'PAC' });
            redesenharSecao('entrega');
        });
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
            gravacoesDeEndereco.length = 0;
            portalConfirmacoes.entrega = null;
            rascunhoEntrega = null;
            redesenharSecao('entrega');
            return alternativa.id;
        });
        const botaoEnderecoErp = '[onclick="confirmarEnderecoAtualEntrega()"]';
        assert.match(await page.$eval('#secao-entrega', e => e.textContent), /já possui uma cobrança gerada\. Fale com o seu vendedor/);
        await page.click('[onclick="abrirEnderecosEntrega()"]');
        assert.ok((await page.$eval('#portal-modal-enderecos', e => e.textContent)).includes('Rua escolhida no ERP'));
        assert.equal(await page.$('[onclick^="selecionarEnderecoEntrega"]'), null);
        assert.equal(await page.$('[onclick="informarOutroEnderecoEntrega()"]'), null);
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
        const confirmacaoErp = await page.evaluate(() => ({ gravacoes: gravacoesDeEndereco,
            atual: portalDados.endereco.endereco, alternativas: portalDados.enderecos_entrega.map(e => e.id) }));
        assert.deepEqual(confirmacaoErp.gravacoes.map(g => [g.p_acao, g.p_endereco_id]), [['confirmar', idEnderecoErp]]);
        assert.equal(confirmacaoErp.atual, 'Rua escolhida no ERP');
        assert.deepEqual(confirmacaoErp.alternativas, [idAlternativa]);

        await page.evaluate(() => {
            portalDados.pagamentos = [{ status: 'CANCELADO' }];
            window.consultasFrete = [];
            window.esperasFrete = [];
            window.confirmacoesPrevia = [];
            window.opcoesEscolhidas = [];
            window.emReal = valor => valor.toFixed(2).replace('.', ',').replace(/^/, 'R$ ');
            confirmarPreviaFreteEntrega = async (...args) => {
                const escolhida = await previaComContrato(...args);
                opcoesEscolhidas.push(escolhida);
                return escolhida;
            };
            supabaseClient.functions.invoke = (funcao, opcoes) => {
                if (funcao === 'aplicar-frete-vibe') return aplicarFreteMock(opcoes.body);
                consultasFrete.push({ funcao, opcoes });
                passosFrete.push('cotar');
                return new Promise((resolve, reject) => { esperasFrete.push({ resolve, reject }); });
            };
            window.gravarCorrecaoDoCliente = async (_numero, _texto, _selo, decisoes, marcador) => {
                if (marcador?.situacao) passosFrete.push(marcador.situacao);
                confirmacoesPrevia.push(decisoes.entrega);
                return { ok: true };
            };
            portalDados.enderecos_entrega = [
                { ...portalDados.endereco, id: '00000000-0000-0000-0000-000000000096',
                    cep: portalDados.endereco.cep.replace(/\D/g, '') },
                { ...portalDados.endereco, id: '00000000-0000-0000-0000-000000000097', cep: '13010-000' }
            ];
            gravacoesDeEndereco.length = 0;
            rascunhoEntrega = null;
            redesenharSecao('entrega');
        });
        const seletorPrevia = 'dialog[aria-labelledby="portal-previa-frete-titulo"]';
        await page.evaluate(async () => {
            portalConfirmacoes.entrega = null;
            await confirmarEnderecoAtualEntrega();
        });
        assert.equal(await page.evaluate(() => consultasFrete.length), 0, 'confirmar o endereço atual dispensa a prévia');
        assert.deepEqual(await page.evaluate(() => gravacoesDeEndereco.map(g => g.p_acao)), ['confirmar']);
        await page.evaluate(() => {
            // A leitura dos endereços disponíveis é simulada pelo harness.
            portalDados.enderecos_entrega = [
                { ...portalDados.endereco, id: '00000000-0000-0000-0000-000000000096',
                    cep: portalDados.endereco.cep.replace(/\D/g, '') }
            ];
            gravacoesDeEndereco.length = 0;
        });
        await page.evaluate(() => selecionarEnderecoEntrega(0));
        assert.equal(await page.evaluate(() => consultasFrete.length), 0, 'mesmo CEP normalizado dispensa a prévia');
        assert.equal(await page.evaluate(() => gravacoesDeEndereco.length), 1);
        await page.evaluate(() => {
            // O recibo da seleção simplificado só preserva os endereços elegíveis.
            portalDados.enderecos_entrega = [
                { ...portalDados.endereco, id: '00000000-0000-0000-0000-000000000097', cep: '13010-000' }
            ];
            gravacoesDeEndereco.length = 0;
            confirmacoesPrevia.length = 0;
        });
        await page.evaluate(async () => {
            portalDados.troca_endereco_bloqueada = true;
            await selecionarEnderecoEntrega(0);
            await informarOutroEnderecoEntrega();
            await usarNovoEnderecoEntrega();
            portalDados.troca_endereco_bloqueada = false;
        });
        assert.deepEqual(await page.evaluate(() => [consultasFrete.length, portalConfirmacoes.entrega, gravacoesDeEndereco.length]), [0, true, 0]);
        await page.evaluate(() => { window.tentativasPrevia = [selecionarEnderecoEntrega(0), selecionarEnderecoEntrega(0)]; });
        await page.waitForSelector(seletorPrevia + '[open]');
        assert.deepEqual(await page.evaluate(() => consultasFrete), [{
            funcao: 'cotacao-frete-vibe', opcoes: { method: 'POST', body: { numero: '123', token: 'teste', cep: '13010000' } }
        }]);
        assert.deepEqual(await page.evaluate(() => [portalConfirmacoes.entrega, gravacoesDeEndereco.length, confirmacoesPrevia]), [true, 0, []]);
        await page.keyboard.press('Escape');
        await page.waitForFunction(seletor => !document.querySelector(seletor), {}, seletorPrevia);
        await page.evaluate(async () => {
            await Promise.all(tentativasPrevia);
            void selecionarEnderecoEntrega(0);
        });
        await page.waitForSelector(seletorPrevia + '[open]');
        await page.evaluate(() => esperasFrete[0].resolve({ data: { ok: true, opcoes: [
            { transportadora: 'Resposta antiga', servico: 'PAC', prazo: '', valor: 500 }
        ], nao_cotaram: [] } }));
        assert.doesNotMatch(await page.$eval(seletorPrevia, e => e.textContent), /Resposta antiga/);
        await page.evaluate(() => {
            window.previaSimulada = { data: { ok: true, opcoes: [
                { transportadora: '<img src=x>', servico: 'PAC', prazo: '<b>3 dias</b>', valor: 19.5 },
                { transportadora: 'Azul Cargo', servico: 'Azul Expresso', prazo: '1 dia útil', valor: 25,
                    observacao: 'retirada na unidade da Azul' },
                { transportadora: 'Retira no Balcão', servico: 'Retirada no local', prazo: 'A combinar', valor: 0 }
            ], nao_cotaram: [{ fonte: 'Outra transportadora', motivo: '<b>não respondeu</b>' }] } };
            esperasFrete.at(-1).resolve(previaSimulada);
        });
        const seletorRadio = seletorPrevia + ' input[name="opcao-frete"]';
        const seletorContinuar = seletorPrevia + ' button[value="continuar"]';
        await page.waitForSelector(seletorRadio);
        assert.equal(await page.$(seletorPrevia + ' img'), null);
        assert.equal(await page.$(seletorPrevia + ' b'), null);
        const previa = await page.$eval(seletorPrevia, e => e.textContent);
        assert.match(previa, /<img src=x>.*PAC.*R\$ 19,50.*<b>3 dias<\/b>.*Azul Cargo.*R\$ 25,00/);
        const cartoes = await page.$$eval(seletorPrevia + ' li', els => els.map(e => e.textContent));
        assert.equal(cartoes.length, 3, 'fontes sem cotação não recebem cartão');
        assert.match(cartoes[1], /retirada na unidade da Azul/);
        assert.match(cartoes[2], /Retira no Balcão.*R\$ 0,00/);
        assert.match(previa, /Sem cotação nesta consulta: Outra transportadora \(<b>não respondeu<\/b>\)/);
        assert.equal((await page.$$(seletorRadio)).length, 3);
        assert.equal(await page.$eval(seletorRadio + '[value="2"]', e => e.disabled), true, 'Retira no Balcão não pode ser aplicada');
        assert.equal(await page.$(seletorRadio + ':checked'), null, 'nenhuma opção é escolhida por padrão');
        assert.equal(await page.$eval(seletorContinuar, e => e.disabled), true);
        await page.focus(seletorRadio + '[value="0"]');
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.$eval(seletorRadio + ':checked', e => e.value), '1');
        assert.equal(await page.$eval(seletorContinuar, e => e.disabled), false);
        await page.click(seletorPrevia + ' button[value="cancelar"]');
        await page.waitForFunction(seletor => !document.querySelector(seletor), {}, seletorPrevia);
        assert.deepEqual(await page.evaluate(() => [portalConfirmacoes.entrega, gravacoesDeEndereco.length, opcoesEscolhidas]), [true, 0, [null, null]]);
        await page.evaluate(() => { passosFrete.length = 0; void selecionarEnderecoEntrega(0); });
        await page.waitForSelector(seletorPrevia + '[open]');
        await page.evaluate(() => esperasFrete.at(-1).resolve(previaSimulada));
        await page.waitForSelector(seletorRadio + '[value="1"]');
        await page.click(seletorRadio + '[value="1"]');
        await page.click(seletorContinuar);
        await page.waitForFunction(() => portalDados.endereco.cep === '13010-000' && portalConfirmacoes.entrega === true);
        assert.deepEqual(await page.evaluate(() => confirmacoesPrevia), [null, true]);
        assert.deepEqual(await page.evaluate(() => gravacoesDeEndereco.map(g => g.p_acao)), ['selecionar']);
        assert.deepEqual(await page.evaluate(() => passosFrete), ['cotar', 'pendente', 'selecionar', 'aplicar', 'reler', 'aplicado']);
        assert.deepEqual(await page.evaluate(() => ultimaAplicacao), {
            numero: '123', token: 'teste', cep: '13010000', opcao: { transportadora: 'Azul Cargo', servico: 'Azul Expresso' }
        });
        assert.deepEqual(await page.evaluate(() => [portalDados.pedido.valor_frete, portalDados.pedido.valor_total,
            portalDados.freteEntregaPortal.situacao]), [31.25, 150.25, 'aplicado']);
        assert.deepEqual(await page.evaluate(() => opcoesEscolhidas.at(-1)), {
            transportadora: 'Azul Cargo', servico: 'Azul Expresso', prazo: '1 dia útil', valor: 25,
            observacao: 'retirada na unidade da Azul'
        });
        assert.deepEqual(await page.evaluate(() => Object.keys(gravacoesDeEndereco[0]).sort()), [
            'nome', 'p_acao', 'p_anterior', 'p_endereco', 'p_endereco_id', 'p_numero', 'p_token'
        ], 'o RPC de endereço não recebe valores cotados');

        await page.evaluate(async () => {
            await informarOutroEnderecoEntrega();
            const r = dadosDoFormularioEntrega();
            Object.assign(r.valores, portalDados.endereco, { cep: '01001000' });
            r.documentoLiberado = true;
            r.consultado = '01001000';
        });
        await page.waitForFunction(() => document.getElementById('portal-modal-enderecos').open);
        await page.evaluate(() => { void usarNovoEnderecoEntrega(); });
        await page.waitForSelector(seletorPrevia + '[open]');
        await page.evaluate(() => esperasFrete.at(-1).reject(new Error('Detalhe interno da integração')));
        await page.waitForFunction(seletor => document.querySelector(seletor)?.textContent.includes('Não foi possível consultar'), {}, seletorPrevia);
        assert.doesNotMatch(await page.$eval(seletorPrevia, e => e.textContent), /Detalhe interno/);
        assert.equal(await page.$eval(seletorPrevia + ' button[value="continuar"]', e => e.disabled), true);
        await page.click(seletorPrevia + ' button[value="cancelar"]');
        await page.waitForFunction(seletor => !document.querySelector(seletor), {}, seletorPrevia);
        assert.deepEqual(await page.evaluate(() => [portalConfirmacoes.entrega, confirmacoesPrevia, gravacoesDeEndereco.length]), [true, [null, true], 1]);
        for (const caso of [
            { status: 400, codigo: 'DADOS_INVALIDOS', erro: 'O CEP <img src=x> requer oito dígitos.', mensagem: 'O CEP <img src=x> requer oito dígitos.' },
            { status: 401, codigo: 'NAO_AUTORIZADO', erro: 'Detalhe da autenticação', mensagem: 'em alguns minutos' },
            { status: 404, codigo: 'NAO_ENCONTRADO', erro: 'Dados internos', mensagem: 'Reabra o Link do Cliente' },
            { status: 422, codigo: 'SEM_PESO', erro: 'Dados internos', mensagem: 'ainda não tem peso' },
            { status: 422, codigo: 'RECUSADO', erro: 'O CEP <img src=x> não existe.', mensagem: 'O CEP <img src=x> não existe.' },
            { status: 429, codigo: 'LIMITE', erro: 'Dados internos', retry_after: 18, cabecalho: '32', mensagem: '32 segundos' },
            { status: 429, codigo: 'LIMITE', erro: 'Dados internos', retry_after: 18, mensagem: '18 segundos' },
            { status: 503, codigo: 'INDISPONIVEL', erro: 'Dados internos', mensagem: 'em alguns minutos' },
            { status: 200, codigo: 'SEM_OPCOES', erro: 'Dados internos', mensagem: 'Nenhuma opção disponível' },
            { status: 200, somenteRetirada: true, mensagem: 'Nenhuma opção disponível' }
        ]) {
            await page.evaluate(() => { void usarNovoEnderecoEntrega(); });
            await page.waitForSelector(seletorPrevia + '[open]');
            const chamadas = await page.evaluate(caso => {
                const data = caso.somenteRetirada ? { ok: true, opcoes: [
                    { transportadora: 'Retira no Balcão', servico: 'Retirada no local', prazo: 'A combinar', valor: 0 }
                ] } : { ok: false, codigo: caso.codigo, erro: caso.erro, retry_after: caso.retry_after };
                if (caso.status === 200) esperasFrete.at(-1).resolve({ data });
                else {
                    const headers = caso.cabecalho ? { 'Retry-After': caso.cabecalho } : {};
                    esperasFrete.at(-1).resolve({
                        error: { context: new Response(JSON.stringify(data), { status: caso.status, headers }) }
                    });
                }
                return consultasFrete.length;
            }, caso);
            await page.waitForFunction((seletor, mensagem) => document.querySelector(seletor)?.textContent.includes(mensagem),
                {}, seletorPrevia, caso.mensagem);
            const texto = await page.$eval(seletorPrevia, e => e.textContent);
            assert.doesNotMatch(texto, /Dados internos|Detalhe da autenticação|R\$ 0,00/);
            assert.equal(await page.$(seletorPrevia + ' img'), null);
            assert.equal(await page.$eval(seletorPrevia + ' button[value="continuar"]', e => e.disabled), true);
            await page.click(seletorPrevia + ' button[value="cancelar"]');
            await page.waitForFunction(seletor => !document.querySelector(seletor), {}, seletorPrevia);
            assert.deepEqual(await page.evaluate(() => [consultasFrete.length, portalConfirmacoes.entrega, gravacoesDeEndereco.length]),
                [chamadas, true, 1]);
        }
        await page.evaluate(() => { void usarNovoEnderecoEntrega(); });
        await page.waitForSelector(seletorPrevia + '[open]');
        await page.evaluate(() => esperasFrete.at(-1).resolve({ data: { ok: true, opcoes: [
            { transportadora: 'Transportadora B', servico: 'Expresso', prazo: '', valor: 25 }
        ], nao_cotaram: [] } }));
        await page.waitForSelector(seletorRadio);
        assert.equal(await page.$eval(seletorContinuar, e => e.disabled), true, 'opção única exige confirmação explícita');
        await page.click(seletorRadio);
        await page.click(seletorContinuar);
        await page.waitForFunction(() => portalDados.endereco.cep === '01001000' && portalConfirmacoes.entrega === true);
        assert.deepEqual(await page.evaluate(() => gravacoesDeEndereco.map(g => g.p_acao)), ['selecionar', 'criar']);
        console.log('OK: prévia informativa antes de selecionar/criar, CEP, cancelamento, falha e resposta atrasada.');
        assert.deepEqual(erros, []);
        console.log('OK: navegador móvel — confirmar o endereço do ERP, selecionar por ID, criar pelo formulário e avançar.');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
