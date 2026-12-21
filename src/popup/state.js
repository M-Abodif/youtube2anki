import { createState } from './skruv-0.7.7/utils/state.js'

/** @type {State} */
export const state = createState({
  view: 'loading',
  title: '',
  subtitles: [],
  originalSubtitles: null,
  deckNames: null,
  error: null,
  activeTabId: NaN,
  mergeStart: NaN,
  mergeEnd: NaN,
  showResetModal: false,
  aiBusy: false,
  aiProgress: 0,
  showAiSettings: false,
  aiSettings: null,
  showCopyAiModal: false,
  copyAiParts: null,
  copiedParts: [],
  showPasteModal: false,
  searchQuery: '',
  showSelectedOnly: false,
  editingNoteIndex: -1,
  listeningMode: false,
  listeningCount: '10-20+',
  listeningLevel: 'B1/B2',
  liveSync: false,
  lyricsMode: false,
  status: { anki: null, llm: null }
})

/**
- @typedef {Object} CopyAiPart
- @prop {number} index
- @prop {number} total
- @prop {number} wordCount
- @prop {string} startTime
- @prop {string} endTime
- @prop {string} textToCopy
 */

/**
- @typedef {Object} State
- @prop {string} view
- @prop {number} activeTabId - tab to get and send information
- @prop {string} title - used for the deck name
- @prop {Subtitle[]} subtitles
- @prop {Subtitle[] | null} originalSubtitles
- @prop {string[] | null} deckNames
- @prop {{message?: string} | null} error
- @prop {number} mergeStart
- @prop {number} mergeEnd
- @prop {boolean} showResetModal
- @prop {boolean} aiBusy - AI sentence splitting in progress
- @prop {number} aiProgress - 0 to 100
- @prop {boolean} showAiSettings
- @prop {{baseUrl: string, model: string, apiKey: string} | null} aiSettings
- @prop {boolean} showCopyAiModal
- @prop {CopyAiPart[] | null} copyAiParts
- @prop {number[]} copiedParts
- @prop {boolean} showPasteModal
- @prop {string} searchQuery
- @prop {boolean} showSelectedOnly
- @prop {number} editingNoteIndex
- @prop {boolean} listeningMode
- @prop {string} listeningCount
- @prop {string} listeningLevel
- @prop {boolean} liveSync
- @prop {boolean} lyricsMode
- @prop {{anki: string | null, llm: string | null}} status - footer indicators: 'ok' | 'warn' | 'down'
 */

/**
- @typedef {import('../interfaces').Subtitle} Subtitle
 */
