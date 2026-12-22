// @ts-nocheck
// pasteSplit.js — نسخ النص مع Prompt جاهز للـ AI، ومطابقة الجمل الملصوقة مع أوقات الفيديو الأصلية

import { AI_DEFAULTS, toWords } from './aiSplit.js'

const FILLER_WORDS = new Set(['uh', 'um', 'er', 'ah', 'hmm', 'mm'])

const CONTRACTIONS = {
  gonna: ['going', 'to'],
  wanna: ['want', 'to'],
  gotta: ['got', 'to'],
  kinda: ['kind', 'of'],
  sorta: ['sort', 'of'],
  dunno: ['do', 'not', 'know'],
  cannot: ['can', 'not'],
  wont: ['will', 'not'],
  dont: ['do', 'not'],
  didnt: ['did', 'not'],
  isnt: ['is', 'not'],
  arent: ['are', 'not'],
  wasnt: ['was', 'not'],
  werent: ['were', 'not'],
  havent: ['have', 'not'],
  hasnt: ['has', 'not'],
  hadnt: ['had', 'not'],
  wouldnt: ['would', 'not'],
  couldnt: ['could', 'not'],
  shouldnt: ['should', 'not'],
  cant: ['can', 'not']
}

const formatTime = (seconds) => {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`
}

const flattenOriginal = (subs) =>
  subs.flatMap(s => (s.mergedFrom?.length ? flattenOriginal(s.mergedFrom) : [s]))

const stripLyricsMarkers = (text) =>
  String(text ?? '')
    .replace(/[♪♫♬♩]+/g, ' ')
    .replace(/\[(?:music|chorus|verse|bridge|intro|outro|instrumental|applause|singing)[^\]]*\]/gi, ' ')
    .replace(/\((?:ooh+|ahh+|yeah+|la+|oh+)\)/gi, ' ')
    .replace(/\s+/g, ' ').trim()

export const isLrcText = (rawText) => /^\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/m.test(String(rawText ?? ''))

export const parseLrcToCues = (rawText, meta = {}) => {
  const timed = []
  for (const line of String(rawText ?? '').split(/\r?\n/)) {
    const m = line.match(/^\s*\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/)
    if (!m) continue
    const f = m[3] || '0'
    const start = Number(m[1]) * 60 + Number(m[2]) + Number(f) / Math.pow(10, f.length)
    const text = stripLyricsMarkers(m[4])
    if (text) timed.push({ start, text })
  }
  return timed.map((item, i) => {
    const end = timed[i + 1] ? Math.max(item.start + 1, timed[i + 1].start) : item.start + 4
    return {
      text: item.text,
      time: formatTime(item.start),
      nextTime: formatTime(end),
      prevText: timed[i - 1]?.text ?? null,
      nextText: timed[i + 1]?.text ?? null,
      id: meta.id || '',
      title: meta.title || 'Song',
      startSeconds: Math.max(0, Math.floor(item.start)),
      endSeconds: Math.ceil(end),
      hash: (Math.random() + 1).toString(36).substring(2)
    }
  })
}

export const buildListeningPromptHeader = (partIndex = 0, totalParts = 1, options = {}) => {
  const partNote = totalParts > 1 ? ` (Part ${partIndex + 1} of ${totalParts})` : ''
  const countLabel = options.sentenceCount || '10-20+'
  const levelLabel = options.level || 'B1/B2'
  if (options.lyricsMode) {
    return [
      `From the following timestamped song lyrics${partNote}, extract ALL meaningful, unique lyric lines in exact chronological order (for a ${levelLabel} English learner).`,
      'Rules:',
      '- YouTube auto-captions often cut lines mid-sentence or mid-word (e.g. "our" at end of one line and "time..." at start of next, or "bir ey" + "e"). Re-join split words/phrases ONLY with the immediately adjacent line to form clean, complete lyric lines — never merge lines far apart in time.',
      '- Fix obvious auto-caption spelling/hearing typos (e.g. "oh body" -> "old body", "eras" -> "erase", "RIS" -> "risked", "bir ey e" -> "bird\'s eye"), and add natural punctuation/capitalization. Do NOT paraphrase or rewrite the lyrics.',
      '- Skip exact repeated chorus lines (keep the first occurrence), orphan fragments (e.g. lone "all", "oh"), pure ad-libs (ooh, yeah), and [Music] tags.',
      '- Do NOT include the [mm:ss] timestamp in the output.',
      '- Field 2 (Simple English): explain the poetic/emotional meaning clearly in simple A2/B1 English.',
      '- Field 3 (Expression): exact substring copied verbatim from Field 1 for highlighting (separate multiple with " / ", or "-").',
      '- Field 5 (Arabic): natural Arabic translation capturing the emotional meaning.',
      '- Output 5 pipe-separated fields per line directly — no intro, no outro, no numbering, no markdown:',
      '  Clean lyric line | Poetic/simple English meaning | Exact expression | Meaning of expression | Natural Arabic translation',
      '',
      'Lyrics:'
    ].join('\n')
  }
  return [
    `From the following YouTube transcript${partNote}, select ONLY the ${countLabel} most useful sentences for a ${levelLabel} English learner (sentences with natural idioms, phrasal verbs, collocations, or rich phrasing).`,
    'Rules:',
    '- Prefer complete, self-contained spoken sentences of roughly 6-22 words; avoid tiny fragments or huge multi-sentence blocks.',
    '- Skip filler lines, greetings, channel intros/outros, and trivial remarks.',
    '- Keep the selected sentences in their exact original order and original words (only fix obvious transcription typos, punctuation/capitalization, and remove filler words like "uh" or "um").',
    '- Field 3 (Useful expression): copy the exact substring as it appears in the Sentence (keep the same pronouns and verb tense so it can be highlighted automatically; separate multiple expressions with " / ", or use "-").',
    '- Field 5 (Arabic): write a natural, idiomatic Arabic meaning of the whole sentence in context (not word-for-word).',
    '- Output format: 5 pipe-separated fields per line. Start directly with the first line — no intro, no outro, no numbering, no bullets, no markdown, and never use "|" inside a field:',
    '  Sentence | Simple English meaning (A2/B1 level, without repeating hard words) | Exact expression from Sentence (or "-") | Meaning of expression in simple English (or "-") | Natural Arabic translation (or "-")',
    'Example:',
    "  I'm sorry to interrupt your day, but could you help me? | A polite way to ask someone for help when they are busy. | interrupt your day | to stop someone briefly while they are doing something | آسف لمقاطعة يومك، لكن هل يمكنك مساعدتي؟",
    '',
    'Transcript:'
  ].join('\n')
}

const buildPromptHeader = (partIndex, totalParts, withExplanation = false, listeningMode = false, options = {}) => {
  if (listeningMode) return buildListeningPromptHeader(partIndex, totalParts, options)

  const partNote = totalParts > 1 ? ` (Part ${partIndex + 1} of ${totalParts})` : ''
  const formatLine = withExplanation
    ? '- Output format: Sentence | Brief explanation in English/Arabic of any idiom, phrasal verb, or key meaning (one per line).'
    : '- Output ONLY the sentences, one per line.'

  return [
    `Split the following YouTube transcript${partNote} into complete, natural sentences, one sentence per line.`,
    'Rules:',
    '- Keep the original words and order; only fix obvious transcription typos, add punctuation/capitalization, and remove filler words like "uh" or "um".',
    '- Do NOT summarize, paraphrase, skip lines, or add extra commentary.',
    '- Do NOT add numbering, bullet points, or blank lines.',
    formatLine,
    '',
    'Transcript:'
  ].join('\n')
}

/**
- تقسيم النص إلى أجزاء جاهزة للنسخ مع الـ Prompt الإنجليزي
- @param {Array} subtitles
- @param {number | { wordsPerPart?: number, withExplanation?: boolean, listeningMode?: boolean }} [options]
 */
export const buildCopyParts = (subtitles, options = {}) => {
  const withExplanation = typeof options === 'object' ? Boolean(options.withExplanation) : false
  const listeningMode = typeof options === 'object' ? Boolean(options.listeningMode) : false
  const defaultWords = listeningMode ? 3500 : 1200
  const wordsPerPart = typeof options === 'number' ? options : (options.wordsPerPart ?? defaultWords)

  const cues = flattenOriginal(subtitles || [])
  const words = toWords(cues)
  if (!words.length) return []

  const ranges = []
  for (let lo = 0; lo < words.length;) {
    const hi = words.length - (lo + wordsPerPart) < wordsPerPart / 3
      ? words.length
      : lo + wordsPerPart
    ranges.push([lo, hi])
    lo = hi
  }

  const total = ranges.length
  return ranges.map(([lo, hi], index) => {
    const slice = words.slice(lo, hi)
    let transcript
    if (options.lyricsMode) {
      const partStart = slice[0].t
      const partEnd = slice[slice.length - 1].e
      const timedCues = cues.filter(c => {
        const t = Number(c.startSeconds) || 0
        return t >= partStart - 1 && t <= partEnd + 1
      })
      transcript = timedCues
        .map(c => {
          const clean = stripLyricsMarkers(c.text)
          return clean ? `[${formatTime(Number(c.startSeconds) || 0)}] ${clean}` : ''
        })
        .filter(Boolean)
        .join('\n')
    } else {
      transcript = slice.map(x => x.w).join(' ')
    }
    return {
      index,
      total,
      wordCount: slice.length,
      startTime: formatTime(slice[0].t),
      endTime: formatTime(slice[slice.length - 1].e),
      textToCopy: `${buildPromptHeader(index, total, withExplanation, listeningMode, options)}\n${transcript}`
    }
  })
}

const cleanRawLine = (rawLine) => {
  let line = String(rawLine ?? '').trim()
  if (!line) return ''
  if (/^```/.test(line)) return ''
  if (/^===.*===$/.test(line)) return ''
  if (/^(here (are|is) (the )?sentences|sure[,!]|certainly[,!]).*:\s*$/i.test(line)) return ''

  line = line.replace(/\\+$/, '').trim()
  line = line.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim()
  if ((line.startsWith('"') && line.endsWith('"')) || (line.startsWith('“') && line.endsWith('”'))) {
    const inner = line.slice(1, -1).trim()
    if (inner && !inner.includes('"')) line = inner
  }
  return line
}

