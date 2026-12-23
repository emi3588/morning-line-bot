-- The owner stores one private checkpoint outside the official application tables.
-- Only the single aggregate row is accessible to the delivery role.
CREATE VIEW morning_card.summary WITH (security_barrier=true) AS
WITH bounds AS (
  SELECT (now() AT TIME ZONE 'Asia/Tokyo')::date AS today
), activity AS (
  SELECT DISTINCT e.client_event_id AS id, e.completed_at AS finished
  FROM morning_card.anchor a
  JOIN public.drill_ranking_v2_completions e
    ON e.member_id=a.member_id AND e.drill_kind='koushiki'
    AND e.baseline_reference_at=a.reference_at AND e.completed_at>=a.reference_at
  JOIN public.drill_completion_details d
    ON d.member_id=e.member_id AND d.client_event_id=e.client_event_id
  WHERE d.accounting='new' AND d.activity_kind IN ('normal','review')
    AND e.completed_at<=now()
)
SELECT (b.today-1)::text AS day,
  (SELECT count(DISTINCT id) FROM activity
    WHERE finished>=((b.today-1)::timestamp AT TIME ZONE 'Asia/Tokyo')
      AND finished<(b.today::timestamp AT TIME ZONE 'Asia/Tokyo'))::int AS lessons,
  a.initial_total+(SELECT count(DISTINCT id) FROM activity
    WHERE NOT (id=ANY(a.included)))::int AS total
FROM morning_card.anchor a
JOIN public.drill_ranking_baselines r ON r.member_id=a.member_id
  AND r.drill_kind='koushiki' AND r.reference_at=a.reference_at
CROSS JOIN bounds b
WHERE (SELECT count(DISTINCT id) FROM activity WHERE id=ANY(a.included))=cardinality(a.included);
