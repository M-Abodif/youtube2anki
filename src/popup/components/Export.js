// @ts-nocheck
import { elementFactory } from '../skruv-0.7.7/skruv.js'
import { state as mainState } from '../state.js'
import { ExportAnki } from './ExportAnki.js'
import { getEnabledSubtitles, toPlainSubtitles } from '../utils.js'
import { css } from '../skruv-0.7.7/utils/css.js'

const { div, h2, button, p } = elementFactory

const ignoreLastError = () => chrome.runtime.lastError

const styling = css`
  :scope {
    display: flex;
    flex-direction: column;
    height: calc(100vh - 30px);
    width: 100%;
    background-color: var(--main-bg-color);
    color: var(--text-color);
    overflow-x: hidden;
    overflow-y: auto;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    box-sizing: border-box;
  }

  .header-back {
    position: sticky;
    top: 0;
    background-color: var(--surface-color);
    padding: 15px;
    border-bottom: 1px solid var(--border-color);
    z-index: 10;
    display: flex;
    justify-content: flex-start;
  }

  .btn {
    background-color: transparent;
    border: 1px solid var(--border-color);
    color: var(--text-color);
    padding: 8px 16px;
    border-radius: 15px;
    font-size: 0.9rem;
    cursor: pointer;
    transition: all 0.2s;
    font-weight: 500;
  }

  .btn:hover { background-color: var(--surface-hover-color); }

  .content-area {
    padding: 20px 15px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .card {
    background-color: var(--surface-color);
    padding: 20px;
    border-radius: 12px;
    border: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 15px;
  }

  h2 { margin: 0; font-size: 1.2rem; color: #ff4757; }
  p { margin: 0; font-size: 0.95rem; line-height: 1.5; color: var(--p-color); }

  .btn-download {
    background-color: #ff4757;
    color: #ffffff;
    font-weight: bold;
    border: none;
    align-self: flex-start;
    border-radius: 8px;
  }

  .btn-download:hover { background-color: #ff6b81; }
`

export const Export = () => div(
  { class: styling },
  div({ class: 'header-back' },
    button({
      class: 'btn',
      onclick: () => { mainState.view = 'list' }
    }, '← ' + (chrome.i18n.getMessage('exportEditCards') || 'Back to List'))
  ),
  div({ class: 'content-area' },
    ExportAnki(),
    div({ class: 'card' },
      h2({}, chrome.i18n.getMessage('exportExportTitle') || 'Export as Text File'),
      p({}, chrome.i18n.getMessage('exportExportDescription') || 'Download a plain text file containing all selected cards.'),
      button({
        class: 'btn btn-download',
        onclick: () => {
          chrome.tabs.sendMessage(mainState.activeTabId, {
            type: 'download',
            title: mainState.title,
            subtitles: toPlainSubtitles(getEnabledSubtitles(mainState.subtitles))
          }, ignoreLastError)
        }
      }, chrome.i18n.getMessage('exportExportDownload') || 'Download File')
    )
  )
)
