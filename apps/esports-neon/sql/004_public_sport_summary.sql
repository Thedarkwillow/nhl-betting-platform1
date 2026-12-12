-- Public research read model. No individual props, players, source IDs or private archives.
-- Reuses the existing aggregate report intake table. Initial install; use a transaction.
CREATE TABLE IF NOT EXISTS public.pn_public_report_snapshots (
 kind text NOT NULL, generated_at timestamptz NOT NULL,
 sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
 document jsonb NOT NULL, ingested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (kind,generated_at,sha256)
);
CREATE SCHEMA public_research;
REVOKE ALL ON SCHEMA public_research FROM PUBLIC;
CREATE VIEW public_research.sport_grading_summary AS
WITH candidates AS (
 SELECT kind,generated_at,document,count(*) OVER(PARTITION BY kind,generated_at) AS versions
 FROM public.pn_public_report_snapshots
 WHERE kind IN ('public_paper_grade_performance_v1','public_paper_grade_sport_summary_v1')
   AND document->>'kind'='public_paper_grade_performance_v1'
   AND document->'researchOnly'='true'::jsonb AND document->'modelApproved'='false'::jsonb
   AND generated_at<=now()
   AND (CASE WHEN kind='public_paper_grade_performance_v1' THEN jsonb_typeof(document->'bySport')='object'
             ELSE jsonb_typeof(document->'sports')='array' END)
), preferred AS (
 -- Prefer the original report at the same clock. Multiple differing versions of that
 -- report fail closed instead of selecting an arbitrary digest or falling back silently.
 SELECT kind,generated_at,document,versions FROM candidates
 ORDER BY generated_at DESC,(kind='public_paper_grade_performance_v1') DESC LIMIT 1
), entries AS (
 SELECT p.generated_at,kv.key AS sport,kv.value AS row
 FROM preferred p CROSS JOIN LATERAL jsonb_each(CASE WHEN p.kind='public_paper_grade_performance_v1' THEN p.document->'bySport' ELSE '{}'::jsonb END) kv
 WHERE p.versions=1
 UNION ALL
 SELECT p.generated_at,v->>'sport',v
 FROM preferred p CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN p.kind='public_paper_grade_sport_summary_v1' THEN p.document->'sports' ELSE '[]'::jsonb END) v
 WHERE p.versions=1
), typed AS (
 SELECT e.generated_at,e.sport,x.rows,x.correct,x.incorrect,x.decided,x.pending,x.push,x.void,
        x."noDirection" AS no_direction,x.brier,x."logLoss" AS log_loss,x."probabilityRows" AS probability_rows,
        count(*) OVER(PARTITION BY e.sport) AS occurrences
 FROM entries e CROSS JOIN LATERAL jsonb_to_record(e.row) AS x(
 rows bigint,correct bigint,incorrect bigint,decided bigint,pending bigint,push bigint,void bigint,"noDirection" bigint,
 brier numeric,"logLoss" numeric,"probabilityRows" bigint)
 WHERE e.sport IN ('NBA','NHL','NFL')
)
SELECT generated_at,sport,rows,correct,incorrect,decided,pending,push,void,no_direction,brier,log_loss,probability_rows,
 CASE WHEN decided>0 THEN correct::numeric/decided ELSE NULL END AS directional_hit_rate,
 true AS research_only,false AS model_approved
FROM typed WHERE occurrences=1 AND least(rows,correct,incorrect,decided,pending,push,void,no_direction)>=0
 AND rows=decided+pending+push+void+no_direction AND decided=correct+incorrect
 AND (brier IS NULL OR brier BETWEEN 0 AND 1)
 AND (log_loss IS NULL OR (log_loss>=0 AND log_loss<'Infinity'::numeric))
 AND (probability_rows IS NULL OR probability_rows BETWEEN 0 AND rows);
REVOKE ALL ON public_research.sport_grading_summary FROM PUBLIC;
GRANT USAGE ON SCHEMA public_research TO pn_website_read;
GRANT SELECT ON public_research.sport_grading_summary TO pn_website_read;
