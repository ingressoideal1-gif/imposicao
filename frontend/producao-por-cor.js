/*
 * Produção por Cor
 *
 * Lista modelos por produto/cor e usa a janela compartilhada do Pedido.
 * A carga de pedidos e as gravações continuam nos caminhos comuns do painel.
 */
(function () {
    'use strict';

    const local = {
        active: false,
        loading: false,
        records: [],
        products: new Map(),
        productLabel: '',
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

    const modelIdentity = 'id,id_int,id_produto_proposta_origem,status_impressao,status_producao';
    const productIdentity = 'id,id_int,id_produto,nome_produto';
    const ownProductColumns = ['id_produto', 'produto_id'];
    const unavailableProductColumns = new Set();

    async function selectInBatches(client, table, columns, values, column = 'id_int', exact = {}) {
        const unique = Array.from(new Set(values.filter(Number.isFinite)));
        const rows = [];
        for (let start = 0; start < unique.length; start += 100) {
            const batch = unique.slice(start, start + 100);
            // Avança pelo tamanho recebido inclusive quando o servidor reduz a página.
            for (let offset = 0; ; ) {
                let query = client.from(table).select(columns).in(column, batch);
                for (const [field, value] of Object.entries(exact)) query = query.eq(field, value);
                const { data, error } = await query.order('id', { ascending: true }).range(offset, offset + 199);
                if (error) throw error;
                if (!Array.isArray(data)) throw new Error('Resposta incompleta ao carregar a lista.');
                if (!data.length) break;
                rows.push(...data);
                offset += data.length;
            }
        }
        return rows;
    }

    function clients() {
        const models = typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient;
        const products = typeof vibeClient !== 'undefined' && vibeClient ? vibeClient : models;
        if (!models || !products) throw new Error('Banco de dados não disponível.');
        return { models, products };
    }

    async function loadQueue() {
        const query = { tipo: 'status', status: window.SINAIS_NA_GRAFICA };
        const { data, error } = typeof lerDadosLista === 'function'
            ? await lerDadosLista(sinal => window.consultarPropostas(query, undefined, 'consultar', sinal), 'pedidos da fila', 90000)
            : await window.consultarPropostas(query);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Resposta incompleta ao carregar a fila.');
        const orders = new Map();
        for (const order of data) {
            const number = Number(order?.id_int);
            if (Number.isSafeInteger(number) && number > 0 && window.pedidoNaGrafica(order) && !window.pedidoJaPassouDaGrafica(order)) {
                orders.set(number, order);
            }
        }
        return orders;
    }

    async function ignoredOrders(client, numbers) {
        const arts = await selectInBatches(client, 'pedidos_artes', 'id_int,status', numbers);
        return new Set(arts.filter(art => text(art.status).trim().toUpperCase() === 'IGNORAR').map(art => Number(art.id_int)));
    }

    const originKey = row => `${row.id_int}:${row.id_produto_proposta_origem || row.id}`;
    const linkedProduct = (model, links) => links.get(`${model.id_int}:${model.id_produto_proposta_origem}`);
    const waiting = model => modeloEstaAguardando({ status: model.status_impressao || model.status_producao });
    const proposalLinks = rows => new Map(rows.map(row => [`${row.id_int}:${row.id}`, row]));

    function productOption(model, product) {
        const id = product ? product.id_produto : model.id_produto ?? model.produto_id;
        const identified = id != null && id !== '';
        const catalog = identified && (appState()?.produtosGlobais || [])
            .find(item => String(item.id_produto) === String(id));
        return {
            key: identified ? `id:${id}` : `origem:${originKey(model)}`,
            label: product?.nome_produto || (catalog && (catalog.nome_produto || catalog.nome || catalog.name))
                || (id != null ? `Produto #${id}` : `Produto não identificado · pedido #${model.id_int}`),
        };
    }

    async function readOptionalIdentity(client, field, columns, values, column, exact) {
        if (unavailableProductColumns.has(field)) return [];
        try {
            return await selectInBatches(client, 'pedidos_modelos', `${columns},${field}`, values, column, exact);
        } catch (error) {
            // Instalações antigas podem não expor a identidade própria do modelo.
            if (error.code === '42703' && String(error.message).includes(field)) {
                unavailableProductColumns.add(field);
                return [];
            }
            throw error;
        }
    }

    async function loadOwnIdentities(client, orphans) {
        const ids = orphans.map(model => Number(model.id));
        const results = await Promise.all(ownProductColumns.map(field =>
            readOptionalIdentity(client, field, 'id', ids, 'id')));
        const byId = new Map(orphans.map(model => [String(model.id), model]));
        for (const rows of results) {
            for (const row of rows) Object.assign(byId.get(String(row.id)), row);
        }
    }

    async function linksForModels(client, models, columns = productIdentity) {
        const ids = models.filter(model => model.id_produto_proposta_origem != null)
            .map(model => Number(model.id_produto_proposta_origem));
        return proposalLinks(await selectInBatches(client, 'produtos_proposta', columns, ids, 'id'));
    }

    async function loadProducts(aindaAtual) {
        const client = clients();
        const orders = await loadQueue();
        if (!aindaAtual()) return null;
        const numbers = [...orders.keys()];
        const ignored = await ignoredOrders(client.models, numbers);
        if (!aindaAtual()) return null;
        const eligible = numbers.filter(number => !ignored.has(number));
        const models = (await selectInBatches(client.models, 'pedidos_modelos', modelIdentity, eligible)).filter(waiting);
        if (!aindaAtual()) return null;
        const links = await linksForModels(client.products, models);
        await loadOwnIdentities(client.models, models.filter(model => !linkedProduct(model, links)));
        const products = new Map();
        for (const model of models) {
            const option = productOption(model, linkedProduct(model, links));
            if (!products.has(option.key)) products.set(option.key, option);
        }
        return products;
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

    async function findProductModels(client, productKey, orderNumbers, aindaAtual) {
        const linkFields = `${productIdentity},modelo_descri,amostra_cor_id,amostra_num_id`;
        const modelFields = `${modelIdentity},status_impressao_registrado_em,nome_modelo,quantidade,padrao,amostra_cor_id,amostra_num_id,gabarito_operacional,numeracao_inicio,numeracao_fim,verso_tipo`;
        let linked = [];
        let candidates;
        const catalogProduct = productKey.startsWith('id:');
        if (catalogProduct) {
            const id = productKey.slice(3);
            const [products, ...ownRows] = await Promise.all([
                selectInBatches(client.products, 'produtos_proposta', linkFields, orderNumbers, 'id_int', { id_produto: id }),
                ...ownProductColumns.map(field => readOptionalIdentity(client.models, field, modelIdentity,
                    orderNumbers, 'id_int', { [field]: id })),
            ]);
            linked = products;
            candidates = ownRows.flat();
        } else {
            const [, number, origin] = productKey.split(':');
            if (!orderNumbers.includes(Number(number))) return { models: [], links: new Map() };
            const byOrder = [Number(number)];
            const [byOrigin, byId] = await Promise.all([
                selectInBatches(client.models, 'pedidos_modelos', modelIdentity, byOrder, 'id_int',
                    { id_produto_proposta_origem: Number(origin) }),
                selectInBatches(client.models, 'pedidos_modelos', modelIdentity, [Number(origin)], 'id',
                    { id_int: Number(number) }),
            ]);
            candidates = [...byOrigin, ...byId];
        }
        if (!aindaAtual()) return null;

        // Uma origem existente do mesmo pedido prevalece sobre a identidade própria.
        const byId = new Map();
        for (const row of candidates.filter(waiting)) {
            byId.set(String(row.id), { ...byId.get(String(row.id)), ...row });
        }
        const aliases = [...byId.values()];
        const links = proposalLinks(linked);
        const otherLinks = await linksForModels(client.products, aliases.filter(model => !linkedProduct(model, links)), linkFields);
        for (const [key, row] of otherLinks) links.set(key, row);

        // As duas identidades antigas podem coexistir. A ordem de preferência
        // é a mesma do seletor, inclusive quando só uma delas casou na busca.
        await loadOwnIdentities(client.models, aliases.filter(model => !linkedProduct(model, links)));
        const matches = aliases.filter(model => {
            const product = linkedProduct(model, links);
            return (!catalogProduct || !product) && productOption(model, product).key === productKey;
        });
        if (!aindaAtual()) return null;
        const related = [...linked, ...matches].map(row => Number(row.id_int));
        const ignored = await ignoredOrders(client.models, related);
        if (!aindaAtual()) return null;
        const linkedIds = linked.filter(row => !ignored.has(Number(row.id_int))).map(row => Number(row.id));
        const modelIds = matches.filter(row => !ignored.has(Number(row.id_int))).map(row => Number(row.id));
        const oldFields = ownProductColumns.filter(field => matches.some(model => Object.hasOwn(model, field)));
        const [byOrigin, byModel] = await Promise.all([
            selectInBatches(client.models, 'pedidos_modelos', modelFields, linkedIds, 'id_produto_proposta_origem'),
            selectInBatches(client.models, 'pedidos_modelos', [modelFields, ...oldFields].join(','), modelIds, 'id'),
        ]);
        const selected = new Map();
        for (const row of byOrigin) {
            const product = linkedProduct(row, links);
            if (product && productOption(row, product).key === productKey) selected.set(String(row.id), row);
        }
        const matchedById = new Map(matches.map(model => [String(model.id), model]));
        for (const row of byModel) {
            const match = matchedById.get(String(row.id));
            if (String(row.id_int) !== String(match.id_int)
                || String(row.id_produto_proposta_origem) !== String(match.id_produto_proposta_origem)) continue;
            const model = { ...match, ...row };
            if (productOption(model, linkedProduct(model, links)).key === productKey) selected.set(String(row.id), model);
        }
        return { models: [...selected.values()].filter(waiting), links };
    }

    async function loadDeadlines(client, models) {
        const numbers = [...new Set(models.map(model => Number(model.id_int)))];
        const dates = await selectInBatches(client, 'propostas_os', 'id_int,data_termino', numbers);
        const due = dates.filter(row => row.data_termino);
        let hours = {};
        const station = typeof SERVIDA_PELA_NUVEM !== 'undefined' && SERVIDA_PELA_NUVEM === false;
        if (due.length && !station && typeof carregarHorasDosPrazos === 'function') {
            try {
                const ids = [...new Set(due.map(row => String(row.id_int)))];
                hours = await lerDadosLista(sinal => carregarHorasDosPrazos(client, ids, sinal), 'horários dos prazos');
            } catch (error) {
                console.warn('[Produção por Cor] Falha ao carregar horas dos prazos:', error);
            }
        }
        return new Map(due.map(row => [Number(row.id_int),
            typeof comporPrazoDoERP === 'function' ? comporPrazoDoERP(row.data_termino, hours[row.id_int]) : row.data_termino]));
    }

    async function loadRecords(productKey, aindaAtual) {
        const client = clients();
        const orders = await loadQueue();
        if (!aindaAtual()) return null;
        const result = await findProductModels(client, productKey, [...orders.keys()], aindaAtual);
        if (!aindaAtual()) return null;
        const models = result.models.filter(model => orders.has(Number(model.id_int)));
        if (!models.length) return [];
        const [colors, numbering, deadlines] = await Promise.all([
            loadCatalog('cores'),
            loadCatalog('numeracoes'),
            loadDeadlines(client.products, models),
        ]);

        return models.map(model => {
            const number = Number(model.id_int);
            const order = orders.get(number);
            const product = linkedProduct(model, result.links);
            const option = productOption(model, product);
            const color = colorInfo(model, colors, product);
            const ids = typeof reconciliarCorNumDoModelo === 'function'
                ? reconciliarCorNumDoModelo(model, colors, numbering) : { numId: model.amostra_num_id };
            const numId = ids.numId || product?.amostra_num_id;
            const num = numbering.find(item => String(item.id) === String(numId));
            const back = num && typeof window.isNumeracaoDuplex === 'function'
                ? (window.isNumeracaoDuplex(num) ? 'FxVerso' : 'Frente')
                : (['FxVerso', 'VERSO COMUM', 'VERSO FIXO', 'VERSO VARIÁVEL', 'VERSO VARIAVEL', 'FRENTE E VERSO'].includes(model.verso_tipo) ? 'FxVerso' : 'Frente');
            return {
                modelId: model.id,
                osId: `vibe_${number}`,
                orderNumber: model.id_int,
                client: window.nomePreferencialDaProposta?.(order) || order.cliente || '—',
                deadline: deadlines.get(number),
                productKey: option.key,
                productLabel: option.label,
                colorKey: color.key,
                colorLabel: color.label,
                colorSwatch: color.swatch,
                modelLabel: model.nome_modelo || product?.modelo_descri || `Modelo ${model.id}`,
                quantity: model.quantidade || 0,
                numbering: [model.numeracao_inicio, model.numeracao_fim].filter(v => v !== null && v !== undefined && v !== '').join(' – ') || (model.gabarito_operacional || '—'),
                back,
                status: model.status_impressao || model.status_producao || 'Aguardando',
                printStatusRecordedAt: model.status_impressao_registrado_em ?? null,
            };
        });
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

    function reconcileProductAvailability() {
        if (local.records.length && !local.records.some(modeloEstaAguardando)) local.products.delete(local.productKey);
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
        const list = [...local.products.values()];
        if (local.productKey && !local.products.has(local.productKey)) {
            list.push({ key: local.productKey, label: local.productLabel });
        }
        list.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
        const loadingProducts = local.loading && !local.productKey;
        const placeholder = loadingProducts ? 'Carregando produtos…'
            : local.error && !local.productKey ? 'Falha ao carregar produtos'
                : list.length ? 'Selecione um produto' : 'Nenhum produto aguardando';
        select.disabled = loadingProducts || !list.length;
        select.innerHTML = `<option value="" ${local.productKey ? '' : 'selected'}>${placeholder}</option>`
            + list.map(product => `<option value="${esc(product.key)}" ${product.key === local.productKey ? 'selected' : ''}>${esc(product.label)}</option>`).join('');
    }

    function renderColors() {
        const target = byId('ppc-color-list');
        if (!target) return;
        if (!local.productKey) {
            local.colorKey = '';
            target.innerHTML = '<div class="ppc-message">Selecione um produto.</div>';
            return;
        }
        if (local.loading || local.error) {
            target.innerHTML = local.loading ? '<div class="ppc-message">Consultando pedidos e quantidades…</div>' : '';
            return;
        }
        const list = colorsForProduct();
        if (!list.some(color => color.key === local.colorKey)) local.colorKey = '';
        target.innerHTML = list.length ? list.map(color => `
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
        const color = colorsForProduct().find(item => item.key === local.colorKey);
        const body = byId('ppc-model-list');
        const wrap = byId('ppc-table-wrap');
        const message = byId('ppc-message');
        const title = byId('ppc-list-title');
        const subtitle = byId('ppc-list-subtitle');
        const summary = byId('ppc-summary');
        if (title) title.textContent = local.productLabel || 'Modelos';
        if (subtitle) subtitle.textContent = color ? `${color.label} · somente modelos aguardando deste produto e desta cor` : 'Selecione uma cor.';
        if (summary) summary.textContent = filtered.length ? `${filtered.length} modelo${filtered.length === 1 ? '' : 's'}` : '';

        if (local.error || local.loading || !filtered.length) {
            if (body) body.innerHTML = '';
            if (wrap) wrap.hidden = true;
            if (message) {
                message.hidden = false;
                message.textContent = local.error || (local.loading ? 'Carregando…'
                    : (!local.productKey ? 'Selecione um produto.'
                        : (!local.records.some(modeloEstaAguardando) ? 'Nenhum modelo aguardando para este produto.'
                            : (!local.colorKey ? 'Selecione uma cor.' : 'Nenhum modelo aguardando para este produto e esta cor.'))));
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

    async function refresh(selectionChanged = false) {
        if (!local.active || (local.loading && !selectionChanged)) return;
        if (local.statusBusy.size) { local.refreshPending = true; return; }
        local.refreshPending = false;
        const request = ++local.refreshId;
        const productKey = local.productKey;
        const aindaAtual = () => local.active && request === local.refreshId && productKey === local.productKey;
        closeOpenModel();
        local.loading = true;
        local.error = '';
        local.records = [];
        render();
        const refreshButton = byId('ppc-refresh');
        if (refreshButton) refreshButton.disabled = true;
        try {
            if (!productKey) {
                const products = await loadProducts(aindaAtual);
                if (aindaAtual()) local.products = products;
                return;
            }
            const records = await loadRecords(productKey, aindaAtual);
            if (!aindaAtual()) return;
            local.records = records;
            if (records.length) {
                local.productLabel = records[0].productLabel;
                local.products.set(productKey, { key: productKey, label: local.productLabel });
            } else {
                local.products.delete(productKey);
            }
        } catch (error) {
            if (!aindaAtual()) return;
            console.error('[Produção por Cor] Falha ao carregar:', error);
            if (!productKey) local.products.clear();
            local.error = `Não foi possível carregar: ${error.message || error}`;
        } finally {
            if (aindaAtual()) {
                local.loading = false;
                if (refreshButton) refreshButton.disabled = false;
                render();
            }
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

    function statusDoItemCompleto(item) {
        return item.status_impressao || item.impressao || item.status_producao || 'Aguardando';
    }

    async function loadFullItem(record, aindaAtual) {
        const { modelId: itemId, osId } = record;
        const buscarItem = () => (window.getOSItens?.(osId) || [])
            .find(item => String(item.id) === String(itemId) && item._dbLoaded === true);
        await waitForItemLoad(osId);
        if (!aindaAtual()) return null;
        if (typeof window.prepararRestauracaoDeArte === 'function' && !window.findOSInState?.(osId)) {
            const shared = appState();
            const catalogosProntos = shared?.formatos?.length && shared?.numeracoes?.length && shared?.cores?.length;
            const order = await window.prepararRestauracaoDeArte(osId, aindaAtual, catalogosProntos);
            if (!order || !aindaAtual() || !window.pedidoNaGrafica(order)
                || (typeof window.pedidoIgnoradoNosPaineis === 'function' && window.pedidoIgnoradoNosPaineis(order))) return null;
            return buscarItem() || null;
        }

        // O carimbo também detecta uma correção concluída entre duas leituras
        // de Aguardando, quando só a arte e a hora mudaram.
        const itemEmCache = buscarItem();
        const atualizar = !!itemEmCache && (
            printStatus(statusDoItemCompleto(itemEmCache)) !== printStatus(record.status)
            || (itemEmCache.status_impressao_registrado_em ?? null) !== (record.printStatusRecordedAt ?? null)
        );
        const carregou = await window.loadOSItens(osId, { atualizar });
        if (carregou === false || !aindaAtual()) return null;
        await waitForItemLoad(osId);
        const item = buscarItem();
        if (item || atualizar) return item || null;

        // A pré-carga global ainda pode ter chegado durante a abertura.
        if (!aindaAtual() || await window.loadOSItens(osId, { atualizar: true }) === false) return null;
        await waitForItemLoad(osId);
        return buscarItem() || null;
    }

    async function conferirQrDoModeloAberto(record, fullItem, aindaAtual) {
        if (typeof window.conferirQrIdealDoModeloPorCor !== 'function'
            || typeof window.conferirColunasQrIdeal !== 'function'
            || typeof window.classificarModelosQrIdeal !== 'function') return;
        const pedido = record.orderNumber;
        const modelo = fullItem._pedidoModeloId;
        if (String(modelo) !== String(record.modelId)) return;
        const modelos = window.getOSItens(record.osId).filter(item => item._dbLoaded && item._pedidoModeloId != null)
            .map(item => ({ id: item._pedidoModeloId, amostra_num_id: item.amostra_num_id || item.numeracao_id }));
        if (!modelos.some(item => String(item.id) === String(modelo) && item.amostra_num_id)) return;
        const grupo = window.conferirColunasQrIdeal(pedido, modelos.filter(item => item.amostra_num_id).map(item => item.id))
            .find(coluna => coluna.modelos.includes(String(modelo)));
        if (!grupo) return;
        const candidatos = modelos.filter(item => grupo.modelos.includes(String(item.id)));
        let numeracoes = appState()?.numeracoes || [];
        const { desconhecidos } = window.classificarModelosQrIdeal(candidatos, numeracoes);
        if (desconhecidos.length && typeof window.recarregarNumeracoesDoPedido === 'function') {
            await window.recarregarNumeracoesDoPedido(record.osId, { itens: candidatos, comBanco: false, aindaAtual });
            if (!aindaAtual()) return;
            numeracoes = appState()?.numeracoes || [];
        }
        await window.conferirQrIdealDoModeloPorCor({ pedido, modelo, modelos: candidatos, numeracoes, aindaAtual });
    }

    async function openModel(itemId, osId) {
        if (!local.active || local.loading || local.error || local.statusBusy.size) return;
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
            fullItem = await loadFullItem(record, aindaAtual);
        } catch (error) {
            console.error('[Produção por Cor] Falha ao carregar modelo completo:', error);
        }
        if (!aindaAtual()) return;
        if (!fullItem) {
            if (typeof window.toast === 'function') window.toast('Não foi possível carregar a arte completa deste modelo.', 'error');
            return;
        }
        record.status = statusDoItemCompleto(fullItem);
        if (!modeloEstaAguardando(record)) {
            reconcileProductAvailability();
            render();
            return;
        }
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
            if (!aindaAtual()) return;
            local.ready = true;
            const modeloAberto = () => aindaAtual()
                && String(shared.activeOSItem?.itemId) === String(itemId)
                && String(shared.activeOSItem?.osId) === String(osId);
            if (modeloAberto()) {
                conferirQrDoModeloAberto(record, fullItem, modeloAberto)
                    .catch(error => console.warn('[Produção por Cor] Falha na conferência de QR Ideal:', error));
            }
        } catch (error) {
            if (!aindaAtual()) return;
            closeOpenModel();
            if (typeof window.toast === 'function') window.toast(`Não foi possível abrir o modelo: ${error.message || error}`, 'error');
        }
    }

    async function changeStatus(select) {
        const itemId = select.dataset.statusItem;
        const osId = select.dataset.statusOs;
        if (!local.active || local.loading || local.error || local.statusBusy.has(String(itemId))) return;
        const record = local.records.find(item => String(item.modelId) === String(itemId) && String(item.osId) === String(osId));
        if (!record) return;
        const status = select.value;
        const pageRequest = local.refreshId;
        const aindaAtual = () => local.active && pageRequest === local.refreshId && local.records.includes(record);
        local.statusBusy.add(String(itemId));
        select.disabled = true;
        try {
            const item = await loadFullItem(record, aindaAtual);
            if (!aindaAtual()) return;
            if (!item) throw new Error('Modelo não carregado. Atualize a lista e tente novamente.');
            const confirmed = await window.updateItemImpressao(itemId, osId, status);
            if (confirmed === true) {
                record.status = printStatus(status);
                reconcileProductAvailability();
            }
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
            product.addEventListener('change', () => {
                closeOpenModel();
                local.productKey = product.value;
                local.productLabel = local.products.get(local.productKey)?.label || '';
                local.colorKey = '';
                local.records = [];
                local.error = '';
                if (local.productKey) return refresh(true);
                local.refreshId += 1;
                local.loading = false;
                local.refreshPending = false;
                if (refreshButton) refreshButton.disabled = false;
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
            const shared = appState();
            local.savedSelection = shared ? {
                selectedOSItems: shared.selectedOSItems,
                combinacaoEntrePedidos: shared.combinacaoEntrePedidos,
                pedidoAberto: shared.pedidoAberto,
            } : null;
            if (typeof window.fecharJanelaDoModelo === 'function') window.fecharJanelaDoModelo();
            if (shared) { shared.selectedOSItems = []; shared.combinacaoEntrePedidos = false; }
            local.active = true;
            closeOpenModel();
            local.productKey = '';
            local.productLabel = '';
            local.colorKey = '';
            local.products.clear();
            bind();
            return await refresh();
        } catch (error) {
            // Falha ao preparar a janela compartilhada também precisa aparecer;
            // antes ocorria antes do try de refresh e deixava o select estático.
            local.active = true;
            local.loading = false;
            local.records = [];
            local.products.clear();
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
        local.active = false;
        local.refreshId += 1;
        local.loading = false;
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
        if (record) {
            record.status = detail.status;
            reconcileProductAvailability();
        }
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
