"""`uv run flowdash build`: 架空データを作り、DuckDB に入れ、チームごとの指標をまとめて出す。"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import duckdb

from .generate import default_dataset
from .load import load
from .metrics import forecast_weeks, percentile

RECENT_WEEKS = 8  # 見通しに使う直近の週数


def series(con: duckdb.DuckDBPyConnection, team: str) -> dict:
    """画面のグラフに使う細かい数字（表から読んだまま）。"""
    q = lambda sql: con.execute(sql, [team]).fetchall()
    return {
        "cycle_days": [r[0] for r in q("SELECT cycle_days FROM mart_cycle_time WHERE team = ? ORDER BY done_date, id")],
        "weekly_done": [{"week": str(w), "n": n} for w, n in q(
            "SELECT week_start, done_count FROM mart_throughput_weekly WHERE team = ? ORDER BY week_start")],
        "wip": [{"id": i, "state": st, "age": a} for i, st, a in q(
            "SELECT id, current_state, age_days FROM mart_wip_age WHERE team = ? ORDER BY age_days DESC, id")],
        "sprints": [{"iteration": it.split("\\")[-1], "committed": c, "committed_done": d, "added": ad, "in_progress": ip}
                    for it, c, ad, d, ip in q(
            "SELECT m.iteration, m.committed, m.added, m.committed_done, p.sprint_end > r.as_of"
            " FROM mart_sprint_plan m JOIN sprint_periods p ON p.iteration = m.iteration CROSS JOIN run_info r"
            " WHERE m.team = ? ORDER BY m.iteration")],
    }


def write_items_csv(con: duckdb.DuckDBPyConnection, path: Path) -> None:
    """作業項目1件 = 1行の CSV（画面の「自分のデータで試す」のひな形と見本を兼ねる）。"""
    import csv
    rows = con.execute("""
        SELECT s.id, s.team, s.created_at, s.started_at, s.done_at,
               p.iteration, p.sprint_start, p.sprint_end
        FROM stg_items s LEFT JOIN sprint_periods p ON p.iteration = s.first_iteration
        ORDER BY s.id""").fetchall()
    fmt = lambda t: "" if t is None else t.strftime("%Y-%m-%dT%H:%M:%S")
    path.parent.mkdir(exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["id", "team", "created", "started", "done", "sprint", "sprint_start", "sprint_end"])
        for i, team, c, st, d, it, ss, se in rows:
            w.writerow([i, team, fmt(c), fmt(st), fmt(d), (it or "").split("\\")[-1], fmt(ss), fmt(se)])


def summarize(con: duckdb.DuckDBPyConnection) -> list[dict]:
    teams = [r[0] for r in con.execute("SELECT DISTINCT team FROM stg_items ORDER BY team").fetchall()]
    out = []
    for t in teams:
        cycle = [r[0] for r in con.execute("SELECT cycle_days FROM mart_cycle_time WHERE team = ?", [t]).fetchall()]
        weekly = [r[0] for r in con.execute(
            "SELECT done_count FROM mart_throughput_weekly WHERE team = ? ORDER BY week_start", [t]).fetchall()]
        # 最後の週は途中までなので除く
        recent = weekly[:-1][-RECENT_WEEKS:]
        wip = [r[0] for r in con.execute("SELECT age_days FROM mart_wip_age WHERE team = ?", [t]).fetchall()]
        remaining = con.execute("SELECT count(*) FROM stg_items WHERE team = ? AND done_at IS NULL", [t]).fetchone()[0]
        # 進行中のスプリントはまだ決まらないので、達成率と追加の割合から外す
        closed = [s for s in series(con, t)["sprints"] if not s["in_progress"]]
        committed = sum(s["committed"] for s in closed)
        committed_done = sum(s["committed_done"] for s in closed)
        added = sum(s["added"] for s in closed)
        out.append({
            "team": t,
            "done": len(cycle),
            "cycle_days_p50": percentile(cycle, 50),
            "cycle_days_p85": percentile(cycle, 85),
            "throughput_recent_avg": round(sum(recent) / len(recent), 1),
            "wip": len(wip),
            "wip_oldest_days": max(wip) if wip else 0,
            "wip_over_p85": sum(1 for a in wip if a > percentile(cycle, 85)),
            "commit_done_rate": round(committed_done / committed, 2),
            "added_rate": round(added / committed, 2),
            "remaining": remaining,
            "forecast_weeks": forecast_weeks(recent, remaining),
            "series": series(con, t),
        })
    return out


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="flowdash")
    ap.add_argument("command", choices=["build"])
    ap.add_argument("--out", default="out")
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args(argv)

    out = Path(args.out)
    out.mkdir(exist_ok=True)
    revisions, sprints, as_of = default_dataset(args.seed)
    con = duckdb.connect(str(out / "flow.duckdb"))
    load(con, revisions, sprints, as_of)
    summary = summarize(con)
    (out / "summary.json").write_text(
        json.dumps({"as_of": as_of.date().isoformat(), "teams": [{k: v for k, v in t.items() if k != "series"} for t in summary]}, ensure_ascii=False, indent=2),
        encoding="utf-8")
    web = Path(__file__).resolve().parent.parent / "web" / "data"
    if web.parent.exists():
        web.mkdir(exist_ok=True)
        (web / "dashboard.json").write_text(
            json.dumps({"as_of": as_of.date().isoformat(), "recent_weeks": RECENT_WEEKS, "teams": summary},
                       ensure_ascii=False, indent=1),
            encoding="utf-8")
        write_items_csv(con, web.parent / "public" / "sample.csv")
    print(f"時点 {as_of.date()}（版 {len(revisions)} 件）")
    for s in summary:
        f = s["forecast_weeks"]
        print(f"- {s['team']}: 完了 {s['done']} 件 / サイクルタイム 50% {s['cycle_days_p50']}日・85% {s['cycle_days_p85']}日"
              f" / 週の完了 {s['throughput_recent_avg']} 件 / 仕掛かり {s['wip']} 件（最長 {s['wip_oldest_days']}日・85%超え {s['wip_over_p85']} 件）"
              f" / 約束の達成 {s['commit_done_rate']:.0%}・追加 {s['added_rate']:.0%}"
              f" / 残り {s['remaining']} 件は 50% で{f[50]}週・85% で{f[85]}週")


if __name__ == "__main__":
    main()
