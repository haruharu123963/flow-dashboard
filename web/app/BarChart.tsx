'use client'

import { useEffect, useRef, useState } from 'react'

export type Bar = { label: string; value: number; tip: string; muted?: boolean }
type Props = {
  bars: Bar[]
  /** 縦の点線（棒の位置に引く。例: 50%・85% の線） */
  markers?: { index: number; label: string }[]
  /** 横の点線（値の高さに引く。例: 平均。説明はグラフの下の文に書く） */
  hLine?: { value: number }
  /** x 軸の文字を何本おきに出すか */
  every?: number
  yMax?: number
  yFormat?: (v: number) => string
  ariaLabel: string
}

const H = 220
const PAD = { l: 36, r: 12, t: 24, b: 28 }

/** 1系列の棒グラフ。棒に触れる・選ぶと値が出る */
export default function BarChart({ bars, markers = [], hLine, every = 1, yMax, yFormat = String, ariaLabel }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  // 描く幅 = 置き場の実際の幅（スマホで文字が縮まないように）
  const ref = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(640)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const max = yMax ?? Math.max(1, ...bars.map((b) => b.value), hLine?.value ?? 0)
  const iw = W - PAD.l - PAD.r
  const ih = H - PAD.t - PAD.b
  const step = iw / Math.max(1, bars.length)
  const bw = Math.max(2, Math.min(28, step - 2)) // 棒どうしに 2px のすき間
  const y = (v: number) => PAD.t + ih - (v / max) * ih
  const cx = (i: number) => PAD.l + step * i + step / 2
  const ticks = [0, max / 2, max]

  return (
    <div className="chart" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
            <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end">{yFormat(Math.round(t * 10) / 10)}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const h = Math.max(0, PAD.t + ih - y(b.value))
          const r = Math.min(4, bw / 2, h)
          const x0 = cx(i) - bw / 2
          const top = y(b.value)
          // 上の角だけ丸める（下は軸に付ける）
          const d = h <= 0 ? '' : `M${x0},${PAD.t + ih} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + bw - r} Q${x0 + bw},${top} ${x0 + bw},${top + r} V${PAD.t + ih} Z`
          return (
            <g key={i}>
              <rect
                className="hit" x={PAD.l + step * i} y={PAD.t} width={step} height={ih} tabIndex={0}
                aria-label={b.tip}
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => setHover(i)}
              />
              <path className={b.muted ? 'bar muted' : 'bar'} d={d} pointerEvents="none" />
              {i % every === 0 && (
                <text x={cx(i)} y={H - 8} textAnchor="middle">{b.label}</text>
              )}
            </g>
          )
        })}
        <line className="axis" x1={PAD.l} x2={W - PAD.r} y1={PAD.t + ih} y2={PAD.t + ih} />
        {markers.map((m, k) => (
          <g key={m.label}>
            <line className="ref" x1={cx(m.index)} x2={cx(m.index)} y1={PAD.t - 4} y2={PAD.t + ih} />
            {/* 1本目は線の左、2本目からは右に書く（線が近くても文字が重ならないように） */}
            <text className="ref-label" x={cx(m.index) + (k === 0 ? -4 : 4)} y={PAD.t - 8} textAnchor={k === 0 ? 'end' : 'start'}>{m.label}</text>
          </g>
        ))}
        {hLine && (
          <g>
            <line className="ref" x1={PAD.l} x2={W - PAD.r} y1={y(hLine.value)} y2={y(hLine.value)} />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${(cx(hover) / W) * 100}%`, top: `${(y(bars[hover].value) / H) * 100}%` }}>
          {bars[hover].tip}
        </div>
      )}
    </div>
  )
}
