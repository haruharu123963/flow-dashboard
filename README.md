# チームの流れダッシュボード（flow-dashboard）

開発チームのボード（作業項目）の動きから、**計画どおりに進んでいるか・残りはいつ終わりそうか**を見るダッシュボード。

> A flow-metrics dashboard for team boards: cycle time, throughput, aging WIP, sprint commitment, and Monte Carlo "when will it be done" forecasts. Python + DuckDB pipeline, Next.js (App Router) static UI. All data is synthetic.

![PC の画面](docs/screenshot-pc.png)

## 何が分かるか

| 画面 | 答える問い |
| --- | --- |
| 要点・終わる日の見通し | 残りの N 件は、50%・85%・95% の確率でいつまでに終わるか（過去の週の完了数から1万回引き直すモンテカルロ） |
| サイクルタイムの分布 | 着手から完了まで、たいてい何日か（平均でなく 50%・85% の線で見る） |
| 週ごとの完了数 | チームが1週に出せる量と、そのばらつき |
| 止まっている作業 | 仕掛かり中のものが、いつもの日数（50%・85% の線）を超えていないか。遅れを終わる前に見つける |
| スプリントの約束と実績 | 初めに約束した分をどれだけ終えたか・途中でどれだけ足されたか |
| チームを比べる | 上の数字をチームごとに並べる |

「いつ終わる？」に1つの日付でなく確率で答えるのが、このダッシュボードの中心。考え方は流れの指標（Daniel S. Vacanti『Actionable Agile Metrics for Predictability』・Scrum.org の Kanban Guide）による。

## 自分のデータで試す

画面の「自分のデータで試す」を開き、CSV を読み込むと、自分のチームの数字で同じ画面が出る。**ファイルはブラウザの中だけで計算し、どこにも送らない。**

1. 画面の「ひな形の CSV」を落とす（見本のデータ入り）
2. 同じ列で、自分の作業項目を1行1件で書く

| 列 | 要るか | 中身 |
| --- | --- | --- |
| id | 要る | 作業項目の番号 |
| created | 要る | 作った日（`2026-06-01` か `2026-06-01T09:00:00`） |
| started | 要る（空でもよい） | 着手した日。未着手なら空 |
| done | 要る（空でもよい） | 終わった日。終わっていなければ空 |
| team | あれば | チーム名。なければ1チームとして扱う |
| sprint・sprint_start・sprint_end | あれば | スプリント名と期間。あれば「約束と実績」が出る |

- Azure DevOps ならクエリの結果を CSV に書き出し、作成日・着手日（Activated Date）・完了日（Closed Date）を上の列名に直すのが近道（列の名前は使っているひな形で違うことがある）
- 時点はデータの中の最後の日にする。読めない行は飛ばし、何行目かを画面に出す

## 構成

```
① 架空データの生成（Python）
   チーム3つ × 13スプリント（約半年）。Azure DevOps の作業項目の版（revisions）と同じ形の JSON
        ↓
② 取り込み（Python）→ DuckDB
   raw（届いたまま）→ staging（作業項目ごとに整える）→ marts（指標）の3段の SQL
        ↓
③ 指標をまとめて web/data/dashboard.json に書く
        ↓
④ 画面（Next.js 16 の App Router・静的な書き出し）
   ビルドのときに JSON を読み、サーバーも DB も要らない HTML にする
```

- データは**すべて架空**。3チームに「安定」「途中で仕事が増える」「レビューで滞留しやすい」という場面を与えて作り、指標にその違いが出ることをテストで確かめている
- 取り込みは Azure DevOps の形を読むので、本物の API（Reporting Work Item Revisions）から取る口に差し替えられる作り
- SQL は DuckDB で動かしている。Snowflake などに移すときは `count(*) FILTER`・`generate_series`・週の始まりの設定を直す見込み（未確認）

## 指標の定義

- サイクルタイム: 最初に `Active` になった日 → 最初に `Closed` になった日。両端を含む暦の日数
- 週の完了数: 月曜始まりの週ごと。0件の週も0として数える（見通しで0の週を落とさないため）
- 見通し: 直近8週（途中の週を除く）の週の完了数から、残りの件数に届くまで引き直す。1万回の週数の 50%・85%・95% 点
- 約束の達成: スプリントの開始前からあった作業項目のうち、終了日までに `Closed` になった割合。進行中のスプリントは除く
- 判定の境目（目安）: 仕掛かりは 50% の線を超えたら ▲注意・85% を超えたら ✕遅れ。約束の達成は 9割以上 ●・7割以上 ▲。途中の追加は 2割以下 ●・4割以下 ▲

## 動かし方

```bash
# データと指標（Python 3.12 以上・uv）
uv run flowdash build    # out/flow.duckdb・out/summary.json・web/data/dashboard.json を作る
uv run pytest -q

# 画面（Node.js 22 以上）
cd web
npm ci
npm test                 # 画面の計算のテスト
npx next dev             # http://localhost:3000
npx next build           # web/out/ に静的な HTML
```

## テスト

- Python（`tests/`）: 手計算で答えが分かる小さな例（4件の作業項目）で、サイクルタイム・0件の週・仕掛かりの日数・約束と追加を確かめる。モンテカルロは「毎週5件なら12件は必ず3週」のような答えの決まる例で見る
- 画面（`web/lib/logic.test.ts`）: 日付の足し算（月・年またぎ）、判定の境目、進行中のスプリントを除くこと、要点の文
- 読み込み（`web/lib/compute.test.ts`）: 見本の CSV をブラウザ側の計算に通し、Python と DuckDB で出した数字と一致することを確かめる（見通しは乱数が違うので ±1週）。読めない日付・列の不足・手計算の小さな例も見る
- 画面の計算・判定はすべて `web/lib/logic.ts` に出し、部品（React）には置かない

## ライセンス

MIT
