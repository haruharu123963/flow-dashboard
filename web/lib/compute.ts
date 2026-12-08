// 「自分のデータで試す」: CSV（作業項目1件 = 1行）から、Python と同じ指標をブラウザの中で計算する。
// データは外に送らない。定義は flowdash/sql/models.sql・flowdash/cli.py と同じにする（テストで突き合わせる）。
import type { Dashboard, Sprint, Team, Wip } from './logic.ts'

export type Item = {
  id: string
  team: string
  created: number // ミリ秒（UTC）
  started: number | null
  done: number | null
  sprint: string
  sprintStart: number | null
  sprintEnd: number | null
}

export const CSV_COLUMNS = ['id', 'team', 'created', 'started', 'done', 'sprint', 'sprint_start', 'sprint_end'] as const
const REQUIRED = ['id', 'created', 'started', 'done'] as const
const DAY = 86_400_000
const RECENT_WEEKS = 8

/** CSV の1行を区切る（" で囲んだ値・その中の , と "" に対応） */
function splitLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out.map((v) => v.trim())
}

/** 2026-06-01 か 2026-06-01T09:00:00（時差の指定なしは UTC とみなす）→ ミリ秒。空は null、読めなければ NaN */
export function parseTime(v: string): number | null {
  if (v === '') return null
  const m = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (!m) return NaN
  const [, y, mo, d, h = '0', mi = '0', s = '0'] = m
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)
}

export type ParseResult = { items: Item[]; errors: string[] }

/** CSV の文字列 → 作業項目。直せない行は飛ばし、理由を errors に入れる（最初の10件まで） */
export function parseCsv(text: string): ParseResult {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '')
  const errors: string[] = []
  if (lines.length < 2) return { items: [], errors: ['見出しの行とデータの行が要る'] }
  const head = splitLine(lines[0]).map((h) => h.toLowerCase())
  const missing = REQUIRED.filter((c) => !head.includes(c))
  if (missing.length) return { items: [], errors: [`列がない: ${missing.join(', ')}`] }
  const col = (row: string[], name: string) => {
    const i = head.indexOf(name)
    return i < 0 ? '' : row[i] ?? ''
  }
  const items: Item[] = []
  lines.slice(1).forEach((line, k) => {
    const row = splitLine(line)
    const n = k + 2
    const created = parseTime(col(row, 'created'))
    const started = parseTime(col(row, 'started'))
    const done = parseTime(col(row, 'done'))
    const ss = parseTime(col(row, 'sprint_start'))
    const se = parseTime(col(row, 'sprint_end'))
    const bad = [['created', created], ['started', started], ['done', done], ['sprint_start', ss], ['sprint_end', se]]
      .filter(([, v]) => Number.isNaN(v)).map(([c]) => c)
    if (!col(row, 'id')) bad.unshift('id')
    if (created === null) bad.push('created')
    if (done !== null && started === null) bad.push('started（done があるのに空）')
    if (started !== null && done !== null && done < started) bad.push('done が started より前')
    if (bad.length) {
      if (errors.length < 10) errors.push(`${n}行目: ${bad.join(', ')}`)
      return
    }
    items.push({
      id: col(row, 'id'), team: col(row, 'team') || 'チーム', created: created as number,
      started, done, sprint: col(row, 'sprint'), sprintStart: ss, sprintEnd: se,
    })
  })
  return { items, errors }
}

const dayOf = (ms: number) => Math.floor(ms / DAY)
const mondayOf = (day: number) => day - ((day + 3) % 7) // 1970-01-01 は木曜
const iso = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)

export function percentile(values: number[], p: number): number {
  const xs = [...values].sort((a, b) => a - b)
  return xs[Math.max(1, Math.ceil((p / 100) * xs.length)) - 1]
}

