import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildDashboard, forecastWeeks, parseCsv, parseTime } from './compute.ts'

const here = new URL('.', import.meta.url)
const csv = readFileSync(new URL('../public/sample.csv', here), 'utf-8')
const py = JSON.parse(readFileSync(new URL('../data/dashboard.json', here), 'utf-8'))

test('見本の CSV から、Python と同じ指標が出る（見通しは乱数が違うので ±1週）', () => {
  const { items, errors } = parseCsv(csv)
  assert.deepEqual(errors, [])
  const { data } = buildDashboard(items, py.as_of)
  assert.ok(data)
  assert.equal(data.teams.length, py.teams.length)
  data.teams.forEach((t, k) => {
    const p = py.teams[k]
    for (const key of ['team', 'done', 'cycle_days_p50', 'cycle_days_p85', 'throughput_recent_avg', 'wip', 'wip_oldest_days',
      'wip_over_p85', 'commit_done_rate', 'added_rate', 'remaining'] as const) {
      assert.equal(t[key], p[key], `${p.team} ${key}`)
    }
    assert.deepEqual(t.series.cycle_days, p.series.cycle_days)
    assert.deepEqual(t.series.weekly_done, p.series.weekly_done)
    assert.deepEqual(t.series.wip.map((w) => [w.id, w.age]), p.series.wip.map((w: { id: number; age: number }) => [w.id, w.age]))
    assert.deepEqual(t.series.sprints, p.series.sprints)
    for (const q of ['50', '85', '95']) assert.ok(Math.abs(t.forecast_weeks![q] - p.forecast_weeks[q]) <= 1, `${p.team} 見通し ${q}`)
  })
})

test('日付の形: 日だけ・時刻つき・スラッシュ・空・読めない', () => {
  assert.equal(parseTime('2026-06-01'), Date.UTC(2026, 5, 1))
  assert.equal(parseTime('2026/6/1 09:30'), Date.UTC(2026, 5, 1, 9, 30))
  assert.equal(parseTime(''), null)
  assert.ok(Number.isNaN(parseTime('きのう')))
})

test('おかしな行は飛ばして理由を返す・列が足りなければ読まない', () => {
  const r = parseCsv('id,created,started,done\n1,2026-06-01,2026-06-02,2026-06-04\n2,2026-06-01,,2026-06-03\n3,x,,\n4,2026-06-01,2026-06-05,2026-06-02\n')
  assert.equal(r.items.length, 1)
  assert.equal(r.errors.length, 3)
  assert.match(parseCsv('id,created\n1,2026-06-01\n').errors[0], /列がない/)
})

test('小さな例: 手計算と合う（チームの列なし・スプリントの列なし）', () => {
  // 1: 6/2 → 6/5 = 4日、2: 6/3 → 6/3 = 1日、3: 6/4 着手で 6/10 時点 7日目、4: 未着手
  const { items } = parseCsv('id,created,started,done\n1,2026-05-31,2026-06-02,2026-06-05\n2,2026-05-31,2026-06-03,2026-06-03\n3,2026-05-31,2026-06-04,\n4,2026-06-03,,\n')
  const { data } = buildDashboard(items, '2026-06-10')
  const t = data!.teams[0]
  assert.equal(t.team, 'チーム')
  assert.deepEqual(t.series.cycle_days, [1, 4]) // 完了した日の順
  assert.deepEqual(t.series.weekly_done, [{ week: '2026-06-01', n: 2 }, { week: '2026-06-08', n: 0 }])
  assert.deepEqual(t.series.wip.map((w) => w.age), [7])
  assert.equal(t.remaining, 2)
  assert.deepEqual(t.series.sprints, [])
})

test('時点を省くと、データの最後の日になる', () => {
  const { items } = parseCsv('id,created,started,done\n1,2026-05-31,2026-06-02,2026-06-05\n2,2026-05-31,2026-06-03,\n')
  assert.equal(buildDashboard(items).data!.as_of, '2026-06-05')
})

test('見通し: 毎週5件なら12件は3週・完了0件だけなら出さない', () => {
  assert.deepEqual(forecastWeeks([5, 5], 12), { '50': 3, '85': 3, '95': 3 })
  assert.equal(forecastWeeks([0, 0], 3), null)
})
