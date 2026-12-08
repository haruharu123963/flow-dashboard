"""表から読んだ数字を、画面に出す形にする計算（SQL に置きにくいもの）。"""
from __future__ import annotations

import math
import random


def percentile(values: list[float], p: float) -> float:
    """p 分位（0〜100）。小さい方から数えて p% に当たる値（最近接順位法）。

    例: 1〜10 の 85% → 順位 ceil(0.85*10)=9 → 9。サイクルタイムの「85% はこの日数以内」に使う。
    """
    if not values:
        raise ValueError("値がない")
    xs = sorted(values)
    rank = max(1, math.ceil(p / 100 * len(xs)))
    return xs[rank - 1]


def forecast_weeks(weekly_done: list[int], remaining: int, trials: int = 10_000, seed: int = 0) -> dict[int, int]:
    """残り remaining 件が終わるまでの週数を、過去の週ごとの完了数から引き直して試す（モンテカルロ）。

    返り値は {50: 週数, 85: 週数, 95: 週数}。「85% の確率でこの週数以内に終わる」と読む。
    過去がすべて0件なら終わらないので ValueError。
    """
    if remaining <= 0:
        return {50: 0, 85: 0, 95: 0}
    if not weekly_done or sum(weekly_done) == 0:
        raise ValueError("完了の実績がないので見通しを出せない")
    rng = random.Random(seed)
    results = []
    for _ in range(trials):
        done, weeks = 0, 0
        while done < remaining:
            done += rng.choice(weekly_done)
            weeks += 1
        results.append(weeks)
    return {p: percentile(results, p) for p in (50, 85, 95)}
