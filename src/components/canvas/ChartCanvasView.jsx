import React from 'react'
import { Check, Copy, Download } from 'lucide-react'
import { cn } from '@/lib/utils'

const SERIES_COLORS = ['#38bdf8', '#f59e0b', '#34d399', '#a78bfa', '#fb7185', '#f97316']
const THEME_BG = {
  midnight: { bg: '#0b1220', card: '#121d33', ink: '#f8fafc', muted: '#94a3b8', grid: 'rgba(148,163,184,0.16)' },
  porcelain: { bg: '#f8fafc', card: '#ffffff', ink: '#0f172a', muted: '#475569', grid: 'rgba(15,23,42,0.12)' },
  lamp: { bg: '#181410', card: '#241d16', ink: '#fef3c7', muted: '#d6c7b2', grid: 'rgba(245,158,11,0.18)' },
  sage: { bg: '#101a16', card: '#172720', ink: '#ecfdf5', muted: '#a7f3d0', grid: 'rgba(52,211,153,0.18)' },
}

function escapeXml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildChartSvg({ title, subtitle, chartType, theme, labels, series, unit, note }) {
  const pal = THEME_BG[theme] || THEME_BG.midnight
  const W = 960
  const H = 560
  const padL = 78
  const padR = 40
  const padT = 104
  const padB = 96
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const allVals = series.flatMap((s) => s.values || []).filter((v) => Number.isFinite(v))
  const maxVal = Math.max(1, ...allVals) * 1.12
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect width="${W}" height="${H}" fill="${pal.bg}"/>`,
    `<rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="18" fill="${pal.card}" stroke="${pal.grid}"/>`,
    `<text x="56" y="64" fill="${pal.ink}" font-family="Inter,ui-sans-serif,system-ui,sans-serif" font-size="24" font-weight="700">${escapeXml(title || 'Chart')}</text>`,
  ]
  if (subtitle) {
    parts.push(`<text x="56" y="88" fill="${pal.muted}" font-family="Inter,ui-sans-serif,system-ui,sans-serif" font-size="13">${escapeXml(subtitle)}</text>`)
  }

  if (chartType === 'pie') {
    const vals = (series[0]?.values || []).map((v) => Math.max(0, Number(v) || 0))
    const total = Math.max(1e-6, vals.reduce((a, b) => a + b, 0))
    const cx = W * 0.36
    const cy = padT + plotH * 0.5
    const r = Math.min(plotW * 0.32, plotH * 0.44)
    let angle = -Math.PI / 2
    vals.forEach((v, i) => {
      const slice = (v / total) * Math.PI * 2
      const x1 = cx + Math.cos(angle) * r
      const y1 = cy + Math.sin(angle) * r
      const x2 = cx + Math.cos(angle + slice) * r
      const y2 = cy + Math.sin(angle + slice) * r
      const large = slice > Math.PI ? 1 : 0
      const color = SERIES_COLORS[i % SERIES_COLORS.length]
      parts.push(`<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${color}" stroke="${pal.card}" stroke-width="2"/>`)
      const ly = padT + 26 + i * 28
      const pct = Math.round((v / total) * 100)
      parts.push(`<rect x="${W * 0.63}" y="${ly - 12}" width="12" height="12" rx="3" fill="${color}"/>`)
      parts.push(`<text x="${W * 0.63 + 20}" y="${ly - 1}" fill="${pal.ink}" font-family="Inter,ui-sans-serif,system-ui,sans-serif" font-size="13">${escapeXml(labels[i] || `Item ${i + 1}`)} — ${v}${escapeXml(unit || '')} (${pct}%)</text>`)
      angle += slice
    })
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${(r * 0.48).toFixed(1)}" fill="${pal.card}"/>`)
  } else {
    // Horizontal gridlines
    for (let g = 0; g <= 4; g++) {
      const gy = padT + plotH - (g / 4) * plotH
      const val = ((g / 4) * maxVal).toFixed(maxVal >= 100 ? 0 : 1)
      parts.push(`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${padL + plotW}" y2="${gy.toFixed(1)}" stroke="${pal.grid}" stroke-dasharray="4 4"/>`)
      parts.push(`<text x="${padL - 10}" y="${(gy + 4).toFixed(1)}" text-anchor="end" fill="${pal.muted}" font-family="ui-monospace,monospace" font-size="11">${val}${escapeXml(unit || '')}</text>`)
    }
    const stepX = labels.length > 0 ? plotW / labels.length : plotW
    labels.forEach((lbl, i) => {
      const lx = padL + stepX * i + stepX / 2
      parts.push(`<text x="${lx.toFixed(1)}" y="${padT + plotH + 22}" text-anchor="middle" fill="${pal.muted}" font-family="Inter,ui-sans-serif,system-ui,sans-serif" font-size="12">${escapeXml(lbl)}</text>`)
    })

    if (chartType === 'bar') {
      const groupW = stepX * 0.68
      const barW = Math.max(8, groupW / Math.max(1, series.length) - 4)
      series.forEach((s, si) => {
        const color = s.color || SERIES_COLORS[si % SERIES_COLORS.length]
        ;(s.values || []).forEach((v, i) => {
          const h = Math.max(0, (v / maxVal) * plotH)
          const bx = padL + stepX * i + (stepX - groupW) / 2 + si * (barW + 4)
          const by = padT + plotH - h
          parts.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="5" fill="${color}"/>`)
        })
      })
    } else {
      series.forEach((s, si) => {
        const color = s.color || SERIES_COLORS[si % SERIES_COLORS.length]
        const pts = (s.values || []).map((v, i) => {
          const x = padL + stepX * i + stepX / 2
          const y = padT + plotH - Math.max(0, (v / maxVal) * plotH)
          return { x, y, v }
        })
        if (!pts.length) return
        const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
        if (chartType === 'area') {
          const areaD = `${d} L ${pts[pts.length - 1].x.toFixed(1)} ${padT + plotH} L ${pts[0].x.toFixed(1)} ${padT + plotH} Z`
          parts.push(`<path d="${areaD}" fill="${color}" fill-opacity="0.18"/>`)
        }
        parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`)
        pts.forEach((p) => {
          parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="${pal.card}" stroke="${color}" stroke-width="2.5"/>`)
        })
      })
    }

    // Legend
    let lx = 56
    series.forEach((s, si) => {
      const color = s.color || SERIES_COLORS[si % SERIES_COLORS.length]
      parts.push(`<rect x="${lx}" y="${H - 54}" width="11" height="11" rx="3" fill="${color}"/>`)
      parts.push(`<text x="${lx + 17}" y="${H - 44}" fill="${pal.ink}" font-family="Inter,ui-sans-serif,system-ui,sans-serif" font-size="12">${escapeXml(s.name)}</text>`)
      lx += 90 + (s.name?.length || 6) * 6.5
    })
  }

  if (note) {
    parts.push(`<text x="${W - 44}" y="${H - 44}" text-anchor="end" fill="${pal.muted}" font-family="Inter,ui-sans-serif,system-ui,sans-serif" font-size="11">${escapeXml(note)}</text>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

export function chartToMarkdown(artifact) {
  if (!artifact) return ''
  const header = ['Label', ...(artifact.series || []).map((s) => s.name)].join(' | ')
  const sep = ['---', ...(artifact.series || []).map(() => '---')].join(' | ')
  const rows = (artifact.labels || []).map((l, i) => [l, ...(artifact.series || []).map((s) => s.values?.[i] ?? 0)].join(' | '))
  return [`# ${artifact.title || 'Chart'}`, '', `| ${header} |`, `| ${sep} |`, ...rows.map((r) => `| ${r} |`)].join('\n')
}

export function ChartCanvasView({ artifact }) {
  const [chartType, setChartType] = React.useState(artifact?.chartType || 'bar')
  const [theme, setTheme] = React.useState(artifact?.theme || 'midnight')
  const [copied, setCopied] = React.useState(false)

  React.useEffect(() => {
    setChartType(artifact?.chartType || 'bar')
    setTheme(artifact?.theme || 'midnight')
  }, [artifact?.id])

  const svg = React.useMemo(
    () =>
      buildChartSvg({
        title: artifact?.title,
        subtitle: artifact?.subtitle,
        chartType,
        theme,
        labels: artifact?.labels || [],
        series: artifact?.series || [],
        unit: artifact?.unit || '',
        note: artifact?.note || '',
      }),
    [artifact, chartType, theme]
  )

  const [blobUrl, setBlobUrl] = React.useState('')
  React.useEffect(() => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    setBlobUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [svg])

  const copySvg = async () => {
    try {
      await navigator.clipboard.writeText(svg)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* ignore */
    }
  }

  const downloadSvg = () => {
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = `${(artifact?.title || 'chart').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`
    a.click()
  }

  return (
    <div className="flex h-full flex-col bg-[hsl(var(--bg))]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--ink))]/[0.08] bg-[hsl(var(--card))] px-3.5 py-2">
        <div className="flex items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--surface-2))] p-0.5">
          {['bar', 'line', 'area', 'pie'].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setChartType(t)}
              className={cn(
                'h-7 rounded-sm px-2.5 text-[0.72rem] font-medium capitalize',
                chartType === t ? 'bg-[hsl(var(--card))] text-ink shadow-soft' : 'text-soft hover:text-ink'
              )}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.09] bg-[hsl(var(--surface-2))] p-0.5">
            {['midnight', 'porcelain', 'lamp', 'sage'].map((th) => (
              <button
                key={th}
                type="button"
                onClick={() => setTheme(th)}
                className={cn(
                  'h-7 rounded-sm px-2 text-[0.7rem] capitalize',
                  theme === th ? 'bg-[hsl(var(--card))] text-ink shadow-soft' : 'text-soft hover:text-ink'
                )}
              >
                {th}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={copySvg}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[hsl(var(--ink))]/[0.1] bg-[hsl(var(--surface-2))] px-2 text-[0.72rem] text-soft hover:text-ink"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-[hsl(var(--accent))] px-2.5 text-[0.72rem] font-medium text-[hsl(var(--accent-foreground))]"
          >
            <Download className="h-3 w-3" />
            <span>.svg</span>
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-5">
        {blobUrl && (
          <img
            src={blobUrl}
            alt={artifact?.title || 'Data chart'}
            className="w-full max-w-[920px] rounded-xl border border-[hsl(var(--ink))]/[0.1] shadow-soft"
          />
        )}
      </div>
    </div>
  )
}

export default ChartCanvasView
