/**
 * SalesChatPage — AI Sales Assistant
 * Answers questions about shop-level sales data:
 * dispatch, wastage, cutting, net sale — 214 shops, 22 depts, 2023-2026
 *
 * Identical UI pattern to ChatPage but wired to /api/shop-sale/chat
 */
import React, { useState, useRef, useEffect, useCallback } from 'react'
import ReactMarkdown      from 'react-markdown'
import remarkGfm          from 'remark-gfm'
import { useLocaleStore } from '@/store/localeStore'
import { shopSaleApi }    from '@/api/client'

// ── Confidence badge styles ───────────────────────────────────
const CONF_STYLE = {
  high:   { bg: '#ecfdf5', text: '#065f46', dot: '#10b981' },
  medium: { bg: '#fffbeb', text: '#92400e', dot: '#f59e0b' },
  low:    { bg: '#fff1f2', text: '#9f1239', dot: '#f43f5e' },
}

// ── Smart number colorizer ────────────────────────────────────
function ColorNum({ text }) {
  if (!text || typeof text !== 'string') return <>{text}</>
  const parts = text.split(/([\+\-]?[\d,]+\.?\d*\s*(?:%|K|M|B)?)/g)
  return (
    <>
      {parts.map((part, i) => {
        if (!/[\d]/.test(part)) return <span key={i}>{part}</span>
        const trimmed = part.trim()
        const isNeg = trimmed.startsWith('-')
        const isPos = trimmed.startsWith('+')
        const isPct = trimmed.endsWith('%')
        const color = isNeg ? '#f43f5e' : isPos ? '#10b981' : isPct ? '#f59e0b' : '#6366f1'
        const bg    = isNeg ? '#fff1f2' : isPos ? '#ecfdf5' : isPct ? '#fffbeb' : '#eff6ff'
        return (
          <span key={i} style={{
            color, background: bg, fontWeight: 700,
            padding: '1px 4px', borderRadius: 4, fontSize: '0.85em',
            letterSpacing: '0.02em', whiteSpace: 'nowrap',
          }}>{trimmed}</span>
        )
      })}
    </>
  )
}

function colorizeChildren(children) {
  return React.Children.map(children, child => {
    if (typeof child === 'string') return <ColorNum text={child} />
    if (child?.props?.children)   return React.cloneElement(child, {}, colorizeChildren(child.props.children))
    return child
  })
}

