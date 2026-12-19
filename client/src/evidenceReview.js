import { marked } from 'marked'

export const reviewLabels = Object.freeze({ verified: '已核验', flagged: '存疑' })

const sectionLabels = { 核心结论: 'claims', 视频证据: 'evidence' }
const evidencePattern = /^\[(\d+:\d{2}(?::\d{2})?)\]\s*([^：:\n]+)[：:]\s*([\s\S]*)$/
const bindingPattern = /（对应结论：([\s\S]+)）\s*$/

function timestampSeconds(label) {
  const fields = label.split(':').map(Number)
  if (fields.slice(1).some((field) => field >= 60)) return null
  const seconds = fields.reduce((total, field) => total * 60 + field, 0)
  return Number.isSafeInteger(seconds) ? seconds : null
}

const canonical = (value) => value.normalize('NFKC').replace(/\s+/g, ' ').trim()

export function extractReviewItems(markdown) {
  let section
  const titles = new Map()
  const evidence = []
  for (const token of marked.lexer(markdown)) {
    if (token.type === 'heading' && token.depth <= 2) {
      section = Object.hasOwn(sectionLabels, token.text.trim())
        ? sectionLabels[token.text.trim()]
        : undefined
    }
    if (token.type !== 'list' || !section) continue
    for (const item of token.items) {
      const text = item.text.trim()
      if (section === 'claims' && text) {
        const key = canonical(text)
        if (!titles.has(key)) titles.set(key, { text, evidence: [] })
      } else if (section === 'evidence') {
        const parsed = text.match(evidencePattern)
        if (!parsed) continue
        const [, label, source, rawQuote] = parsed
        const seconds = timestampSeconds(label)
        const binding = rawQuote.match(bindingPattern)
        const quote = (binding ? rawQuote.slice(0, binding.index) : rawQuote).trim()
        if (seconds !== null && quote) {
          evidence.push({ seconds, label, source: source.trim(), quote, binding: binding?.[1] })
        }
      }
    }
  }

  const unlinked = []
  for (const item of evidence) {
    const { binding, ...snippet } = item
    const claim = binding && titles.get(canonical(binding))
    if (claim) claim.evidence.push(snippet)
    else unlinked.push(snippet)
  }
  return { claims: [...titles.values()], unlinked }
}

// Exact report identity prevents a regenerated answer from inheriting a human verdict.
export async function reviewStorageKey(scope, report, subtle = globalThis.crypto?.subtle) {
  if (!scope || !subtle) return null
  const bytes = new TextEncoder().encode(JSON.stringify([scope, report]))
  const digest = await subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
  return `frametrace-review-v1:${hex.join('')}`
}

export function readDecisions(storage, key, count) {
  const values = JSON.parse(storage.getItem(key) || 'null')
  return Array.from({ length: count }, (_, index) => {
    const value = Array.isArray(values) ? values[index] : null
    return typeof value === 'string' && Object.hasOwn(reviewLabels, value) ? value : ''
  })
}

// Preserve source labels as literal Markdown text and keep user/model text on a single line.
const literal = (text) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_~{}\[\]()#+.!|<>&-]/g, '\\$&')

export function reviewMarkdown({ claims, decisions, unlinked, title }) {
  const lines = ['# 视频证据审阅记录', '', literal(title || '未命名视频'), '']
  for (const [index, claim] of claims.entries()) {
    const verdict = decisions[index]
    const label = Object.hasOwn(reviewLabels, verdict) ? reviewLabels[verdict] : '待审阅'
    lines.push(`## ${index + 1}. ${label}`, '', literal(claim.text), '')
    if (!claim.evidence.length) lines.push('- 当前报告未关联证据')
    for (const item of claim.evidence) {
      lines.push(`- ${item.label} · ${literal(item.source)}：${literal(item.quote)}`)
    }
    lines.push('')
  }
  if (unlinked.length) {
    lines.push('## 未关联证据', '')
    for (const item of unlinked) {
      lines.push(`- ${item.label} · ${literal(item.source)}：${literal(item.quote)}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}
