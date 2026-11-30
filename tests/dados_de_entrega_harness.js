// Exercita a caixa interna com respostas sintéticas de pedidos_artes.
// Roda em Node com `node tests/dados_de_entrega_harness.js`.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'script.js'), 'utf8');
const TITULO = 'Observações registradas de entrega e faturamento';
const ATRIBUICAO = 'solicitação no Link do Cliente';
const ENTREGA = 'Informar outro recebedor';
const FATURAMENTO = 'Informar outro cadastro fiscal';
const CONFIRMACOES = { selo: 'CORRIGIR', entrega: false, faturamento: true, finalizado: false };

let falhas = 0;
let total = 0;

function ok(cond, nome, extra) {
    total++;
    if (cond) return;
    falhas++;
    console.error('FALHOU: ' + nome + (extra !== undefined ? '\n         ' + JSON.stringify(extra) : ''));
}

function extrairFuncao(assinatura) {
    const inicio = SCRIPT.indexOf(`\n${assinatura}(`);
    const fim = SCRIPT.indexOf('\n}', inicio);
    if (inicio < 0 || fim < 0) throw new Error(`Não encontrei ${assinatura} em script.js`);
    return SCRIPT.slice(inicio, fim + 2);
}

const FUNCAO = extrairFuncao('async function loadDadosEntregaInterno');

function conferirTituloInicial() {
    const render = extrairFuncao('function renderAmostrasOSItens');
    const inicio = render.indexOf('if (isInternal && !window.IDGEN_CONTEXTO) {', render.indexOf('let entregaCardHtml'));
    const fim = render.indexOf('entregaCardHtml +=', inicio);
    if (inicio < 0 || fim < 0) throw new Error('Não encontrei a preparação do alerta de conferência');
    const contexto = vm.createContext({ isInternal: true, window: {} });
    vm.runInContext(`function alertaInicial(entregaStatus) {
        ${render.slice(inicio, fim)}
        return { titleLabel, initialDisplay };
        }
    }`, contexto);
    for (const status of ['CORRIGIR', 'ALTERADO']) {
        const alerta = contexto.alertaInicial(status);
        ok(alerta.titleLabel.includes('Dados de entrega e faturamento pendentes de conferência'),
            `${status} começa com título neutro`, alerta.titleLabel);
        ok(alerta.initialDisplay === 'block', `${status} continua abrindo o alerta`);
    }
}

