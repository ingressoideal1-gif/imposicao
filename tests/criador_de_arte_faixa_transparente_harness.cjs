const assert = require('node:assert/strict');
const fs = require('node:fs');
const PDFLib = require('../frontend/pdf-lib.min.js');

async function exportarPdf() {
    const { face, png } = JSON.parse(fs.readFileSync(0, 'utf8'));
    const amostra = 'data:image/png;base64,' + png;
    const edicao = { objects: [{ type: 'rect' }] };
    const url = 'https://synthetic.invalid/arte.pdf';
    const window = { PDFLib };
    const avisos = [];
    let pdf, modelo;
    const contexto = {
        window, Blob, Uint8Array, AbortController, setTimeout, clearTimeout, atob, console,
        document: { addEventListener() {}, getElementById() { return null; } },
        localStorage: { setItem() {} },
        toast: (mensagem, tipo) => avisos.push({ mensagem, tipo }),
        uploadToStorage: async (blob, nome, pasta) => {
            assert.match(nome, new RegExp('^arte_criada_' + face + '_'));
            assert.equal(pasta, 'artes');
            assert.equal(blob.type, 'application/pdf');
            pdf = await blob.arrayBuffer();
            return url;
        },
        fetch: async (endereco, opcoes) => {
            assert.equal(endereco, url);
            assert.equal(opcoes.cache, 'no-store');
            return { ok: true, arrayBuffer: async () => pdf };
        },
        saveAmostraToDB: async (id, osId, dados) => {
            assert.equal(osId, 'teste');
            assert.equal(id, 1);
            modelo = dados;
            return { confirmado: true, modelo };
        },
    };

    // O editor e a PDF-Lib precisam compartilhar os construtores de Array e Uint8Array.
    const iniciarEditor = new Function(...Object.keys(contexto), fs.readFileSync('frontend/criador-arte.js', 'utf8'));
    iniciarEditor(...Object.values(contexto));
    Object.assign(window.editorState, {
        activeItem: { id: 1 },
        activeItemIdx: 0,
        osId: 'teste',
        currentFace: face,
        format: { width_mm: 245, height_mm: 20 },
        fabricCanvas: {
            toJSON: () => edicao,
            toDataURL: ({ format, multiplier }) => {
                assert.equal(format, 'png');
                assert.equal(multiplier, 2);
                return amostra;
            },
        },
    });
    await window.salvarArteDoEditor();

    assert.equal(avisos.at(-1)?.tipo, 'success', JSON.stringify(avisos));
    const prefixo = face === 'verso' ? 'verso_' : '';
    assert.equal(modelo[prefixo + 'arte_url'], url);
    assert.equal(modelo[prefixo + 'amostra_arte_base64'], amostra);
    assert.equal(modelo[prefixo + 'arte_json'], JSON.stringify(edicao));
    assert.equal(modelo[(prefixo ? '' : 'verso_') + 'arte_url'], undefined);
    process.stdout.write(Buffer.from(pdf));
}

exportarPdf().catch(erro => {
    console.error(erro);
    process.exitCode = 1;
});
