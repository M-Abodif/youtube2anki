// @ts-nocheck
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCopyParts, parsePastedSentences, parsePastedEntries, applyPastedSentences } from '../src/popup/pasteSplit.js'

const sampleCues = [
  { text: 'uh hello everyone welcome back to the channel', id: 'v1', title: 'Demo', startSeconds: 0, endSeconds: 4 },
  { text: 'today we are gonna talk about', id: 'v1', title: 'Demo', startSeconds: 4, endSeconds: 7 },
  { text: 'how to learn english fast um with anki', id: 'v1', title: 'Demo', startSeconds: 7, endSeconds: 11 },
  { text: 'first you need to watch real videos', id: 'v1', title: 'Demo', startSeconds: 11, endSeconds: 15 },
  { text: 'and make cards every single day', id: 'v1', title: 'Demo', startSeconds: 15, endSeconds: 19 }
]

test('buildCopyParts: فيديو قصير يعطي جزء واحد مع Prompt إنجليزي', () => {
  const parts = buildCopyParts(sampleCues, 100)
  assert.equal(parts.length, 1)
  assert.equal(parts[0].total, 1)
  assert.ok(parts[0].textToCopy.includes('Split the following YouTube transcript into complete'))
  assert.ok(parts[0].textToCopy.includes('uh hello everyone welcome back to the channel'))
})

test('buildCopyParts: فيديو طويل ينقسم لأجزاء متوازنة', () => {
  const many = Array.from({ length: 100 }, (_, i) => ({
    text: 'word '.repeat(25).trim(),
    id: 'v1',
    title: 'Demo',
    startSeconds: i * 5,
    endSeconds: i * 5 + 5
  }))
  const parts = buildCopyParts(many, 1000)
  assert.equal(parts.length, 3)
  assert.ok(parts[0].textToCopy.includes('(Part 1 of 3)'))
  assert.ok(parts[2].textToCopy.includes('(Part 3 of 3)'))
})

test('buildCopyParts: خيار withExplanation يضيف صيغة Sentence | Explanation', () => {
  const parts = buildCopyParts(sampleCues, { wordsPerPart: 100, withExplanation: true })
  assert.ok(parts[0].textToCopy.includes('Sentence | Brief explanation'))
})

test('parsePastedSentences: ينظف الترقيم والنقط والـ backslash وعلامات التنصيص', () => {
  const raw = `
  Here are the sentences:
  1. "Hello everyone, welcome back to the channel."\\
  2) Today we are going to talk about how to learn English fast.\\
  - First, you need to watch real videos.
  * "And make cards every single day."
  `
  const list = parsePastedSentences(raw)
  assert.deepEqual(list, [
    'Hello everyone, welcome back to the channel.',
    'Today we are going to talk about how to learn English fast.',
    'First, you need to watch real videos.',
    'And make cards every single day.'
  ])
})

test('applyPastedSentences: مطابقة مرنة مع حذف uh وتصحيح gonna ووسم الجملة غير المتطابقة', () => {
  const pasted = [
    '1. Hello everyone, welcome back to the channel.',
    '2. Today we are going to talk about how to learn English fast with Anki.',
    '3. Completely unrelated hallucinated sentence here.',
    '4. First, you need to watch real videos and make cards every single day.'
  ].join('\n')

  const res = applyPastedSentences(sampleCues, pasted)
  assert.equal(res.totalCount, 4)
  assert.equal(res.matchedCount, 3)
  assert.equal(res.unmatchedCount, 1)
  assert.equal(res.subtitles.length, 4)
  assert.equal(res.subtitles[0].unmatched, undefined)
  assert.equal(res.subtitles[2].unmatched, true)
  assert.equal(res.subtitles[3].unmatched, undefined)
})

test('applyPastedSentences: وضع append يضيف الجزء الثاني بعد الجزء الأول', () => {
  const part1 = applyPastedSentences(sampleCues, 'Hello everyone, welcome back to the channel.')
  const part2 = applyPastedSentences(
    part1.subtitles,
    'First, you need to watch real videos and make cards every single day.',
    { append: true, originalCues: sampleCues }
  )
  assert.equal(part2.subtitles.length, 2)
  assert.equal(part2.subtitles[0].nextText, part2.subtitles[1].text)
  assert.equal(part2.subtitles[1].prevText, part2.subtitles[0].text)
  assert.ok(part2.subtitles[1].startSeconds >= 10)
})

test('applyPastedSentences: استخراج Explanation تلقائيا من صيغة Sentence | Explanation', () => {
  const pasted = 'Hello everyone, welcome back to the channel. | Greeting at start of video'
  const res = applyPastedSentences(sampleCues, pasted)
  assert.equal(res.subtitles[0].text, 'Hello everyone, welcome back to the channel.')
  assert.equal(res.subtitles[0].explanation, 'Greeting at start of video')
})

test('buildCopyParts: وضع listeningMode يستخدم Prompt الـ 5 حقول ويقبل العدد والمستوى', () => {
  const parts = buildCopyParts(sampleCues, {
    listeningMode: true,
    sentenceCount: '10-15',
    level: 'B2/C1'
  })
  assert.equal(parts.length, 1)
  assert.ok(parts[0].textToCopy.includes('select ONLY the 10-15 most useful sentences for a B2/C1 English learner'))
  assert.ok(parts[0].textToCopy.includes('5 pipe-separated fields'))
})

test('parsePastedEntries: يستخرج الـ 5 حقول لوضع Listening ويتجاهل الشرطة', () => {
  const raw = 'First, you need to watch real videos. | You should watch authentic clips. | - | - | أولاً تحتاج لمشاهدة فيديوهات حقيقية.'
  const entries = parsePastedEntries(raw, { listeningMode: true })
  assert.equal(entries.length, 1)
  assert.equal(entries[0].text, 'First, you need to watch real videos.')
  assert.equal(entries[0].simpleEnglish, 'You should watch authentic clips.')
  assert.equal(entries[0].expression, undefined)
  assert.equal(entries[0].expressionMeaning, undefined)
  assert.equal(entries[0].arabic, 'أولاً تحتاج لمشاهدة فيديوهات حقيقية.')
})

test('applyPastedSentences: في وضع listeningMode يطابق جمل متباعدة ويحفظ الحقول الخمسة', () => {
  const pasted = [
    'Hello everyone, welcome back to the channel. | Friendly intro | welcome back | greet returning viewers | أهلاً بكم مجدداً',
    'And make cards every single day. | Create flashcards daily | every single day | without missing a day | وتصنع بطاقات كل يوم'
  ].join('\n')
  const res = applyPastedSentences(sampleCues, pasted, { listeningMode: true })
  assert.equal(res.matchedCount, 2)
  assert.equal(res.unmatchedCount, 0)
  assert.equal(res.subtitles[0].expression, 'welcome back')
  assert.equal(res.subtitles[1].arabic, 'وتصنع بطاقات كل يوم')
  assert.ok(res.subtitles[1].startSeconds >= 15)
})
