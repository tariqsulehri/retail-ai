import React, { useState, useEffect, useCallback, useRef } from 'react'
import {
  BarChart, Bar, LineChart, Line, ScatterChart, Scatter,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  Cell, ReferenceLine, ComposedChart, Area,
} from 'recharts'
import { shopSaleApi } from '@/api/client'

// ── palette ──────────────────────────────────────────────────
const C = {
  blue:    '#3b82f6', indigo:  '#6366f1', violet:  '#8b5cf6',
  emerald: '#10b981', teal:    '#14b8a6', amber:   '#f59e0b',
  rose:    '#f43f5e', orange:  '#f97316', slate:   '#64748b',
  sky:     '#0ea5e9', lime:    '#84cc16', fuchsia: '#d946ef',
}
const YEAR_COLORS = { 2023: C.blue, 2024: C.emerald, 2025: C.violet, 2026: C.amber }
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

// ── formatters ───────────────────────────────────────────────
const fmtM  = v => v >= 1e9 ? `${(v/1e9).toFixed(1)}B` : v >= 1e6 ? `${(v/1e6).toFixed(1)}M` : v >= 1e3 ? `${(v/1e3).toFixed(0)}K` : String(Math.round(v))
const fmtPct= v => `${v}%`
const fmtNum= v => Number(v).toLocaleString()

// ── KPI tile ─────────────────────────────────────────────────
function KPITile({ label, value, sub, color = C.blue, icon }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5 flex flex-col gap-1 min-w-0">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">{label}</span>
        <span className="text-lg">{icon}</span>
      </div>
      <div className="text-2xl font-black" style={{ color }}>{value}</div>
      {sub && <div className="text-xs text-slate-400">{sub}</div>}
    </div>
  )
}

// ── section header ────────────────────────────────────────────
function SectionHead({ title, sub }) {
  return (
    <div className="mb-3">
      <h2 className="text-base font-bold text-slate-800">{title}</h2>
      {sub && <p className="text-xs text-slate-400">{sub}</p>}
    </div>
  )
}

// ── custom tooltip ────────────────────────────────────────────
function ChartTip({ active, payload, label, unit = '' }) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-lg px-3 py-2 text-xs">
      <div className="font-semibold text-slate-700 mb-1">{label}</div>
      {payload.map((p, i) => (
        <div key={i} style={{ color: p.color }} className="flex justify-between gap-4">
          <span>{p.name}</span>
          <span className="font-bold">{fmtM(p.value)}{unit}</span>
        </div>
      ))}
    </div>
  )
}

// ── wastage heatmap cell ──────────────────────────────────────
function HeatCell({ value }) {
  const bg = value === 0 ? '#f8fafc'
    : value < 1   ? '#dcfce7'
    : value < 3   ? '#fef9c3'
    : value < 8   ? '#fed7aa'
    : value < 15  ? '#fecaca'
    : '#fca5a5'
  const color = value > 5 ? '#7f1d1d' : value > 2 ? '#78350f' : '#166534'
  return (
    <td className="text-center text-[10px] font-semibold border border-white"
        style={{ background: bg, color, width: 38, height: 28, padding: 0 }}>
      {value > 0 ? `${value}%` : '—'}
    </td>
  )
}

