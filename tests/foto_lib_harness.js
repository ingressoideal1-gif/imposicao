// Testes da regra de casamento de fotos — a parte do Gerenciador de Fotos que
// decide a qual LINHA do banco cada arquivo do lote pertence.
//
// Roda em node, sem navegador: `node tests/foto_lib_harness.js`. Sai com codigo
// 1 se algum caso falhar, que e o que o Pester (CasamentoDeFotos.Tests.ps1) le.
//
// Por que testar isto com tanto cuidado: um casamento errado nao quebra nada —
// ele imprime a credencial da Ana com a foto do Bruno, e so o cliente descobre.

const path = require('path');
const lib = require(path.join(__dirname, '..', 'frontend', 'foto-lib.js'));

let falhas = 0;
let total = 0;

function ok(cond, nome, extra) {
    total++;
    if (cond) return;
    falhas++;
    console.error('FALHOU: ' + nome + (extra ? '\n         ' + JSON.stringify(extra) : ''));
}

function arq(nome) { return { nome: nome }; }

function casadaDe(r, nome) {
    return r.casadas.find(c => c.arquivo === nome) || null;
}

// ─── 1. Nome exato ────────────────────────────────────────────────────────────

(function nomeExato() {
    const linhas = [{ Nome: 'Ana', Foto: 'ana.jpg' }, { Nome: 'Bruno', Foto: 'bruno.jpg' }];
    const r = lib.casarFotos([arq('ana.jpg'), arq('bruno.jpg')], linhas, ['Foto']);
    ok(r.casadas.length === 2, 'nome exato casa as duas', r);
    ok(casadaDe(r, 'ana.jpg') && casadaDe(r, 'ana.jpg').linha === 0, 'ana vai para a linha 0', r.casadas);
    ok(r.sobrando.length === 0 && r.semFoto.length === 0, 'nao sobra nada', r);
})();

// ─── 2. Sem extensao ──────────────────────────────────────────────────────────

(function semExtensao() {
    const linhas = [{ Nome: 'Ana', Foto: 'ana' }];
    const r = lib.casarFotos([arq('ana.jpg')], linhas, ['Foto']);
    ok(r.casadas.length === 1, 'a coluna sem extensao ainda casa', r);
    ok(r.casadas[0].regra === 'sem-extensao', 'a regra usada e identificada', r.casadas);
})();

// ─── 3. Normalizado: acento, maiuscula, espaco, separador ─────────────────────

(function normalizado() {
    const linhas = [{ Nome: 'JOSÉ DA SILVA' }, { Nome: 'Márcia Souza' }];
    const r = lib.casarFotos([arq('jose_da_silva.JPG'), arq('marcia-souza.jpeg')], linhas, ['Nome']);
    ok(r.casadas.length === 2, 'acento, caixa e separador nao atrapalham', r);
})();

// ─── 4. So os digitos (o caso do CPF) ─────────────────────────────────────────

(function soDigitos() {
    const linhas = [{ CPF: '123.456.789-00' }, { CPF: '987.654.321-11' }];
    const r = lib.casarFotos([arq('CPF 12345678900.jpg'), arq('98765432111.png')], linhas, ['CPF']);
    ok(r.casadas.length === 2, 'CPF pontuado casa com o arquivo so de digitos', r);
    // "98765432111.png" ja cai na regra normalizada, porque tirar a pontuacao do
    // CPF da o mesmo texto. Quem so a regra dos digitos resolve e o arquivo com
    // palavra no nome: "CPF 12345678900.jpg".
    ok(casadaDe(r, 'CPF 12345678900.jpg').regra === 'digitos', 'o nome com palavra casa pelos digitos', r.casadas);
})();

// Numero curto nao pode virar chave: "1.jpg" casaria com meia planilha.
(function digitoCurtoNaoCasa() {
    const linhas = [{ Cod: 'A-1' }, { Cod: 'B-1' }];
    const r = lib.casarFotos([arq('1.jpg')], linhas, ['Cod']);
    ok(r.casadas.length === 0, 'um digito solto nao casa nada', r);
})();

// ─── 5. Ambiguidade: dois arquivos disputando a mesma linha ───────────────────

