/**
 * DashboardPage — Executive KPI Overview.
 * Award-winning multi-angle analytics for top management.
 *
 * Panels:
 *   1. 5 KPI hero tiles with icons + colour coding
 *   2. Branch performance horizontal bar chart (top 10)
 *   3. Surplus / Loss distribution donut
 *   4. Top 5 performers vs Bottom 5 needs-attention table
 */
import { useState, useEffect }  from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend,
  PieChart, Pie, Cell, CartesianGrid,
  ScatterChart, Scatter, ZAxis,
  ReferenceLine,
} from 'recharts'
import { useLocaleStore }  from '@/store/localeStore'
import apiClient           from '@/api/client'

// ── palette ──────────────────────────────────────────────────
const C = {
  indigo:  '#6366f1',
  violet:  '#8b5cf6',
  emerald: '#10b981',
  amber:   '#f59e0b',
  rose:    '#f43f5e',
  sky:     '#0ea5e9',
  slate:   '#64748b',
}

function fmt(n) {
  if (n == null) return '—'
  const abs = Math.abs(Number(n))
  if (abs >= 1_000_000) return (Number(n) / 1_000_000).toFixed(1) + 'M'
  if (abs >= 1_000)     return (Number(n) / 1_000).toFixed(1)     + 'K'
  return Number(n).toLocaleString()
}
function fmtFull(n) {
  if (n == null) return '—'
  return Number(n).toLocaleString()
}

// ── KPI Card ─────────────────────────────────────────────────
function KpiTile({ icon, label, value, sub, subColor, gradient, textColor }) {
  return (
    <div className="relative overflow-hidden rounded-2xl p-5 flex flex-col gap-3 shadow-sm"
      style={{ background: gradient, border: '1px solid rgba(0,0,0,0.04)' }}>
      <div className="flex items-start justify-between">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center shadow-sm"
          style={{ background: 'rgba(255,255,255,0.25)' }}>
          {icon}
        </div>
        <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full"
          style={{ background: 'rgba(255,255,255,0.25)', color: textColor || 'white' }}>
          {label}
        </span>
      </div>
      <div>
        <p className="text-3xl font-black tracking-tight" style={{ color: textColor || 'white' }}>
          {value ?? '—'}
        </p>
        {sub && (
          <p className="text-xs mt-0.5 font-medium" style={{ color: subColor || 'rgba(255,255,255,0.7)' }}>
            {sub}
          </p>
        )}
      </div>
      {/* Decorative circle */}
      <div className="absolute -bottom-4 -right-4 w-20 h-20 rounded-full"
        style={{ background: 'rgba(255,255,255,0.08)' }} />
    </div>
  )
}

// ── Custom Tooltip ────────────────────────────────────────────
function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white rounded-xl shadow-xl border border-slate-100 px-4 py-3 text-sm min-w-[140px]">
      <p className="font-bold text-slate-700 mb-2">{label}</p>
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: p.color }} />
          <span className="text-slate-500">{p.name}:</span>
          <span className="font-semibold text-slate-700">{fmtFull(p.value)}</span>
        </div>
      ))}
    </div>
  )
}

// ── Donut centre label ────────────────────────────────────────
function DonutLabel({ cx, cy, total }) {
  return (
    <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle">
      <tspan x={cx} dy="-8" fontSize="22" fontWeight="800" fill="#0f172a">{total}</tspan>
      <tspan x={cx} dy="20" fontSize="10" fill="#94a3b8" fontWeight="600">BRANCHES</tspan>
    </text>
  )
}

