import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ringMark, type MarkPoint } from './teachassist.ts'

const HEIGHT = 200
const PAD = { top: 16, right: 44, bottom: 14, left: 34 }

/** Clean y-axis ticks around the data (steps of 2, 5 or 10, kept within 0–100). */
function yScale(points: MarkPoint[]) {
  const marks = points.map((p) => p.mark)
  const lo = Math.min(...marks)
  const hi = Math.max(...marks)
  const span = Math.max(hi - lo, 4)
  const step = span <= 8 ? 2 : span <= 20 ? 5 : 10
  const min = Math.max(0, Math.floor((lo - span * 0.15) / step) * step)
  const max = Math.min(100, Math.ceil((hi + span * 0.15) / step) * step)
  const ticks: number[] = []
  for (let t = min; t <= max + 1e-9; t += step) ticks.push(t)
  return { min, max: max === min ? min + step : max, ticks }
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(1)}`

/** Course mark after each assignment: one line, crosshair + readout on hover, table view. */
export function MarkChart({ points }: { points: MarkPoint[] }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [active, setActive] = useState<number | null>(null)
  const [table, setTable] = useState(false)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [table])

  const first = points[0]
  const last = points[points.length - 1]
  const total = last.mark - first.mark

  const { min, max, ticks } = yScale(points)
  const plotW = width - PAD.left - PAD.right
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const x = (i: number) => PAD.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW)
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * plotH

  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.mark).toFixed(1)}`).join('')
  const area = `${line}L${x(points.length - 1).toFixed(1)},${PAD.top + plotH}L${x(0).toFixed(1)},${PAD.top + plotH}Z`

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - box.left) / box.width) * width
    const i = points.length === 1 ? 0 : Math.round(((px - PAD.left) / plotW) * (points.length - 1))
    setActive(Math.max(0, Math.min(points.length - 1, i)))
  }

  function onKey(e: KeyboardEvent<SVGSVGElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const d = e.key === 'ArrowRight' ? 1 : -1
    setActive((a) => Math.max(0, Math.min(points.length - 1, (a ?? (d > 0 ? -1 : points.length)) + d)))
  }

  const hover = active != null ? points[active] : null
  // The readout sits inside the plot, beside the crosshair, on whichever side has room.
  const tipOnLeft = active != null && x(active) > width / 2
  const tipStyle = active == null ? {} : tipOnLeft
    ? { right: width - x(active) + 10, top: PAD.top }
    : { left: x(active) + 10, top: PAD.top }

  return (
    <section className="trend">
      <div className="trend-head">
        <div>
          <h3>Mark over time</h3>
          <p>
            After each assignment · {ringMark(first.mark)}% → {ringMark(last.mark)}%
            {points.length > 1 && <span className={total > 0 ? 'up' : total < 0 ? 'down' : ''}> ({signed(total)})</span>}
          </p>
        </div>
        <button className="link-btn inline" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? 'Show graph' : 'Show table'}
        </button>
      </div>

      {table ? (
        <table className="trend-table">
          <thead><tr><th>Assignment</th><th>Mark after</th><th>Change</th></tr></thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={i}>
                <td>{p.name}</td>
                <td>{ringMark(p.mark)}%</td>
                <td>{p.change == null ? '—' : signed(p.change)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="trend-plot" ref={wrap}>
          <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" tabIndex={0}
            aria-label={`Course mark after each of ${points.length} assignments, from ${ringMark(first.mark)}% to ${ringMark(last.mark)}%. Use the arrow keys to step through.`}
            onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setActive(null)}
            onKeyDown={onKey} onBlur={() => setActive(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line className="trend-grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
                <text className="trend-tick" x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="central">{t}</text>
              </g>
            ))}
            <path className="trend-area" d={area} />
            <path className="trend-line" d={line} />
            {active != null && <line className="trend-cross" x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} />}
            {points.length <= 40 && points.map((p, i) => (
              <circle key={i} className={i === active ? 'trend-dot active' : 'trend-dot'} cx={x(i)} cy={y(p.mark)}
                r={i === active || i === points.length - 1 ? 4.5 : 3} />
            ))}
            <text className="trend-end" x={x(points.length - 1) + 9} y={y(last.mark)} dominantBaseline="central">
              {ringMark(last.mark)}
            </text>
          </svg>
          {hover && (
            <div className="trend-tip" style={tipStyle} role="status">
              <strong>{ringMark(hover.mark)}%</strong>
              {hover.change != null && (
                <span className={hover.change > 0 ? 'up' : hover.change < 0 ? 'down' : ''}>{signed(hover.change)}</span>
              )}
              <small>after {hover.name}</small>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