(function ambiguidade() {
    const linhas = [{ Nome: 'Ana Paula' }];
    const r = lib.casarFotos([arq('ana paula.jpg'), arq('ANA_PAULA.png')], linhas, ['Nome']);
    ok(r.casadas.length === 0, 'na duvida o sistema nao escolhe sozinho', r);
    ok(r.ambiguas.length === 1, 'a disputa vira uma pendencia', r);
    ok(r.ambiguas[0].candidatos.length === 2, 'os dois candidatos sao oferecidos', r.ambiguas);
})();

// Duas pessoas com o mesmo nome tambem e ambiguidade, do outro lado.
(function homonimos() {
    const linhas = [{ Nome: 'Ana' }, { Nome: 'Ana' }];
    const r = lib.casarFotos([arq('ana.jpg')], linhas, ['Nome']);
    ok(r.casadas.length === 0, 'homonimas nao recebem foto no chute', r);
    ok(r.ambiguas.length === 1, 'a homonimia vira pendencia', r);
})();

(function aceitarAmbiguasEmLote() {
    const duvidas = [
        { candidatos: [{ arquivo: 'ana.jpg' }], linhas: [0] },
        { candidatos: [{ arquivo: 'bruno.jpg' }], linhas: [1] },
        { candidatos: [{ arquivo: 'carla.jpg' }, { arquivo: 'carla-2.jpg' }], linhas: [2] },
        { candidatos: [{ arquivo: 'daniel.jpg' }], linhas: [3, 4] },
        { candidatos: [{ arquivo: 'ana.jpg' }], linhas: [5] }
    ];
    const unicas = lib.ambiguasUnicas(duvidas, [], {});
    ok(unicas.length === 1 && unicas[0].arquivo === 'bruno.jpg' && unicas[0].linha === 1,
        'lote aceita apenas o par unico sem disputa entre duvidas', unicas);
    ok(lib.ambiguasUnicas(duvidas, [{ arquivo: 'bruno.jpg', linha: 9 }], {}).length === 0,
        'lote nao substitui foto ja casada', duvidas);
    ok(lib.ambiguasUnicas(duvidas, [], { 'bruno.jpg|1': true }).length === 0,
        'lote respeita par desfeito pelo operador', duvidas);
})();

// ─── 6. Sobras dos dois lados ─────────────────────────────────────────────────

(function sobras() {
    const linhas = [{ Nome: 'Ana' }, { Nome: 'Bruno' }];
    const r = lib.casarFotos([arq('ana.jpg'), arq('zelia.jpg')], linhas, ['Nome']);
    ok(r.casadas.length === 1, 'casa quem da', r);
    ok(r.sobrando.length === 1 && r.sobrando[0].nome === 'zelia.jpg', 'a foto sem dono aparece', r);
    ok(r.semFoto.length === 1 && r.semFoto[0] === 1, 'a linha sem foto aparece pelo indice', r);
})();

// ─── 7. Aproximacao: melhor par unico pode ser associado ─────────────────────

(function sugestao() {
    const linhas = [{ Nome: 'Ana Cristina' }];
    const r = lib.casarFotos([arq('ana cristna.jpg')], linhas, ['Nome']);
    ok(r.casadas.length === 1, 'uma letra faltando casa automaticamente', r);
    ok(r.casadas[0]?.regra === 'aproximado', 'identifica a associacao aproximada', r);
    ok(r.casadas[0]?.coluna === 'Nome', 'identifica a coluna da associacao aproximada', r);
})();

(function aproximacaoComExtensao() {
    const r = lib.casarFotos([arq('ana cristna.jpg')], [{ Foto: 'Ana Cristina.jpeg' }], ['Foto']);
    ok(r.casadas.length === 1, 'compara nomes sem extensao nos dois lados', r);
})();

(function extensaoDuplicadaPedeConfirmacao() {
    [['Bruno.png.png', 'Bruno.png'], ['Bruno.png', 'Bruno.png.png'], ['ana cristina.jpg.jpg', 'ana cristina.jpg']].forEach(([arquivo, valor]) => {
        const r = lib.casarFotos([arq(arquivo)], [{ Foto: valor }], ['Foto']);
        ok(r.casadas.length === 0, 'extensao duplicada nao associa automaticamente: ' + arquivo, r);
        ok(r.ambiguas.length === 1 && r.ambiguas[0].linhas[0] === 0, 'extensao duplicada oferece a linha para confirmar', r);
    });
})();

