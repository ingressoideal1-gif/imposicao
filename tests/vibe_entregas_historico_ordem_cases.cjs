const assert = require('node:assert/strict');

module.exports = async ({ db, query, uuid }) => {
    await db.exec('BEGIN');
    try {
        const av = await query(`SELECT ve_admin_criar_avulsa_agendada(
            $1,NULL,$2,'2026-12-15T10:30','coleta',NULL) dados`, [uuid(901), {
            nome:'Local de teste',cep:'90000-000',numero:'10',logradouro:'Rua Teste',
            bairro:'Centro',cidade:'Cidade Teste',uf:'RS'
        }]);
        await db.exec(`RESET ROLE;
            INSERT INTO propostas(id,id_int,cliente,empresa,frete_escolhido,status_interno)
              SELECT ('00000000-0000-0000-0000-' || lpad((9000+n)::text,12,'0'))::uuid,
                     9000+n,'Teste','A',CASE WHEN n IN (3,4) THEN 'VEPPO' ELSE 'MOTOBOY' END,'ENTREGUE'
                FROM generate_series(1,52) n;
            INSERT INTO vibe_entregas_registros(proposta,entregador,entregador_nome,concluida_em,tipo_conclusao)
              SELECT id,'${uuid(91)}','Teste',timestamptz '2026-12-15 23:10-03' +
                     (CASE WHEN id_int=9004 THEN 3 ELSE id_int-9000 END) * interval '1 minute',
                     CASE WHEN id_int IN (9003,9004) THEN 'repasse' ELSE 'entrega' END
                FROM propostas WHERE id_int BETWEEN 9001 AND 9052;
            INSERT INTO vibe_entregas_registros(proposta,entregador,entregador_nome,concluida_em)
              VALUES ('${av.id}','${uuid(91)}','Teste','2026-12-16 00:03-03');
            SET ROLE authenticated;`);
        const ler = (offset=0, modalidade='todas', de='2026-12-15') => query(
            "SELECT ve_acompanhar_modalidades_agendadas('','concluida',$1,'2026-12-16',$2,$3) dados",
            [de,offset,modalidade]);
        const primeira = await ler(), segunda = await ler(50);
        assert.equal(primeira.length,51);
        assert.equal(primeira[0].chave,av.id);
        assert.equal(primeira[0].tipo,'coleta');
        // O mesmo repasse atravessa o corte da página. O 51º item deve reaparecer no topo.
        assert.equal(primeira[49].pedido,9003);
        assert.equal(primeira[50].pedido,9004);
        assert.deepEqual(segunda.map(p=>p.pedido),[9004,9002,9001]);
        const todos = primeira.slice(0,50).concat(segunda);
        assert.equal(new Set(todos.map(p=>p.chave)).size,53);
        assert.ok(todos.every((p,i)=>!i || Date.parse(todos[i-1].concluida_em)>=Date.parse(p.concluida_em)));
        assert.deepEqual((await ler(0,'veppo')).map(p=>p.pedido),[9003,9004]);
        assert.deepEqual((await ler(0,'todas','2026-12-16')).map(p=>p.chave),[av.id,uuid(9052),uuid(9051),uuid(9050)]);
        await db.exec(`SELECT set_config('request.jwt.claim.sub','${uuid(92)}',true)`);
        await assert.rejects(()=>ler(),/Acesso de gestor/);
    } finally {
        await db.exec('ROLLBACK');
    }
};
