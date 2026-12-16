const assert = require('node:assert/strict');

module.exports = async ({ db, query, uuid }) => {
    await db.exec(`BEGIN; RESET ROLE;
      INSERT INTO propostas(id,id_int,cliente,empresa,frete_escolhido,status_interno)
      SELECT ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,1000+n,'Teste','A','MOTOBOY',
             CASE n WHEN 30 THEN 'NOVO' WHEN 31 THEN 'AGUARDANDO' WHEN 32 THEN 'NOVO' ELSE 'EM PRODUCAO' END
      FROM generate_series(30,35) n;
      INSERT INTO propostas_os VALUES
        (1030,(now() AT TIME ZONE 'America/Sao_Paulo')::date-1),(1031,NULL),
        (1033,current_date+2),(1034,current_date+2);
      INSERT INTO expedicoes(id,id_int,data_entrega) VALUES(20,1033,now()),(21,1034,NULL),(22,1034,NULL);
      SET ROLE authenticated;`);
    const mapa = async cursor => (await query("SELECT ve_admin_mapa_modalidades($1,'motoboy') dados",[cursor])).map(p=>p.pedido);
    // Ontem, hoje, amanhã e OS sem prazo. Exclui propostas sem OS, baixa e expedição duplicada.
    assert.deepEqual(await mapa(null), [1004,1005,1030,1031]);
    assert.deepEqual(await mapa(uuid(5)), [1030,1031]);
    await db.exec('SAVEPOINT antes_assumir');
    await assert.rejects(()=>db.query('SELECT ve_assumir($1)',[uuid(5)]),/indisponivel/);
    await db.exec('ROLLBACK TO antes_assumir');
    await db.exec(`SELECT set_config('request.jwt.claim.sub','${uuid(92)}',true)`);
    await assert.rejects(()=>mapa(null),/Acesso ADM/);
    await db.exec('ROLLBACK');
};
