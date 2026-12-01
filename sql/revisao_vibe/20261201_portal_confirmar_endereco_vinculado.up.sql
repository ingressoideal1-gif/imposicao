-- Permite confirmar o UUID já vinculado quando o destino vem de outro cadastro.
-- Requer a ativação de 25/11. Preserva o escopo da lista e a seleção pelo titular.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog, public;

DO $migracao$
DECLARE
    v_leitura regprocedure := 'public.link_cliente_pedido(text,text)'::regprocedure;
    v_gravacao regprocedure := 'public.link_cliente_definir_endereco_entrega(text,text,text,uuid,jsonb,jsonb)'::regprocedure;
    v_legada regprocedure := 'public.link_cliente_salvar_entrega(text,text,jsonb,jsonb)'::regprocedure;
    v_leitura_sql text := pg_get_functiondef(v_leitura);
    v_leitura_quebra text := CASE WHEN strpos(v_leitura_sql, E'\r\n') > 0 THEN E'\r\n' ELSE E'\n' END;
    v_gravacao_sql text := pg_get_functiondef(v_gravacao);
    v_gravacao_quebra text := CASE WHEN strpos(v_gravacao_sql, E'\r\n') > 0 THEN E'\r\n' ELSE E'\n' END;
    v_leitura_anterior text := $ref$'endereco_entrega_id', CASE WHEN v_end.id_cliente = v_prop.id_cliente THEN v_end.id END,$ref$;
    v_leitura_atual text := replace(replace($ref$'endereco_entrega_id', CASE WHEN v_end.id_cliente = v_prop.id_cliente
            OR (NOT v_end_do_cadastro AND v_end.id::text = v_prop.id_endereco_ent)
            THEN v_end.id END,$ref$, E'\r\n', E'\n'), E'\n', v_leitura_quebra);
    v_gravacao_anterior text := replace(replace($ref$    SELECT e.* INTO v_endereco FROM public.enderecos e
     WHERE e.id = p_endereco_id AND e.id_cliente = v_prop.id_cliente
       AND (COALESCE(e.obs, '') NOT LIKE 'portal-entrega-pedido:%'
            OR e.id::text = v_prop.id_endereco_ent)
     FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'endereço indisponível para este pedido'; END IF;$ref$, E'\r\n', E'\n'), E'\n', v_gravacao_quebra);
    v_gravacao_atual text := replace(replace($ref$    SELECT e.* INTO v_endereco FROM public.enderecos e
     WHERE e.id = p_endereco_id
       AND (e.id_cliente = v_prop.id_cliente OR (
            p_acao = 'confirmar' AND e.id = v_exibido
            AND e.id::text = v_prop.id_endereco_ent
            AND v_atual->'do_cadastro' = 'false'::jsonb
       ))
       AND (COALESCE(e.obs, '') NOT LIKE 'portal-entrega-pedido:%'
            OR e.id::text = v_prop.id_endereco_ent)
     FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'endereço indisponível para este pedido'; END IF;

    -- O endereço de outro cadastro já vinculado só segue pelo recibo idempotente.
    IF v_endereco.id_cliente IS DISTINCT FROM v_prop.id_cliente
       AND (v_atual IS DISTINCT FROM p_anterior
            OR (v_atual - 'do_cadastro') IS DISTINCT FROM p_endereco) THEN
        RAISE EXCEPTION 'o endereço mudou; reabra o link antes de salvar';
    END IF;$ref$, E'\r\n', E'\n'), E'\n', v_gravacao_quebra);
    v_hash_gravacao_anterior constant text := '55ed5fe487a6e00e99e8d2d5633d2ce3';
    v_acls text[];
BEGIN
    IF current_user <> 'postgres'
       OR NOT EXISTS (
           SELECT 1 FROM pg_proc p
            WHERE p.oid = v_leitura AND p.proowner = to_regrole('postgres') AND p.prosecdef
              AND p.proconfig IN (ARRAY['search_path=public'], ARRAY['search_path=pg_catalog, public'])
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_proc p
            WHERE p.oid = v_gravacao AND p.proowner = to_regrole('postgres') AND p.prosecdef
              AND p.proconfig = ARRAY['search_path=pg_catalog, public']
              AND md5(replace(p.prosrc, E'\r\n', E'\n')) = v_hash_gravacao_anterior
       )
       OR EXISTS (
           SELECT 1 FROM pg_proc p
           CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
            WHERE p.oid IN (v_leitura, v_gravacao) AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
       )
       OR NOT has_function_privilege('anon', v_leitura, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_leitura, 'EXECUTE')
       OR NOT has_function_privilege('anon', v_gravacao, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_gravacao, 'EXECUTE')
       OR has_function_privilege('anon', v_legada, 'EXECUTE')
       OR has_function_privilege('authenticated', v_legada, 'EXECUTE')
       OR length(v_leitura_sql) - length(replace(v_leitura_sql, v_leitura_anterior, '')) <> length(v_leitura_anterior)
       OR length(v_gravacao_sql) - length(replace(v_gravacao_sql, v_gravacao_anterior, '')) <> length(v_gravacao_anterior)
       OR strpos(v_leitura_sql, v_leitura_atual) > 0
       OR strpos(v_gravacao_sql, v_gravacao_atual) > 0
       OR strpos(v_leitura_sql, 'WHERE e.id = v_prop.id_endereco_ent::uuid') = 0 THEN
        RAISE EXCEPTION 'definições ou privilégios da entrega divergentes (up); nada alterado';
    END IF;

    SELECT array_agg(p.proacl::text ORDER BY p.oid) INTO v_acls
      FROM pg_proc p WHERE p.oid IN (v_leitura, v_gravacao, v_legada);

    EXECUTE replace(v_leitura_sql, v_leitura_anterior, v_leitura_atual);
    EXECUTE replace(v_gravacao_sql, v_gravacao_anterior, v_gravacao_atual);

    IF v_acls IS DISTINCT FROM (
           SELECT array_agg(p.proacl::text ORDER BY p.oid)
             FROM pg_proc p WHERE p.oid IN (v_leitura, v_gravacao, v_legada)
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_proc p
            WHERE p.oid = v_gravacao
              AND md5(replace(replace(p.prosrc, v_gravacao_atual, v_gravacao_anterior), E'\r\n', E'\n')) = v_hash_gravacao_anterior
       ) THEN
        RAISE EXCEPTION 'definição ou permissões da entrega divergentes após a alteração';
    END IF;
END;
$migracao$;

NOTIFY pgrst, 'reload schema';
COMMIT;
