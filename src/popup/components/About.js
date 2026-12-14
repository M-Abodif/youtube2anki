// @ts-nocheck
import { elementFactory } from '../skruv-0.7.7/skruv.js'
import { css } from '../skruv-0.7.7/utils/css.js'
import { state as mainState } from '../state.js'
import { refreshStatus } from '../status.js'
const { div, span } = elementFactory

// @ts-ignore
const style = css`
  :scope {
    display: flex;
    justify-content: space-around;
    align-items: center;
    margin: 0;
    padding: .4rem 0;
    font-size: .75rem;
    color: var(--p-color);
    background-color: var(--surface-color);
    border-top: 1px solid var(--border-color);
  }

  .statusItem {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    user-select: none;
  }

  .statusDot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }
`

const COLORS = { ok: '#2ed573', warn: '#ffa502', down: '#ff4757' }

const item = (label, status, titles) =>
  span({
    class: 'statusItem',
    title: `${titles[status] ?? 'Checking...'} (click to re-check)`,
    onclick: () => refreshStatus(mainState)
  }, [
    span({ class: 'statusDot', style: `background-color: ${COLORS[status] ?? '#ced6e0'}` }),
    label
  ])

const getSplitMode = (subtitles) => {
  if (!subtitles?.length) return null
  if (subtitles.some(s => s.aiSplit === 'paste')) {
    return { label: 'AI Paste', color: '#5f27cd', title: 'Sentences matched from pasted AI output' }
  }
  if (subtitles.some(s => s.aiSplit)) {
    return { label: 'FreeLLM', color: '#0984e3', title: 'Sentences split using FreeLLMAPI' }
  }
  return { label: 'Normal', color: '#718093', title: 'Original YouTube transcript / Auto-merge' }
}

const modeItem = (mode) =>
  span({
    class: 'statusItem',
    style: 'cursor: default;',
    title: mode.title
  }, [
    span({ class: 'statusDot', style: `background-color: ${mode.color}` }),
    mode.label
  ])

export const About = () => {
  const mode = getSplitMode(mainState.subtitles)
  return div({ class: style }, [
    item('Anki', mainState.status?.anki, {
      ok: 'AnkiConnect is reachable',
      warn: 'AnkiConnect answered, but not as expected',
      down: 'Cannot reach AnkiConnect. Is Anki open?'
    }),
    item('AI', mainState.status?.llm, {
      ok: 'The AI server is reachable',
      warn: 'The server answered but rejected the request. Check the URL / API key in the settings (gear button)',
      down: 'Cannot reach the AI server. Is FreeLLMAPI running?'
    }),
    mode ? modeItem(mode) : ''
  ].filter(Boolean))
}