/** 同じ seed なら同じ並びになる乱数（mulberry32） */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 残り remaining 件が終わる週数（モンテカルロ）。実績が0件だけなら null */
export function forecastWeeks(weekly: number[], remaining: number, trials = 10_000, seed = 0): Record<string, number> | null {
  if (remaining <= 0) return { '50': 0, '85': 0, '95': 0 }
  if (weekly.length === 0 || weekly.every((n) => n === 0)) return null
  const r = rng(seed)
  const res: number[] = []
  for (let t = 0; t < trials; t++) {
    let done = 0
    let w = 0
    while (done < remaining) { done += weekly[Math.floor(r() * weekly.length)]; w++ }
    res.push(w)
  }
  return { '50': percentile(res, 50), '85': percentile(res, 85), '95': percentile(res, 95) }
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d

function teamMetrics(team: string, items: Item[], asOf: number): Team | null {
  const doneItems = items.filter((i) => i.started !== null && i.done !== null)
  if (doneItems.length === 0) return null
  const cycle = doneItems
    .map((i) => ({ i, days: dayOf(i.done!) - dayOf(i.started!) + 1 }))
    .sort((a, b) => a.i.done! - b.i.done! || a.i.id.localeCompare(b.i.id, undefined, { numeric: true }))
    .map((x) => x.days)

  // 週ごとの完了数（着手の最初の週 〜 時点の週。0件の週も入れる）
  const first = mondayOf(Math.min(...items.filter((i) => i.started !== null).map((i) => dayOf(i.started!))))
  const last = mondayOf(dayOf(asOf))
  const counts = new Map<number, number>()
  for (const i of doneItems) {
    const w = mondayOf(dayOf(i.done!))
    counts.set(w, (counts.get(w) ?? 0) + 1)
  }
  const weekly: { week: string; n: number }[] = []
  for (let w = first; w <= last; w += 7) weekly.push({ week: iso(w), n: counts.get(w) ?? 0 })
  const recent = weekly.slice(0, -1).slice(-RECENT_WEEKS).map((w) => w.n)

  const p50 = percentile(cycle, 50)
  const p85 = percentile(cycle, 85)
  const wip: Wip[] = items
    .filter((i) => i.started !== null && i.done === null)
    .map((i) => ({ id: Number(i.id) || 0, state: 'Active', age: dayOf(asOf) - dayOf(i.started!) + 1 }))
    .sort((a, b) => b.age - a.age || a.id - b.id)
  const remaining = items.filter((i) => i.done === null).length

  // スプリント（列があるものだけ）
  const bySprint = new Map<string, Item[]>()
  for (const i of items) {
    if (!i.sprint || i.sprintStart === null || i.sprintEnd === null) continue
    bySprint.set(i.sprint, [...(bySprint.get(i.sprint) ?? []), i])
  }
  const sprints: Sprint[] = [...bySprint.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, xs]) => {
      const start = xs[0].sprintStart!
      const end = xs[0].sprintEnd!
      const committed = xs.filter((i) => i.created <= start)
      return {
        iteration: name,
        committed: committed.length,
        committed_done: committed.filter((i) => i.done !== null && i.done < end).length,
        added: xs.length - committed.length,
        in_progress: end > asOf,
      }
    })
  const closed = sprints.filter((s) => !s.in_progress)
  const c = closed.reduce((a, s) => a + s.committed, 0)

  return {
    team,
    done: cycle.length,
    cycle_days_p50: p50,
    cycle_days_p85: p85,
    throughput_recent_avg: recent.length ? round(recent.reduce((a, b) => a + b, 0) / recent.length, 1) : 0,
    wip: wip.length,
    wip_oldest_days: wip.length ? wip[0].age : 0,
    wip_over_p85: wip.filter((w) => w.age > p85).length,
    commit_done_rate: c ? round(closed.reduce((a, s) => a + s.committed_done, 0) / c, 2) : 0,
    added_rate: c ? round(closed.reduce((a, s) => a + s.added, 0) / c, 2) : 0,
    remaining,
    forecast_weeks: forecastWeeks(recent, remaining) as Record<string, number>,
    series: { cycle_days: cycle, weekly_done: weekly, wip, sprints },
  }
}

/** 作業項目 → 画面のデータ。時点は指定がなければデータの最後の日（その日の 0 時） */
export function buildDashboard(items: Item[], asOfIso?: string): { data: Dashboard | null; skipped: string[] } {
  if (items.length === 0) return { data: null, skipped: [] }
  const times = items.flatMap((i) => [i.created, i.started, i.done].filter((t): t is number => t !== null))
  const asOf = asOfIso ? parseTime(asOfIso)! : dayOf(Math.max(...times)) * DAY
  const teams = [...new Set(items.map((i) => i.team))].sort()
  const out: Team[] = []
  const skipped: string[] = []
  for (const t of teams) {
    const m = teamMetrics(t, items.filter((i) => i.team === t), asOf)
    if (m) out.push(m)
    else skipped.push(`${t}（終わった作業がない）`)
  }
  return { data: out.length ? { as_of: iso(dayOf(asOf)), recent_weeks: RECENT_WEEKS, teams: out } : null, skipped }
}