// ── Section header ────────────────────────────────────────────
function SectionHeader({ title, sub, accent = C.indigo }) {
  return (
    <div className="flex items-center gap-3 mb-4">
      <div className="w-1 h-8 rounded-full" style={{ background: `linear-gradient(180deg, ${accent}, transparent)` }} />
      <div>
        <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wide">{title}</h2>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}

// ── Mini rank badge ────────────────────────────────────────────
function RankBadge({ rank, color }) {
  return (
    <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold text-white flex-shrink-0"
      style={{ background: color }}>
      {rank}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────
export default function DashboardPage() {
  const { period, locale } = useLocaleStore()

  const [summary,  setSummary]  = useState(null)
  const [branches, setBranches] = useState([])
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState('')

  useEffect(() => {
    setLoading(true)
    setError('')
    Promise.all([
      apiClient.get('/analytics/summary',  { params: { period, lang: locale } }),
      apiClient.get('/analytics/branches', { params: { period, lang: locale, sort_by: 'total', sort_dir: 'desc' } }),
    ])
      .then(([sumRes, branchRes]) => {
        setSummary(sumRes.data.data ?? sumRes.data)
        const raw = branchRes.data.data ?? branchRes.data.branches ?? []
        setBranches(Array.isArray(raw) ? raw : [])
      })
      .catch(err => setError(err.response?.data?.error || 'Failed to load dashboard'))
      .finally(() => setLoading(false))
  }, [period, locale])

  if (loading) return <LoadingScreen />
  if (error)   return <ErrorCard message={error} />

  const kpis       = summary?.kpis       || {}
  const highlights = summary?.highlights || {}

  // Branches sorted for charts
  // top10  — highest sale first (best revenue performers)
  // bottom10 — worst diff first (most urgent loss branches)
  const top10    = [...branches].sort((a, b) => (b.sale?.total ?? 0) - (a.sale?.total ?? 0)).slice(0, 10)
  const bottom10 = [...branches].sort((a, b) => (a.diff?.total ?? 0) - (b.diff?.total ?? 0)).slice(0, 10)
  const topBranches = top10

  // Donut: surplus vs loss vs balanced
  const surplusCount  = branches.filter(b => (b.diff?.total ?? 0) > 0).length
  const lossCount     = branches.filter(b => (b.diff?.total ?? 0) < 0).length
  const balancedCount = branches.filter(b => (b.diff?.total ?? 0) === 0).length

  const donutData = [
    { name: 'Surplus',  value: surplusCount,  color: C.emerald },
    { name: 'Loss',     value: lossCount,     color: C.rose    },
    { name: 'Balanced', value: balancedCount, color: C.slate   },
  ].filter(d => d.value > 0)

  // Bar chart: top 10 sorted by Sale descending — highest bar on left
  const barData = [...top10]
    .sort((a, b) => (b.sale?.total ?? 0) - (a.sale?.total ?? 0))
    .map(b => ({
      name: b.branchName ? b.branchName.slice(0, 10) : `B${b.bid}`,
      Sale: Math.abs(parseFloat(b.sale?.total) || 0),
      Diff: parseFloat(b.diff?.total) || 0,
    }))

  // ── Extra charts data ────────────────────────────────────────

  // 1. Branch Health — classify by diff sign; ring % = sale recovery score
  //    pct = (sale / (sale + abs(loss))) * 100  → 100% means no loss at all
  //    For surplus branches pct is capped at 100
  const allHealthCards = [...branches]
    .filter(b => parseFloat(b.sale?.total) > 0)
    .map(b => {
      const sale = Math.abs(parseFloat(b.sale?.total) || 0)
      const diff = parseFloat(b.diff?.total) || 0
      const loss = diff < 0 ? Math.abs(diff) : 0
      const pct  = sale > 0 ? Math.min(100, Math.max(1, Math.round((sale / (sale + loss)) * 100))) : 0
      return {
        bid:   b.bid,
        label: `B${b.bid}`,
        pct,
        diff,
        color: diff >= 0 ? C.emerald : pct >= 80 ? C.amber : C.rose,
      }
    })
  // Positive = diff >= 0, sorted best diff first
  const healthGood = allHealthCards
    .filter(c => c.diff >= 0)
    .sort((a, b) => b.diff - a.diff)
  // Negative = diff < 0, sorted worst diff first
  const healthBad  = allHealthCards
    .filter(c => c.diff < 0)
    .sort((a, b) => a.diff - b.diff)

  // 2. Loss intensity scatter — diff (y) vs sale (x), sized by absolute diff
  const scatterData = branches
    .filter(b => parseFloat(b.sale?.total))
    .map(b => ({
      name: b.branchName ? b.branchName.slice(0, 14) : `B${b.bid}`,
      x:    Math.abs(parseFloat(b.sale?.total) || 0),
      y:    parseFloat(b.diff?.total) || 0,
      z:    Math.max(8, Math.min(40, Math.abs(parseFloat(b.diff?.total) || 0) / 500 + 8)),
    }))

  // 3. Top 5 head-to-head — sorted by Sale desc so best performer is leftmost
  const radarTop5       = top10.slice(0, 5)
  const radarBottom5    = bottom10.slice(0, 5)
  const top5CompareData = [...radarTop5]
    .sort((a, b) => (b.sale?.total ?? 0) - (a.sale?.total ?? 0))
    .map(b => ({
      name: b.branchName ? b.branchName.slice(0, 12) : `B${b.bid}`,
      Sale: Math.abs(parseFloat(b.sale?.total) || 0),
      Diff: parseFloat(b.diff?.total) || 0,
    }))

  // 4. Sale Share — sorted by sale desc (#1 = biggest revenue contributor)
  const totalSaleAll = branches.reduce((s, b) => s + Math.abs(parseFloat(b.sale?.total) || 0), 0) || 1
  const shareData = [...branches]
    .sort((a, b) => (b.sale?.total ?? 0) - (a.sale?.total ?? 0))
    .slice(0, 12)
    .map((b, i) => {
      const sale = Math.abs(parseFloat(b.sale?.total) || 0)
      return {
        rank:  i + 1,
        name:  b.branchName ? b.branchName.slice(0, 14) : `Branch ${b.bid}`,
        Share: Math.round((sale / totalSaleAll) * 1000) / 10,
        sale,
      }
    })

  const periodLabel = period.charAt(0).toUpperCase() + period.slice(1)
  const diffPositive = (kpis.totalDiff ?? 0) >= 0

  return (
    <div className="space-y-6 max-w-screen-xl">

      {/* ── Header ─────────────────────────────────────── */}
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">
            Executive Dashboard
          </h1>
          <p className="text-sm text-slate-400 mt-0.5 font-medium">
            {periodLabel} Performance Overview · {branches.length} Branches
          </p>
        </div>
        <div className="hidden md:flex items-center gap-2 text-xs text-slate-400">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          Live Data
        </div>
      </div>

      {/* ── KPI Tiles ─────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
        <KpiTile
          gradient="linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)"
          icon={<svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>}
          label="Dispatched"
          value={fmt(kpis.totalDispatched)}
          sub={`Total stock sent`}
        />
        <KpiTile
          gradient="linear-gradient(135deg, #10b981 0%, #059669 100%)"
          icon={<svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
          label="Total Sale"
          value={fmt(kpis.totalSold)}
          sub={`Revenue collected`}
        />
        <KpiTile
          gradient={diffPositive
            ? 'linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)'
            : 'linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)'}
          icon={<svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>}
          label="Net Diff"
          value={(diffPositive && kpis.totalDiff > 0 ? '+' : '') + fmt(kpis.totalDiff)}
          sub={diffPositive ? 'Surplus — within target' : 'Loss — needs attention'}
        />
        <KpiTile
          gradient="linear-gradient(135deg, #f59e0b 0%, #d97706 100%)"
          icon={<svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>}
          label="Return Rate"
          value={kpis.returnRate != null ? `${Number(kpis.returnRate).toFixed(1)}%` : '—'}
          sub={`Stock unsold / dispatched`}
        />
        <KpiTile
          gradient="linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)"
          icon={<svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>}
          label="Branches"
          value={kpis.branchCount ?? branches.length}
          sub={`${surplusCount} surplus · ${lossCount} loss`}
        />
      </div>

      {/* ── Branch Health Strip ───────────────────────── */}
      {allHealthCards.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden"
          style={{ border: '1px solid rgba(0,0,0,0.04)' }}>

          {/* Positive row */}
          {healthGood.length > 0 && (
            <div className="flex items-center" style={{ borderBottom: healthBad.length > 0 ? '1px solid #f1f5f9' : 'none' }}>
              <div className="flex-shrink-0 w-20 px-3 py-2 flex flex-col justify-center"
                style={{ background: 'linear-gradient(135deg, #ecfdf5, #d1fae5)', borderRight: '2px solid #10b981' }}>
                <span className="text-[9px] font-black uppercase tracking-widest text-emerald-700">Positive</span>
                <span className="text-base font-black text-emerald-700 leading-tight">{healthGood.length}</span>
                <span className="text-[8px] text-emerald-600 font-semibold">branches</span>
              </div>
              <div className="flex gap-2 overflow-x-auto px-3 py-2 flex-1" style={{ scrollbarWidth: 'none' }}>
                {healthGood.map(c => <HealthChip key={c.bid} card={c} />)}
              </div>
            </div>
          )}

          {/* Negative row */}
          {healthBad.length > 0 && (
            <div className="flex items-center">
              <div className="flex-shrink-0 w-20 px-3 py-2 flex flex-col justify-center"
                style={{ background: 'linear-gradient(135deg, #fff1f2, #fecdd3)', borderRight: '2px solid #f43f5e' }}>
                <span className="text-[9px] font-black uppercase tracking-widest text-rose-700">Negative</span>
                <span className="text-base font-black text-rose-700 leading-tight">{healthBad.length}</span>
                <span className="text-[8px] text-rose-600 font-semibold">branches</span>
              </div>
              <div className="flex gap-2 overflow-x-auto px-3 py-2 flex-1" style={{ scrollbarWidth: 'none' }}>
                {healthBad.map(c => <HealthChip key={c.bid} card={c} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Charts Row ─────────────────────────────────── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">

        {/* Bar chart — top 10 branches */}
        <div className="xl:col-span-2 bg-white rounded-2xl p-5 shadow-sm"
          style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
          <SectionHeader title="Branch Performance" sub={`Top ${barData.length} branches · Sale vs Diff`} />
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={barData} margin={{ top: 4, right: 12, left: 0, bottom: 24 }}
              barCategoryGap="30%">
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} angle={-35}
                textAnchor="end" interval={0} />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 12, color: '#64748b' }} />
              <Bar dataKey="Sale" fill={C.indigo} radius={[4, 4, 0, 0]} />
              <Bar dataKey="Diff" fill={C.amber}  radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Donut — surplus vs loss */}
        <div className="bg-white rounded-2xl p-5 shadow-sm flex flex-col"
          style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
          <SectionHeader title="Branch Distribution" sub="Surplus · Loss · Balanced" accent={C.emerald} />
          <div className="flex-1 flex flex-col items-center justify-center gap-4">
            {donutData.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie data={donutData} cx="50%" cy="50%" innerRadius={55} outerRadius={80}
                      paddingAngle={3} dataKey="value" strokeWidth={0}
                      label={({ name, percent }) => percent > 0.05 ? `${(percent * 100).toFixed(0)}%` : ''}
                      labelLine={false}>
                      {donutData.map((entry, i) => (
                        <Cell key={i} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v, n) => [v + ' branches', n]} />
                  </PieChart>
                </ResponsiveContainer>
                {/* Legend */}
                <div className="grid grid-cols-3 gap-2 w-full">
                  {donutData.map((d, i) => (
                    <div key={i} className="flex flex-col items-center gap-1 p-2 rounded-xl"
                      style={{ background: d.color + '10' }}>
                      <span className="text-xl font-black" style={{ color: d.color }}>{d.value}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: d.color }}>{d.name}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-slate-300 text-sm">No branch data</p>
            )}
          </div>
        </div>
      </div>

      {/* ── Performers — Top 10 / Bottom 10 expandable ─── */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <PerformerPanel
          title="Top 10 Performers"
          sub="Highest sale · click any branch for AI item insights"
          accent={C.emerald}
          branches={top10}
          mode="top"
          period={period}
          locale={locale}
        />
        <PerformerPanel
          title="Bottom 10 — Needs Attention"
          sub="Highest loss · click to see what's dragging performance"
          accent={C.rose}
          branches={bottom10}
          mode="bottom"
          period={period}
          locale={locale}
        />
      </div>

      {/* ── Row 3: Risk Matrix (full width) ───────────── */}
      {branches.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">

          {/* Risk Matrix scatter */}
          <div className="bg-white rounded-2xl p-5 shadow-sm" style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
            <SectionHeader title="Risk Matrix" sub="Each dot = one branch · Right = high sale · Up = surplus · Down = loss" accent={C.rose} />
            <ResponsiveContainer width="100%" height={260}>
              <ScatterChart margin={{ top: 4, right: 16, bottom: 4, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis type="number" dataKey="x" name="Sale" tick={{ fontSize: 10, fill: '#94a3b8' }}
                  tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} label={{ value: 'Sale →', position: 'insideBottomRight', offset: -4, fontSize: 10, fill: '#94a3b8' }} />
                <YAxis type="number" dataKey="y" name="Diff" tick={{ fontSize: 10, fill: '#94a3b8' }}
                  tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} label={{ value: 'Diff', angle: -90, position: 'insideLeft', offset: 10, fontSize: 10, fill: '#94a3b8' }} />
                <ZAxis type="number" dataKey="z" range={[40, 300]} />
                <ReferenceLine y={0} stroke="#e2e8f0" strokeWidth={2} label={{ value: 'Break-even', position: 'insideTopRight', fontSize: 9, fill: '#94a3b8' }} />
                <Tooltip cursor={{ strokeDasharray: '3 3' }}
                  content={({ payload }) => {
                    if (!payload?.length) return null
                    const d = payload[0]?.payload
                    return (
                      <div className="bg-white rounded-xl shadow-lg px-3 py-2 text-xs" style={{ border: '1px solid #e2e8f0' }}>
                        <p className="font-bold text-slate-700 mb-1">{d?.name}</p>
                        <p className="text-slate-500">Sale: <strong>{fmtFull(d?.x)}</strong></p>
                        <p className={d?.y >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                          Diff: <strong>{d?.y >= 0 ? '+' : ''}{fmtFull(d?.y)}</strong>
                        </p>
                      </div>
                    )
                  }}
                />
                <Scatter data={scatterData.filter(d => d.y >= 0)} fill={C.emerald} fillOpacity={0.7} name="Surplus" />
                <Scatter data={scatterData.filter(d => d.y < 0)}  fill={C.rose}    fillOpacity={0.7} name="Loss" />
                <Legend wrapperStyle={{ fontSize: 11, color: '#64748b', paddingTop: 8 }} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* ── Row 4: Sale Share + Top 5 Head-to-Head ────── */}
      {branches.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">

          {/* Sale Share — % of total per branch */}
          <div className="xl:col-span-2 bg-white rounded-2xl p-5 shadow-sm" style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
            <SectionHeader title="Sale Share by Branch" sub={`Each branch's % contribution to total sale of ${fmt(totalSaleAll)} · top 12`} accent={C.violet} />
            <div className="space-y-2.5 mt-1">
              {shareData.map((b, i) => {
                const barColors = [C.indigo, C.violet, C.sky, '#06b6d4', '#14b8a6',
                                   C.emerald, C.amber, '#f97316', C.rose, '#ec4899', '#8b5cf6', '#6366f1']
                const col = barColors[i % barColors.length]
                return (
                  <div key={i} className="flex items-center gap-3">
                    {/* Rank */}
                    <span className="text-[10px] font-black text-slate-400 w-4 text-right flex-shrink-0">{i + 1}</span>
                    {/* Name */}
                    <span className="text-xs font-semibold text-slate-700 w-28 truncate flex-shrink-0">{b.name}</span>
                    {/* Bar */}
                    <div className="flex-1 h-5 bg-slate-50 rounded-lg overflow-hidden relative">
                      <div className="h-full rounded-lg flex items-center px-2 transition-all duration-500"
                        style={{ width: `${Math.max(b.Share, 2)}%`, background: `linear-gradient(90deg, ${col}cc, ${col})`, minWidth: 28 }}>
                        <span className="text-[10px] font-black text-white drop-shadow-sm whitespace-nowrap">
                          {b.Share}%
                        </span>
                      </div>
                    </div>
                    {/* Value */}
                    <span className="text-[10px] font-bold text-slate-500 w-14 text-right flex-shrink-0">{fmt(b.sale)}</span>
                  </div>
                )
              })}
            </div>
            <p className="text-[10px] text-slate-400 mt-3 pt-2 border-t border-slate-50">
              Total sale across all {branches.length} branches = <strong>{fmtFull(totalSaleAll)}</strong>
            </p>
          </div>

          {/* Top 5 Head-to-Head — Sale vs Diff grouped bar */}
          <div className="bg-white rounded-2xl p-5 shadow-sm" style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
            <SectionHeader title="Top 5 — Sale vs Diff" sub="Side-by-side comparison of your 5 best branches" accent={C.amber} />
            {top5CompareData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={top5CompareData} margin={{ top: 4, right: 8, left: 0, bottom: 40 }} barCategoryGap="25%">
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 9, fill: '#94a3b8' }} angle={-35} textAnchor="end" interval={0} />
                  <YAxis tick={{ fontSize: 9, fill: '#94a3b8' }} tickFormatter={v => fmt(v)} axisLine={false} tickLine={false} />
                  <ReferenceLine y={0} stroke="#e2e8f0" strokeWidth={1.5} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 10, color: '#64748b' }} />
                  <Bar dataKey="Sale" fill={C.indigo} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Diff" radius={[4, 4, 0, 0]}>
                    {top5CompareData.map((d, i) => (
                      <Cell key={i} fill={d.Diff >= 0 ? C.emerald : C.rose} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-48 flex items-center justify-center text-slate-300 text-sm">No data</div>
            )}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!kpis.totalDispatched && !loading && (
        <div className="bg-white rounded-2xl p-12 text-center shadow-sm" style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
          <div className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg, #f1f5f9, #e2e8f0)' }}>
            <svg className="w-7 h-7 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          </div>
          <p className="text-slate-500 font-medium">No data yet</p>
          <p className="text-slate-400 text-sm mt-1">Upload a Dispatch Sale report to populate the dashboard</p>
        </div>
      )}
    </div>
  )
}

// ── Health chip — compact ring + branch ID + diff ────────────
function HealthChip({ card }) {
  const r    = 16
  const circ = 2 * Math.PI * r
  const dash = (card.pct / 100) * circ
  return (
    <div className="flex-shrink-0 flex items-center gap-1.5 px-2 py-1.5 rounded-xl"
      style={{ border: `1px solid ${card.color}22`, background: `${card.color}08` }}>
      {/* Mini ring */}
      <div className="relative flex-shrink-0" style={{ width: 36, height: 36 }}>
        <svg width="36" height="36" style={{ transform: 'rotate(-90deg)' }}>
          <circle cx="18" cy="18" r={r} fill="none" stroke="#f1f5f9" strokeWidth="3.5" />
          <circle cx="18" cy="18" r={r} fill="none" stroke={card.color}
            strokeWidth="3.5" strokeLinecap="round"
            strokeDasharray={`${dash} ${circ - dash}`} />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-[10px] font-black leading-none" style={{ color: card.color }}>{card.pct}%</span>
        </div>
      </div>
      {/* Label + diff */}
      <div className="flex flex-col leading-tight">
        <span className="text-[11px] font-black text-slate-700">{card.label}</span>
        <span className={`text-[9px] font-bold ${card.diff >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
          {card.diff >= 0 ? '+' : ''}{card.diff >= 1000 || card.diff <= -1000
            ? (card.diff / 1000).toFixed(1) + 'K'
            : card.diff}
        </span>
      </div>
    </div>
  )
}

// ── Item label map (matches BranchDetailPage) ────────────────
const ITEM_LABELS = {
  sweets:'Sweets', biscuits:'Biscuits', bread:'Bread', rusk:'Rusk',
  pizza:'Pizza', cross:'Cross', kitchen:'Kitchen', dg:'DG',
  fc:'FC', dc:'DC', nimko:'Nimko', icCream:'Ice Cream',
  milk:'Milk', bvit:'BVIT', ferozen:'Ferozen', ghee:'Ghee',
  csd:'CSD', wh:'WH',
}

/**
 * Build a plain-language AI insight paragraph from the diff row items.
 * mode='top'    → good branch, surface weak spots
 * mode='bottom' → bad branch, surface bright spots
 */
function buildInsight(diffItems, mode) {
  const entries = Object.entries(diffItems)
    .filter(([, v]) => v !== 0)
    .map(([k, v]) => ({ label: ITEM_LABELS[k] || k, val: Number(v) }))
    .sort((a, b) => b.val - a.val)

  const good = entries.filter(e => e.val > 0)
  const bad  = entries.filter(e => e.val < 0).sort((a, b) => a.val - b.val)

  if (mode === 'top') {
    // Good performer — highlight hidden weak spots
    if (bad.length === 0)
      return { type: 'perfect', text: 'Performing strongly across all items — no loss areas detected.' }
    const weakItems  = bad.slice(0, 3).map(e => e.label).join(', ')
    const strongItems = good.slice(0, 3).map(e => e.label).join(', ')
    return {
      type: 'warning',
      text: `Strong performer overall. However, losses detected in ${weakItems}. These ${bad.length} item${bad.length > 1 ? 's' : ''} are offsetting gains in ${strongItems || 'other items'}.`,
      weak: bad.slice(0, 4),
      strong: good.slice(0, 4),
    }
  } else {
    // Bad performer — show what's still working
    if (good.length === 0)
      return { type: 'critical', text: 'Critical: no surplus items found. All categories are in loss. Immediate review required.' }
    const badItems    = bad.slice(0, 3).map(e => e.label).join(', ')
    const brightItems = good.slice(0, 3).map(e => e.label).join(', ')
    return {
      type: 'mixed',
      text: `Primary losses driven by ${badItems}. Despite overall loss, branch shows strength in ${brightItems} — leverage these to recover performance.`,
      weak: bad.slice(0, 4),
      strong: good.slice(0, 4),
    }
  }
}

/**
 * PerformerPanel — expandable Top/Bottom 10 branch list.
 * Clicking a branch row lazy-fetches its detail and shows item-level AI insight.
 */
function PerformerPanel({ title, sub, accent, branches, mode, period, locale }) {
  const [expanded,   setExpanded]   = useState(null)
  const [detailMap,  setDetailMap]  = useState({})
  const [loadingBid, setLoadingBid] = useState(null)

  // Top: best sale first. Bottom: worst diff (deepest loss) first.
  const sorted = mode === 'top'
    ? [...branches].sort((a, b) => (b.sale?.total ?? 0) - (a.sale?.total ?? 0))
    : [...branches].sort((a, b) => (a.diff?.total ?? 0) - (b.diff?.total ?? 0))

  async function toggleRow(bid) {
    if (expanded === bid) { setExpanded(null); return }
    setExpanded(bid)
    if (detailMap[bid]) return   // already fetched
    setLoadingBid(bid)
    try {
      const res  = await apiClient.get(`/analytics/branch/${bid}`, { params: { period, lang: locale } })
      const rows = res.data.data?.rows ?? res.data.rows ?? []
      setDetailMap(prev => ({ ...prev, [bid]: rows }))
    } catch { /* silently ignore */ }
    finally { setLoadingBid(null) }
  }

  const rankColors = ['#f59e0b', '#94a3b8', '#cd7f32', C.indigo, C.indigo,
                      C.indigo,  C.indigo,  C.indigo,  C.indigo, C.indigo]

  return (
    <div className="bg-white rounded-2xl shadow-sm overflow-hidden"
      style={{ border: '1px solid rgba(0,0,0,0.04)' }}>
      {/* Panel header */}
      <div className="px-5 pt-5 pb-3">
        <div className="flex items-center gap-2 mb-1">
          <div className="w-1 h-7 rounded-full flex-shrink-0"
            style={{ background: `linear-gradient(180deg, ${accent}, transparent)` }} />
          <h2 className="text-sm font-black text-slate-800 uppercase tracking-wide">{title}</h2>
        </div>
        <p className="text-xs text-slate-400 ml-3">{sub}</p>
      </div>

      {/* Branch rows */}
      <div className="divide-y divide-slate-50">
        {sorted.map((b, i) => {
          const diff       = parseFloat(b.diff?.total) || 0
          const sale       = parseFloat(b.sale?.total) || 0
          const isOpen     = expanded === b.bid
          const isLoading  = loadingBid === b.bid
          const detail     = detailMap[b.bid]
          const diffRow    = detail?.find(r => r.typeId === 5)
          const diffItems  = diffRow?.items || {}
          const insight    = detail ? buildInsight(diffItems, mode) : null

          return (
            <div key={b.bid}>
              {/* Clickable summary row */}
              <div
                onClick={() => toggleRow(b.bid)}
                className="flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover:bg-slate-50 group"
                style={isOpen ? { background: mode === 'top' ? '#f0fdf4' : '#fff1f2' } : {}}
              >
                {/* Rank badge */}
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-white flex-shrink-0"
                  style={{ background: rankColors[i] || C.indigo }}>
                  {i + 1}
                </span>

                {/* Name + sale */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-800 truncate group-hover:text-indigo-700 transition-colors">
                    {b.branchName || `Branch ${b.bid}`}
                  </p>
                  <p className="text-[10px] text-slate-400 font-medium">Sale: {fmtFull(sale)}</p>
                </div>

                {/* Diff chip */}
                <span className={`text-xs font-black px-2.5 py-1 rounded-lg flex-shrink-0 ${
                  diff >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                }`}>
                  {diff >= 0 ? '+' : ''}{fmt(diff)}
                </span>

                {/* Expand chevron */}
                <svg className={`w-4 h-4 text-slate-300 flex-shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                  fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>

              {/* Expandable insight panel */}
              {isOpen && (
                <div className="px-4 pb-4 pt-1"
                  style={{ background: mode === 'top' ? '#f8fffe' : '#fff8f8' }}>

                  {isLoading ? (
                    <div className="flex items-center gap-2 py-3 text-slate-400 text-xs">
                      <div className="w-4 h-4 rounded-full border-2 border-slate-200 border-t-indigo-500 animate-spin" />
                      Analysing item performance…
                    </div>
                  ) : insight ? (
                    <div className="space-y-3">

                      {/* AI insight text */}
                      <div className="flex gap-2 p-3 rounded-xl"
                        style={{
                          background: insight.type === 'perfect'  ? '#ecfdf5' :
                                      insight.type === 'critical' ? '#fff1f2' :
                                      insight.type === 'warning'  ? '#fffbeb' : '#eff6ff',
                          border: `1px solid ${
                            insight.type === 'perfect'  ? '#a7f3d0' :
                            insight.type === 'critical' ? '#fecdd3' :
                            insight.type === 'warning'  ? '#fde68a' : '#bfdbfe'
                          }`,
                        }}>
                        {/* AI chip */}
                        <span className="flex-shrink-0 text-[9px] font-black px-1.5 py-0.5 rounded h-fit mt-0.5"
                          style={{
                            background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
                            color: 'white',
                          }}>
                          AI
                        </span>
                        <p className="text-xs leading-relaxed text-slate-700 font-medium">
                          {insight.text}
                        </p>
                      </div>

                      {/* Item chips — good (green) and bad (red) */}
                      <div className="flex flex-wrap gap-2">
                        {insight.strong?.length > 0 && (
                          <div className="flex flex-wrap gap-1 items-center">
                            <span className="text-[10px] font-black uppercase tracking-wide text-emerald-600 mr-1">
                              Strong:
                            </span>
                            {insight.strong.map(e => (
                              <span key={e.label}
                                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                                style={{ background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0' }}>
                                {e.label} <span className="opacity-70">+{fmtFull(e.val)}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {insight.weak?.length > 0 && (
                          <div className="flex flex-wrap gap-1 items-center">
                            <span className="text-[10px] font-black uppercase tracking-wide text-rose-600 mr-1">
                              Weak:
                            </span>
                            {insight.weak.map(e => (
                              <span key={e.label}
                                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                                style={{ background: '#fff1f2', color: '#9f1239', border: '1px solid #fecdd3' }}>
                                {e.label} <span className="opacity-70">{fmtFull(e.val)}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Mini item diff bar chart */}
                      {Object.keys(diffItems).length > 0 && (
                        <div className="pt-1">
                          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">
                            Item Diff Breakdown
                          </p>
                          <div className="space-y-1">
                            {Object.entries(diffItems)
                              .filter(([, v]) => v !== 0)
                              .sort(([, a], [, b]) => Number(a) - Number(b))
                              .slice(0, 8)
                              .map(([code, val]) => {
                                const v       = Number(val)
                                const maxAbs  = Math.max(...Object.values(diffItems).map(x => Math.abs(Number(x)))) || 1
                                const pct     = Math.round((Math.abs(v) / maxAbs) * 100)
                                return (
                                  <div key={code} className="flex items-center gap-2">
                                    <span className="text-[10px] text-slate-500 w-16 flex-shrink-0 truncate">
                                      {ITEM_LABELS[code] || code}
                                    </span>
                                    <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                      <div className="h-full rounded-full transition-all"
                                        style={{
                                          width: `${pct}%`,
                                          background: v >= 0
                                            ? 'linear-gradient(90deg, #10b981, #059669)'
                                            : 'linear-gradient(90deg, #f43f5e, #e11d48)',
                                        }} />
                                    </div>
                                    <span className={`text-[10px] font-bold w-14 text-right flex-shrink-0 ${v >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                      {v >= 0 ? '+' : ''}{fmtFull(v)}
                                    </span>
                                  </div>
                                )
                              })}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 py-2">No item detail available for this period.</p>
                  )}
                </div>
              )}
            </div>
          )
        })}

        {sorted.length === 0 && (
          <p className="text-slate-300 text-sm text-center py-8">No data</p>
        )}
      </div>
    </div>
  )
}

function LoadingScreen() {
  return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <div className="w-10 h-10 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
      <p className="text-slate-400 text-sm font-medium">Loading executive data…</p>
    </div>
  )
}

function ErrorCard({ message }) {
  return (
    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-rose-700 text-sm">
      <strong>Error: </strong>{message}
    </div>
  )
}
