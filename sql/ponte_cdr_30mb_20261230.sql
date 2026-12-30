-- Ponte Drive. Somente o limite do CDR pendente de envio pela estação.
-- Substitui o CHECK em uma transação, sem alterar filas, arquivos ou recibos.
DO $cdr$
DECLARE
    anterior text;
    nova text;
    nome constant text := 'imposition_tracedraw_backups_nativo_pendente_check';
BEGIN
    SET LOCAL lock_timeout = '2s';
    LOCK TABLE public.imposition_tracedraw_backups IN ACCESS EXCLUSIVE MODE;
    SELECT pg_get_constraintdef(oid) INTO STRICT anterior
      FROM pg_constraint
     WHERE conrelid = 'public.imposition_tracedraw_backups'::regclass
       AND conname = nome AND contype = 'c' AND convalidated AND conislocal;

    -- Preserva as demais condições, inclusive editor, caminho e estado.
    nova := replace(anterior, '(tamanho < 15000000)', '(tamanho <= 30000000)');
    IF nova = anterior THEN
        RAISE EXCEPTION 'Restrição anterior de 15 MB não encontrada';
    END IF;
    EXECUTE format(
        'ALTER TABLE public.imposition_tracedraw_backups DROP CONSTRAINT %I, ADD CONSTRAINT %I %s',
        nome, nome, nova
    );
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.imposition_tracedraw_backups'::regclass
           AND conname = nome AND convalidated AND pg_get_constraintdef(oid) = nova
    ) THEN
        RAISE EXCEPTION 'Restrição de 30 MB divergente';
    END IF;
END
$cdr$;
