-- Apply after health.sql in a single transaction. The phone rollout is independent.
-- No caller-supplied owner, date or SQL. Only use a real table owned by the same owner.
CREATE FUNCTION morning_card.previous_steps() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $body$
DECLARE result integer;
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_catalog.pg_class c
    WHERE c.oid=pg_catalog.to_regclass('public.asa_watch_steps')
      AND c.relkind='r' AND c.relowner=current_user::regrole
  ) THEN RETURN NULL; END IF;
  SELECT s.steps INTO STRICT result FROM public.asa_watch_steps s
    JOIN morning_card.health_owner a ON a.owner_key=s.owner_key
    WHERE s.step_day=(now() AT TIME ZONE 'Asia/Tokyo')::date - 1
      AND s.steps BETWEEN 0 AND 200000;
  RETURN result;
EXCEPTION WHEN no_data_found OR too_many_rows OR undefined_table OR undefined_column THEN
  RETURN NULL;
END;
$body$;
REVOKE ALL ON FUNCTION morning_card.previous_steps() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION morning_card.previous_steps() TO morning_card_reader;
CREATE OR REPLACE VIEW morning_card.health_steps WITH (security_barrier=true) AS
SELECT owner_key, (now() AT TIME ZONE 'Asia/Tokyo')::date-1 AS step_day,
       morning_card.previous_steps() AS steps
FROM morning_card.health_owner;
REVOKE ALL ON morning_card.health_steps FROM PUBLIC, morning_card_reader;
