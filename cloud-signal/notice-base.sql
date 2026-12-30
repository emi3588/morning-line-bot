-- Apply once after notice-delivery.sql, in one owner transaction. Additive only.
-- Remembers whether a card of the day already showed the three items. No health values.
BEGIN;
CREATE TABLE morning_card.notice_base_state (
  singleton boolean PRIMARY KEY CHECK (singleton),
  notice_day date NOT NULL, shown boolean NOT NULL
);
REVOKE ALL ON morning_card.notice_base_state FROM PUBLIC, morning_card_reader;

CREATE FUNCTION morning_card.notice_base(action text, delivery_day date) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $body$
BEGIN
  IF delivery_day IS DISTINCT FROM (clock_timestamp() AT TIME ZONE 'Asia/Tokyo')::date THEN
    RAISE EXCEPTION 'NOTICE_DAY';
  END IF;
  IF action IN ('stage_yes','stage_no') THEN
    -- The first attempt of the day only: a lost answer must not be judged by later data.
    INSERT INTO morning_card.notice_base_state VALUES(true,delivery_day,action='stage_yes')
      ON CONFLICT (singleton) DO UPDATE SET notice_day=excluded.notice_day, shown=excluded.shown
      WHERE notice_base_state.notice_day<excluded.notice_day;
  ELSIF action IN ('yes','no') THEN
    INSERT INTO morning_card.notice_base_state VALUES(true,delivery_day,action='yes')
      ON CONFLICT (singleton) DO UPDATE SET notice_day=excluded.notice_day, shown=excluded.shown
      WHERE notice_base_state.notice_day<=excluded.notice_day;
  ELSIF action IS DISTINCT FROM 'read' THEN RAISE EXCEPTION 'NOTICE_ACTION';
  END IF;
  -- No note for the day = unknown = treat as shown, so nothing is repeated.
  RETURN NOT EXISTS(SELECT FROM morning_card.notice_base_state
    WHERE notice_day=delivery_day AND NOT shown);
END;
$body$;
REVOKE ALL ON FUNCTION morning_card.notice_base(text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION morning_card.notice_base(text,date) TO morning_card_reader;
COMMIT;