const cleanOptionalField = (val) => {
  const trimmed = String(val ?? '').trim()
  if (!trimmed || trimmed === '-' || trimmed === '—' || /^n\/?a$/i.test(trimmed)) return ''
  return trimmed
}

/**
- استخراج الجمل والحقول الإضافية من رد الـ AI
- @param {string} rawText
- @param {{ listeningMode?: boolean }} [options]
- @returns {Array<{ text: string, explanation?: string, simpleEnglish?: string, expression?: string, expressionMeaning?: string, arabic?: string }>}
 */
export const parsePastedEntries = (rawText, options = {}) => {
  const listeningMode = Boolean(options?.listeningMode)
  const lines = String(rawText ?? '').split(/\r?\n/)
  const out = []

  for (const rawLine of lines) {
    const line = cleanRawLine(rawLine)
    if (!line) continue

    const parts = line.split('|').map(p => p.trim())
    if (listeningMode || parts.length >= 3) {
      const text = parts[0]
      if (!text) continue
      const entry = { text }
      const simpleEnglish = cleanOptionalField(parts[1])
      const expression = cleanOptionalField(parts[2])
      const expressionMeaning = cleanOptionalField(parts[3])
      const arabic = cleanOptionalField(parts[4])
      if (simpleEnglish) entry.simpleEnglish = simpleEnglish
      if (expression) entry.expression = expression
      if (expressionMeaning) entry.expressionMeaning = expressionMeaning
      if (arabic) entry.arabic = arabic
      out.push(entry)
      continue
    }

    const pipeIdx = line.indexOf('|')
    if (pipeIdx > 0) {
      const text = line.slice(0, pipeIdx).trim()
      const explanation = line.slice(pipeIdx + 1).trim()
      if (text) {
        out.push(explanation ? { text, explanation } : { text })
        continue
      }
    }
    out.push({ text: line })
  }

  return out
}

