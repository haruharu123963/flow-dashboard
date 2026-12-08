-- 3段: raw（届いたまま）→ staging（作業項目ごとに整える）→ marts（指標）
-- DuckDB と Snowflake の両方で動く書き方に寄せる（差は README の「Snowflake に移すとき」）。

-- staging: 作業項目1件 = 1行。着手 = 最初に Active になった時刻、完了 = 最初に Closed になった時刻
CREATE OR REPLACE TABLE stg_items AS
SELECT
    id,
    max(team) AS team,
    max(item_type) AS item_type,
    min(created_at) AS created_at,
    min(CASE WHEN state = 'Active' THEN changed_at END) AS started_at,
    min(CASE WHEN state = 'Closed' THEN changed_at END) AS done_at,
    max_by(state, rev) AS current_state,
    min_by(iteration, rev) AS first_iteration
FROM raw_revisions
GROUP BY id;

-- marts: 完了した作業項目のサイクルタイム（着手日から完了日まで。両端を含む暦の日数）
CREATE OR REPLACE TABLE mart_cycle_time AS
SELECT
    id,
    team,
    item_type,
    CAST(done_at AS DATE) AS done_date,
    datediff('day', CAST(started_at AS DATE), CAST(done_at AS DATE)) + 1 AS cycle_days
FROM stg_items
WHERE started_at IS NOT NULL AND done_at IS NOT NULL;

-- marts: 週ごとの完了数（完了0件の週も0として出す。見通しの計算で0の週を落とさないため）
CREATE OR REPLACE TABLE mart_throughput_weekly AS
WITH bounds AS (
    SELECT team,
           min(date_trunc('week', CAST(started_at AS DATE))) AS first_week,
           max(date_trunc('week', CAST(as_of AS DATE))) AS last_week
    FROM stg_items CROSS JOIN run_info
    WHERE started_at IS NOT NULL
    GROUP BY team
),
weeks AS (
    SELECT b.team, CAST(w.week AS DATE) AS week_start
    FROM bounds b,
         LATERAL (SELECT unnest(generate_series(b.first_week, b.last_week, INTERVAL 7 DAY)) AS week) w
),
done AS (
    SELECT team, CAST(date_trunc('week', done_date) AS DATE) AS week_start, count(*) AS n
    FROM mart_cycle_time
    GROUP BY 1, 2
)
SELECT w.team, w.week_start, coalesce(d.n, 0) AS done_count
FROM weeks w LEFT JOIN done d ON d.team = w.team AND d.week_start = w.week_start;

-- marts: 仕掛かり（着手したが終わっていない）の経過日数。as_of の日を含む
CREATE OR REPLACE TABLE mart_wip_age AS
SELECT
    s.id,
    s.team,
    s.current_state,
    datediff('day', CAST(s.started_at AS DATE), CAST(r.as_of AS DATE)) + 1 AS age_days
FROM stg_items s CROSS JOIN run_info r
WHERE s.started_at IS NOT NULL AND s.done_at IS NULL;

-- marts: 計画と実績（スプリントの初めにあった分 = 約束、途中で作った分 = 追加）
CREATE OR REPLACE TABLE mart_sprint_plan AS
SELECT
    team,
    first_iteration AS iteration,
    count(*) FILTER (WHERE NOT added) AS committed,
    count(*) FILTER (WHERE added) AS added,
    count(*) FILTER (WHERE NOT added AND done_at IS NOT NULL AND done_at < sprint_end) AS committed_done
FROM (
    SELECT s.*,
           s.created_at > p.sprint_start AS added,
           p.sprint_end
    FROM stg_items s
    JOIN sprint_periods p ON p.iteration = s.first_iteration
)
GROUP BY 1, 2;
