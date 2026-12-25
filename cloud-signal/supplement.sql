-- Single private latch. No health fields, identifiers or history.
CREATE TABLE morning_card.notice_state (
  singleton boolean PRIMARY KEY CHECK (singleton),
  notice_day date NOT NULL, waiting boolean NOT NULL
);
REVOKE ALL ON morning_card.notice_state FROM PUBLIC, morning_card_reader;
CREATE FUNCTION morning_card.notice(action text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $body$
DECLARE local_time timestamp := clock_timestamp() AT TIME ZONE 'Asia/Tokyo';
BEGIN
  IF action='wait' AND local_time::time >= time '07:00' AND local_time::time < time '07:36' THEN
    INSERT INTO morning_card.notice_state VALUES(true,local_time::date,true)
      ON CONFLICT (singleton) DO UPDATE SET notice_day=excluded.notice_day, waiting=true
      WHERE notice_state.notice_day<excluded.notice_day;
  ELSIF action='done' THEN
    UPDATE morning_card.notice_state SET waiting=false WHERE notice_day=local_time::date AND waiting;
  ELSIF action<>'read' THEN RAISE EXCEPTION 'NOTICE_ACTION';
  END IF;
  RETURN EXISTS(SELECT FROM morning_card.notice_state WHERE notice_day=local_time::date AND waiting);
END;
$body$;
REVOKE ALL ON FUNCTION morning_card.notice(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION morning_card.notice(text) TO morning_card_reader;
