/*
 * Produção por Cor
 *
 * Lista modelos por produto/cor e usa a janela compartilhada do Pedido.
 * No NewProd, o seletor usa a fila sincronizada na estação. A conferência
 * para abrir um modelo e as gravações continuam nos caminhos comuns.
 */
(function () {
    'use strict';

    const local = {
        active: false,
        loading: false,
        pilotQueue: null,
        loadingDetails: false,
        detailError: '',
        detailRequest: null,
        records: [],
        colors: [],
        productKey: '',
        colorKey: '',
        openItemId: null,
        openOSId: null,
        error: '',
        opening: 0,
        refreshId: 0,
        savedSelection: null,
        ready: false,
        refreshPending: false,
        statusBusy: new Set(),
    };

    const byId = id => document.getElementById(id);
    const appState = () => (typeof state !== 'undefined' ? state : null);
    const text = value => String(value === null || value === undefined ? '' : value);
    const norm = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const esc = value => text(value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#039;');

    function printStatus(value) {
        // Modelos criados pelo fluxo compartilhado nascem sem status_impressao
        // e com status_producao=PENDENTE. O painel os mostra como Aguardando;
        // esse valor legado não pode excluir seu produto desta lista.
        if (norm(value) === 'pendente') return 'Aguardando';
        return typeof normalizarStatusImpressao === 'function'
            ? normalizarStatusImpressao(value) : (value || 'Aguardando');
    }

    function modeloEstaAguardando(record) {
        return printStatus(record && record.status) === 'Aguardando';
    }

    function modelosDoFiltro(records, productKey, colorKey) {
        return (records || []).filter(record =>
            String(record.productKey) === String(productKey)
            && String(record.colorKey) === String(colorKey)
            && modeloEstaAguardando(record));
    }

    function colorInfo(model, catalog, product) {
        let resolved = null;
        if (typeof reconciliarCorNumDoModelo === 'function') {
            try { resolved = reconciliarCorNumDoModelo(model, catalog || [], []); } catch (_) {}
        }
        const colorId = (resolved && resolved.corId) || model.amostra_cor_id || model.id_cor || model.cor_id
            || (product && (product.amostra_cor_id || product.id_cor)) || null;
        const color = colorId
            ? (catalog || []).find(item => String(item.id) === String(colorId))
            : (catalog || []).find(item => norm(item.name || item.nome) === norm(model.padrao || model.cor));
        const label = (color && (color.name || color.nome)) || model.padrao || model.cor || 'Sem cor definida';
        const key = color ? `id:${color.id}` : `nome:${norm(label)}`;
        const swatch = (color && (color.cor_referencia || color.hex || color.cor_hex)) || '#64748b';
        return { key, label, swatch };
    }

    function orderNumber(order) {
        return Number.parseInt(order && (order.numero || order.id_int), 10);
    }

    async function selectInBatches(client, table, columns, values, column = 'id_int') {
        if (table === 'propostas') {
            if (!values.length) return [];
            const { data, error } = await window.consultarPropostas({ tipo: 'numeros', numeros: values });
            if (error) throw error;
            return data || [];
        }
        const rows = [];
        const unique = values === null ? null : Array.from(new Set(values.filter(Number.isFinite)));
        const batches = unique === null ? [null] : [];
        for (let start = 0; unique && start < unique.length; start += 100) batches.push(unique.slice(start, start + 100));
        for (const batch of batches) {
            // O limite do servidor vale para LINHAS, não para pedidos.
            // Avança pelo tamanho recebido inclusive quando o servidor reduz a página.
            for (let offset = 0; ; ) {
                let query = client.from(table).select(columns);
                if (batch !== null) query = query.in(column, batch);
                const { data, error } = await query.order('id', { ascending: true }).range(offset, offset + 199);
                if (error) throw error;
                if (!Array.isArray(data)) throw new Error('Resposta incompleta ao carregar modelos.');
                if (!data.length) break;
                rows.push(...data);
                offset += data.length;
            }
        }
        return rows;
    }

    async function loadCatalog(name) {
        const currentState = appState();
        if (currentState && Array.isArray(currentState[name]) && currentState[name].length) {
            return currentState[name];
        }
        if (typeof window.api === 'function') {
            const rows = await window.api('GET', `/${name}`);
            if (Array.isArray(rows)) return rows;
        }
        throw new Error(`Não foi possível carregar o catálogo de ${name}.`);
    }

    async function loadRecords() {
        if (typeof window.loadOrdens !== 'function' || await window.loadOrdens() === false) {
            throw new Error('Não foi possível atualizar os pedidos. Tente atualizar a lista novamente.');
        }
        const currentState = appState();
        const orders = ((currentState && currentState.ordens) || []).filter(order => {
            if (typeof window.pedidoIgnoradoNosPaineis === 'function' && window.pedidoIgnoradoNosPaineis(order)) return false;
            if (window.pedidoJaPassouDaGrafica(order)) return false;
            return window.pedidoNaGrafica(order);
        });
        const modelsClient = typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient;
        const productsClient = (typeof vibeClient !== 'undefined' && vibeClient)
            ? vibeClient : modelsClient;
        if (!modelsClient || !productsClient) throw new Error('Banco de dados não disponível.');

        // Mesma fila base do Painel de Produção. Só consulta modelos dos
        // pedidos dessa fila, preservando a paginação e o status PENDENTE.
        const allModels = await selectInBatches(modelsClient, 'pedidos_modelos',
            'id,id_int,id_produto_proposta_origem,nome_modelo,quantidade,status_impressao,status_producao,status_arte,padrao,amostra_cor_id,amostra_num_id,gabarito_operacional,numeracao_inicio,numeracao_fim,verso_tipo,bloco', orders.map(orderNumber));
        const models = allModels.filter(model => modeloEstaAguardando({
            status: model.status_impressao || model.status_producao || 'Aguardando',
        }));
        const numbers = models.map(model => Number(model.id_int)).filter(Number.isFinite);
        const [products, colors, numbering] = await Promise.all([
            selectInBatches(productsClient, 'produtos_proposta',
                'id,id_int,id_produto,nome_produto,modelo_descri,amostra_cor_id,amostra_num_id', numbers),
            loadCatalog('cores'),
            loadCatalog('numeracoes'),
        ]);

        local.colors = colors;
        const orderMap = new Map(orders.map(order => [String(orderNumber(order)), order]));
        const productMap = new Map(products.map(product => [
            `${product.id_int}:${product.id}`,
            product,
        ]));
        // Modelos órfãos podem ter identidade própria. Só eles precisam da
        // linha completa, sem presumir colunas opcionais no schema remoto.
        const orphans = models.filter(model => !productMap.has(`${model.id_int}:${model.id_produto_proposta_origem}`));
        if (orphans.length) {
            const full = await selectInBatches(modelsClient, 'pedidos_modelos', '*',
                orphans.map(model => Number(model.id)).filter(Number.isFinite), 'id');
            const byModel = new Map(full.map(model => [String(model.id), model]));
            orphans.forEach(model => Object.assign(model, byModel.get(String(model.id)) || {}));
        }

        return models.map(model => {
            const order = orderMap.get(String(model.id_int));
            const product = productMap.get(`${model.id_int}:${model.id_produto_proposta_origem}`) || null;
            const productId = (product && product.id_produto) ?? model.id_produto ?? model.produto_id;
            const catalogProduct = ((currentState && currentState.produtosGlobais) || [])
                .find(item => productId != null && String(item.id_produto) === String(productId));
            const productLabel = (product && product.nome_produto)
                || (catalogProduct && (catalogProduct.nome_produto || catalogProduct.nome || catalogProduct.name))
                || (productId != null ? `Produto #${productId}` : `Produto não identificado · pedido #${model.id_int}`);
            const productKey = productId !== null && productId !== undefined && productId !== ''
                ? `id:${productId}` : `origem:${model.id_int}:${model.id_produto_proposta_origem || model.id}`;
            const color = colorInfo(model, colors, product);
            const ids = typeof reconciliarCorNumDoModelo === 'function'
                ? reconciliarCorNumDoModelo(model, colors, numbering) : { numId: model.amostra_num_id };
            const numId = ids.numId || (product && product.amostra_num_id);
            const num = numbering.find(item => String(item.id) === String(numId));
            const back = num && typeof window.isNumeracaoDuplex === 'function'
                ? (window.isNumeracaoDuplex(num) ? 'FxVerso' : 'Frente')
                : (['FxVerso', 'VERSO COMUM', 'VERSO FIXO', 'VERSO VARIÁVEL', 'VERSO VARIAVEL', 'FRENTE E VERSO'].includes(model.verso_tipo) ? 'FxVerso' : 'Frente');
            return {
                modelId: model.id,
                osId: order && order.id,
                orderNumber: model.id_int,
                client: (order && order.cliente) || '—',
                deadline: order && (order.prazo_entrega || order.prazo),
                productKey,
                productLabel,
                colorKey: color.key,
                colorLabel: color.label,
                colorSwatch: color.swatch,
                modelLabel: model.nome_modelo || (product && product.modelo_descri) || `Modelo ${model.id}`,
                quantity: model.quantidade || 0,
                numbering: [model.numeracao_inicio, model.numeracao_fim].filter(v => v !== null && v !== undefined && v !== '').join(' – ') || (model.gabarito_operacional || '—'),
                back,
                status: model.status_impressao || model.status_producao || 'Aguardando',
                block: model.bloco,
            };
        }).filter(record => record.osId !== null && record.osId !== undefined)
            .filter(modeloEstaAguardando);
    }

    const chaveDaOrigem = model => `${model.id_int}:${model.id_produto_proposta_origem}`;
    const chaveDoModelo = model => `${model.id_int}:${model.id}`;

    function indexarFilaLocal(dados) {
        const { lista, preparados } = dados;
        const ignorados = new Set(lista.artes.filter(arte => norm(arte.status) === 'ignorar')
            .map(arte => String(arte.id_int)));
        const pedidos = new Map(lista.pedidos.filter(pedido => !ignorados.has(String(pedido.id_int))
            && window.pedidoNaGrafica(pedido) && !window.pedidoJaPassouDaGrafica(pedido))
            .map(pedido => [String(pedido.id_int), pedido]));
        const origens = new Map(lista.origens.map(origem => [`${origem.id_int}:${origem.id}`, origem]));
        const nomes = new Map(lista.produtos.map(produto => [String(produto.id_produto), produto.nomeReal]));
        const completos = new Map();
        for (const { pedido, snapshot } of preparados) {
            if (!pedidos.has(String(pedido))) continue;
            for (const modelo of snapshot?.modelos || []) {
                if (String(modelo.id_int) === String(pedido)) {
                    completos.set(chaveDoModelo(modelo), { modelo, numeracoes: snapshot.numeracoes || [] });
                }
            }
        }

        const modelos = lista.modelos.filter(modelo => pedidos.has(String(modelo.id_int)));
        // Na entrada, lê identidade e status. Quantidade, cor e prazo são
        // resolvidos apenas para as linhas do produto selecionado.
        const status = modelos.map(modelo => ({
            id: modelo.id, id_int: modelo.id_int, status_impressao: modelo.status_impressao,
            status_producao: modelo.status_producao, status_impressao_em: modelo.status_impressao_em,
            status_impressao_registrado_em: modelo.status_impressao_registrado_em,
        }));
        window.PilotoOffline.aplicarConfirmacoesPorCor(status, dados);
        const produtos = new Map();
        const linhasPorModelo = new Map();
        modelos.forEach((modelo, indice) => {
            const situacao = status[indice].status_impressao || status[indice].status_producao || 'Aguardando';
            const candidato = completos.get(chaveDoModelo(modelo));
            const completo = candidato && chaveDaOrigem(candidato.modelo) === chaveDaOrigem(modelo) ? candidato : null;
            const origem = origens.get(chaveDaOrigem(modelo));
            const id = origem?.id_produto ?? modelo.id_produto ?? modelo.produto_id
                ?? completo?.modelo.id_produto ?? completo?.modelo.produto_id;
            const temId = id != null && id !== '';
            const key = temId ? `id:${id}` : `origem:${modelo.id_int}:${modelo.id_produto_proposta_origem || modelo.id}`;
            const label = origem?.nome_produto || nomes.get(String(id))
                || (temId ? `Produto #${id}` : `Produto não identificado · pedido #${modelo.id_int}`);
            if (!produtos.has(key)) produtos.set(key, { key, label, linhas: [] });
            const linha = { modelo, completo, origem, situacao };
            produtos.get(key).linhas.push(linha);
            linhasPorModelo.set(chaveDoModelo(modelo), linha);
        });
        return { dados, pedidos, produtos, linhasPorModelo };
    }

    function detalheLocal({ modelo, completo }) {
        if (!completo) return null;
        // A fila pode trazer um vínculo mais recente que a cópia preparada.
        if (modelo.amostra_num_id !== undefined && text(modelo.amostra_num_id) !== text(completo.modelo.amostra_num_id)) return null;
        return completo;
    }

    async function completarModelosLocais(faltantes, signal) {
        const client = typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient;
        if (!faltantes.length || !client || window.navigator?.onLine === false) return new Map();
        const modelos = new Map();
        const prazo = new AbortController();
        const cancelar = () => prazo.abort();
        signal.addEventListener('abort', cancelar, { once: true });
        const limite = setTimeout(cancelar, 5000);
        const expirou = new Promise(resolve => prazo.signal.addEventListener('abort', resolve, { once: true }));
        try {
            for (let inicio = 0; inicio < faltantes.length; inicio += 100) {
                if (signal.aborted || prazo.signal.aborted) break;
                const lote = faltantes.slice(inicio, inicio + 100);
                const chaves = new Map(lote.map(modelo => [chaveDoModelo(modelo), chaveDaOrigem(modelo)]));
                const consulta = client.from('pedidos_modelos')
                    .select('id,id_int,id_produto_proposta_origem,padrao,amostra_cor_id,amostra_num_id,gabarito_operacional,numeracao_inicio,numeracao_fim,verso_tipo,bloco')
                    .in('id', lote.map(modelo => modelo.id)).abortSignal(prazo.signal);
                const resposta = await Promise.race([consulta, expirou]);
                if (prazo.signal.aborted || resposta?.error || !Array.isArray(resposta?.data)) break;
                for (const modelo of resposta.data) {
                    if (chaves.get(chaveDoModelo(modelo)) === chaveDaOrigem(modelo)) modelos.set(chaveDoModelo(modelo), modelo);
                }
            }
        } catch (error) {
            if (!prazo.signal.aborted) console.warn('[Produção por Cor] Detalhes online indisponíveis:', error);
        } finally {
            clearTimeout(limite);
            signal.removeEventListener('abort', cancelar);
        }
        return modelos;
    }

    async function loadLocalRecords(fila, produto, signal) {
        const aguardando = linha => modeloEstaAguardando({ status: linha.situacao });
        const faltantes = produto.linhas.filter(linha => aguardando(linha) && !detalheLocal(linha)).map(linha => linha.modelo);
        const online = await completarModelosLocais(faltantes, signal);
        if (signal.aborted) return [];
        const linhas = produto.linhas.filter(aguardando);
        const cores = fila.dados.catalogos?.cores || appState()?.cores || [];
        const selecionados = new Set(linhas.map(({ modelo }) => String(modelo.id_int)));
        const prazos = new Map(fila.dados.lista.prazos.filter(prazo => selecionados.has(String(prazo.id_int)))
            .map(prazo => [String(prazo.id_int), prazo.data_termino]));
        return linhas.map(linha => {
            const { modelo, origem, situacao } = linha;
            const completo = detalheLocal(linha);
            const pedido = fila.pedidos.get(String(modelo.id_int));
            const detalhe = completo?.modelo || online.get(chaveDoModelo(modelo));
            const cor = detalhe ? colorInfo(detalhe, cores, origem)
                : { key: 'cor-a-conferir', label: 'Cor a conferir', swatch: '#64748b' };
            const numeracoes = completo?.numeracoes || [];
            const numId = detalhe && (typeof reconciliarCorNumDoModelo === 'function'
                ? reconciliarCorNumDoModelo(detalhe, cores, numeracoes).numId : detalhe.amostra_num_id);
            const num = numeracoes.find(item => String(item.id) === String(numId || origem?.amostra_num_id));
            const verso = detalhe ? (num && typeof window.isNumeracaoDuplex === 'function'
                ? window.isNumeracaoDuplex(num)
                : ['fxverso', 'verso comum', 'verso fixo', 'verso variavel', 'frente e verso'].includes(norm(detalhe.verso_tipo))) : null;
            const prazo = prazos.get(String(modelo.id_int));
            return {
                modelId: modelo.id, osId: `vibe_${modelo.id_int}`, orderNumber: modelo.id_int,
                client: (typeof nomePreferencialDaProposta === 'function' ? nomePreferencialDaProposta(pedido) : pedido.cliente) || '—',
                deadline: typeof comporPrazoDoERP === 'function' ? comporPrazoDoERP(prazo, null) : prazo,
                productKey: produto.key, productLabel: produto.label,
                colorKey: cor.key, colorLabel: cor.label, colorSwatch: cor.swatch,
                modelLabel: modelo.nome_modelo || detalhe?.nome_modelo || origem?.modelo_descri || `Modelo ${modelo.id}`,
                quantity: modelo.quantidade ?? 0,
                numbering: [detalhe?.numeracao_inicio, detalhe?.numeracao_fim].filter(v => v != null && v !== '').join(' – ')
                    || detalhe?.gabarito_operacional || '—',
                back: verso === null ? '—' : verso ? 'FxVerso' : 'Frente',
                status: situacao, block: detalhe?.bloco,
            };
        });
    }

    function products() {
        if (local.pilotQueue) return [...local.pilotQueue.produtos.values()]
            .filter(produto => produto.key === local.productKey
                || produto.linhas.some(linha => modeloEstaAguardando({ status: linha.situacao })))
            .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
        const map = new Map();
        local.records.filter(modeloEstaAguardando).forEach(record => {
            if (!map.has(record.productKey)) map.set(record.productKey, record.productLabel);
        });
        return Array.from(map, ([key, label]) => ({ key, label }))
            .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
    }

    function colorsForProduct() {
        const map = new Map();
        local.records.filter(record => record.productKey === local.productKey && modeloEstaAguardando(record)).forEach(record => {
            const current = map.get(record.colorKey) || { key: record.colorKey, label: record.colorLabel, swatch: record.colorSwatch, count: 0, orders: new Set(), units: 0 };
            current.count += 1;
            current.orders.add(String(record.orderNumber));
            const quantity = Number(record.quantity);
            if (Number.isFinite(quantity)) current.units += quantity;
            map.set(record.colorKey, current);
        });
        return Array.from(map.values()).sort((a, b) => b.units - a.units || a.label.localeCompare(b.label, 'pt-BR'));
    }

    function formatDate(value) {
        if (!value) return '—';
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split('-').reverse().join('/');
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? esc(value)
            : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    }

    function safeWindowBeforeRender() {
        const preview = byId('ped-preview-card-container');
        const home = byId('ped-preview-home');
        if (preview && home && !home.contains(preview)) home.appendChild(preview);
    }

    function restoreWindowAfterRender() {
        if (!local.active || !local.openItemId) return;
        const host = document.querySelector(`.ppc-window-host[data-item-id="${CSS.escape(String(local.openItemId))}"]`);
        const preview = byId('ped-preview-card-container');
        if (host && preview) {
            host.appendChild(preview);
            preview.style.display = 'block';
        }
    }

    function renderProducts() {
        const select = byId('ppc-product-select');
        if (!select) return;
        const list = products();
        if (!list.some(product => product.key === local.productKey)) local.productKey = '';
        const placeholder = local.loading ? 'Carregando produtos…'
            : local.error ? 'Falha ao carregar produtos'
                : list.length ? 'Selecione um produto' : 'Nenhum produto aguardando';
        select.disabled = local.loading || !!local.error || !list.length || local.statusBusy.size > 0;
        select.innerHTML = `<option value="" ${local.productKey ? '' : 'selected'}>${placeholder}</option>`
            + list.map(product => `<option value="${esc(product.key)}" ${product.key === local.productKey ? 'selected' : ''}>${esc(product.label)}</option>`).join('');
    }

    function renderColors() {
        if (!local.productKey) {
            local.colorKey = '';
            const target = byId('ppc-color-list');
            if (target) target.innerHTML = '<div class="ppc-message">Selecione um produto.</div>';
            return;
        }
        const list = colorsForProduct();
        if (!list.some(color => color.key === local.colorKey)) local.colorKey = '';
        const target = byId('ppc-color-list');
        if (!target) return;
        target.innerHTML = local.loadingDetails ? '<div class="ppc-message">Carregando cores…</div>'
            : local.detailError ? '<div class="ppc-message">Use Atualizar lista para tentar novamente.</div>'
            : list.length ? list.map(color => `
            <button type="button" class="ppc-color-button ${color.key === local.colorKey ? 'active' : ''}" data-color-key="${esc(color.key)}">
                <span class="ppc-swatch" style="--ppc-swatch:${esc(color.swatch)}"></span>
                <span>${esc(color.label)}</span>
                <span class="ppc-count">
                    <span>${color.orders.size.toLocaleString('pt-BR')} ${color.orders.size === 1 ? 'pedido' : 'pedidos'}</span>
                    <span>${color.count.toLocaleString('pt-BR')} ${color.count === 1 ? 'modelo' : 'modelos'}</span>
                    <span>${color.units.toLocaleString('pt-BR')} ${color.units === 1 ? 'unidade' : 'unidades'}</span>
                </span>
            </button>`).join('') : '<div class="ppc-message">Nenhuma cor para este produto.</div>';
    }

    function renderModels() {
        if (!local.active) return;
        safeWindowBeforeRender();
        const filtered = modelosDoFiltro(local.records, local.productKey, local.colorKey)
            .slice().sort((a, b) => {
                const statusRank = status => norm(status) === 'impresso' ? 2 : (norm(status) === 'corrigir arte' ? 1 : 0);
                return statusRank(a.status) - statusRank(b.status)
                    || Number(a.orderNumber) - Number(b.orderNumber)
                    || a.modelLabel.localeCompare(b.modelLabel, 'pt-BR');
            });
        if (local.openItemId && !filtered.some(record => String(record.modelId) === String(local.openItemId))) {
            closeOpenModel();
        }
        const product = products().find(item => item.key === local.productKey);
        const color = colorsForProduct().find(item => item.key === local.colorKey);
        const body = byId('ppc-model-list');
        const wrap = byId('ppc-table-wrap');
        const message = byId('ppc-message');
        const title = byId('ppc-list-title');
        const subtitle = byId('ppc-list-subtitle');
        const summary = byId('ppc-summary');
        if (title) title.textContent = product ? product.label : 'Modelos';
        if (subtitle) subtitle.textContent = color ? `${color.label} · somente modelos aguardando deste produto e desta cor`
            : local.pilotQueue?.dados.parcial ? 'Lista parcial da estação. Exibindo os pedidos preparados.' : 'Selecione uma cor.';
        if (summary) summary.textContent = filtered.length ? `${filtered.length} modelo${filtered.length === 1 ? '' : 's'}` : '';

        if (local.error || local.detailError || local.loading || local.loadingDetails || !filtered.length) {
            if (body) body.innerHTML = '';
            if (wrap) wrap.hidden = true;
            if (message) {
                message.hidden = false;
                message.textContent = local.error || local.detailError || (local.loadingDetails ? 'Carregando os modelos do produto…'
                    : (!local.productKey ? 'Selecione um produto.'
                        : (!local.colorKey ? 'Selecione uma cor.' : 'Nenhum modelo aguardando para este produto e esta cor.')));
            }
            return;
        }
        if (message) message.hidden = true;
        if (wrap) wrap.hidden = false;
        body.innerHTML = filtered.map(record => {
            const open = String(record.modelId) === String(local.openItemId);
            const normalizedStatus = printStatus(record.status);
            return `
                <tr class="ppc-model-row ${open ? 'open' : ''}" data-item-id="${esc(record.modelId)}" data-os-id="${esc(record.osId)}">
                    <td class="ppc-order">#${esc(record.orderNumber)}</td>
                    <td class="ppc-model-name" data-pacote-modelo="${esc(record.modelId)}">${esc(record.modelLabel)}</td>
                    <td class="ppc-muted">${esc(record.client)}</td><td>${esc(record.quantity)}</td>
                    <td>${esc(record.numbering)}</td><td>${esc(record.back)}</td><td>${formatDate(record.deadline)}</td>
                    <td><select class="ppc-status" ${local.statusBusy.has(String(record.modelId)) ? 'disabled' : ''} data-status-item="${esc(record.modelId)}" data-status-os="${esc(record.osId)}">
                        <option value="Aguardando" ${normalizedStatus === 'Aguardando' ? 'selected' : ''}>Aguardando</option>
                        <option value="Impresso" ${normalizedStatus === 'Impresso' ? 'selected' : ''}>Impresso</option>
                        <option value="Corrigir Arte" ${normalizedStatus === 'Corrigir Arte' ? 'selected' : ''}>Corrigir Arte</option>
                    </select></td>
                </tr>
                ${open ? `<tr class="ppc-window-row"><td colspan="8"><div class="ppc-window-host" data-item-id="${esc(record.modelId)}"></div></td></tr>` : ''}`;
        }).join('');
        restoreWindowAfterRender();
    }

    function render() {
        if (!local.active) return;
        renderProducts();
        renderColors();
        renderModels();
    }

    function closeOpenModel() {
        local.opening += 1;
        local.ready = false;
        window.limparAvisosQrIdealPorCor?.();
        if (local.openItemId && typeof window.fecharJanelaDoModelo === 'function') {
            window.fecharJanelaDoModelo();
        }
        local.openItemId = null;
        local.openOSId = null;
        safeWindowBeforeRender();
    }

    function cancelarDetalhes() {
        local.detailRequest?.abort();
        local.detailRequest = null;
        local.loadingDetails = false;
        local.detailError = '';
    }

    async function carregarProdutoLocal(colorKey = '') {
        cancelarDetalhes();
        local.records = [];
        local.colorKey = '';
        const fila = local.pilotQueue;
        const produto = fila?.produtos.get(local.productKey);
        if (!produto) { render(); return; }
        const controle = new AbortController();
        local.detailRequest = controle;
        local.loadingDetails = true;
        render();
        try {
            const registros = await loadLocalRecords(fila, produto, controle.signal);
            if (controle.signal.aborted) return;
            local.records = registros;
            local.colorKey = colorKey;
        } catch (error) {
            if (controle.signal.aborted) return;
            console.error('[Produção por Cor] Falha ao carregar produto:', error);
            local.detailError = 'Não foi possível carregar os modelos deste produto. Atualize a lista e tente novamente.';
        } finally {
            if (local.detailRequest === controle) {
                local.detailRequest = null;
                local.loadingDetails = false;
                render();
            }
        }
    }

    async function refresh(atualizar = true) {
        if (!local.active || local.loading) return;
        if (local.statusBusy.size) { local.refreshPending = true; return; }
        local.refreshPending = false;
        const request = ++local.refreshId;
        const piloto = window.PilotoOffline;
        const colorKey = local.colorKey;
        closeOpenModel();
        cancelarDetalhes();
        if (piloto?.dadosPorCor) local.records = [];
        local.loading = true;
        local.error = '';
        render();
        const refreshButton = byId('ppc-refresh');
        if (refreshButton) refreshButton.disabled = true;
        try {
            if (piloto?.dadosPorCor) {
                const dados = await piloto.dadosPorCor(atualizar);
                if (!local.active || request !== local.refreshId) return;
                local.pilotQueue = indexarFilaLocal(dados);
            } else {
                const records = await loadRecords();
                if (!local.active || request !== local.refreshId) return;
                local.records = records;
            }
        } catch (error) {
            console.error('[Produção por Cor] Falha ao carregar:', error);
            if (!local.active || request !== local.refreshId) return;
            local.records = [];
            local.pilotQueue = null;
            local.error = `Não foi possível carregar: ${error.message || error}`;
        } finally {
            if (request === local.refreshId) {
                local.loading = false;
                if (refreshButton) refreshButton.disabled = false;
                render();
            }
        }
        if (local.active && request === local.refreshId && local.pilotQueue && local.productKey) {
            return carregarProdutoLocal(colorKey);
        }
    }

    async function waitForItemLoad(osId, timeoutMs = 10000) {
        const started = Date.now();
        const currentState = appState();
        while (currentState && currentState._loadingOSItens && currentState._loadingOSItens[osId]) {
            if (Date.now() - started >= timeoutMs) throw new Error('Tempo excedido ao carregar o modelo.');
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    }

    async function loadFullItem(itemId, osId) {
        await waitForItemLoad(osId);
        await window.loadOSItens(osId);
        await waitForItemLoad(osId);
        let items = typeof window.getOSItens === 'function' ? window.getOSItens(osId) : [];
        let item = items.find(candidate => String(candidate.id) === String(itemId));
        if (item && item._dbLoaded === true) return item;

        // Se outra abertura havia deixado apenas a pré-carga global, pede a
        // carga completa novamente e só então permite que a imposição escolha
        // entre a arte do modelo e a cor. É o mesmo item usado pelo Pedido.
        await window.loadOSItens(osId);
        await waitForItemLoad(osId);
        items = typeof window.getOSItens === 'function' ? window.getOSItens(osId) : [];
        item = items.find(candidate => String(candidate.id) === String(itemId));
        return item && item._dbLoaded === true ? item : null;
    }

    async function prepareLocalItem(itemId, osId, aindaAtual) {
        const selecao = window.PilotoSelecao;
        if (!selecao) return loadFullItem(itemId, osId);
        const contexto = selecao.iniciarPedido(osId);
        const snapshotLocal = await selecao.carregarPedidoLocal(osId, aindaAtual, contexto);
        if (!aindaAtual() || !snapshotLocal) return null;
        await waitForItemLoad(osId);
        if (!aindaAtual()) return null;
        mesclarNumeracoesNoCatalogo(appState().numeracoes,
            structuredClone(snapshotLocal.numeracoes).map(normalizarNumeracaoLida));
        const carregado = await window.loadOSItens(osId, {
            atualizar: true, exigirModelos: true, snapshotLocal,
        });
        if (!aindaAtual()) return null;
        if (carregado === false) throw new Error('Não foi possível carregar os modelos locais do pedido.');
        if (window.PilotoOffline) await window.PilotoOffline.aplicarConfirmacoes(osId);
        if (!aindaAtual()) return null;
        const items = window.getOSItens(osId) || [];
        const item = items.find(candidate => String(candidate.id) === String(itemId));
        if (!item || items.some(candidate => candidate._pedidoModeloId == null || candidate._dbLoaded !== true)) {
            throw new Error('Os modelos de produção não foram confirmados. Atualize o pedido antes de abrir.');
        }
        await selecao.conferirPedido(osId, aindaAtual, contexto);
        return aindaAtual() ? item : null;
    }

    function registrarStatus(record, status) {
        record.status = status;
        atualizarStatusDaFila(record.orderNumber, record.modelId, status);
    }

    function atualizarStatusDaFila(pedido, item, status) {
        const linha = local.pilotQueue?.linhasPorModelo.get(`${pedido}:${item}`);
        if (linha) linha.situacao = status;
    }

    async function openModel(itemId, osId) {
        if (!local.active || local.loading || local.error || local.loadingDetails || local.detailError || local.statusBusy.size) return;
        const record = modelosDoFiltro(local.records, local.productKey, local.colorKey)
            .find(item => String(item.modelId) === String(itemId) && String(item.osId) === String(osId));
        if (!record) return;
        if (String(local.openItemId) === String(itemId) && typeof window.fecharJanelaDoModelo === 'function') {
            closeOpenModel();
            return;
        }
        if (typeof window.loadOSItens !== 'function' || typeof window.enviarParaPedido !== 'function') {
            if (typeof window.toast === 'function') window.toast('Janela de Pedido indisponível.', 'error');
            return;
        }
        closeOpenModel();
        const request = local.opening;
        const aindaAtual = () => local.active && request === local.opening && modeloEstaAguardando(record);
        let fullItem = null;
        try {
            if (local.pilotQueue) {
                const ordem = await window.PilotoOffline.prepararOrdemPorCor(record.orderNumber, local.pilotQueue.dados, aindaAtual);
                if (!aindaAtual()) return;
                if (!ordem) throw new Error('Pedido indisponível na lista da estação. Atualize a lista.');
            }
            fullItem = await prepareLocalItem(itemId, osId, aindaAtual);
        } catch (error) {
            console.error('[Produção por Cor] Falha ao carregar modelo completo:', error);
            if (aindaAtual() && typeof window.toast === 'function') {
                window.toast(`Não foi possível abrir o modelo: ${error.message || error}`, 'error');
            }
            return;
        }
        if (!aindaAtual()) return;
        if (!fullItem) {
            if (typeof window.toast === 'function') window.toast('Não foi possível carregar a arte completa deste modelo.', 'error');
            return;
        }
        registrarStatus(record, fullItem.status_impressao || fullItem.impressao || fullItem.status_producao || 'Aguardando');
        if (!modeloEstaAguardando(record)) { render(); return; }
        const shared = appState();
        shared.selectedOSItems = [];
        shared.combinacaoEntrePedidos = false;
        shared.pedArtFile = null;
        shared.pedArtVersoFile = null;
        const fileInput = byId('ped-file');
        if (fileInput) fileInput.value = '';
        local.openItemId = itemId;
        local.openOSId = osId;
        renderModels();
        try {
            await window.enviarParaPedido(itemId, osId, { aindaAtual });
        } catch (error) {
            if (!aindaAtual()) return;
            closeOpenModel();
            if (typeof window.toast === 'function') window.toast(`Não foi possível abrir o modelo: ${error.message || error}`, 'error');
            return;
        }
        if (!aindaAtual()) return;
        local.ready = true;
        const aindaAberto = () => {
            const active = appState()?.activeOSItem;
            return aindaAtual() && String(active?.itemId) === String(itemId) && String(active?.osId) === String(osId);
        };
        if (!aindaAberto()) return;
        try {
            const snapshot = window.PilotoSelecao?.snapshotPedido?.(osId);
            if (!snapshot) return;
            await window.conferirQrIdealDoModeloPorCor?.({
                pedido: record.orderNumber, modelo: itemId,
                modelos: snapshot.modelos, numeracoes: snapshot.numeracoes, aindaAtual: aindaAberto,
            });
        } catch (error) {
            if (aindaAberto()) console.warn('[Produção por Cor] Falha no aviso de QR Ideal:', error);
        }
    }

    async function changeStatus(select) {
        const itemId = select.dataset.statusItem;
        const osId = select.dataset.statusOs;
        if (!local.active || local.loading || local.error || local.loadingDetails || local.detailError
            || local.statusBusy.has(String(itemId))) return;
        const record = local.records.find(item => String(item.modelId) === String(itemId) && String(item.osId) === String(osId));
        if (!record) return;
        const status = select.value;
        const pageRequest = local.refreshId;
        const aindaAtual = () => local.active && pageRequest === local.refreshId && local.records.includes(record);
        local.statusBusy.add(String(itemId));
        select.disabled = true;
        renderProducts();
        try {
            if (local.pilotQueue) {
                const ordem = await window.PilotoOffline.prepararOrdemPorCor(record.orderNumber, local.pilotQueue.dados, aindaAtual);
                if (!aindaAtual()) return;
                if (!ordem) throw new Error('Pedido indisponível na lista da estação. Atualize a lista.');
            }
            const item = await loadFullItem(itemId, osId);
            if (!item) throw new Error('Modelo não carregado. Atualize a lista e tente novamente.');
            // Sair da página durante a carga não deve disparar uma gravação atrasada.
            if (!aindaAtual()) return;
            const confirmed = await window.updateItemImpressao(itemId, osId, status);
            if (confirmed === true && aindaAtual()) registrarStatus(record, printStatus(status));
        } catch (error) {
            if (typeof window.toast === 'function') window.toast(error.message || String(error), 'error');
        } finally {
            local.statusBusy.delete(String(itemId));
            select.disabled = false;
            select.value = printStatus(record.status);
            render();
            if (local.active && local.refreshPending && !local.statusBusy.size) await refresh();
        }
    }

    function bind() {
        const product = byId('ppc-product-select');
        const colors = byId('ppc-color-list');
        const body = byId('ppc-model-list');
        const refreshButton = byId('ppc-refresh');
        if (product && !product.dataset.ppcBound) {
            product.dataset.ppcBound = '1';
            product.addEventListener('change', async () => {
                closeOpenModel();
                local.productKey = product.value;
                local.colorKey = '';
                if (local.pilotQueue) return carregarProdutoLocal();
                render();
            });
        }
        if (colors && !colors.dataset.ppcBound) {
            colors.dataset.ppcBound = '1';
            colors.addEventListener('click', event => {
                const button = event.target.closest('[data-color-key]');
                if (!button) return;
                closeOpenModel();
                local.colorKey = button.dataset.colorKey;
                renderColors(); renderModels();
            });
        }
        if (body && !body.dataset.ppcBound) {
            body.dataset.ppcBound = '1';
            body.addEventListener('click', event => {
                if (event.target.closest('.ppc-status')) return;
                const row = event.target.closest('.ppc-model-row');
                if (row) openModel(row.dataset.itemId, row.dataset.osId);
            });
            body.addEventListener('change', async event => {
                const select = event.target.closest('.ppc-status');
                if (!select || typeof window.updateItemImpressao !== 'function') return;
                await changeStatus(select);
            });
        }
        if (refreshButton && !refreshButton.dataset.ppcBound) {
            refreshButton.dataset.ppcBound = '1';
            refreshButton.addEventListener('click', () => local.active ? refresh() : openPage());
        }
    }

    async function openPage() {
        if (local.active) return;
        try {
            if (!local.active) {
                window.limparAvisosQrIdealPorCor?.();
                const shared = appState();
                local.savedSelection = shared ? {
                    selectedOSItems: shared.selectedOSItems,
                    combinacaoEntrePedidos: shared.combinacaoEntrePedidos,
                    pedidoAberto: shared.pedidoAberto,
                } : null;
                if (typeof window.fecharJanelaDoModelo === 'function') window.fecharJanelaDoModelo();
                if (shared) { shared.selectedOSItems = []; shared.combinacaoEntrePedidos = false; }
            }
            local.active = true;
            closeOpenModel();
            local.productKey = '';
            local.colorKey = '';
            bind();
            return await refresh(false);
        } catch (error) {
            // Falha ao preparar a janela compartilhada também precisa aparecer;
            // antes ocorria antes do try de refresh e deixava o select estático.
            local.active = true;
            local.loading = false;
            local.records = [];
            local.openItemId = null;
            local.openOSId = null;
            local.error = `Não foi possível abrir Produção por Cor: ${error.message || error}`;
            console.error('[Produção por Cor] Falha ao abrir:', error);
            render();
        }
    }

    function leavePage() {
        if (!local.active) return;
        closeOpenModel();
        cancelarDetalhes();
        local.active = false;
        local.refreshId += 1;
        local.loading = false;
        local.pilotQueue = null;
        local.records = [];
        const shared = appState();
        if (shared && local.savedSelection) Object.assign(shared, local.savedSelection);
        local.savedSelection = null;
    }

    window.PedidoJanelaExterna = {
        validarGeracao() {
            if (!local.active) return null;
            const request = local.opening;
            return () => local.active && local.ready && request === local.opening
                && !local.loading && !local.error && !local.statusBusy.size
                && String(appState().activeOSItem?.itemId) === String(local.openItemId)
                && String(appState().activeOSItem?.osId) === String(local.openOSId)
                && !(appState().selectedOSItems || []).length;
        },
        obterHost(itemId) {
            if (!local.active || String(local.openItemId) !== String(itemId)) return null;
            return document.querySelector(`.ppc-window-host[data-item-id="${CSS.escape(String(itemId))}"]`);
        },
        manterForaDaCasa() { return local.active && !!local.openItemId; },
        manterViewAtual(itemId, osId) {
            return local.active && String(local.openItemId) === String(itemId) && String(local.openOSId) === String(osId);
        },
        aoFechar() {
            if (!local.active) return;
            local.opening += 1;
            local.ready = false;
            window.limparAvisosQrIdealPorCor?.();
            local.openItemId = null;
            local.openOSId = null;
            setTimeout(() => { if (local.active) renderModels(); }, 0);
        },
    };

    window.addEventListener('pedidos-modelo-status-impressao', event => {
        const detail = event.detail || {};
        const record = local.records.find(item => String(item.modelId) === String(detail.itemId)
            && String(item.osId) === String(detail.osId));
        if (record) registrarStatus(record, detail.status);
        else if (String(detail.osId).startsWith('vibe_')) atualizarStatusDaFila(String(detail.osId).slice(5), detail.itemId, detail.status);
        if (local.active) render();
    });

    window.ProducaoPorCorPainel = { abrir: openPage, sair: leavePage, atualizar: refresh };
    window.ProducaoPorCorUtils = { modelosDoFiltro };

    // A tela pode ser restaurada/ativada por outro caminho de navegação.
    // Vincular o botão e acompanhar a seção real evita uma página visível
    // com o dropdown estático e sem sequer iniciar a carga.
    function acompanharVisibilidade() {
        const view = byId('view-producao-cor');
        if (!view) return;
        bind();
        const sync = () => {
            const visible = view.style.display !== 'none'
                && (view.classList.contains('active') || view.style.display === 'block');
            if (visible && !local.active) openPage();
            else if (!visible && local.active) leavePage();
        };
        new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ['class', 'style'] });
        sync();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', acompanharVisibilidade, { once: true });
    else acompanharVisibilidade();
}());
