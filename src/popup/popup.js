// @ts-nocheck
import { elementFactory, render as renderNode } from './skruv-0.7.7/skruv.js'
import { cssTextGenerator } from './skruv-0.7.7/utils/css.js'
import { state as mainState } from './state.js'
import { About } from './components/About.js'
import { Export } from './components/Export.js'
import { List } from './components/List.js'
import { Instructions } from './components/Instructions.js'
import { Loading } from './components/Loading.js'
import { getId, toPlainSubtitles } from './utils.js'
import { autoMergeByPunctuation } from './autoMerge.js'
import { createDebouncedStore } from './debouncedStore.js'
import { startStatusPolling } from './status.js'

const { body } = elementFactory

const SAVED_VIDEO_PREFIX = 'savedVideo:'
const MAX_SAVED_VIDEOS = 80

const ignoreLastError = () => chrome.runtime.lastError

const saveVideoToStorage = async (storageId, subtitles, originalSubtitles) => {
  if (!storageId || !subtitles?.length || !chrome.storage?.local) return
  try {
    const key = `${SAVED_VIDEO_PREFIX}${storageId}`
    await chrome.storage.local.set({
      [key]: {
        t: Date.now(),
        subtitles: toPlainSubtitles(subtitles),
        originalSubtitles: originalSubtitles?.length ? toPlainSubtitles(originalSubtitles) : null
      }
    })
    const all = await chrome.storage.local.get(null)
    const videoEntries = Object.entries(all)
      .filter(([k]) => k.startsWith(SAVED_VIDEO_PREFIX))
      .sort((a, b) => (b[1]?.t || 0) - (a[1]?.t || 0))
    if (videoEntries.length > MAX_SAVED_VIDEOS) {
      await chrome.storage.local.remove(videoEntries.slice(MAX_SAVED_VIDEOS).map(([k]) => k))
    }
  } catch { /* ignore storage quota errors */ }
}

const loadVideoFromStorage = async (storageId) => {
  if (!storageId || !chrome.storage?.local) return null
  try {
    const key = `${SAVED_VIDEO_PREFIX}${storageId}`
    const data = await chrome.storage.local.get(key)
    const saved = data?.[key]
    return saved?.subtitles?.length ? saved : null
  } catch {
    return null
  }
}

const store = createDebouncedStore((id, storageId, subtitles) => {
  chrome.tabs.sendMessage(id, { type: 'storeSubtitles', storageId, subtitles }, ignoreLastError)
  saveVideoToStorage(storageId, subtitles, mainState.originalSubtitles)
})
window.addEventListener('pagehide', store.flush)

/**
- @param {chrome.tabs.Tab} tab
 */
const getTabInfo = (tab) => {
  const { id, url, title } = tab

  const youTubeId = getId(String(url))
  const storageId = `youTube2AnkiSubtitles-${youTubeId}`
  const formattedTitle = String(title).replace('- YouTube', '').replace(/^\(\d+\)\s*/, '').trim() || 'Untitled'
  return { id, title: formattedTitle, storageId }
}

const injectStyles = async () => {
  const styleNode = document.head.appendChild(document.createElement('style'))
  for await (const cssText of cssTextGenerator()) {
    styleNode.textContent = cssText
  }
}

document.addEventListener('DOMContentLoaded', () => {
  (async () => {
    injectStyles()
    startStatusPolling(mainState)

    // @ts-expect-error Skruv initialization
    for await (const stateItem of mainState) {
      chrome.tabs.query({ currentWindow: true, active: true }, (tabs) => {
        if (!tabs?.[0]) return
        const { id, storageId, title } = getTabInfo(tabs[0])

        store.schedule(id, storageId, stateItem?.subtitles)

        renderNode(
          body({
            skruvAfterCreate: async () => {
              mainState.title = title

              if (id) {
                mainState.activeTabId = id
                const saved = await loadVideoFromStorage(storageId)
                if (saved) {
                  mainState.subtitles = saved.subtitles
                  mainState.originalSubtitles = saved.originalSubtitles || null
                  mainState.view = 'list'
                  return
                }

                chrome.tabs.sendMessage(id, { type: 'getSubtitles', title, storageId }, (response) => {
                  ignoreLastError()
                  const { subtitles, fromStorage } = response || {}

                  if (subtitles?.length) {
                    mainState.subtitles = fromStorage ? subtitles : autoMergeByPunctuation(subtitles)
                    mainState.view = 'list'
                  } else {
                    mainState.view = 'instructions'
                  }
                })
              }
            }
          },
          [
            mainState.view === 'loading' && Loading(),
            mainState.view === 'list' && List(storageId),
            mainState.view === 'export' && Export(),
            mainState.view === 'instructions' && Instructions(),
            About()
          ].filter(Boolean)
          ),
          // @ts-expect-error Skruv ships its own DOM typings
          document.body
        )
      })
    }
  })()
})
