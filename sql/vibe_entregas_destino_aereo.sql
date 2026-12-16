-- A categoria AÉREO e os nomes de frete usam o mesmo destino de repasse.
BEGIN;
SET LOCAL lock_timeout='4s';
CREATE OR REPLACE FUNCTION public.ve_destino_fixo(p_frete text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT CASE ve_modalidade(p_frete) WHEN 'veppo' THEN 'Largo Vespasiano Julio Veppo, 70, Centro Historico, Porto Alegre, RS, 90035-040, Brasil' WHEN 'aereo' THEN 'Avenida Protásio Alves, 3908, Três Figueiras, Porto Alegre, RS, 91310-000, Brasil' END;
$$;
COMMIT;
