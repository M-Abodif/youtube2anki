// @ts-nocheck
// aiSplit.js — تقسيم ترجمة يوتيوب إلى جمل كاملة باستخدام FreeLLMAPI
// ضعه بجانب popup.js (src/popup/aiSplit.js)
//
// الفكرة: الـ LLM لا يُعيد كتابة النص ولا يخمّن الأوقات.
// نعطيه الكلمات مرقّمة [0]word [1]word ... ويُرجع فقط أرقام الكلمات التي تبدأ بها الجمل.
// النص يبقى حرفيًا كما هو، والأوقات تُحسب محليًا → لا هلوسة ولا تغيير في الكلمات.

import { buildCopyParts, applyPastedSentences } from './pasteSplit.js'

export const AI_DEFAULTS = {
  baseUrl: 'http://127.0.0.1:31415/v1',
  apiKey: '',            // اتركه فارغًا إن كان السيرفر لا يطلب مفتاحًا
  model: 'gpt-oss-120b', // غيّره لأي موديل سريع عندك في FreeLLMAPI
  chunkWords: 300,       // كلمات "النواة" في كل نافذة
  overlapWords: 30,      // سياق إضافي من كل جانب (لا يُستخدم إلا للفهم، ولا تؤخذ منه حدود)
  concurrency: 3,        // عدد الطلبات المتوازية (ارفعه لو مزوّدوك يتحملون)
  forceAi: false,        // false = الفيديو المرقَّم جيدًا يُقسَّم بعلامات الترقيم فورًا دون LLM
  timeoutMs: 60000,
  retryDelayMs: 1200,    // مهلة بين محاولات الطلب الفاشل (تتضاعف مع كل محاولة)
  padStart: 0,           // ثواني تُطرح من بداية الجملة (الـ iframe يقبل أعدادًا صحيحة فقط)
  padEnd: 1,             // نفس الـ +1 الموجود في youtube2Anki.js
  startDisabled: false   // false = كل البطاقات محددة في البداية (نفس سلوك القائمة الحالية)
}

const SETTINGS_KEY = 'aiSplitSettings'

// يحتاج "storage" في permissions داخل manifest.json
export const getAiSettings = async () => {
  try {
    const { [SETTINGS_KEY]: saved } = await chrome.storage.local.get(SETTINGS_KEY)
    return { ...AI_DEFAULTS, ...(saved || {}) }
  } catch {
    return { ...AI_DEFAULTS }
  }
}

export const saveAiSettings = async (patch) => {
  const current = await getAiSettings()
  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...current, ...patch } })
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// ---------- Cache: نحفظ أرقام بدايات الجمل فقط (بضع مئات من الأرقام لكل فيديو) ----------
// بهذا لا نعيد استهلاك حصة المزوّدين المجانية لنفس الفيديو (حتى بعد Reset All)
const CACHE_KEY = 'aiSplitCache'
const CACHE_MAX_VIDEOS = 200
const hasStorage = () => typeof chrome !== 'undefined' && !!chrome.storage?.local

const hashText = (text) => {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h) ^ text.charCodeAt(i)
  return (h >>> 0).toString(36)
}

const readCache = async (key, wordCount) => {
  if (!hasStorage()) return null
  try {
    const { [CACHE_KEY]: all } = await chrome.storage.local.get(CACHE_KEY)
    const starts = all?.[key]?.starts
    const valid = Array.isArray(starts) && starts[0] === 0 &&
      starts.every((v, i) => Number.isInteger(v) && v < wordCount && (i === 0 || v > starts[i - 1]))
    return valid ? starts : null
  } catch {
    return null
  }
}

const writeCache = async (key, starts) => {
  if (!hasStorage()) return
  try {
    const { [CACHE_KEY]: stored } = await chrome.storage.local.get(CACHE_KEY)
    const all = { ...(stored || {}), [key]: { t: Date.now(), starts } }
    const keep = Object.entries(all).sort((a, b) => b[1].t - a[1].t).slice(0, CACHE_MAX_VIDEOS)
    await chrome.storage.local.set({ [CACHE_KEY]: Object.fromEntries(keep) })
  } catch { /* الـ cache اختياري */ }
}