// ── performer row ─────────────────────────────────────────────
function ShopRow({ rank, shop, mode, onExpand, expanded, detail, loading }) {
  const isTop  = mode === 'top'
  const bar    = isTop ? shop.dispatch : shop.wastagePct
  const maxBar = isTop ? null : 20

  return (
    <>
      <tr className="hover:bg-slate-50 cursor-pointer transition-colors" onClick={() => onExpand(shop.shopCode)}>
        <td className="py-2 px-3 text-xs font-bold text-slate-400">{rank}</td>
        <td className="py-2 px-3">
          <div className="font-semibold text-slate-800 text-sm">S-{shop.shopCode}</div>
          <div className="text-[10px] text-slate-400">{shop.shopId}</div>
        </td>
        <td className="py-2 px-3 text-right text-sm font-bold" style={{ color: C.blue }}>{fmtM(shop.dispatch)}</td>
        <td className="py-2 px-3 text-right text-sm" style={{ color: C.emerald }}>{fmtM(shop.net)}</td>
        <td className="py-2 px-3 text-right text-sm" style={{ color: shop.wastagePct > 5 ? C.rose : C.amber }}>{shop.wastagePct}%</td>
        <td className="py-2 px-3 w-28">
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full transition-all"
                 style={{ width: `${maxBar ? Math.min(100, bar / maxBar * 100) : Math.min(100, bar / 500000000 * 100)}%`,
                          background: isTop ? C.blue : C.rose }} />
          </div>
        </td>
        <td className="py-2 px-1 text-center text-slate-300 text-xs">{expanded ? '▲' : '▼'}</td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={7} className="bg-slate-50 px-4 py-3 border-b border-slate-100">
            {loading ? (
              <div className="text-xs text-slate-400 text-center py-2">Loading...</div>
            ) : detail ? (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs font-bold text-slate-600 mb-2">Department Breakdown</div>
                  <div className="space-y-1">
                    {detail.byDept.slice(0, 6).map(d => (
                      <div key={d.department} className="flex items-center gap-2 text-xs">
                        <span className="w-12 text-slate-500 font-mono">{d.department}</span>
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full rounded-full bg-indigo-400"
                               style={{ width: `${Math.min(100, d.dispatch / detail.byDept[0].dispatch * 100)}%` }} />
                        </div>
                        <span className="w-14 text-right font-semibold text-slate-700">{fmtM(d.dispatch)}</span>
                        <span className="w-10 text-right" style={{ color: d.wastagePct > 5 ? C.rose : C.amber }}>{d.wastagePct}%</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-600 mb-2">AI Insight</div>
                  <ShopInsight shop={shop} detail={detail} />
                </div>
              </div>
            ) : null}
          </td>
        </tr>
      )}
    </>
  )
}

// ── AI insight chip ───────────────────────────────────────────
function ShopInsight({ shop, detail }) {
  const topDept   = detail?.byDept?.[0]
  const worstDept = [...(detail?.byDept || [])].sort((a, b) => b.wastagePct - a.wastagePct)[0]
  const isGood    = shop.wastagePct < 3

  const positives = [
    shop.efficiencyPct > 95 && `High efficiency at ${shop.efficiencyPct}%`,
    shop.wastagePct    < 2  && `Low wastage rate (${shop.wastagePct}%)`,
    topDept && `Strongest in dept ${topDept.department} (${fmtM(topDept.dispatch)})`,
  ].filter(Boolean)

  const negatives = [
    shop.wastagePct > 5 && `High wastage at ${shop.wastagePct}% — review dept ${worstDept?.department}`,
    shop.efficiencyPct < 90 && `Below-target efficiency (${shop.efficiencyPct}%)`,
    worstDept?.wastagePct > 10 && `Dept ${worstDept.department} wastage critical: ${worstDept.wastagePct}%`,
  ].filter(Boolean)

  return (
    <div className="space-y-1.5 text-xs">
      {positives.map((t, i) => (
        <div key={i} className="flex gap-1.5 items-start">
          <span className="text-emerald-500 mt-0.5">●</span>
          <span className="text-slate-600">{t}</span>
        </div>
      ))}
      {negatives.map((t, i) => (
        <div key={i} className="flex gap-1.5 items-start">
          <span className="text-rose-400 mt-0.5">●</span>
          <span className="text-slate-600">{t}</span>
        </div>
      ))}
      {!positives.length && !negatives.length && (
        <span className="text-slate-400">No significant signals detected.</span>
      )}
    </div>
  )
}

// ── main page ─────────────────────────────────────────────────
export default function ShopSalePage() {
  const [year,       setYear]       = useState('')
  const [summary,    setSummary]    = useState(null)
  const [trend,      setTrend]      = useState({})
  const [shopData,   setShopData]   = useState(null)
  const [deptData,   setDeptData]   = useState([])
  const [heatmap,    setHeatmap]    = useState({})
  const [scatter,    setScatter]    = useState([])
  const [loading,    setLoading]    = useState(true)
  const [perfTab,    setPerfTab]    = useState('top')   // top | bottom | wastage
  const [expanded,   setExpanded]   = useState(null)
  const [detailMap,  setDetailMap]  = useState({})
  const [detailLoading, setDetailLoading] = useState(false)
  const [uploading,  setUploading]  = useState(false)
  const [uploadMsg,  setUploadMsg]  = useState('')
  const fileRef = useRef()

  const load = useCallback(async (yr) => {
    setLoading(true)
    try {
      const params = yr ? { year: yr } : {}
      const hmYear = yr || 2024
      const [s, t, sh, d, h, sc] = await Promise.all([
        shopSaleApi.summary(params),
        shopSaleApi.trend(),
        shopSaleApi.byShop({ ...params, limit: 10 }),
        shopSaleApi.byDept(params),
        shopSaleApi.heatmap({ year: hmYear }),
        shopSaleApi.scatter(params),
      ])
      setSummary(s.data)
      setTrend(t.data)
      setShopData(sh.data)
      setDeptData(d.data)
      setHeatmap(h.data)
      setScatter(sc.data)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load(year) }, [year, load])

  const toggleExpand = useCallback(async (shopCode) => {
    if (expanded === shopCode) { setExpanded(null); return }
    setExpanded(shopCode)
    if (!detailMap[shopCode]) {
      setDetailLoading(true)
      try {
        const r = await shopSaleApi.shopDetail(shopCode)
        setDetailMap(m => ({ ...m, [shopCode]: r.data }))
      } finally { setDetailLoading(false) }
    }
  }, [expanded, detailMap])

  const handleUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true); setUploadMsg('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const r = await shopSaleApi.ingest(fd)
      setUploadMsg(`✓ Loaded ${r.data.inserted.toLocaleString()} rows`)
      await load(year)
    } catch { setUploadMsg('Upload failed') }
    finally { setUploading(false) }
  }

  // ── trend chart data ──────────────────────────────────────
  const trendChartData = MONTHS.map((m, i) => {
    const row = { month: m }
    Object.entries(trend).forEach(([yr, vals]) => {
      row[yr] = vals[i]?.dispatch || 0
    })
    return row
  })

  // ── YoY bar data ──────────────────────────────────────────
  const yoyData = summary?.yoy || []

  // ── dept chart data ───────────────────────────────────────
  const deptChart = deptData.slice(0, 12).map(d => ({
    ...d,
    label:      d.department,
    dispatchM:  +(d.dispatch / 1e6).toFixed(1),
    wastageM:   +(d.wastage  / 1e6).toFixed(1),
    netM:       +(d.net      / 1e6).toFixed(1),
  }))

  // ── scatter data ──────────────────────────────────────────
  const scatterData = scatter.filter(s => s.dispatch > 0)

  // ── heatmap depts/months ──────────────────────────────────
  const heatDepts = Object.keys(heatmap).sort()

  // ── performers list ───────────────────────────────────────
  const perfList = perfTab === 'top'     ? shopData?.top
                 : perfTab === 'bottom'  ? shopData?.bottom
                 : shopData?.highWastage

  if (loading && !summary) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-slate-400 text-sm animate-pulse">Loading shop sale analytics...</div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6 bg-slate-50 min-h-full">

      {/* ── Header ─────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Shop Sale Analytics</h1>
          <p className="text-sm text-slate-400">214 shops · 22 departments · 2023–2026</p>
        </div>
        <div className="flex items-center gap-3">
          {/* Year filter */}
          <select
            value={year}
            onChange={e => setYear(e.target.value)}
            className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-700 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300"
          >
            <option value="">All Years</option>
            {[2023,2024,2025,2026].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {/* Upload */}
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="text-sm bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
          >
            {uploading ? 'Uploading…' : '↑ Import CSV'}
          </button>
          <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleUpload} />
          {uploadMsg && <span className="text-xs text-emerald-600 font-semibold">{uploadMsg}</span>}
        </div>
      </div>

      {/* ── KPI Tiles ─────────────────────────────────────── */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <KPITile label="Total Dispatch"  value={fmtM(summary.dispatch)}    sub="Gross sales value"          color={C.blue}    icon="📦" />
          <KPITile label="Net Sale"        value={fmtM(summary.net)}         sub="After wastage & cutting"    color={C.emerald} icon="💰" />
          <KPITile label="Wastage"         value={`${summary.wastagePct}%`}  sub={fmtM(summary.wastage)}      color={C.rose}    icon="⚠️" />
          <KPITile label="Cutting"         value={`${summary.cuttingPct}%`}  sub={fmtM(summary.cutting)}      color={C.amber}   icon="✂️" />
          <KPITile label="Efficiency"      value={`${summary.efficiencyPct}%`} sub={`${fmtNum(summary.rowCount)} records`} color={C.violet} icon="⚡" />
        </div>
      )}

      {/* ── Row 1: Multi-Year Trend + YoY ─────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        {/* Multi-line monthly trend */}
        <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
          <SectionHead title="Monthly Dispatch Trend" sub="Year-over-year monthly comparison" />
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={trendChartData} margin={{ top: 5, right: 20, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={fmtM} tick={{ fontSize: 11 }} width={55} />
              <Tooltip content={<ChartTip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {Object.keys(trend).sort().map(yr => (
                <Line key={yr} type="monotone" dataKey={yr} name={yr}
                      stroke={YEAR_COLORS[yr] || C.slate}
                      strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* YoY Annual Comparison */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
          <SectionHead title="Annual Comparison" sub="Dispatch vs Net Sale by year" />
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={yoyData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="year" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={fmtM} tick={{ fontSize: 11 }} width={55} />
              <Tooltip content={<ChartTip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="dispatch" name="Dispatch" fill={C.blue}    radius={[4,4,0,0]} />
              <Bar dataKey="net"      name="Net Sale"  fill={C.emerald} radius={[4,4,0,0]} />
              <Bar dataKey="wastage"  name="Wastage"   fill={C.rose}    radius={[4,4,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Row 2: Dept Performance + Wastage Rate ─────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Dept Dispatch Stacked */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
          <SectionHead title="Department Dispatch" sub="Top departments by total dispatch (Millions)" />
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={deptChart} layout="vertical" margin={{ top: 0, right: 30, left: 30, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis type="number" tickFormatter={fmtM} tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={42} />
              <Tooltip content={<ChartTip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="dispatchM" name="Dispatch (M)" fill={C.blue}    stackId="a" radius={[0,2,2,0]} />
              <Bar dataKey="wastageM"  name="Wastage (M)"  fill={C.rose}    stackId="a" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Dept Wastage % */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
          <SectionHead title="Department Wastage Rate" sub="Wastage % of dispatch — sorted highest risk" />
          <ResponsiveContainer width="100%" height={280}>
            <BarChart
              data={[...deptChart].sort((a, b) => b.wastagePct - a.wastagePct)}
              layout="vertical"
              margin={{ top: 0, right: 40, left: 30, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis type="number" tickFormatter={v => `${v}%`} tick={{ fontSize: 10 }} domain={[0, 'auto']} />
              <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={42} />
              <Tooltip formatter={(v) => [`${v}%`, 'Wastage Rate']} />
              <ReferenceLine x={3} stroke={C.amber} strokeDasharray="4 2" label={{ value: '3% target', fontSize: 9, fill: C.amber }} />
              <Bar dataKey="wastagePct" name="Wastage %" radius={[0,4,4,0]}>
                {deptChart.map((d, i) => (
                  <Cell key={i} fill={d.wastagePct > 10 ? C.rose : d.wastagePct > 3 ? C.amber : C.emerald} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Row 3: Dispatch vs Wastage Scatter ─────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
          <SectionHead title="Dispatch vs Wastage — Shop Risk Matrix" sub="Each dot = one shop. Top-right = high dispatch + high wastage (priority review)" />
          <ResponsiveContainer width="100%" height={280}>
            <ScatterChart margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="dispatch" name="Dispatch (M)" type="number" tick={{ fontSize: 10 }}
                     label={{ value: 'Dispatch (M)', position: 'insideBottom', offset: -5, fontSize: 10 }} />
              <YAxis dataKey="wastagePct" name="Wastage %" type="number" tick={{ fontSize: 10 }}
                     label={{ value: 'Wastage %', angle: -90, position: 'insideLeft', fontSize: 10 }} />
              <Tooltip cursor={{ strokeDasharray: '3 3' }}
                formatter={(v, n) => n === 'Dispatch (M)' ? [`${v}M`, n] : [`${v}%`, n]}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const d = payload[0]?.payload
                  return (
                    <div className="bg-white border border-slate-200 rounded-xl shadow p-2 text-xs">
                      <div className="font-bold text-slate-700">S-{d?.shopCode}</div>
                      <div style={{ color: C.blue }}>Dispatch: {d?.dispatch}M</div>
                      <div style={{ color: d?.wastagePct > 5 ? C.rose : C.amber }}>Wastage: {d?.wastagePct}%</div>
                      <div style={{ color: C.emerald }}>Net: {d?.net}M</div>
                    </div>
                  )
                }}
              />
              <ReferenceLine y={3}  stroke={C.amber}   strokeDasharray="4 2" />
              <ReferenceLine y={6}  stroke={C.rose}    strokeDasharray="4 2" />
              <Scatter data={scatterData} name="Shops">
                {scatterData.map((s, i) => (
                  <Cell key={i}
                    fill={s.wastagePct > 6 ? C.rose : s.wastagePct > 3 ? C.amber : C.emerald}
                    fillOpacity={0.75} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>

        {/* Summary stats panel */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5 flex flex-col gap-4">
          <SectionHead title="Quick Stats" sub="Distribution overview" />
          {scatter.length > 0 && (() => {
            const low  = scatter.filter(s => s.wastagePct < 3).length
            const med  = scatter.filter(s => s.wastagePct >= 3 && s.wastagePct < 6).length
            const high = scatter.filter(s => s.wastagePct >= 6).length
            const total= scatter.length
            return (
              <div className="space-y-3">
                {[
                  { label: 'Low Wastage (<3%)',    count: low,  color: C.emerald },
                  { label: 'Medium (3–6%)',         count: med,  color: C.amber   },
                  { label: 'High Wastage (>6%)',   count: high, color: C.rose    },
                ].map(({ label, count, color }) => (
                  <div key={label}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600 font-semibold">{label}</span>
                      <span className="font-black" style={{ color }}>{count} shops</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${count/total*100}%`, background: color }} />
                    </div>
                  </div>
                ))}
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-400">Total shops analyzed</div>
                  <div className="text-2xl font-black text-slate-800">{total}</div>
                </div>
              </div>
            )
          })()}
        </div>
      </div>

      {/* ── Row 4: Performers Table ────────────────────────── */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <SectionHead title="Shop Performers" sub="Expand any row for department breakdown and AI insight" />
          <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold">
            {[
              { key: 'top',     label: 'Top 10 Dispatch' },
              { key: 'bottom',  label: 'Bottom 10 Dispatch' },
              { key: 'wastage', label: 'High Wastage' },
            ].map(t => (
              <button key={t.key}
                onClick={() => { setPerfTab(t.key); setExpanded(null) }}
                className={`px-3 py-1.5 transition-colors ${perfTab === t.key ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="text-left py-2 px-3 text-xs text-slate-400 font-semibold w-8">#</th>
                <th className="text-left py-2 px-3 text-xs text-slate-400 font-semibold">Shop</th>
                <th className="text-right py-2 px-3 text-xs text-slate-400 font-semibold">Dispatch</th>
                <th className="text-right py-2 px-3 text-xs text-slate-400 font-semibold">Net Sale</th>
                <th className="text-right py-2 px-3 text-xs text-slate-400 font-semibold">Wastage %</th>
                <th className="py-2 px-3 text-xs text-slate-400 font-semibold">Bar</th>
                <th className="w-6" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {(perfList || []).map((shop, i) => (
                <ShopRow key={shop.shopCode} rank={i + 1} shop={shop} mode={perfTab}
                         onExpand={toggleExpand} expanded={expanded === shop.shopCode}
                         detail={detailMap[shop.shopCode]} loading={detailLoading && expanded === shop.shopCode} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Row 5: Wastage Heatmap (expanded) ─────────────── */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
        <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
          <div>
            <SectionHead title="Dept × Month Wastage Heatmap"
                         sub={`Wastage % by department and month — ${year || 2024}. Red = critical risk, Green = healthy.`} />
          </div>
          <div className="flex gap-3 text-xs flex-wrap">
            {[
              { label: 'Healthy <1%',   bg: '#bbf7d0', text: '#166534' },
              { label: 'Good 1–3%',     bg: '#fef9c3', text: '#713f12' },
              { label: 'Watch 3–8%',    bg: '#fed7aa', text: '#7c2d12' },
              { label: 'Risk 8–15%',    bg: '#fca5a5', text: '#7f1d1d' },
              { label: 'Critical >15%', bg: '#f87171', text: '#450a0a' },
            ].map(l => (
              <div key={l.label} className="flex items-center gap-1.5">
                <div className="w-5 h-4 rounded" style={{ background: l.bg, border: `1px solid ${l.bg}` }} />
                <span style={{ color: l.text }} className="font-semibold">{l.label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-100">
          <table className="border-collapse w-full">
            <thead>
              <tr style={{ background: 'linear-gradient(135deg,#1e293b,#334155)' }}>
                <th className="text-left px-4 py-3 text-slate-300 font-bold text-xs tracking-wider sticky left-0" style={{ background: 'linear-gradient(135deg,#1e293b,#334155)', minWidth: 72 }}>DEPT</th>
                {MONTHS.map(m => (
                  <th key={m} className="text-center py-3 text-slate-300 font-bold text-xs" style={{ minWidth: 52 }}>{m}</th>
                ))}
                <th className="text-center px-3 py-3 text-slate-300 font-bold text-xs" style={{ minWidth: 60 }}>AVG</th>
                <th className="text-center px-3 py-3 text-slate-300 font-bold text-xs" style={{ minWidth: 60 }}>MAX</th>
              </tr>
            </thead>
            <tbody>
              {heatDepts.map((dept, di) => {
                const vals   = heatmap[dept] || Array(12).fill(0)
                const active = vals.filter(v => v > 0)
                const avg    = active.length ? +(active.reduce((a, b) => a + b, 0) / active.length).toFixed(2) : 0
                const max    = Math.max(...vals)
                return (
                  <tr key={dept} style={{ background: di % 2 === 0 ? '#fafafa' : 'white' }}
                      className="hover:brightness-95 transition-all">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-700 text-xs sticky left-0 border-r border-slate-100"
                        style={{ background: di % 2 === 0 ? '#fafafa' : 'white' }}>
                      {dept}
                    </td>
                    {vals.map((v, i) => {
                      const bg =
                        v === 0   ? '#f8fafc' :
                        v < 1     ? '#bbf7d0' :
                        v < 3     ? '#fef9c3' :
                        v < 8     ? '#fed7aa' :
                        v < 15    ? '#fca5a5' : '#f87171'
                      const color =
                        v === 0  ? '#cbd5e1' :
                        v < 1    ? '#166534' :
                        v < 3    ? '#713f12' :
                        v < 8    ? '#7c2d12' : '#450a0a'
                      return (
                        <td key={i} className="text-center text-xs font-bold border border-white transition-all"
                            style={{ background: bg, color, height: 36, padding: 0, minWidth: 52 }}>
                          {v > 0 ? `${v}%` : <span style={{ color: '#e2e8f0' }}>·</span>}
                        </td>
                      )
                    })}
                    <td className="text-center text-xs font-black px-3 py-2 border-l border-slate-100"
                        style={{ color: avg > 5 ? C.rose : avg > 2 ? C.amber : C.emerald,
                                 background: avg > 5 ? '#fff1f2' : avg > 2 ? '#fffbeb' : '#f0fdf4' }}>
                      {avg > 0 ? `${avg}%` : '—'}
                    </td>
                    <td className="text-center text-xs font-black px-3 py-2"
                        style={{ color: max > 8 ? C.rose : max > 3 ? C.amber : C.emerald }}>
                      {max > 0 ? `${max}%` : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Row 6: Wastage Trend Bar + Top Shop Efficiency ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Monthly wastage rate trend */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
          <SectionHead title="Monthly Wastage Rate Trend" sub="Wastage % month-by-month — spot seasonal spikes" />
          <ResponsiveContainer width="100%" height={240}>
            <ComposedChart
              data={Object.entries(trend).flatMap(([yr, months]) =>
                months.filter(m => m.dispatch > 0).map(m => ({
                  period: `${yr}-${String(m.month).padStart(2,'0')}`,
                  wastageRate: m.dispatch > 0 ? +(m.wastage / m.dispatch * 100).toFixed(2) : 0,
                  dispatch: m.dispatch,
                }))
              ).sort((a, b) => a.period.localeCompare(b.period))}
              margin={{ top: 5, right: 20, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="period" tick={{ fontSize: 8 }} interval={4} />
              <YAxis yAxisId="left" tickFormatter={v => `${v}%`} tick={{ fontSize: 10 }} width={40} />
              <Tooltip formatter={(v, n) => n === 'Wastage %' ? [`${v}%`, n] : [fmtM(v), n]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <ReferenceLine yAxisId="left" y={3} stroke={C.amber} strokeDasharray="5 3"
                label={{ value: '3% target', fontSize: 9, fill: C.amber, position: 'right' }} />
              <Bar yAxisId="left" dataKey="wastageRate" name="Wastage %" radius={[2,2,0,0]}>
                {Object.entries(trend).flatMap(([yr, months]) =>
                  months.filter(m => m.dispatch > 0).map(m => {
                    const r = m.dispatch > 0 ? m.wastage / m.dispatch * 100 : 0
                    return <Cell key={`${yr}-${m.month}`} fill={r > 5 ? C.rose : r > 3 ? C.amber : C.emerald} />
                  })
                )}
              </Bar>
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Top 10 shop efficiency gauge bars */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
          <SectionHead title="Top 10 Shop Efficiency" sub="Net Sale / Dispatch × 100 — higher is better (target >95%)" />
          <div className="space-y-2 mt-2">
            {(shopData?.top || []).map((shop, i) => (
              <div key={shop.shopCode} className="flex items-center gap-3">
                <span className="text-xs font-bold text-slate-400 w-4">{i+1}</span>
                <span className="text-xs font-mono font-bold text-slate-700 w-14">S-{shop.shopCode}</span>
                <div className="flex-1 h-5 bg-slate-100 rounded-full overflow-hidden relative">
                  <div className="h-full rounded-full transition-all flex items-center justify-end pr-2"
                       style={{
                         width: `${Math.min(100, shop.efficiencyPct)}%`,
                         background: shop.efficiencyPct > 95
                           ? 'linear-gradient(90deg,#10b981,#34d399)'
                           : shop.efficiencyPct > 90
                           ? 'linear-gradient(90deg,#f59e0b,#fbbf24)'
                           : 'linear-gradient(90deg,#f43f5e,#fb7185)',
                       }}>
                    <span className="text-[10px] font-black text-white">{shop.efficiencyPct}%</span>
                  </div>
                </div>
                <span className="text-xs font-bold w-16 text-right" style={{ color: C.blue }}>{fmtM(shop.dispatch)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Row 6: Dispatch Composition over time ──────────── */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5">
        <SectionHead title="Dispatch Composition — Area Chart" sub="Net sale vs wastage vs cutting over time (2023–2026)" />
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart
            data={Object.entries(trend).flatMap(([yr, months]) =>
              months.filter(m => m.dispatch > 0).map(m => ({
                period: `${yr}-${String(m.month).padStart(2,'0')}`,
                dispatch: m.dispatch, wastage: m.wastage, cutting: m.cutting,
                net: m.net,
              }))
            ).sort((a, b) => a.period.localeCompare(b.period))}
            margin={{ top: 5, right: 20, left: 0, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="period" tick={{ fontSize: 9 }} interval={3} />
            <YAxis tickFormatter={fmtM} tick={{ fontSize: 10 }} width={55} />
            <Tooltip content={<ChartTip />} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Area type="monotone" dataKey="net"      name="Net Sale"  fill={C.emerald} stroke={C.emerald} fillOpacity={0.3} strokeWidth={2} stackId="1" />
            <Area type="monotone" dataKey="wastage"  name="Wastage"   fill={C.rose}    stroke={C.rose}    fillOpacity={0.5} strokeWidth={1} stackId="1" />
            <Area type="monotone" dataKey="cutting"  name="Cutting"   fill={C.amber}   stroke={C.amber}   fillOpacity={0.5} strokeWidth={1} stackId="1" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

    </div>
  )
}
