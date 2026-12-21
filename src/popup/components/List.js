// @ts-nocheck
import { elementFactory } from '../skruv-0.7.7/skruv.js'
import { state as mainState } from '../state.js'
import { getEnabledSubtitles, sendNotification, toPlainSubtitles } from '../utils.js'
import { autoMergeByPunctuation } from '../autoMerge.js'
import { aiSplitSubtitles, aiListeningSplit, getAiSettings, saveAiSettings, AI_DEFAULTS } from '../aiSplit.js'
import { buildCopyParts, applyPastedSentences, isLrcText, parseLrcToCues } from '../pasteSplit.js'
import { refreshStatus } from '../status.js'
import { css } from '../skruv-0.7.7/utils/css.js'

const { div, span, ul, li, button, p, input, textarea, h3, select, option } = elementFactory

let lastCheckedIndex = null
let aiAbort = null
let modeLoaded = false
let liveSyncTimer = null
let lastScrolledIndex = -1

const ignoreLastError = () => chrome.runtime.lastError

const loadListeningMode = async () => {
  if (modeLoaded) return
  modeLoaded = true
  try {
    const data = await chrome.storage.local.get(['listeningMode', 'listeningCount', 'listeningLevel'])
    if (typeof data?.listeningMode === 'boolean') mainState.listeningMode = data.listeningMode
    if (data?.listeningCount) mainState.listeningCount = data.listeningCount
    if (data?.listeningLevel) mainState.listeningLevel = data.listeningLevel
  } catch { /* ignore */ }
}

const toggleListeningMode = async () => {
  const next = !mainState.listeningMode
  mainState.listeningMode = next
  mainState.editingNoteIndex = -1
  if (mainState.showCopyAiModal) refreshCopyParts()
  try {
    await chrome.storage.local.set({ listeningMode: next })
  } catch { /* ignore */ }
}

const pushUndo = () => {
  const snap = toPlainSubtitles(mainState.subtitles)
  mainState.undoStack = [...(mainState.undoStack || []).slice(-4), snap]
}

const undoLastChange = () => {
  if (!mainState.undoStack?.length) return
  const prev = mainState.undoStack[mainState.undoStack.length - 1]
  mainState.undoStack = mainState.undoStack.slice(0, -1)
  mainState.subtitles = prev
  mainState.mergeStart = NaN
  mainState.mergeEnd = NaN
  mainState.editingNoteIndex = -1
  lastCheckedIndex = null
}

const toggleDarkMode = async () => {
  const next = !mainState.darkMode
  mainState.darkMode = next
  try {
    await chrome.storage.local.set({ uiSettings: { darkMode: next } })
  } catch { /* ignore */ }
}

const pauseYouTubeVideo = () => {
  chrome.tabs.sendMessage(mainState.activeTabId, { type: 'pauseVideo' }, ignoreLastError)
}

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.position = 'fixed'
    el.style.left = '-9999px'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(el)
    return ok
  }
}

const getStartSeconds = (item) => {
  if (typeof item.startSeconds === 'number') return item.startSeconds
  const parts = String(item.time ?? '').split(':').map(Number)
  if (!parts.length || parts.some(Number.isNaN)) return NaN
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

const parseTimeInput = (value) => {
  const parts = value.split(':').map(Number)
  if (parts.some(Number.isNaN)) return NaN
  if (parts.length === 1) return parts[0] * 60
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] * 3600 + parts[1] * 60 + parts[2]
}

const highlightRow = (index) => {
  mainState.activeCardIndex = index
  const row = document.querySelector(`[data-index="${index}"]`)?.closest('li')
  if (!row) return
  row.scrollIntoView({ behavior: 'smooth', block: 'center' })
  row.classList.add('highlight-sync')
  setTimeout(() => row.classList.remove('highlight-sync'), 2000)
}

const getCardsToMerge = () => {
  if (isNaN(mainState.mergeStart) || isNaN(mainState.mergeEnd)) return []
  if (mainState.mergeStart <= mainState.mergeEnd) {
    return mainState.subtitles.slice(mainState.mergeStart, mainState.mergeEnd + 1).map(v => ({ ...v }))
  }
  return mainState.subtitles.slice(mainState.mergeEnd, mainState.mergeStart + 1).map(v => ({ ...v }))
}