(function empateAproximado() {
    const linhas = [{ Foto: 'mariana.jpg' }, { Foto: 'mariane.jpg' }];
    const r = lib.casarFotos([arq('mariani.jpg')], linhas, ['Foto']);
    ok(r.casadas.length === 0, 'empate entre pessoas exige conferencia', r);
    const disputa = lib.casarFotos([arq('mariani.jpg'), arq('mariano.jpg')], [linhas[0]], ['Foto']);
    ok(disputa.casadas.length === 0, 'empate entre fotos exige conferencia', disputa);
})();

(function melhorParIndependeDaOrdem() {
    const arquivos = [arq('ana cristna.jpg'), arq('ana cristin.jpg')];
    const linhas = [{ Foto: 'ana cristina.jpg' }, { Foto: 'ana cristino.jpg' }];
    const assinatura = r => r.casadas.map(c => c.arquivo + ':' + c.linha).sort();
    const a = lib.casarFotos(arquivos, linhas, ['Foto']);
    const b = lib.casarFotos(arquivos.slice().reverse(), linhas, ['Foto']);
    ok(JSON.stringify(assinatura(a)) === JSON.stringify(assinatura(b)), 'ordem do lote nao desempata', { a, b });
})();

(function limitesAproximados() {
    [['foto12345.jpg', 'foto12346.jpg'], ['12345.jpg', '12346.jpg'], ['ana.jpg', 'anu.jpg'], ['zelia.jpg', 'bruno.jpg']].forEach(([arquivo, valor]) => {
        const r = lib.casarFotos([arq(arquivo)], [{ Foto: valor }], ['Foto']);
        ok(r.casadas.length === 0, 'nao aproxima codigo diferente, nome curto ou distante: ' + arquivo, r);
    });
    const r = lib.casarFotos([arq('ana cristna.jpg')], [{ Foto: 'ana cristina.jpg', __ativo: false }], ['Foto']);
    ok(r.casadas.length === 0, 'aproximacao respeita linha inativa', r);
})();

// ─── 8. Varias colunas: a primeira que resolver vale ──────────────────────────

(function variasColunas() {
    const linhas = [{ Nome: 'Ana', CPF: '11122233344' }];
    const r = lib.casarFotos([arq('11122233344.jpg')], linhas, ['Foto', 'Nome', 'CPF']);
    ok(r.casadas.length === 1, 'casa pela coluna que resolver', r);
    ok(r.casadas[0].coluna === 'CPF', 'informa a coluna que gerou o casamento', r.casadas);

    const repetida = lib.casarFotos([arq('ana.jpg')], [{ Nome: 'ana.jpg', Apelido: 'ana.jpg' }], ['Nome', 'Apelido']);
    ok(repetida.casadas[0].coluna === 'Nome', 'se duas colunas casam, informa a primeira da ordem', repetida.casadas);
})();

// ─── 9. Linha desmarcada nao entra no lote ────────────────────────────────────

(function linhaDesmarcada() {
    const linhas = [{ Nome: 'Ana' }, { Nome: 'Bruno', __ativo: false }];
    const r = lib.casarFotos([arq('ana.jpg')], linhas, ['Nome']);
    ok(r.semFoto.length === 0, 'linha que nao imprime nao e cobrada de foto', r);
})();

// ─── 10. A geometria e a mesma do engine.py ───────────────────────────────────

(function geometria() {
    // Cobrir: uma foto 400x200 numa janela 25x32 tem de transbordar na largura
    // e encostar exatamente na altura.
    const g = lib.encaixeFoto(400, 200, 25, 32, 'cover', 0.5, 0.5, 1, 0);
    ok(Math.abs(g.h - 32) < 0.001, 'cobrir encosta na altura', g);
    ok(g.w > 32, 'cobrir transborda na largura', g);
    ok(g.y <= 0.001 && g.y >= -0.001, 'centrado na vertical', g);

    // Caber: a foto inteira dentro, sem corte.
    const c = lib.encaixeFoto(400, 200, 25, 32, 'contain', 0.5, 0.5, 1, 0);
    ok(Math.abs(c.w - 25) < 0.001, 'caber encosta na largura', c);
    ok(c.h < 32, 'caber deixa margem na altura', c);

    // O grude das bordas: cx no extremo nao pode abrir buraco na janela.
    const e = lib.encaixeFoto(400, 200, 25, 32, 'cover', 0.0, 0.5, 1, 0);
    ok(e.x <= 0.001, 'a borda esquerda nunca entra na janela', e);
    ok(e.x + e.w >= 25 - 0.001, 'a direita continua coberta', e);

    // Zoom aproxima proporcionalmente.
    const z = lib.encaixeFoto(400, 400, 25, 25, 'cover', 0.5, 0.5, 2, 0);
    ok(Math.abs(z.w - 50) < 0.001, 'zoom 2 dobra o desenho', z);

    // Rotacao de 90 troca os eixos antes de encaixar.
    const r90 = lib.encaixeFoto(400, 200, 25, 32, 'cover', 0.5, 0.5, 1, 90);
    ok(Math.abs(r90.w - 25) < 0.001, 'girada, a foto deitada encosta na largura', r90);
})();

