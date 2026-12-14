// Execute com node tests/documentacao_harness.js. Somente leituras locais.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const { resolve, posix } = require('node:path');

const root = resolve(__dirname, '..');
function inventory(...args) {
    return execFileSync('git', ['ls-files', '-z', ...args], { cwd: root, encoding: 'utf8' })
        .split('\0').filter(Boolean);
}

// Os caminhos Git usam / e preservam a caixa inclusive no Windows.
const args = process.argv.slice(2);
const trackedOnly = args.length === 1 && args[0] === '--somente-versionados';
assert.ok(!args.length || trackedOnly, 'Uso: node tests/documentacao_harness.js [--somente-versionados]');
const local = inventory('--others', '--exclude-standard', '--', 'docs/', 'tests/documentacao_harness.js');
if (trackedOnly) console.log('Consulta apenas dos caminhos versionados. Arquivos locais excluídos da análise:', local.length);
const files = new Set([...inventory(), ...(trackedOnly ? [] : local)].filter(p => existsSync(resolve(root, p))));
const dirs = new Set();
for (const file of files) {
    for (let parent = posix.dirname(file); parent !== '.'; parent = posix.dirname(parent)) {
        dirs.add(parent + '/');
    }
}
const docs = [...files].filter(p => p.startsWith('docs/'));
const index = 'docs/README.md';
const guides = docs.filter(p => /^docs\/\d\d-[^/]+\/README\.md$/.test(p));
const pages = docs.filter(p => p.endsWith('.md'));
const errors = [];

function targets(file, text) {
    const result = new Set();
    // Exemplos de Markdown nos planos de implementação não são links de navegação.
    const prose = text.replace(/^ *(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\1[ \t]*\r?$/gm, '');
    for (const match of prose.matchAll(/\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g)) {
        const raw = (match[1] || match[2]).split(/[?#]/)[0];
        if (!raw || /^(https?:|mailto:)/i.test(raw)) continue;
        const relative = decodeURIComponent(raw);
        const path = posix.join(posix.dirname(file), relative);
        if (relative.includes('\\') || /^([a-z]+:|\/)/i.test(relative) || (!files.has(path) && !dirs.has(path))) {
            errors.push(file + ' → ' + raw + ' (destino ausente ou caminho inválido)');
        } else {
            result.add(path);
        }
    }
    return result;
}

const edges = new Map(['README.md', 'AGENTS.md', ...pages].map(p => [p, targets(p, readFileSync(resolve(root, p), 'utf8'))]));
function requireLink(from, to) {
    if (!edges.get(from)?.has(to)) errors.push(from + ' precisa apontar para ' + to);
}
requireLink('README.md', index);
requireLink('AGENTS.md', index);
for (const guide of guides) {
    requireLink(index, guide);
    requireLink(guide, index);
}

// Uma ilha de páginas ligadas apenas entre si também é um erro.
function reachable(graph, start) {
    const seen = new Set([start]);
    for (const file of seen) {
        for (const next of graph.get(file) || []) if (next.startsWith('docs/')) seen.add(next);
    }
    return seen;
}
const found = reachable(edges, index);
for (const p of docs) {
    if (!found.has(p)) errors.push('Sem caminho a partir do índice: ' + p);
}

// Consumidores que abrem arquivos pelo nome, fora dos links Markdown.
for (const p of [
    'GUIA_AGENTE.md', 'CHANGELOG.md', 'docs/controle_acesso.md', 'docs/qr_ideal.md',
    'docs/idempotencia-portal-v1-vetores.json', 'docs/ENTREGA_SEGURA.md', 'docs/PUBLICAR.md',
    'docs/transicao-newprod-piloto-oficial.md', 'docs/newprod-producao-e-piloto.md',
    'docs/REGRAS_BANCO.md', 'docs/status_da_arte_para_o_erp.md', 'docs/STATUS_PROJETO.md',
    'docs/editor_de_arte.md', 'docs/editor_de_csv.md', 'docs/lista_de_numeracoes.md',
    'docs/modelos_somados.md', 'docs/aproveitamento_de_folha.md',
    'docs/superpowers/plans/2026-08-27-peca-e-banco-etapa-1.md',
    'docs/superpowers/specs/2026-08-11-editor-csv-design.md',
    'docs/superpowers/specs/2026-08-16-migrar-render-para-supabase-design.md',
    'docs/superpowers/specs/2026-08-17-somar-modelos-aproveitando-a-folha-design.md',
    'docs/superpowers/specs/2026-08-18-aproveitamento-de-folha-entre-pedidos-design.md',
    'docs/superpowers/specs/2026-08-22-acoes-em-lote-no-pedido-design.md',
    'docs/superpowers/plans/2026-08-09-publicacao-segura.md',
    'docs/superpowers/specs/2026-08-09-publicacao-segura-design.md',
]) {
    if (!files.has(p)) errors.push('Caminho usado pelas ferramentas ausente: ' + p);
}
assert.equal(errors.length, 0, errors.join('\n'));
console.log('Documentação verificada:', guides.length, 'guias,', pages.length, 'páginas e',
    docs.length - pages.length, 'anexos acessíveis a partir do índice.');
