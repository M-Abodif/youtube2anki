import { elementFactory } from '../skruv-0.7.7/skruv.js'

const { div, h2, p, img, picture, source, button } = elementFactory
import { css } from '../skruv-0.7.7/utils/css.js'

// @ts-ignore
const style = css`
  img {
    max-width: 100%;
  }
`

export const Instructions = () => div({ class: style },
  h2({}, chrome.i18n.getMessage('instructionsTitle')),
  p({}, chrome.i18n.getMessage('instructionsDescription')),
  // بعد التنقل لفيديو آخر تُغلق لوحة الـ Transcript: افتحها ثم اضغط هنا لإعادة قراءة الجمل
  button({
    style: 'margin: 8px 0; padding: 8px 16px; border: 1px solid #dcdde1; border-radius: 15px; background: #fff; cursor: pointer;',
    onclick: () => location.reload()
  }, '🔄 ' + (chrome.i18n.getMessage('instructionsRefresh') || 'Refresh')),
  picture(
    {},
    source({
      srcset: chrome.runtime.getURL('instructions/openTranscript.avif'),
      type: 'image/avif'
    }),
    source({
      srcset: chrome.runtime.getURL('instructions/openTranscript.webp'),
      type: 'image/webp'
    }),
    img({
      src: chrome.runtime.getURL('instructions/openTranscript.png')
    })
  )
)
