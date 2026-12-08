'use client'

import { useState } from 'react'
import BarChart from './BarChart'
import { buildDashboard, parseCsv } from '../lib/compute'
import {
  STATUS_LABEL, addedStatus, closedCommitRate, commitStatus, forecastDate, headline, histogram, md, pct, sprintRate,
  wipStatus, type Dashboard as Data, type Status, type Team,
} from '../lib/logic'

function Mark({ s, text }: { s: Status; text?: string }) {
  return <span className={`status ${s}`}>{STATUS_LABEL[s].mark} {text ?? STATUS_LABEL[s].text}</span>
}

function Cards({ t }: { t: Team }) {
  const rate = closedCommitRate(t.series.sprints)
  const late = t.series.wip.filter((w) => wipStatus(w.age, t.cycle_days_p50, t.cycle_days_p85) === 'late').length
  return (
    <div className="cards" data-testid="cards">
      <div className="card">
        <div className="label">サイクルタイム（85%）</div>
        <div className="value">{t.cycle_days_p85}日</div>
        <div className="note">着手から完了まで。半分は {t.cycle_days_p50}日以内</div>
      </div>
      <div className="card">
        <div className="label">週の完了数</div>
        <div className="value">{t.throughput_recent_avg}件</div>
        <div className="note">直近の週の平均</div>
      </div>
      <div className="card">
        <div className="label">仕掛かり</div>
        <div className="value">{t.wip}件</div>
        <div className="note">
          {late > 0 ? <Mark s="late" text={`85% の線を超えた ${late}件`} /> : <Mark s="ok" text="85% の線を超えたものはない" />}
        </div>
      </div>
      <div className="card">
        <div className="label">約束の達成</div>
        <div className="value">{rate === null ? '—' : pct(rate)}</div>
        <div className="note">
          {rate !== null && <Mark s={commitStatus(rate)} />}　途中の追加 {pct(t.added_rate)} <Mark s={addedStatus(t.added_rate)} />
        </div>
      </div>
    </div>
  )
}