function conferirOrigemDasObservacoes() {
    // Mensagens financeiras do chat do parceiro já foram atribuídas ao cliente.
    ok(/from\('pedidos_artes'\)/.test(FUNCAO), 'busca observações na tabela própria');
    ok(!/from\('propostas_chat'\)/.test(FUNCAO), 'a caixa não consulta o chat do parceiro');
    ok(!/m\.length > 5/.test(SCRIPT), 'mantém removido o filtro genérico do chat');

    const gravacaoLegada = extrairFuncao('async function clienteSolicitarCorrecaoEntregaDados');
    ok(/obsObj\['correcao_entrega_faturamento'\]/.test(gravacaoLegada), 'o fluxo legado guarda o texto na chave própria');
    ok(/atualizarPedidoArteConfirmado\(numInt,\s*\{\s*entrega_dados: 'CORRIGIR'/.test(gravacaoLegada),
        'o fluxo legado confirma a gravação do status CORRIGIR');
}

async function renderizarObservacoes(entrega_dados, observacoes, error = null) {
    const destino = { innerHTML: '' };
    const contexto = vm.createContext({
        console: { error() {} },
        document: {
            getElementById: id => id === 'solicitacao-cliente-texto-os900001' ? destino : null
        },
        requisitarPropostas: async () => ({}),
        supabaseClient: {
            from(tabela) {
                ok(tabela === 'pedidos_artes', 'consulta a tabela das observações');
                return {
                    select() { return this; },
                    eq(coluna, numero) {
                        ok(coluna === 'id_int' && numero === 900001, 'filtra o pedido aberto');
                        return this;
                    },
                    async maybeSingle() { return { data: { entrega_dados, observacoes }, error }; }
                };
            }
        }
    });
    vm.runInContext(`${extrairFuncao('function escapeHtml')}\n${FUNCAO}`, contexto);
    await contexto.loadDadosEntregaInterno('os900001', '900001');
    return destino.innerHTML.trim();
}

async function conferirObservacoes() {
    const casosSemObservacao = [
        ['CORRIGIR interno', 'CORRIGIR', {}],
        ['ALTERADO interno', 'ALTERADO', {}],
        ['JSON inválido', 'CORRIGIR', '{'],
        ['placeholder automático', 'CORRIGIR', { correcao_entrega: '(sem detalhes)', confirmacoes_portal: CONFIRMACOES }],
        ['observação técnica', 'CORRIGIR', { correcao_entrega: 'Motivo Técnico' }],
        ['erro de leitura', 'CORRIGIR', { correcao_entrega: ENTREGA }, new Error('Leitura indisponível')]
    ];
    for (const [nome, ...dados] of casosSemObservacao) {
        const html = await renderizarObservacoes(...dados);
        ok(html === '', `${nome} deixa a área de observações vazia`, html);
    }

    const semEvidencia = await renderizarObservacoes('CORRIGIR', JSON.stringify({
        correcao_entrega: 'Usar <b>portão</b> & campainha', correcao_faturamento: FATURAMENTO
    }));
    ok(semEvidencia.includes(TITULO) && !semEvidencia.includes(ATRIBUICAO),
        'observações por aba sem confirmação usam seção neutra', semEvidencia);
    ok(semEvidencia.includes('ENTREGA: Usar &lt;b&gt;portão&lt;/b&gt; &amp; campainha')
        && !semEvidencia.includes('<b>portão</b>') && semEvidencia.includes(`FATURAMENTO: ${FATURAMENTO}`),
        'rotula as abas e escapa o texto gravado', semEvidencia);

    const legado = await renderizarObservacoes('CORRIGIR', { correcao_entrega_faturamento: 'Observação histórica do cadastro' });
    ok(legado.includes(TITULO) && legado.includes('Observação histórica do cadastro') && !legado.includes(ATRIBUICAO),
        'mantém a observação legada com apresentação neutra', legado);

    const confirmada = await renderizarObservacoes('CORRIGIR', {
        correcao_entrega: ENTREGA, correcao_faturamento: FATURAMENTO, confirmacoes_portal: CONFIRMACOES
    });
    ok(confirmada.includes(`ENTREGA (${ATRIBUICAO}): ${ENTREGA}`)
        && confirmada.includes(`FATURAMENTO: ${FATURAMENTO}`) && !confirmada.includes(`FATURAMENTO (${ATRIBUICAO})`),
        'atribui a solicitação somente à aba marcada com falso no Link do Cliente', confirmada);

    const finalizadaSemTexto = await renderizarObservacoes('CORRIGIR', {
        confirmacoes_portal: { selo: 'CORRIGIR', entrega: true, faturamento: false, finalizado: true }
    });
    ok(finalizadaSemTexto.includes(`FATURAMENTO (${ATRIBUICAO}): Sem detalhes informados.`),
        'finalização registrada identifica a aba quando falta o texto', finalizadaSemTexto);

    const casosComDivergencia = [
        ['CORRIGIR', { ...CONFIRMACOES, selo: 'APROVADO' }],
        ['ALTERADO', CONFIRMACOES],
        ['APROVADO', CONFIRMACOES]
    ];
    for (const [status, confirmacoes_portal] of casosComDivergencia) {
        const html = await renderizarObservacoes(status, { correcao_entrega: ENTREGA, confirmacoes_portal });
        ok(html.includes(TITULO) && html.includes(`ENTREGA: ${ENTREGA}`) && !html.includes(ATRIBUICAO),
            `selo divergente em ${status} mantém a observação com rótulo neutro`, html);
    }
}

async function verificar() {
    conferirOrigemDasObservacoes();
    conferirTituloInicial();
    await conferirObservacoes();
    if (falhas) {
        console.error(`\n${falhas} de ${total} verificações falharam.`);
        process.exitCode = 1;
        return;
    }
    console.log(`OK: ${total} verificações passaram.`);
}

verificar().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