// "m:ss" أو "h:mm:ss" — نفس تنسيق يوتيوب المستخدم في بقية الإضافة
const formatTime = (seconds) => {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`
}

// نعمل دائمًا على الأسطر الأصلية: لو دُمجت بطاقات سابقًا نفكّها حتى يكون توزيع الأوقات دقيقًا
const flattenOriginal = (subs) =>
  subs.flatMap(s => (s.mergedFrom?.length ? flattenOriginal(s.mergedFrom) : [s]))

// ---------- 1) من أسطر الترجمة إلى كلمات لكل كلمة وقت تقديري ----------
const MAX_SEC_PER_WORD = 0.8 // يمنع تمدّد الكلمات عند وجود صمت/موسيقى بين سطرين

export const toWords = (cues) => {
  const words = []
  cues.forEach((cue, i) => {
    const tokens = String(cue.text || '').split(/\s+/).filter(Boolean)
    if (!tokens.length) return

    const start = Number.isFinite(cue.startSeconds) ? cue.startSeconds : 0
    const nextStart = cues[i + 1]?.startSeconds
    const rawEnd = Number.isFinite(nextStart) ? nextStart : start + tokens.length * 0.4
    const span = Math.min(Math.max(rawEnd - start, 0.1 * tokens.length), MAX_SEC_PER_WORD * tokens.length)

    // نوزّع الوقت على الكلمات بحسب طول كل كلمة
    const weights = tokens.map(t => t.length + 1)
    const total = weights.reduce((a, b) => a + b, 0)
    let acc = 0
    tokens.forEach((w, j) => {
      const t = start + span * (acc / total)
      acc += weights[j]
      words.push({ w, t, e: start + span * (acc / total) })
    })
  })

  // نضمن ألا تتراجع الأوقات للخلف (تداخل بسيط بين سطرين)
  let prev = 0
  words.forEach(x => {
    x.t = Math.max(x.t, prev)
    x.e = Math.max(x.e, x.t)
    prev = x.t
  })
  return words
}

// ---------- 2) الاتصال بـ FreeLLMAPI ----------
const SYSTEM_PROMPT = `You split English transcript text into natural, complete sentences.
The input is a stream of words, each prefixed with its index, like [12]word. The transcript may have no punctuation or wrong line breaks.
Return ONLY a JSON object: {"starts":[0, ...]} where "starts" lists, in ascending order, the index of the FIRST word of every sentence. The first entry must be 0.
Rules:
- Each sentence is one complete thought: a full statement, question or exclamation.
- Never split inside a clause, a phrasal verb, an idiom or a quoted phrase.
- Merge tiny fragments ("Okay.", "So,", "Right,", "All right,") into the sentence that follows them.
- Prefer sentences of about 6 to 30 words; split longer run-ons at a natural clause boundary.
- Use only indices that exist in the input. No explanation, no markdown.`

const callChatCompletion = async (cfg, messages, outerSignal, maxTokens = 2048) => {
  outerSignal?.throwIfAborted?.()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs)
  const onOuterAbort = () => controller.abort()
  outerSignal?.addEventListener('abort', onOuterAbort)

  try {
    const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {})
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: maxTokens,
        messages
      }),
      signal: controller.signal
    })
    if (!res.ok) {
      const err = new Error(`LLM server returned HTTP ${res.status}`)
      err.status = res.status
      throw err
    }
    const data = await res.json()
    return data?.choices?.[0]?.message?.content ?? ''
  } finally {
    clearTimeout(timer)
    outerSignal?.removeEventListener('abort', onOuterAbort)
  }
}

const callLLM = (cfg, indexedText, outerSignal) =>
  callChatCompletion(cfg, [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: indexedText }
  ], outerSignal)

// نقرأ الأرقام فقط من "starts":[...] — يتحمّل Markdown أو نص إضافي أو كتل تفكير
export const parseStarts = (raw, n) => {
  const m = String(raw).match(/"starts"\s*:\s*\[([^\]]*)\]/)
  if (!m) return null
  const set = new Set([0])
  for (const num of m[1].match(/\d+/g) || []) {
    const i = Number(num)
    if (i > 0 && i < n) set.add(i)
  }
  const starts = [...set].sort((a, b) => a - b)
  // رد غير منطقي (جمل طويلة جدًا) = نعتبره فاشلًا ونعيد المحاولة
  if (n >= 120 && starts.length < Math.floor(n / 60)) return null
  return starts
}

// ---------- قص بعلامات الترقيم (احتياطي + وضع سريع للنصوص المرقَّمة جيدًا) ----------
const TERMINAL = /[.!?]["')\]”’]*$/
const ABBREVIATION = /^(mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|no|approx)\.$/i

export const ruleStarts = (words) => {
  const starts = [0]
  for (let i = 0; i < words.length - 1; i++) {
    const w = words[i].w
    if (!TERMINAL.test(w)) continue
    if (ABBREVIATION.test(w.replace(/^["'([“‘]+/, ''))) continue // "Dr. Smith", "e.g. this"
    if (/(\.\.\.|…)["')\]”’]*$/.test(w)) continue                  // "well... maybe"
    if (/^[a-z]/.test(words[i + 1].w)) continue                      // الكلمة التالية بحرف صغير = الجملة مستمرة
    starts.push(i + 1)
  }
  return starts
}

// هل علامات الترقيم كافية؟ (ترجمة يدوية مرقَّمة = نعم، ترجمة تلقائية بلا ترقيم = لا)
const rulesAreEnough = (words, starts) => {
  const n = words.length
  const lengths = starts.map((s, i) => (starts[i + 1] ?? n) - s)
  const punctuated = words.filter(x => TERMINAL.test(x.w)).length
  const tooLong = lengths.filter(l => l > 45).length
  return punctuated / n >= 0.03 && tooLong / lengths.length <= 0.05 && Math.max(...lengths) <= 80
}

// جملة من كلمة أو اثنتين بلا علامة نهاية = شظية: نلصقها بالجملة التالية
export const mergeTinyFragments = (words, starts, minWords = 3) => {
  const out = [starts[0]]
  for (let k = 1; k < starts.length; k++) {
    const len = starts[k] - out[out.length - 1]
    if (len < minWords && !TERMINAL.test(words[starts[k] - 1].w)) continue
    out.push(starts[k])
  }
  return out
}

// نوافذ متداخلة: كل نافذة "تملك" مدى [lo, hi) وتأخذ سياقًا إضافيًا من الجانبين
const makeWindows = (n, core, overlap) => {
  const windows = []
  for (let lo = 0; lo < n;) {
    const hi = n - (lo + core) < core / 3 ? n : lo + core // لا نترك نافذة أخيرة صغيرة
    windows.push({ lo, hi, from: Math.max(0, lo - overlap), to: Math.min(n, hi + overlap) })
    lo = hi
  }
  return windows
}

// تشغيل المهام بعدد محدود من الطلبات المتوازية، وأي فشل يلغي الباقي
const runPool = async (tasks, limit, outerSignal) => {
  const inner = new AbortController()
  const onAbort = () => inner.abort()
  outerSignal?.addEventListener('abort', onAbort)
  const results = new Array(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      inner.signal.throwIfAborted?.()
      const i = next++
      results[i] = await tasks[i](inner.signal)
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
    return results
  } catch (e) {
    inner.abort()
    throw e
  } finally {
    outerSignal?.removeEventListener('abort', onAbort)
  }
}

const askStarts = async (cfg, chunk, signal) => {
  const indexed = chunk.map((x, i) => `[${i}]${x.w}`).join(' ')

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const raw = await callLLM(cfg, indexed, signal)
      const starts = parseStarts(raw, chunk.length)
      if (starts) return { starts, source: 'ai' }
    } catch (e) {
      if (signal?.aborted) throw e
      if (e instanceof TypeError) {
        throw new Error(`Cannot reach the LLM server at ${cfg.baseUrl}. Is FreeLLMAPI running? (also check host_permissions in manifest.json)`)
      }
      // 400/401/403/404 = مشكلة إعدادات (موديل/مفتاح) ولا فائدة من إعادة المحاولة
      if (e.status && e.status < 500 && e.status !== 429) throw e
    }
    await sleep(cfg.retryDelayMs * (attempt + 1))
  }
  return { starts: ruleStarts(chunk), source: 'rules' }
}

// ---------- 3) من أرقام البدايات إلى بطاقات بنفس شكل getSubtitles ----------
export const buildSubtitles = (words, starts, meta, cfg) => {
  const sentences = starts.map((s, k) => {
    const slice = words.slice(s, starts[k + 1] ?? words.length)
    return {
      text: slice.map(x => x.w).join(' '),
      start: slice[0].t,
      end: slice[slice.length - 1].e
    }
  })

  return sentences.map((s, k) => {
    const next = sentences[k + 1]
    // ترتيب المفاتيح مهم: download يكتب الـ CSV بحسب Object.values
    const sub = {
      time: formatTime(s.start),
      nextTime: formatTime(next ? next.start : s.end),
      text: s.text,
      prevText: sentences[k - 1]?.text ?? null,
      nextText: next?.text ?? null,
      id: meta.id,
      startSeconds: Math.max(0, Math.floor(s.start) - cfg.padStart),
      endSeconds: Math.ceil(s.end) + cfg.padEnd,
      title: meta.title,
      hash: (Math.random() + 1).toString(36).substring(2),
      // علامة داخلية: تمنع زر Auto-merge من إعادة لصق الجمل (تُحذف من الـ CSV في youtube2Anki.js)
      aiSplit: true
    }
    if (cfg.startDisabled) sub.disabled = true
    return sub
  })
}

/**
- @param {Array} subtitles  نسخة عادية من القائمة الحالية: toPlainSubtitles(mainState.subtitles)
- @param {object} options   أي مفتاح من AI_DEFAULTS + onProgress(fraction) + signal
- @returns {Promise<{subtitles: Array, aiChunks: number, ruleChunks: number, cached: boolean, mode: string}>}
 */
export const aiSplitSubtitles = async (subtitles, options = {}) => {
  const { onProgress, signal, ...overrides } = options
  const cfg = { ...AI_DEFAULTS, ...overrides }

  const cues = flattenOriginal(subtitles)
  const words = toWords(cues)
  if (words.length < 2) return { subtitles, aiChunks: 0, ruleChunks: 0, cached: false, mode: 'none' }

  const meta = { id: cues[0].id, title: cues[0].title }

  // 1) نص مرقَّم جيدًا: قص فوري بلا أي طلب (إلا لو فعّلت "Always use AI")
  if (!cfg.forceAi) {
    const quick = mergeTinyFragments(words, ruleStarts(words))
    if (rulesAreEnough(words, quick)) {
      onProgress?.(1)
      return { subtitles: buildSubtitles(words, quick, meta, cfg), aiChunks: 0, ruleChunks: 0, cached: false, mode: 'rules' }
    }
  }

  // 2) نتيجة محفوظة لنفس الفيديو
  const cacheKey = `${meta.id}:${cfg.model}:${cfg.chunkWords}:${hashText(words.map(x => x.w).join(' '))}`
  const cachedStarts = await readCache(cacheKey, words.length)
  if (cachedStarts) {
    onProgress?.(1)
    return { subtitles: buildSubtitles(words, cachedStarts, meta, cfg), aiChunks: 0, ruleChunks: 0, cached: true, mode: 'cache' }
  }

  // 3) نوافذ متوازية: كل نافذة تُرجع حدودها داخل مداها فقط، والسياق الإضافي يمنع القص العشوائي عند الحواف
  const windows = makeWindows(words.length, cfg.chunkWords, cfg.overlapWords)
  let doneWords = 0
  const tasks = windows.map(win => async (sig) => {
    const { starts: local, source } = await askStarts(cfg, words.slice(win.from, win.to), sig)
    doneWords += win.hi - win.lo
    onProgress?.(Math.min(doneWords / words.length, 0.99))
    return { source, abs: local.map(i => win.from + i).filter(a => a >= win.lo && a < win.hi) }
  })
  const results = await runPool(tasks, cfg.concurrency, signal)

  const merged = [...new Set([0, ...results.flatMap(r => r.abs)])].sort((a, b) => a - b)
  const starts = mergeTinyFragments(words, merged)
  const ruleChunks = results.filter(r => r.source === 'rules').length
  const aiChunks = results.length - ruleChunks

  // لا نحفظ في الـ cache نتيجة جزء منها جاء من الخطة الاحتياطية
  if (ruleChunks === 0) await writeCache(cacheKey, starts)

  onProgress?.(1)
  return { subtitles: buildSubtitles(words, starts, meta, cfg), aiChunks, ruleChunks, cached: false, mode: 'ai' }
}

/**
- انتقاء أهم الجمل والتعبيرات لوضع الاستماع باستخدام الـ API المباشر
- @param {Array} subtitles
- @param {object} options
 */
export const aiListeningSplit = async (subtitles, options = {}) => {
  const { onProgress, signal, sentenceCount, level, ...overrides } = options
  const cfg = { ...AI_DEFAULTS, ...overrides }
  const parts = buildCopyParts(subtitles, { listeningMode: true, sentenceCount, level })
  if (!parts.length) return { subtitles, totalCount: 0, matchedCount: 0, unmatchedCount: 0, mode: 'listening-ai' }

  let done = 0
  const tasks = parts.map(part => async (sig) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const raw = await callChatCompletion(
          cfg,
          [{ role: 'user', content: part.textToCopy }],
          sig,
          3072
        )
        done++
        onProgress?.(Math.min(done / parts.length, 0.99))
        return raw
      } catch (e) {
        if (sig?.aborted) throw e
        if (e instanceof TypeError) {
          throw new Error(`Cannot reach the LLM server at ${cfg.baseUrl}. Is FreeLLMAPI running?`)
        }
        if (e.status && e.status < 500 && e.status !== 429) throw e
      }
      await sleep(cfg.retryDelayMs * (attempt + 1))
    }
    done++
    onProgress?.(Math.min(done / parts.length, 0.99))
    return ''
  })

  const outputs = await runPool(tasks, Math.min(cfg.concurrency, parts.length), signal)
  const combined = outputs.filter(Boolean).join('\n')
  const applied = applyPastedSentences(subtitles, combined, {
    listeningMode: true,
    padStart: cfg.padStart,
    padEnd: cfg.padEnd,
    startDisabled: cfg.startDisabled
  })

  onProgress?.(1)
  return {
    ...applied,
    subtitles: applied.subtitles.map(s => ({ ...s, aiSplit: true })),
    mode: 'listening-ai'
  }
}