const mergeCards = (cardsToMerge) => {
  pushUndo()
  const lastCard = cardsToMerge[cardsToMerge.length - 1]
  const card = {
    ...cardsToMerge[0],
    originalText: undefined,
    text: cardsToMerge.map(({ text }) => text).join(' '),
    endSeconds: lastCard.endSeconds,
    nextTime: lastCard.nextTime,
    nextText: lastCard.nextText,
    mergedFrom: cardsToMerge
  }

  if (mainState.mergeStart < mainState.mergeEnd) {
    mainState.subtitles = [
      ...mainState.subtitles.slice(0, mainState.mergeStart),
      card,
      ...mainState.subtitles.slice(mainState.mergeEnd + 1, mainState.subtitles.length)
    ]
    document.querySelector(`[data-index="${mainState.mergeStart}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  } else {
    mainState.subtitles = [
      ...mainState.subtitles.slice(0, mainState.mergeEnd),
      card,
      ...mainState.subtitles.slice(mainState.mergeStart + 1, mainState.subtitles.length)
    ]
    document.querySelector(`[data-index="${mainState.mergeEnd}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  mainState.mergeStart = NaN
  mainState.mergeEnd = NaN
  lastCheckedIndex = null
}

const unmergeCard = (index) => {
  const mergedFrom = mainState.subtitles[index].mergedFrom
  if (!mergedFrom?.length) return
  pushUndo()
  mainState.subtitles = [
    ...mainState.subtitles.slice(0, index),
    ...mergedFrom.map(v => ({ ...v })),
    ...mainState.subtitles.slice(index + 1, mainState.subtitles.length)
  ]
  mainState.mergeStart = NaN
  mainState.mergeEnd = NaN
  lastCheckedIndex = null
}

const autoMergeCards = () => {
  pushUndo()
  mainState.subtitles = autoMergeByPunctuation(mainState.subtitles)
  mainState.mergeStart = NaN
  mainState.mergeEnd = NaN
  lastCheckedIndex = null
}

const getSourceSubtitles = () =>
  mainState.originalSubtitles?.length ? mainState.originalSubtitles : toPlainSubtitles(mainState.subtitles)

const ensureOriginalSaved = () => {
  if (!mainState.originalSubtitles?.length) {
    mainState.originalSubtitles = toPlainSubtitles(mainState.subtitles)
  }
}

const runAiSplit = async () => {
  if (mainState.aiBusy) return
  mainState.aiBusy = true
  mainState.aiProgress = 0
  aiAbort = new AbortController()
  try {
    const settings = await getAiSettings()
    const plain = toPlainSubtitles(mainState.subtitles)
    const onProgress = (fraction) => { mainState.aiProgress = Math.round(fraction * 100) }

    if (mainState.listeningMode) {
      const source = getSourceSubtitles()
      const result = await aiListeningSplit(source, {
        ...settings,
        sentenceCount: mainState.listeningCount,
        level: mainState.listeningLevel,
        signal: aiAbort.signal,
        onProgress
      })
      if (!result.totalCount) {
        sendNotification('AI Listening', 'No sentences returned by AI.')
        return
      }
      ensureOriginalSaved()
      pushUndo()
      mainState.subtitles = result.subtitles
      mainState.mergeStart = NaN
      mainState.mergeEnd = NaN
      mainState.editingNoteIndex = -1
      lastCheckedIndex = null
      const warn = result.unmatchedCount ? ` (${result.unmatchedCount} estimated)` : ''
      sendNotification('AI Listening', `${result.matchedCount}/${result.totalCount} key sentences ready${warn}`)
      return
    }

    const result = await aiSplitSubtitles(plain, {
      ...settings,
      signal: aiAbort.signal,
      onProgress
    })
    pushUndo()
    mainState.subtitles = result.subtitles
    mainState.mergeStart = NaN
    mainState.mergeEnd = NaN
    lastCheckedIndex = null
    const how = result.mode === 'rules' ? ' (punctuation was enough, no AI call needed)' : result.cached ? ' (from cache)' : ''
    const fallback = result.ruleChunks ? ` (${result.ruleChunks} part(s) used the punctuation fallback)` : ''
    sendNotification('AI Split', `${result.subtitles.length} sentences ready${how}${fallback}`)
  } catch (error) {
    if (error?.name !== 'AbortError') {
      console.error(error)
      sendNotification('AI Split failed', error?.message || String(error))
    }
  } finally {
    mainState.aiBusy = false
    aiAbort = null
  }
}

const openAiSettings = async () => {
  mainState.aiSettings = await getAiSettings()
  mainState.showAiSettings = true
}

const saveAiSettingsFromForm = async () => {
  const read = (id) => document.getElementById(id)?.value.trim() ?? ''
  await saveAiSettings({
    baseUrl: read('ai-base-url') || AI_DEFAULTS.baseUrl,
    model: read('ai-model') || AI_DEFAULTS.model,
    apiKey: read('ai-api-key'),
    forceAi: Boolean(document.getElementById('ai-force')?.checked)
  })
  mainState.showAiSettings = false
  refreshStatus(mainState)
}

const refreshCopyParts = () => {
  mainState.copyAiParts = buildCopyParts(getSourceSubtitles(), {
    withExplanation: mainState.copyWithExplanation,
    listeningMode: mainState.listeningMode,
    lyricsMode: mainState.lyricsMode,
    sentenceCount: mainState.listeningCount,
    level: mainState.listeningLevel
  })
  mainState.copiedParts = []
}

const openCopyAiModal = () => {
  refreshCopyParts()
  if (!mainState.copyAiParts?.length) return
  mainState.showCopyAiModal = true
}

const copyPartToClipboard = async (part) => {
  const ok = await copyText(part.textToCopy)
  if (!ok) {
    sendNotification('Copy for AI', 'Could not copy automatically. Try again or check browser permissions.')
    return
  }
  if (!mainState.copiedParts.includes(part.index)) {
    mainState.copiedParts = [...mainState.copiedParts, part.index]
  }
}

const openPasteModal = () => {
  mainState.showCopyAiModal = false
  mainState.showPasteModal = true
}

const fetchOriginalCues = () => new Promise((resolve) => {
  chrome.tabs.sendMessage(mainState.activeTabId, { type: 'getOriginalCues', title: mainState.title }, (res) => {
    ignoreLastError()
    resolve(res?.subtitles || null)
  })
})

const applyPastedFromModal = async () => {
  const raw = document.getElementById('paste-sentences-input')?.value ?? ''
  if (!raw.trim()) return
  if (isLrcText(raw)) {
    const first = mainState.subtitles[0] || {}
    const cues = parseLrcToCues(raw, { id: first.id || '', title: mainState.title || first.title || 'Song' })
    if (cues.length) {
      ensureOriginalSaved(); pushUndo()
      mainState.subtitles = cues; mainState.lyricsMode = true; mainState.showPasteModal = false
      sendNotification('Lyrics (.lrc)', `${cues.length} timed lyric lines loaded!`)
      return
    }
  }
  const append = Boolean(document.getElementById('paste-append-check')?.checked)
  const originalCues = append ? await fetchOriginalCues() : null
  const baseSubs = append ? toPlainSubtitles(mainState.subtitles) : getSourceSubtitles()
  const result = applyPastedSentences(baseSubs, raw, {
    append,
    originalCues,
    listeningMode: mainState.listeningMode,
    lyricsMode: mainState.lyricsMode
  })
  if (!result.totalCount) {
    sendNotification('Paste sentences', 'No valid sentences found.')
    return
  }
  ensureOriginalSaved()
  pushUndo()
  mainState.subtitles = result.subtitles
  mainState.mergeStart = NaN
  mainState.mergeEnd = NaN
  mainState.editingNoteIndex = -1
  lastCheckedIndex = null
  mainState.showPasteModal = false
  const warn = result.unmatchedCount
    ? ` (${result.unmatchedCount} estimated from neighbors)`
    : ''
  sendNotification('Paste sentences', `${result.matchedCount}/${result.totalCount} sentences matched${warn}`)
}

const saveListeningFields = (index) => {
  const read = (id) => document.getElementById(id)?.value.trim() || undefined
  mainState.subtitles[index].simpleEnglish = read(`card-simple-input-${index}`)
  mainState.subtitles[index].expression = read(`card-expr-input-${index}`)
  mainState.subtitles[index].expressionMeaning = read(`card-expr-meaning-input-${index}`)
  mainState.subtitles[index].arabic = read(`card-arabic-input-${index}`)
  mainState.editingNoteIndex = -1
}

const styling = css`
  :scope {
    display: flex;
    flex-direction: column;
    height: calc(100vh - 30px);
    width: 100%;
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    background-color: var(--main-bg-color);
    color: var(--text-color);
    overflow-x: hidden;
  }

  * { box-sizing: border-box; }

  .header-container {
    background-color: var(--surface-color);
    padding: 8px 10px;
    border-bottom: 1px solid var(--border-color);
    flex-shrink: 0;
    z-index: 20;
    width: 100%;
  }

  .toolbar-row {
    display: flex;
    gap: 5px;
    justify-content: center;
    flex-wrap: wrap;
    margin-bottom: 6px;
    width: 100%;
  }

  .btn {
    background-color: transparent;
    border: 1px solid var(--border-color);
    color: var(--text-color);
    padding: 4px 10px;
    border-radius: 14px;
    font-size: 0.76rem;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s;
    white-space: nowrap;
  }

  .btn:hover:not(:disabled) {
    background-color: var(--surface-hover-color);
    border-color: #a4b0be;
  }

  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn-danger { background-color: #ff4757; color: #ffffff; border: none; }
  .btn-danger:hover:not(:disabled) { background-color: #ff6b81; }
  .btn-active { background-color: #ff4757; color: #ffffff; border-color: #ff4757; }
  .btn-active:hover:not(:disabled) { background-color: #ff6b81; }
  .btn-listening { background-color: #0984e3; color: #ffffff; border-color: #0984e3; }
  .btn-listening:hover:not(:disabled) { background-color: #2e9bf0; border-color: #2e9bf0; }

  .jump-controls {
    display: flex;
    gap: 6px;
    width: 100%;
    margin-bottom: 6px;
  }

  .filter-controls {
    display: flex;
    gap: 6px;
    width: 100%;
  }

  .jump-input {
    flex: 1;
    min-width: 0;
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--border-color);
    background-color: var(--main-bg-color);
    color: var(--text-color);
    font-size: 0.82rem;
    outline: none;
    transition: border-color 0.2s;
  }
  .jump-input:focus { border-color: #ff4757; }

  .jump-btn {
    flex-shrink: 0;
    background-color: transparent;
    border: 1px solid #ff4757;
    color: #ff4757;
    padding: 5px 10px;
    border-radius: 8px;
    cursor: pointer;
    font-weight: 600;
    font-size: 0.8rem;
    transition: all 0.2s;
  }
  .jump-btn:hover { background-color: rgba(255, 71, 87, 0.1); }

  .jump-btn-sync {
    background-color: #ff4757;
    color: #ffffff;
    border: none;
  }
  .jump-btn-sync:hover { background-color: #ff6b81; }
  .jump-btn-sync.live-on {
    background-color: #00b894;
    box-shadow: 0 0 0 2px rgba(0, 184, 148, 0.25);
  }
  .jump-btn-sync.live-on:hover { background-color: #00a383; }

  ul {
    list-style-type: none;
    margin: 0;
    padding: 6px 0;
    overflow-x: hidden;
    overflow-y: auto;
    width: 100%;
    flex: 1;
    background-color: var(--main-bg-color);
  }

  ul::-webkit-scrollbar { width: 6px; }
  ul::-webkit-scrollbar-track { background: transparent; }
  ul::-webkit-scrollbar-thumb { background-color: rgba(128,128,128,0.3); border-radius: 4px; }
  ul::-webkit-scrollbar-thumb:hover { background-color: rgba(128,128,128,0.5); }

  li {
    position: relative;
    margin: 6px 10px;
    border: 1px solid var(--border-color);
    border-radius: 10px;
    background-color: var(--surface-color);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    transition: background-color 0.2s ease, border-color 0.2s ease;
    content-visibility: auto;
    contain-intrinsic-size: auto 76px;
  }

  li.active-card {
    border: 2px solid #00b894;
    background-color: rgba(0, 184, 148, 0.08);
    box-shadow: 0 2px 10px rgba(0, 184, 148, 0.18);
  }
  .playing-badge {
    display: inline-block;
    margin-top: 4px;
    padding: 2px 6px;
    border-radius: 999px;
    background: #00b894;
    color: #fff;
    font-size: 0.68rem;
    font-weight: 700;
  }
  .highlight-sync { background-color: rgba(255, 71, 87, 0.14) !important; }

  .listButton {
    width: 100%;
    display: flex;
    align-items: flex-start;
    cursor: pointer;
    margin: 0;
    padding: 10px 12px;
    border: none;
    background-color: transparent;
    color: var(--text-color);
    font: inherit;
    text-align: left;
    outline: none;
    user-select: none;
  }

  .disabled { opacity: 0.52; }

  .toggle-checkbox {
    width: 18px;
    height: 18px;
    min-width: 18px;
    flex-shrink: 0;
    border: 2px solid #ced6e0;
    border-radius: 4px;
    margin-right: 10px;
    margin-top: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;
  }

  li:not(.disabled) .toggle-checkbox { background-color: #ff4757; border-color: #ff4757; }
  li:not(.disabled) .toggle-checkbox::after { content: '✓'; color: white; font-size: 12px; font-weight: bold; }

  .time-stamp {
    font-size: 0.78rem;
    color: var(--action-color, #ff4757);
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    flex-shrink: 0;
    gap: 2px;
    padding: 4px 6px;
    border-radius: 6px;
    background: rgba(255, 71, 87, 0.08);
    border: 1px solid rgba(255, 71, 87, 0.18);
    white-space: nowrap;
    margin-right: 10px;
    margin-top: 2px;
    transition: background-color 0.2s;
  }

  .time-stamp:hover { background: rgba(255, 71, 87, 0.18); }
  .time-stamp.unmatched { border-color: #ffa502; background: rgba(255, 165, 2, 0.12); }

  .time-end {
    font-size: 0.65rem;
    color: var(--p-color);
    font-weight: 500;
  }

  .text-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .text {
    font-size: 0.92rem;
    line-height: 1.5;
    outline: none;
    color: inherit;
    white-space: normal;
    word-break: break-word;
    overflow-wrap: break-word;
    width: 100%;
    padding: 2px 4px;
    border-radius: 4px;
    border: 1px solid transparent;
    user-select: text;
    transition: background-color 0.2s, border-color 0.2s;
  }

  .text[contenteditable="true"]:hover { border-color: var(--border-color); background-color: var(--surface-hover-color); cursor: text; }
  .text[contenteditable="true"]:focus { border-color: #ff4757; background: var(--main-bg-color); }

  .card-note-preview {
    margin-top: 4px;
    font-size: 0.78rem;
    color: #7d4fe0;
    background: rgba(95, 39, 205, 0.1);
    padding: 3px 6px;
    border-radius: 4px;
  }

  .card-listening-meta {
    margin-top: 5px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 0.76rem;
    color: var(--p-color);
  }

  .card-listening-line {
    padding: 3px 6px;
    border-radius: 4px;
    background: rgba(9, 132, 227, 0.08);
    color: var(--text-color);
  }

  .card-listening-expr {
    padding: 3px 6px;
    border-radius: 4px;
    background: rgba(46, 213, 115, 0.1);
    color: var(--text-color);
  }

  .card-listening-ar {
    padding: 3px 6px;
    border-radius: 4px;
    background: rgba(128, 128, 128, 0.1);
    direction: rtl;
    text-align: right;
  }

  .card-note-editor {
    padding: 0 12px 10px 42px;
    display: flex;
    gap: 6px;
  }

  .card-listening-editor {
    padding: 0 12px 10px 42px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .card-actions {
    display: none;
    gap: 6px;
    padding: 0 12px 10px 42px;
    flex-wrap: wrap;
    background-color: transparent;
  }
  li:hover .card-actions, li:focus-within .card-actions { display: flex; }

  .card-actions .btn { font-size: 0.74rem; padding: 4px 10px; flex-shrink: 0; border-radius: 12px; }
  .card-actions .hidden { display: none !important; }
  .inRange { background-color: rgba(255, 71, 87, 0.08) !important; border-color: #ff4757 !important; }

  .export-container {
    background-color: var(--surface-color);
    padding: 10px 12px;
    border-top: 1px solid var(--border-color);
    flex-shrink: 0;
    width: 100%;
  }

  .btn-export {
    background-color: #2ed573;
    color: #ffffff;
    border: none;
    padding: 10px;
    width: 100%;
    font-weight: bold;
    font-size: 1rem;
    border-radius: 8px;
    cursor: pointer;
    box-shadow: 0 4px 6px rgba(46, 213, 115, 0.2);
    transition: all 0.2s ease;
  }
  .btn-export:hover:not(:disabled) { background-color: #26b360; transform: translateY(-1px); }
  .btn-export:disabled { background-color: var(--action-disabled-color); box-shadow: none; cursor: not-allowed; }

  .custom-modal-overlay {
    position: fixed; top: 0; left: 0; width: 100%; height: 100%;
    background: rgba(0, 0, 0, 0.55); backdrop-filter: blur(2px);
    display: flex; justify-content: center; align-items: center;
    z-index: 9999;
  }
  .custom-modal {
    background: var(--surface-color); color: var(--text-color);
    padding: 20px; border-radius: 12px;
    text-align: center; border: 1px solid var(--border-color); width: 88%; max-height: 88vh; overflow-y: auto;
    box-shadow: 0 10px 30px rgba(0,0,0,0.2);
  }
  .custom-modal h3 { color: #ff4757; margin-top: 0; }
  .custom-modal p { color: var(--p-color); margin-bottom: 14px; font-size: 0.88rem; }
  .custom-modal-actions { display: flex; gap: 10px; justify-content: center; margin-top: 14px; }

  .btn-ai { background-color: #5f27cd; color: #ffffff; border: none; }
  .btn-ai:hover:not(:disabled) { background-color: #7d4fe0; }
  .ai-field { display: flex; flex-direction: column; gap: 4px; text-align: left; margin-bottom: 12px; font-size: 0.8rem; color: var(--text-color); }
  .ai-field input { padding: 8px 10px; border: 1px solid var(--border-color); border-radius: 8px; font-size: 0.85rem; outline: none; background: var(--main-bg-color); color: var(--text-color); }
  .ai-field input:focus { border-color: #ff4757; }
  .ai-check { display: flex; align-items: center; gap: 8px; text-align: left; margin-top: 10px; margin-bottom: 12px; font-size: 0.8rem; color: var(--text-color); cursor: pointer; }
  .ai-check input { width: 16px; height: 16px; margin: 0; }
  .ai-progress { height: 8px; background-color: var(--main-bg-color); border-radius: 4px; overflow: hidden; margin-bottom: 20px; }
  .ai-progress-bar { height: 100%; background-color: #5f27cd; transition: width 0.3s; }

  .copy-parts-list { display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; margin-bottom: 10px; }
  .copy-part-btn {
    width: 100%;
    text-align: left;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--border-color);
    background: var(--main-bg-color);
    color: var(--text-color);
    font-size: 0.82rem;
    cursor: pointer;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .copy-part-btn:hover { background: var(--surface-hover-color); border-color: #5f27cd; }
  .copy-part-btn.copied { border-color: #2ed573; background: rgba(46, 213, 115, 0.12); color: #2ed573; font-weight: 600; }

  .paste-textarea {
    width: 100%;
    min-height: 170px;
    padding: 10px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--main-bg-color);
    color: var(--text-color);
    font-family: inherit;
    font-size: 0.85rem;
    resize: vertical;
    outline: none;
  }
  .paste-textarea:focus { border-color: #5f27cd; }
`

const toggleItem = (e, index) => {
  const targetState = !mainState.subtitles[index].disabled
  if (e && e.shiftKey && lastCheckedIndex !== null) {
    const start = Math.min(lastCheckedIndex, index)
    const end = Math.max(lastCheckedIndex, index)
    for (let i = start; i <= end; i++) {
      mainState.subtitles[i].disabled = targetState
    }
  } else {
    mainState.subtitles[index].disabled = targetState
  }
  lastCheckedIndex = index
}

const setAll = (state) => {
  mainState.subtitles.forEach(item => { item.disabled = state })
}

const jumpToTime = () => {
  const timeValue = document.getElementById('jump-time-input').value.trim()
  if (!timeValue) return
  const target = parseTimeInput(timeValue)
  if (Number.isNaN(target)) return
  const index = mainState.subtitles.findIndex(s => getStartSeconds(s) >= target)
  if (index !== -1) highlightRow(index)
}

const syncToVideo = (auto = false) => {
  if (!mainState.activeTabId) return
  chrome.tabs.sendMessage(mainState.activeTabId, { type: 'getCurrentTime' }, (response) => {
    if (chrome.runtime.lastError || !response) return
    const now = Number(response.currentTime)
    if (Number.isNaN(now)) return
    let target = -1
    if (mainState.listeningMode) {
      for (let i = 0; i < mainState.subtitles.length; i++) {
        const sub = mainState.subtitles[i]
        const start = getStartSeconds(sub)
        const end = Number(sub.endSeconds) || start + 5
        if (!Number.isNaN(start) && now >= start - 0.3 && now <= end + 0.2) {
          target = i
          break
        }
      }
    } else {
      mainState.subtitles.forEach((sub, i) => {
        if (getStartSeconds(sub) <= now) target = i
      })
    }
    if (mainState.activeCardIndex !== target) {
      mainState.activeCardIndex = target
    }
    if (target !== -1 && (!auto || target !== lastScrolledIndex)) {
      lastScrolledIndex = target
      document.querySelector(`[data-index="${target}"]`)?.closest('li')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  })
}

const toggleLiveSync = () => {
  const next = !mainState.liveSync
  mainState.liveSync = next
  if (next) {
    lastScrolledIndex = -1
    syncToVideo(false)
    clearInterval(liveSyncTimer)
    liveSyncTimer = setInterval(() => {
      if (mainState.view === 'list' && mainState.liveSync) syncToVideo(true)
    }, 500)
  } else {
    clearInterval(liveSyncTimer)
    liveSyncTimer = null
    mainState.activeCardIndex = -1
    lastScrolledIndex = -1
  }
}

export const List = (storageId) => {
  const enabledCards = getEnabledSubtitles(mainState.subtitles).length
  const cardsToMerge = getCardsToMerge()
  const hasAiCards = mainState.subtitles.some(s => s.aiSplit)
  const canAutoMerge = !hasAiCards && autoMergeByPunctuation(mainState.subtitles).length < mainState.subtitles.length
  const query = (mainState.searchQuery || '').trim().toLowerCase()

  return div(
    {
      class: `card ${styling}`,
      skruvAfterCreate: () => { loadListeningMode() }
    },

    div({ class: 'header-container' },
      div({ class: 'toolbar-row' },
        button({
          disabled: enabledCards === mainState.subtitles.length || undefined,
          class: 'btn',
          onclick: () => setAll(false)
        }, chrome.i18n.getMessage('listSelectAll') || 'All'),

        button({
          class: 'btn',
          disabled: enabledCards === 0 || undefined,
          onclick: () => setAll(true)
        }, chrome.i18n.getMessage('listSelectNone') || 'None'),

        button({
          class: 'btn',
          title: chrome.i18n.getMessage('listAutoMergeTitle'),
          disabled: !canAutoMerge || undefined,
          onclick: autoMergeCards
        }, chrome.i18n.getMessage('listAutoMerge') || 'Auto-merge'),

        button({
          class: 'btn',
          title: 'Undo last list action',
          disabled: !mainState.undoStack?.length || undefined,
          onclick: undoLastChange
        }, '↩️ Undo'),

        button({
          class: 'btn btn-danger',
          title: 'Restore all original subtitles',
          onclick: () => { mainState.showResetModal = true }
        }, 'Reset'),

        button({
          class: 'btn',
          title: 'Toggle Dark / Light mode',
          onclick: toggleDarkMode
        }, mainState.darkMode ? '☀️' : '🌙')
      ),

      div({ class: 'toolbar-row' },
        button({
          class: `btn${mainState.listeningMode ? ' btn-listening' : ''}`,
          title: 'Toggle Listening Card Mode (selective AI + video-without-captions Anki template)',
          onclick: toggleListeningMode
        }, mainState.listeningMode ? '🎧 Listening: ON' : '🎧 Listening: OFF'),

        button({
          class: 'btn btn-ai',
          title: mainState.listeningMode
            ? 'Use API directly to select 10-20+ key sentences & generate meanings'
            : 'Split the whole video into proper sentences using your local FreeLLMAPI',
          disabled: mainState.aiBusy || undefined,
          onclick: runAiSplit
        }, mainState.listeningMode ? '✨ AI Select' : '✨ AI Split'),

        button({
          class: 'btn',
          title: 'Copy transcript with AI prompt (split into parts for long videos)',
          onclick: openCopyAiModal
        }, '📋 Copy for AI'),

        button({
          class: 'btn',
          title: 'Paste AI sentences and match them to video timestamps',
          onclick: openPasteModal
        }, '📥 Paste'),

        button({
          class: 'btn',
          title: 'AI settings',
          onclick: openAiSettings
        }, '⚙️')
      ),

      div({ class: 'jump-controls' },
        input({
          id: 'jump-time-input',
          class: 'jump-input',
          type: 'text',
          placeholder: 'e.g., 7 or 15:30',
          onkeydown: (e) => {
            if (e.key === 'Enter') jumpToTime()
          }
        }),
        button({
          id: 'jump-btn-action',
          class: 'jump-btn',
          onclick: jumpToTime
        }, 'Jump'),
        button({
          class: `jump-btn jump-btn-sync${mainState.liveSync ? ' live-on' : ''}`,
          title: 'Toggle live auto-sync with video playback (every 0.5s)',
          onclick: toggleLiveSync
        }, mainState.liveSync ? '📍 Live: ON' : '📍 Live: OFF')
      ),

      div({ class: 'filter-controls' },
        input({
          id: 'search-cards-input',
          class: 'jump-input',
          type: 'text',
          placeholder: '🔍 Filter sentences...',
          value: mainState.searchQuery,
          oninput: (e) => {
            mainState.searchQuery = e.currentTarget.value
          }
        }),
        button({
          class: `btn${mainState.showSelectedOnly ? ' btn-active' : ''}`,
          title: 'Show only selected cards',
          onclick: () => { mainState.showSelectedOnly = !mainState.showSelectedOnly }
        }, `Selected (${enabledCards})`)
      )
    ),

    ul({},
      mainState.subtitles.map((item, i) => {
        if (mainState.showSelectedOnly && item.disabled) return ''
        if (query && !String(item.text || '').toLowerCase().includes(query)) return ''

        const isInRange = cardsToMerge.some(card => card.hash === item.hash)
        const isEditingNote = mainState.editingNoteIndex === i
        const isActive = mainState.activeCardIndex === i
        const hasListeningMeta = Boolean(item.simpleEnglish || item.expression || item.expressionMeaning || item.arabic)

        return li({ class: `${item.disabled ? 'disabled' : ''}${isInRange ? ' inRange' : ''}${isActive ? ' active-card' : ''}` },
          div({
            role: 'button',
            tabindex: '0',
            onmouseover: () => {
              if (!isNaN(mainState.mergeStart)) mainState.mergeEnd = i
            },
            onfocus: () => { if (!isNaN(mainState.mergeStart)) mainState.mergeEnd = i },
            onkeydown: (e) => {
              if (e.target !== e.currentTarget) return
              if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleItem(e, i) }
            },
            'data-index': i,
            class: 'listButton',
            onclick: (e) => toggleItem(e, i)
          },
          span({ class: 'toggle-checkbox' }),
          span({
            class: `time-stamp${item.unmatched ? ' unmatched' : ''}`,
            title: item.unmatched ? 'Estimated time — click to play clip' : 'Play this sentence clip',
            onclick: (e) => {
              e.stopPropagation()
              const index = Number(e.currentTarget.closest('[data-index]')?.dataset.index)
              const card = mainState.subtitles[index] ?? item
              const seconds = getStartSeconds(card)
              if (Number.isNaN(seconds)) return
              mainState.activeCardIndex = index
              chrome.tabs.sendMessage(mainState.activeTabId, {
                type: 'seekTo',
                timeSeconds: seconds,
                endSeconds: card.endSeconds
              }, (response) => {
                ignoreLastError()
                if (response?.status === 'ad') sendNotification('YouTube2Anki', 'An ad is playing. Try again when it ends.')
              })
            }
          },
          span({}, `${item.unmatched ? '⚠️ ' : '▶ '}${item.time}`),
          item.nextTime ? span({ class: 'time-end' }, item.nextTime) : '',
          isActive ? span({ class: 'playing-badge' }, '🔊 Playing') : ''
          ),

          div({ class: 'text-content' },
            span({
              class: 'text',
              contenteditable: 'true',
              onclick: (e) => e.stopPropagation(),
              onfocus: () => pauseYouTubeVideo(),
              onblur: (e) => {
                const target = e.currentTarget
                if (!(target instanceof HTMLElement)) return
                const newText = target.innerText.trim()
                if (item.text !== newText) {
                  if (mainState.subtitles[i].originalText === undefined) {
                    mainState.subtitles[i].originalText = item.text
                  }
                  mainState.subtitles[i].text = newText
                }
              },
              onkeydown: (e) => {
                e.stopPropagation()
                const target = e.currentTarget
                if (!(target instanceof HTMLElement)) return
                if (e.key === 'Enter') { e.preventDefault(); target.blur() } else if (e.key === 'Escape') { e.preventDefault(); target.innerText = item.text; target.blur() }
              }
            }, item.text),
            !mainState.listeningMode && item.explanation
              ? span({ class: 'card-note-preview' }, `📝 ${item.explanation}`)
              : '',
            mainState.listeningMode && hasListeningMeta
              ? div({ class: 'card-listening-meta' },
                item.simpleEnglish
                  ? span({ class: 'card-listening-line' }, `💡 ${item.simpleEnglish}`)
                  : '',
                item.expression
                  ? span({ class: 'card-listening-expr' }, `🏷️ ${item.expression}${item.expressionMeaning ? ` — ${item.expressionMeaning}` : ''}`)
                  : '',
                item.arabic
                  ? span({ class: 'card-listening-ar' }, `🌐 ${item.arabic}`)
                  : ''
              )
              : '',
            (item.originalText !== undefined && item.originalText !== item.text)
              ? button({
                class: 'btn btn-danger',
                style: 'margin-top: 5px; align-self: flex-start; padding: 4px 10px; border-radius: 12px; font-size: 0.75rem;',
                onclick: (e) => {
                  e.stopPropagation()
                  mainState.subtitles[i].text = item.originalText
                  mainState.subtitles[i].originalText = undefined
                }
              }, '↩️ Undo')
              : ''
          )
          ),

          isEditingNote && !mainState.listeningMode
            ? div({ class: 'card-note-editor', onclick: (e) => e.stopPropagation() },
              input({
                id: `card-note-input-${i}`,
                class: 'jump-input',
                type: 'text',
                placeholder: 'Card Explanation (for Anki)...',
                value: item.explanation || '',
                onkeydown: (e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') {
                    mainState.subtitles[i].explanation = e.currentTarget.value.trim() || undefined
                    mainState.editingNoteIndex = -1
                  } else if (e.key === 'Escape') {
                    mainState.editingNoteIndex = -1
                  }
                }
              }),
              button({
                class: 'btn btn-ai',
                onclick: () => {
                  const val = document.getElementById(`card-note-input-${i}`)?.value.trim() ?? ''
                  mainState.subtitles[i].explanation = val || undefined
                  mainState.editingNoteIndex = -1
                }
              }, 'Save')
            )
            : '',

          isEditingNote && mainState.listeningMode
            ? div({ class: 'card-listening-editor', onclick: (e) => e.stopPropagation() },
              input({
                id: `card-simple-input-${i}`,
                class: 'jump-input',
                type: 'text',
                placeholder: 'Simple English meaning...',
                value: item.simpleEnglish || ''
              }),
              input({
                id: `card-expr-input-${i}`,
                class: 'jump-input',
                type: 'text',
                placeholder: 'Useful expression (e.g. deny myself something)...',
                value: item.expression || ''
              }),
              input({
                id: `card-expr-meaning-input-${i}`,
                class: 'jump-input',
                type: 'text',
                placeholder: 'Expression meaning...',
                value: item.expressionMeaning || ''
              }),
              input({
                id: `card-arabic-input-${i}`,
                class: 'jump-input',
                type: 'text',
                placeholder: 'Arabic translation (optional)...',
                value: item.arabic || ''
              }),
              div({ style: 'display: flex; gap: 6px;' },
                button({ class: 'btn btn-ai', onclick: () => saveListeningFields(i) }, 'Save'),
                button({ class: 'btn', onclick: () => { mainState.editingNoteIndex = -1 } }, 'Cancel')
              )
            )
            : '',

          div({ class: 'card-actions' },
            button({
              class: 'btn',
              onclick: async (e) => {
                e.stopPropagation()
                const btn = e.currentTarget
                const ok = await copyText(item.text)
                if (!ok) return
                const originalText = btn.innerText
                btn.innerText = 'Copied! ✓'
                btn.style.color = '#2ed573'
                btn.style.borderColor = '#2ed573'
                setTimeout(() => {
                  btn.innerText = originalText
                  btn.style.color = ''
                  btn.style.borderColor = ''
                }, 1500)
              }
            }, '📋 Copy'),

            button({
              class: 'btn',
              onclick: (e) => {
                e.stopPropagation()
                mainState.editingNoteIndex = isEditingNote ? -1 : i
              }
            }, mainState.listeningMode
              ? (hasListeningMeta ? '📝 Edit Fields' : '📝 Fields')
              : (item.explanation ? '📝 Edit Note' : '📝 Note')),

            button({
              class: 'btn',
              onclick: () => {
                pauseYouTubeVideo()
                if (isNaN(mainState.mergeStart)) mainState.mergeStart = i
                else { mainState.mergeStart = NaN; mainState.mergeEnd = NaN }
              }
            }, isNaN(mainState.mergeStart) ? '🔗 Merge' : '❌ Cancel'),

            button({
              class: `btn btn-danger${cardsToMerge.length > 1 ? '' : ' hidden'}`,
              onclick: () => mergeCards(getCardsToMerge())
            }, `Confirm Merge (${cardsToMerge.length})`),

            button({
              class: `btn${item.mergedFrom?.length && cardsToMerge.length <= 1 ? '' : ' hidden'}`,
              onclick: () => unmergeCard(i)
            }, '✂️ Unmerge')
          )
        )
      }).filter(Boolean)
    ),

    div({ class: 'export-container' },
      button(
        {
          class: 'btn-export',
          disabled: enabledCards === 0 || undefined,
          onclick: () => { if (getEnabledSubtitles(mainState.subtitles).length > 0) mainState.view = 'export' }
        },
        enabledCards > 0 ? (chrome.i18n.getMessage('listExportCards', String(enabledCards)) || `Export ${enabledCards} Cards`) : 'No Cards Selected'
      )
    ),

    mainState.showResetModal
      ? div({ class: 'custom-modal-overlay' },
        div({ class: 'custom-modal' },
          h3({}, '⚠️ Confirm Reset'),
          p({}, 'Are you sure you want to restore original subtitles?'),
          div({ class: 'custom-modal-actions' },
            button({ class: 'btn', onclick: () => { mainState.showResetModal = false } }, 'Cancel'),
            button({
              class: 'btn btn-danger',
              onclick: async () => {
                mainState.showResetModal = false
                mainState.originalSubtitles = null
                try { await chrome.storage.local.remove(`savedVideo:${storageId}`) } catch { /* ignore */ }
                chrome.tabs.sendMessage(mainState.activeTabId, { type: 'clearSubtitles', storageId }, () => {
                  ignoreLastError()
                  location.reload()
                })
              }
            }, 'Yes, Reset')
          )
        )
      )
      : '',

    mainState.aiBusy
      ? div({ class: 'custom-modal-overlay' },
        div({ class: 'custom-modal' },
          h3({}, mainState.listeningMode ? '✨ Selecting key sentences…' : '✨ Splitting into sentences…'),
          p({ style: 'margin-bottom: 12px;' }, `${mainState.aiProgress}%`),
          div({ class: 'ai-progress' }, div({ class: 'ai-progress-bar', style: `width: ${mainState.aiProgress}%` })),
          div({ class: 'custom-modal-actions' },
            button({ class: 'btn', onclick: () => aiAbort?.abort() }, 'Cancel')
          )
        )
      )
      : '',

    mainState.showAiSettings && mainState.aiSettings
      ? div({ class: 'custom-modal-overlay' },
        div({ class: 'custom-modal' },
          h3({}, '⚙️ AI settings'),
          div({ class: 'ai-field' }, span({}, 'Server URL (OpenAI-compatible)'),
            input({ id: 'ai-base-url', type: 'text', value: mainState.aiSettings.baseUrl })),
          div({ class: 'ai-field' }, span({}, 'Model'),
            input({ id: 'ai-model', type: 'text', value: mainState.aiSettings.model })),
          div({ class: 'ai-field' }, span({}, 'API key (optional)'),
            input({ id: 'ai-api-key', type: 'password', value: mainState.aiSettings.apiKey })),
          div({ class: 'ai-check' },
            input({ id: 'ai-force', type: 'checkbox', checked: mainState.aiSettings.forceAi || undefined }),
            span({}, 'Always use AI (even when the captions already have punctuation)')
          ),
          div({ class: 'custom-modal-actions' },
            button({ class: 'btn', onclick: () => { mainState.showAiSettings = false } }, 'Cancel'),
            button({ class: 'btn btn-ai', onclick: saveAiSettingsFromForm }, 'Save')
          )
        )
      )
      : '',

    mainState.showCopyAiModal && mainState.copyAiParts
      ? div({ class: 'custom-modal-overlay' },
        div({ class: 'custom-modal' },
          h3({}, mainState.listeningMode ? '🎧 Copy for AI (Selective Listening)' : '📋 Copy for AI'),
          p({}, `${mainState.copyAiParts.length} part(s) ready. Copy each part and paste into Claude or any AI.`),
          mainState.listeningMode
            ? div({ style: 'display: flex; flex-direction: column; gap: 6px; margin-bottom: 6px;' },
              p({ style: 'font-size: 0.78rem; color: #0984e3; margin: 0;' }, `Picks ${mainState.listeningCount} key sentences (${mainState.listeningLevel}): Sentence | Simple English | Expression | Meaning | Arabic`),
              div({ style: 'display: flex; gap: 8px; align-items: center; font-size: 0.78rem;' },
                span({}, 'Count:'),
                select({
                  style: 'padding: 3px 6px; border-radius: 6px; border: 1px solid #ced6e0;',
                  value: mainState.listeningCount,
                  onchange: (e) => { mainState.listeningCount = e.currentTarget.value; chrome.storage?.local?.set({ listeningCount: mainState.listeningCount }); refreshCopyParts() }
                },
                ['10-15', '10-20+', '20-30'].map(v => option({ value: v, selected: mainState.listeningCount === v || undefined }, v))
                ),
                span({}, 'Level:'),
                select({
                  style: 'padding: 3px 6px; border-radius: 6px; border: 1px solid #ced6e0;',
                  value: mainState.listeningLevel,
                  onchange: (e) => { mainState.listeningLevel = e.currentTarget.value; chrome.storage?.local?.set({ listeningLevel: mainState.listeningLevel }); refreshCopyParts() }
                },
                ['A2/B1', 'B1/B2', 'B2/C1'].map(v => option({ value: v, selected: mainState.listeningLevel === v || undefined }, v))
                ),
                input({ id: 'lyrics-mode-check', type: 'checkbox', checked: mainState.lyricsMode || undefined, onchange: (e) => { mainState.lyricsMode = Boolean(e.currentTarget.checked); refreshCopyParts() } }),
                span({}, '🎵 Lyrics')
              )
            )
            : div({ class: 'ai-check' },
              input({
                id: 'copy-explanation-check',
                type: 'checkbox',
                checked: mainState.copyWithExplanation || undefined,
                onchange: (e) => {
                  mainState.copyWithExplanation = Boolean(e.currentTarget.checked)
                  refreshCopyParts()
                }
              }),
              span({}, 'Include short explanation (Sentence | Explanation)')
            ),
          div({ class: 'copy-parts-list' },
            mainState.copyAiParts.map((part) => {
              const isCopied = mainState.copiedParts.includes(part.index)
              return button({
                class: `copy-part-btn${isCopied ? ' copied' : ''}`,
                onclick: () => copyPartToClipboard(part)
              },
              span({}, `Part ${part.index + 1}/${part.total} (${part.startTime} – ${part.endTime}, ${part.wordCount} words)`),
              span({}, isCopied ? '✓ Copied' : '📋 Copy')
              )
            })
          ),
          div({ class: 'custom-modal-actions' },
            button({ class: 'btn', onclick: () => { mainState.showCopyAiModal = false } }, 'Close'),
            button({ class: 'btn btn-ai', onclick: openPasteModal }, '📥 Paste sentences')
          )
        )
      )
      : '',

    mainState.showPasteModal
      ? div({ class: 'custom-modal-overlay' },
        div({ class: 'custom-modal' },
          h3({}, mainState.listeningMode ? '📥 Paste sentences (Listening Mode)' : '📥 Paste sentences'),
          p({}, mainState.listeningMode
            ? 'Paste the 5-field AI response below (Sentence | Simple English | Expression | Meaning | Arabic).'
            : 'Paste the AI response below (supports "Sentence" or "Sentence | Explanation" per line).'),
          textarea({
            id: 'paste-sentences-input',
            class: 'paste-textarea',
            placeholder: 'Paste AI sentences here...'
          }),
          div({ class: 'ai-check' },
            input({ id: 'paste-append-check', type: 'checkbox' }),
            span({}, 'Append to current list (for pasting part by part)')
          ),
          div({ class: 'custom-modal-actions' },
            button({ class: 'btn', onclick: () => { mainState.showPasteModal = false } }, 'Cancel'),
            button({ class: 'btn btn-ai', onclick: applyPastedFromModal }, 'Apply Sentences')
          )
        )
      )
      : ''
  )
}
