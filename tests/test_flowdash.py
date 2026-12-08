"""手計算で答えが分かる小さな例で、SQL と計算を確かめる。"""
from datetime import datetime, timezone

import duckdb
import pytest

from flowdash.cli import summarize
from flowdash.generate import default_dataset, generate
from flowdash.load import load
from flowdash.metrics import forecast_weeks, percentile


def rev(id_, n, state, changed, created, team="X", iteration="Demo\\Sprint 01"):
    return {"id": id_, "rev": n, "fields": {
        "System.WorkItemType": "User Story", "System.Title": f"t{id_}", "System.State": state,
        "System.ChangedDate": changed, "System.CreatedDate": created,
        "System.AreaPath": f"Demo\\{team}", "System.IterationPath": iteration}}


C = "2026-05-31T09:00:00Z"  # スプリントの前日に作った = 約束した分
SMALL = [
    # 1: 6/2 着手 → 6/5 完了 = 4日（両端を含む）
    rev(1, 1, "New", C, C), rev(1, 2, "Active", "2026-06-02T10:00:00Z", C),
    rev(1, 3, "Resolved", "2026-06-04T10:00:00Z", C), rev(1, 4, "Closed", "2026-06-05T10:00:00Z", C),
    # 2: 6/3 着手 → 6/3 完了 = 1日
    rev(2, 1, "New", C, C), rev(2, 2, "Active", "2026-06-03T09:00:00Z", C),
    rev(2, 3, "Closed", "2026-06-03T18:00:00Z", C),
    # 3: 6/4 着手、まだ終わっていない。6/10 時点で 7日目
    rev(3, 1, "New", C, C), rev(3, 2, "Active", "2026-06-04T09:00:00Z", C),
    # 4: スプリント中（6/3）に足した。未着手
    rev(4, 1, "New", "2026-06-03T09:00:00Z", "2026-06-03T09:00:00Z"),
]
SPRINTS = [{"iteration": "Demo\\Sprint 01", "start": "2026-06-01T00:00:00Z", "end": "2026-06-15T00:00:00Z"}]
AS_OF = datetime(2026, 6, 10, 12, tzinfo=timezone.utc)


@pytest.fixture
def con():
    c = duckdb.connect()
    load(c, SMALL, SPRINTS, AS_OF)
    return c


def test_cycle_time(con):
    assert con.execute("SELECT id, cycle_days FROM mart_cycle_time ORDER BY id").fetchall() == [(1, 4), (2, 1)]


def test_throughput_includes_zero_weeks(con):
    rows = con.execute("SELECT CAST(week_start AS VARCHAR), done_count FROM mart_throughput_weekly ORDER BY 1").fetchall()
    assert rows == [("2026-06-01", 2), ("2026-06-08", 0)]


def test_wip_age(con):
    assert con.execute("SELECT id, age_days FROM mart_wip_age").fetchall() == [(3, 7)]


def test_sprint_plan(con):
    assert con.execute("SELECT committed, added, committed_done FROM mart_sprint_plan").fetchall() == [(3, 1, 2)]


def test_percentile():
    assert percentile(list(range(1, 11)), 85) == 9
    assert percentile(list(range(1, 11)), 50) == 5
    assert percentile([7], 85) == 7
    with pytest.raises(ValueError):
        percentile([], 50)


def test_forecast_constant_throughput():
    # 毎週5件なら、12件は必ず3週（5+5+5）
    assert forecast_weeks([5, 5, 5], 12) == {50: 3, 85: 3, 95: 3}


def test_forecast_edges():
    assert forecast_weeks([1], 0) == {50: 0, 85: 0, 95: 0}
    with pytest.raises(ValueError):
        forecast_weeks([0, 0], 3)


def test_forecast_spread_is_ordered():
    f = forecast_weeks([0, 2, 5, 8], 30)
    assert f[50] <= f[85] <= f[95]


def test_generate_is_reproducible_and_ordered():
    start = datetime(2026, 6, 1, tzinfo=timezone.utc)
    a, b = generate(start, 2, seed=1), generate(start, 2, seed=1)
    assert a == b
    by_id = {}
    for r in a:
        by_id.setdefault(r["id"], []).append(r["fields"]["System.ChangedDate"])
    assert all(ts == sorted(ts) for ts in by_id.values())


def test_scenarios_show_up_in_summary():
    revisions, sprints, as_of = default_dataset(0)
    c = duckdb.connect()
    load(c, revisions, sprints, as_of)
    s = {t["team"]: t for t in summarize(c)}
    a, b, cc = s["チームA（安定）"], s["チームB（途中で増える）"], s["チームC（滞留が多い）"]
    assert b["added_rate"] > a["added_rate"]  # 途中で増えるチームは追加が多い
    assert cc["cycle_days_p85"] > a["cycle_days_p85"]  # 滞留が多いチームは 85% の線が長い


def test_summary_rates_skip_sprint_in_progress():
    # 6/10 時点で Sprint 01（6/1〜6/15）は進行中 → 達成率に入れない。Sprint 00 は終わっている
    sprints = [{"iteration": "Demo\\Sprint 00", "start": "2026-05-18T00:00:00Z", "end": "2026-06-01T00:00:00Z"}] + SPRINTS
    old = [rev(9, 1, "New", "2026-05-17T09:00:00Z", "2026-05-17T09:00:00Z", iteration="Demo\\Sprint 00"),
           rev(9, 2, "Active", "2026-05-19T09:00:00Z", "2026-05-17T09:00:00Z", iteration="Demo\\Sprint 00"),
           rev(9, 3, "Closed", "2026-05-21T09:00:00Z", "2026-05-17T09:00:00Z", iteration="Demo\\Sprint 00"),
           rev(10, 1, "New", "2026-05-17T09:00:00Z", "2026-05-17T09:00:00Z", iteration="Demo\\Sprint 00")]
    c = duckdb.connect()
    load(c, SMALL + old, sprints, AS_OF)
    t = summarize(c)[0]
    assert t["commit_done_rate"] == 0.5  # Sprint 00: 約束2件のうち1件。Sprint 01 の 2/3 は入らない
    assert t["added_rate"] == 0.0
