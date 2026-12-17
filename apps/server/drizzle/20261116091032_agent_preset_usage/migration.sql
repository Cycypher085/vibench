UPDATE agent_presets
SET presets = (
  SELECT json_group_array(
    json_set(value,
      '$.usedAt', CASE WHEN json_extract(value, '$.id') = agent_presets.lastUsedId
        THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE NULL END,
      '$.deletedAt', NULL
    ) ORDER BY CAST(key AS INTEGER)
  )
  FROM json_each(agent_presets.presets)
);
--> statement-breakpoint
ALTER TABLE `agent_presets` DROP COLUMN `lastUsedId`;
