-- Apply once after supplement.sql, in one owner transaction.
-- NULL = no unconfirmed attempt. Existing waiting / completed rows stay final.
BEGIN;
ALTER TABLE morning_card.notice_state ADD COLUMN first_missing boolean;

CREATE FUNCTION morning_card.notice_delivery(action text, delivery_day date) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $body$
DECLARE local_time timestamp := clock_timestamp() AT TIME ZONE 'Asia/Tokyo';
BEGIN
  IF delivery_day IS DISTINCT FROM local_time::date THEN RAISE EXCEPTION 'NOTICE_DAY'; END IF;
  IF action='done' THEN
    UPDATE morning_card.notice_state SET waiting=false, first_missing=NULL
      WHERE notice_day=delivery_day;
    RETURN false;
  END IF;
  IF local_time::time < time '07:00' OR local_time::time >= time '07:36' THEN
    RAISE EXCEPTION 'NOTICE_TIME';
  END IF;
  IF action IN ('stage_missing','stage_full') THEN
    -- Only the first attempt supplies the snapshot. This cannot activate a supplement.
    INSERT INTO morning_card.notice_state(singleton,notice_day,waiting,first_missing)
      VALUES(true,delivery_day,false,action='stage_missing')
      ON CONFLICT (singleton) DO UPDATE SET
        notice_day=excluded.notice_day, waiting=false, first_missing=excluded.first_missing
      WHERE notice_state.notice_day<excluded.notice_day;
    RETURN NOT FOUND; -- a prior attempt for this day already exists
  ELSIF action IN ('wait','full') THEN
    -- A fresh 200 describes the accepted payload, even after an earlier rejected push.
    INSERT INTO morning_card.notice_state(singleton,notice_day,waiting,first_missing)
      VALUES(true,delivery_day,action='wait',NULL)
      ON CONFLICT (singleton) DO UPDATE SET
        notice_day=excluded.notice_day, waiting=excluded.waiting, first_missing=NULL
      WHERE notice_state.notice_day<excluded.notice_day
         OR (notice_state.notice_day=excluded.notice_day AND notice_state.first_missing IS NOT NULL);
  ELSIF action='recover' THEN
    UPDATE morning_card.notice_state SET waiting=first_missing, first_missing=NULL
      WHERE notice_day=delivery_day AND first_missing IS NOT NULL;
  ELSE
    RAISE EXCEPTION 'NOTICE_ACTION';
  END IF;
  RETURN EXISTS(SELECT FROM morning_card.notice_state WHERE notice_day=delivery_day AND waiting);
END;
$body$;
REVOKE ALL ON FUNCTION morning_card.notice_delivery(text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION morning_card.notice_delivery(text,date) TO morning_card_reader;
COMMIT;