// ── Markdown overrides ────────────────────────────────────────
const MD_COMPONENTS = {
  table: ({ children }) => (
    <div className="overflow-x-auto my-3 rounded-xl shadow-sm" style={{ border: '1px solid #e2e8f0' }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead style={{ background: 'linear-gradient(135deg, #0f4c81, #0ea5e9)' }}>{children}</thead>,
  th: ({ children }) => (
    <th style={{ padding: '10px 14px', textAlign: 'left', color: 'white',
      fontWeight: 800, fontSize: 11, letterSpacing: '0.06em',
      textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{children}</th>
  ),
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => (
    <tr style={{ borderBottom: '1px solid #f1f5f9' }}
      onMouseEnter={e => e.currentTarget.style.background = '#f0f9ff'}
      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>{children}</tr>
  ),
  td: ({ children }) => (
    <td style={{ padding: '9px 14px', color: '#334155', verticalAlign: 'middle' }}>
      {colorizeChildren(children)}
    </td>
  ),
  p:  ({ children }) => <p style={{ marginBottom: 8, lineHeight: 1.75, color: '#334155' }}>{colorizeChildren(children)}</p>,
  strong: ({ children }) => <strong style={{ fontWeight: 800, color: '#0369a1', background: '#e0f2fe', padding: '1px 6px', borderRadius: 5, fontSize: '0.92em' }}>{children}</strong>,
  em: ({ children }) => <em style={{ color: '#92400e', fontStyle: 'normal', fontWeight: 600 }}>{children}</em>,
  ul: ({ children }) => <ul style={{ margin: '6px 0 8px 0', paddingLeft: 18, color: '#475569' }}>{children}</ul>,
  ol: ({ children }) => <ol style={{ margin: '6px 0 8px 0', paddingLeft: 18, color: '#475569' }}>{children}</ol>,
  li: ({ children }) => <li style={{ marginBottom: 4, lineHeight: 1.65 }}>{colorizeChildren(children)}</li>,
  h1: ({ children }) => <h1 style={{ fontSize: 15, fontWeight: 900, color: '#0c4a6e', margin: '14px 0 6px', paddingBottom: 4, borderBottom: '2px solid #bae6fd' }}>{children}</h1>,
  h2: ({ children }) => (
    <h2 style={{ fontSize: 13, fontWeight: 800, color: '#075985', margin: '12px 0 5px', display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ width: 3, height: 14, borderRadius: 2, background: 'linear-gradient(180deg,#0ea5e9,#38bdf8)', display: 'inline-block', flexShrink: 0 }} />
      {children}
    </h2>
  ),
  h3: ({ children }) => <h3 style={{ fontSize: 12, fontWeight: 700, color: '#0284c7', margin: '10px 0 4px' }}>{children}</h3>,
  code: ({ inline, children }) => inline
    ? <code style={{ background: '#e0f2fe', color: '#0369a1', padding: '1px 6px', borderRadius: 4, fontSize: '0.82em', fontFamily: 'monospace' }}>{children}</code>
    : <pre style={{ background: '#0c4a6e', color: '#bae6fd', borderRadius: 12, padding: '14px 16px', fontSize: 11, overflowX: 'auto', margin: '8px 0' }}><code>{children}</code></pre>,
  blockquote: ({ children }) => (
    <blockquote style={{ borderLeft: '4px solid #0ea5e9', paddingLeft: 12, paddingTop: 6, paddingBottom: 6, margin: '8px 0', background: 'linear-gradient(135deg, #e0f2fe, #f0f9ff)', borderRadius: '0 10px 10px 0', color: '#0369a1', fontWeight: 500 }}>{children}</blockquote>
  ),
  hr: () => <div style={{ margin: '12px 0', height: 1, background: 'linear-gradient(90deg, #0ea5e9 0%, #e0f2fe 100%)' }} />,
}

// ── TTS ───────────────────────────────────────────────────────
const TTS_LANG = {
  en: { bcp47: 'en-US', voices: ['Google US English', 'Microsoft David', 'Samantha'] },
  ur: { bcp47: 'ur-PK', voices: ['Microsoft Rizwan', 'Rizwan'] },
}

function speakText(text, lang = 'en', onEnd) {
  if (!window.speechSynthesis) return
  window.speechSynthesis.cancel()
  const clean = text.replace(/\|.*?\|/g,'').replace(/#{1,6}\s/g,'').replace(/\*\*(.+?)\*\*/g,'$1').replace(/\*(.+?)\*/g,'$1').replace(/\n{2,}/g,'. ').replace(/\n/g,' ').trim().slice(0, 1200)
  const cfg = TTS_LANG[lang] || TTS_LANG.en
  const utt = new SpeechSynthesisUtterance(clean)
  utt.lang  = cfg.bcp47; utt.rate = 0.92; utt.pitch = 1.0
  const voices = window.speechSynthesis.getVoices()
  const preferred = voices.find(v => cfg.voices.some(n => v.name.includes(n)))
  if (preferred) utt.voice = preferred
  utt.onend = onEnd; utt.onerror = onEnd
  window.speechSynthesis.speak(utt)
}

// ── PDF print ─────────────────────────────────────────────────
function printReport(messages) {
  const aiMsgs = messages.filter(m => m.role === 'assistant' && m.content.length > 40)
  if (!aiMsgs.length) return
  const toHtml = (md) => {
    let out = '', inTable = false, tableHtml = ''
    for (const line of md.split('\n')) {
      const l = line.trim()
      if (l.startsWith('|')) {
        if (!inTable) { inTable = true; tableHtml = '<table><thead>' }
        const cells = l.split('|').slice(1,-1).map(c => c.trim())
        if (/^\|[\s\-|:]+\|$/.test(l)) { tableHtml += '</thead><tbody>'; continue }
        tableHtml += `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`
      } else {
        if (inTable) { out += tableHtml + '</tbody></table>'; inTable = false; tableHtml = '' }
        out += l ? `<p>${l.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>')}</p>` : '<br>'
      }
    }
    return out
  }
  const win = window.open('', '_blank', 'width=900,height=700')
  win.document.write(`<!DOCTYPE html><html><head><title>Sales AI Report — ${new Date().toLocaleDateString()}</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Segoe UI',Arial,sans-serif;color:#1e293b;padding:48px}
h1{font-size:22px;font-weight:900;color:#0c4a6e;margin-bottom:6px}.meta{font-size:12px;color:#94a3b8;margin-bottom:32px}
.response{margin-bottom:24px;padding:20px;border:1px solid #e0f2fe;border-radius:12px;background:#f0f9ff}
table{border-collapse:collapse;width:100%;margin:12px 0}thead{background:linear-gradient(135deg,#0369a1,#0ea5e9)}
th{padding:9px 12px;color:white;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;text-align:left}
td{padding:8px 12px;font-size:12px;color:#334155;border-bottom:1px solid #f1f5f9}
p{font-size:13px;line-height:1.7;margin-bottom:8px}strong{font-weight:700}
@media print{body{padding:24px}}</style></head><body>
<h1>Sales AI Analytics Report</h1>
<p class="meta">Generated: ${new Date().toLocaleString()} · RetailsAI Platform · Shop Sales 2023–2026</p>
${aiMsgs.map(m => `<div class="response">${toHtml(m.content)}</div>`).join('')}
<script>setTimeout(()=>window.print(),500)<\/script></body></html>`)
  win.document.close()
}

// ── Voice input ───────────────────────────────────────────────
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition

// ── Chat bubble ───────────────────────────────────────────────
function ChatBubble({ message, onFollowUp, onSpeak }) {
  const isUser = message.role === 'user'
  const cs     = message.confidence ? (CONF_STYLE[message.confidence] || CONF_STYLE.medium) : null
  return (
    <div className={`flex gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
      <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-xs font-black shadow-sm text-white"
        style={{ background: isUser ? 'linear-gradient(135deg,#0284c7,#0369a1)' : 'linear-gradient(135deg,#0c4a6e,#075985)' }}>
        {isUser ? 'U' : 'AI'}
      </div>
      <div className={`flex-1 max-w-2xl flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}>
        <div className={`px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-sm ${isUser ? 'text-white rounded-tr-sm' : 'bg-white text-slate-800 rounded-tl-sm'}`}
          style={isUser
            ? { background: 'linear-gradient(135deg,#0284c7,#0369a1)' }
            : { border: '1px solid #bae6fd' }}>
          {isUser
            ? <p>{message.content}</p>
            : <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{message.content}</ReactMarkdown>
          }
        </div>
        {!isUser && (
          <div className="flex flex-wrap items-center gap-2">
            {cs && (
              <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full"
                style={{ background: cs.bg, color: cs.text }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: cs.dot }} />
                {message.confidence} confidence
              </span>
            )}
            {window.speechSynthesis && message.content.length > 10 && (
              <button onClick={() => onSpeak(message.content)}
                className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full"
                style={{ background: '#e0f2fe', color: '#0369a1' }}>
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM14.657 2.929a1 1 0 011.414 0A9.972 9.972 0 0119 10a9.972 9.972 0 01-2.929 7.071 1 1 0 01-1.414-1.414A7.971 7.971 0 0017 10c0-2.21-.894-4.208-2.343-5.657a1 1 0 010-1.414zm-2.829 2.828a1 1 0 011.415 0A5.983 5.983 0 0115 10a5.984 5.984 0 01-1.757 4.243 1 1 0 01-1.415-1.415A3.984 3.984 0 0013 10a3.983 3.983 0 00-1.172-2.828 1 1 0 010-1.415z" clipRule="evenodd" />
                </svg>
                Speak
              </button>
            )}
          </div>
        )}
        {!isUser && message.sources?.length > 0 && (
          <p className="text-xs text-slate-400">
            <span className="font-medium">Sources: </span>{message.sources.join(' · ')}
          </p>
        )}
        {!isUser && message.followUpSuggestions?.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {message.followUpSuggestions.map((s, i) => (
              <button key={i} onClick={() => onFollowUp?.(s)}
                className="text-xs px-3 py-1.5 rounded-full font-medium transition-all hover:shadow-sm"
                style={{ background: '#e0f2fe', color: '#0284c7', border: '1px solid #7dd3fc' }}>
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Prompt categories ─────────────────────────────────────────
const PROMPT_CATEGORIES = [
  {
    id: 'summary', label: 'Summary',
    icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>,
    prompts: [
      'Give me a complete sales overview for all years',
      'What is the total dispatch and net sale across all shops?',
      'Summarize dispatch, wastage, and net sale by year as a table',
      'What is the overall efficiency and wastage rate?',
      'Which year showed the highest growth in dispatch?',
    ],
  },
  {
    id: 'shops', label: 'Shop Analysis',
    icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg>,
    prompts: [
      'List the top 10 shops by total dispatch as a table',
      'Which shops are the bottom 10 performers?',
      'Show me shops with dispatch above 200 million',
      'Compare the top 5 and bottom 5 shops side by side',
      'Which shops improved significantly from 2023 to 2025?',
    ],
  },
  {
    id: 'wastage', label: 'Wastage Risk',
    icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>,
    prompts: [
      'Which 10 shops have the highest wastage rate?',
      'List all departments with wastage above 5%',
      'What is the wastage trend from 2023 to 2026?',
      'Which department has the worst wastage rate?',
      'Show shops where wastage exceeds cutting — risk analysis',
    ],
  },
  {
    id: 'departments', label: 'Departments',
    icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>,
    prompts: [
      'Show dispatch by department as a ranked table',
      'Which department has the highest net sale?',
      'Compare department 41-01 vs 61-07 performance',
      'Which departments have wastage above the 3% target?',
      'What percentage of total dispatch does dept 77-03 contribute?',
    ],
  },
  {
    id: 'trend', label: 'Trends',
    icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg>,
    prompts: [
      'Show monthly dispatch trend for 2024 as a table',
      'Which month had peak dispatch across all years?',
      'How did 2024 compare to 2023 month by month?',
      'Show year-over-year growth rate as a table',
      'Identify the lowest performing months and possible reasons',
    ],
  },
  {
    id: 'management', label: 'Management',
    icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>,
    prompts: [
      'Executive summary — one paragraph for board presentation',
      'Top 3 action items to reduce wastage',
      'Which shops need immediate management review?',
      'What is our net sale performance vs total dispatch as a %?',
      'Full performance report: shops, departments, and trends as tables',
    ],
  },
]

// ─────────────────────────────────────────────────────────────
export default function SalesChatPage() {
  const { locale } = useLocaleStore()

  const [messages, setMessages] = useState([{
    role: 'assistant',
    content: "Hello! I'm your **Sales AI Assistant**.\n\nI have full access to **214 shops**, **22 departments**, and **4 years** (2023–2026) of dispatch, wastage, and net sale data.\n\nAsk me anything — compare shops, analyse wastage risk, view department trends, or get an executive summary.",
  }])

  const [input,     setInput]     = useState('')
  const [loading,   setLoading]   = useState(false)
  const [listening, setListening] = useState(false)
  const [speaking,  setSpeaking]  = useState(false)
  const [speakLang, setSpeakLang] = useState('en')
  const [activeCategory, setActiveCategory] = useState('summary')

  const bottomRef  = useRef(null)
  const inputRef   = useRef(null)
  const recognizer = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // ── Send message ──────────────────────────────────────────────
  async function sendMessage(question) {
    if (!question.trim() || loading) return
    setMessages(prev => [...prev, { role: 'user', content: question.trim() }])
    setInput('')
    setLoading(true)

    try {
      const history = messages
        .filter(m => m.role !== 'assistant' || !m.isIntro)
        .slice(-6)
        .map(m => ({ role: m.role, content: m.content }))

      const res  = await shopSaleApi.chat({ question: question.trim(), locale, history })
      const data = res.data

      setMessages(prev => [...prev, {
        role:                'assistant',
        content:             data.answer,
        confidence:          data.confidence,
        sources:             data.sources,
        followUpSuggestions: data.followUpSuggestions,
      }])
    } catch (err) {
      setMessages(prev => [...prev, {
        role:    'assistant',
        content: `Sorry, I encountered an error: ${err.response?.data?.error || err.message}`,
      }])
    } finally {
      setLoading(false)
      inputRef.current?.focus()
    }
  }

  // ── Voice input ───────────────────────────────────────────────
  function toggleVoice() {
    if (!SpeechRecognitionAPI) { alert('Voice input not supported. Use Chrome or Edge.'); return }
    if (listening) { recognizer.current?.stop(); setListening(false); return }
    const rec = new SpeechRecognitionAPI()
    rec.lang = locale === 'ur' ? 'ur-PK' : 'en-US'
    rec.continuous = false; rec.interimResults = false
    rec.onresult = e => { setInput(p => p ? p + ' ' + e.results[0][0].transcript : e.results[0][0].transcript); setListening(false) }
    rec.onerror  = () => setListening(false)
    rec.onend    = () => setListening(false)
    recognizer.current = rec; rec.start(); setListening(true)
  }

  // ── TTS ───────────────────────────────────────────────────────
  const handleSpeak = useCallback((text) => {
    if (speaking) { window.speechSynthesis?.cancel(); setSpeaking(false); return }
    setSpeaking(true)
    speakText(text, speakLang, () => setSpeaking(false))
  }, [speaking, speakLang])

  const activeCategoryData = PROMPT_CATEGORIES.find(c => c.id === activeCategory)

  return (
    <div className="flex flex-col h-full max-h-[calc(100vh-7rem)]">

      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900">Sales AI Assistant</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            214 shops · 22 departments · 2023–2026 · dispatch / wastage / net sale
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">

          {/* TTS language */}
          {window.speechSynthesis && (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Voice:</span>
              <div className="flex gap-0.5 bg-slate-100 rounded-lg p-0.5">
                {[{code:'en',label:'EN'},{code:'ur',label:'UR'}].map(l => (
                  <button key={l.code} onClick={() => setSpeakLang(l.code)}
                    className="text-xs px-2.5 py-1 rounded-md font-bold transition-all duration-150"
                    style={speakLang === l.code
                      ? { background: 'linear-gradient(135deg,#0284c7,#0369a1)', color: 'white', boxShadow: '0 1px 4px rgba(3,105,161,.4)' }
                      : { color: '#64748b' }}>
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Export PDF */}
          <button onClick={() => printReport(messages)}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-sky-200 text-sky-700 bg-sky-50 hover:bg-sky-100 transition-colors">
            Export PDF
          </button>

          {/* Clear */}
          <button onClick={() => { window.speechSynthesis?.cancel(); setSpeaking(false); setMessages([{ role:'assistant', content:'Chat cleared. How can I help?' }]) }}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 transition-colors">
            Clear
          </button>
        </div>
      </div>

      {/* Prompt category tabs */}
      <div className="flex gap-1 mb-3 overflow-x-auto pb-1 scrollbar-hide flex-shrink-0">
        {PROMPT_CATEGORIES.map(cat => (
          <button key={cat.id} onClick={() => setActiveCategory(cat.id)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg whitespace-nowrap transition-all flex-shrink-0"
            style={activeCategory === cat.id
              ? { background: 'linear-gradient(135deg,#0284c7,#0369a1)', color: 'white', boxShadow: '0 2px 6px rgba(3,105,161,.3)' }
              : { background: '#f1f5f9', color: '#64748b' }}>
            {cat.icon}{cat.label}
          </button>
        ))}
      </div>

      {/* Prompt chips */}
      <div className="flex flex-wrap gap-1.5 mb-3 flex-shrink-0">
        {activeCategoryData?.prompts.map((prompt, i) => (
          <button key={i} onClick={() => sendMessage(prompt)}
            className="text-xs px-3 py-1.5 rounded-full font-medium border transition-all hover:shadow-sm"
            style={{ background: '#f0f9ff', color: '#0369a1', borderColor: '#bae6fd' }}>
            {prompt}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto space-y-5 pr-1 pb-2">
        {messages.map((msg, i) => (
          <ChatBubble key={i} message={msg}
            onFollowUp={q => sendMessage(q)}
            onSpeak={handleSpeak} />
        ))}

        {/* Loading indicator */}
        {loading && (
          <div className="flex gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-xs font-black text-white shadow-sm"
              style={{ background: 'linear-gradient(135deg,#0c4a6e,#075985)' }}>AI</div>
            <div className="bg-white border border-sky-100 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm">
              <div className="flex gap-1.5 items-center">
                <span className="text-xs text-slate-400 font-medium">Analysing sales data</span>
                {[0,1,2].map(i => (
                  <span key={i} className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-bounce"
                    style={{ animationDelay: `${i * 0.15}s` }} />
                ))}
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div className="mt-3 flex gap-2 items-end flex-shrink-0">
        <div className="flex-1 relative">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input) } }}
            placeholder="Ask about shops, departments, wastage, trends…"
            className="w-full resize-none rounded-2xl border border-slate-200 bg-white px-4 py-3 pr-12 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-300 shadow-sm leading-relaxed"
            style={{ maxHeight: 120, overflowY: 'auto' }}
          />
          {/* Voice input button */}
          {SpeechRecognitionAPI && (
            <button onClick={toggleVoice}
              className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center transition-all"
              style={{ background: listening ? '#fee2e2' : '#e0f2fe', color: listening ? '#ef4444' : '#0284c7' }}
              title={listening ? 'Stop listening' : 'Voice input'}>
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd" />
              </svg>
            </button>
          )}
        </div>

        {/* Send */}
        <button onClick={() => sendMessage(input)} disabled={loading || !input.trim()}
          className="w-11 h-11 rounded-2xl flex items-center justify-center transition-all flex-shrink-0 disabled:opacity-40"
          style={{ background: 'linear-gradient(135deg,#0284c7,#0369a1)', boxShadow: '0 2px 8px rgba(3,105,161,.35)' }}>
          <svg className="w-4.5 h-4.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
          </svg>
        </button>
      </div>

      {/* Listening overlay */}
      {listening && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-white border border-sky-200 shadow-xl rounded-full px-5 py-2.5 z-50">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-500 animate-ping" />
          <span className="text-sm font-semibold text-sky-700">Listening…</span>
        </div>
      )}
    </div>
  )
}
