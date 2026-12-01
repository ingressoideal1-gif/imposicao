// Rascunho da entrega: sobrevive aos redesenhos e só vira dado do pedido após recibo.
let rascunhoEntrega = null;
let consultaEntrega = 0;
const CAMPOS_ENTREGA = ['recebedor', 'cpf_recebedor', 'cep', 'endereco', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];
const AVISO_FRETE_ENDERECO_PAGO = 'Este pedido já possui uma cobrança paga. A alteração de endereço gerará uma diferença no valor do frete e será cobrada à parte.';

function cidadeDaEntregaNormalizada(valor) {
    return String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .trim().replace(/\s+/g, ' ').toUpperCase();
}

function pedidoPossuiCobrancaPaga() {
    const pagamentos = (window.portalDados && window.portalDados.pagamentos) || [];
    return Array.isArray(pagamentos) && pagamentos.some(p => typeof cobrancaPaga === 'function'
        ? cobrancaPaga(p)
        : String(p && p.status || '').trim().toUpperCase() === 'PAID');
}

function confirmarMudancaDeCidadePaga(novaCidade) {
    const r = dadosDoFormularioEntrega();
    const cidadeAtual = cidadeDaEntregaNormalizada(r.anterior && r.anterior.cidade);
    const cidadeNova = cidadeDaEntregaNormalizada(novaCidade);
    if (!pedidoPossuiCobrancaPaga() || !cidadeAtual || !cidadeNova || cidadeAtual === cidadeNova) return true;
    return typeof window.confirm === 'function' && window.confirm(AVISO_FRETE_ENDERECO_PAGO);
}

function dadosDoFormularioEntrega() {
    if (!rascunhoEntrega) {
        const dados = window.portalDados || {};
        const anterior = dados.endereco || {};
        const fisica = dados.cliente && tipoDaPessoa(dados.cliente.documento) === 'fisica';
        rascunhoEntrega = {
            valores: {}, consultado: '', buscando: false, erro: '', anterior: dados.endereco || null,
            alterando: window.portalConfirmacoes.entrega === false,
            telaEnderecos: 'lista', documentoLiberado: false, origemCnpj: false,
            operacao: null, erroGravacao: ''
        };
        CAMPOS_ENTREGA.forEach(k => { rascunhoEntrega.valores[k] = String(anterior[k] || ''); });
        rascunhoEntrega.valores.recebedor ||= fisica ? dados.cliente.nome || '' : '';
        rascunhoEntrega.valores.cpf_recebedor ||= fisica ? dados.cliente.documento || '' : '';
        if (rascunhoEntrega.alterando) {
            rascunhoEntrega.consultado = rascunhoEntrega.valores.cep.replace(/\D/g, '');
        }
    }
    return rascunhoEntrega;
}

function editarCampoEntrega(campo, valor) {
    if (!CAMPOS_ENTREGA.includes(campo) || window.portalGravandoConfirmacao
        || !dadosDoFormularioEntrega().alterando || clienteState.pedidoFinalizado) return;
    const r = dadosDoFormularioEntrega();
    const editaveis = r.documentoLiberado ? ['cep', 'numero', 'complemento'] : ['cpf_recebedor'];
    if (!editaveis.includes(campo) || (r.origemCnpj && campo !== 'cpf_recebedor')) return;
    r.valores[campo] = valor;
    r.erro = '';
    if (campo === 'cpf_recebedor') {
        consultaEntrega++;
        r.documentoLiberado = false;
        r.origemCnpj = false;
        r.consultado = '';
        r.buscando = false;
        ['cep', 'endereco', 'numero', 'complemento', 'bairro', 'cidade', 'uf']
            .forEach(k => { r.valores[k] = ''; });
    }
    if (campo === 'cep') {
        consultaEntrega++;
        r.consultado = '';
        r.buscando = false;
    }
}

function tipoDoDocumentoEntrega(valor) {
    const documento = String(valor || '').replace(/\D/g, '');
    if (!documentoDoRecebedorValido(documento)) return '';
    return documento.length === 14 ? 'cnpj' : 'cpf';
}

