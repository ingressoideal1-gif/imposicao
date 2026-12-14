/* Mapa ADM: consulta independente da tabela; nenhuma gravacao de rotas/pedidos. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const origem = 'Rua Felizardo de Farias, 81, Medianeira, Porto Alegre, RS, 90660-130, Brasil';
    const permitido = () => window.EntregasAcesso?.consultar===true;
    const node = (tag, value, cls) => { const n = document.createElement(tag); n.textContent = value; if (cls) n.className = cls; return n; };
    let geracao = 0, popupGeracao = 0, mapa, api, loader, info, bounds, config = {}, marcadores = [], linhas = [], selecionado = null;
    const cores = new Map(), locais = new Map(), caminhos = new Map();
    const palette = ['#8b3fd6', '#e8590c', '#00856a', '#ce3067', '#b18200', '#007eaa', '#783f23'];
    const situacao = row => row.entregador_id ? row.entregador || 'Atribuído' : row.status_erp === 'EXPEDICAO' ? 'Pronto para expedir' : row.status_erp === 'EM TRANSITO' ? 'Em deslocamento' : row.status_erp === 'EM PRODUCAO' ? 'Em produção' : 'Em preparação';
    const corPedido = row => row.entregador_id ? cor(row.entregador_id) : ['EXPEDICAO', 'EM TRANSITO'].includes(row.status_erp) ? '#2563eb' : '#64748b';
    function cor(id) {
        if (!id) return '#64748b';
        if (!cores.has(id)) cores.set(id, palette[cores.size] || `hsl(${(cores.size * 137.508) % 360} 65% 40%)`);
        return cores.get(id);
    }
    function apagarDesenho() {
        popupGeracao++;
        marcadores.forEach(m => { m.marker.map = null; }); linhas.forEach(l => l.line.setMap(null));
        marcadores = []; linhas = []; info?.close(); bounds = null; selecionado = null;
    }
    function limpar() {
        geracao++; apagarDesenho(); locais.clear(); caminhos.clear(); cores.clear(); config = {};
        if (mapa) { mapa = null; $('ve-mapa').replaceChildren(); }
        for (const id of ['ve-mapa-legenda', 've-mapa-erros']) $(id)?.replaceChildren();
        for (const id of ['ve-total', 've-sem-entregador', 've-total-rotas']) if ($(id)) $(id).textContent = '—';
        if ($('ve-mapa-status')) $('ve-mapa-status').textContent = '';
        if ($('ve-mapa-pendencias')) $('ve-mapa-pendencias').hidden = true;
    }
    function falha(texto) {
        $('ve-mapa-status').textContent = texto;
        if (!mapa) { const n = node('div', '', 've-mapa-vazio'); n.append(node('strong', 'Mapa ainda indisponível'), node('p', texto)); $('ve-mapa').replaceChildren(n); }
    }
    async function carregarGoogle() {
        if (!window.google?.maps?.importLibrary) {
            const key = config.apiKey;
            if (!key) throw new Error('Aguardando ativação do Google Maps. Os pedidos e a gestão de rotas continuam disponíveis abaixo.');
            if (!loader) loader = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                const timer = setTimeout(() => { script.remove(); loader = null; reject(new Error('O mapa demorou para responder. Tente atualizar.')); }, 20000);
                window.__veMapaPronto = () => { clearTimeout(timer); resolve(); };
                script.onerror = () => { clearTimeout(timer); script.remove(); loader = null; reject(new Error('Não foi possível carregar o Google Maps.')); };
                script.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({ key, v: 'weekly', loading: 'async', callback: '__veMapaPronto', language: 'pt-BR', region: 'BR' });
                script.async = true; document.head.append(script);
            });
            await loader;
        }
        if (!api) {
            const [maps, marker, geocoding, routes] = await Promise.all(['maps', 'marker', 'geocoding', 'routes'].map(n => google.maps.importLibrary(n)));
            api = { ...maps, ...marker, ...geocoding, ...routes };
        }
        return api;
    }
    async function localizar(endereco, turno) {
        if (locais.has(endereco)) return locais.get(endereco);
        // Complementos identificam a unidade, mas podem impedir o Google de localizar o prédio.
        // Preserve o endereço exibido e remova apenas segmentos reconhecidos após rua/número.
        const partes = endereco.split(',').map(p => p.trim());
        const semComplemento = partes.filter((p, i) => i < 2 || !/^(?:t[eé]rreo|conj(?:unto)?|ap(?:to|artamento)?|sala|loja|bloco|fundos|andar)\b\.?/i.test(p)).join(', ');
        for (const address of [...new Set([endereco, semComplemento])]) {
            if (turno !== geracao || !permitido()) throw new Error('Consulta cancelada');
            let results;
            try {
                ({ results } = await new api.Geocoder().geocode({ address, componentRestrictions: { country: 'BR' } }));
            } catch (e) {
                if (e.code === 'ZERO_RESULTS') continue;
                throw e;
            }
            const r = results?.[0];
            if (!r || results.length !== 1 || r.partial_match || !['ROOFTOP', 'RANGE_INTERPOLATED'].includes(r.geometry?.location_type)) continue;
            const pos = r.geometry.location.toJSON();
            if (turno === geracao && permitido()) locais.set(endereco, pos);
            return pos;
        }
        throw new Error('Endereço sem localização precisa');
    }
    function enquadrar(id, fixo = false) {
        if (!mapa || !bounds) return;
        selecionado = !fixo && selecionado === id ? null : id;
        const b = new google.maps.LatLngBounds();
        for (const m of marcadores) {
            if (m.grupo) {
                const itens = m.grupo.filter(p => !selecionado || !p.entregador_id || p.entregador_id === selecionado);
                const donos = new Set(itens.map(p => p.entregador_id));
                m.badge.textContent = [...new Set(itens.map(p => p.numero || '•'))].join(' / ');
                m.badge.style.background = donos.size === 1 ? corPedido(itens[0]) : '#475569';
            }
            const visivel = (fixo && (!m.id || m.ids?.includes(''))) || selecionado === null || m.id === selecionado || m.ids?.includes(selecionado) || m.origem;
            m.marker.map = visivel ? mapa : null;
            if (visivel) b.extend(m.pos);
        }
        for (const l of linhas) { const on = selecionado === null || l.id === selecionado; l.line.setMap(on ? mapa : null); if (on) l.path.forEach(p => b.extend(p)); }
        for (const el of $('ve-mapa-legenda').querySelectorAll('[data-entregador]')) el.setAttribute('aria-pressed', String(selecionado === el.dataset.entregador));
        if (!b.isEmpty()) mapa?.fitBounds(b, 50);
    }
    function marcar(pos, row, label, color) {
        const badge = node('span', label, 've-map-pin'); badge.style.background = color;
        const marker = new api.AdvancedMarkerElement({ map: mapa, position: pos, content: badge, title: row ? `Pedido ${row.pedido} · ${situacao(row)}` : 'Ideal · saída das rotas' });
        const abrir = async () => {
            if (!row || !permitido()) return;
            if (row.painel) { window.EntregasOperacao.abrirPonto(row.grupo.filter(p => !selecionado || !p.entregador_id || p.entregador_id === selecionado)); return; }
            const turno = geracao, popupAtual = ++popupGeracao;
            const box = node('div', '', 've-map-popup');
            box.append(node('strong', row.grupo ? `${row.modalidade==='veppo'?'Veppo':'Aéreo'} · ${row.grupo.length} pedido(s)` : `Pedido ${row.pedido}`), node('p', row.cliente || ''), node('p', row.endereco), node('p', situacao(row)));
            if (row.prevista_em) box.append(node('p', 'Previsão: ' + new Date(row.prevista_em).toLocaleString('pt-BR')));
            const b = node('button', 'Ver pedido na lista', 'btn btn-primary'); b.type = 'button'; b.hidden = !row.entregador_id && !['EXPEDICAO','EM TRANSITO'].includes(row.status_erp);
            b.onclick = () => { $('ve-busca').value = String(row.pedido); $('ve-status').value = row.entregador_id ? 'minha' : 'disponivel'; $('ve-filtros').requestSubmit(); $('ve-filtros').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
            const atribuicao = node('div', '', 've-map-atribuicao');
            const mensagem = node('p', 'Carregando entregadores…'); mensagem.setAttribute('role', 'status');
            atribuicao.append(mensagem); box.append(atribuicao, b); info.setContent(box); info.open({ map: mapa, anchor: marker });
            try {
                const ctx = await window.EntregasGestao?.contextoLinhas();
                if (turno !== geracao || popupAtual !== popupGeracao || !permitido()) return;
                for(const pedido of row.grupo || [row]) {
                    const select = window.EntregasGestao?.seletor(pedido, ctx, texto => { mensagem.textContent = texto; });
                    if (!select) throw new Error('Seleção de entregador indisponível. Consulte a lista de pedidos.');
                    const label = node('label', row.grupo?`Pedido ${pedido.pedido} · ${pedido.cliente} · ${situacao(pedido)}`:'Atribuir entregador'); label.append(select); atribuicao.append(label);
                }
                mensagem.textContent = 'Ao selecionar, o pedido entra na rota do entregador.';
                if (!ctx.editar) mensagem.textContent = 'Seu acesso permite somente consultar.';
            } catch { if (turno === geracao && popupAtual === popupGeracao && permitido()) mensagem.textContent = 'Não foi possível consultar os entregadores. Feche e abra o pedido para tentar novamente.'; }
        };
        if (row) marker.addListener('click', abrir);
        marcadores.push({ badge, grupo: row?.painel ? row.grupo : null, ids: row?.grupo?.map(p=>p.entregador_id || ''), marker, pos, abrir, chave: row?.chave, id: row?.entregador_id || '', origem: !row }); bounds.extend(pos);
    }
    function legenda(rows) {
        const grupos = new Map([['', rows]]);
        for (const row of rows) { const id = row.entregador_id; if (!id) continue; if (!grupos.has(id)) grupos.set(id, []); grupos.get(id).push(row); }
        $('ve-mapa-legenda').replaceChildren();
        const todos = node('button', 'Mostrar todas as entregas', 've-mapa-todos'); todos.type = 'button'; todos.onclick = () => { selecionado = null; enquadrar(null); }; $('ve-mapa-legenda').append(todos);
        for (const [id, paradas] of grupos) {
            const card = node('article', '', 've-mapa-entregador'), b = node('button', '', 've-mapa-grupo'); b.type = 'button'; b.dataset.entregador = id; b.setAttribute('aria-pressed', 'false');
            const ponto = node('span', '', 've-cor-rota'); ponto.style.background = cor(id);
            const txt = node('span', ''); txt.append(node('strong', id ? paradas[0].entregador || 'Entregador' : 'Todas as entregas'), node('small', `${paradas.length} entrega(s) · ${!id ? 'Todos os pedidos pendentes' : paradas.some(p => p.iniciada_em) ? 'Em deslocamento' : id ? 'Planejado' : 'Disponíveis'}`));
            b.append(ponto, txt); b.onclick = () => { if (!id) selecionado = null; enquadrar(id || null); }; card.append(b);
            const pedidos = node('p', paradas.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).map(p => '#' + p.pedido).join(' · '), 've-mapa-pedidos'); card.append(pedidos);
            if (!id) {
                pedidos.remove();
                const lista = node('div', '', 've-mapa-todas-lista');
                for (const row of paradas) {
                    const pedido = node('button', '', 've-mapa-item'); pedido.type = 'button';
                    const pontoPedido = node('span', '', 've-cor-rota'); pontoPedido.style.background = corPedido(row);
                    const descricao = node('span', ''); descricao.append(node('strong', '#' + row.pedido), node('small', situacao(row)));
                    pedido.append(pontoPedido, descricao);
                    pedido.onclick = () => { const m = marcadores.find(m => m.chave === row.chave); if (m) { selecionado = null; enquadrar(null); mapa?.panTo?.(m.pos); m.abrir(); } else $('ve-mapa-status').textContent = `Pedido ${row.pedido}: localização ainda indisponível. Confira as pendências de endereço.`; };
                    lista.append(pedido);
                }
                card.append(lista);
            }
            const rota = id ? paradas.find(p => p.rota_id) : null;
            if (rota && !rota.iniciada_em) { const editar = node('button', 'Editar sequência', 'btn btn-ghost'); editar.type = 'button'; editar.onclick = () => window.EntregasGestao?.editarRota(rota.rota_id); card.append(editar); }
            $('ve-mapa-legenda').append(card);
        }
        if (!rows.length) $('ve-mapa-legenda').append(node('p', 'Nenhuma entrega pendente.'));
    }
    async function consultar(c, atual) {
        const rows = [], ids = new Set(); let cursor = null;
        do {
            const { data, error } = await c.rpc('ve_admin_mapa_modalidades', { p_apos: cursor, p_modalidade: 'todas' });
            if (!atual()) return;
            if (error || !Array.isArray(data)) throw new Error('Consulta do mapa indisponível. Confira sua sessão e a implantação da consulta ADM.');
            for (const row of data.slice(0, 200)) { if (!row.chave || ids.has(row.chave)) throw new Error('A lista mudou durante a consulta. Atualize o mapa.'); ids.add(row.chave); rows.push(row); }
            cursor = data.length > 200 ? data[199].chave : null;
        } while (cursor);
        return rows;
    }
    async function atualizar(dados) {
        if (!$('ve-mapa') || !permitido()) { limpar(); return; }
        const turno = ++geracao, modalidade = window.EntregasModalidade?.atual || 'todas', atual = () => turno === geracao && permitido();
        apagarDesenho(); $('ve-mapa-legenda').replaceChildren(); $('ve-mapa-erros').replaceChildren(); $('ve-mapa-pendencias').hidden = true;
        $('ve-mapa-status').textContent = 'Consultando todos os pedidos pendentes…';
        for (const id of ['ve-total', 've-sem-entregador', 've-total-rotas']) $(id).textContent = '—';
        try {
            const c = typeof vibeClient !== 'undefined' ? vibeClient : null;
            if (!c) throw new Error('Entre com sua conta ADM para abrir o mapa.');
            const painel = Array.isArray(dados) ? window.EntregasOperacao : null;
            const rows = painel ? dados : await consultar(c, atual);
            if (!atual()) return;
            // Filtra a exibicao, preservando todas as paradas das rotas mistas no trajeto.
            const visiveis = painel ? rows : rows.filter(p => modalidade === 'todas' || p.modalidade === modalidade);
            const chavesVisiveis = new Set(visiveis.map(p => p.chave));
            const rotasVisiveis = new Set(visiveis.map(p => p.rota_id).filter(Boolean));
            const contexto = rows.filter(p => chavesVisiveis.has(p.chave) || (p.rota_id && rotasVisiveis.has(p.rota_id)));
            $('ve-total').textContent = visiveis.length; $('ve-sem-entregador').textContent = visiveis.filter(p => p.status_erp === 'EXPEDICAO').length;
            $('ve-total-rotas').textContent = '0'; if (!painel) legenda(visiveis);
            const { data: configuracao, error: erroConfig } = await c.rpc('ve_admin_mapa_config');
            if (!atual()) return;
            if (erroConfig) throw new Error('Configuração do mapa indisponível. Confira sua sessão ADM.');
            config = configuracao || {};
            await carregarGoogle(); if (!atual()) return;
            if (!mapa) { $('ve-mapa').replaceChildren(); mapa = new api.Map($('ve-mapa'), { center: { lat: -30.05, lng: -51.2 }, zoom: 12, mapId: config.mapId || 'DEMO_MAP_ID', mapTypeControl: false, streetViewControl: false, gestureHandling: 'cooperative' }); info = new api.InfoWindow(); }
            bounds = new google.maps.LatLngBounds();
            $('ve-mapa-status').textContent = 'Localizando a Ideal e os endereços das entregas…';
            const inicio = await localizar(origem, turno); if (!atual()) return;
            marcar(inicio, null, 'IDEAL', '#182b49');
            const falhas = new Set();
            const erros = [], posicoes = new Map(), gruposMarcados = new Set();
            for (const row of contexto) {
                if (!atual()) return;
                try {
                    if (!row.endereco_completo) throw new Error('Endereço incompleto');
                    const pos = await localizar(row.endereco, turno); if (!atual()) return;
                    posicoes.set(row.chave, pos);
                    if (!chavesVisiveis.has(row.chave)) continue;
                    if (painel) continue;
                    if(['veppo','aereo'].includes(row.modalidade)){
                        if(!gruposMarcados.has(row.modalidade)){gruposMarcados.add(row.modalidade);const grupo=visiveis.filter(p=>p.modalidade===row.modalidade);marcar(pos,{...row,grupo},`${row.modalidade==='veppo'?'Veppo':'Aéreo'} · ${grupo.map(p=>'#'+p.pedido).join(', ')}`,grupo.every(p=>p.entregador_id===row.entregador_id)?corPedido(row):'#64748b');}
                    }else marcar(pos, row, '#' + row.pedido, corPedido(row));
                } catch { if (!atual()) return; falhas.add(row.chave); erros.push(`Pedido ${row.pedido}: confira o endereço no ERP (${row.endereco || 'não informado'}).`); }
            }
            if (painel) {
                const pontos = new Map();
                for (const p of visiveis) {
                    const pos = posicoes.get(p.chave);
                    if (!pos) continue;
                    const chave = pos.lat + ',' + pos.lng;
                    if (!pontos.has(chave)) pontos.set(chave, []);
                    pontos.get(chave).push(p);
                }
                for (const grupo of pontos.values()) {
                    grupo.sort((a,b) => Number(!a.entregador_id) - Number(!b.entregador_id));
                    const p = grupo[0];
                    marcar(posicoes.get(p.chave), { ...p, painel: true, grupo }, p.numero || '•', corPedido(p));
                }
                painel.localizados(inicio, posicoes, falhas);
            }
            const rotas = new Map();
            for (const row of contexto) {
                if (row.rota_id) { if (!rotas.has(row.rota_id)) rotas.set(row.rota_id, []); rotas.get(row.rota_id).push(row); }
                else if (row.entregador_id) erros.push(`Pedido ${row.pedido}: atribuído, mas sem sequência em uma rota ativa.`);
            }
            let desenhadas = 0;
            for (const paradas of rotas.values()) {
                if (!atual()) return;
                paradas.sort((a, b) => a.ordem - b.ordem);
                const d = paradas[0], pontos = paradas.filter((p,i)=>!i||!['veppo','aereo'].includes(p.modalidade)||paradas[i-1].modalidade!==p.modalidade||paradas[i-1].endereco!==p.endereco).map(p => posicoes.get(p.chave));
                if (pontos.some(p => !p)) { erros.push(`${d.entregador}: rota não desenhada porque há endereço para conferir.`); continue; }
                try {
                    const request = { origin: inicio, destination: d.retorno ? inicio : pontos[pontos.length - 1], intermediates: (d.retorno ? pontos : pontos.slice(0, -1)).map(location => ({ location })), travelMode: 'DRIVING', optimizeWaypointOrder: false, fields: ['path'] };
                    const key = JSON.stringify(request); let path = caminhos.get(key);
                    if (!path) { const { routes } = await api.Route.computeRoutes(request); path = routes?.[0]?.path; if (!path?.length) throw new Error('Sem trajeto'); if (atual()) caminhos.set(key, path); }
                    if (!atual()) return;
                    const line = new api.Polyline({ map: mapa, path, strokeColor: cor(d.entregador_id), strokeOpacity: .85, strokeWeight: 5 });
                    linhas.push({ line, path, id: d.entregador_id }); path.forEach(p => bounds.extend(p)); desenhadas++;
                } catch { if (!atual()) return; erros.push(`${d.entregador}: não foi possível calcular o trajeto. A sequência planejada foi preservada.`); }
            }
            if (!atual()) return;
            $('ve-total-rotas').textContent = desenhadas;
            erros.forEach(e => $('ve-mapa-erros').append(node('li', e))); $('ve-mapa-pendencias').hidden = !erros.length;
            $('ve-mapa-pendencias-titulo').textContent = `${erros.length} pendência(s) para conferir`;
            if (painel) painel.enquadrar(); else mapa.fitBounds(bounds, 50);
            $('ve-mapa-status').textContent = `${posicoes.size} de ${rows.length} entrega(s) localizada(s) · ${desenhadas} rota(s) pelas ruas · saída na Ideal. ${erros.length ? 'Confira as pendências de endereço.' : 'Clique em uma parada para ver o pedido.'}`;
        } catch (e) { if (atual()) falha(e.message); }
    }
    function iniciar() { if ($('ve-mapa-atualizar') && !window.EntregasOperacao) $('ve-mapa-atualizar').onclick = atualizar; }
    function destacar(chave) {
        for (const m of marcadores) {
            const ativo = !!chave && m.grupo?.some(p => p.chave === chave);
            m.badge.classList.toggle('ve-pin-ativo', !!ativo);
            if (ativo) mapa?.panTo?.(m.pos);
        }
    }
    window.EntregasMapa = { atualizar, limpar, consultar, cor, destacar, cancelar() { geracao++; apagarDesenho(); }, focar: id => enquadrar(id, true) };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();

// Planejamento e acompanhamento das rotas do Imposition.
window.EntregasMapa.iniciarOperacao = function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const painel = $('ve-operacao'), mapa = window.EntregasMapa;
    if (!painel || !mapa) return;
    const ativo = () => area === 'operacao';
    const permitido = () => window.EntregasAcesso?.consultar === true;
    const editar = () => permitido() && window.EntregasAcesso.editar && contexto?.editar;
    const horario = new Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo', dateStyle:'short', timeStyle:'short'});
    const data = valor => Number.isFinite(Date.parse(valor)) ? horario.format(new Date(valor)) : 'Sem previsão';
    const ref = p => p.avulsa ? String(p.pedido) : `OS ${p.pedido}`;
    const frete = p => ({motoboy:'Motoboy',veppo:'Veppo',aereo:'Aéreo'})[p.modalidade] || 'Entrega';
    const nome = p => p.avulsa ? [p.tipo === 'coleta' ? 'Coleta' : p.tipo ? 'Entrega' : 'Avulsa',p.solicitante_login].filter(Boolean).join(' · ') : p.cliente;
    const detalhe = p => [p.avulsa && p.cliente, p.endereco || 'Conferir endereço'].filter(Boolean).join(' · ');
    const motorista = r => r.paradas[0].entregador || 'Entregador';
    const resumo = r => `${r.grupos.length} ${r.grupos.length===1?'parada':'paradas'} · ${r.paradas.length}/20 itens`;
    const aviso = msg => { $('ve-mensagem').textContent = msg; };
    let area = 'operacao', grupo = 'prontos', usuario = null, todas = false, geracao = 0;
    let itens = [], rotas = [], contexto, origem, focado, falhas = new Set(), pontos = new Map();
    const selecionada = () => rotas.find(r => r.usuario === usuario);
    function no(tag, txt, classe) {
        const el = document.createElement(tag);
        if (txt != null) el.textContent = txt;
        if (classe) el.className = classe;
        return el;
    }
    function botao(txt, fn, classe='btn btn-ghost') {
        const b = no('button',txt,classe);
        b.type = 'button';
        b.onclick = fn;
        return b;
    }
    function agrupar(lista) {
        const grupos = [];
        for (const p of lista) {
            const anterior = grupos.at(-1)?.[0];
            if (['veppo','aereo'].includes(p.modalidade) && p.endereco &&
                anterior?.modalidade === p.modalidade && anterior.endereco === p.endereco) grupos.at(-1).push(p);
            else grupos.push([p]);
        }
        return grupos;
    }
    function limpar() {
        geracao++;
        usuario = focado = origem = contexto = null;
        todas = false;
        itens = []; rotas = []; pontos = new Map(); falhas = new Set();
        $('ve-revisao').close();
        $('ve-legenda').replaceChildren();
        $('ve-aplicar').onclick = null;
        for (const id of ['ve-revisao-corpo','ve-revisao-titulo','ve-itinerario','ve-cartoes','ve-fila-itens','ve-grupos','ve-fila-info']) $(id).replaceChildren();
        $('ve-localizar').reset();
        $('ve-saida-resumo')?.remove();
    }
    function navegar(destino, busca='', filtro) {
        if (!permitido()) return;
        area = destino;
        const historico = area === 'historico';
        for (const b of document.querySelectorAll('#ve-cabecalho [data-area]')) b.setAttribute('aria-pressed', String(b.dataset.area === area));
        painel.hidden = !ativo();
        $('ve-consultas').hidden = ativo();
        $('ve-localizar').hidden = !ativo();
        const status = $('ve-status');
        for (const op of status.options) op.hidden = ['concluida','tentativa'].includes(op.value) !== historico;
        status.value = filtro || (historico ? 'concluida' : 'disponivel');
        $('ve-busca').value = busca;
        for (const id of ['ve-de','ve-ate']) {
            $(id).closest('label').hidden = !historico;
            $(id).disabled = !historico;
        }
        if (!ativo()) {
            geracao++;
            mapa.limpar();
            window.EntregasModalidade.atual = 'todas';
            for (const b of document.querySelectorAll('[data-ve-modalidade]')) b.setAttribute('aria-pressed',String(b.dataset.veModalidade === 'todas'));
            $('ve-modalidade-info').textContent = historico ? 'Consulte conclusões, repasses e tentativas por período.' : 'Consulte pedidos, atribuições e comprovantes.';
        }
        return window.EntregasPainel.abrir();
    }
    // Só a consulta agendada fornece tipo, login e horário. Paginar até encontrar as AV pendentes.
    async function agendas(lista, atual) {
        const hoje = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
        const porChave = new Map(lista.filter(p => p.avulsa).map(p => [p.chave,p]));
        for (const filtro of ['disponivel','minha']) {
            const faltam = new Set([...porChave.values()].filter(p => !!p.entregador_id === (filtro === 'minha')).map(p => p.chave));
            for (let offset = 0; faltam.size && atual(); offset += 50) {
                const {data: pagina,error} = await vibeClient.rpc('ve_acompanhar_modalidades_agendadas',{
                    p_modalidade:'todas',p_busca:'',p_filtro:filtro,p_de:hoje,p_ate:hoje,p_offset:offset
                });
                if (!atual()) return;
                if (error || !Array.isArray(pagina)) return false;
                for (const p of pagina.slice(0,50)) {
                    if (faltam.delete(p.chave)) {
                        const {agendada_em, tipo, solicitante_login, informacoes} = p;
                        Object.assign(porChave.get(p.chave),{agendada_em,tipo,solicitante_login,informacoes});
                    }
                }
                if (pagina.length <= 50 || offset + 50 >= lista.length) break;
            }
            if (faltam.size) return false;
        }
        return true;
    }
    // O mapa contém a fila operacional filtrada. Uma rota ativa pode conservar
    // paradas que saíram desse recorte. Nunca remonte uma rota com parte dos itens.
    async function lerOperacao(atual) {
        const [lista, resposta] = await Promise.all([
            mapa.consultar(vibeClient, atual), vibeClient.rpc('ve_admin_rotas',{})
        ]);
        if (!atual()) return;
        if (resposta.error || !Array.isArray(resposta.data)) throw Error('Não foi possível consultar rotas. Atualize a operação.');
        const porChave = new Map(lista.map(p => [p.chave,p]));
        const abertas = resposta.data.filter(r => r.paradas?.some(p => !p.entregue));
        const porRota = new Map(abertas.map(r => [r.id,r]));
        const conflitos = new Set();
        for (const r of abertas) {
            for (const p of r.paradas) {
                const item = porChave.get(p.chave);
                if (p.entregue ? !!item : !item || item.rota_id !== r.id || item.entregador_id !== r.usuario) {
                    conflitos.add(p.chave);
                }
            }
        }
        const extras = new Map();
        for (const p of lista) {
            const rota = porRota.get(p.rota_id);
            if (!rota || rota.paradas.some(x => x.chave === p.chave)) continue;
            conflitos.add(p.chave);
            if (!extras.has(rota.id)) extras.set(rota.id, []);
            extras.get(rota.id).push(p);
        }
        for (const r of abertas) {
            const divergentes = r.paradas.filter(p => conflitos.has(p.chave));
            r.conferir = divergentes.concat(extras.get(r.id) || []).map(ref).join(', ');
        }
        return {lista, abertas, conflitos, limite:resposta.data.length >= 50};
    }
    async function atualizar() {
        if (!permitido() || !ativo()) return;
        const anterior = usuario, geral = todas;
        limpar();
        mapa.cancelar();
        const turno = geracao, atual = () => turno === geracao && ativo() && permitido();
        aviso('Consultando pedidos e rotas…');
        try {
            let [leitura, ctx] = await Promise.all([lerOperacao(atual), window.EntregasGestao.contextoLinhas()]);
            if (!atual()) return;
            if (leitura.conflitos.size) {
                // Apenas uma releitura, sem escrita, para alterações entre as duas consultas.
                leitura = await lerOperacao(atual);
                if (!atual()) return;
            }
            const {lista, abertas, conflitos, limite} = leitura;
            const agendaOk = await agendas(lista, atual).catch(() => false);
            if (!atual()) return;
            const restritas = abertas.filter(r => r.conferir);
            const bloqueados = new Set(restritas.map(r => String(r.usuario)));
            contexto = {...ctx, entregadores:ctx.entregadores.filter(d => !bloqueados.has(String(d.usuario)))};
            itens = lista.filter(p => !conflitos.has(p.chave));
            const porChave = new Map(itens.map(p => [p.chave,p]));
            rotas = abertas;
            for (const r of rotas) {
                r.paradas = r.paradas.map((p,i) => ({
                    ...porChave.get(p.chave),...p,entregador_id:r.usuario,rota_id:r.id,ordem:i+1,retorno:r.retorno,
                    endereco_completo:!!p.endereco, iniciada_em:r.iniciada_em
                }));
                r.grupos = agrupar(r.paradas);
                r.grupos.forEach((g,i) => g.forEach(p => { p.numero = i+1; }));
            }
            const validas = rotas.filter(r => !r.conferir);
            usuario = validas.find(r => r.usuario === anterior)?.usuario || validas[0]?.usuario || rotas[0]?.usuario || null;
            todas = geral;
            desenhar();
            const rotasVisiveis = new Set(rotas.map(r => r.id));
            const fora = itens.filter(p => !rotasVisiveis.has(p.rota_id) && !bloqueados.has(String(p.entregador_id)));
            aviso([restritas.length && 'Conferir em Pedidos e atualizar a operação · ' +
                    restritas.map(r => motorista(r) + ' — ' + r.conferir).join(' · '),
                !agendaOk && 'Agenda indisponível. Confira os horários das avulsas.',
                (limite || fora.some(p => p.entregador_id)) && 'Até 50 rotas. Confira atribuições fora da sequência em Pedidos.'].filter(Boolean).join(' '));
            mapa.atualizar([...fora,...validas.flatMap(r => r.paradas)]);
        } catch (e) {
            if (atual()) { limpar(); aviso(e.message); $('ve-mapa-status').textContent = 'Atualize a operação para recarregar o mapa.'; }
        }
    }

    function modal(titulo, acao, fn) {
        const conteudo = $('ve-revisao-corpo');
        conteudo.replaceChildren();
        $('ve-revisao-titulo').textContent = titulo;
        $('ve-aplicar').hidden = !fn;
        $('ve-aplicar').textContent = acao || '';
        $('ve-aplicar').onclick = () => { $('ve-revisao').close(); if (editar()) fn?.(); };
        $('ve-revisao').showModal();
        return conteudo;
    }
    function agenda(p, previsao=p.prevista_em) {
        if (!p.agendada_em) return null;
        const atraso = Date.parse(previsao || new Date().toISOString()) > Date.parse(p.agendada_em);
        return no('small',`Agendamento ${data(p.agendada_em)}${atraso ? previsao ? ' · Previsão após o agendamento' : ' · Horário ultrapassado' : ''}`,atraso?'ve-conflito':'ve-hora');
    }
    function inserir(el,p) {
        el.append(no('strong',nome(p)),no('small',detalhe(p)));
        const hora = agenda(p);
        if (hora) el.append(hora);
    }
    function abrirPonto(lista) {
        if (!permitido() || !ativo()) return;
        const corpo = modal('Pedidos neste endereço');
        for (const p of lista) {
            const box = no('article',null,'ve-local');
            box.append(no('b',`${ref(p)} · ${frete(p)}${p.numero ? ` · Parada ${p.numero}` : ''}`));
            inserir(box,p);
            if (p.informacoes) box.append(no('p',p.informacoes));
            if (p.entregue) box.append(no('p',p.tipo_conclusao === 'repasse' ? 'Repassado à transportadora' : 'Concluído'));
            else if (p.status_erp !== 'EXPEDICAO' && !p.entregador_id) box.append(no('p','Aguardando produção'));
            else if (editar()) {
                const select = window.EntregasGestao.seletor(p,contexto);
                select.addEventListener('change',() => $('ve-revisao').close());
                box.append(no('small','Selecionar um entregador atribui o item imediatamente.'),select);
            } else box.append(no('p',p.entregador || 'Sem entregador'));
            if (p.entregador_id) box.append(no('small',p.entregador),botao('Localizar na rota',() => {
                $('ve-revisao').close(); localizar(p);
            }));
            box.append(botao(p.entregue ? 'Consultar histórico' : 'Consultar pedido',() => {
                $('ve-revisao').close();
                navegar(p.entregue ? 'historico' : 'consulta', String(p.pedido),p.entregue?'concluida':p.entregador_id?'minha':'disponivel');
            }));
            corpo.append(box);
        }
    }
    function incluir(p) {
        const r = selecionada();
        if (!editar() || !r || r.conferir || r.iniciada_em || r.paradas.length >= 20 || p.entregador_id || p.status_erp !== 'EXPEDICAO') return;
        const select = window.EntregasGestao.seletor(p,contexto);
        select.value = r.usuario;
        if (!select.value || select.disabled) return aviso('Entregador indisponível para este pedido.');
        const corpo = modal(`Incluir ${ref(p)}?`,'Confirmar inclusão',() => {
            if (selecionada() === r) select.onchange();
        });
        inserir(corpo,p);
        corpo.append(no('p',`O item entrará no fim da sequência de ${motorista(r)}.`));
    }
    function situacao(p) {
        if (!p.endereco_completo || falhas.has(p.chave)) return 'conferir';
        return p.status_erp === 'EXPEDICAO' ? 'prontos' : 'producao';
    }
    function fila() {
        const filtro = $('ve-filtro-fila').value, r = selecionada();
        const lista = itens.filter(p => !p.entregador_id && (filtro === 'todas' || (filtro === 'avulsa' ? p.avulsa : p.modalidade === filtro)));
        const abas = $('ve-grupos'), box = $('ve-fila-itens');
        abas.replaceChildren(); box.replaceChildren();
        for (const [id,n] of [['prontos','Prontos'],['producao','Produção'],['conferir','Conferir']]) {
            const b = botao(n,() => { grupo = id; fila(); },'');
            b.append(no('span',lista.filter(p=>situacao(p)===id).length));
            b.setAttribute('aria-pressed',String(grupo === id));
            abas.append(b);
        }
        for (const p of lista.filter(p=>situacao(p)===grupo).sort((a,b)=>(Date.parse(a.agendada_em)||Infinity)-(Date.parse(b.agendada_em)||Infinity))) {
            const item = no('div',null,'ve-item' + (p.avulsa ? ' ve-av' : ''));
            const b = botao('',()=>abrirPonto([p]),'ve-texto');
            b.append(no('small',`${ref(p)} · ${p.avulsa ? 'Avulsa' : frete(p)}`));
            inserir(b,p);
            item.dataset.chave = p.chave;
            item.append(b);
            if (editar() && grupo === 'prontos') {
                const mais = botao('+',()=>r ? incluir(p) : abrirPonto([p]),'ve-mais');
                mais.disabled = !!r && (!!r.conferir || !!r.iniciada_em || r.paradas.length >= 20);
                mais.title = `Adicionar ${ref(p)}${r?' à rota de '+motorista(r):' a uma rota'}`;
                mais.setAttribute('aria-label', mais.title);
                item.append(mais);
            }
            box.append(item);
        }
        if (!box.childElementCount) box.append(no('p','Sem itens neste filtro.','ve-vazio'));
        $('ve-fila-info').textContent = grupo === 'producao' ? 'Previstos para hoje. Atribua após a expedição.' :
            grupo === 'conferir' ? 'Confira o endereço e a localização antes da saída.' :
            !editar() ? 'Acesso de consulta.' : !r ? 'Use + para escolher um entregador.' :
            r.conferir ? 'Confira a rota em Pedidos ou selecione outra rota.' :
            r.iniciada_em ? 'Rota em andamento. Selecione uma rota planejada para incluir itens.' :
            r.paradas.length >= 20 ? 'Limite de 20 itens atingido.' : `Use + para incluir na rota de ${motorista(r)}.`;
    }
    function enquadrar() {
        const semFoco = todas || selecionada()?.conferir;
        mapa.focar(semFoco ? null : usuario);
        $('ve-todas').textContent = todas && usuario ? 'Focar na rota' : 'Ver todas';
        $('ve-todas').disabled = !!selecionada()?.conferir || rotas.filter(r => !r.conferir).length < 2;
        const legenda = $('ve-legenda');
        legenda.replaceChildren();
        for (const r of rotas.filter(r=>!r.conferir && (semFoco || r.usuario===usuario))) {
            const label = no('span',motorista(r));
            label.style.setProperty('--cor',mapa.cor(r.usuario));
            legenda.append(label);
        }
        for (const [nome,cor] of [['Pronto','#2563eb'],['Em produção','#64748b']]) {
            const label = no('span',nome);
            label.style.setProperty('--cor',cor);
            legenda.append(label);
        }
        marcar(focado);
    }
    function marcar(chave) {
        focado = chave;
        for (const e of painel.querySelectorAll('[data-chave]')) {
            e.classList.toggle('ve-selecionado', e.dataset.chave === chave);
        }
        mapa.destacar(chave);
    }
    function localizar(p) {
        const r = rotas.find(r => r.paradas.some(x => x.chave === p.chave));
        if (r) {
            usuario = r.usuario; todas = false;
            focado = r.grupos.find(g=>g.some(x=>x.chave===p.chave))[0].chave;
        } else if (p.entregador_id) return navegar('consulta',String(p.pedido),'minha');
        else {
            grupo = situacao(p); $('ve-filtro-fila').value = 'todas'; focado = p.chave;
        }
        desenhar();
        painel.querySelector('.ve-selecionado')?.scrollIntoView({block:'nearest'});
    }
    function desenhar() {
        const cartoes = $('ve-cartoes');
        cartoes.replaceChildren();
        for (const r of rotas) {
            const b = botao('',() => { usuario=r.usuario; todas=false; focado=null; desenhar(); },'ve-motorista');
            b.style.setProperty('--rota',mapa.cor(r.usuario));
            b.setAttribute('aria-pressed',String(usuario===r.usuario));
            if (r.conferir) {
                b.append(no('strong',motorista(r)),no('span','Conferir'),no('small',r.conferir,'ve-conflito'));
                cartoes.append(b);
                continue;
            }
            const proxima = r.paradas.find(p=>!p.entregue);
            const prontas = r.grupos.filter(g=>g.every(p=>p.entregue)).length;
            b.append(no('strong',motorista(r)),no('span',r.iniciada_em?'Em rota':'Planejada',r.iniciada_em?'ve-ativa':''),
                no('small',r.iniciada_em ? `${prontas}/${r.grupos.length} paradas · ${r.previsao_pendente?'Atualizando previsão':data(proxima.prevista_em)}` : resumo(r)));
            if (r.iniciada_em) {
                const progresso = no('progress',null,'ve-barra');
                progresso.max = r.grupos.length;
                progresso.value = prontas;
                progresso.setAttribute('aria-label','Paradas concluídas');
                b.append(progresso);
            }
            cartoes.append(b);
        }
        if (!rotas.length) cartoes.append(no('p','Nenhuma rota pendente.','ve-vazio'));
        const atual = cartoes.querySelector('[aria-pressed=true]');
        if (atual) cartoes.scrollLeft = atual.offsetLeft - cartoes.offsetLeft;
        fila(); itinerario(); enquadrar();
    }

    function itinerario() {
        const box = $('ve-itinerario'), r = selecionada();
        box.replaceChildren();
        if (!r) {
            box.append(no('p',editar() ? 'Selecione um entregador na fila ou crie uma rota para planejar a saída.' : 'Não há rotas pendentes para acompanhar.','ve-vazio'));
            return;
        }
        if (r.conferir) {
            box.append(no('h3','Conferir rota · '+motorista(r),'ve-titulo'),
                no('p','A fila e a rota divergem em '+r.conferir+'. Confira os vínculos em Pedidos e atualize. O mapa mostra apenas rotas conferidas.','ve-vazio'),
                botao('Consultar pedidos',()=>navegar('consulta','','minha')),
                botao('Atualizar operação',atualizar));
            return;
        }
        const cab = no('div',null,'ve-titulo'), lista = no('div',null,'ve-scroll'), acoes = no('div',null,'ve-rodape');
        cab.append(no('h3',r.iniciada_em?'Em deslocamento':'Ordem das paradas'),no('small',resumo(r)));
        const planejar = editar() && !r.iniciada_em;
        box.style.setProperty('--rota',mapa.cor(r.usuario));
        r.grupos.forEach((g,i) => {
            const p = g[0], item = no('div',null,'ve-parada');
            item.dataset.chave = p.chave;
            const numero = botao(String(i+1),()=>marcar(p.chave),'ve-numero');
            numero.title = 'Destacar parada no mapa';
            const b = botao('',()=>abrirPonto(g),'ve-texto');
            b.append(no('strong',p.modalidade==='motoboy'?nome(p):frete(p)+' · Repasse'),
                no('small',g.map(ref).join(' · ')),no('small',detalhe(p)));
            if (g.length > 1) b.append(no('small',`${g.filter(x=>x.entregue).length}/${g.length} repassados`));
            const pendente = g.find(x=>!x.entregue);
            if (!pendente) b.append(no('small',p.tipo_conclusao==='repasse'?'Repassado à transportadora':'Concluído','ve-ok'));
            else if (r.iniciada_em) b.append(no('small',r.previsao_pendente?'Aguardando atualização':data(pendente.prevista_em),'ve-hora'));
            const hora = pendente && agenda(pendente);
            if (hora) b.append(hora);
            item.append(numero,b);
            if (planejar) for (const delta of [-1,1]) {
                const mover = botao(delta<0?'↑':'↓',()=>{
                    const ordem = r.grupos.slice();
                    ordem.splice(i,1); ordem.splice(i+delta,0,g);
                    revisar(r,ordem,'Mover parada');
                },'ve-mover');
                mover.setAttribute('aria-label',`${delta<0?'Subir':'Descer'} parada ${i+1}`);
                mover.disabled = !r.grupos[i+delta];
                item.append(mover);
            }
            lista.append(item);
        });
        acoes.append(no('small',r.retorno ? 'Com retorno à gráfica' : 'Sem retorno à gráfica'));
        if (planejar) {
            const otimizar = botao('Otimizar rota',()=>sugerir(r));
            otimizar.disabled = r.grupos.length < 2;
            acoes.append(botao('Editar rota',()=>window.EntregasGestao.editarRota(r.id)),otimizar,
                botao('Revisar saída →',()=>window.EntregasGestao.iniciarDeslocamento(r.id),'btn btn-primary'));
        } else if (r.iniciada_em) acoes.append(no('small',`Saída ${data(r.iniciada_em)} · Ordem bloqueada`));
        box.append(cab,lista,acoes);
    }
    function revisar(r,ordem,titulo,descricao='') {
        if (!editar() || r.iniciada_em || selecionada() !== r) return;
        const lista = ordem.flat();
        const corpo = modal(titulo,'Revisar no editor',()=>window.EntregasGestao.editarRota(r.id,lista.map(p=>p.chave)));
        corpo.append(no('strong',motorista(r)),no('p',descricao),no('p','Atual · '+r.grupos.map(g=>g.map(ref).join(' + ')).join(' → ')));
        const ol = no('ol');
        for (const g of agrupar(lista)) {
            const li = no('li',`${g.map(ref).join(' · ')} — ${detalhe(g[0])}`);
            const hora = agenda(g[0]);
            if (hora) li.append(hora);
            ol.append(li);
        }
        corpo.append(no('b','Sequência proposta'),ol,no('p','Confira os agendamentos. A alteração só será gravada ao salvar a rota no editor.'));
    }
    // 2-opt com origem fixa. Não consulta serviços externos nem estima tempo de trânsito.
    function sugerir(r) {
        if (!origem || r.paradas.some(p=>!pontos.has(p.chave))) {
            aviso('Aguarde o mapa ou confira os endereços. A sequência foi preservada.');
            return;
        }
        const rad = Math.PI/180;
        function distancia(a,b) {
            const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
            return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
        }
        function medida(ordem) {
            const caminho = [origem,...ordem.map(g=>pontos.get(g[0].chave))];
            if (r.retorno) caminho.push(origem);
            let km = 0;
            for (let i=1;i<caminho.length;i++) km += distancia(caminho[i-1],caminho[i]);
            return km;
        }
        let melhor = r.grupos, total = medida(melhor);
        const inicial = total;
        for (let passo=0;passo<20;passo++) {
            const base = melhor;
            for (let i=0;i<base.length-1;i++) for (let j=i+1;j<base.length;j++) {
                const ordem = [...base.slice(0,i),...base.slice(i,j+1).reverse(),...base.slice(j+1)];
                const km = medida(ordem);
                if (km + 0.001 < total) { melhor = ordem; total = km; }
            }
            if (base === melhor) break;
        }
        if (melhor === r.grupos) return aviso('Nenhum trajeto mais curto em linha reta foi encontrado. Ordem preservada.');
        revisar(r,melhor,'Sugestão por proximidade',
            `Em linha reta, de ${inicial.toFixed(2)} para ${total.toFixed(2)} km. Sem trânsito, sentido das vias ou restrições de horário. Confira as previsões na revisão de saída.`);
    }
    function resumoSaida(r) {
        $('ve-saida-resumo')?.remove();
        const el = no('p',`${motorista(r)} · ${agrupar(r.paradas).length} parada(s) · ${r.paradas.length} itens · ${r.retorno?'Com':'Sem'} retorno à gráfica`);
        el.id = 've-saida-resumo';
        $('ve-deslocamento-form').before(el);
    }
    function previsao(p, valor) {
        const item = {...p,...itens.find(x=>x.chave===p.chave)};
        const linha = no('div',null,'ve-local');
        linha.append(no('b',`${ref(p)} · ${frete(p)} · Previsão ${data(valor)}`));
        inserir(linha,{...item,agendada_em:null});
        const hora = agenda(item,valor);
        if (hora) linha.append(hora);
        $('ve-previsoes').append(linha);
    }
    const cab = $('ve-cabecalho'), consultas = $('ve-consultas');
    $('view-entregas').classList.add('ve-novo');
    cab.hidden = false;
    consultas.hidden = true;
    painel.hidden = false;
    const raiz = painel.parentNode;
    cab.append(raiz.querySelector('.ve-gestao-acoes'));
    consultas.prepend(raiz.querySelector('.ve-modalidades'),$('ve-modalidade-info'));
    painel.before($('ve-mensagem'));
    const card = raiz.querySelector('.ve-mapa-card');
    painel.append(card);
    card.append($('ve-mapa-pendencias'));
    const legenda = no('div',null,'ve-legenda');
    legenda.id = 've-legenda';
    $('ve-mapa-status').before(legenda);
    const titulo = card.querySelector('.ve-mapa-cabecalho');
    titulo.querySelector('h3').textContent = 'Mapa das rotas';
    titulo.querySelector('p').textContent = 'Saída da Ideal · Sem GPS ao vivo';
    const alternar = botao('Ver todas',()=>{ todas=!todas; focado=null; enquadrar(); });
    alternar.id = 've-todas';
    $('ve-mapa-atualizar').before(alternar);
    $('ve-mapa-atualizar').textContent = 'Atualizar';
    $('ve-mapa-atualizar').onclick = atualizar;
    $('ve-filtro-fila').onchange = fila;
    $('ve-voltar').onclick = () => $('ve-revisao').close();
    $('ve-revisao').addEventListener('close',()=>{ $('ve-aplicar').onclick=null; });
    for (const b of cab.querySelectorAll('[data-area]')) b.onclick = ()=>navegar(b.dataset.area);
    $('ve-localizar').onsubmit = e => {
        e.preventDefault();
        const q = e.target.elements[0].value.trim().toUpperCase().replace(/^OS\s*#?/,'').replace(/^AV\s*-?\s*/,'AV-');
        if (!q) { marcar(null); return; }
        const p = [...itens,...rotas.flatMap(r=>r.paradas)].find(x=>String(x.pedido).toUpperCase()===q);
        if (p) localizar(p);
        else navegar('historico',q);
    };
    window.EntregasOperacao = {
        atualizar, limpar, ativa:ativo, enquadrar, abrirPonto, resumoSaida, previsao,
        abrirRota(id) {
            usuario = id;
            todas = false;
            return navegar('operacao');
        },
        async novaAvulsa(chave) {
            await navegar('operacao');
            if (!permitido() || !ativo()) return;
            const p = itens.find(p=>p.chave===chave);
            if (p) localizar(p);
        },
        localizados(inicio, posicoes, erros) {
            origem=inicio; pontos=posicoes; falhas=erros;
            fila(); enquadrar();
        }
    };
};
