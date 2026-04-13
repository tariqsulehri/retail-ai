/**
 * ChatPage — AI Analytics Assistant with:
 *   • Markdown table rendering (react-markdown + remark-gfm)
 *   • Voice input  (Web Speech API — SpeechRecognition)
 *   • Text-to-Speech output (Web Speech API — speechSynthesis)
 *   • PDF / Print export of AI responses
 */
import React, { useState, useRef, useEffect, useCallback } from 'react'
import ReactMarkdown  from 'react-markdown'
import remarkGfm      from 'remark-gfm'
import { useLocaleStore } from '@/store/localeStore'
import apiClient          from '@/api/client'

// ── Confidence badge styles ──────────────────────────────────
const CONF_STYLE = {
  high:   { bg: '#ecfdf5', text: '#065f46', dot: '#10b981' },
  medium: { bg: '#fffbeb', text: '#92400e', dot: '#f59e0b' },
  low:    { bg: '#fff1f2', text: '#9f1239', dot: '#f43f5e' },
}

// ── Smart number colorizer ────────────────────────────────────
// Splits any string by numeric tokens and wraps each with colour.
//   +1,234  → emerald
//   -1,234  → rose
//   45.6%   → amber
//   plain   → indigo bold
function ColorNum({ text }) {
  if (!text || typeof text !== 'string') return <>{text}</>
  // token = optional sign + digits + optional decimal + optional %/K/M
  const parts = text.split(/([\+\-]?[\d,]+\.?\d*\s*(?:%|K|M)?)/g)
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
          }}>
            {trimmed}
          </span>
        )
      })}
    </>
  )
}

// Recursively walk React children and colorize leaf strings
function colorizeChildren(children) {
  return React.Children.map(children, child => {
    if (typeof child === 'string') return <ColorNum text={child} />
    if (child?.props?.children) {
      return React.cloneElement(child, {}, colorizeChildren(child.props.children))
    }
    return child
  })
}