function Forecast({ t, asOf }: { t: Team; asOf: string }) {
  const f = t.forecast_weeks
  if (!f) return <p>直近の週に完了がなく、見通しは出せない</p>
  return (
    <div className="table-wrap">
      <table data-testid="forecast">
        <thead><tr><th>確率</th><th className="num">週数</th><th>終わる日</th></tr></thead>
        <tbody>
          {(['50', '85', '95'] as const).map((p) => (
            <tr key={p}>
              <td>{p}%</td>
              <td className="num">{f[p]}週</td>
              <td>{md(forecastDate(asOf, f[p]))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CycleTime({ t }: { t: Team }) {
  const h = histogram(t.series.cycle_days)
  return (
    <>
      <BarChart
        ariaLabel="サイクルタイムの分布"
        bars={h.map((b) => ({ label: `${b.day}`, value: b.n, tip: `${b.day}日: ${b.n}件` }))}
        markers={[
          { index: t.cycle_days_p50 - 1, label: `50% ${t.cycle_days_p50}日` },
          { index: t.cycle_days_p85 - 1, label: `85% ${t.cycle_days_p85}日` },
        ]}
        every={h.length > 16 ? 2 : 1}
      />
      <p className="sub">横は日数、縦は件数。点線は 50% と 85% の線</p>
      <details>
        <summary>表で見る</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th className="num">日数</th><th className="num">件数</th></tr></thead>
            <tbody>{h.map((b) => <tr key={b.day}><td className="num">{b.day}</td><td className="num">{b.n}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </>
  )
}

function Throughput({ t, recentWeeks }: { t: Team; recentWeeks: number }) {
  const w = t.series.weekly_done
  return (
    <>
      <BarChart
        ariaLabel="週ごとの完了数"
        bars={w.map((x, i) => {
          const last = i === w.length - 1
          return { label: md(x.week), value: x.n, muted: last, tip: `${md(x.week)}の週: ${x.n}件${last ? '（途中）' : ''}` }
        })}
        hLine={{ value: t.throughput_recent_avg }}
        every={4}
      />
      <p className="sub">点線は直近{recentWeeks}週の平均（{t.throughput_recent_avg}件）。日付は週の初め（月曜）。薄い棒は途中の週</p>
      <details>
        <summary>表で見る</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>週</th><th className="num">完了</th></tr></thead>
            <tbody>{w.map((x) => <tr key={x.week}><td>{x.week}</td><td className="num">{x.n}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </>
  )
}

function Wip({ t }: { t: Team }) {
  if (t.series.wip.length === 0) return <p>仕掛かりはない</p>
  return (
    <div className="table-wrap">
      <table data-testid="wip">
        <thead><tr><th className="num">番号</th><th>状態</th><th className="num">経過日数</th><th>判定</th></tr></thead>
        <tbody>
          {t.series.wip.map((w) => (
            <tr key={w.id}>
              <td className="num">{w.id}</td>
              <td>{w.state === 'Active' ? '作業中' : w.state === 'Resolved' ? 'レビュー待ち' : w.state}</td>
              <td className="num">{w.age}日</td>
              <td><Mark s={wipStatus(w.age, t.cycle_days_p50, t.cycle_days_p85)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sub">▲ はサイクルタイムの 50%（{t.cycle_days_p50}日）、✕ は 85%（{t.cycle_days_p85}日）を超えたもの</p>
    </div>
  )
}

function Sprints({ t }: { t: Team }) {
  const s = t.series.sprints
  return (
    <>
      <BarChart
        ariaLabel="スプリントごとの約束の達成率"
        bars={s.map((x) => {
          const r = sprintRate(x)
          const name = x.iteration.replace('Sprint ', 'S')
          return {
            label: name,
            value: r ?? 0,
            tip: r === null ? `${name}: 進行中` : `${name}: 約束 ${x.committed}件のうち ${x.committed_done}件（${pct(r)}）・追加 ${x.added}件`,
          }
        })}
        yMax={1}
        yFormat={(v) => pct(v)}
        every={2}
      />
      <details>
        <summary>表で見る</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>スプリント</th><th className="num">約束</th><th className="num">終えた</th><th className="num">途中の追加</th><th className="num">達成率</th></tr></thead>
            <tbody>
              {s.map((x) => {
                const r = sprintRate(x)
                return (
                  <tr key={x.iteration}>
                    <td>{x.iteration}</td><td className="num">{x.committed}</td><td className="num">{x.committed_done}</td>
                    <td className="num">{x.added}</td><td className="num">{r === null ? '進行中' : pct(r)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}

function Compare({ teams }: { teams: Team[] }) {
  return (
    <div className="table-wrap">
      <table data-testid="compare" className="wide">
        <thead>
          <tr><th>チーム</th><th className="num">85% の日数</th><th className="num">週の完了</th><th className="num">仕掛かり</th><th>約束の達成</th><th>途中の追加</th></tr>
        </thead>
        <tbody>
          {teams.map((t) => {
            const r = closedCommitRate(t.series.sprints)
            return (
              <tr key={t.team}>
                <td>{t.team}</td>
                <td className="num">{t.cycle_days_p85}日</td>
                <td className="num">{t.throughput_recent_avg}件</td>
                <td className="num">{t.wip}件</td>
                <td>{r === null ? '—' : <Mark s={commitStatus(r)} text={pct(r)} />}</td>
                <td><Mark s={addedStatus(t.added_rate)} text={pct(t.added_rate)} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

/** 自分の CSV を読み込む。計算はブラウザの中だけで、ファイルはどこにも送らない */
function Upload({ onLoad, onReset, mine }: { onLoad: (d: Data, name: string, notes: string[]) => void; onReset: () => void; mine: boolean }) {
  const [msg, setMsg] = useState<string[]>([])
  async function read(file: File) {
    const { items, errors } = parseCsv(await file.text())
    const { data, skipped } = buildDashboard(items)
    if (!data) {
      setMsg(['読み込めなかった', ...errors, ...skipped.map((s) => `飛ばしたチーム: ${s}`)])
      return
    }
    const notes = [
      `${items.length}件を読み込んだ`,
      ...(errors.length ? [`飛ばした行: ${errors.join(' / ')}`] : []),
      ...skipped.map((s) => `飛ばしたチーム: ${s}`),
    ]
    setMsg(notes)
    onLoad(data, file.name, notes)
  }
  return (
    <details className="upload" data-testid="upload">
      <summary>自分のデータで試す</summary>
      <ol>
        <li><a href={`${BASE}/sample.csv`} download="flow-dashboard-sample.csv" data-testid="template">ひな形の CSV</a> を落とし、同じ列で自分の作業項目を書く（1行 = 1件）</li>
        <li>要る列は id・created・started・done。team と sprint・sprint_start・sprint_end はあれば使う</li>
        <li>
          <label className="file">
            ファイルを選ぶ
            <input type="file" accept=".csv,text/csv" data-testid="file" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
          </label>
          {mine && <button type="button" className="ghost" onClick={() => { setMsg([]); onReset() }}>見本に戻す</button>}
        </li>
      </ol>
      <p className="sub">ファイルはこのブラウザの中だけで計算し、どこにも送らない。</p>
      {msg.length > 0 && <ul className="sub" data-testid="upload-msg">{msg.map((m) => <li key={m}>{m}</li>)}</ul>}
    </details>
  )
}

export default function Dashboard({ data: sample }: { data: Data }) {
  const [data, setData] = useState(sample)
  const [source, setSource] = useState<string | null>(null)
  const [i, setI] = useState(0)
  const t = data.teams[Math.min(i, data.teams.length - 1)]
  return (
    <main>
      <h1>チームの流れ</h1>
      <p className="sub" data-testid="source">時点 {data.as_of}・{source ? `あなたのデータ（${source}）` : '架空のデータ'}</p>
      <Upload
        mine={source !== null}
        onLoad={(d, name) => { setData(d); setSource(name); setI(0) }}
        onReset={() => { setData(sample); setSource(null); setI(0) }}
      />
      <div className="tabs" role="group" aria-label="チーム">
        {data.teams.map((x, k) => (
          <button key={x.team} aria-pressed={x.team === t.team} onClick={() => setI(k)} data-testid="team-tab">{x.team}</button>
        ))}
      </div>
      <p className="lead" data-testid="headline">{headline(t, data.as_of)}</p>
      <Cards t={t} />

      <h2>いつ終わるか</h2>
      <p className="sub">直近の週の完了数から1万回引き直した見通し</p>
      <Forecast t={t} asOf={data.as_of} />

      <h2>何日で終わるか</h2>
      <CycleTime t={t} />

      <h2>週ごとの完了数</h2>
      <Throughput t={t} recentWeeks={data.recent_weeks} />

      <h2>止まっている作業</h2>
      <Wip t={t} />

      <h2>スプリントの約束と実績</h2>
      <Sprints t={t} />

      <h2>チームを比べる</h2>
      <Compare teams={data.teams} />

      <footer>データは架空（チームの場面を作って生成）。指標は一般的な流れの指標（サイクルタイム・スループット・仕掛かりの日数）から作った。</footer>
    </main>
  )
}
