-- Run as the database owner. Bind the same verified owner digest as the sleep API
-- to the parameter in the INSERT. Execute all statements in one transaction.
CREATE TABLE morning_card.health_owner (
  singleton boolean PRIMARY KEY CHECK (singleton),
  owner_key text NOT NULL CHECK (owner_key ~ '^[a-f0-9]{64}$')
);
REVOKE ALL ON morning_card.health_owner FROM PUBLIC, morning_card_reader;
INSERT INTO morning_card.health_owner(singleton,owner_key) VALUES (true,$1);

-- Replace this private adapter when the steps source is provisioned.
CREATE VIEW morning_card.health_steps WITH (security_barrier=true) AS
SELECT NULL::text AS owner_key, NULL::date AS step_day, NULL::integer AS steps WHERE false;
REVOKE ALL ON morning_card.health_steps FROM PUBLIC, morning_card_reader;

CREATE VIEW morning_card.health WITH (security_barrier=true) AS
WITH bounds AS (SELECT (now() AT TIME ZONE 'Asia/Tokyo')::date AS today)
SELECT to_char(b.today,'YYYY-MM-DD') AS wake_day,
       to_char(b.today-1,'YYYY-MM-DD') AS step_day,
       s.score,
       to_char(s.asleep_minutes * interval '1 minute','HH24:MI') AS duration,
       to_char(to_timestamp(s.start_ms/1000.0) AT TIME ZONE 'Asia/Tokyo','HH24:MI') AS bedtime,
       p.steps
FROM morning_card.health_owner a CROSS JOIN bounds b
LEFT JOIN public.asa_watch_sleep s ON s.owner_key=a.owner_key AND s.wake_day=b.today
LEFT JOIN morning_card.health_steps p ON p.owner_key=a.owner_key AND p.step_day=b.today-1;
REVOKE ALL ON morning_card.health FROM PUBLIC;
GRANT SELECT ON morning_card.health TO morning_card_reader;