/**
- تنظيف النص الملصوق من رد الـ AI واستخراج الجمل فقط
- @param {string} rawText
- @returns {string[]}
 */
export const parsePastedSentences = (rawText) =>
  parsePastedEntries(rawText).map(e => e.text)

const normWord = (w) =>
  String(w ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')

const expandToken = (raw) => {
  const n = normWord(raw)
  if (!n) return []
  const noApos = n.replace(/'/g, '')
  return CONTRACTIONS[noApos] ? CONTRACTIONS[noApos] : [n]
}

const tokenize = (text) =>
  String(text ?? '').split(/\s+/).filter(Boolean).flatMap(expandToken)

const wordSimilarity = (a, b) => {
  if (a === b) return 1
  if (!a || !b) return 0
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > Math.max(m, n) * 0.5) return 0

  const prev = Array.from({ length: n + 1 }, (_, j) => j)
  const curr = new Array(n + 1)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]
  }
  return 1 - prev[n] / Math.max(m, n)
}

const tokenScore = (a, b) => {
  if (a === b) return 2
  const aPlain = a.replace(/'/g, '')
  const bPlain = b.replace(/'/g, '')
  if (aPlain === bPlain) return 1.9
  const sim = wordSimilarity(aPlain, bPlain)
  return sim >= 0.72 ? 1.5 * sim : 0
}

const alignAt = (sTokens, wordEntries, startIdx) => {
  let si = 0
  let wi = startIdx
  let score = 0
  let firstMatchedE = -1
  let lastMatchedE = -1

  while (si < sTokens.length && wi < wordEntries.length) {
    const wTok = wordEntries[wi].norm
    if (!wTok || FILLER_WORDS.has(wTok)) {
      wi++
      continue
    }

    const direct = tokenScore(sTokens[si], wTok)
    if (direct > 0) {
      if (firstMatchedE === -1) firstMatchedE = wi
      lastMatchedE = wi
      score += direct
      si++
      wi++
      continue
    }

    let found = false
    for (let skipW = 1; skipW <= 3 && wi + skipW < wordEntries.length; skipW++) {
      const cand = wordEntries[wi + skipW].norm
      if (!cand || FILLER_WORDS.has(cand)) continue
      const sc = tokenScore(sTokens[si], cand)
      if (sc > 0) {
        if (firstMatchedE === -1) firstMatchedE = wi + skipW
        lastMatchedE = wi + skipW
        score += sc * 0.85
        si++
        wi = wi + skipW + 1
        found = true
        break
      }
    }
    if (found) continue

    for (let skipS = 1; skipS <= 2 && si + skipS < sTokens.length; skipS++) {
      const sc = tokenScore(sTokens[si + skipS], wTok)
      if (sc > 0) {
        if (firstMatchedE === -1) firstMatchedE = wi
        lastMatchedE = wi
        score += sc * 0.85
        si = si + skipS + 1
        wi++
        found = true
        break
      }
    }
    if (found) continue

    si++
    wi++
  }

  const ratio = sTokens.length ? score / (sTokens.length * 2) : 0
  return { ratio, firstMatchedE, lastMatchedE }
}

const findBestMatch = (sTokens, wordEntries, cursor, allowFullScan = false) => {
  if (!sTokens.length || cursor >= wordEntries.length) return null

  const searchInRange = (from, to, ignoreDist = false) => {
    let best = null
    for (let w = from; w <= to; w++) {
      const wt = wordEntries[w].norm
      if (!wt || FILLER_WORDS.has(wt)) continue
      const headMatch = tokenScore(sTokens[0], wt) > 0 ||
        (sTokens[1] && tokenScore(sTokens[1], wt) > 0)
      if (!headMatch && w > cursor + 2) continue

      const res = alignAt(sTokens, wordEntries, w)
      if (res.firstMatchedE === -1) continue
      const distPenalty = ignoreDist ? 0 : Math.max(0, w - cursor) * 0.002
      const rank = res.ratio - distPenalty
      if (!best || rank > best.rank) {
        best = { ...res, rank }
      }
      if (res.ratio >= 0.92 && (ignoreDist || w <= cursor + 3)) break
    }
    return best
  }

  const localFrom = Math.max(0, cursor - 2)
  const localTo = Math.min(wordEntries.length - 1, cursor + 80)
  let best = searchInRange(localFrom, localTo)

  if (!best || best.ratio < 0.55) {
    const wideTo = Math.min(wordEntries.length - 1, cursor + 450)
    const wide = searchInRange(cursor, wideTo)
    if (wide && (!best || wide.ratio > best.ratio)) best = wide
  }

  if (allowFullScan && (!best || best.ratio < 0.65)) {
    const forward = searchInRange(cursor, wordEntries.length - 1, true)
    const candidate = (forward && forward.ratio >= 0.6) ? forward : searchInRange(0, wordEntries.length - 1, true)
    if (candidate && candidate.ratio >= 0.6 && (!best || candidate.ratio > best.ratio)) best = candidate
  }

  return best && best.ratio >= 0.45 ? best : null
}

/**
- مطابقة الجمل الملصوقة مع الكلمات الأصلية وبناء بطاقات بنفس شكل getSubtitles
- @param {Array} subtitles
- @param {string} rawText
- @param {object} [overrides]
 */
export const applyPastedSentences = (subtitles, rawText, overrides = {}) => {
  const { append = false, originalCues = null, listeningMode = false, ...cfgOverrides } = overrides
  const cfg = { ...AI_DEFAULTS, ...cfgOverrides }
  const rawCues = flattenOriginal(originalCues || subtitles || [])
  const cues = overrides.lyricsMode ? rawCues.map(c => ({ ...c, text: stripLyricsMarkers(c.text) })).filter(c => c.text) : rawCues
  const words = toWords(cues)
  const entries = parsePastedEntries(rawText, { listeningMode })

  if (!words.length || !entries.length) {
    return { subtitles, totalCount: entries.length, matchedCount: 0, unmatchedCount: entries.length }
  }

  const meta = { id: cues[0].id, title: cues[0].title }
  const wordEntries = words.flatMap((x, wordIndex) =>
    expandToken(x.w).map(norm => ({ norm, wordIndex }))
  )

  let cursor = 0
  if (append && subtitles?.length) {
    const lastEnd = Number(subtitles[subtitles.length - 1].endSeconds) || 0
    const idx = wordEntries.findIndex(e => words[e.wordIndex].t >= Math.max(0, lastEnd - 2))
    if (idx > 0) cursor = idx
  }

  let matchedCount = 0
  const aligned = entries.map((entry) => {
    const sTokens = tokenize(entry.text)
    const match = findBestMatch(sTokens, wordEntries, cursor, listeningMode)
    if (match) {
      matchedCount++
      if (match.ratio >= 0.7 && match.lastMatchedE + 1 > cursor) {
        cursor = match.lastMatchedE + 1
      }
      const firstWordIdx = wordEntries[match.firstMatchedE].wordIndex
      const lastWordIdx = wordEntries[match.lastMatchedE].wordIndex
      return {
        ...entry,
        matched: true,
        start: words[firstWordIdx].t,
        end: words[lastWordIdx].e
      }
    }
    return { ...entry, matched: false, start: NaN, end: NaN }
  })

  const videoEnd = words[words.length - 1].e
  for (let i = 0; i < aligned.length; i++) {
    if (aligned[i].matched) continue
    let prevEnd = append && subtitles?.length ? (Number(subtitles[subtitles.length - 1].endSeconds) || 0) : 0
    for (let p = i - 1; p >= 0; p--) {
      if (aligned[p].matched) { prevEnd = aligned[p].end; break }
    }
    let nextIdx = aligned.length
    let nextStart = videoEnd
    for (let n = i + 1; n < aligned.length; n++) {
      if (aligned[n].matched) { nextIdx = n; nextStart = aligned[n].start; break }
    }
    const gapCount = nextIdx - i
    const prevIdx = i - 1 >= 0 && !aligned[i - 1].matched ? i - 1 : -1
    const baseStart = prevIdx !== -1 ? aligned[prevIdx].end : prevEnd
    const span = Math.max(1, nextStart - baseStart)
    aligned[i].start = baseStart
    aligned[i].end = baseStart + span / gapCount
  }

  if (listeningMode) {
    aligned.sort((a, b) => a.start - b.start)
  }

  let prevStart = 0
  for (const item of aligned) {
    item.start = Math.max(prevStart, item.start)
    item.end = Math.max(item.start + 0.5, item.end)
    prevStart = item.start
  }

  const newCards = aligned.map((s, k) => {
    const next = aligned[k + 1]
    const sub = {
      time: formatTime(s.start),
      nextTime: formatTime(listeningMode ? s.end : (next ? next.start : s.end)),
      text: s.text,
      prevText: aligned[k - 1]?.text ?? null,
      nextText: next?.text ?? null,
      id: meta.id,
      startSeconds: Math.max(0, Math.floor(s.start) - cfg.padStart),
      endSeconds: Math.ceil(s.end) + cfg.padEnd,
      title: meta.title,
      hash: (Math.random() + 1).toString(36).substring(2),
      aiSplit: 'paste'
    }
    if (s.explanation) sub.explanation = s.explanation
    if (s.simpleEnglish) sub.simpleEnglish = s.simpleEnglish
    if (s.expression) sub.expression = s.expression
    if (s.expressionMeaning) sub.expressionMeaning = s.expressionMeaning
    if (s.arabic) sub.arabic = s.arabic
    if (!s.matched) sub.unmatched = true
    if (cfg.startDisabled) sub.disabled = true
    return sub
  })

  let finalCards = newCards
  if (append && subtitles?.length) {
    const existing = subtitles.map(s => ({ ...s }))
    if (newCards.length) {
      existing[existing.length - 1].nextText = newCards[0].text
      existing[existing.length - 1].nextTime = newCards[0].time
      newCards[0].prevText = existing[existing.length - 1].text
    }
    finalCards = [...existing, ...newCards]
  }

  return {
    subtitles: finalCards,
    totalCount: entries.length,
    matchedCount,
    unmatchedCount: entries.length - matchedCount
  }
}