// ── Markdown component overrides ─────────────────────────────
const MD_COMPONENTS = {
  // ── Tables ──────────────────────────────────────────────────
  table: ({ children }) => (
    <div className="overflow-x-auto my-3 rounded-xl shadow-sm" style={{ border: '1px solid #e2e8f0' }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead style={{ background: 'linear-gradient(135deg, #312e81, #4f46e5)' }}>
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th style={{
      padding: '10px 14px', textAlign: 'left', color: 'white', fontWeight: 800,
      fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap',
    }}>
      {children}
    </th>
  ),
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => (
    <tr style={{ borderBottom: '1px solid #f1f5f9' }}
      onMouseEnter={e => e.currentTarget.style.background = '#f8faff'}
      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
      {children}
    </tr>
  ),
  // Table cells — auto-colorize numbers
  td: ({ children }) => (
    <td style={{ padding: '9px 14px', color: '#334155', verticalAlign: 'middle' }}>
      {colorizeChildren(children)}
    </td>
  ),

  // ── Text blocks ─────────────────────────────────────────────
  p: ({ children }) => (
    <p style={{ marginBottom: 8, lineHeight: 1.75, color: '#334155' }}>
      {colorizeChildren(children)}
    </p>
  ),

  // Bold = indigo highlighted chip
  strong: ({ children }) => (
    <strong style={{
      fontWeight: 800, color: '#3730a3',
      background: '#eef2ff', padding: '1px 6px',
      borderRadius: 5, fontSize: '0.92em',
    }}>
      {children}
    </strong>
  ),

  // Emphasis = amber
  em: ({ children }) => (
    <em style={{ color: '#92400e', fontStyle: 'normal', fontWeight: 600 }}>
      {children}
    </em>
  ),

  // Lists
  ul: ({ children }) => (
    <ul style={{ margin: '6px 0 8px 0', paddingLeft: 18, color: '#475569' }}>
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol style={{ margin: '6px 0 8px 0', paddingLeft: 18, color: '#475569' }}>
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li style={{ marginBottom: 4, lineHeight: 1.65 }}>
      {colorizeChildren(children)}
    </li>
  ),

  // Headings
  h1: ({ children }) => (
    <h1 style={{
      fontSize: 15, fontWeight: 900, color: '#1e1b4b',
      margin: '14px 0 6px', paddingBottom: 4,
      borderBottom: '2px solid #e0e7ff',
    }}>
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 style={{
      fontSize: 13, fontWeight: 800, color: '#312e81',
      margin: '12px 0 5px',
      display: 'flex', alignItems: 'center', gap: 6,
    }}>
      <span style={{ width: 3, height: 14, borderRadius: 2, background: 'linear-gradient(180deg,#6366f1,#818cf8)', display: 'inline-block', flexShrink: 0 }} />
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 style={{ fontSize: 12, fontWeight: 700, color: '#4338ca', margin: '10px 0 4px' }}>
      {children}
    </h3>
  ),

  // Code
  code: ({ inline, children }) => inline
    ? <code style={{ background: '#eef2ff', color: '#4338ca', padding: '1px 6px', borderRadius: 4, fontSize: '0.82em', fontFamily: 'monospace' }}>{children}</code>
    : <pre style={{ background: '#1e1b4b', color: '#c7d2fe', borderRadius: 12, padding: '14px 16px', fontSize: 11, overflowX: 'auto', margin: '8px 0' }}><code>{children}</code></pre>,

  // Blockquote = insight/callout box
  blockquote: ({ children }) => (
    <blockquote style={{
      borderLeft: '4px solid #6366f1', paddingLeft: 12, paddingTop: 6, paddingBottom: 6,
      margin: '8px 0', background: 'linear-gradient(135deg, #eef2ff, #f5f3ff)',
      borderRadius: '0 10px 10px 0', color: '#3730a3', fontWeight: 500,
    }}>
      {children}
    </blockquote>
  ),

  // Horizontal rule = section divider
  hr: () => (
    <div style={{ margin: '12px 0', height: 1, background: 'linear-gradient(90deg, #6366f1 0%, #e0e7ff 100%)' }} />
  ),
}

// ── Print the AI chat response as PDF ────────────────────────
function printAsReport(messages) {
  const aiMessages = messages.filter(m => m.role === 'assistant' && m.content.length > 40)
  if (!aiMessages.length) return

  const rows = aiMessages.map(m => {
    // Convert markdown table to basic HTML table for print
    const html = m.content
      .replace(/### (.+)/g, '<h3>$1</h3>')
      .replace(/## (.+)/g, '<h2>$1</h2>')
      .replace(/## (.+)/g, '<h2>$1</h2>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .split('\n')
      .map(line => {
        if (line.startsWith('|')) return line  // handle below
        return line ? `<p>${line}</p>` : ''
      })
      .join('\n')

    // Convert markdown table rows to HTML table
    const tableConverted = (() => {
      let inTable = false
      let tableHTML = ''
      let result = ''
      const lines = m.content.split('\n')
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim()
        if (line.startsWith('|')) {
          if (!inTable) { inTable = true; tableHTML = '<table><thead>' }
          const cells = line.split('|').slice(1, -1).map(c => c.trim())
          const isHeader = i + 1 < lines.length && /^\|[\s\-|]+\|$/.test(lines[i + 1])
          const isSeparator = /^\|[\s\-|:]+\|$/.test(line)
          if (isSeparator) { tableHTML += '</thead><tbody>'; continue }
          const tag = isHeader ? 'th' : 'td'
          tableHTML += `<tr>${cells.map(c => `<${tag}>${c}</${tag}>`).join('')}</tr>`
        } else {
          if (inTable) { inTable = false; tableHTML += '</tbody></table>'; result += tableHTML; tableHTML = '' }
          result += line ? `<p>${line.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>` : '<br>'
        }
      }
      if (inTable) result += tableHTML + '</tbody></table>'
      return result
    })()
    return tableConverted
  })

  const win = window.open('', '_blank', 'width=900,height=700')
  win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>AI Analytics Report — ${new Date().toLocaleDateString()}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; padding: 48px; background: white; }
    h1 { font-size: 22px; font-weight: 900; color: #1e1b4b; margin-bottom: 6px; }
    .meta { font-size: 12px; color: #94a3b8; margin-bottom: 36px; }
    .response { margin-bottom: 28px; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fafafe; }
    h2 { font-size: 15px; font-weight: 700; color: #312e81; margin: 16px 0 8px; }
    h3 { font-size: 13px; font-weight: 700; color: #4338ca; margin: 12px 0 6px; }
    p { font-size: 13px; line-height: 1.7; color: #334155; margin-bottom: 8px; }
    table { border-collapse: collapse; width: 100%; margin: 16px 0; border-radius: 8px; overflow: hidden; }
    thead { background: linear-gradient(135deg, #6366f1, #4f46e5); }
    th { padding: 10px 14px; text-align: left; color: white; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }
    td { padding: 9px 14px; font-size: 12px; color: #334155; border-bottom: 1px solid #f1f5f9; }
    tr:nth-child(even) td { background: #f8faff; }
    strong { font-weight: 700; color: #1e293b; }
    @media print { body { padding: 24px; } .no-print { display: none; } }
  </style>
</head>
<body>
  <h1>AI Analytics Report</h1>
  <p class="meta">Generated: ${new Date().toLocaleString()} · RetailsAI Executive Platform</p>
  ${rows.map(r => `<div class="response">${r}</div>`).join('')}
  <script>setTimeout(() => window.print(), 500)<\/script>
</body>
</html>`)
  win.document.close()
}

// ── Speak text using Web Speech API ──────────────────────────
const TTS_LANG_CONFIG = {
  en: {
    bcp47:    'en-US',
    voices:   ['Google US English', 'Microsoft David', 'Samantha', 'Daniel'],
  },
  ur: {
    bcp47:    'ur-PK',
    voices:   ['Microsoft Rizwan', 'Rizwan', 'Google हिन्दी'],  // fallback to nearest available
  },
}

let currentUtterance = null
function speakText(text, lang = 'en', onEnd) {
  if (!window.speechSynthesis) return
  window.speechSynthesis.cancel()
  // Strip markdown symbols for clean speech
  const clean = text
    .replace(/\|.*?\|/g, '')         // table pipes
    .replace(/#{1,6}\s/g, '')        // headings
    .replace(/\*\*(.+?)\*\*/g, '$1') // bold
    .replace(/\*(.+?)\*/g, '$1')     // italic
    .replace(/[-_]{3,}/g, '')        // separators
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .trim()
    .slice(0, 1200)
  const cfg = TTS_LANG_CONFIG[lang] || TTS_LANG_CONFIG.en
  const utt = new SpeechSynthesisUtterance(clean)
  utt.rate  = lang === 'ur' ? 0.88 : 0.92
  utt.pitch = 1.0
  utt.lang  = cfg.bcp47
  const voices   = window.speechSynthesis.getVoices()
  const preferred = voices.find(v => cfg.voices.some(n => v.name.includes(n)))
  // If no Urdu voice found, fall back to any available voice for that lang
  const fallback = lang === 'ur'
    ? voices.find(v => v.lang.startsWith('ur') || v.lang.startsWith('hi'))
    : null
  if (preferred) utt.voice = preferred
  else if (fallback) utt.voice = fallback
  utt.onend  = onEnd
  utt.onerror = onEnd
  currentUtterance = utt
  window.speechSynthesis.speak(utt)
}

function stopSpeaking() {
  if (window.speechSynthesis) window.speechSynthesis.cancel()
}

// ── Voice input ───────────────────────────────────────────────
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition

// ── Chat Bubble ──────────────────────────────────────────────
function ChatBubble({ message, onFollowUp, onSpeak }) {
  const isUser = message.role === 'user'
  const conf   = message.confidence
  const cs     = conf ? (CONF_STYLE[conf] || CONF_STYLE.medium) : null

  return (
    <div className={`flex gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
      {/* Avatar */}
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-xs font-black shadow-sm ${
        isUser ? 'text-white' : 'text-indigo-200'
      }`} style={{ background: isUser
        ? 'linear-gradient(135deg, #3b82f6, #2563eb)'
        : 'linear-gradient(135deg, #0f172a, #1e1b4b)' }}>
        {isUser ? 'U' : 'AI'}
      </div>

      <div className={`flex-1 max-w-2xl flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}>

        {/* Bubble */}
        <div className={`px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-sm ${
          isUser
            ? 'text-white rounded-tr-sm'
            : 'bg-white text-slate-800 rounded-tl-sm'
        }`} style={isUser
          ? { background: 'linear-gradient(135deg, #3b82f6, #2563eb)', border: 'none' }
          : { border: '1px solid #e2e8f0' }
        }>
          {isUser ? (
            <p>{message.content}</p>
          ) : (
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
              {message.content}
            </ReactMarkdown>
          )}
        </div>

        {/* AI action bar */}
        {!isUser && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Confidence badge */}
            {cs && (
              <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full"
                style={{ background: cs.bg, color: cs.text }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: cs.dot }} />
                {conf} confidence
              </span>
            )}

            {/* Speak button */}
            {window.speechSynthesis && message.content.length > 10 && (
              <button onClick={() => onSpeak(message.content)}
                className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full transition-colors"
                style={{ background: '#eff6ff', color: '#2563eb' }}
                title="Read aloud">
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM14.657 2.929a1 1 0 011.414 0A9.972 9.972 0 0119 10a9.972 9.972 0 01-2.929 7.071 1 1 0 01-1.414-1.414A7.971 7.971 0 0017 10c0-2.21-.894-4.208-2.343-5.657a1 1 0 010-1.414zm-2.829 2.828a1 1 0 011.415 0A5.983 5.983 0 0115 10a5.984 5.984 0 01-1.757 4.243 1 1 0 01-1.415-1.415A3.984 3.984 0 0013 10a3.983 3.983 0 00-1.172-2.828 1 1 0 010-1.415z" clipRule="evenodd" />
                </svg>
                Speak
              </button>
            )}

            {/* Tool used */}
            {message.toolUsed && (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full"
                style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                {message.toolUsed}
              </span>
            )}
          </div>
        )}

        {/* Sources */}
        {!isUser && message.sources?.length > 0 && (
          <p className="text-xs text-slate-400">
            <span className="font-medium">Sources: </span>
            {message.sources.join(' · ')}
          </p>
        )}

        {/* Follow-up chips */}
        {!isUser && message.followUpSuggestions?.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {message.followUpSuggestions.map((s, i) => (
              <button key={i} onClick={() => onFollowUp?.(s)}
                className="text-xs px-3 py-1.5 rounded-full font-medium transition-all hover:shadow-sm"
                style={{ background: '#eff6ff', color: '#3b82f6', border: '1px solid #bfdbfe' }}>
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
export default function ChatPage() {
  const { locale, period } = useLocaleStore()

  const [messages,  setMessages]  = useState([{
    role: 'assistant',
    content: "Hello! I'm your **AI Analytics Assistant**. Ask me anything about your dispatch and sale reports.\n\nTry: *\"Which branch had the highest loss?\"* or *\"Show me all branch performance as a table\"*",
  }])

  const [input,     setInput]     = useState('')
  const [loading,   setLoading]   = useState(false)
  const [listening, setListening] = useState(false)
  const [speaking,  setSpeaking]  = useState(false)
  const [speakLang, setSpeakLang] = useState('en')  // TTS language — independent of UI locale

  const bottomRef  = useRef(null)
  const inputRef   = useRef(null)
  const recognizer = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // ── Send message ────────────────────────────────────────────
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

      const res  = await apiClient.post('/rag/query', { question: question.trim(), lang: locale, period, history })
      const data = res.data.data || res.data

      const aiMessage = {
        role:                'assistant',
        content:             data.answer,
        confidence:          data.confidence,
        sources:             data.sources,
        followUpSuggestions: data.followUpSuggestions,
        toolUsed:            data.toolUsed,
      }
      setMessages(prev => [...prev, aiMessage])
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

  // ── Voice Input ─────────────────────────────────────────────
  function toggleVoice() {
    if (!SpeechRecognitionAPI) {
      alert('Voice input is not supported in this browser. Try Chrome or Edge.')
      return
    }
    if (listening) {
      recognizer.current?.stop()
      setListening(false)
      return
    }
    const rec = new SpeechRecognitionAPI()
    rec.lang = locale === 'ar' ? 'ar-SA' : locale === 'ur' ? 'ur-PK' : locale === 'fr' ? 'fr-FR' : 'en-US'
    rec.continuous = false
    rec.interimResults = false
    rec.onresult = (e) => {
      const transcript = e.results[0][0].transcript
      setInput(prev => prev ? prev + ' ' + transcript : transcript)
      setListening(false)
    }
    rec.onerror = () => setListening(false)
    rec.onend   = () => setListening(false)
    recognizer.current = rec
    rec.start()
    setListening(true)
  }

  // ── TTS ─────────────────────────────────────────────────────
  const handleSpeak = useCallback((text) => {
    if (speaking) { stopSpeaking(); setSpeaking(false); return }
    setSpeaking(true)
    speakText(text, speakLang, () => setSpeaking(false))
  }, [speaking, speakLang])

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input) }
  }

  function clearChat() {
    stopSpeaking()
    setSpeaking(false)
    setMessages([{ role: 'assistant', content: 'Chat cleared. How can I help you today?' }])
  }

  // ── Classified prompt panel — tabbed categories ─────────────
  const [activeCategory, setActiveCategory] = useState('summary')

  const PROMPT_CATEGORIES = [
    {
      id:    'summary',
      label: 'Summary',
      icon: (
        // Chart bar icon
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
      prompts: [
        'Company-wide KPI summary',
        'Total dispatched vs sold',
        'Net diff overview',
        'Overall return rate',
        'How many branches in surplus vs loss?',
      ],
    },
    {
      id:    'branch',
      label: 'Branch Analysis',
      icon: (
        // Building (office) icon
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0H5m14 0h2m-2 0h-2M5 21H3m2 0h2m0-10h4m-4 4h4m-4 4h4M9 7h6" />
        </svg>
      ),
      prompts: [
        'Top 5 branches by sale',
        'Worst 5 branches by loss',
        'All branches as a table',
        'Compare top 3 vs bottom 3',
        'Which branch needs urgent attention?',
        'Branches where sale exceeds dispatch',
      ],
    },
    {
      id:    'item',
      label: 'Item Analysis',
      icon: (
        // Cube icon
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10" />
        </svg>
      ),
      prompts: [
        'Items with highest loss',
        'Best performing items',
        'All 18 items ranked by diff',
        'Which items are in surplus?',
        'Item-wise dispatch vs sale table',
      ],
    },
    {
      id:    'drilldown',
      label: 'Drill-Down',
      icon: (
        // Magnifying glass icon
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M21 21l-4.35-4.35M17 11A6 6 0 105 11a6 6 0 0012 0z" />
        </svg>
      ),
      prompts: [
        'Break down the top branch by item',
        'Show loss breakdown by item for worst branch',
        'Which items drive the most loss?',
        'Return rate per item',
        'Diff trend across all branches for one item',
      ],
    },
    {
      id:    'report',
      label: 'Management Report',
      icon: (
        // Document icon
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
      prompts: [
        'Executive summary in one paragraph',
        'Action items for management',
        'Which 3 branches should be reviewed?',
        'Forecast risk areas',
        'Full performance report as a table',
      ],
    },
    {
      id: 'shop-summary', label: 'Shop Summary',
      icon: (
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
        </svg>
      ),
      prompts: [
        'What is the total dispatch and net sale across all shops?',
        'Which year had highest dispatch growth?',
        'What is the overall wastage rate for all shops?',
        'Summarize shop performance in a table by year',
        'Which departments have the highest wastage risk?',
      ],
    },
    {
      id: 'shop-detail', label: 'Shop Detail',
      icon: (
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
      prompts: [
        'List top 10 shops by total dispatch as a table',
        'Which shops have wastage above 5%?',
        'Which 5 shops have the lowest efficiency?',
        'Compare shop performance across 2023 vs 2024',
        'Which department has wastage above 10% — list shops',
      ],
    },
  ]

  const activeCategoryData = PROMPT_CATEGORIES.find(c => c.id === activeCategory)

  return (
    <div className="flex flex-col h-full max-h-[calc(100vh-7rem)]">

      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-xl font-black text-slate-900">AI Analytics Assistant</h1>
          <p className="text-xs text-slate-400 mt-0.5 font-medium">
            Ask questions · Get markdown tables · Export to PDF
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* TTS language toggle */}
          {window.speechSynthesis && (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Voice:</span>
              <div className="flex gap-0.5 bg-slate-100 rounded-lg p-0.5">
                {[{ code: 'en', label: 'EN' }, { code: 'ur', label: 'UR' }].map(l => (
                  <button key={l.code} onClick={() => setSpeakLang(l.code)}
                    className="text-xs px-2.5 py-1 rounded-md font-bold transition-all duration-150"
                    style={speakLang === l.code
                      ? { background: 'linear-gradient(135deg, #6366f1, #4f46e5)', color: 'white' }
                      : { color: '#64748b' }}>
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Export PDF */}
          <button onClick={() => printAsReport(messages)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg transition-all hover:shadow-sm"
            style={{ background: 'linear-gradient(135deg, #6366f1, #4f46e5)', color: 'white' }}
            title="Export conversation to PDF">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Export PDF
          </button>
          <button onClick={clearChat}
            className="text-xs text-slate-400 hover:text-slate-600 border border-slate-200 rounded-lg px-3 py-1.5 bg-white">
            Clear
          </button>
        </div>
      </div>

      {/* AI Status */}
      <RagStatus />

      {/* Classified prompt panel — always visible, tabbed categories */}
      <div className="bg-white rounded-2xl p-3 mb-3" style={{ border: '1px solid #e2e8f0' }}>

        {/* Tab row — horizontally scrollable pill tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 mb-2.5 scrollbar-hide">
          {PROMPT_CATEGORIES.map(cat => {
            const isActive = cat.id === activeCategory
            return (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className="flex-shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full transition-all"
                style={isActive
                  ? { background: 'linear-gradient(135deg, #6366f1, #4f46e5)', color: 'white' }
                  : { background: '#f1f5f9', color: '#475569' }
                }
              >
                {cat.icon}
                {cat.label}
              </button>
            )
          })}
        </div>

        {/* Prompt chips for the active category */}
        <div className="flex flex-wrap gap-1.5">
          {activeCategoryData?.prompts.map((prompt, i) => (
            <button
              key={i}
              onClick={() => sendMessage(prompt)}
              disabled={loading}
              className="text-xs font-semibold px-3 py-1.5 rounded-full transition-colors disabled:opacity-40"
              style={{
                background: 'white',
                color: '#4f46e5',
                border: '1px solid #6366f1',
              }}
              onMouseEnter={e => { if (!loading) e.currentTarget.style.background = '#eef2ff' }}
              onMouseLeave={e => { e.currentTarget.style.background = 'white' }}
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto rounded-2xl p-4 space-y-5 mb-3"
        style={{ background: 'linear-gradient(180deg, #f8faff 0%, #f1f5f9 100%)', border: '1px solid #e2e8f0' }}>
        {messages.map((msg, i) => (
          <ChatBubble
            key={i}
            message={msg}
            onFollowUp={(q) => sendMessage(q)}
            onSpeak={handleSpeak}
          />
        ))}

        {/* Typing indicator */}
        {loading && (
          <div className="flex gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-indigo-200 text-xs font-black"
              style={{ background: 'linear-gradient(135deg, #0f172a, #1e1b4b)' }}>AI</div>
            <div className="bg-white rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm flex items-center gap-1.5"
              style={{ border: '1px solid #e2e8f0' }}>
              {[0, 150, 300].map(delay => (
                <span key={delay} className="w-2 h-2 rounded-full animate-bounce"
                  style={{ background: '#6366f1', animationDelay: `${delay}ms` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input area */}
      <div className="flex gap-2 items-end bg-white rounded-2xl p-3 shadow-sm"
        style={{ border: '1px solid #e2e8f0' }}>

        {/* Voice input button */}
        <button onClick={toggleVoice}
          title={listening ? 'Stop listening' : 'Voice input'}
          className="flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center transition-all"
          style={{
            background: listening
              ? 'linear-gradient(135deg, #f43f5e, #e11d48)'
              : 'linear-gradient(135deg, #f1f5f9, #e2e8f0)',
            boxShadow: listening ? '0 0 0 4px rgba(244,63,94,0.2)' : 'none',
          }}>
          {listening ? (
            <svg className="w-4 h-4 text-white animate-pulse" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd" />
            </svg>
          ) : (
            <svg className="w-4 h-4 text-slate-500" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd" />
            </svg>
          )}
        </button>

        {/* Text area */}
        <textarea
          ref={inputRef}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={listening ? 'Listening… speak now' : `Ask about your data (period: ${period})…`}
          rows={1}
          disabled={loading}
          className="flex-1 resize-none text-sm text-slate-800 placeholder-slate-400 focus:outline-none bg-transparent max-h-32"
          style={{ minHeight: '24px' }}
        />

        {/* Stop speaking */}
        {speaking && (
          <button onClick={() => { stopSpeaking(); setSpeaking(false) }}
            className="flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg, #eff6ff, #dbeafe)', color: '#2563eb' }}
            title="Stop speaking">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8 7a1 1 0 00-1 1v4a1 1 0 001 1h4a1 1 0 001-1V8a1 1 0 00-1-1H8z" clipRule="evenodd" />
            </svg>
          </button>
        )}

        {/* Send button */}
        <button onClick={() => sendMessage(input)}
          disabled={loading || !input.trim()}
          className="flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center transition-all"
          style={{
            background: loading || !input.trim()
              ? '#f1f5f9'
              : 'linear-gradient(135deg, #6366f1, #4f46e5)',
            opacity: loading || !input.trim() ? 0.5 : 1,
          }}>
          <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
          </svg>
        </button>
      </div>

      {/* Footer hints */}
      <p className="text-center text-[10px] text-slate-400 mt-2 font-medium">
        Enter to send · Shift+Enter for newline ·
        <span className="text-indigo-400"> Mic</span> for voice ·
        <span className="text-indigo-400"> Speak</span> button reads response aloud ·
        <span className="text-indigo-400"> Export PDF</span> downloads report
      </p>
    </div>
  )
}

// ── RAG status indicator ──────────────────────────────────────
function RagStatus() {
  const [status, setStatus] = useState(null)

  useEffect(() => {
    apiClient.get('/rag/status')
      .then(res => setStatus(res.data.data))
      .catch(() => setStatus({ llm: false }))
  }, [])

  if (!status) return null

  return (
    <div className={`flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg mb-3 w-fit font-medium ${
      status.llm
        ? 'bg-emerald-50 text-emerald-700'
        : 'bg-amber-50 text-amber-700'
    }`}>
      <span className={`w-2 h-2 rounded-full ${status.llm ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
      {status.llm ? `AI ready · ${status.model || 'OpenAI'}` : 'AI offline — check API configuration'}
    </div>
  )
}
