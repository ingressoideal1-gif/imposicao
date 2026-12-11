// Rascunho da entrega: sobrevive aos redesenhos e só vira dado do pedido após recibo.
let rascunhoEntrega = null;
let consultaEntrega = 0;
let freteEntregaEmAndamento = null;
const CAMPOS_ENTREGA = ['recebedor', 'cpf_recebedor', 'cep', 'endereco', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];
const AVISO_ENDERECO_COBRANCA = 'Este pedido já possui uma cobrança gerada. Fale com o seu vendedor.';
const AVISO_TROCA_BLOQUEADA = 'Este pedido não permite trocar o endereço pelo portal. Fale com o seu vendedor.';

function trocaEnderecoBloqueada(dados = window.portalDados || {}) {
    if (typeof dados.troca_endereco_bloqueada === 'boolean') return dados.troca_endereco_bloqueada;
    return Array.isArray(dados.pagamentos) && dados.pagamentos.some(cobranca => cobranca
        && (typeof cobrancaCancelada !== 'function' || !cobrancaCancelada(cobranca)));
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
    const r = dadosDoFormularioEntrega();
    if (!CAMPOS_ENTREGA.includes(campo) || window.portalGravandoConfirmacao
        || !r.alterando || r.preparandoTroca || clienteState.pedidoFinalizado) return;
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
    const r = dadosDoFormularioEntrega();
    if (window.portalGravandoConfirmacao || !r.alterando || r.preparandoTroca
        || clienteState.pedidoFinalizado || !r.documentoLiberado || r.origemCnpj) return;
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

function formularioEnderecoEntrega(mostrarRascunho = false) {
    const r = dadosDoFormularioEntrega();
    const emEdicao = r.telaEnderecos === 'novo';
    const v = emEdicao && !mostrarRascunho ? (r.anterior || {}) : r.valores;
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
        + (r.alterando && !emEdicao && !trocaEnderecoBloqueada()
            ? '<div class="portal-aviso calmo">Endereço selecionado. Use o botão de confirmação para salvar no pedido.</div>' : '')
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
    const dados = window.portalDados || {};
    const fretePendente = freteEntregaPendente(dados);
    const bloqueada = trocaEnderecoBloqueada(dados) || fretePendente;
    if (!bloqueada && r.telaEnderecos === 'novo') return modalNovoEnderecoEntrega();
    const atual = bloqueada || dados.endereco?.do_cadastro === false ? dados.endereco : null;
    const idAtual = atual && dados.endereco_entrega_id;
    const rotuloAtual = 'Endereço atual do pedido';
    const enderecos = bloqueada ? [] : enderecosCadastradosEntrega();
    const atualNaLista = idAtual && enderecos.some(endereco => endereco.id === idAtual);
    const botaoAtual = idAtual && !fretePendente ? '<button type="button" class="portal-botao" '
        + 'onclick="confirmarEnderecoAtualEntrega()">Confirmar este endereço</button>' : '';
    const cartaoAtual = atual && !atualNaLista ? cartaoEnderecoEntrega(atual, rotuloAtual, botaoAtual) : '';
    const cartoes = bloqueada ? '' : enderecos.length ? enderecos.map((endereco, indice) => {
        const rotulo = idAtual && endereco.id === idAtual ? rotuloAtual : endereco.tipo_endereco || 'Endereço cadastrado';
        const botao = '<button type="button" class="portal-botao" '
            + 'onclick="selecionarEnderecoEntrega(' + indice + ')">Selecionar</button>';
        return cartaoEnderecoEntrega(endereco, rotulo, botao);
    }).join('') : '<p class="portal-vazio">Não há outro endereço cadastrado para este cliente.</p>';
    return '<dialog id="portal-modal-enderecos" class="portal-modal-enderecos">'
        + '<div class="portal-modal-cabecalho"><div><span class="portal-entrega-legenda">Entrega</span><h2>'
        + (bloqueada ? 'Endereço atual' : 'Alterar Endereço') + '</h2></div>'
        + '<button type="button" class="portal-modal-fechar" aria-label="Fechar" onclick="fecharEnderecosEntrega()">×</button></div>'
        + '<div class="portal-lista-enderecos">' + cartaoAtual + cartoes + '</div>'
        + (bloqueada ? '' : '<button type="button" class="portal-botao principal" onclick="informarOutroEnderecoEntrega()">Adicionar novo endereço</button>')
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
            + formularioEnderecoEntrega(true) + '</div>';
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
    if (modal && typeof modal.showModal === 'function') {
        modal.oncancel = evento => {
            evento.preventDefault();
            fecharEnderecosEntrega();
        };
        modal.showModal();
    }
}

function fecharEnderecosEntrega() {
    const modal = document.getElementById('portal-modal-enderecos');
    if (modal && modal.open) modal.close();
    if (rascunhoEntrega?.telaEnderecos === 'novo') {
        consultaEntrega++;
        rascunhoEntrega = null;
        redesenharSecao('entrega');
    }
}

async function solicitarFreteImposition(funcao, pedido) {
    const { data, error } = await supabaseClient.functions.invoke(funcao, {
        method: 'POST', body: pedido
    });
    if (!error) return data;

    const resposta = error.context;
    if (resposta?.status === 401) return { ok: false, codigo: 'NAO_AUTORIZADO' };
    let falha;
    try {
        falha = await resposta?.json();
    } catch {
        // Respostas fora do contrato recebem a mensagem geral.
    }
    if (resposta?.status === 429) {
        return {
            ok: false, codigo: 'LIMITE',
            retry_after: resposta.headers?.get('Retry-After') || falha?.retry_after
        };
    }
    return falha?.ok === false ? falha : { ok: false, codigo: 'INDISPONIVEL' };
}

function mensagemCotacaoFrete(resposta) {
    const detalhe = typeof resposta?.erro === 'string' ? resposta.erro.trim() : '';
    switch (resposta?.codigo) {
        case 'DADOS_INVALIDOS':
            return detalhe || 'Não foi possível cotar com estes dados. Confira o CEP e tente novamente.';
        case 'NAO_ENCONTRADO':
            return 'Não encontramos o pedido para cotar. Reabra o Link do Cliente.';
        case 'SEM_PESO':
            return 'Este pedido ainda não tem peso para cotar o frete.';
        case 'RECUSADO':
            return detalhe || 'O CEP informado foi recusado. Confira o CEP antes de continuar.';
        case 'LIMITE': {
            const segundos = Number(resposta.retry_after);
            if (Number.isSafeInteger(segundos) && segundos > 0) {
                return 'Muitas consultas de frete. Aguarde '
                    + segundos + (segundos === 1 ? ' segundo' : ' segundos') + ' e tente novamente.';
            }
            return 'Muitas consultas de frete. Aguarde um pouco e tente novamente.';
        }
        case 'SEM_OPCOES':
            return 'Nenhuma opção disponível para este CEP.';
        default:
            return 'Não foi possível consultar o frete. Tente novamente em alguns minutos.';
    }
}

function opcaoRetiradaFrete(opcao) {
    return opcao.transportadora.trim().toLocaleLowerCase('pt-BR') === 'retira no balcão';
}

function confirmarPreviaFreteEntrega(pedido, contextoAtual, opcoesAtuais) {
    const dialogo = document.createElement('dialog');
    dialogo.className = 'portal-modal-previa-frete';
    dialogo.setAttribute('aria-labelledby', 'portal-previa-frete-titulo');
    dialogo.innerHTML = '<h2 id="portal-previa-frete-titulo">Prévia de frete para o novo CEP</h2>'
        + '<form method="dialog">'
        + '<div role="status" data-previa-opcoes>Consultando opções de frete…</div>'
        + '<div class="portal-modal-acoes">'
        + '<button type="submit" class="portal-botao" value="cancelar" autofocus>Cancelar</button>'
        + '<button type="submit" class="portal-botao principal" value="continuar" disabled>Continuar com este endereço</button>'
        + '</div></form>';
    const botaoContinuar = dialogo.querySelector('[value="continuar"]');
    const radioSelecionado = () => dialogo.querySelector('input[name="opcao-frete"]:checked:not(:disabled)');
    let opcoes = [];
    dialogo.addEventListener('change', () => { botaoContinuar.disabled = !radioSelecionado(); });
    const escolha = new Promise(resolve => {
        dialogo.addEventListener('close', () => {
            const indice = Number(radioSelecionado()?.value);
            const escolhida = dialogo.returnValue === 'continuar' && contextoAtual() ? opcoes[indice] : null;
            dialogo.remove();
            resolve(escolhida || null);
        }, { once: true });
    });
    document.body.appendChild(dialogo);
    dialogo.showModal();

    const consulta = Array.isArray(opcoesAtuais) ? Promise.resolve({ ok: true, opcoes: opcoesAtuais })
        : solicitarFreteImposition('cotacao-frete-vibe', pedido);
    void consulta.then(resultado => {
        if (!dialogo.open) return;
        if (!contextoAtual()) {
            dialogo.close();
            return;
        }
        const saida = dialogo.querySelector('[data-previa-opcoes]');
        if (resultado?.ok !== true) {
            saida.textContent = mensagemCotacaoFrete(resultado);
            return;
        }
        opcoes = Array.isArray(resultado.opcoes) ? resultado.opcoes.filter(opcao => opcao
            && typeof opcao.transportadora === 'string' && opcao.transportadora.trim()
            && typeof opcao.servico === 'string' && opcao.servico.trim()
            && typeof opcao.prazo === 'string' && Number.isFinite(opcao.valor) && opcao.valor >= 0) : [];
        const soRetirada = opcoes.every(opcaoRetiradaFrete);
        if (soRetirada) {
            saida.textContent = mensagemCotacaoFrete({ codigo: 'SEM_OPCOES' });
            return;
        }
        const naoCotaram = Array.isArray(resultado.nao_cotaram) ? resultado.nao_cotaram.filter(falha => falha
            && typeof falha.fonte === 'string' && falha.fonte.trim() && typeof falha.motivo === 'string') : [];
        saida.innerHTML = '<fieldset class="portal-previa-opcoes"><legend>Escolha uma opção de frete</legend>'
            + '<ul class="portal-lista-enderecos">'
            + opcoes.map((opcao, indice) => '<li><label class="portal-endereco-opcao portal-previa-opcao">'
                + '<input type="radio" name="opcao-frete" value="' + indice + '"'
                + (opcaoRetiradaFrete(opcao) ? ' disabled' : '') + '><span class="portal-previa-opcao-dados"><strong>'
                + escapeHtml(opcao.transportadora) + ' · ' + escapeHtml(opcao.servico)
                + '</strong><span>' + escapeHtml(emReal(opcao.valor)) + '</span>'
                + (opcao.prazo ? '<span>' + escapeHtml(opcao.prazo) + '</span>' : '')
                + (typeof opcao.observacao === 'string' && opcao.observacao.trim()
                    ? '<span>' + escapeHtml(opcao.observacao) + '</span>' : '')
                + (opcaoRetiradaFrete(opcao) ? '<span>Indisponível para esta troca de endereço.</span>' : '')
                + '</span></label></li>').join('')
            + '</ul></fieldset>'
            + (naoCotaram.length ? '<p>Sem cotação nesta consulta: ' + naoCotaram.map(falha =>
                escapeHtml(falha.fonte) + (falha.motivo ? ' (' + escapeHtml(falha.motivo) + ')' : '')).join('; ') + '.</p>' : '');
        if (document.activeElement === dialogo.querySelector('[value="cancelar"]')) {
            dialogo.querySelector('input[name="opcao-frete"]:not(:disabled)').focus({ preventScroll: true });
        }
    }).catch(() => {
        if (!dialogo.open) return;
        if (!contextoAtual()) return dialogo.close();
        dialogo.querySelector('[data-previa-opcoes]').textContent = mensagemCotacaoFrete();
    });
    return escolha;
}

async function prepararTrocaEnderecoEntrega(r, marcador) {
    window.portalErroConfirmacao.entrega = false;
    if (window.portalConfirmacoes.entrega !== null || marcador) {
        await decidirDados('entrega', null, marcador);
        if (r !== rascunhoEntrega || window.portalConfirmacoes.entrega !== null
            || window.portalErroConfirmacao.entrega) return false;
        const gravado = window.portalDados.freteEntregaPortal;
        if (marcador && (gravado?.cep !== marcador.cep || gravado.situacao !== 'pendente')) return false;
    }
    if (!r.alterando) r.consultado = r.valores.cep.replace(/\D/g, '');
    r.alterando = true;
    r.erro = '';
    redesenharSecao('entrega');
    return true;
}

async function liberarEdicaoEntrega(destino) {
    const r = dadosDoFormularioEntrega();
    if (trocaEnderecoBloqueada() || r.preparandoTroca || window.portalGravandoConfirmacao
        || clienteState.pedidoFinalizado || freteEntregaPendente()) return false;
    const dados = window.portalDados;
    const cep = String(destino?.cep || '').replace(/\D/g, '');
    const cepAtual = String(r.anterior?.cep || '').replace(/\D/g, '');
    const numero = String(clienteState.numero);
    const token = clienteState.token;
    const contextoAtual = () => dados === window.portalDados && r === rascunhoEntrega && !trocaEnderecoBloqueada(dados)
        && numero === String(clienteState.numero) && token === clienteState.token;
    r.preparandoTroca = true;
    try {
        const mudouCep = /^\d{8}$/.test(cep) && cep !== cepAtual;
        const opcaoFrete = mudouCep ? await confirmarPreviaFreteEntrega({ numero, token, cep }, contextoAtual) : null;
        if (mudouCep && !opcaoFrete) return false;
        if (!contextoAtual() || window.portalGravandoConfirmacao || clienteState.pedidoFinalizado) return false;
        const preparado = await prepararTrocaEnderecoEntrega(r, mudouCep ? { cep, situacao: 'pendente' } : undefined);
        return preparado ? { opcaoFrete } : false;
    } finally {
        r.preparandoTroca = false;
    }
}

async function selecionarEnderecoEntrega(indice) {
    const escolhido = enderecosCadastradosEntrega()[indice];
    if (!escolhido) return;
    const preparacao = await liberarEdicaoEntrega(escolhido);
    if (!preparacao || window.portalGravandoConfirmacao) return;
    const r = dadosDoFormularioEntrega();
    r.operacao = { acao: 'selecionar', endereco: escolhido, opcaoFrete: preparacao.opcaoFrete };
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
    if (!dados.endereco || !dados.endereco_entrega_id
        || window.portalGravandoConfirmacao || clienteState.pedidoFinalizado || freteEntregaPendente()) return;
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
    const r = dadosDoFormularioEntrega();
    if (trocaEnderecoBloqueada() || r.preparandoTroca || window.portalGravandoConfirmacao
        || clienteState.pedidoFinalizado || freteEntregaPendente()) return;
    r.alterando = true;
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
    consultaEntrega++;
    rascunhoEntrega = null;
    reabrirMeusEnderecos();
}

function registrarPendenciaFrete(pendencia) {
    freteEntregaEmAndamento = pendencia;
    const { numero, enderecoId, cep, etapa, opcao, recibo } = pendencia;
    try {
        window.sessionStorage?.setItem('portal-frete-entrega-' + numero,
            JSON.stringify({ numero, enderecoId, cep, etapa, opcao, recibo }));
    } catch {
        // A marca persistida no pedido permite recotar se o navegador não guardar a etapa.
    }
}

function lerPendenciaFrete(dados = window.portalDados) {
    const marcador = typeof estadoFreteEntregaPortal === 'function'
        ? estadoFreteEntregaPortal(dados) : dados?.freteEntregaPortal;
    const cep = String(dados?.endereco?.cep || '').replace(/\D/g, '');
    const enderecoId = dados?.endereco_entrega_id;
    if (marcador?.situacao !== 'pendente' || marcador.cep !== cep || !enderecoId) return null;
    const numero = String(dados.pedido?.numero || clienteState.numero);
    const pertence = possivel => possivel?.numero === numero
        && possivel.enderecoId === enderecoId && possivel.cep === cep;
    if (pertence(freteEntregaEmAndamento)) return freteEntregaEmAndamento;
    try {
        const salva = JSON.parse(window.sessionStorage?.getItem('portal-frete-entrega-' + numero) || 'null');
        if (pertence(salva) && ['aplicar', 'reescolher', 'reler', 'bloqueado'].includes(salva.etapa)) {
            freteEntregaEmAndamento = salva;
            return salva;
        }
    } catch {
        // Sem a etapa local, recota o endereço vigente sem gravá-lo novamente.
    }
    freteEntregaEmAndamento = { numero, enderecoId, cep, etapa: 'reescolher' };
    return freteEntregaEmAndamento;
}

function freteEntregaPendente(dados = window.portalDados) {
    return !!lerPendenciaFrete(dados);
}

function identidadeOpcaoFrete(opcao) {
    if (typeof opcao?.transportadora !== 'string' || !opcao.transportadora.trim()
        || typeof opcao.servico !== 'string' || !opcao.servico.trim() || opcaoRetiradaFrete(opcao)) return null;
    return { transportadora: opcao.transportadora, servico: opcao.servico };
}

async function retomarFreteEntrega() {
    const pendencia = lerPendenciaFrete();
    const r = dadosDoFormularioEntrega();
    if (!pendencia || pendencia.etapa === 'bloqueado' || (pendencia.etapa !== 'reler' && trocaEnderecoBloqueada())
        || r.preparandoTroca || window.portalGravandoConfirmacao || clienteState.pedidoFinalizado) return;
    if (pendencia.etapa === 'reescolher') {
        r.preparandoTroca = true;
        try {
            const contexto = () => lerPendenciaFrete() === pendencia && !trocaEnderecoBloqueada();
            const opcoesAtuais = pendencia.opcoes;
            pendencia.opcoes = undefined;
            const opcao = await confirmarPreviaFreteEntrega({
                numero: pendencia.numero, token: clienteState.token, cep: pendencia.cep
            }, contexto, opcoesAtuais);
            if (!opcao || !contexto()) return;
            Object.assign(pendencia, { opcao: identidadeOpcaoFrete(opcao), etapa: 'aplicar' });
            registrarPendenciaFrete(pendencia);
        } finally {
            r.preparandoTroca = false;
        }
    }
    await decidirDados('entrega', true);
}

function recusaAplicacaoFrete(r, pendencia, resposta) {
    const codigo = resposta?.codigo;
    if (codigo === 'BLOQUEADO') {
        window.portalDados.troca_endereco_bloqueada = true;
        pendencia.etapa = 'bloqueado';
        registrarPendenciaFrete(pendencia);
        falhaAoPersistirEnderecoEntrega(r, AVISO_TROCA_BLOQUEADA);
    }
    if (['CEP_DIVERGENTE', 'SEM_ENDERECO'].includes(codigo)) {
        pendencia.etapa = 'bloqueado';
        registrarPendenciaFrete(pendencia);
        falhaAoPersistirEnderecoEntrega(r, 'Não conseguimos validar o endereço salvo. Reabra o Link do Cliente ou fale com o seu vendedor.');
    }
    if (['OPCAO_INDISPONIVEL', 'VALOR_MUDOU', 'FRETE_MUDOU', 'INDISPONIVEL'].includes(codigo)) {
        pendencia.etapa = 'reescolher';
        pendencia.opcoes = Array.isArray(resposta.opcoes) && resposta.opcoes.length ? resposta.opcoes : undefined;
        registrarPendenciaFrete(pendencia);
        const mensagem = codigo === 'INDISPONIVEL' ? 'A aplicação do frete não foi confirmada. Consulte e escolha o frete novamente.'
            : codigo === 'VALOR_MUDOU' && Number.isFinite(resposta.valor)
                ? 'O valor do frete mudou para ' + emReal(resposta.valor) + '. Escolha novamente.'
                : 'As opções de frete mudaram. Escolha novamente para continuar.';
        falhaAoPersistirEnderecoEntrega(r, mensagem);
    }
    falhaAoPersistirEnderecoEntrega(r, mensagemCotacaoFrete(resposta));
}

async function concluirFreteDoEndereco(r, pendencia) {
    const dados = window.portalDados;
    if (pendencia.etapa === 'bloqueado' || (pendencia.etapa !== 'reler' && trocaEnderecoBloqueada()))
        falhaAoPersistirEnderecoEntrega(r, AVISO_TROCA_BLOQUEADA);
    if (pendencia.etapa === 'reescolher')
        falhaAoPersistirEnderecoEntrega(r, 'Escolha uma opção de frete para confirmar a entrega.');

    const { numero, cep, opcao, enderecoId } = pendencia;
    const token = clienteState.token;
    if (pendencia.etapa === 'aplicar') {
        const identidade = identidadeOpcaoFrete(opcao);
        if (!identidade) {
            pendencia.etapa = 'reescolher';
            registrarPendenciaFrete(pendencia);
            falhaAoPersistirEnderecoEntrega(r, 'Escolha uma opção de frete para confirmar a entrega.');
        }
        let resposta;
        try {
            resposta = await solicitarFreteImposition('aplicar-frete-vibe', {
                numero, token, cep, opcao: identidade
            });
        } catch {
            resposta = { ok: false, codigo: 'INDISPONIVEL' };
        }
        if (window.portalDados !== dados || lerPendenciaFrete() !== pendencia)
            falhaAoPersistirEnderecoEntrega(r, 'O endereço mudou. Reabra o Link do Cliente.');
        if (resposta?.ok !== true) recusaAplicacaoFrete(r, pendencia,
            resposta?.ok === false ? resposta : { ok: false, codigo: 'INDISPONIVEL' });
        const frete = resposta.frete;
        if (typeof resposta.cep === 'string' && /^\d{8}$/.test(resposta.cep) && resposta.cep !== cep)
            recusaAplicacaoFrete(r, pendencia, { ok: false, codigo: 'CEP_DIVERGENTE' });
        if (resposta.cep !== cep || String(resposta.pedido) !== numero || frete?.transportadora !== opcao?.transportadora
            || frete?.servico !== opcao?.servico || !Number.isFinite(frete?.valor) || frete.valor < 0
            || typeof frete.prazo !== 'string')
            recusaAplicacaoFrete(r, pendencia, { ok: false, codigo: 'INDISPONIVEL' });
        pendencia.recibo = { transportadora: frete.transportadora, servico: frete.servico, valor: frete.valor };
        pendencia.etapa = 'reler';
        registrarPendenciaFrete(pendencia);
    }

    let atual;
    try {
        const { data, error } = await supabaseClient.rpc('link_cliente_pedido', { p_numero: numero, p_token: token });
        if (!error) atual = data;
    } catch {
        // O frete já foi aplicado. A próxima tentativa consulta somente a leitura.
    }
    const recibo = pendencia.recibo;
    const rotuloNormalizado = valor => typeof valor === 'string'
        ? valor.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR') : '';
    const servicoPersistido = rotuloNormalizado(atual?.frete?.servico);
    const valoresConferem = recibo && atual?.pedido?.valor_frete != null && atual.pedido.valor_total != null
        && atual.frete?.valor != null && Number(atual.pedido.valor_frete) === recibo.valor
        && Number(atual.frete.valor) === recibo.valor && Number.isFinite(Number(atual.pedido.valor_total))
        && servicoPersistido && [recibo.transportadora, recibo.servico].map(rotuloNormalizado).includes(servicoPersistido);
    if (!valoresConferem || window.portalDados !== dados || lerPendenciaFrete() !== pendencia
        || atual.endereco_entrega_id !== enderecoId || String(atual.endereco?.cep || '').replace(/\D/g, '') !== cep
        || String(atual.pedido.numero) !== numero)
        falhaAoPersistirEnderecoEntrega(r, 'O frete foi aplicado. Atualize os dados do pedido antes de confirmar a entrega.');

    const { valor_frete, valor_total, frete_escolhido, modalidade_frete } = atual.pedido;
    Object.assign(dados.pedido, { valor_frete, valor_total, frete_escolhido, modalidade_frete });
    dados.frete = atual.frete;
    dados.freteAtualizadoPeloPortal = true;
    dados.freteEntregaAplicadoCep = cep;
    ['orcamento', 'pagamento'].forEach(redesenharSecao);
}

async function usarNovoEnderecoEntrega() {
    if (trocaEnderecoBloqueada() || window.portalGravandoConfirmacao || clienteState.pedidoFinalizado) return;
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
    const preparacao = await liberarEdicaoEntrega(valores);
    if (!preparacao) return;
    r.valores.cpf_recebedor = valores.cpf_recebedor;
    r.valores.cep = valores.cep;
    r.operacao = { acao: 'criar', opcaoFrete: preparacao.opcaoFrete };
    r.telaEnderecos = 'lista';
    r.erro = '';
    fecharEnderecosEntrega();
    await decidirDados('entrega', true);
}

function cartaoDeDecisaoEntrega() {
    const r = dadosDoFormularioEntrega();
    const pendencia = lerPendenciaFrete();
    const confirmado = window.portalConfirmacoes.entrega === true && !pendencia;
    const gravando = window.portalGravandoConfirmacao;
    const bloqueada = trocaEnderecoBloqueada();
    const edicaoBloqueada = bloqueada || pendencia;
    const bloqueioFrete = pendencia && (pendencia.etapa === 'bloqueado' || (bloqueada && pendencia.etapa !== 'reler'));
    const avisoBloqueio = pendencia?.etapa === 'bloqueado' || r.erroGravacao === AVISO_TROCA_BLOQUEADA
        ? AVISO_TROCA_BLOQUEADA : AVISO_ENDERECO_COBRANCA;
    const acao = pendencia ? 'retomarFreteEntrega()' : 'decidirDados(\'entrega\', true)';
    const rotulo = gravando === 'entrega' ? 'Salvando...' : confirmado ? 'Confirmado'
        : bloqueioFrete ? 'Frete pendente' : pendencia?.etapa === 'reler' ? 'Atualizar dados do frete'
            : pendencia?.etapa === 'reescolher' ? 'Escolher frete' : pendencia ? 'Tentar aplicar frete' : 'Confirmar entrega';
    const icone = (nome, px, cor) => typeof iconeCliente === 'function' ? iconeCliente(nome, px, cor) : '';
    return '<div class="portal-cartao portal-decisao" data-pendente="' + (window.portalConfirmacoes.entrega == null) + '"><h2>Este endereço de entrega está correto?</h2>'
        + (confirmado ? '<div class="portal-aviso ok">' + icone('check', 16, '#22c55e') + ' Endereço confirmado.</div>' : '')
        + '<div class="portal-par-de-botoes">'
        + '<button type="button" class="portal-botao' + (confirmado ? ' principal' : '') + '" '
        + (gravando || confirmado || bloqueioFrete ? 'disabled ' : '') + 'onclick="' + acao + '">'
        + icone('check', 17) + rotulo + '</button>'
        + '<button type="button" class="portal-botao' + (edicaoBloqueada ? '' : ' atencao') + '" ' + (gravando ? 'disabled ' : '')
        + 'onclick="abrirEnderecosEntrega()">' + icone('pin', 17)
        + (edicaoBloqueada ? 'Ver endereço atual' : 'Alterar Endereço') + '</button>'
        + (window.portalErroConfirmacao.entrega && (!bloqueada || r.erroGravacao !== avisoBloqueio)
            ? '<div class="portal-erro-confirmacao" role="alert">'
            + escapeHtml(r.erroGravacao || 'Não conseguimos salvar. Confira os dados e tente novamente.') + '</div>' : '') + '</div>'
        + (pendencia && !bloqueioFrete ? '<div class="portal-aviso calmo" role="status">Endereço salvo. Falta confirmar o frete.</div>' : '')
        + (bloqueada || pendencia?.etapa === 'bloqueado'
            ? '<div class="portal-aviso calmo" role="status">' + avisoBloqueio + '</div>' : '')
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
    const pendencia = lerPendenciaFrete(dados);
    if (pendencia) {
        await concluirFreteDoEndereco(r, pendencia);
        return;
    }
    const acao = r.operacao?.acao || 'confirmar';
    const opcaoFrete = r.operacao?.opcaoFrete;
    if (acao !== 'confirmar' && trocaEnderecoBloqueada(dados))
        falhaAoPersistirEnderecoEntrega(r, AVISO_ENDERECO_COBRANCA);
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
    if (error?.hint === 'ENTREGA_BLOQUEADA_COBRANCA' || error?.message === 'ENDERECO_COBRANCA_GERADA') {
        dados.troca_endereco_bloqueada = true;
        rascunhoEntrega = null;
        falhaAoPersistirEnderecoEntrega(dadosDoFormularioEntrega(),
            error.hint === 'ENTREGA_BLOQUEADA_COBRANCA' ? AVISO_TROCA_BLOQUEADA : AVISO_ENDERECO_COBRANCA);
    }
    if (error?.message === 'o endereço mudou; reabra o link antes de salvar'
        || error?.message === 'endereço indisponível para este pedido')
        falhaAoPersistirEnderecoEntrega(r, avisoEnderecosMudaram);
    if (error?.code === 'P0001' && typeof error.message === 'string' && error.message.trim())
        falhaAoPersistirEnderecoEntrega(r, error.message.trim());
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
    if (opcaoFrete) {
        const etapa = { numero: String(clienteState.numero), cep: valores.cep, enderecoId: data.endereco_id,
            etapa: 'aplicar', opcao: identidadeOpcaoFrete(opcaoFrete) };
        registrarPendenciaFrete(etapa);
        ['orcamento', 'pagamento'].forEach(redesenharSecao);
        await concluirFreteDoEndereco(r, etapa);
    }
}

function concluirEdicaoEntrega() {
    dadosDoFormularioEntrega().alterando = false;
    const dados = window.portalDados;
    if (dados?.freteEntregaPortal?.situacao !== 'aplicado') return;
    freteEntregaEmAndamento = null;
    try {
        window.sessionStorage?.removeItem('portal-frete-entrega-' + String(clienteState.numero));
    } catch {
        // O marcador aplicado no pedido desativa a recuperação local.
    }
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