// ─── 11. fotoDaLinha: __fotos manda, o valor cru serve de reserva ─────────────

(function origemDaFoto() {
    const el = { csv_column: 'Foto' };
    const comMeta = lib.fotoDaLinha(el, { Foto: 'ana.jpg', __fotos: { Foto: { url: 'https://x/ana.jpg', cx: 0.3 } } });
    ok(comMeta.url === 'https://x/ana.jpg', '__fotos manda', comMeta);
    ok(comMeta.cx === 0.3 && comMeta.zoom === 1, 'o padrao completa o que falta', comMeta);

    const cru = lib.fotoDaLinha(el, { Foto: 'C:/fotos/ana.jpg' });
    ok(cru.url === 'C:/fotos/ana.jpg', 'o valor cru da coluna serve', cru);

    ok(lib.fotoDaLinha(el, { Foto: '' }) === null, 'linha vazia devolve null');
    ok(lib.fotoDaLinha(el, { Foto: '', __fotos: { Foto: { url: '' } } }) === null, '__fotos vazio nao vale');

    // O caso que quebrou uma tiragem: a celula tinha "JAQUE ROSSI.jpeg", um nome
    // de arquivo digitado (ou vindo da planilha do cliente) que nao aponta para
    // lugar nenhum. A tela dava a linha por resolvida e o motor estourava no meio
    // da imposicao. Nome solto = linha SEM foto, nas duas pontas.
    ok(lib.fotoDaLinha(el, { Foto: 'JAQUE ROSSI.jpeg' }) === null, 'nome solto nao e foto');
})();

// ─── 11b. origemDeFoto: gemea de _origem_de_foto no engine.py ────────────────

(function origemUtilizavel() {
    const nao = ['', '   ', 'ana', 'JAQUE ROSSI.jpeg', 'foto_01.png', '"IMG_4471.JPG"'];
    nao.forEach(v => ok(lib.origemDeFoto(v) === '', 'nao e origem: ' + JSON.stringify(v)));

    const sim = [
        'https://x.co/a/ana.jpg', 'HTTP://x.co/ana.jpg', 'data:image/jpeg;base64,AAA',
        'blob:http://localhost/abc', '/fotos/ana.jpg', 'C:\\fotos\\ana.jpg',
        'c:/fotos/ana.jpg', '\\\\servidor\\fotos\\ana.jpg', 'fotos/ana.jpg',
    ];
    sim.forEach(v => ok(lib.origemDeFoto(v) !== '', 'e origem: ' + v));

    ok(lib.origemDeFoto('  https://x/a.jpg  ') === 'https://x/a.jpg', 'apara o espaco em volta');
})();

// ─── 12. dpi na janela ────────────────────────────────────────────────────────

(function dpi() {
    // 300 px numa janela de 25,4 mm (uma polegada) = 300 dpi.
    const d = lib.dpiNaJanela(300, 300, 25.4, 25.4, 'cover', 1);
    ok(Math.abs(d - 300) <= 1, 'uma polegada com 300 px da 300 dpi', d);
    const d2 = lib.dpiNaJanela(300, 300, 25.4, 25.4, 'cover', 2);
    ok(Math.abs(d2 - 150) <= 1, 'zoom 2 corta a resolucao pela metade', d2);
})();

