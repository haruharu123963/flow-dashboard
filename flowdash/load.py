"""版の一覧（Azure DevOps の形）を DuckDB に入れ、指標の表を作る。"""
from __future__ import annotations

from datetime import datetime
from pathlib import Path

import duckdb

SQL_DIR = Path(__file__).parent / "sql"


def _ts(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ")


def _team(area_path: str) -> str:
    return area_path.split("\\")[-1]


def load(con: duckdb.DuckDBPyConnection, revisions: list[dict], sprints: list[dict], as_of: datetime) -> None:
    """raw の表に入れ、models.sql で staging と marts を作る。"""
    con.execute("""
        CREATE OR REPLACE TABLE raw_revisions (
            id INTEGER, rev INTEGER, changed_at TIMESTAMP, created_at TIMESTAMP,
            state VARCHAR, team VARCHAR, item_type VARCHAR, iteration VARCHAR
        )""")
    rows = [
        (
            r["id"], r["rev"],
            _ts(f["System.ChangedDate"]), _ts(f["System.CreatedDate"]),
            f["System.State"], _team(f["System.AreaPath"]),
            f["System.WorkItemType"], f["System.IterationPath"],
        )
        for r in revisions
        for f in [r["fields"]]
    ]
    if rows:
        con.executemany("INSERT INTO raw_revisions VALUES (?, ?, ?, ?, ?, ?, ?, ?)", rows)
    con.execute("CREATE OR REPLACE TABLE sprint_periods (iteration VARCHAR, sprint_start TIMESTAMP, sprint_end TIMESTAMP)")
    if sprints:
        con.executemany(
            "INSERT INTO sprint_periods VALUES (?, ?, ?)",
            [(s["iteration"], _ts(s["start"]), _ts(s["end"])) for s in sprints],
        )
    con.execute("CREATE OR REPLACE TABLE run_info (as_of TIMESTAMP)")
    con.execute("INSERT INTO run_info VALUES (?)", [as_of.replace(tzinfo=None)])
    con.execute((SQL_DIR / "models.sql").read_text(encoding="utf-8"))
