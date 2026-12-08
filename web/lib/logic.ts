// 画面の計算（並べ替え・判定・言い回し）。画面の部品から外に出し、node のテストで見る。
// ここは import を持たない（node --test でそのまま読めるように）。

export type Sprint = { iteration: string; committed: number; committed_done: number; added: number; in_progress: boolean }
export type Wip = { id: number; state: string; age: number }
export type Team = {
  team: string
  done: number
  cycle_days_p50: number
  cycle_days_p85: number
  throughput_recent_avg: number
  wip: number
  wip_oldest_days: number
  wip_over_p85: number
  commit_done_rate: number
  added_rate: number
  remaining: number
  forecast_weeks: Record<string, number> | null // 完了の実績が0件だけなら null
  series: { cycle_days: number[]; weekly_done: { week: string; n: number }[]; wip: Wip[]; sprints: Sprint[] }
}
export type Dashboard = { as_of: string; recent_weeks: number; teams: Team[] }

/** 日数ごとの件数（1日〜最大日数まで、0件の日も入れる） */
export function histogram(values: number[]): { day: number; n: number }[] {
  if (values.length === 0) return []
  const max = Math.max(...values)
  const out = Array.from({ length: max }, (_, i) => ({ day: i + 1, n: 0 }))
  for (const v of values) if (v >= 1) out[v - 1].n++
  return out
}

/** YYYY-MM-DD に日数を足す（時差の影響を受けないよう UTC で計算） */
export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** 2026-12-14 → 12/14 */
export function md(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${Number(m)}/${Number(d)}`
}

/** 見通しの週数 → 終わる日（時点から週数×7日） */
export function forecastDate(asOf: string, weeks: number): string {
  return addDays(asOf, weeks * 7)
}

export type Status = 'ok' | 'watch' | 'late'

/** 仕掛かりの経過日数の判定。85% の線を超えた = 遅れ、50% を超えた = 注意 */
export function wipStatus(age: number, p50: number, p85: number): Status {
  if (age > p85) return 'late'
  if (age > p50) return 'watch'
  return 'ok'
}

export const STATUS_LABEL: Record<Status, { mark: string; text: string }> = {
  ok: { mark: '●', text: 'ふつう' },
  watch: { mark: '▲', text: '注意' },
  late: { mark: '✕', text: '遅れ' },
}

/** 約束の達成率の判定（終わったスプリントの平均）。9割以上 = よい、7割以上 = 注意、それ未満 = 悪い */
export function commitStatus(rate: number): Status {
  if (rate >= 0.9) return 'ok'
  if (rate >= 0.7) return 'watch'
  return 'late'
}

/** 途中で足した割合の判定。2割以下 = よい、4割以下 = 注意 */
export function addedStatus(rate: number): Status {
  if (rate <= 0.2) return 'ok'
  if (rate <= 0.4) return 'watch'
  return 'late'
}

/** スプリントごとの達成率。進行中は null（まだ決まらない） */
export function sprintRate(s: Sprint): number | null {
  if (s.in_progress || s.committed === 0) return null
  return s.committed_done / s.committed
}

/** 終わったスプリントだけの達成率（合計で割る） */
export function closedCommitRate(sprints: Sprint[]): number | null {
  const closed = sprints.filter((s) => !s.in_progress)
  const c = closed.reduce((a, s) => a + s.committed, 0)
  return c === 0 ? null : closed.reduce((a, s) => a + s.committed_done, 0) / c
}

export function pct(r: number): string {
  return `${Math.round(r * 100)}%`
}

/** 要点の1文 */
export function headline(t: Team, asOf: string): string {
  if (t.remaining === 0) return '残りの作業はない'
  if (!t.forecast_weeks) return `残り ${t.remaining} 件。直近の週に完了がなく、見通しは出せない`
  const w85 = t.forecast_weeks['85']
  const w50 = t.forecast_weeks['50']
  return `残り ${t.remaining} 件は、85% の確率で ${md(forecastDate(asOf, w85))} まで（${w85}週）、半々なら ${md(forecastDate(asOf, w50))} までに終わる見込み`
}