// ─── 13. Foto que nao carrega nao pode travar a tela ──────────────────────────
//
// O caso real: a coluna do banco ja tem os NOMES dos arquivos, mas as fotos
// ainda nao foram carregadas. Cada nome vira uma imagem que falha, e o ouvinte
// que repinta a tela chamava fotoImagem de novo — acrescentando um ouvinte ao
// Set DURANTE o forEach do proprio Set. O forEach visita o que e inserido
// enquanto ele roda: o laco se alimenta sozinho e a aba congela.

function comImagemFalhando(fn) {
    const antes = globalThis.Image;
    globalThis.Image = function () { };
    Object.defineProperty(globalThis.Image.prototype, 'src', {
        set: function () {
            const self = this;
            // Erro assincrono, como no navegador: da tempo de o ouvinte se
            // registrar antes da falha chegar.
            Promise.resolve().then(function () { if (self.onerror) self.onerror(); });
        },
        configurable: true
    });
    return Promise.resolve().then(fn).finally(function () { globalThis.Image = antes; });
}

const assincronos = [];

assincronos.push(comImagemFalhando(function () {
    let repintadas = 0;
    const url = 'foto_001.jpg';

    function repintar() {
        repintadas++;
        if (repintadas > 200) return;         // rede de seguranca do proprio teste
        lib.fotoImagem(url, repintar);        // e o que a tela faz ao redesenhar
    }

    lib.fotoImagem(url, repintar);
    // Duas voltas de microtarefa: a falha e a reacao a ela.
    return Promise.resolve().then(function () { }).then(function () {
        ok(repintadas <= 1, 'foto que falha repinta a tela no maximo uma vez', { repintadas });
        ok(lib.fotoImagem(url, repintar) === null, 'foto que falhou continua sem imagem');
        ok(repintadas <= 1, 'pedir de novo uma foto que falhou nao repinta mais', { repintadas });
    });
}));

// ─── 14. Um lote inteiro chegando repinta a tela UMA vez ──────────────────────
//
// Sem isto, 300 fotos que carregam viram 300 redesenhos inteiros da tela — o
// que, num canvas de verdade, e a aba travada por varios segundos. Medido: 300
// fotos produziam 303 redesenhos.

function comImagemQueCarrega(fn) {
    const antes = globalThis.Image;
    globalThis.Image = function () { };
    Object.defineProperty(globalThis.Image.prototype, 'src', {
        set: function () {
            const self = this;
            Promise.resolve().then(function () { if (self.onload) self.onload(); });
        },
        configurable: true
    });
    return Promise.resolve().then(fn).finally(function () { globalThis.Image = antes; });
}

assincronos.push(comImagemQueCarrega(function () {
    let repintadas = 0;
    const repintar = lib.repintor('teste-lote', function () { repintadas++; });
    for (let i = 0; i < 40; i++) {
        lib.fotoImagem('https://exemplo/lote/' + i + '.jpg', repintar);
    }
    return new Promise(function (res) { setTimeout(res, 80); }).then(function () {
        ok(repintadas === 1, '40 fotos chegando repintam a tela uma vez so', { repintadas });
    });
}));

assincronos.push(comImagemQueCarrega(function () {
    // Janelas diferentes (editor e previa) sao repintores diferentes: cada uma
    // repinta a si mesma, uma vez.
    let a = 0, b = 0;
    const rA = lib.repintor('janela-a', function () { a++; });
    const rB = lib.repintor('janela-b', function () { b++; });
    for (let i = 0; i < 10; i++) {
        lib.fotoImagem('https://exemplo/duas/' + i + '.jpg', rA);
        lib.fotoImagem('https://exemplo/duas/' + i + '.jpg', rB);
    }
    return new Promise(function (res) { setTimeout(res, 80); }).then(function () {
        ok(a === 1 && b === 1, 'cada janela repinta uma vez', { a, b });
    });
}));

// ─── 15. So tenta carregar o que o navegador consegue buscar ──────────────────

(function carregavel() {
    ok(lib.urlCarregavel('https://exemplo/a.jpg'), 'https e carregavel');
    ok(lib.urlCarregavel('data:image/png;base64,AAA'), 'data: e carregavel');
    ok(lib.urlCarregavel('blob:http://x/abc'), 'blob: e carregavel');
    ok(lib.urlCarregavel('/fotos/a.jpg'), 'caminho absoluto do site e carregavel');
    ok(!lib.urlCarregavel('ana.jpg'), 'nome de arquivo solto NAO e carregavel pelo navegador');
    ok(!lib.urlCarregavel('C:\\fotos\\ana.jpg'), 'caminho do Windows nao e carregavel pelo navegador');
    ok(!lib.urlCarregavel(''), 'vazio nao e carregavel');
})();

