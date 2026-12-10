BEGIN;

ALTER TABLE public.vibe_entregas_avulsas
  ADD COLUMN agendada_em timestamptz,
  ADD COLUMN tipo text NOT NULL DEFAULT 'entrega'
    CHECK (tipo IN ('entrega', 'coleta')),
  ADD COLUMN informacoes text
    CHECK (char_length(informacoes) <= 500);

CREATE FUNCTION public.ve_admin_criar_avulsa_agendada(
  p_operacao uuid,
  p_local uuid,
  p_dados jsonb,
  p_agendamento text,
  p_tipo text,
  p_informacoes text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  horario_local timestamp;
  horario_agendado timestamptz;
  texto_informacoes text;
  anterior record;
  ja_existia boolean;
  cadastro jsonb;
BEGIN
  IF public.ve_admin_edita() IS NOT TRUE THEN
    RAISE EXCEPTION 'Edicao de entregas necessaria';
  END IF;
  IF p_operacao IS NULL THEN
    RAISE EXCEPTION 'Identificador da operacao obrigatorio';
  END IF;
  IF p_agendamento IS NULL OR length(p_agendamento) <> 16 OR
    p_agendamento !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Informe uma data e hora validas para o agendamento';
  END IF;
  BEGIN
    horario_local := p_agendamento::timestamp;
  EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
    RAISE EXCEPTION 'Informe uma data e hora validas para o agendamento';
  END;
  horario_agendado := horario_local AT TIME ZONE 'America/Sao_Paulo';
  IF horario_agendado AT TIME ZONE 'America/Sao_Paulo' <> horario_local THEN
    RAISE EXCEPTION 'Informe uma data e hora validas para o agendamento';
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('entrega', 'coleta') THEN
    RAISE EXCEPTION 'Selecione Entrega ou Coleta';
  END IF;
  IF char_length(p_informacoes) > 500 THEN
    RAISE EXCEPTION 'Informe ate 500 caracteres em Informacoes';
  END IF;
  texto_informacoes := nullif(btrim(p_informacoes, E' \t\r\n'), '');

  -- O bloqueio da RPC de cadastro também cobre a conferência e a gravação do agendamento.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_operacao::text, 0));
  SELECT agendada_em, tipo, informacoes INTO anterior
    FROM public.vibe_entregas_avulsas WHERE id = p_operacao;
  ja_existia := FOUND;
  cadastro := public.ve_admin_criar_avulsa(p_operacao, p_local, p_dados);

  IF ja_existia THEN
    IF (anterior.agendada_em, anterior.tipo, anterior.informacoes)
      IS DISTINCT FROM (horario_agendado, p_tipo, texto_informacoes) THEN
      RAISE EXCEPTION 'Operacao ja utilizada';
    END IF;
  ELSE
    UPDATE public.vibe_entregas_avulsas
      SET agendada_em = horario_agendado, tipo = p_tipo, informacoes = texto_informacoes
      WHERE id = p_operacao;
    IF NOT FOUND THEN RAISE EXCEPTION 'Agendamento nao persistido'; END IF;
  END IF;
  RETURN cadastro || jsonb_build_object(
    'agendada_em', horario_agendado, 'tipo', p_tipo, 'informacoes', texto_informacoes
  );
END;
$$;

CREATE FUNCTION public.ve_acompanhar_modalidades_agendadas(
  p_busca text DEFAULT '',
  p_filtro text DEFAULT 'disponivel',
  p_de date DEFAULT current_date,
  p_ate date DEFAULT current_date,
  p_offset integer DEFAULT 0,
  p_modalidade text DEFAULT 'motoboy'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  lista jsonb;
BEGIN
  lista := public.ve_acompanhar_modalidades(p_busca, p_filtro, p_de, p_ate, p_offset, p_modalidade);
  RETURN (
    SELECT coalesce(jsonb_agg(
      CASE WHEN avulsa.id IS NOT NULL THEN item || jsonb_build_object(
        'agendada_em', avulsa.agendada_em, 'tipo', avulsa.tipo, 'informacoes', avulsa.informacoes,
        'solicitante_login', nullif(btrim(solicitante.email), '')
      ) ELSE item END ORDER BY ordem
    ), '[]'::jsonb)
    FROM jsonb_array_elements(lista) WITH ORDINALITY AS itens(item, ordem)
    LEFT JOIN public.vibe_entregas_avulsas avulsa
      ON item->'avulsa' = 'true'::jsonb AND avulsa.id = (item->>'chave')::uuid
    LEFT JOIN auth.users solicitante ON solicitante.id = avulsa.autor
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public.ve_admin_criar_avulsa_agendada(uuid, uuid, jsonb, text, text, text),
  public.ve_acompanhar_modalidades_agendadas(text, text, date, date, integer, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.ve_admin_criar_avulsa_agendada(uuid, uuid, jsonb, text, text, text),
  public.ve_acompanhar_modalidades_agendadas(text, text, date, date, integer, text)
  TO authenticated;

COMMIT;
