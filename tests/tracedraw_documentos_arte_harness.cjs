// node tests/tracedraw_documentos_arte_harness.cjs CAMINHO_PGLITE
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(process.argv[2]);

const migration = fs.readFileSync(path.join(__dirname, '..', 'sql', 'tracedraw_documentos_arte_20261211.sql'), 'utf8');
const legacy = fs.readFileSync(path.join(__dirname, '..', 'sql', 'tracedraw_atualizacao_direta.sql'), 'utf8');
const transicoes = fs.readFileSync(path.join(__dirname, '..', 'sql', 'arte_transicao_concorrente.sql'), 'utf8');
const operator = '10000000-0000-4000-8000-000000000001';
const uuid = (id) => `20000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const sha = 'a'.repeat(64);
const models = (order, product, ids) => ids.map(id => ({ id: String(id), pedido: String(order), produto: String(product) }));

async function main() {
    const db = new PGlite();
    try {
        await db.exec(`
            CREATE ROLE anon;
            CREATE ROLE authenticated;
            CREATE ROLE service_role;
            CREATE SCHEMA auth;
            CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
              SELECT nullif(current_setting('test.operator', true), '')::uuid
            $$;
            CREATE TABLE public.produtos_proposta (id bigint PRIMARY KEY, id_int integer, id_produto bigint,
              arte_url text, amostra_arte_base64 text);
            CREATE TABLE public.pedidos_modelos (
              id bigint PRIMARY KEY, id_int integer, id_produto_proposta_origem bigint, modo_pdf boolean,
              status_arte text DEFAULT 'PENDENTE', status_impressao text, status_producao text,
              quantidade integer DEFAULT 1, arte_url text, verso_arte_url text,
              amostra_arte_base64 text, verso_amostra_arte_base64 text, observacao_arte text
            );
            CREATE TABLE public.imposition_tracedraw_revisoes (
              operacao uuid PRIMARY KEY, pedido integer, modelo bigint, autor uuid,
              manifesto jsonb, publicado jsonb, criado_em timestamptz DEFAULT clock_timestamp(), restauracao_de uuid
            );
            CREATE TABLE public.imposition_tracedraw_backups (
              id uuid PRIMARY KEY, pedido integer, modelo bigint, documento text, metadata jsonb,
              sha256 text, publicado_em timestamptz, criado_em timestamptz DEFAULT clock_timestamp(),
              estado text DEFAULT 'staged', caminho text
            );
            CREATE TABLE public.imposition_ponte_drive_objetos (drive_id text PRIMARY KEY, registro jsonb,
              criado_em timestamptz DEFAULT clock_timestamp());
            CREATE TABLE public.imposition_ponte_drive_documentos (native_id text PRIMARY KEY, native_metadata jsonb);
            CREATE FUNCTION public.imposition_tracedraw_estado(p_pedido integer,p_modelo bigint)
            RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
            DECLARE m public.pedidos_modelos; r public.imposition_tracedraw_revisoes;
            BEGIN
              IF auth.uid() IS DISTINCT FROM '${operator}'::uuid THEN
                RAISE EXCEPTION 'Sem permissão' USING ERRCODE = '42501';
              END IF;
              SELECT * INTO m FROM public.pedidos_modelos WHERE id_int=p_pedido AND id=p_modelo;
              IF NOT FOUND THEN RAISE EXCEPTION 'Modelo não encontrado'; END IF;
              SELECT * INTO r FROM public.imposition_tracedraw_revisoes WHERE pedido=p_pedido AND modelo=p_modelo
                AND restauracao_de IS NULL AND publicado->>'arte_url' IS NOT DISTINCT FROM m.arte_url
                AND publicado->>'verso_arte_url' IS NOT DISTINCT FROM m.verso_arte_url
                ORDER BY criado_em DESC, operacao DESC LIMIT 1;
              IF NOT FOUND THEN RETURN jsonb_build_object('art_origin',NULL,'restorable',false); END IF;
              RETURN jsonb_build_object('art_origin','tracedraw','operation',r.operacao,'operacao',r.operacao,'manifesto',r.manifesto);
            END $$;
            CREATE FUNCTION public.imposition_tracedraw_publicar(
              p_operacao uuid,p_pedido integer,p_modelo bigint,p_base jsonb,p_arquivos jsonb,p_manifesto jsonb,p_restaurar uuid DEFAULT NULL
            ) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
            DECLARE r public.imposition_tracedraw_revisoes; repetida boolean; m public.pedidos_modelos; produto jsonb;
            BEGIN
              SELECT * INTO r FROM public.imposition_tracedraw_revisoes WHERE operacao=p_operacao;
              repetida := FOUND;
              IF repetida THEN
                IF r.pedido<>p_pedido OR r.modelo<>p_modelo OR r.autor<>auth.uid()
                   OR r.manifesto IS DISTINCT FROM p_manifesto OR r.publicado IS DISTINCT FROM p_arquivos
                THEN RAISE EXCEPTION 'Operação reaproveitada com outro conteúdo'; END IF;
              ELSE
                IF p_arquivos->>'arte_url' = 'fixture:falha' THEN RAISE EXCEPTION 'Falha simulada'; END IF;
                SELECT * INTO m FROM public.pedidos_modelos WHERE id=p_modelo AND id_int=p_pedido;
                IF m.id_produto_proposta_origem IS NOT NULL THEN
                  SELECT to_jsonb(p) INTO STRICT produto FROM public.produtos_proposta p
                    WHERE p.id=m.id_produto_proposta_origem AND p.id_int=p_pedido;
                END IF;
                UPDATE public.pedidos_modelos alvo SET arte_url=p_arquivos->>'arte_url',
                  verso_arte_url=p_arquivos->>'verso_arte_url', amostra_arte_base64=p_arquivos->>'amostra_arte_base64',
                  verso_amostra_arte_base64=p_arquivos->>'verso_amostra_arte_base64'
                 WHERE id=p_modelo AND id_int=p_pedido AND to_jsonb(alvo)=p_base;
                IF NOT FOUND THEN RAISE EXCEPTION 'Base divergente'; END IF;
                IF m.id_produto_proposta_origem IS NOT NULL THEN
                  UPDATE public.produtos_proposta SET arte_url=p_arquivos->>'arte_url',
                    amostra_arte_base64=p_arquivos->>'amostra_arte_base64' WHERE id=m.id_produto_proposta_origem AND id_int=p_pedido;
                END IF;
                INSERT INTO public.imposition_tracedraw_revisoes(operacao,pedido,modelo,autor,manifesto,publicado)
                  VALUES(p_operacao,p_pedido,p_modelo,auth.uid(),p_manifesto,p_arquivos);
              END IF;
              RETURN jsonb_build_object('operacao',p_operacao,'modelo',p_modelo,'pedido',p_pedido,'arquivos',p_arquivos,'repetida',repetida);
            END $$;
            CREATE FUNCTION public.imposition_tracedraw_publicar_documento(p_pedido integer,p_esperados jsonb,p_itens jsonb)
            RETURNS jsonb LANGUAGE plpgsql AS $$
            BEGIN
              RETURN (SELECT jsonb_agg(public.imposition_tracedraw_publicar((i->>'p_operacao')::uuid,p_pedido,
                (i->>'p_modelo')::bigint,i->'p_base',i->'p_arquivos',i->'p_manifesto')) FROM jsonb_array_elements(p_itens) AS i);
            END $$;
            GRANT EXECUTE ON FUNCTION public.imposition_tracedraw_publicar(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid) TO authenticated;
            INSERT INTO public.produtos_proposta(id,id_int,id_produto) VALUES (100,1,10),(101,1,10),(102,1,10),(103,1,20),
              (200,2,30),(201,2,30),(202,2,30),(300,3,40),(301,3,40),(400,4,50),(401,4,50),
              (500,5,60),(501,5,60),(600,6,70),(601,6,70),(700,7,80),(701,7,80);
            INSERT INTO public.pedidos_modelos(id,id_int,id_produto_proposta_origem,modo_pdf) VALUES
              (11,1,100,false),(12,1,101,false),(14,1,103,true),(21,2,200,false),(22,2,201,false),
              (23,2,202,false),(31,3,300,false),(32,3,301,false),(41,4,400,false),(42,4,401,false),
              (51,5,500,false),(52,5,501,false),(61,6,600,false),(62,6,601,false),(71,7,700,false),(72,7,701,false);
        `);
        const travaModelo = transicoes.match(/CREATE FUNCTION public\.arte_transicao_travar\([\s\S]*?FOR EACH ROW EXECUTE FUNCTION public\.arte_transicao_travar\(\);/)?.[0];
        assert.ok(travaModelo, 'não foi possível localizar a trava da Arte');
        await db.exec('CREATE TABLE public.test_ordem_travas (ordem bigint GENERATED ALWAYS AS IDENTITY, pedido integer)');
        await db.exec(travaModelo.replace('PERFORM pg_advisory_xact_lock(251112, n);',
            'INSERT INTO public.test_ordem_travas(pedido) VALUES(n); PERFORM pg_advisory_xact_lock(251112, n);'));
        await db.exec(legacy);
        await db.exec(migration);
        const resolver = async (order, model, reserve = false) => (
            await db.query('SELECT public.imposition_tracedraw_documento_resolver($1,$2,$3) AS result', [order, model, reserve])
        ).rows[0].result;
        const group = (documento, modelos, exige_v2 = false, escopo = 'produto', habilitado = true) =>
            ({ documento, modelos, exige_v2, escopo, habilitado });
        const pedidoHabilitado = async pedido => (await db.query(
            'SELECT public.imposition_tracedraw_pedido_habilitado($1) AS habilitado', [pedido]
        )).rows[0].habilitado;
        const state = async (order, ids) => (await db.query(
            `SELECT *, public.imposition_tracedraw_estado(m.id_int,m.id)->>'operation' AS _arte_operacao
              FROM public.pedidos_modelos m WHERE id_int=$1 AND id=ANY($2::bigint[]) ORDER BY id`, [order, ids]
        )).rows;
        const publish = async (order, model, document, expected, parts) => (await db.query(
            'SELECT public.imposition_tracedraw_atualizar_documento_v2($1,$2,$3,$4::jsonb,$5::jsonb) AS result',
            [order, model, document, JSON.stringify(expected), JSON.stringify(parts)]
        )).rows[0].result;
        const job = async (id, order, anchor, document, metadata, published = false, hash = sha) => db.query(
            `INSERT INTO public.imposition_tracedraw_backups(id,pedido,modelo,documento,metadata,sha256,publicado_em,caminho)
             VALUES ($1,$2,$3,$4,$5,$6,CASE WHEN $7::boolean THEN clock_timestamp() END,$8)`, [uuid(id), order, anchor, document,
                { models: metadata, editor: document.endsWith('-coreldraw') ? 'coreldraw' : 'tracedraw' }, hash, published,
                `${order}/${uuid(id)}/${hash}.${document.endsWith('-coreldraw') ? 'deferred-cdr' : 'tdraw'}`]
        );
        const parts = (order, ids, jobId) => ids.map(id => ({
            p_operacao: uuid(1000 + id), p_pedido: order, p_modelo: id,
            p_arquivos: { arte_url: `fixture:pdf-${id}`, amostra_arte_base64: `fixture:png-${id}`, verso_arte_url: null, verso_amostra_arte_base64: null },
            p_manifesto: { native_sha256: sha, backup_job_id: uuid(jobId), editor: 'coreldraw' }, p_restaurar: null,
        }));
        const history = async (order, model, id, manifesto, publicado = {}) => db.query(
            'INSERT INTO public.imposition_tracedraw_revisoes(operacao,pedido,modelo,autor,manifesto,publicado) VALUES ($1,$2,$3,$4,$5,$6)',
            [uuid(id), order, model, operator, manifesto, publicado]
        );

        await assert.rejects(resolver(1, 11, true), /Sem permissão/);
        await assert.rejects(pedidoHabilitado(1), /permissão/);
        await db.query("SELECT set_config('test.operator',$1,false)", [operator]);
        const acl = (await db.query(`SELECT
          has_function_privilege('anon','public.imposition_tracedraw_documento_resolver(integer,bigint,boolean)','EXECUTE') AS anon,
          has_function_privilege('authenticated','public.imposition_tracedraw_publicar_interno(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid)','EXECUTE') AS interno,
          has_function_privilege('authenticated','public.imposition_tracedraw_publicar_sem_espelho(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid)','EXECUTE') AS sem_espelho,
          has_function_privilege('anon','public.imposition_tracedraw_pedido_habilitado(integer)','EXECUTE') AS anexo_anon,
          has_table_privilege('authenticated','public.imposition_tracedraw_ativacao','SELECT,INSERT,UPDATE,DELETE') AS configurar,
          has_table_privilege('authenticated','public.imposition_tracedraw_avulsos','SELECT,INSERT,UPDATE,DELETE') AS avulsos,
          has_table_privilege('authenticated','public.imposition_tracedraw_escopos','SELECT') AS leitura,
          has_table_privilege('authenticated','public.imposition_tracedraw_escopos','INSERT,UPDATE,DELETE') AS escrita,
          relrowsecurity AS rls FROM pg_class WHERE oid='public.imposition_tracedraw_escopos'::regclass
        `)).rows[0];
        assert.deepEqual(acl, { anon: false, interno: false, sem_espelho: false, anexo_anon: false,
            configurar: false, avulsos: false, leitura: false, escrita: false, rls: true });
        const gatilhos = (await db.query(`SELECT tgrelid::regclass::text AS tabela FROM pg_trigger
          WHERE NOT tgisinternal AND tgfoid='public.arte_transicao_travar()'::regprocedure ORDER BY 1`)).rows;
        assert.deepEqual(gatilhos, [{ tabela: 'pedidos_modelos' }, { tabela: 'produtos_proposta' }, { tabela: 'produtos_proposta' }]);
        await db.transaction(async tx => {
            const travas = async () => (await tx.query('SELECT pedido FROM public.test_ordem_travas ORDER BY ordem')).rows;
            await tx.exec("UPDATE public.produtos_proposta SET arte_url='fixture:espelho' WHERE id=103");
            await tx.exec('UPDATE public.produtos_proposta SET id_produto=id_produto WHERE id=103');
            assert.deepEqual(await travas(), [], 'espelho e gravação sem mudança não usam a trava');
            await tx.exec('UPDATE public.produtos_proposta SET id_int=8 WHERE id=103');
            assert.deepEqual(await travas(), [{ pedido: 1 }, { pedido: 8 }]);
            await tx.exec('UPDATE public.produtos_proposta SET id_int=1, arte_url=NULL WHERE id=103');
        });
        assert.equal(await pedidoHabilitado(1), false);
        await assert.rejects(pedidoHabilitado(999), /sem modelos/);
        assert.deepEqual(await resolver(1, 11, true), group('produto-10', [11, 12], false, 'produto', false));
        assert.equal((await db.query('SELECT count(*) FROM public.imposition_tracedraw_escopos')).rows[0].count, 0);
        await assert.rejects(publish(1, 11, 'produto-10', await state(1, [11,12]), parts(1, [11,12], 100)), /não habilitados/);
        await db.exec('INSERT INTO public.imposition_tracedraw_ativacao VALUES (1,true),(2,true),(3,true),(4,true),(5,true),(6,true),(7,true),(25363,true)');
        assert.equal(await pedidoHabilitado(1), true);
        assert.deepEqual(await resolver(1, 11), group('produto-10', [11, 12]));
        assert.equal((await db.query('SELECT count(*) FROM public.imposition_tracedraw_escopos')).rows[0].count, 0);
        assert.deepEqual(await resolver(1, 11, true), group('produto-10', [11, 12]));
        assert.deepEqual(await resolver(1, 14, true), group('modelo-14', [14], false, 'modelo'));
        await db.exec("INSERT INTO public.pedidos_modelos(id,id_int,id_produto_proposta_origem,modo_pdf) VALUES (13,1,102,false)");
        assert.deepEqual(await resolver(1, 13), group('modelo-13', [13], true, 'modelo'));
        assert.equal((await db.query('SELECT count(*) FROM public.imposition_tracedraw_avulsos')).rows[0].count, 0);
        assert.deepEqual(await resolver(1, 13, true), group('modelo-13', [13], true, 'modelo'));
        const primeiraAbertura = (await db.query('SELECT * FROM public.imposition_tracedraw_avulsos WHERE pedido=1')).rows;
        assert.equal(primeiraAbertura.length, 1);
        assert.deepEqual(await resolver(1, 13, true), group('modelo-13', [13], true, 'modelo'));
        assert.deepEqual((await db.query('SELECT * FROM public.imposition_tracedraw_avulsos WHERE pedido=1')).rows, primeiraAbertura);
        assert.deepEqual(await resolver(1, 12, true), group('produto-10', [11, 12], true));
        await assert.rejects(resolver(2, 11), /Modelo não encontrado/);
        await assert.rejects(db.query(`SELECT public.imposition_tracedraw_publicar($1,1,13,'{}','{}','{}')`, [uuid(99)]), /Atualize a Ponte/);
        await assert.rejects(db.query(`SELECT public.imposition_tracedraw_publicar($1,1,11,'{}','{}','{}')`, [uuid(99)]), /Atualize a Ponte/);
        await assert.rejects(db.query('SELECT public.imposition_tracedraw_atualizar_documento(1,$1::jsonb,$2::jsonb)',
            [JSON.stringify(await state(1, [11,12,13])), JSON.stringify(parts(1, [11,12,13], 99))]), /Atualize a Ponte/);

        // O novo cartão não tem publicação própria. A revisão de um irmão comprova o mapa anterior.
        await job(200, 2, 21, 'produto-30-coreldraw', models(2, 30, [21, 22]), true);
        await history(2, 21, 201, { backup_job_id: uuid(200), native_sha256: sha });
        await job(202, 2, 21, 'produto-30-coreldraw', models(2, 30, [21, 22, 23]));
        await history(2, 21, 203, { backup_job_id: uuid(202), native_sha256: sha });
        assert.deepEqual(await resolver(2, 23), group('modelo-23', [23], true, 'modelo'));
        assert.deepEqual(await resolver(2, 22, true), group('produto-30', [21, 22], true));
        await db.exec('DELETE FROM public.pedidos_modelos WHERE id=21');
        assert.deepEqual(await resolver(2, 22), group('produto-30', [22], true));

        await db.query('INSERT INTO public.imposition_ponte_drive_objetos(drive_id,registro) VALUES ($1,$2)', ['confirmed',
            { id: 'confirmed', order: 3, document: 'produto-40-coreldraw', kind: 'native', sha256: sha }]);
        await db.query('INSERT INTO public.imposition_ponte_drive_documentos VALUES ($1,$2)', ['confirmed', { models: models(3, 40, [31]) }]);
        assert.deepEqual(await resolver(3, 32), group('modelo-32', [32], true, 'modelo'));
        assert.deepEqual(await resolver(3, 31, true), group('produto-40', [31], true));

        await job(500, 5, 51, 'produto-60-coreldraw', models(5, 60, [51]));
        assert.deepEqual(await resolver(5, 52, true), group('modelo-52', [52], true, 'modelo'));
        await db.query('INSERT INTO public.imposition_ponte_drive_objetos(drive_id,registro) VALUES ($1,$2)', ['reservation',
            { id: 'reservation', order: 6, document: 'produto-70-coreldraw', kind: 'native', sha256: sha }]);
        await assert.rejects(resolver(6, 62, true), /anterior sem mapa confirmado/);
        await db.exec('UPDATE public.imposition_tracedraw_ativacao SET habilitado=false WHERE pedido=6; INSERT INTO public.imposition_tracedraw_ativacao VALUES (0,true)');
        assert.equal(await pedidoHabilitado(6), false);
        assert.deepEqual(await resolver(6, 62, true), group('produto-70', [61,62], false, 'produto', false));
        const legacyParts = parts(6, [61,62], 100);
        const v1 = await db.query('SELECT public.imposition_tracedraw_atualizar_documento(6,$1::jsonb,$2::jsonb) AS recibos',
            [JSON.stringify(await state(6, [61,62])), JSON.stringify(legacyParts)]);
        assert.deepEqual(v1.rows[0].recibos.map(receipt => receipt.modelo), [61,62]);
        assert.equal((await db.query('SELECT count(*) FROM public.imposition_tracedraw_escopos WHERE pedido=6')).rows[0].count, 0);
        await db.exec('DELETE FROM public.imposition_tracedraw_ativacao WHERE pedido=1;');
        assert.equal(await pedidoHabilitado(1), true, 'global permite um pedido sem regra específica');
        await db.exec('DELETE FROM public.imposition_tracedraw_ativacao WHERE pedido=0;');
        assert.equal(await pedidoHabilitado(1), true, 'produto adotado permanece recuperável após a pausa');
        assert.deepEqual(await resolver(1, 13, true), group('modelo-13', [13], true, 'modelo'));
        assert.equal((await db.query('SELECT count(*) FROM public.imposition_tracedraw_backups WHERE modelo=13')).rows[0].count, 0);
        assert.deepEqual(await resolver(1, 14), group('modelo-14', [14], false, 'modelo', false));
        await db.exec(`INSERT INTO public.produtos_proposta(id,id_int,id_produto) VALUES (104,1,10);
          INSERT INTO public.pedidos_modelos(id,id_int,id_produto_proposta_origem,modo_pdf) VALUES (15,1,104,false)`);
        assert.deepEqual(await resolver(1, 15), { ...group('modelo-15', [15], true, 'modelo'), nova_reserva_pausada: true });
        assert.deepEqual(await resolver(1, 11, true), group('produto-10', [11,12], true));
        await assert.rejects(resolver(1, 15, true), /Novas aberturas .* pausadas/);
        await assert.rejects(publish(1, 15, 'modelo-15', await state(1, [15]), parts(1, [15], 15)), /Novas aberturas .* pausadas/);
        assert.deepEqual((await db.query('SELECT * FROM public.imposition_tracedraw_avulsos WHERE pedido=1')).rows, primeiraAbertura);
        await db.exec('INSERT INTO public.imposition_tracedraw_ativacao VALUES (1,true)');
        assert.deepEqual(await resolver(1, 15, true), group('modelo-15', [15], true, 'modelo'));
        await db.exec('DELETE FROM public.imposition_tracedraw_ativacao WHERE pedido=1');
        assert.deepEqual(await resolver(1, 15), group('modelo-15', [15], true, 'modelo'));
        await job(700, 7, 71, 'produto-80-coreldraw', models(7, 80, [71]));
        await job(701, 7, 71, 'produto-80-coreldraw', models(7, 80, [71,72]));
        await assert.rejects(resolver(7, 72, true), /mapa anterior do produto é divergente/);

        await job(13, 1, 13, 'modelo-13-coreldraw', models(1, 10, [13]));
        await db.exec(`UPDATE public.pedidos_modelos SET id_produto_proposta_origem=101 WHERE id=13;
          UPDATE public.produtos_proposta SET arte_url='espelho-compartilhado', amostra_arte_base64='anterior' WHERE id=101`);
        const expected = await state(1, [13]);
        const one = parts(1, [13], 13);
        await assert.rejects(publish(1, 13, 'produto-10', expected, one), /documento do modelo mudou/);
        await assert.rejects(publish(1, 13, 'modelo-13', await state(1, [11, 13]), one), /Mapa do documento mudou/);
        await assert.rejects(publish(1, 13, 'modelo-13', expected, parts(1, [11], 13)), /Partes do documento/);
        await assert.rejects(publish(1, 13, 'modelo-13', expected, parts(1, [13], 200)), /Backup do documento/);
        await db.exec("UPDATE public.pedidos_modelos SET arte_url='outro-arquivo' WHERE id=13");
        await assert.rejects(publish(1, 13, 'modelo-13', expected, one), /mudou durante a preparação/);
        await db.exec("UPDATE public.pedidos_modelos SET arte_url=NULL, observacao_arte='anotação do operador' WHERE id=13");
        assert.equal((await publish(1, 13, 'modelo-13', expected, one))[0].repetida, false);
        assert.equal((await publish(1, 13, 'modelo-13', expected, one))[0].repetida, true);
        await db.exec("UPDATE public.pedidos_modelos SET status_arte='APROVADA_CLIENTE' WHERE id=13");
        assert.equal((await publish(1, 13, 'modelo-13', expected, one))[0].repetida, true);
        await assert.rejects(publish(1, 13, 'modelo-13', await state(1, [13]), [{ ...one[0], p_operacao: uuid(999) }]), /aprovado ou impresso/);
        assert.deepEqual((await state(1, [11,12,13,15])).map(row => [row.id, row.arte_url]),
            [[11, null], [12, null], [13, 'fixture:pdf-13'], [15, null]]);
        assert.equal((await db.query('SELECT arte_url FROM public.produtos_proposta WHERE id=101')).rows[0].arte_url, 'espelho-compartilhado');

        await job(41, 4, 41, 'produto-50-coreldraw', models(4, 50, [41,42]));
        const batch = parts(4, [41,42], 41);
        const before = await state(4, [41,42]);
        const failed = [batch[0], { ...batch[1], p_arquivos: { ...batch[1].p_arquivos, arte_url: 'fixture:falha' } }];
        await assert.rejects(publish(4, 41, 'produto-50', before, failed), /Falha simulada/);
        assert.deepEqual(await state(4, [41,42]), before);
        assert.deepEqual((await publish(4, 41, 'produto-50', before, batch)).map(receipt => receipt.modelo), [41,42]);
        assert.deepEqual((await publish(4, 41, 'produto-50', before, batch)).map(receipt => receipt.repetida), [true,true]);
        assert.equal((await state(4, [41]))[0]._arte_operacao, batch[0].p_operacao);
        const nextHash = 'b'.repeat(64);
        await job(42, 4, 41, 'produto-50-coreldraw', models(4, 50, [41,42]), false, nextHash);
        const delta = [{ ...batch[0], p_operacao: uuid(2041),
            p_manifesto: { ...batch[0].p_manifesto, native_sha256: nextHash, backup_job_id: uuid(42) },
            p_arquivos: { ...batch[0].p_arquivos, arte_url: 'fixture:pdf-refeito-41' } }];
        const preparado = await state(4, [41,42]);
        await assert.rejects(publish(4, 41, 'produto-50', preparado.map(({_arte_operacao, ...row}) => row), delta), /Revisão de arte ausente/);
        await assert.rejects(publish(4, 41, 'produto-50', preparado.map(row => ({...row, _arte_operacao: false})), delta), /Revisão de arte ausente/);
        // Outro envio reutilizou as URLs e criou uma revisão oficial após preparar A.
        await history(4, 41, 4041, batch[0].p_manifesto, batch[0].p_arquivos);
        const joint = await state(4, [41,42]);
        assert.deepEqual(joint[0], { ...preparado[0], _arte_operacao: uuid(4041) });
        await assert.rejects(publish(4, 41, 'produto-50', preparado, delta), /A revisão de arte do modelo 41 mudou/);
        await assert.rejects(publish(4, 41, 'produto-50', before, batch), /Publicação antiga já substituída/);
        await db.exec("UPDATE public.pedidos_modelos SET status_arte='APROVADA_CLIENTE' WHERE id=42");
        assert.deepEqual((await publish(4, 41, 'produto-50', joint, delta)).map(receipt => receipt.modelo), [41]);
        assert.deepEqual((await state(4, [42]))[0], { ...joint[1], status_arte: 'APROVADA_CLIENTE' });
        assert.deepEqual((await db.query('SELECT manifesto->>\'native_sha256\' AS hash FROM public.imposition_tracedraw_revisoes WHERE modelo=42')).rows,
            [{ hash: sha }]);
        const preparadoComAprovado = await state(4, [41,42]);
        await history(4, 42, 4042, batch[1].p_manifesto, batch[1].p_arquivos);
        assert.deepEqual((await state(4, [42]))[0], { ...preparadoComAprovado[1], _arte_operacao: uuid(4042) });
        await assert.rejects(publish(4, 41, 'produto-50', preparadoComAprovado, [{ ...delta[0], p_operacao: uuid(3041) }]),
            /A revisão de arte do modelo 42 mudou/);
        const desatualizado = await state(4, [41,42]);
        await db.exec('DELETE FROM public.pedidos_modelos WHERE id=42');
        await assert.rejects(publish(4, 41, 'produto-50', desatualizado, delta), /Mapa do documento mudou/);

        // Pedido 25363 em forma sintética. O CDR registra 14 IDs, dos quais 8 permanecem.
        // Seis já saíram do cadastro e o modelo novo do mesmo produto tem seu próprio CDR.
        const pedido = 25363, produto = 810, novo = 1012918;
        const originais = Array.from({ length: 14 }, (_, i) => 8101 + i);
        const ativos = originais.slice(0, 8);
        await db.exec(`INSERT INTO public.produtos_proposta(id,id_int,id_produto) VALUES (810,25363,810),(811,25363,810);
          INSERT INTO public.pedidos_modelos(id,id_int,id_produto_proposta_origem,modo_pdf,status_arte,arte_url,amostra_arte_base64)
          SELECT id,25363,810,false,CASE WHEN id%2=0 THEN 'APROVADA_CLIENTE' ELSE 'AGUARDANDO_CLIENTE' END,
                 'original-pdf-'||id,'original-amostra-'||id FROM generate_series(8101,8114) id;
          DELETE FROM public.pedidos_modelos WHERE id BETWEEN 8109 AND 8114;
          INSERT INTO public.pedidos_modelos(id,id_int,id_produto_proposta_origem,modo_pdf) VALUES (1012918,25363,811,false);`);
        await job(810, pedido, ativos[0], 'produto-810-coreldraw', models(pedido, produto, originais), true);
        for (const id of ativos) await history(pedido, id, id, { native_sha256: sha, backup_job_id: uuid(810), editor: 'coreldraw' });
        await job(812, pedido, ativos[0], 'produto-810', models(pedido, produto, originais.slice(0, 7)), true);
        await history(pedido, ativos[0], 8201, { native_sha256: sha, backup_job_id: uuid(812), editor: 'tracedraw' });
        const revisoesDosOito = () => db.query(`SELECT * FROM public.imposition_tracedraw_revisoes
          WHERE pedido=$1 AND modelo=ANY($2::bigint[]) ORDER BY modelo,operacao`, [pedido, ativos]).then(result => result.rows);
        const dadosAnteriores = await state(pedido, ativos);
        const revisoesAnteriores = await revisoesDosOito();
        assert.deepEqual(await resolver(pedido, novo, true), group(`modelo-${novo}`, [novo], true, 'modelo'));
        assert.deepEqual(await resolver(pedido, ativos[7]), group('produto-810', ativos, true));
        await job(811, pedido, novo, `modelo-${novo}-coreldraw`, models(pedido, produto, [novo]));
        const resultado = await publish(pedido, novo, `modelo-${novo}`, await state(pedido, [novo]), parts(pedido, [novo], 811));
        assert.deepEqual(resultado.map(receipt => receipt.modelo), [novo]);
        assert.deepEqual(await state(pedido, ativos), dadosAnteriores);
        assert.deepEqual(await revisoesDosOito(), revisoesAnteriores);
        assert.equal((await state(pedido, [novo]))[0].arte_url, `fixture:pdf-${novo}`);
        assert.deepEqual((await db.query('SELECT modelos_originais FROM public.imposition_tracedraw_escopos WHERE pedido=25363')).rows,
            [{ modelos_originais: originais }]);
        console.log('Documentos de arte: grupos, histórico, autorização, locks, conflito, idempotência e atomicidade OK');
    } finally {
        await db.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