// ─── 16. A conta da reamostragem: o dpi e linear no tamanho do pixel ──────────
//
// Interpolar para 200 e queimar para 300 usam a MESMA conta: multiplicar as
// dimensoes por (dpi alvo / dpi atual). Se dpiNaJanela deixar de ser linear,
// o Gerenciador passa a entregar dpi errado nas duas operacoes.

(function reamostragem() {
    const JW = 25, JH = 32;

    // Interpolar para cima: foto fraca (120 dpi) chega exata em 200.
    const fraca = { w: 200, h: 280 };
    const dpiFraca = lib.dpiNaJanela(fraca.w, fraca.h, JW, JH, 'cover', 1);
    const kSobe = 200 / dpiFraca;
    const dpiDepois = lib.dpiNaJanela(Math.round(fraca.w * kSobe), Math.round(fraca.h * kSobe), JW, JH, 'cover', 1);
    ok(Math.abs(dpiDepois - 200) <= 2, 'interpolar leva a foto fraca a 200 dpi', { dpiFraca, dpiDepois });

    // Queimar para baixo: foto gorda (>350) cai exata em 300.
    const gorda = { w: 2000, h: 2600 };
    const dpiGorda = lib.dpiNaJanela(gorda.w, gorda.h, JW, JH, 'cover', 1);
    ok(dpiGorda > 350, 'a foto de teste esta mesmo acima do teto', dpiGorda);
    const kDesce = 300 / dpiGorda;
    const dpiEnxuta = lib.dpiNaJanela(Math.round(gorda.w * kDesce), Math.round(gorda.h * kDesce), JW, JH, 'cover', 1);
    ok(Math.abs(dpiEnxuta - 300) <= 2, 'a queima leva a foto gorda a 300 dpi', dpiEnxuta);

    // O zoom entra na conta: com zoom 2, o mesmo arquivo rende metade do dpi,
    // entao o fator para chegar a 200 e o dobro.
    const dpiZoom = lib.dpiNaJanela(fraca.w, fraca.h, JW, JH, 'cover', 2);
    ok(Math.abs(dpiZoom * 2 - dpiFraca) <= 2, 'zoom 2 corta o dpi pela metade', { dpiFraca, dpiZoom });
    const kZoom = 200 / dpiZoom;
    const dpiZoomDepois = lib.dpiNaJanela(Math.round(fraca.w * kZoom), Math.round(fraca.h * kZoom), JW, JH, 'cover', 2);
    ok(Math.abs(dpiZoomDepois - 200) <= 2, 'interpolar respeita o zoom do enquadramento', dpiZoomDepois);

    // Dentro do corredor 200-350 nao ha o que fazer: o fator seria ~1.
    // A janela de 25 mm tem ~1 polegada de largura, entao o corredor pede
    // aproximadamente 200 a 350 px de largura util.
    const boa = { w: 260, h: 340 };
    const dpiBoa = lib.dpiNaJanela(boa.w, boa.h, JW, JH, 'cover', 1);
    ok(dpiBoa >= 200 && dpiBoa <= 350, 'foto no corredor bom fica como esta', dpiBoa);
})();

assincronos.push(Promise.resolve().then(async function codificacaoDeFotos() {
    for (const caso of [
        { alfa: 255, tipo: 'image/jpeg', rotulo: 'opaca' },
        { alfa: 0, tipo: 'image/png', rotulo: 'transparente' },
        { alfa: 128, tipo: 'image/png', rotulo: 'semitransparente' }
    ]) {
        const canvas = {
            width: 2,
            height: 1,
            getContext: () => ({
                getImageData: () => ({
                    data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, caso.alfa])
                })
            }),
            toBlob: (callback, tipo) => callback({ type: tipo })
        };
        const blob = await lib.codificarFotoCanvas(canvas);
        ok(blob.type === caso.tipo, 'codifica foto ' + caso.rotulo + ' no formato certo', blob);
    }
}));

Promise.all(assincronos).then(function () {
    console.log((total - falhas) + '/' + total + ' casos passaram');
    process.exit(falhas ? 1 : 0);
});
