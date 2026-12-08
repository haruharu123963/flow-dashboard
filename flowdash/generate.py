"""架空のボードのデータを作る。

形は Azure DevOps の「Reporting Work Item Revisions」の返り値（values の配列。
1件 = ある作業項目のある版）に寄せている。本物の API から取る口に差し替えやすくするため。
状態の名前は Azure DevOps の標準の Agile のひな形（New → Active → Resolved → Closed）。

チームごとに「場面」を変え、指標で違いが見えるようにする。
- 安定: 毎スプリント、約束した分をおおむね終える
- 途中で増える: スプリントの途中で仕事が足される
- 滞留が多い: レビュー（Resolved）で止まりやすい
"""
from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

STATES = ["New", "Active", "Resolved", "Closed"]


@dataclass(frozen=True)
class TeamScenario:
    name: str
    planned_per_sprint: tuple[int, int]  # スプリントの初めに約束する件数の幅
    added_per_sprint: tuple[int, int]  # 途中で足す件数の幅
    active_days: tuple[int, int]  # 着手 → レビューの日数の幅
    review_days: tuple[int, int]  # レビュー → 完了の日数の幅
    stuck_rate: float  # レビューで長く止まる割合
    stuck_days: tuple[int, int]


TEAMS = [
    TeamScenario("チームA（安定）", (6, 8), (0, 1), (1, 4), (0, 1), 0.05, (3, 6)),
    TeamScenario("チームB（途中で増える）", (6, 8), (3, 5), (1, 5), (0, 2), 0.10, (3, 8)),
    TeamScenario("チームC（滞留が多い）", (5, 7), (0, 2), (2, 5), (1, 3), 0.35, (6, 15)),
]

SPRINT_DAYS = 14


def _iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def generate(start: datetime, sprints: int, seed: int = 0, teams=TEAMS) -> list[dict]:
    """作業項目の版の一覧を返す。同じ seed なら同じ結果。"""
    rng = random.Random(seed)
    revisions: list[dict] = []
    next_id = 1
    for team in teams:
        for s in range(sprints):
            s_start = start + timedelta(days=s * SPRINT_DAYS)
            iteration = f"Sprint {s + 1:02d}"
            planned = rng.randint(*team.planned_per_sprint)
            added = rng.randint(*team.added_per_sprint)
            for k in range(planned + added):
                is_added = k >= planned
                # 約束した分はスプリントの前日に作り、足した分は途中で作る
                created = s_start - timedelta(days=1) if not is_added else s_start + timedelta(days=rng.randint(2, 9))
                created += timedelta(hours=9)
                started = max(created, s_start + timedelta(hours=9)) + timedelta(days=rng.randint(0, 6))
                resolved = started + timedelta(days=rng.randint(*team.active_days))
                review = rng.randint(*team.review_days)
                if rng.random() < team.stuck_rate:
                    review = rng.randint(*team.stuck_days)
                closed = resolved + timedelta(days=review)
                item_type = "Bug" if rng.random() < 0.2 else "User Story"
                times = [created, started, resolved, closed]
                for rev, (state, t) in enumerate(zip(STATES, times), start=1):
                    revisions.append({
                        "id": next_id,
                        "rev": rev,
                        "fields": {
                            "System.WorkItemType": item_type,
                            "System.Title": f"{item_type} {next_id}",
                            "System.State": state,
                            "System.ChangedDate": _iso(t),
                            "System.CreatedDate": _iso(created),
                            "System.AreaPath": f"Demo\\{team.name}",
                            "System.IterationPath": f"Demo\\{iteration}",
                        },
                    })
                next_id += 1
    return revisions


def drop_future(revisions: list[dict], as_of: datetime) -> list[dict]:
    """as_of より後の版を消す（その時点では仕掛かり中のものを残すため）。"""
    cut = _iso(as_of)
    return [r for r in revisions if r["fields"]["System.ChangedDate"] <= cut]


def default_dataset(seed: int = 0) -> tuple[list[dict], list[dict], datetime]:
    """約半年分（13スプリント）。最後のスプリントの途中で切り、仕掛かりを残す。"""
    start = datetime(2026, 6, 1, tzinfo=timezone.utc)  # 月曜
    as_of = start + timedelta(days=13 * SPRINT_DAYS - 7)
    return drop_future(generate(start, 13, seed), as_of), iterations(start, 13), as_of


def iterations(start: datetime, sprints: int) -> list[dict]:
    """スプリントの期間。本物では Azure DevOps のイテレーションの開始日・終了日に当たる。"""
    return [
        {
            "iteration": f"Demo\\Sprint {s + 1:02d}",
            "start": _iso(start + timedelta(days=s * SPRINT_DAYS)),
            "end": _iso(start + timedelta(days=(s + 1) * SPRINT_DAYS)),
        }
        for s in range(sprints)
    ]
