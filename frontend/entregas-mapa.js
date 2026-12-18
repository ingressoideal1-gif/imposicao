/* Mapa ADM: consulta independente da tabela; nenhuma gravacao de rotas/pedidos. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const origem = 'Rua Felizardo de Farias, 81, Medianeira, Porto Alegre, RS, 90660-130, Brasil';
    const permitido = () => window.EntregasAcesso?.consultar===true;
    const node = (tag, value, cls) => { const n = document.createElement(tag); n.textContent = value; if (cls) n.className = cls; return n; };
    let geracao = 0, popupGeracao = 0, mapa, api, loader, info, bounds, config = {}, marcadores = [], linhas = [], selecionado = null;
    let resumoMapa = null;
    const cores = new Map(), locais = new Map(), caminhos = new Map();
    const palette = ['#8b3fd6', '#e8590c', '#00856a', '#ce3067', '#b18200', '#007eaa', '#783f23'];
    const situacao = row => row.entregue ? (row.tipo_conclusao==='repasse'?'Repassado':'Concluído') : row.entregador_id ? row.entregador || 'Atribuído' : row.status_erp === 'EXPEDICAO' ? 'Pronto para expedir' : row.status_erp === 'EM TRANSITO' ? 'Em deslocamento' : row.status_erp === 'EM PRODUCAO' ? 'Em produção' : 'Em preparação';
    const corPedido = row => row.entregador_id ? cor(row.entregador_id) : ['EXPEDICAO', 'EM TRANSITO'].includes(row.status_erp) ? '#2563eb' : '#64748b';
    function cor(id) {
        if (!id) return '#64748b';
        if (!cores.has(id)) cores.set(id, palette[cores.size] || `hsl(${(cores.size * 137.508) % 360} 65% 40%)`);
        return cores.get(id);
    }
    let pinGPS, apagarGPS;
    function limparGPS(){
        clearTimeout(apagarGPS);
        if(pinGPS)pinGPS.map=null;
        pinGPS=null;
    }
    function mostrarGPS(pos,nome,validade){
        if(!mapa || !api || !permitido())throw Error('Mapa indisponível. Atualize e tente novamente.');
        limparGPS();
        const position={lat:pos.lat,lng:pos.lng};
        const badge=node('span','GPS · '+nome,'ve-gps-pin');
        pinGPS=new api.AdvancedMarkerElement({map:mapa,position,content:badge,title:badge.textContent,zIndex:10000});
        mapa.panTo(position);
        mapa.setZoom?.(16);
        apagarGPS=setTimeout(limparGPS,validade);
    }
    const valido = pos => Number.isFinite(pos?.lat) && Math.abs(pos.lat)<=90 &&
        Number.isFinite(pos.lng) && Math.abs(pos.lng)<=180;
    let cancelarEscolha, selecionarPosicao;
    function escolherPonto(aoEscolher) {
        cancelarEscolha?.();
        if (!mapa?.addListener || !api || !permitido()) throw Error('Atualize o mapa antes de marcar o ponto.');
        let previa;
        selecionarPosicao = position => {
            if (!valido(position) || !permitido()) return;
            if (previa) previa.map = null;
            previa = new api.AdvancedMarkerElement({map:mapa,position,zIndex:11000,
                content:node('span','Novo ponto','ve-map-pin ve-previa-ponto'),title:'Ponto a confirmar'});
            aoEscolher(position);
        };
        const clique = mapa.addListener('click', e => {
            e.stop?.();
            selecionarPosicao?.(e.latLng?.toJSON());
        });
        mapa.setOptions?.({draggableCursor:'crosshair'});
        cancelarEscolha = () => {
            clique.remove();
            if (previa) previa.map = null;
            mapa.setOptions?.({draggableCursor:null});
            cancelarEscolha = selecionarPosicao = null;
        };
        return cancelarEscolha;
    }
    function apagarDesenho() {
        cancelarEscolha?.();
        $('ve-mapa-status')?.classList.remove('ve-incompleto');
        limparGPS();
        popupGeracao++;
        marcadores.forEach(m => { m.marker.map = null; }); linhas.forEach(l => l.line.setMap(null));
        resumoMapa = null; marcadores = []; linhas = []; info?.close(); bounds = null; selecionado = null;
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
    async function carregarGoogle(ajustes = config) {
        if (!window.google?.maps?.importLibrary) {
            const key = ajustes.apiKey;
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
    // null mostra o conjunto, '' apenas a fila sem entregador e um ID apenas uma rota.
    function enquadrar(id, fixo = false, pendente = () => true) {
        if (!mapa || !bounds) return;
        selecionado = !fixo && selecionado === id ? null : id;
        const b = new google.maps.LatLngBounds();
        // O período restringe somente as pendências, também em "Ver todas".
        const incluir = p => selecionado === null ? !!p.entregador_id || pendente(p)
            : selecionado === '' ? pendente(p) : p.entregador_id === selecionado;
        let temConcluido = false;
        for (const m of marcadores) {
            let visivel = m.origem || selecionado === null || m.id === selecionado || m.ids?.includes(selecionado);
            if (m.grupo) {
                const itens = m.grupo.filter(incluir);
                m.visiveis = itens;
                visivel = itens.length > 0;
                if (visivel) {
                    const donos = new Set(itens.map(p => p.entregador_id));
                    const ordem = [...new Set(itens.map(p => p.numero).filter(Boolean))];
                    const pedidos = itens.map(p => p.pedido).join(' · ');
                    const concluido = itens.every(p=>p.entregue);
                    if (concluido) temConcluido = true;
                    m.badge.classList.toggle('ve-pin-concluido', concluido);
                    m.badge.replaceChildren();
                    if (ordem.length) m.badge.append(node('span', ordem.join(' / '), 've-pin-ordem'));
                    m.badge.append(node('span', pedidos, 've-pin-pedidos'));
                    m.badge.style.background = concluido ? '#04733e' : donos.size === 1 ? corPedido(itens[0]) : '#475569';
                    m.marker.title = itens.map(p => 'Pedido '+p.pedido+' · '+situacao(p)).join(' / ');
                }
            }
            m.marker.map = visivel ? mapa : null;
            if (visivel) b.extend(m.pos);
        }
        for (const l of linhas) { const on = selecionado === null || l.id === selecionado; l.line.setMap(on ? mapa : null); if (on) l.path.forEach(p => b.extend(p)); }
        for (const el of $('ve-mapa-legenda').querySelectorAll('[data-entregador]')) el.setAttribute('aria-pressed', String(selecionado === el.dataset.entregador));
        if (resumoMapa) {
            const itens=resumoMapa.visiveis.filter(incluir);
            const encontrados=itens.filter(p=>resumoMapa.posicoes.has(p.chave)).length;
            const trajetos=linhas.filter(l=>selecionado===null || l.id===selecionado).length;
            const erros=resumoMapa.erros.filter(e=>incluir(e.item));
            mostrarErros(erros);
            const incompleto = itens.some(p=>resumoMapa.incompletas.has(p.rota_id));
            const faltantes = itens.filter(p=>p.rota_id && !resumoMapa.posicoes.has(p.chave)).map(p=>p.pedido);
            $('ve-mapa-status').classList.toggle('ve-incompleto',incompleto);
            $('ve-mapa-status').textContent=itens.length
                ? [incompleto && 'Trajeto incompleto', faltantes.length && ('Sem localização precisa: '+faltantes.join(', ')), encontrados+' de '+itens.length+(itens.length===1?' pedido':' pedidos')+' no mapa',
                    selecionado!=='' && trajetos+(trajetos===1?' rota':' rotas')+' pelas ruas',
                    erros.length?'Confira as pendências.':'Clique em um ponto para ver os pedidos.'].filter(Boolean).join(' · ')
                : selecionado===''?'Nenhum pedido sem entregador nestes filtros.':'Nenhum ponto disponível nesta seleção.';
        }
        if (!b.isEmpty()) mapa?.fitBounds(b, 50);
        return temConcluido;
    }
    function mostrarErros(erros) {
        $('ve-mapa-erros').replaceChildren(...erros.map(e=>node('li',e.mensagem)));
        $('ve-mapa-pendencias').hidden=!erros.length;
        $('ve-mapa-pendencias-titulo').textContent=`${erros.length} pendência(s) para conferir`;
    }
    function marcar(pos, row, label, color) {
        const badge = node('span', label, 've-map-pin'); badge.style.background = color;
        const marker = new api.AdvancedMarkerElement({ map: row?.painel ? null : mapa, position: pos, content: badge, title: row ? `Pedido ${row.pedido} · ${situacao(row)}` : 'Ideal · saída das rotas' });
        const abrir = async () => {
            if (!row || !permitido()) return;
            if (row.painel) {
                if (selecionarPosicao && marker.map) return selecionarPosicao(pos);
                if (marker.map && ponto.visiveis?.length) window.EntregasOperacao.abrirPonto(ponto.visiveis);
                return;
            }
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
        const ponto = { badge, grupo: row?.painel ? row.grupo : null, ids: row?.grupo?.map(p=>p.entregador_id || ''), marker, pos, abrir, chave: row?.chave, id: row?.entregador_id || '', origem: !row };
        marcadores.push(ponto); bounds.extend(pos);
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
    async function configuracao(c) {
        try {
            const { data, error } = await c.rpc('ve_admin_mapa_config');
            return error ? null : data || {};
        } catch { return null; }
    }
    async function prepararMapa(c, atual) {
        const ajustes = await configuracao(c);
        if (!ajustes || !atual()) return null;
        try {
            await carregarGoogle(ajustes);
            return ajustes;
        } catch (erro) { return { erro }; }
    }
    // Uma única consulta por endereço em cada desenho, inclusive em caso de
    // falha. Montar os marcadores na ordem da rota e não na ordem das respostas.
    async function localizarEnderecos(contexto, turno, atual) {
        const fila = [...new Set([origem, ...contexto.filter(p => !valido(p.ponto_mapa) && p.endereco_completo && p.endereco).map(p => p.endereco)])];
        const pontos = new Map();
        let cursor = 0, falhouOrigem = false;
        async function buscar() {
            while (!falhouOrigem && atual() && cursor < fila.length) {
                const endereco = fila[cursor++];
                try { pontos.set(endereco, await localizar(endereco, turno)); }
                catch (erro) {
                    if (endereco === origem) { falhouOrigem = true; throw erro; }
                    // Manter os demais pontos na sequência original.
                }
            }
        }
        await Promise.all(Array.from({length: Math.min(3, fila.length)}, buscar));
        return pontos;
    }
    async function atualizar(dados, configPendente) {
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
            const ajustes = await (configPendente || configuracao(c));
            if (!atual()) return;
            if (!ajustes) throw new Error('Configuração do mapa indisponível. Confira sua sessão ADM.');
            if (ajustes.erro) throw ajustes.erro;
            config = ajustes;
            await carregarGoogle(); if (!atual()) return;
            if (!mapa) { $('ve-mapa').replaceChildren(); mapa = new api.Map($('ve-mapa'), { center: { lat: -30.05, lng: -51.2 }, zoom: 12, mapId: config.mapId || 'DEMO_MAP_ID', mapTypeControl: false, streetViewControl: false, gestureHandling: 'cooperative' }); info = new api.InfoWindow(); }
            bounds = new google.maps.LatLngBounds();
            $('ve-mapa-status').textContent = 'Localizando a Ideal e os endereços das entregas…';
            const enderecos = await localizarEnderecos(contexto, turno, atual);
            if (!atual()) return;
            const inicio = enderecos.get(origem);
            marcar(inicio, null, 'IDEAL', '#182b49');
            const falhas = new Set();
            const erros = [], posicoes = new Map(), gruposMarcados = new Set();
            const registrarErro=(item,mensagem)=>erros.push({item,mensagem});
            for (const row of contexto) {
                if (!atual()) return;
                try {
                    const pos = valido(row.ponto_mapa) ? {lat:row.ponto_mapa.lat,lng:row.ponto_mapa.lng}
                        : row.endereco_completo && enderecos.get(row.endereco);
                    if (!pos) throw new Error('Endereço sem localização precisa');
                    posicoes.set(row.chave, pos);
                    if (!chavesVisiveis.has(row.chave)) continue;
                    if (painel) continue;
                    if(['veppo','aereo'].includes(row.modalidade)){
                        if(!gruposMarcados.has(row.modalidade)){gruposMarcados.add(row.modalidade);const grupo=visiveis.filter(p=>p.modalidade===row.modalidade);marcar(pos,{...row,grupo},`${row.modalidade==='veppo'?'Veppo':'Aéreo'} · ${grupo.map(p=>'#'+p.pedido).join(', ')}`,grupo.every(p=>p.entregador_id===row.entregador_id)?corPedido(row):'#64748b');}
                    }else marcar(pos, row, '#' + row.pedido, corPedido(row));
                } catch { if (!atual()) return; falhas.add(row.chave); registrarErro(row,`Pedido ${row.pedido}: sem localização precisa (${row.endereco || 'endereço não informado'}).`); }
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
                    marcar(posicoes.get(p.chave), { ...p, painel: true, grupo }, '', corPedido(p));
                }
                painel.localizados(inicio, posicoes, falhas);
            }
            const rotas = new Map(), incompletas = new Set();
            for (const row of contexto) {
                if (row.rota_id) { if (!rotas.has(row.rota_id)) rotas.set(row.rota_id, []); rotas.get(row.rota_id).push(row); }
                else if (row.entregador_id) registrarErro(row,`Pedido ${row.pedido}: atribuído, mas sem sequência em uma rota ativa.`);
            }
            let desenhadas = 0;
            for (const paradas of rotas.values()) {
                if (!atual()) return;
                paradas.sort((a, b) => a.ordem - b.ordem);
                const d = paradas[0], destinos = paradas.filter((p,i)=>!i||!['veppo','aereo'].includes(p.modalidade)||paradas[i-1].modalidade!==p.modalidade||paradas[i-1].endereco!==p.endereco).map(p => posicoes.get(p.chave));
                const pontos = destinos.filter(Boolean);
                if (pontos.length !== destinos.length) {
                    incompletas.add(d.rota_id);
                    registrarErro(d, d.entregador + (pontos.length
                        ? ' · Trajeto incompleto. Somente paradas localizadas entram no cálculo.'
                        : ' · Trajeto incompleto. Nenhuma parada localizada.'));
                    if (!pontos.length) continue;
                }
                try {
                    const request = { origin: inicio, destination: d.retorno ? inicio : pontos[pontos.length - 1], intermediates: (d.retorno ? pontos : pontos.slice(0, -1)).map(location => ({ location })), travelMode: 'DRIVING', optimizeWaypointOrder: false, fields: ['path'] };
                    const key = JSON.stringify(request); let path = caminhos.get(key);
                    if (!path) { const { routes } = await api.Route.computeRoutes(request); path = routes?.[0]?.path; if (!path?.length) throw new Error('Sem trajeto'); if (atual()) caminhos.set(key, path); }
                    if (!atual()) return;
                    const line = new api.Polyline({ map: painel ? null : mapa, path, clickable:false, strokeColor: cor(d.entregador_id), strokeOpacity: .85, strokeWeight: 5 });
                    linhas.push({ line, path, id: d.entregador_id }); path.forEach(p => bounds.extend(p)); desenhadas++;
                } catch { if (!atual()) return; registrarErro(d,`${d.entregador}: não foi possível calcular o trajeto. A sequência planejada foi preservada.`); }
            }
            if (!atual()) return;
            $('ve-total-rotas').textContent = desenhadas;
            if (painel) {
                resumoMapa={visiveis,posicoes,erros,incompletas};
                painel.enquadrar();
                return;
            }
            mostrarErros(erros);
            mapa.fitBounds(bounds, 50);
            $('ve-mapa-status').textContent = `${incompletas.size?'Trajeto incompleto · ':''}${posicoes.size} de ${rows.length} entrega(s) localizada(s) · ${desenhadas} rota(s) pelas ruas · saída na Ideal. ${erros.length ? 'Confira as pendências de endereço.' : 'Clique em uma parada para ver o pedido.'}`;
        } catch (e) { if (atual()) falha(e.message); }
    }
    function iniciar() { if ($('ve-mapa-atualizar') && !window.EntregasOperacao) $('ve-mapa-atualizar').onclick = atualizar; }
    function destacar(chave) {
        for (const m of marcadores) {
            const ativo = !!chave && m.visiveis?.some(p => p.chave === chave);
            m.badge.classList.toggle('ve-pin-ativo', !!ativo);
            if (ativo) mapa?.panTo?.(m.pos);
        }
    }
    window.EntregasMapa = { escolherPonto, mostrarGPS, limparGPS, atualizar, limpar, consultar, prepararMapa, cor, destacar, cancelar() { geracao++; apagarDesenho(); }, focar: (id,pendente) => enquadrar(id, true,pendente) };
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
    let itens = [], rotas = [], contexto, focado, falhas = new Set();
    const diaBR = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
    let assinatura='', carregando=false, calculando=false;
    const horaBR = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    const instanteBR = d => diaBR.format(d) + 'T' + horaBR.format(d);
    let prazosFila = null;
    // O ERP guarda a data e a hora local separadamente. Não usar a meia-noite de
    // data_termino como hora de entrega nem recalcular pela modalidade de frete.
    async function lerPrazosFila(lista, atual) {
        const ids = [...new Set(lista.filter(p=>!p.avulsa && !p.entregador_id && /^\d+$/.test(p.pedido))
            .map(p=>String(p.pedido)))];
        const porOS = new Map();
        if (!ids.length) return {porOS};
        const ler = (tabela, campos) => lerLotesDaLista(ids, async lote => {
            if (!atual()) return [];
            const {data, error} = await lerDadosLista(vibeClient.from(tabela).select(campos).in('id_int',lote), 'prazos de entrega');
            if (error || !Array.isArray(data)) throw Error('Prazo indisponível');
            return data;
        });
        const [datas, setores] = await Promise.allSettled([
            ler('propostas_os','id_int, data_termino'), ler('propostas_os_setores','id_int, hora')
        ]);
        const horas = new Map();
        for (const linha of setores.value || []) {
            const id = String(linha.id_int);
            if (linha.hora != null && !horas.has(id)) horas.set(id,linha.hora);
        }
        for (const linha of datas.value || []) {
            const id = String(linha.id_int);
            const prazo = comporPrazoDoERP(linha.data_termino, horas.get(id));
            if (prazo && Number.isFinite(Date.parse(prazo))) porOS.set(id,prazo);
        }
        return {porOS, erroData:datas.status==='rejected', erroHora:setores.status==='rejected'};
    }
    function prazoFila(p) {
        if (!p.avulsa && !p.entregador_id) {
            const prazo = prazosFila?.porOS.get(String(p.pedido));
            if (prazo) return prazo;
        }
        const valor = p.avulsa ? p.agendada_em : !p.entregador_id && p.prevista_em;
        return valor && Number.isFinite(Date.parse(valor)) ? instanteBR(new Date(valor)) : '';
    }
    function atrasado(p) {
        const prazo = prazoFila(p);
        if (!prazo || p.entregue) return false;
        const agora = new Date();
        return prazo.length === 10 ? prazo < diaBR.format(agora) : prazo < instanteBR(agora);
    }
    function ordenarFila(lista) {
        // Uma conversão de fuso por item. Datas sem hora fecham o respectivo dia.
        return lista.map(p => {
            const prazo = prazoFila(p);
            const ordem = prazo.length === 10 ? prazo + 'T24:00:00' : prazo || '9999-12-31T24:00:00';
            return {p, ordem};
        }).sort((a,b)=>a.ordem.localeCompare(b.ordem)).map(item=>item.p);
    }
    function mostrarPrazo(item, conteudo, p) {
        const prazo = prazoFila(p);
        if (!prazo) {
            const msg = p.avulsa ? (p.agendaLida ? 'Sem agendamento' : 'Agenda indisponível')
                : !prazosFila ? 'Consultando prazo…' : prazosFila.erroData ? 'Prazo indisponível' : 'Sem previsão';
            conteudo.append(no('small',msg,'ve-sem-prazo'));
            return;
        }
        const dia = prazo.slice(0,10).split('-').reverse().join('/');
        const hora = prazo.slice(11,16) || (prazosFila?.erroHora ? 'hora indisponível' : 'sem horário');
        const linha = no('small',null,'ve-prazo-fila');
        if (atrasado(p)) {
            item.classList.add('ve-atrasada');
            linha.append(no('strong','ATRASADA'));
        }
        linha.append(no('span',(p.avulsa ? 'Agendamento ' : 'Entrega prevista ') + dia + ' · ' + hora));
        conteudo.append(linha);
    }
    const agendaDisponivel = r => r.paradas.every(p=>p.entregue || !p.avulsa ||
        itens.some(i=>i.chave===p.chave && i.agendaLida));
    const emEdicao = 'dialog[open],input:focus,' + (CSS.supports('selector(select:open)')?'select:open':'select:focus');
    const livre = () => permitido() && ativo() && !document.hidden && $('view-entregas').classList.contains('active') &&
        !edicaoPonto && !calculando && !window.EntregasGestao?.ocupada() && !$('view-entregas').querySelector(emEdicao);
    function indicadores(lista, resumo, agendaOk) {
        const box=$('ve-indicadores');
        box.hidden=false;
        box.title='Toda a operação, inclusive agendamentos futuros. Atrasos incluem OS sem entregador com prazo vencido e avulsas vencidas, inclusive em rota.';
        box.replaceChildren();
        for (const [titulo,valor] of [
            ['Pendentes',lista?.filter(p=>p.status_erp!=='EM TRANSITO').length],
            ['Atrasados',agendaOk && prazosFila && !prazosFila.erroData && !prazosFila.erroHora ? lista.filter(atrasado).length : null],
            ['Em rota',lista?.filter(p=>p.status_erp==='EM TRANSITO').length],
            ['Concluídas hoje',resumo?.concluidas],['Tentativas hoje',resumo?.tentativas]
        ]) {
            const item=no('span',titulo,titulo==='Atrasados' && valor?'ve-alerta':'');
            item.prepend(no('strong',valor??'—'));
            box.append(item);
        }
        box.append(no('small','Atualizado às '+new Date().toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo'})+' · 1 min'));
    }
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
        cancelarPonto(); cancelarGPS(); $('ve-devolver').close(); $('ve-retornos').hidden=true; soRetornos=false;
        assinatura=''; carregando=false; prazosFila=null;
        $('ve-indicadores').hidden=true;
        $('ve-indicadores').replaceChildren();
        usuario = focado = contexto = null;
        todas = false;
        itens = []; rotas = []; falhas = new Set();
        $('ve-revisao').close();
        $('ve-legenda').replaceChildren();
        $('ve-aplicar').onclick = null;
        for (const id of ['ve-revisao-corpo','ve-revisao-titulo','ve-itinerario','ve-cartoes','ve-fila-itens','ve-grupos','ve-fila-info']) $(id).replaceChildren();
        $('ve-localizar').reset();
        $('ve-saida-resumo')?.remove();
    }
    function prepararArea(destino, busca='', filtro) {
        if (!permitido()) return;
        cancelarPonto();
        area = destino;
        const historico = area === 'historico';
        for (const b of document.querySelectorAll('#ve-cabecalho [data-area]')) b.setAttribute('aria-pressed', String(b.dataset.area === area));
        painel.hidden = !ativo();
        $('ve-consultas').hidden = ativo();
        $('ve-indicadores').hidden=!ativo();
        if (!busca) $('ve-localizar').reset();
        const status = $('ve-status');
        for (const op of status.options) op.hidden = ['concluida','tentativa'].includes(op.value) !== historico;
        status.querySelector('[value="global"]').hidden=filtro!=='global';
        status.value = filtro || (historico ? 'concluida' : 'disponivel');
        $('ve-busca').value = busca;
        for (const id of ['ve-de','ve-ate']) {
            $(id).closest('label').hidden = !historico;
            $(id).disabled = !historico;
        }
        if (!ativo()) {
            geracao++;
            cancelarGPS(); mapa.limpar();
            window.EntregasModalidade.atual = 'todas';
            for (const b of document.querySelectorAll('[data-ve-modalidade]')) b.setAttribute('aria-pressed',String(b.dataset.veModalidade === 'todas'));
            $('ve-modalidade-info').textContent = filtro==='global' ? 'Busca em todas as situações e datas. Selecione uma situação para voltar à lista.' : historico ? 'Consulte conclusões, repasses e tentativas por período.' : 'Consulte pedidos, atribuições e comprovantes.';
        }
    }
    function navegar(destino, busca='', filtro) {
        if (!permitido()) return;
        prepararArea(destino, busca, filtro);
        window.NavegacaoPainel?.registrar('view-entregas', true);
        return window.EntregasPainel.abrir();
    }
    // Só a consulta agendada fornece tipo, login e horário. Paginar até encontrar as AV pendentes.
    async function agendas(lista, atual) {
        const hoje = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
        const porChave = new Map(lista.filter(p => p.avulsa).map(p => [p.chave,p]));
        async function ler(filtro) {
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
                        if (!Object.hasOwn(p,'agendada_em') || (agendada_em && !Number.isFinite(Date.parse(agendada_em)))) return false;
                        Object.assign(porChave.get(p.chave),{agendada_em,tipo,solicitante_login,informacoes,agendaLida:true});
                    }
                }
                if (pagina.length <= 50 || offset + 50 >= lista.length) break;
            }
            return faltam.size === 0;
        }
        // Os filtros são independentes. A paginação de cada um continua em ordem.
        const consultas = await Promise.allSettled([ler('disponivel'), ler('minha')]);
        return consultas.every(r => r.status === 'fulfilled' && r.value === true);
    }
    // Enquanto as leituras ainda não foram conciliadas, mostrar apenas texto.
    // Nenhuma prévia alimenta a seleção, o mapa ou as ações de edição.
    function previaRotas(abertas) {
        const cartoes = $('ve-cartoes');
        cartoes.replaceChildren();
        for (const r of abertas) {
            const cartao = no('div',null,'ve-motorista');
            cartao.style.setProperty('--rota',mapa.cor(r.usuario));
            cartao.append(no('strong',motorista(r)), no('span','Conferindo…'),
                no('small',r.paradas.filter(p=>p.entregue).length + '/' + r.paradas.length + ' itens concluídos'));
            cartoes.append(cartao);
        }
        const r = abertas.find(r=>r.usuario===usuario) || abertas[0];
        if (!r || usuario==='') return;
        const lista = no('div',null,'ve-scroll');
        for (const grupo of agrupar(r.paradas)) {
            const item = no('div',null,'ve-local');
            item.append(no('strong',grupo.map(ref).join(' · ')),no('small',detalhe(grupo[0])));
            lista.append(item);
        }
        $('ve-itinerario').replaceChildren(no('h3',motorista(r) + ' · Conferindo rota…','ve-titulo'),lista);
    }
    function referenciaFila(p) {
        return no('b', ref(p), 've-ref-fila');
    }
    function previaFila(lista) {
        const box = $('ve-fila-itens');
        box.replaceChildren();
        for (const p of ordenarFila(lista.filter(p=>!p.avulsa && pendente(p) && situacao(p)===grupo))) {
            const item = no('div',null,'ve-local');
            const titulo = no('small');
            titulo.append(referenciaFila(p), ' · ' + nome(p));
            item.append(titulo,no('small',detalhe(p)));
            mostrarPrazo(item,item,p);
            box.append(item);
        }
        $('ve-fila-info').textContent = 'Conferindo atribuições e agendamentos…';
    }
    // O mapa contém a fila operacional filtrada. Uma rota ativa pode conservar
    // paradas que saíram desse recorte. Nunca remonte uma rota com parte dos itens.
    async function lerOperacao(atual, mostrarPrevia) {
        const [lista, resposta] = await Promise.all([
            mapa.consultar(vibeClient, atual).then(lista => {
                if (atual()) mostrarPrevia?.(lista);
                return lista;
            }),
            Promise.resolve(vibeClient.rpc('ve_admin_rotas',{})).then(resp => {
                if (mostrarPrevia && atual() && !resp.error && Array.isArray(resp.data))
                    previaRotas(resp.data.filter(r=>r.paradas?.some(p=>!p.entregue)));
                return resp;
            })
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
    function limparParaConsulta(){
        const anterior=usuario, geral=todas;
        limpar(); mapa.cancelar();
        usuario=anterior; todas=geral;
    }
    async function lerResumo() {
        try {
            const { data, error } = await vibeClient.rpc('ve_resumo_dia', {});
            return error ? null : data;
        } catch { return null; }
    }
    let revisaoOperacao = 0;
    async function atualizar(automatico=false) {
        automatico=automatico===true;
        if (!permitido() || !ativo() || (automatico && (carregando || !livre()))) return;
        if (!automatico) limparParaConsulta();
        const scrollFila=$('ve-fila-itens').scrollTop, scrollRota=$('ve-itinerario').querySelector('.ve-scroll')?.scrollTop;
        const restaurarPosicao=()=>{
            if(!automatico)return;
            $('ve-fila-itens').scrollTop=scrollFila;
            const lista=$('ve-itinerario').querySelector('.ve-scroll');
            if(lista && scrollRota)lista.scrollTop=scrollRota;
        };
        carregando=true;
        const turno = geracao, atual = () => turno === geracao && ativo() && permitido();
        if (!automatico) aviso('Consultando pedidos e rotas…');
        try {
            // O resumo não bloqueia a fila. A configuração do mapa é antecipada
            // só na abertura manual, pois a automática pode reaproveitar o desenho.
            const revisao = ++revisaoOperacao;
            let resumoDia, listaVisivel, agendaPronta = false;
            lerResumo().then(dados => {
                if (!atual() || revisao !== revisaoOperacao) return;
                resumoDia = dados;
                if (dados && (!automatico || listaVisivel)) indicadores(listaVisivel,dados,agendaPronta);
            });
            const mostrarPrevia = lista => {
                listaVisivel = lista;
                indicadores(lista,resumoDia,false);
                previaFila(lista);
            };
            const configMapa = automatico ? null : mapa.prepararMapa(vibeClient, atual);
            let prazosLidos, montada = false;
            const vigente = () => atual() && revisao === revisaoOperacao;
            function receberPrazos(resultado) {
                if (!vigente()) return;
                prazosLidos = resultado;
                if (!montada) return;
                const procurado = !prazosFila && focado && itens.find(p=>p.chave===focado && pendente(p));
                prazosFila = resultado;
                indicadores(listaVisivel,resumoDia,agendaPronta);
                if (procurado && !noPeriodo(procurado)) $('ve-periodo').value = 'todos';
                const posicao = $('ve-fila-itens').scrollTop;
                fila();
                $('ve-fila-itens').scrollTop = posicao;
                if (usuario==='' || todas) enquadrar(); else marcar(focado);
            }
            async function conferir() {
                let leitura = await lerOperacao(atual, automatico ? null : mostrarPrevia);
                if (!atual()) return;
                if (leitura.conflitos.size) {
                    // Apenas uma releitura, sem escrita, para mudanças entre as consultas.
                    leitura = await lerOperacao(atual);
                    if (!atual()) return;
                }
                // Só a fila sem entregador precisa dos prazos. Não esperar pelo ERP para abrir o painel.
                const pendentes = leitura.lista.filter(p=>!leitura.conflitos.has(p.chave));
                lerPrazosFila(pendentes, vigente).catch(()=>({porOS:new Map(),erroData:true})).then(receberPrazos);
                const agendaOk = await agendas(leitura.lista, atual).catch(() => false);
                return {...leitura, agendaOk};
            }
            // As agendas dependem da fila, mas não do cadastro de entregadores.
            const [leitura, ctx] = await Promise.all([conferir(), window.EntregasGestao.contextoLinhas()]);
            if (!atual() || (automatico && !livre())) return;
            const {lista, abertas, conflitos, limite, agendaOk} = leitura;
            listaVisivel = lista;
            agendaPronta = agendaOk;
            montada = true;
            if (prazosLidos) prazosFila = prazosLidos;
            indicadores(lista,resumoDia,agendaOk);
            const nova=JSON.stringify([lista,abertas,ctx,agendaOk]);
            if (automatico && assinatura===nova) {
                fila(); itinerario();
                if (usuario==='' || todas) enquadrar(); else marcar(focado);
                restaurarPosicao(); return;
            }
            assinatura=nova;
            if (automatico) { mapa.cancelar(); falhas=new Set(); }
            const restritas = abertas.filter(r => r.conferir);
            const bloqueados = new Set(restritas.map(r => String(r.usuario)));
            // Mantenha visíveis os nomes indisponíveis e indique o motivo no seletor.
            contexto = {...ctx, entregadores:ctx.entregadores.map(d=>{
                const r=abertas.find(x=>String(x.usuario)===String(d.usuario));
                const impedimento=r?.conferir?'conferir rota':r?.iniciada_em?'em rota':
                    r?.paradas.length>=20?'rota lotada':'';
                return {...d,impedimento};
            })};
            itens = lista.filter(p => !conflitos.has(p.chave));
            const porChave = new Map(itens.map(p => [p.chave,p]));
            rotas = abertas;
            for (const r of rotas) {
                r.paradas = r.paradas.map((p,i) => ({
                    ...porChave.get(p.chave),...p,entregador_id:r.usuario,rota_id:r.id,ordem:i+1,retorno:r.retorno,
                    ponto_mapa:r.pontos_mapa?.[p.chave], endereco_completo:!!p.endereco, iniciada_em:r.iniciada_em, somenteConsulta:!!r.conferir
                }));
                r.grupos = agrupar(r.paradas);
                r.grupos.forEach((g,i) => g.forEach(p => { p.numero = i+1; }));
            }
            const validas = rotas.filter(r => !r.conferir);
            if (usuario !== '' && !rotas.some(r => r.usuario === usuario))
                usuario = validas[0]?.usuario ?? rotas[0]?.usuario ?? '';
            desenhar();
            const rotasVisiveis = new Set(rotas.map(r => r.id));
            const fora = itens.filter(p => !rotasVisiveis.has(p.rota_id) && !bloqueados.has(String(p.entregador_id)));
            aviso([restritas.length && 'Conferir em Pedidos e atualizar a operação · ' +
                    restritas.map(r => motorista(r) + ' — ' + r.conferir).join(' · '),
                !agendaOk && 'Agenda indisponível. Confira os horários das avulsas.',
                (limite || fora.some(p => p.entregador_id)) && 'Até 50 rotas. Confira atribuições fora da sequência em Pedidos.'].filter(Boolean).join(' '));
            // A sequência salva também é consultável quando a fila já não contém as paradas.
            mapa.atualizar([...fora,...rotas.flatMap(r => r.paradas)], configMapa).then(()=>{
                if(atual())restaurarPosicao();
            });
        } catch (e) {
            if (atual() && (!automatico || livre())) { limpar(); mapa.cancelar(); aviso(e.message); $('ve-mapa-status').textContent = 'Atualize a operação para recarregar o mapa.'; }
        } finally { if (atual()) carregando=false; }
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
        if (p.avulsa && !p.agendaLida && !p.entregue) return no('small','Agenda indisponível','ve-conflito');
        if (!p.agendada_em) return null;
        const atraso = Date.parse(previsao || new Date().toISOString()) > Date.parse(p.agendada_em);
        return no('small',`Agendamento ${data(p.agendada_em)}${atraso ? previsao ? ' · Previsão após o agendamento' : ' · Horário ultrapassado' : ''}`,atraso?'ve-conflito':'ve-hora');
    }
    function inserir(el,p) {
        el.append(no('strong',nome(p)),no('small',detalhe(p)));
        const hora = agenda(p);
        if (hora) el.append(hora);
    }
    function estadoConsulta(p) {
        if (p.entregue && p.tipo_conclusao==='entrega' && p.status_erp==='ENTREGUE' && ['veppo','aereo'].includes(p.modalidade)) return 'Entregue no ERP';
        if (p.entregue) return p.tipo_conclusao==='repasse' ? 'Repassado à transportadora' : 'Concluído';
        return p.status_erp==='ENTREGUE' ? 'Entregue no ERP' : 'Conferir vínculo';
    }
    const motivos={ausente:'Destinatário ausente',endereco:'Endereço incorreto',recusa:'Entrega recusada'};
    function mostrarTentativa(item,box,p){
        const t=p.nova_tentativa;
        if(!t || p.entregue || p.concluida_em)return;
        item.classList.add('ve-retorno');
        box.append(no('strong',t.numero+'ª TENTATIVA'+(!p.entregador_id?' · Aguardando expedição':''),'ve-tentativa'),
            no('small',[data(t.hora),t.entregador,motivos[t.motivo]].filter(Boolean).join(' · ')),
            no('small',t.observacao,'ve-orientacao'));
    }
    function podeDevolver(p){
        if(!permitido() || !window.EntregasAcesso.editar || (p.avulsa && p.tipo!=='entrega') || p.somenteConsulta || p.entregue || p.concluida_em ||
            p.tipo==='coleta' || p.modalidade!=='motoboy' || p.status_erp!=='EM TRANSITO' || !p.entregador_id || !p.rota_id)return false;
        return true;
    }
    function botaoDevolver(p){
        if(!podeDevolver(p))return null;
        return botao('Não entregue',()=>devolver(p),'btn btn-ghost ve-nao-entregue');
    }
    function devolver(p){
        if(!podeDevolver(p))return;
        $('ve-revisao').close();
        const d=$('ve-devolver'), motivo=$('ve-motivo'), obs=$('ve-observacao'), erro=$('ve-devolver-erro');
        const formulario=$('ve-devolver-form'), confirmar=$('ve-devolver-confirmar'), voltar=$('ve-devolver-voltar');
        const op=crypto.randomUUID(), titulo=ref(p)+' · '+(p.entregador || 'Em rota');
        let revisao=false, enviando=false;
        function editarDados(){
            revisao=false; motivo.disabled=obs.disabled=false;
            $('ve-devolver-titulo').textContent='Não entregue · '+titulo;
            $('ve-devolver-info').textContent='Informe o motivo e as instruções para a próxima tentativa.';
            confirmar.textContent='Revisar tentativa'; voltar.textContent='Cancelar'; erro.textContent='';
        }
        formulario.reset(); editarDados(); d.showModal();
        d.oncancel=e=>{if(enviando)e.preventDefault();};
        voltar.onclick=()=>{if(!enviando){if(revisao)editarDados();else d.close();}};
        formulario.onsubmit=async e=>{
            e.preventDefault();
            if(enviando || !permitido() || !window.EntregasAcesso.editar)return;
            if(!motivo.value || !obs.value.trim()){erro.textContent='Escolha o motivo e preencha a observação.';return;}
            if(!revisao){
                revisao=true; motivo.disabled=obs.disabled=true;
                $('ve-devolver-titulo').textContent='Devolver à fila? · '+titulo;
                $('ve-devolver-info').textContent='O pedido sairá da rota e voltará à fila pendente. Confira a devolução dos volumes.';
                confirmar.textContent='Confirmar e devolver à fila'; voltar.textContent='Voltar'; erro.textContent='';
                return;
            }
            enviando=confirmar.disabled=voltar.disabled=true; erro.textContent='Registrando…';
            try{
                const {data:res,error}=await vibeClient.rpc('ve_devolver_fila',{p_proposta:p.chave,p_rota:p.rota_id,
                    p_entregador:p.entregador_id,p_operacao:op,p_motivo:motivo.value,p_observacao:obs.value.trim(),p_canal:'painel'});
                if(error || !res?.devolvida || !res.confirmada)throw Error(error?.message || 'Sem confirmação. Atualize a lista antes de repetir.');
                if(!d.open || !permitido())return;
                d.close();
                if(ativo()){grupo='prontos';usuario='';todas=false;await atualizar();}
                else await window.EntregasPainel.recarregar();
                if(!permitido())return;
                const mensagem=ref(p)+' voltou à fila pendente · '+res.numero+'ª tentativa.';
                aviso(mensagem);
                // A remoção já foi confirmada. A falha das previsões não deve repetir a tentativa.
                try{
                    const abertas=ativo()?rotas:(await vibeClient.rpc('ve_admin_rotas',{})).data;
                    const rota=abertas?.find(r=>r.id===p.rota_id && r.previsao_pendente);
                    if(rota){
                        const ret=await vibeClient.functions.invoke('vibe-entregas-previsoes',{body:{id:rota.id,acao:'atualizar'}});
                        if(ret.error)throw ret.error;
                        if(ativo() && permitido())await atualizar(true);
                    }
                }catch{if(permitido())aviso(mensagem+' Previsões pendentes de atualização.');}
            }catch(e){erro.textContent=e.message;}
            finally{enviando=confirmar.disabled=voltar.disabled=false;}
        };
    }
    function abrirPonto(lista) {
        if (!permitido() || !ativo()) return;
        const corpo = modal('Pedidos neste endereço');
        for (const p of lista) {
            const box = no('article',null,'ve-local');
            box.append(no('b',`${ref(p)} · ${frete(p)}${p.numero ? ` · Parada ${p.numero}` : ''}`));
            inserir(box,p);
            mostrarTentativa(box,box,p);
            const devolverItem=botaoDevolver(p);
            if(devolverItem && editar())box.append(devolverItem);
            if (p.informacoes) box.append(no('p',p.informacoes));
            if (p.somenteConsulta) box.append(no('p',estadoConsulta(p)+' · Somente consulta'));
            else if (p.entregue) box.append(no('p',estadoConsulta(p)));
            else if (p.status_erp !== 'EXPEDICAO' && !p.entregador_id) box.append(no('p','Aguardando produção'));
            else if (editar()) {
                const select = window.EntregasGestao.seletor(p,contexto);
                select.addEventListener('change',() => $('ve-revisao').close());
                const indisponivel = select.disabled || !select.querySelector('option:enabled');
                box.append(no('small',indisponivel ? select.title : 'Selecionar um entregador atribui o item imediatamente.'),select);
                if (indisponivel && !p.entregador_id) {
                    box.append(botao('Atualizar disponibilidade',()=>{ $('ve-revisao').close(); atualizar(); }));
                }
            } else box.append(no('p',p.entregador || 'Sem entregador'));
            if (p.entregador_id) box.append(no('small',p.entregador),botao('Localizar na rota',() => {
                $('ve-revisao').close(); localizar(p);
            }));
            box.append(botao(p.entregue ? 'Consultar histórico' : 'Consultar pedido',() => {
                $('ve-revisao').close();
                navegar(p.entregue ? 'historico' : 'consulta', String(p.pedido),p.entregue?'concluida':p.somenteConsulta?'global':p.entregador_id?'minha':'disponivel');
            }));
            corpo.append(box);
        }
    }
    function incluir(p) {
        const r = selecionada();
        if (!editar() || !r || r.conferir || r.iniciada_em || r.paradas.length >= 20 || p.entregador_id || p.status_erp !== 'EXPEDICAO') return;
        const select = window.EntregasGestao.seletor(p,contexto);
        select.value = r.usuario;
        if (!select.value || select.disabled || select.selectedOptions[0]?.disabled) return aviso('Entregador indisponível para este pedido.');
        const corpo = modal(`Incluir ${ref(p)}?`,'Confirmar inclusão',() => {
            if (selecionada() === r) select.onchange();
        });
        inserir(corpo,p);
        corpo.append(no('p',`O item entrará no fim da sequência de ${motorista(r)}.`));
    }
    function situacao(p) {
        if ((p.avulsa && !p.agendaLida) || !p.endereco_completo || falhas.has(p.chave)) return 'conferir';
        return p.status_erp === 'EXPEDICAO' ? 'prontos' : 'producao';
    }
    function noPeriodo(p) {
        const prazo = prazoFila(p);
        if (!prazo) return ['dia','todos'].includes($('ve-periodo').value);
        const dia= prazo.slice(0,10), hoje=diaBR.format(new Date());
        switch ($('ve-periodo').value) {
            case 'atrasados': return atrasado(p);
            case 'hoje': return dia===hoje;
            case 'futuro': return dia>hoje;
            case 'todos': return true;
            default: return dia<=hoje;
        }
    }
    let soRetornos=false;
    function aceitaModalidade(p){
        const f=$('ve-filtro-fila').value;
        return f==='todas' || (f==='avulsa' ? p.avulsa : p.modalidade===f);
    }
    function pendente(p) {
        return !p.entregador_id && noPeriodo(p) && aceitaModalidade(p) && (!soRetornos || !!p.nova_tentativa);
    }
    function fila() {
        const r = selecionada();
        const alternativa = r && !r.conferir && (r.iniciada_em || r.paradas.length>=20) &&
            !rotas.some(x=>!x.conferir && !x.iniciada_em && x.paradas.length<20) &&
            contexto?.entregadores.some(d=>d.ativo && !rotas.some(x=>String(x.usuario)===String(d.usuario)));
        const retornos=itens.filter(p=>!p.entregador_id && p.nova_tentativa && aceitaModalidade(p));
        const ocultos=retornos.filter(p=>!noPeriodo(p)).length;
        if(!retornos.length)soRetornos=false;
        $('ve-retornos').hidden=!retornos.length;
        $('ve-filtrar-retornos').textContent='Novas tentativas · '+retornos.length;
        $('ve-filtrar-retornos').setAttribute('aria-pressed',String(soRetornos));
        $('ve-retornos-datas').hidden=!ocultos;
        $('ve-retornos-datas').textContent=ocultos+' fora do período · Ver todas as datas';
        const lista = itens.filter(pendente);
        const abas = $('ve-grupos'), box = $('ve-fila-itens'), outros = [];
        abas.replaceChildren(); box.replaceChildren();
        for (const [id,n] of [['prontos','Prontos'],['producao','Produção'],['conferir','Conferir']]) {
            const b = botao(n,() => { grupo = id; fila(); },'');
            const quantidade = lista.filter(p=>situacao(p)===id).length;
            if (id!==grupo && quantidade) outros.push(n);
            b.append(no('span',quantidade));
            b.setAttribute('aria-pressed',String(grupo === id));
            abas.append(b);
        }
        for (const p of ordenarFila(lista.filter(p=>situacao(p)===grupo))) {
            const item = no('div',null,'ve-item' + (p.avulsa ? ' ve-av' : ''));
            const b = botao('',()=>abrirPonto([p]),'ve-texto');
            const titulo = no('small');
            titulo.append(referenciaFila(p), ' · ' + (p.avulsa ? 'Avulsa' : frete(p)));
            b.append(titulo);
            b.append(no('strong',nome(p)),no('small',detalhe(p)));
            mostrarTentativa(item,b,p);
            mostrarPrazo(item,b,p);
            item.dataset.chave = p.chave;
            item.append(b);
            if (editar() && grupo === 'prontos') {
                const mais = botao('+',()=>r && !alternativa ? incluir(p) : abrirPonto([p]),'ve-mais');
                mais.disabled = !!r && !alternativa && (!!r.conferir || !!r.iniciada_em || r.paradas.length >= 20);
                mais.title = `Adicionar ${ref(p)}${r && !alternativa?' à rota de '+motorista(r):' a uma rota'}`;
                mais.setAttribute('aria-label', mais.title);
                item.append(mais);
            }
            box.append(item);
        }
        if (!box.childElementCount) {
            const periodo = $('ve-periodo').selectedOptions[0].textContent;
            const mensagem = outros.length ? 'Há pedidos em ' + outros.join(' e ') + '.' : 'Nenhum pedido neste período e modalidade.';
            box.append(no('p',prazosFila ? periodo + ' · ' + mensagem : 'Consultando prazos…','ve-vazio'));
        }
        $('ve-fila-info').textContent = grupo === 'producao' ? 'Atribua somente após a expedição.' :
            grupo === 'conferir' ? 'Confira o endereço e a localização antes da saída.' :
            !editar() ? 'Acesso de consulta.' : !r || alternativa ? 'Use + para escolher um entregador.' :
            r.conferir ? 'Confira a rota em Pedidos ou selecione outra rota.' :
            r.iniciada_em ? 'Rota em andamento. Selecione uma rota planejada para incluir itens.' :
            r.paradas.length >= 20 ? 'Limite de 20 itens atingido.' : `Use + para incluir na rota de ${motorista(r)}.`;
        if (prazosFila?.erroData || prazosFila?.erroHora) $('ve-fila-info').prepend(
            no('small','Prazos do ERP incompletos. Atualize para conferir os atrasos.','ve-conflito'));
    }
    function enquadrar() {
        const temConcluido = mapa.focar(todas ? null : usuario,pendente);
        for (const b of $('ve-cartoes').querySelectorAll('[data-usuario]')) {
            b.setAttribute('aria-pressed',String(!todas && b.dataset.usuario===String(usuario)));
        }
        $('ve-todas').textContent = todas ? (usuario ? 'Focar na rota' : 'Focar pendentes') : 'Ver todas';
        $('ve-todas').disabled = !rotas.length;
        const legenda = $('ve-legenda');
        legenda.replaceChildren();
        for (const r of rotas.filter(r=>todas || r.usuario===usuario)) {
            const label = no('span',motorista(r)+(r.conferir?' · Somente consulta':''));
            label.style.setProperty('--cor',mapa.cor(r.usuario));
            legenda.append(label);
        }
        if (temConcluido) {
            const label = no('span','Concluído');
            label.style.setProperty('--cor','#22c55e');
            legenda.append(label);
        }
        if (todas || usuario==='') for (const [nome,cor] of [['Pronto','#2563eb'],['Em produção','#64748b']]) {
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
        const r = rotas.find(r => (!p.rota_id || r.id===p.rota_id) && r.paradas.some(x => x.chave === p.chave));
        if (r) {
            usuario = r.usuario; todas = false;
            focado = r.grupos.find(g=>g.some(x=>x.chave===p.chave))[0].chave;
        } else if (p.entregador_id) return navegar('consulta',String(p.pedido),'minha');
        else {
            usuario=''; todas=false;
            grupo = situacao(p); $('ve-filtro-fila').value = 'todas';
            if (!noPeriodo(p)) $('ve-periodo').value='todos'; focado = p.chave;
        }
        desenhar();
        painel.querySelector('.ve-selecionado')?.scrollIntoView({block:'nearest'});
    }
    function desenhar() {
        cancelarPonto();
        const cartoes = $('ve-cartoes');
        cartoes.replaceChildren();
        for (const r of rotas) {
            const b = botao('',() => { usuario=r.usuario; todas=false; focado=null; desenhar(); },'ve-motorista');
            b.style.setProperty('--rota',mapa.cor(r.usuario));
            b.dataset.usuario=r.usuario;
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
        const semRota=botao('',()=>{ usuario=''; todas=false; focado=null; desenhar(); },'ve-pendentes');
        semRota.id='ve-sem-rota';
        semRota.append(no('strong','Sem entregador'),no('small','Ver pendentes no mapa'));
        semRota.dataset.usuario='';
        cartoes.prepend(semRota);
        fila(); itinerario(); enquadrar();
        const atual = cartoes.querySelector('[aria-pressed=true]');
        if (atual) {
            const esquerda=atual.offsetLeft-cartoes.offsetLeft;
            if (esquerda<cartoes.scrollLeft) cartoes.scrollLeft=esquerda;
            else if (esquerda+atual.offsetWidth>cartoes.scrollLeft+cartoes.clientWidth)
                cartoes.scrollLeft=esquerda+atual.offsetWidth-cartoes.clientWidth;
        }
    }

    // A rota só informa se houve conclusão. Reutilizar a leitura do Histórico
    // durante este desenho e procurar por referência o que ficou fora do dia
    // ou da primeira página. Nunca associar uma foto apenas pelo número da OS.
    const comprovantesPorRota = new WeakMap();
    async function lerConclusoes(r, concluidas) {
        const registros = new Map();
        const turno = geracao;
        const atual = () => turno === geracao && ativo() && permitido() && rotas.includes(r);
        function guardar(p, linhas) {
            const encontrados = linhas.filter(l => l.chave === p.chave && String(l.pedido) === String(p.pedido)
                && String(l.entregador_id) === String(r.usuario) && Number.isFinite(Date.parse(l.concluida_em)));
            if (encontrados.length === 1) registros.set(p.chave, encontrados[0]);
        }
        if (concluidas.length > 1) {
            const hoje = diaBR.format(new Date());
            const { data, error } = await vibeClient.rpc('ve_acompanhar_modalidades_agendadas', {
                p_modalidade:'todas', p_busca:'', p_filtro:'concluida', p_de:hoje, p_ate:hoje, p_offset:0
            });
            if (!atual() || error || !Array.isArray(data)) return registros;
            for (const p of concluidas) guardar(p, data);
        }
        const faltam = concluidas.filter(p => !registros.has(p.chave));
        let cursor = 0;
        async function buscar() {
            while (atual() && cursor < faltam.length) {
                const p = faltam[cursor++];
                try {
                    const { data, error } = await vibeClient.rpc('ve_buscar_referencia', {p_busca:String(p.pedido)});
                    if (!error && Array.isArray(data)) guardar(p, data);
                } catch { /* Uma falha não oculta os comprovantes das outras paradas. */ }
            }
        }
        await Promise.all(Array.from({length: Math.min(3, faltam.length)}, buscar));
        return registros;
    }
    function mostrarConclusoes(r, linhas) {
        if (!linhas.length) return;
        if (!comprovantesPorRota.has(r)) {
            const consulta = lerConclusoes(r, linhas.map(l => l.p)).catch(() => new Map());
            comprovantesPorRota.set(r, consulta);
        }
        const turno = geracao;
        const atual = () => turno === geracao && permitido() && ativo() && selecionada() === r;
        comprovantesPorRota.get(r).then(registros => {
            if (!atual()) return;
            if (registros.size !== linhas.length) comprovantesPorRota.delete(r);
            for (const {p, linha, texto, titulo} of linhas) {
                if (!linha.isConnected) continue;
                const registro = registros.get(p.chave);
                texto.textContent = titulo + ' · ' + (registro ? data(registro.concluida_em) : 'Horário indisponível');
                if (!registro) {
                    linha.append(botao('Tentar novamente', () => itinerario(), 've-repetir'));
                } else if (registro.foto) {
                    const camera = botao('📷', () => {
                        if (atual() && linha.isConnected) window.EntregasPainel.verComprovante(registro);
                    }, 've-camera');
                    camera.title = 'Ver foto do comprovante · ' + ref(p);
                    camera.setAttribute('aria-label', camera.title);
                    linha.append(camera);
                } else linha.append(no('small','Sem foto'));
            }
        });
    }
    let consultaGPS=0, rotaGPS=null, validadeGPS;
    function cancelarGPS(){
        consultaGPS++; rotaGPS=null; clearTimeout(validadeGPS);
        mapa.limparGPS?.();
        $('ve-gps-status').textContent='';
    }
    async function localizarEntregador(r,b){
        if(!editar() || !ativo() || !r.iniciada_em || r.conferir || selecionada()?.id!==r.id)return;
        cancelarGPS();
        const turno=consultaGPS, status=$('ve-gps-status'), nome=motorista(r);
        rotaGPS=r.id; b.disabled=true;
        const vigente=()=>turno===consultaGPS && editar() && ativo() && selecionada()?.id===r.id;
        const ler=async(acao,pedido)=>{
            const {data,error}=await vibeClient.rpc('ve_posicao',{p_rota:r.id,p_acao:acao,p_pedido:pedido});
            if(error || !data)throw Error(error?.message || 'Não foi possível consultar o aparelho.');
            return data;
        };
        try{
            status.textContent='Aguardando '+nome+' · mantenha o PWA aberto no celular.';
            const {pedido}=await ler('solicitar',null);
            if(!pedido)throw Error('Solicitação não confirmada.');
            const limite=Date.now()+60000;
            while(vigente() && Date.now()<limite){
                await new Promise(ok=>setTimeout(ok,2500));
                if(!vigente())return;
                const pos=await ler('consultar',pedido);
                if(!vigente())return;
                if(pos.estado==='aguardando')continue;
                if(pos.estado!=='ok')throw Error(({bloqueada:'Localização bloqueada no aparelho. Confira a permissão do navegador.',
                    tempo:'O GPS demorou para responder.',indisponivel:'GPS indisponível no aparelho.'})[pos.estado] || 'Sem resposta. Confira a conexão e abra o PWA.');
                const tempo=Math.min(60000,Date.parse(pos.expira)-Date.now());
                if(!(tempo>0) || ![pos.lat,pos.lng,pos.precisao].every(Number.isFinite))throw Error('Posição inválida ou expirada.');
                mapa.mostrarGPS(pos,nome,tempo);
                status.textContent=nome+' · '+new Date(pos.hora).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo'})+' · precisão de '+Math.ceil(pos.precisao)+' m · posição pontual';
                validadeGPS=setTimeout(cancelarGPS,tempo);
                return;
            }
            if(vigente())status.textContent='Sem resposta do aparelho. Abra o PWA e confira a conexão.';
        }catch(e){if(vigente())status.textContent=e.message;}
        finally{b.disabled=false;}
    }
    let edicaoPonto = null;
    const editor = no('div',null,'ve-editor-ponto');
    editor.hidden = true;
    $('ve-mapa').before(editor);
    function cancelarPonto(){
        edicaoPonto?.encerrar?.();
        edicaoPonto = null;
        editor.hidden = true;
        editor.replaceChildren();
    }
    function corrigirPonto(r,g){
        if (!editar() || !ativo() || selecionada()!==r || r.conferir || edicaoPonto?.salvando) return;
        cancelarPonto();
        const p = g[0], estado = {};
        const instrucao = no('small','Clique no mapa para marcar o destino. A mudança vale para a expedição nesta rota.');
        instrucao.setAttribute('role','status');
        const salvar = botao('Salvar ponto',()=>gravar(estado.pos),'btn btn-primary');
        salvar.disabled = true;
        try {
            estado.encerrar = mapa.escolherPonto(pos=>{
                if (estado.salvando) return;
                estado.pos = pos;
                instrucao.textContent = 'Confira o novo ponto. Clique novamente para mudar a posição.';
                salvar.disabled = false;
            });
        } catch (e) { aviso(e.message); return; }
        edicaoPonto = estado;
        editor.append(no('strong','Parada '+p.numero+' · '+g.map(ref).join(' · ')),
            no('small',detalhe(p)),instrucao,salvar);
        if (p.ponto_mapa) editor.append(botao('Restaurar automático',()=>{
            if (confirm('Voltar à localização automática desta parada para toda a expedição?')) gravar(null);
        }));
        editor.append(botao('Cancelar',cancelarPonto));
        editor.hidden = false;
        editor.scrollIntoView({block:'nearest'});
        async function gravar(pos){
            if (edicaoPonto!==estado || estado.salvando || !editar() || !ativo() || selecionada()!==r) return;
            estado.salvando = true;
            estado.encerrar();
            estado.encerrar = null;
            for (const b of editor.querySelectorAll('button')) b.disabled = true;
            instrucao.textContent = 'Salvando ponto…';
            try {
                const {data,error} = await vibeClient.rpc('ve_admin_corrigir_ponto',{
                    p_rota:r.id,p_proposta:p.chave,p_endereco:p.endereco??null,
                    p_revisao:p.ponto_mapa?.revisao??null,p_lat:pos?.lat??null,p_lng:pos?.lng??null
                });
                if (edicaoPonto!==estado) return;
                if (error || !data?.confirmado) throw Error(error?.message || 'Não foi possível confirmar o ponto.');
                cancelarPonto();
                await atualizar();
                const lida = rotas.find(x=>x.id===r.id);
                if (!ativo() || !permitido() || !lida) return;
                const revisao = lida.pontos_mapa?.[p.chave]?.revisao;
                const msg = (pos ? revisao===data.revisao : !revisao)
                    ? (pos ? 'Ponto compartilhado nesta rota.' : 'Localização automática restaurada.')
                    : 'O ponto mudou durante a atualização. Confira a rota.';
                aviso([msg,$('ve-mensagem').textContent].filter(Boolean).join(' '));
            } catch (e) {
                if (edicaoPonto!==estado) return;
                instrucao.textContent = e.message;
                editor.replaceChildren(instrucao,botao('Atualizar operação',atualizar),botao('Fechar',cancelarPonto));
            }
        }
    }
    function sinalizarPontos(){
        for (const item of $('ve-itinerario').querySelectorAll('.ve-parada')) {
            const erro = falhas.has(item.dataset.chave);
            item.classList.toggle('ve-sem-ponto',erro);
            item.querySelector('.ve-erro-ponto').hidden = !erro;
        }
    }
    function itinerario() {
        if(rotaGPS && (selecionada()?.id!==rotaGPS || !editar() || selecionada()?.conferir))cancelarGPS();
        const box = $('ve-itinerario'), r = selecionada();
        box.replaceChildren();
        if (!r) {
            box.append(no('h3','Sem entregador','ve-titulo'),
                no('p',editar() ? 'Selecione um pedido na fila ou no mapa para escolher o entregador. O botão + também abre a seleção.' :
                    'Selecione um pedido na fila ou no mapa para conferir os detalhes.','ve-vazio'));
            return;
        }
        const cab = no('div',null,'ve-titulo'), lista = no('div',null,'ve-scroll'), acoes = no('div',null,'ve-rodape');
        cab.append(no('h3',r.conferir?'Conferir rota · '+motorista(r):r.iniciada_em?'Em deslocamento':'Ordem das paradas'),
            no('small',r.conferir?'Somente consulta':resumo(r)));
        const planejar = editar() && !r.conferir && !r.iniciada_em;
        box.style.setProperty('--rota',mapa.cor(r.usuario));
        if(editar() && !r.conferir && r.iniciada_em){
            const gps=botao('Localizar entregador',()=>localizarEntregador(r,gps),'btn btn-ghost ve-localizar-gps');
            acoes.append(gps);
        }
        const conclusoes = [];
        r.grupos.forEach((g,i) => {
            const p = g[0], item = no('div',null,'ve-parada');
            item.dataset.chave = p.chave;
            const numero = botao(String(i+1),()=>marcar(p.chave),'ve-numero');
            numero.title = 'Destacar parada no mapa';
            const b = botao('',()=>abrirPonto(g),'ve-texto');
            b.append(no('strong',p.modalidade==='motoboy'?(nome(p)||frete(p)):frete(p)+' · Repasse'),
                no('small',g.map(ref).join(' · ')),no('small',detalhe(p)));
            if (g.length > 1) {
                const feitos = g.filter(x=>x.entregue);
                const rotulo = feitos.some(x=>x.tipo_conclusao==='entrega') ? 'concluídos' : 'repassados';
                b.append(no('small',`${feitos.length}/${g.length} ${rotulo}`));
            }
            const pendente = g.find(x=>!x.entregue);
            if (r.conferir && pendente) b.append(no('small',[...new Set(g.filter(x=>!x.entregue).map(estadoConsulta))].join(' · '),'ve-conflito'));
            else if (pendente && r.iniciada_em) b.append(no('small',r.previsao_pendente?'Aguardando atualização':data(pendente.prevista_em),'ve-hora'));
            const hora = !r.conferir && pendente && agenda(pendente);
            if (hora) b.append(hora);
            const conteudo = no('div',null,'ve-dados-parada');
            conteudo.append(b,no('small','Sem localização precisa','ve-erro-ponto'));
            if (p.ponto_mapa) conteudo.append(no('small','Ponto manual nesta rota'));
            if (editar() && !r.conferir) conteudo.append(botao(p.ponto_mapa?'Ajustar ponto':'Corrigir ponto',
                ()=>corrigirPonto(r,g),'btn btn-ghost ve-corrigir-ponto'));
            if(pendente && editar()){
                const acao=botaoDevolver(pendente);
                if(acao)conteudo.append(acao);
            }
            for (const concluida of g.filter(x => x.entregue)) {
                const titulo = (g.length > 1 ? ref(concluida) + ' · ' : '') + estadoConsulta(concluida);
                const linha = no('div',null,'ve-conclusao');
                const texto = no('small',titulo,'ve-ok');
                linha.append(texto);
                conteudo.append(linha);
                conclusoes.push({p:concluida, linha, texto, titulo});
            }
            item.append(numero,conteudo);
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
        mostrarConclusoes(r, conclusoes);
        acoes.append(no('small',r.retorno ? 'Com retorno à gráfica' : 'Sem retorno à gráfica'));
        if (r.conferir) {
            acoes.append(no('small','Sequência registrada. Confira as divergências em Pedidos antes de usar a rota.','ve-conflito'),
                botao('Consultar pedidos',()=>navegar('consulta','','minha')),botao('Atualizar operação',atualizar));
        } else if (planejar) {
            const otimizar = botao('Otimizar rota',()=>sugerir(r));
            otimizar.disabled = r.grupos.length < 2;
            const saida=botao('Revisar saída →',()=>window.EntregasGestao.iniciarDeslocamento(r.id),'btn btn-primary');
            if (!agendaDisponivel(r)) {
                saida.disabled=otimizar.disabled=true;
                acoes.append(no('small','Agenda incompleta. Atualize antes da saída.','ve-conflito'));
            }
            acoes.append(botao('Editar rota',()=>window.EntregasGestao.editarRota(r.id)),otimizar,saida);
        } else if (r.iniciada_em) acoes.append(no('small',`Saída ${data(r.iniciada_em)} · Ordem bloqueada`));
        box.append(cab,lista,acoes);
        sinalizarPontos();
    }
    function revisar(r,ordem,titulo,descricao='') {
        if (!editar() || r.conferir || r.iniciada_em || selecionada() !== r) return;
        const lista = ordem.flat();
        const corpo = modal(titulo,'Revisar no editor',()=>window.EntregasGestao.editarRota(r.id,lista.map(p=>p.chave)));
        corpo.append(no('strong',motorista(r)),no('p',descricao),no('p','Atual · '+r.grupos.map(g=>g.map(ref).join(' + ')).join(' → ')));
        const ol = no('ol');
        for (const g of agrupar(lista)) {
            const li = no('li',`${g.map(ref).join(' · ')} — ${detalhe(g[0])}`);
            if (g[0].prevista_em) li.append(no('small','Chegada estimada · '+data(g[0].prevista_em)));
            const hora = agenda(g[0]);
            if (hora) li.append(hora);
            ol.append(li);
        }
        corpo.append(no('b','Sequência proposta'),ol,no('p','Confira os agendamentos. A alteração só será gravada ao salvar a rota no editor.'));
    }
    async function sugerir(r) {
        if (calculando || !editar() || r.conferir || r.iniciada_em || !agendaDisponivel(r)) return;
        calculando=true;
        const turno=geracao;
        aviso('Comparando tempos de percurso com trânsito e agendamentos…');
        try {
            const {data:d,error}=await vibeClient.functions.invoke('vibe-entregas-previsoes',{body:{id:r.id,acao:'otimizar'}});
            if (turno!==geracao || selecionada()!==r || !editar() || !ativo() || $('view-entregas').querySelector('dialog[open]')) return;
            const atual=d?.atual, melhor=d?.melhor, ids=r.paradas.map(p=>p.chave);
            if (error || !d?.confirmado || !Array.isArray(melhor?.ordem) || atual?.ordem?.join()!==ids.join() ||
                melhor.ordem.length!==ids.length || new Set(melhor.ordem).size!==ids.length ||
                melhor.ordem.some(id=>!ids.includes(id) || !Number.isFinite(Date.parse(melhor.previsoes?.[id]))))
                throw Error('Proposta indisponível');
            if (melhor.ordem.join()===ids.join()) return aviso('A sequência atual foi a melhor entre os trajetos comparados.');
            const ordem=melhor.ordem.map(id=>({...r.paradas.find(p=>p.chave===id),prevista_em:melhor.previsoes[id]}));
            const duracao=x=>Math.ceil(x.segundos/60)+' min · '+x.atrasados+' fora do horário';
            aviso('');
            revisar(r,agrupar(ordem),'Sugestão com trânsito',
                'Atual · '+duracao(atual)+' → Proposta · '+duracao(melhor)+'. Prioridade aos horários agendados.');
        } catch {
            if(turno===geracao)aviso('Não foi possível comparar os trajetos. Ordem preservada. Tente novamente.');
        } finally { calculando=false; }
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
    const posicao=no('p',''); posicao.id='ve-gps-status'; posicao.setAttribute('role','status');
    $('ve-mapa-status').before(posicao,legenda);
    $('ve-filtrar-retornos').onclick=()=>{soRetornos=!soRetornos;grupo='prontos';fila();enquadrar();};
    $('ve-retornos-datas').onclick=()=>{$('ve-periodo').value='todos';$('ve-periodo').onchange();};
    const titulo = card.querySelector('.ve-mapa-cabecalho');
    titulo.querySelector('h3').textContent = 'Mapa das rotas';
    titulo.querySelector('p').textContent = 'Saída da Ideal · GPS sob demanda';
    const alternar = botao('Ver todas',()=>{ todas=!todas; focado=null; enquadrar(); });
    alternar.id = 've-todas';
    $('ve-mapa-atualizar').before(alternar);
    $('ve-mapa-atualizar').textContent = 'Atualizar';
    $('ve-mapa-atualizar').onclick = atualizar;
    $('ve-filtro-fila').onchange = $('ve-periodo').onchange = () => {
        if (usuario==='') focado=null;
        fila();
        $('ve-fila-itens').scrollTop=0;
        if (usuario==='' || todas) enquadrar();
    };
    setInterval(()=>atualizar(true),60000);
    $('ve-voltar').onclick = () => $('ve-revisao').close();
    $('ve-revisao').addEventListener('close',()=>{ $('ve-aplicar').onclick=null; });
    for (const b of cab.querySelectorAll('[data-area]')) b.onclick = ()=>navegar(b.dataset.area);
    $('ve-localizar').onsubmit = e => {
        e.preventDefault();
        const q = e.target.elements[0].value.trim().toUpperCase().replace(/^OS\s*#?/,'').replace(/^AV\s*-?\s*/,'AV-');
        if (!q) { if(ativo())marcar(null); else navegar(area); return; }
        const p = ativo() && [...itens,...rotas.flatMap(r=>r.paradas)].find(x=>String(x.pedido).toUpperCase()===q);
        if (p) localizar(p);
        else navegar('consulta',q,'global');
    };
    window.EntregasOperacao = {
        botaoDevolver, mostrarTentativa, atualizar, limpar, agendaDisponivel, ativa:ativo, prepararArea, area:()=>area, enquadrar, abrirPonto, resumoSaida, previsao,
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
            falhas=erros;
            sinalizarPontos();
            fila(); enquadrar();
        }
    };
};
