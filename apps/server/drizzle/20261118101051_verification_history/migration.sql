-- A queued session remembers the issue's previous attention even if the queued input
-- is an ordinary session. The saved status, report/activity IDs and draft are verbatim.
UPDATE issue_queue
SET payload = json_set(payload, '$.restore.attention.reason',
    replace(json_extract(payload, '$.restore.attention.reason'), 'acceptance_', 'verification_'))
WHERE kind = 'session' AND json_extract(payload, '$.restore.attention.reason') IN
    ('acceptance_passed', 'acceptance_failed', 'acceptance_missing', 'acceptance_needs_user');
--> statement-breakpoint
-- Before unified submissions the system report and plan also had artifact versions.
-- Establish purpose through the submission role or the plan version saved on a session.
CREATE TEMP TABLE verification_artifact_names AS
WITH names(role, old_name, new_name) AS (VALUES
    ('report', 'acceptance-report.md', 'verification-report.md'),
    ('verification_plan', 'acceptance-list.md', 'verification-list.md'))
SELECT DISTINCT i.id, i.issueId, n.old_name, n.new_name
FROM issue_items i
JOIN names n ON n.old_name = i.name
JOIN issue_item_versions v ON v.issueItemId = i.id
WHERE i.type = 'artifact' AND (
    EXISTS (SELECT 1 FROM submission_files sf JOIN submissions s ON s.id = sf.submissionId
        WHERE sf.fileId = v.fileId AND sf.role = n.role AND s.issueId = i.issueId AND s.kind = 'verification')
    OR (n.role = 'verification_plan' AND EXISTS (SELECT 1 FROM sessions se
        WHERE se.issueId = i.issueId AND se.verificationPlanVersionId = v.id)));
--> statement-breakpoint
-- The reporter appends artifact versions by (issueId, name) on restart. Allocate
-- one free name for both the stored item and any staged writes to the same target.
CREATE TEMP TABLE verification_custom_names AS
WITH staged(issueId, name) AS (
    SELECT r.issueId, f.name FROM session_report_files f JOIN session_reports r ON r.id=f.reportId
    WHERE r.status='staged' AND f.role='artifact'),
occupied(issueId, name) AS (
    SELECT issueId, name FROM issue_items WHERE type='artifact'
    UNION SELECT issueId, name FROM staged),
targets(issueId, name) AS (
    SELECT issueId, new_name FROM verification_artifact_names
    UNION SELECT issueId, name FROM staged WHERE name IN ('verification-report.md', 'verification-list.md'))
SELECT t.issueId, t.name, (
    WITH RECURSIVE candidates(n, name) AS (
        SELECT 1, substr(t.name, 1, length(t.name)-3) || '（自建）.md'
        UNION ALL
        SELECT n+1, substr(t.name, 1, length(t.name)-3) || '（自建 ' || (n+1) || '）.md'
        FROM candidates c WHERE EXISTS (
            SELECT 1 FROM occupied o WHERE o.issueId=t.issueId AND o.name=c.name))
    SELECT c.name FROM candidates c WHERE NOT EXISTS (
        SELECT 1 FROM occupied o WHERE o.issueId=t.issueId AND o.name=c.name)
) AS new_name FROM targets t JOIN occupied o ON o.issueId=t.issueId AND o.name=t.name;
--> statement-breakpoint
UPDATE issue_items AS i SET name=c.new_name FROM verification_custom_names c
WHERE i.type='artifact' AND i.issueId=c.issueId AND i.name=c.name;
--> statement-breakpoint
UPDATE session_report_files AS f SET name=c.new_name
FROM session_reports r JOIN verification_custom_names c ON c.issueId=r.issueId
WHERE r.id=f.reportId AND r.status='staged' AND f.role='artifact' AND f.name=c.name;
--> statement-breakpoint
DROP TABLE verification_custom_names;
--> statement-breakpoint
-- The first plan version can predate its submission. Recognize these unattached
-- system files by their membership in the anchored artifact and their original name.
UPDATE files AS f SET name = a.new_name
FROM issue_item_versions v
JOIN verification_artifact_names a ON a.id = v.issueItemId
WHERE f.id=v.fileId AND f.issueId=a.issueId AND f.name=a.old_name
  AND NOT EXISTS (SELECT 1 FROM submission_files sf WHERE sf.fileId=f.id);
--> statement-breakpoint
UPDATE files SET name='verification-list.md'
WHERE name='acceptance-list.md' AND id IN (
    SELECT sf.fileId FROM submission_files sf JOIN submissions s ON s.id=sf.submissionId
    WHERE s.kind='verification' AND sf.role='verification_plan');
--> statement-breakpoint
UPDATE issue_items AS i SET name=a.new_name FROM verification_artifact_names a WHERE i.id=a.id;
--> statement-breakpoint
DROP TABLE verification_artifact_names;
--> statement-breakpoint
-- In the old built-in guide each command occupied its own line, prefixed by the
-- installed CLI path. Only replace the instruction next to its matching review line.
-- SQLite TEXT substr stops at NUL. Skip such notes and recurse only on a found newline.
WITH RECURSIVE
guide(old, new, review) AS (VALUES (
    ' record acceptance [--version <N>] — acceptance record, full report and evidence paths; default latest, includes version history',
    ' submission verification [--number <N>] — a verification, its full report and evidence paths; default latest, lists every verification',
    ' record review [--version <N>] — Code Review record, full report and evidence paths; default latest, includes version history')),
lines(id, n, line, tail) AS (
    SELECT id, 0, '', sessionNote || char(10) FROM sessions, guide
    WHERE instr(CAST(sessionNote AS BLOB), x'00')=0 AND instr(sessionNote, guide.old)>0
    UNION ALL
    SELECT id, n+1, substr(tail,1,instr(tail,char(10))-1), substr(tail,instr(tail,char(10))+1)
    FROM lines WHERE instr(tail,char(10))>0),
pairs AS (
    SELECT id, n, line, lead(line) OVER (PARTITION BY id ORDER BY n) AS following,
           substr(line,1,length(line)-length(guide.old)) AS cli FROM lines, guide WHERE n>0),
notes AS (
    SELECT DISTINCT id, group_concat(CASE WHEN (cli='vibench' OR cli GLOB '/*/vibench')
        AND line=cli || guide.old AND following=cli || guide.review
        THEN cli || guide.new ELSE line END, char(10)) OVER (PARTITION BY id ORDER BY n
        ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS note
    FROM pairs, guide)
UPDATE sessions SET sessionNote=notes.note FROM notes
WHERE sessions.id=notes.id AND sessions.sessionNote<>notes.note;
--> statement-breakpoint
-- Built-in and user templates share a title namespace per user. The template's ID
-- and content remain valid, even when the first few proposed titles already exist.
UPDATE session_templates AS t
SET title = (
    WITH RECURSIVE candidates(n, title) AS (
        VALUES (1,'验证（自建）')
        UNION ALL
        SELECT n+1, '验证（自建 ' || (n+1) || '）' FROM candidates c WHERE EXISTS (
            SELECT 1 FROM session_templates used WHERE used.userId=t.userId AND used.title=c.title))
    SELECT c.title FROM candidates c WHERE NOT EXISTS (
        SELECT 1 FROM session_templates used WHERE used.userId=t.userId AND used.title=c.title))
WHERE title='验证';
