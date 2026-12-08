import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDays, addedStatus, closedCommitRate, commitStatus, forecastDate, headline, histogram, md, sprintRate, wipStatus,
  type Team,
} from './logic.ts'

test('histogram: 0件の日も入る', () => {
  assert.deepEqual(histogram([1, 3, 3]), [{ day: 1, n: 1 }, { day: 2, n: 0 }, { day: 3, n: 2 }])
  assert.deepEqual(histogram([]), [])
})

test('addDays と forecastDate: 月またぎ・年またぎ', () => {
  assert.equal(addDays('2026-11-23', 8), '2026-12-01')
  assert.equal(addDays('2026-12-28', 7), '2027-01-04')
  assert.equal(forecastDate('2026-11-23', 3), '2026-12-14')
  assert.equal(md('2026-12-04'), '12/4')
})

test('wipStatus: 境目は「超えたら」', () => {
  assert.equal(wipStatus(5, 5, 9), 'ok')
  assert.equal(wipStatus(6, 5, 9), 'watch')
  assert.equal(wipStatus(9, 5, 9), 'watch')
  assert.equal(wipStatus(10, 5, 9), 'late')
})

test('commitStatus と addedStatus の境目', () => {
  assert.equal(commitStatus(0.9), 'ok')
  assert.equal(commitStatus(0.89), 'watch')
  assert.equal(commitStatus(0.69), 'late')
  assert.equal(addedStatus(0.2), 'ok')
  assert.equal(addedStatus(0.41), 'late')
})

test('進行中のスプリントは達成率に入れない', () => {
  const s = [
    { iteration: 'Sprint 01', committed: 4, committed_done: 3, added: 0, in_progress: false },
    { iteration: 'Sprint 02', committed: 6, committed_done: 6, added: 1, in_progress: false },
    { iteration: 'Sprint 03', committed: 5, committed_done: 0, added: 0, in_progress: true },
  ]
  assert.equal(sprintRate(s[2]), null)
  assert.equal(sprintRate(s[0]), 0.75)
  assert.equal(closedCommitRate(s), 0.9) // (3+6)/(4+6)
})

test('headline: 見通しの日付が入る', () => {
  const t = { remaining: 6, forecast_weeks: { '50': 2, '85': 3, '95': 3 } } as unknown as Team
  assert.equal(headline(t, '2026-11-23'), '残り 6 件は、85% の確率で 12/14 まで（3週）、半々なら 12/7 までに終わる見込み')
  assert.equal(headline({ ...t, remaining: 0 }, '2026-11-23'), '残りの作業はない')
})
