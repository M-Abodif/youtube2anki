// @ts-nocheck
import { elementFactory, render as renderNode } from './skruv-0.7.7/skruv.js'
import { cssTextGenerator } from './skruv-0.7.7/utils/css.js'
import { state as mainState } from './state.js'
import { About } from './components/About.js'
import { Export } from './components/Export.js'
import { List } from './components/List.js'
import { Instructions } from './components/Instructions.js'
import { Loading } from './components/Loading.js'
import { getId } from './utils.js'
import { autoMergeByPunctuation } from './autoMerge.js'
import { createDebouncedStore } from './debouncedStore.js'
import { startStatusPolling } from './status.js'

const { body } = elementFactory

const ignoreLastError = () => chrome.runtime.lastError

const store = createDebouncedStore((id, storageId, subtitles) => {
  chrome.tabs.sendMessage(id, { type: 'storeSubtitles', storageId, subtitles }, ignoreLastError)
})
window.addEventListener('pagehide', store.flush)

/**
 * @param {chrome.tabs.Tab} tab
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
            skruvAfterCreate: () => {
              mainState.title = title

              if (id) {
                mainState.activeTabId = id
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
