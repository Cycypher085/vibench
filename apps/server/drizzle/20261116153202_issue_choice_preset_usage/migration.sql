-- The earlier usage migration knew only lastUsedId. Remembered new-issue choices
-- take priority once on upgrade, including over usage recorded since that migration.
UPDATE agent_presets
SET presets = (
  SELECT json_group_array(
    CASE WHEN json_extract(p.value, '$.deletedAt') IS NULL
      AND json_extract(p.value, '$.agent') = json_extract(p.choices, '$.agent')
      AND json_extract(p.value, '$.model') = json_extract(p.choices, '$.model')
      AND json_extract(p.value, '$.effort') IS json_extract(p.choices, '$.effort')
    THEN json_set(p.value, '$.usedAt', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ELSE json(p.value) END
  )
  FROM (
    SELECT e.value AS value, c.choices AS choices
    FROM json_each(agent_presets.presets) AS e
    JOIN issue_choices AS c ON c.userId = agent_presets.userId
    ORDER BY CAST(e.key AS INTEGER)
  ) AS p
)
WHERE EXISTS (
  SELECT 1 FROM issue_choices AS c, json_each(agent_presets.presets) AS p
  WHERE c.userId = agent_presets.userId
    AND json_extract(p.value, '$.deletedAt') IS NULL
    AND json_extract(p.value, '$.agent') = json_extract(c.choices, '$.agent')
    AND json_extract(p.value, '$.model') = json_extract(c.choices, '$.model')
    AND json_extract(p.value, '$.effort') IS json_extract(c.choices, '$.effort')
);