function reabrirMeusEnderecos() {
    redesenharSecao('entrega');
    setTimeout(abrirEnderecosEntrega, 0);
}

function atualizarTelaDaEntrega() {
    if (dadosDoFormularioEntrega().telaEnderecos === 'novo') reabrirMeusEnderecos();
    else redesenharSecao('entrega');
}

async function consultarDocumentoNoPortal(documento) {
    if (!supabaseClient || !supabaseClient.functions || typeof supabaseClient.functions.invoke !== 'function') {
        throw new Error('consulta indisponível');
    }
    const { data, error } = await supabaseClient.functions.invoke('consulta-documento-entrega', {
        body: { numero: String(clienteState.numero), token: clienteState.token, documento }
    });
    if (error || !data || data.ok !== true || data.cpf && data.cpf !== documento
        || data.cnpj && data.cnpj !== documento) throw new Error('consulta');
    return data;
}

async function continuarDocumentoEntrega() {
    if (window.portalGravandoConfirmacao || clienteState.pedidoFinalizado) return;
    const r = dadosDoFormularioEntrega();
    const documento = r.valores.cpf_recebedor.replace(/\D/g, '');
    const tipo = tipoDoDocumentoEntrega(documento);
    r.erro = '';
    if (!tipo) {
        r.erro = 'Informe um CPF ou CNPJ válido para continuar.';
        reabrirMeusEnderecos();
        return;
    }
    r.valores.cpf_recebedor = documento;
    r.origemCnpj = tipo === 'cnpj';
    const sequencia = ++consultaEntrega;
    r.buscando = true;
    reabrirMeusEnderecos();
    try {
        const cadastro = await consultarDocumentoNoPortal(documento);
        if (sequencia !== consultaEntrega || r.valores.cpf_recebedor !== documento) return;
        r.valores.recebedor = String(cadastro.nome || '').trim();
        if (!r.valores.recebedor) throw new Error('incompleto');
        r.documentoLiberado = true;
        if (tipo === 'cpf') {
            r.consultado = '';
            return;
        }
        const endereco = {
            cep: String(cadastro.cep || '').replace(/\D/g, ''),
            endereco: String(cadastro.endereco || '').trim(),
            numero: String(cadastro.numero || '').trim(),
            complemento: String(cadastro.complemento || '').trim(),
            bairro: String(cadastro.bairro || '').trim(),
            cidade: String(cadastro.cidade || '').trim(),
            uf: String(cadastro.uf || '').trim().toUpperCase()
        };
        if (!/^\d{8}$/.test(endereco.cep)
            || ['endereco', 'numero', 'bairro', 'cidade', 'uf'].some(k => !endereco[k])
            || !/^[A-Z]{2}$/.test(endereco.uf)) {
            throw new Error('incompleto');
        }
        Object.assign(r.valores, endereco);
        r.consultado = endereco.cep;
    } catch (e) {
        if (sequencia === consultaEntrega) {
            r.documentoLiberado = false;
            r.origemCnpj = false;
            r.erro = tipo === 'cpf'
                ? 'Não foi possível consultar o nome deste CPF agora. Confira o número e tente novamente.'
                : e && e.message === 'incompleto'
                    ? 'O cadastro deste CNPJ não possui um endereço completo. Fale com seu atendimento.'
                    : 'Não foi possível consultar o CNPJ agora. Confira o número e tente novamente.';
        }
    } finally {
        if (sequencia === consultaEntrega) {
            r.buscando = false;
            reabrirMeusEnderecos();
        }
    }
}

function documentoDoRecebedorValido(valor) {
    const documento = String(valor || '').replace(/\D/g, '');
    if (!/^\d{11}(\d{3})?$/.test(documento) || /^(\d)\1+$/.test(documento)) return false;
    if (documento.length === 11) {
        for (let n = 9; n <= 10; n++) {
            let soma = 0;
            for (let i = 0; i < n; i++) soma += Number(documento[i]) * (n + 1 - i);
            const digito = (soma * 10 % 11) % 10;
            if (digito !== Number(documento[n])) return false;
        }
        return true;
    }
    const pesos = [
        [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
        [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    ];
    for (let etapa = 0; etapa < 2; etapa++) {
        let soma = 0;
        for (let i = 0; i < pesos[etapa].length; i++) soma += Number(documento[i]) * pesos[etapa][i];
        const resto = soma % 11;
        const digito = resto < 2 ? 0 : 11 - resto;
        if (digito !== Number(documento[12 + etapa])) return false;
    }
    return true;
}

async function buscarCepEntrega() {
    if (window.portalGravandoConfirmacao || !dadosDoFormularioEntrega().alterando
        || clienteState.pedidoFinalizado) return;
    const r = dadosDoFormularioEntrega();
    if (!r.documentoLiberado || r.origemCnpj) return;
    const cep = r.valores.cep.replace(/\D/g, '');
    const sequencia = ++consultaEntrega;
    r.consultado = '';
    r.erro = '';
    if (!/^\d{8}$/.test(cep)) {
        r.erro = 'Informe um CEP com 8 dígitos.';
        atualizarTelaDaEntrega();
        return;
    }
    r.buscando = true;
    atualizarTelaDaEntrega();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
        // Só o CEP é enviado ao serviço. Nome e documento permanecem no pedido.
        const resposta = await fetch('https://viacep.com.br/ws/' + cep + '/json/', { signal: controller.signal });
        if (!resposta.ok) throw new Error('consulta');
        const endereco = await resposta.json();
        if (sequencia !== consultaEntrega || !r.alterando) return;
        if (endereco.erro || String(endereco.cep || '').replace(/\D/g, '') !== cep
            || !endereco.localidade || !/^[A-Z]{2}$/.test(endereco.uf || '')) throw new Error('cep');
        Object.assign(r.valores, {
            cep, endereco: endereco.logradouro || '', bairro: endereco.bairro || '',
            cidade: endereco.localidade, uf: endereco.uf, numero: '', complemento: ''
        });
        r.consultado = cep;
    } catch (e) {
        if (sequencia === consultaEntrega) r.erro = 'Não foi possível localizar o CEP. Confira e tente novamente.';
    } finally {
        clearTimeout(timeout);
        if (sequencia === consultaEntrega) {
            r.buscando = false;
            atualizarTelaDaEntrega();
        }
    }
}

function formularioEnderecoEntrega() {
    const r = dadosDoFormularioEntrega();
    const v = r.valores;
    const rua = [v.endereco, v.numero].filter(Boolean).join(', ');
    const local = [v.bairro, [v.cidade, v.uf].filter(Boolean).join(' - ')].filter(Boolean).join(' · ');
    const icone = (nome, px, cor) => typeof iconeCliente === 'function' ? iconeCliente(nome, px, cor) : '';
    return '<div class="portal-cartao portal-entrega-resumo"><h2>Endereço de entrega</h2>'
        + '<div class="portal-entrega-bloco portal-entrega-recebedor">'
        + '<span class="portal-entrega-icone">' + icone('pessoa', 30, '#1d4ed8') + '</span>'
        + '<div><span class="portal-entrega-legenda">Recebedor</span>'
        + '<strong>' + escapeHtml(v.recebedor || 'Não informado') + '</strong>'
        + '<span>' + escapeHtml(documentoEmMascara(v.cpf_recebedor) || 'CPF ou CNPJ não informado') + '</span></div></div>'
        + '<div class="portal-entrega-bloco">'
        + '<span class="portal-entrega-icone">' + icone('pin', 30, '#15803d') + '</span>'
        + '<div><span class="portal-entrega-legenda">Destino</span>'
        + '<strong>' + escapeHtml(rua || 'Endereço não informado') + '</strong>'
        + (v.complemento ? '<span>' + escapeHtml(v.complemento) + '</span>' : '')
        + (local ? '<span>' + escapeHtml(local) + '</span>' : '')
        + '<span>CEP ' + escapeHtml(cepEmMascara(v.cep) || 'não informado') + '</span></div></div>'
        + (r.alterando ? '<div class="portal-aviso calmo">Endereço selecionado. Use o botão de confirmação para salvar no pedido.</div>' : '')
        + '</div>';
}

function enderecosCadastradosEntrega() {
    const enderecos = (window.portalDados && window.portalDados.enderecos_entrega) || [];
    return Array.isArray(enderecos) ? enderecos : [];
}

function cartaoEnderecoEntrega(endereco, rotulo, botao) {
    const linha = [endereco.endereco, endereco.numero].filter(Boolean).join(', ');
    const cidade = [endereco.bairro, endereco.cidade, endereco.uf].filter(Boolean).join(' · ');
    const recebedor = String(endereco.recebedor || '').trim();
    const documento = documentoEmMascara(endereco.cpf_recebedor || '');
    return '<div class="portal-endereco-opcao">'
        + '<span class="portal-endereco-tipo">' + escapeHtml(rotulo) + '</span>'
        + '<strong>' + escapeHtml(recebedor || 'Recebedor não informado') + '</strong>'
        + '<span>' + escapeHtml(documento || 'CPF ou CNPJ não informado') + '</span>'
        + '<span class="portal-endereco-linha">' + escapeHtml(linha || 'Endereço sem logradouro') + '</span>'
        + (endereco.complemento ? '<span>' + escapeHtml(endereco.complemento) + '</span>' : '')
        + (cidade ? '<span>' + escapeHtml(cidade) + '</span>' : '')
        + '<span>CEP ' + escapeHtml(cepEmMascara(endereco.cep || '') || 'não informado') + '</span>'
        + botao
        + '</div>';
}

function modalEnderecosEntrega() {
    const r = dadosDoFormularioEntrega();
    if (r.telaEnderecos === 'novo') return modalNovoEnderecoEntrega();
    const dados = window.portalDados || {};
    const atual = dados.endereco?.do_cadastro === false ? dados.endereco : null;
    const idAtual = atual && dados.endereco_entrega_id;
    const rotuloAtual = 'Endereço atual do pedido';
    const enderecos = enderecosCadastradosEntrega();
    const atualNaLista = idAtual && enderecos.some(endereco => endereco.id === idAtual);
    const botaoAtual = idAtual ? '<button type="button" class="portal-botao" '
        + 'onclick="confirmarEnderecoAtualEntrega()">Confirmar este endereço</button>' : '';
    const cartaoAtual = atual && !atualNaLista ? cartaoEnderecoEntrega(atual, rotuloAtual, botaoAtual) : '';
    const cartoes = enderecos.length ? enderecos.map((endereco, indice) => {
        const rotulo = idAtual && endereco.id === idAtual ? rotuloAtual : endereco.tipo_endereco || 'Endereço cadastrado';
        const botao = '<button type="button" class="portal-botao" '
            + 'onclick="selecionarEnderecoEntrega(' + indice + ')">Selecionar</button>';
        return cartaoEnderecoEntrega(endereco, rotulo, botao);
    }).join('') : '<p class="portal-vazio">Não há outro endereço cadastrado para este cliente.</p>';
    return '<dialog id="portal-modal-enderecos" class="portal-modal-enderecos">'
        + '<div class="portal-modal-cabecalho"><div><span class="portal-entrega-legenda">Entrega</span><h2>Alterar Endereço</h2></div>'
        + '<button type="button" class="portal-modal-fechar" aria-label="Fechar" onclick="fecharEnderecosEntrega()">×</button></div>'
        + '<div class="portal-lista-enderecos">' + cartaoAtual + cartoes + '</div>'
        + '<button type="button" class="portal-botao principal" onclick="informarOutroEnderecoEntrega()">Adicionar novo endereço</button>'
        + '</dialog>';
}

function campoNovoEndereco(campo, rotulo, opcoes = {}) {
    const r = dadosDoFormularioEntrega();
    const bloqueado = opcoes.bloqueado || r.buscando;
    return '<label class="portal-entrega-campo"><span>' + escapeHtml(rotulo) + '</span>'
        + '<input id="entrega-' + campo + '" class="portal-caixa-de-texto" type="text" '
        + (opcoes.maxlength ? 'maxlength="' + opcoes.maxlength + '" ' : '')
        + (opcoes.numerico ? 'inputmode="numeric" ' : '')
        + (opcoes.obrigatorio ? 'required aria-required="true" ' : '')
        + (bloqueado ? 'readonly ' : '')
        + 'value="' + escapeHtml(r.valores[campo]) + '" '
        + (bloqueado ? '' : 'oninput="editarCampoEntrega(\'' + campo + '\',this.value)"') + '></label>';
}

function modalNovoEnderecoEntrega() {
    const r = dadosDoFormularioEntrega();
    const tipo = tipoDoDocumentoEntrega(r.valores.cpf_recebedor);
    let etapaEndereco = '';
    if (r.documentoLiberado && tipo === 'cpf') {
        etapaEndereco = '<div class="portal-entrega-etapa"><h3>2. Recebedor e endereço</h3>'
            + '<p>O nome vem do cadastro do CPF. Informe o CEP para carregar o endereço.</p>'
            + campoNovoEndereco('recebedor', 'Nome do recebedor', { bloqueado: true, maxlength: 150 })
            + campoNovoEndereco('cep', 'CEP', { maxlength: 9, numerico: true })
            + '<button type="button" class="portal-botao" onclick="buscarCepEntrega()" '
            + (r.buscando ? 'disabled' : '') + '>' + (r.buscando ? 'Consultando CEP...' : 'Buscar endereço pelo CEP') + '</button>'
            + campoNovoEndereco('endereco', 'Endereço', { bloqueado: true, maxlength: 200 })
            + '<div class="portal-entrega-campos-duplos">'
            + campoNovoEndereco('numero', 'Número (ou S/N)', { maxlength: 20, obrigatorio: true })
            + campoNovoEndereco('complemento', 'Complemento (opcional)', { maxlength: 150 }) + '</div>'
            + campoNovoEndereco('bairro', 'Bairro', { bloqueado: true, maxlength: 100 })
            + '<div class="portal-entrega-campos-duplos">'
            + campoNovoEndereco('cidade', 'Cidade', { bloqueado: true })
            + campoNovoEndereco('uf', 'UF', { bloqueado: true }) + '</div></div>';
    } else if (r.documentoLiberado && tipo === 'cnpj' && r.buscando) {
        etapaEndereco = '<div class="portal-entrega-etapa"><p class="portal-aviso calmo">Consultando o endereço cadastrado para este CNPJ...</p></div>';
    } else if (r.documentoLiberado && tipo === 'cnpj' && r.consultado) {
        etapaEndereco = '<div class="portal-entrega-etapa"><h3>2. Endereço cadastrado no CNPJ</h3>'
            + '<p class="portal-aviso calmo">Este endereço veio do cadastro do CNPJ e não pode ser editado.</p>'
            + formularioEnderecoEntrega() + '</div>';
    }
    const podeUsar = r.documentoLiberado && !!r.consultado && !r.buscando;
    return '<dialog id="portal-modal-enderecos" class="portal-modal-enderecos">'
        + '<div class="portal-modal-cabecalho"><div><span class="portal-entrega-legenda">Alterar Endereço</span><h2>Novo endereço</h2></div>'
        + '<button type="button" class="portal-modal-fechar" aria-label="Fechar" onclick="fecharEnderecosEntrega()">×</button></div>'
        + '<div class="portal-entrega-etapa"><h3>1. CPF ou CNPJ</h3>'
        + campoNovoEndereco('cpf_recebedor', 'CPF ou CNPJ do recebedor', {
            maxlength: 18, numerico: true, bloqueado: r.documentoLiberado
        })
        + (!r.documentoLiberado ? '<button type="button" class="portal-botao principal" onclick="continuarDocumentoEntrega()" '
            + (r.buscando ? 'disabled' : '') + '>' + (r.buscando ? 'Consultando CNPJ...' : 'Continuar') + '</button>' : '')
        + '</div>' + etapaEndereco
        + (r.erro ? '<p role="alert" class="portal-aviso atencao">' + escapeHtml(r.erro) + '</p>' : '')
        + '<div class="portal-modal-acoes"><button type="button" class="portal-botao" onclick="voltarListaEnderecosEntrega()">Voltar</button>'
        + (podeUsar ? '<button type="button" class="portal-botao principal" onclick="usarNovoEnderecoEntrega()">Usar este endereço</button>' : '')
        + '</div></dialog>';
}

function abrirEnderecosEntrega() {
    const modal = document.getElementById('portal-modal-enderecos');
    if (modal && typeof modal.showModal === 'function') modal.showModal();
}

function fecharEnderecosEntrega() {
    const modal = document.getElementById('portal-modal-enderecos');
    if (modal && modal.open) modal.close();
}

async function liberarEdicaoEntrega() {
    if (window.portalGravandoConfirmacao || clienteState.pedidoFinalizado) return false;
    const r = dadosDoFormularioEntrega();
    if (r.alterando) return true;
    window.portalErroConfirmacao.entrega = false;
    if (window.portalConfirmacoes.entrega !== null) {
        await decidirDados('entrega', null);
        if (window.portalConfirmacoes.entrega !== null || window.portalErroConfirmacao.entrega) return false;
    }
    r.alterando = true;
    r.consultado = r.valores.cep.replace(/\D/g, '');
    r.erro = '';
    redesenharSecao('entrega');
    return true;
}

async function selecionarEnderecoEntrega(indice) {
    const escolhido = enderecosCadastradosEntrega()[indice];
    if (!escolhido || !confirmarMudancaDeCidadePaga(escolhido.cidade)
        || !(await liberarEdicaoEntrega()) || window.portalGravandoConfirmacao) return;
    const r = dadosDoFormularioEntrega();
    r.operacao = { acao: 'selecionar', endereco: escolhido };
    CAMPOS_ENTREGA.forEach(k => { r.valores[k] = String(escolhido[k] || ''); });
    r.consultado = r.valores.cep.replace(/\D/g, '');
    r.documentoLiberado = true;
    r.origemCnpj = r.valores.cpf_recebedor.replace(/\D/g, '').length === 14;
    r.telaEnderecos = 'lista';
    r.erro = '';
    fecharEnderecosEntrega();
    await decidirDados('entrega', true);
}

async function confirmarEnderecoAtualEntrega() {
    const dados = window.portalDados || {};
    if (dados.endereco?.do_cadastro !== false || !dados.endereco_entrega_id
        || window.portalGravandoConfirmacao || clienteState.pedidoFinalizado) return;
    const r = dadosDoFormularioEntrega();
    r.operacao = null;
    r.anterior = dados.endereco;
    CAMPOS_ENTREGA.forEach(campo => { r.valores[campo] = String(r.anterior[campo] ?? ''); });
    r.consultado = r.valores.cep.replace(/\D/g, '');
    r.erro = '';
    fecharEnderecosEntrega();
    await decidirDados('entrega', true);
}

async function informarOutroEnderecoEntrega() {
    if (!(await liberarEdicaoEntrega()) || window.portalGravandoConfirmacao) return;
    const r = dadosDoFormularioEntrega();
    CAMPOS_ENTREGA.forEach(k => { r.valores[k] = ''; });
    r.operacao = null;
    r.erroGravacao = '';
    r.consultado = '';
    r.documentoLiberado = false;
    r.origemCnpj = false;
    r.telaEnderecos = 'novo';
    r.erro = '';
    reabrirMeusEnderecos();
}

function voltarListaEnderecosEntrega() {
    const r = dadosDoFormularioEntrega();
    consultaEntrega++;
    r.buscando = false;
    r.erro = '';
    r.telaEnderecos = 'lista';
    reabrirMeusEnderecos();
}

async function usarNovoEnderecoEntrega() {
    if (window.portalGravandoConfirmacao || clienteState.pedidoFinalizado) return;
    const r = dadosDoFormularioEntrega();
    const valores = normalizarEnderecoEntrega(r.valores);
    if (!r.documentoLiberado || !r.consultado || r.buscando
        || !valores.recebedor || !documentoDoRecebedorValido(valores.cpf_recebedor)
        || !/^\d{8}$/.test(valores.cep)
        || ['endereco', 'numero', 'bairro', 'cidade', 'uf'].some(k => !valores[k])) {
        r.erro = 'Complete os dados obrigatórios antes de usar este endereço.';
        reabrirMeusEnderecos();
        return;
    }
    if (!confirmarMudancaDeCidadePaga(valores.cidade)) return;
    r.valores.cpf_recebedor = valores.cpf_recebedor;
    r.valores.cep = valores.cep;
    r.operacao = { acao: 'criar' };
    r.telaEnderecos = 'lista';
    r.erro = '';
    fecharEnderecosEntrega();
    await decidirDados('entrega', true);
}

function cartaoDeDecisaoEntrega() {
    const r = dadosDoFormularioEntrega();
    const confirmado = window.portalConfirmacoes.entrega === true;
    const gravando = window.portalGravandoConfirmacao;
    const icone = (nome, px, cor) => typeof iconeCliente === 'function' ? iconeCliente(nome, px, cor) : '';
    return '<div class="portal-cartao portal-decisao" data-pendente="' + (window.portalConfirmacoes.entrega == null) + '"><h2>Este endereço de entrega está correto?</h2>'
        + (confirmado ? '<div class="portal-aviso ok">' + icone('check', 16, '#22c55e') + ' Endereço confirmado.</div>' : '')
        + '<div class="portal-par-de-botoes">'
        + '<button type="button" class="portal-botao' + (confirmado ? ' principal' : '') + '" '
        + (gravando || confirmado ? 'disabled ' : '') + 'onclick="decidirDados(\'entrega\', true)">'
        + icone('check', 17) + (gravando === 'entrega' ? 'Salvando...' : confirmado ? 'Confirmado' : 'Confirmar entrega') + '</button>'
        + '<button type="button" class="portal-botao atencao" ' + (gravando ? 'disabled ' : '')
        + 'onclick="abrirEnderecosEntrega()">' + icone('pin', 17) + 'Alterar Endereço</button>'
        + (window.portalErroConfirmacao.entrega ? '<div class="portal-erro-confirmacao" role="alert">'
            + escapeHtml(r.erroGravacao || 'Não conseguimos salvar. Confira os dados e tente novamente.') + '</div>' : '') + '</div>'
        + '</div>' + modalEnderecosEntrega();
}

function camposDoEnderecoEntrega(endereco) {
    return Object.fromEntries(CAMPOS_ENTREGA.map(k => [k, endereco?.[k] ?? null]));
}

function normalizarEnderecoEntrega(endereco) {
    const valores = Object.fromEntries(CAMPOS_ENTREGA.map(k => [k, String(endereco[k] ?? '').trim()]));
    valores.cep = valores.cep.replace(/\D/g, '');
    valores.cpf_recebedor = valores.cpf_recebedor.replace(/\D/g, '');
    return valores;
}

function falhaAoPersistirEnderecoEntrega(r, mensagem) {
    r.erroGravacao = mensagem;
    throw new Error(mensagem);
}

async function persistirEnderecoEntrega() {
    const r = dadosDoFormularioEntrega();
    const dados = window.portalDados;
    const acao = r.operacao?.acao || 'confirmar';
    const selecionado = r.operacao?.endereco;
    const id = acao === 'criar' ? null : (selecionado ? selecionado.id : dados.endereco_entrega_id);
    const rascunho = normalizarEnderecoEntrega(r.valores);
    const endereco = acao === 'criar' ? rascunho : camposDoEnderecoEntrega(selecionado || r.anterior);
    const valores = acao === 'criar' ? rascunho : normalizarEnderecoEntrega(endereco);
    r.erroGravacao = '';
    if (acao === 'criar' && (r.buscando || !r.consultado || r.consultado !== valores.cep))
        falhaAoPersistirEnderecoEntrega(r, 'Digite o CEP e use Buscar endereço pelo CEP antes de confirmar.');
    if (!/^\d{8}$/.test(valores.cep))
        falhaAoPersistirEnderecoEntrega(r, 'Use Alterar Endereço para selecionar ou cadastrar um endereço com CEP válido.');
    if (!valores.recebedor || !documentoDoRecebedorValido(valores.cpf_recebedor))
        falhaAoPersistirEnderecoEntrega(r, 'Use Alterar Endereço para selecionar ou cadastrar um endereço com recebedor e CPF ou CNPJ válido.');
    if (['endereco', 'numero', 'bairro', 'cidade', 'uf'].some(k => !valores[k]))
        falhaAoPersistirEnderecoEntrega(r, 'Use Alterar Endereço para selecionar ou cadastrar um endereço completo.');
    if (acao === 'confirmar' && CAMPOS_ENTREGA.some(k => rascunho[k] !== valores[k]))
        falhaAoPersistirEnderecoEntrega(r, 'Use Alterar Endereço para selecionar ou salvar o endereço antes de confirmar.');
    const avisoEnderecosMudaram = 'Reabra o link para carregar os endereços atualizados.';
    if (acao !== 'criar' && !id) falhaAoPersistirEnderecoEntrega(r, avisoEnderecosMudaram);
    const { data, error } = await supabaseClient.rpc('link_cliente_definir_endereco_entrega', {
        p_numero: String(clienteState.numero), p_token: clienteState.token,
        p_acao: acao, p_endereco_id: id, p_endereco: endereco, p_anterior: r.anterior
    });
    if (error?.message === 'o endereço mudou; reabra o link antes de salvar'
        || error?.message === 'endereço indisponível para este pedido')
        falhaAoPersistirEnderecoEntrega(r, avisoEnderecosMudaram);
    const gravado = data?.endereco;
    const conferido = acao === 'criar' && gravado ? normalizarEnderecoEntrega(gravado) : gravado;
    if (error || !data || data.ok !== true || String(data.numero) !== String(clienteState.numero)
        || typeof data.endereco_id !== 'string' || !data.endereco_id || (id && data.endereco_id !== id)
        || !Array.isArray(data.enderecos_entrega) || !conferido
        || CAMPOS_ENTREGA.some(k => conferido[k] !== endereco[k]))
        falhaAoPersistirEnderecoEntrega(r, 'O banco não confirmou a gravação do endereço. Tente novamente.');
    dados.endereco = gravado;
    dados.endereco_entrega_id = data.endereco_id;
    dados.enderecos_entrega = data.enderecos_entrega;
    r.anterior = gravado;
    CAMPOS_ENTREGA.forEach(k => { r.valores[k] = String(gravado[k] ?? ''); });
    r.consultado = valores.cep;
    r.operacao = null;
    r.erro = '';
}

function concluirEdicaoEntrega() {
    dadosDoFormularioEntrega().alterando = false;
}

window.formularioEnderecoEntrega = formularioEnderecoEntrega;
window.persistirEnderecoEntrega = persistirEnderecoEntrega;
window.editarCampoEntrega = editarCampoEntrega;
window.buscarCepEntrega = buscarCepEntrega;
window.continuarDocumentoEntrega = continuarDocumentoEntrega;
window.documentoDoRecebedorValido = documentoDoRecebedorValido;
window.consultarDocumentoNoPortal = consultarDocumentoNoPortal;
window.cpfDaEntregaValido = documentoDoRecebedorValido;
window.cartaoDeDecisaoEntrega = cartaoDeDecisaoEntrega;
window.abrirEnderecosEntrega = abrirEnderecosEntrega;
window.fecharEnderecosEntrega = fecharEnderecosEntrega;
window.liberarEdicaoEntrega = liberarEdicaoEntrega;
window.selecionarEnderecoEntrega = selecionarEnderecoEntrega;
window.confirmarEnderecoAtualEntrega = confirmarEnderecoAtualEntrega;
window.informarOutroEnderecoEntrega = informarOutroEnderecoEntrega;
window.voltarListaEnderecosEntrega = voltarListaEnderecosEntrega;
window.usarNovoEnderecoEntrega = usarNovoEnderecoEntrega;
window.concluirEdicaoEntrega = concluirEdicaoEntrega;
window.pedidoPossuiCobrancaPaga = pedidoPossuiCobrancaPaga;
window.confirmarMudancaDeCidadePaga = confirmarMudancaDeCidadePaga;
