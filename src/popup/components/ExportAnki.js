// @ts-nocheck
import { elementFactory } from '../skruv-0.7.7/skruv.js'
import { state as mainState } from '../state.js'
import { sendNotification, getEnabledSubtitles } from '../utils.js'

const { div, h2, button, p, a, datalist, form, input, option, label, textarea } = elementFactory

const scheme = 'http'
const host = 'localhost'
const port = 8765
const CLASSIC_MODEL_NAME = 'Youtube2AnkiV2'
const LISTENING_MODEL_NAME = 'Youtube2AnkiListening'

const LISTENING_FRONT = `
<div class="listen-card">
  <div class="controls-bar">
    <button type="button" class="action-btn replay-btn" onclick="replaySentence()">↻ Replay (q)</button>
    <button type="button" class="action-btn play-context-btn" onclick="playWithoutEnd()">▶️ Continue (x)</button>
    <button type="button" class="action-btn pause-btn" id="pauseBtn" onclick="togglePause()">⏸️ Pause (z)</button>
    <button type="button" class="action-btn mask-btn" class="action-btn mask-btn is-active" id="maskBtn" onclick="toggleSubMask()">🙈 Mask (w)</button>
    <button type="button" class="action-btn speed-btn" id="speedBtn" onclick="toggleSpeed()">🐢 1x (n)</button>
  </div>
  <div class="video-wrapper">
    <div class="crop-container" id="videoContainer"></div>
    <div id="subMask" class="sub-mask active" aria-hidden="true"></div>
  </div>
</div>
<script>
(function() {
  var exactStart = parseFloat("{{startSeconds}}") || 0;
  var exactEnd = parseFloat("{{endSeconds}}") || 0;
  var videoId = "{{id}}";
  var integerStart = Math.floor(exactStart);
  var integerEnd = Math.ceil(exactEnd) + 1;
  var container = document.getElementById('videoContainer');
  var cleanParams = "&autoplay=1&enablejsapi=1&hl=en&modestbranding=1&controls=0&showinfo=0&rel=0&iv_load_policy=3&cc_load_policy=0";
  var srcWithEnd = "https://www.youtube.com/embed/" + videoId + "?start=" + integerStart + "&end=" + integerEnd + cleanParams;
  var srcWithoutEnd = "https://www.youtube.com/embed/" + videoId + "?start=" + integerStart + cleanParams;
  if (!window._ankiYtPreconnected) {
    window._ankiYtPreconnected = true;
    ['https://www.youtube.com', 'https://i.ytimg.com', 'https://s.ytimg.com'].forEach(function(h) {
      var l = document.createElement('link'); l.rel = 'preconnect'; l.href = h; document.head.appendChild(l);
    });
  }
  var isPaused = false;
  var isPlayingFreely = false;
  var isSlow = false;
  var stopArmed = true;

  function sendCmd(func, args) {
    var player = document.getElementById('ytPlayer');
    if (player && player.contentWindow) {
      player.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args || [] }), '*');
    }
  }

  var ccCleared = false;
  function disableCaptions() {
    sendCmd('unloadModule', ['captions']);
    sendCmd('unloadModule', ['cc']);
    sendCmd('setOption', ['captions', 'track', {}]);
  }

  function syncPos() {
    var h = document.getElementById('ankiYtHost'), s = document.getElementById('videoContainer');
    if (!h || !s || !document.body.contains(s)) return;
    var r = s.getBoundingClientRect();
    if (r.width > 0) { h.style.top = r.top+'px'; h.style.left = r.left+'px'; h.style.width = r.width+'px'; h.style.height = r.height+'px'; }
  }
  function mountPlayer(src) {
    if (!container) return;
    ccCleared = false;
    var h = document.getElementById('ankiYtHost');
    if (!h) {
      h = document.createElement('div'); h.id = 'ankiYtHost';
      h.style.cssText = 'position:fixed;overflow:hidden;border-radius:14px;z-index:1;background:#000;pointer-events:auto;';
      document.body.appendChild(h);
    }
    h.style.display = 'block'; syncPos();
    var iframe = document.getElementById('ytPlayer');
    if (!iframe) {
      h.innerHTML = '<iframe id="ytPlayer" src="' + src + '" allow="autoplay" style="position:absolute;top:-50px;left:0;width:100%;height:calc(100% + 50px);border:none;"></iframe>';
      window._ankiYtVid = videoId;
      document.getElementById('ytPlayer').onload = function() {
        var f = document.getElementById('ytPlayer');
        if (f && f.contentWindow) { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'ytPlayer' }), '*'); disableCaptions(); }
      };
    } else if (window._ankiYtVid === videoId && !isPlayingFreely) {
      sendCmd('seekTo', [exactStart, true]); sendCmd('playVideo', []); disableCaptions();
    } else {
      window._ankiYtVid = videoId;
      sendCmd('loadVideoById', [{ videoId: videoId, startSeconds: exactStart }]); disableCaptions();
    }
  }
  if (container) {
    mountPlayer(srcWithEnd);
    if (window._ankiYtObs) window._ankiYtObs.disconnect();
    window._ankiYtObs = new MutationObserver(function() {
      var s = document.getElementById('videoContainer'), h = document.getElementById('ankiYtHost');
      if (!s || !document.body.contains(s)) { if (h) h.style.display = 'none'; sendCmd('pauseVideo', []); }
      else { if (h) h.style.display = 'block'; syncPos(); }
    });
    window._ankiYtObs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', syncPos); setTimeout(syncPos, 80);
  }

  function updatePauseLabel() {
    var btn = document.getElementById('pauseBtn');
    if (btn) btn.textContent = isPaused ? '▶️ Resume (z)' : '⏸️ Pause (z)';
  }

  window.replaySentence = function() {
    stopArmed = true;
    if (isPlayingFreely) {
      mountPlayer(srcWithEnd);
      isPlayingFreely = false;
    } else {
      sendCmd('seekTo', [exactStart, true]);
      sendCmd('playVideo', []);
      if (isSlow) sendCmd('setPlaybackRate', [0.75]);
    }
    isPaused = false;
    updatePauseLabel();
  };

  window.playWithoutEnd = function() {
    stopArmed = false;
    if (!isPlayingFreely) {
      mountPlayer(srcWithoutEnd);
      isPlayingFreely = true;
    } else {
      sendCmd('seekTo', [exactStart, true]);
      sendCmd('playVideo', []);
      if (isSlow) sendCmd('setPlaybackRate', [0.75]);
    }
    isPaused = false;
    updatePauseLabel();
  };

  window.togglePause = function() {
    var cmd = isPaused ? 'playVideo' : 'pauseVideo';
    sendCmd(cmd, []);
    isPaused = !isPaused;
    updatePauseLabel();
  };

  window.toggleSubMask = function() {
    var mask = document.getElementById('subMask');
    var btn = document.getElementById('maskBtn');
    if (mask) {
      var active = mask.classList.toggle('active');
      if (btn) btn.classList.toggle('is-active', active);
    }
  };

  window.toggleSpeed = function() {
    isSlow = !isSlow;
    sendCmd('setPlaybackRate', [isSlow ? 0.75 : 1]);
    var btn = document.getElementById('speedBtn');
    if (btn) {
      btn.textContent = isSlow ? '🐢 0.75x (n)' : '🐢 1x (n)';
      btn.classList.toggle('is-active', isSlow);
    }
  };

  function handleYtMessage(e) {
    if (!e || !e.data || typeof e.data !== 'string') return;
    if (e.origin && e.origin.indexOf('youtube.com') === -1) return;
    try {
      var data = JSON.parse(e.data);
      if (data.event === 'infoDelivery' && data.info) {
        if (data.info.playerState === 1 && !ccCleared) {
          ccCleared = true;
          disableCaptions();
          setTimeout(disableCaptions, 250);
        }
        if (typeof data.info.currentTime === 'number') {
        if (!isPlayingFreely && !isPaused && stopArmed && exactEnd > exactStart && data.info.currentTime >= exactEnd) {
          stopArmed = false;
          sendCmd('pauseVideo', []);
          isPaused = true;
          updatePauseLabel();
        }
        }
      }
    } catch (_) {}
  }

  window.removeEventListener('message', window.ankiYtMessage);
  window.ankiYtMessage = handleYtMessage;
  window.addEventListener('message', window.ankiYtMessage);

  function handleKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    var k = (e.key || '').toLowerCase();
    if (k === 'q') window.replaySentence();
    else if (k === 'x') window.playWithoutEnd();
    else if (k === 'z') window.togglePause();
    else if (k === 'w') window.toggleSubMask();
    else if (k === 'n') window.toggleSpeed();
    else if (k === 'h') {
      var box = document.getElementById('arabicBox');
      if (box) box.open = !box.open;
    }
  }
  document.removeEventListener('keydown', window.ankiListenKeys);
  window.ankiListenKeys = handleKeyDown;
  document.addEventListener('keydown', window.ankiListenKeys);
})();
</script>
`.trim()

const LISTENING_BACK = `
{{FrontSide}}
<hr id="answer">
<div class="listen-back">
  <div id="backSentence" class="sentence-text">{{text}}</div>

  {{#SimpleEnglish}}
  <div class="info-group">
    <div class="section-label label-blue">💡 Simple English meaning</div>
    <div class="meaning-text">{{SimpleEnglish}}</div>
  </div>
  {{/SimpleEnglish}}

  {{#Expression}}
  <div class="info-group">
    <div class="section-label label-purple">✨ Useful expression</div>
    <div id="backExpr" class="expr-pill">{{Expression}}</div>
    {{#ExpressionMeaning}}
    <div class="expr-meaning">{{ExpressionMeaning}}</div>
    {{/ExpressionMeaning}}
  </div>
  {{/Expression}}

  {{#Arabic}}
  <details id="arabicBox" class="arabic-box">
    <summary><span>🌐 Arabic translation</span> <kbd>h</kbd></summary>
    <div class="arabic-text">{{Arabic}}</div>
  </details>
  {{/Arabic}}

  <div class="time-badge">⏱️ {{time}} - {{nextTime}}</div>
</div>
<script>
(function() {
  var m = document.getElementById('subMask'), b = document.getElementById('maskBtn');
  if (m) m.classList.remove('active');
  if (b) b.classList.remove('is-active');
  var sentEl = document.getElementById('backSentence');
  var exprEl = document.getElementById('backExpr');
  if (!sentEl || !exprEl) return;
  var raw = (exprEl.textContent || '').trim();
  if (!raw) return;
  var parts = raw.split(/\\s*\\/\\s*/).map(function(s) { return s.trim(); }).filter(function(s) { return s.length >= 3; });
  if (!parts.length) return;
  parts.sort(function(a, b) { return b.length - a.length; });
  var escaped = parts.map(function(p) { return p.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&'); });
  var re = new RegExp('(' + escaped.join('|') + ')', 'gi');
  var text = sentEl.textContent || '';
  var segs = text.split(re);
  if (segs.length <= 1) return;
  sentEl.textContent = '';
  for (var i = 0; i < segs.length; i++) {
    if (!segs[i]) continue;
    if (i % 2 === 1) {
      var mark = document.createElement('mark');
      mark.className = 'expr-inline';
      mark.textContent = segs[i];
      sentEl.appendChild(mark);
    } else {
      sentEl.appendChild(document.createTextNode(segs[i]));
    }
  }
})();
</script>
`.trim()

const LISTENING_CSS = `
.card {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background-color: #070b18;
  color: #dfe5ff;
  text-align: center;
  padding: 10px 12px 18px;
  line-height: 1.5;
}
.listen-card,
.listen-back {
  --w: 660px;
  max-width: var(--w);
  margin: 0 auto;
  padding: 0 10px;
  box-sizing: border-box;
}
.controls-bar {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 7px;
  margin-bottom: 10px;
}
.action-btn {
  --c: 207, 216, 255;
  min-width: 0;
  padding: 8px 4px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  color: #f2f5ff;
  background:
    linear-gradient(rgba(var(--c), 0.14), rgba(var(--c), 0.14)),
    rgba(8, 12, 28, 0.55);
  border: 1px solid rgba(var(--c), 0.45);
  border-radius: 999px;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  cursor: pointer;
  transition: box-shadow 0.2s ease, transform 0.15s ease, border-color 0.2s ease;
}
.action-btn:hover {
  border-color: rgba(var(--c), 0.85);
  box-shadow: 0 0 14px rgba(var(--c), 0.45);
  transform: translateY(-1px);
}
.action-btn:active {
  transform: scale(0.97);
}
.action-btn.is-active {
  border-color: rgba(var(--c), 0.95);
  box-shadow: 0 0 14px rgba(var(--c), 0.55);
}
.replay-btn       { --c: 111, 160, 255; }
.play-context-btn { --c: 70, 214, 170; }
.pause-btn        { --c: 255, 120, 140; }
.mask-btn         { --c: 255, 214, 102; }
.speed-btn        { --c: 196, 167, 255; }
@media (max-width: 560px) {
  .controls-bar { grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); }
}
.video-wrapper {
  position: relative;
  width: 100%;
  padding-top: 56.25%;
  margin: 8px 0;
  overflow: hidden;
  background-color: transparent;
  z-index: 2;
  pointer-events: none;
  border: 1px solid rgba(180, 195, 255, 0.25);
  border-radius: 14px;
  box-shadow:
    0 8px 28px rgba(0, 0, 0, 0.6),
    0 0 36px rgba(111, 140, 255, 0.18);
}
.crop-container {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: none;
}
.crop-container iframe {
  position: absolute;
  top: -50px;
  left: 0;
  width: 100%;
  height: calc(100% + 50px);
  border: none;
  pointer-events: auto;
}
.sub-mask {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 28%;
  background: rgba(7, 11, 24, 0.72);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, black 30%, black 100%);
  mask-image: linear-gradient(to bottom, transparent 0%, black 30%, black 100%);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.2s ease;
  z-index: 5;
}
.sub-mask.active {
  opacity: 1;
}
hr#answer {
  border: none;
  height: 1px;
  max-width: 660px;
  margin: 12px auto;
  background: linear-gradient(90deg, transparent, rgba(207, 216, 255, 0.55), transparent);
}
.listen-back {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.sentence-text {
  margin: 2px 0;
  font-size: 1.24rem;
  font-weight: 600;
  line-height: 1.42;
  color: #ffe9a8;
  text-shadow: 0 0 14px rgba(255, 214, 102, 0.45), 0 2px 10px rgba(0, 0, 0, 0.9);
}
.expr-inline {
  background: rgba(111, 160, 255, 0.22);
  color: #9ec5ff;
  border-bottom: 1px solid rgba(111, 160, 255, 0.65);
  border-radius: 4px;
  padding: 0 4px;
}
.info-group {
  padding: 0 6px;
}
.section-label {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #b7c3e6;
  margin-bottom: 3px;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
}
.label-blue   { color: #8cb4ff; }
.label-purple { color: #d4b8ff; }
.meaning-text {
  font-size: 0.96rem;
  color: #e9edff;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.9);
}
.expr-pill {
  display: inline-block;
  background: rgba(111, 160, 255, 0.14);
  border: 1px solid rgba(111, 160, 255, 0.45);
  color: #eef3ff;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 0.92rem;
  font-weight: 600;
  margin: 1px 0 4px;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.expr-meaning {
  font-size: 0.92rem;
  color: #cfd8ff;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.9);
}
.arabic-box {
  margin: 0 auto;
  padding: 6px 12px;
  max-width: 540px;
  background: rgba(8, 12, 28, 0.45);
  border: 1px solid rgba(207, 216, 255, 0.22);
  border-radius: 12px;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.arabic-box summary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  font-size: 0.84rem;
  font-weight: 600;
  color: #dfe5ff;
  list-style: none;
}
.arabic-box summary::-webkit-details-marker {
  display: none;
}
.arabic-box summary kbd {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 5px;
  padding: 1px 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.72rem;
  color: #ffe9a8;
}
.arabic-text {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(207, 216, 255, 0.16);
  font-size: 1rem;
  color: #f2f5ff;
  direction: rtl;
  line-height: 1.6;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
}
.time-badge {
  display: inline-block;
  font-size: 0.8em;
  letter-spacing: 0.03em;
  color: #ffe9a8;
  text-shadow: 0 0 10px rgba(255, 214, 102, 0.40), 0 1px 6px rgba(0, 0, 0, 0.85);
}
`.trim()

const getActiveModelName = () =>
  mainState.listeningMode ? LISTENING_MODEL_NAME : CLASSIC_MODEL_NAME

const getListeningTags = () => {
  const level = String(mainState.listeningLevel || 'B1/B2').replace(/[^a-zA-Z0-9]+/g, '-')
  return mainState.lyricsMode ? ['listening', 'lyrics', 'song', `listening::${level}`] : ['listening', `listening::${level}`]
}

const getNote = (subtitle, deck, model, explanation) => {
  if (model === LISTENING_MODEL_NAME) {
    return {
      deckName: deck,
      modelName: model,
      fields: {
        text: subtitle.text,
        SimpleEnglish: subtitle.simpleEnglish || subtitle.explanation || explanation || '',
        Expression: subtitle.expression || '',
        ExpressionMeaning: subtitle.expressionMeaning || '',
        Arabic: subtitle.arabic || '',
        time: subtitle.time,
        nextTime: subtitle.nextTime || '',
        prevText: subtitle.prevText || '',
        nextText: subtitle.nextText || '',
        id: subtitle.id,
        startSeconds: (subtitle.startSeconds && subtitle.startSeconds.toString()) || '',
        endSeconds: (subtitle.endSeconds && subtitle.endSeconds.toString()) || '',
        title: subtitle.title,
        hash: subtitle.hash
      },
      tags: getListeningTags(),
      options: { allowDuplicate: false }
    }
  }

  return {
    deckName: deck,
    modelName: model,
    fields: {
      text: subtitle.text,
      time: subtitle.time,
      nextTime: subtitle.nextTime || '',
      prevText: subtitle.prevText || '',
      nextText: subtitle.nextText || '',
      id: subtitle.id,
      startSeconds: (subtitle.startSeconds && subtitle.startSeconds.toString()) || '',
      endSeconds: (subtitle.endSeconds && subtitle.endSeconds.toString()) || '',
      title: subtitle.title,
      hash: subtitle.hash,
      Explanation: subtitle.explanation || explanation || ''
    },
    tags: [],
    options: { allowDuplicate: false }
  }
}

const initDecks = async (title) => {
  try {
    const { result: decks } = await (await fetch(`${scheme}://${host}:${port}`,
      {
        method: 'POST',
        body: JSON.stringify({ action: 'deckNames', version: 6 })
      }
    )).json()

    if (!decks.includes(title)) { decks.push(title) }
    mainState.deckNames = decks.filter(Boolean)
  } catch (error) {
    console.warn(error)
    mainState.error = { message: chrome.i18n.getMessage('exportSendToAnkiError') || 'Cannot connect to Anki. Make sure Anki application is open.' }
  }
}

const createDeck = async (deckName) => {
  const createDeckResponse = await fetch(`${scheme}://${host}:${port}`,
    {
      method: 'POST',
      body: JSON.stringify({ action: 'createDeck', version: 6, params: { deck: deckName } })
    }
  )
  const { error } = await createDeckResponse.json()
  if (error) throw new Error(error)
}

const createModel = async (modelName) => {
  const params = modelName === LISTENING_MODEL_NAME
    ? {
        modelName: LISTENING_MODEL_NAME,
        inOrderFields: ['text', 'SimpleEnglish', 'Expression', 'ExpressionMeaning', 'Arabic', 'time', 'nextTime', 'prevText', 'nextText', 'id', 'startSeconds', 'endSeconds', 'title', 'hash'],
        css: LISTENING_CSS,
        cardTemplates: [{ Name: 'Listening Card', Front: LISTENING_FRONT, Back: LISTENING_BACK }]
      }
    : {
        modelName: CLASSIC_MODEL_NAME,
        inOrderFields: ['text', 'time', 'nextTime', 'prevText', 'nextText', 'id', 'startSeconds', 'endSeconds', 'title', 'hash', 'Explanation'],
        css: '.card { font-family: sans-serif; font-size: 20px; text-align: center; color: black; background-color: #e9e9e9; } span { font-size: 0.9rem; color: #3c3c3c; }',
        cardTemplates: [
          {
            Front: '{{title}}<br><span>{{prevText}}</span><br>{{text}}<br><iframe width="560" height="315" src="https://www.youtube.com/embed/{{id}}?start={{startSeconds}}&end={{endSeconds}}&autoplay=1" frameborder=0 autoplay=1></iframe><br><span>{{time}} - {{nextTime}}</span><br><span>{{nextText}}</span>',
            Back: '{{FrontSide}}<hr id=answer>{{Explanation}}'
          }
        ]
      }

  const createModelResponse = await fetch(`${scheme}://${host}:${port}`,
    {
      method: 'POST',
      body: JSON.stringify({ action: 'createModel', version: 6, params })
    }
  )
  const { error: createModelError } = await createModelResponse.json()
  if (createModelError) throw new Error(createModelError)
}

const syncListeningModel = async () => {
  await fetch(`${scheme}://${host}:${port}`, {
    method: 'POST',
    body: JSON.stringify({
      action: 'updateModelTemplates',
      version: 6,
      params: {
        model: {
          name: LISTENING_MODEL_NAME,
          templates: {
            'Listening Card': {
              Front: LISTENING_FRONT,
              Back: LISTENING_BACK
            }
          }
        }
      }
    })
  })
  await fetch(`${scheme}://${host}:${port}`, {
    method: 'POST',
    body: JSON.stringify({
      action: 'updateModelStyling',
      version: 6,
      params: {
        model: {
          name: LISTENING_MODEL_NAME,
          css: LISTENING_CSS
        }
      }
    })
  })
}

const ensureModel = async (modelName) => {
  const modelNamesResponse = await fetch(`${scheme}://${host}:${port}`,
    {
      method: 'POST',
      body: JSON.stringify({ action: 'modelNames', version: 6 })
    }
  )
  const { result: modelNames, error: modelNamesError } = await modelNamesResponse.json()
  if (modelNamesError) throw new Error(modelNamesError)
  if (modelNames.includes(modelName)) {
    if (modelName === LISTENING_MODEL_NAME) {
      await syncListeningModel()
    }
    return
  }
  await createModel(modelName)
}

const ensureExplanationField = async (modelName) => {
  if (modelName !== CLASSIC_MODEL_NAME) return
  const fieldNamesResponse = await fetch(`${scheme}://${host}:${port}`,
    {
      method: 'POST',
      body: JSON.stringify({ action: 'modelFieldNames', version: 6, params: { modelName } })
    }
  )
  const { result: fieldNames, error: fieldNamesError } = await fieldNamesResponse.json()
  if (fieldNamesError) throw new Error(fieldNamesError)
  if (fieldNames.includes('Explanation')) return

  const addFieldResponse = await fetch(`${scheme}://${host}:${port}`,
    {
      method: 'POST',
      body: JSON.stringify({ action: 'modelFieldAdd', version: 6, params: { modelName, fieldName: 'Explanation' } })
    }
  )
  const { error: addFieldError } = await addFieldResponse.json()
  if (addFieldError) throw new Error(addFieldError)
}

const openAddCardsWindows = async (subtitles, deckName, modelName, explanation) => {
  const notes = subtitles.map(subtitle => getNote(subtitle, deckName, modelName, explanation))

  const addNotesResponse = await fetch(`${scheme}://${host}:${port}`,
    {
      method: 'POST',
      body: JSON.stringify({ action: 'addNotes', version: 6, params: { notes } })
    }
  )

  const response = await addNotesResponse.json()

  if (response.error) {
    throw new Error(response.error)
  }

  return response.result
}

export const ExportAnki = () => div(
  {
    style: 'display: flex; flex-direction: column; gap: 15px;',
    skruvAfterCreate: async () => { await initDecks(mainState.title) }
  },
  h2({ style: 'margin:0; font-size:1.1rem; color:#353b48;' },
    mainState.listeningMode ? 'Send to Anki (🎧 Listening Mode)' : (chrome.i18n.getMessage('exportSendToAnkiTitle') || 'Send to Anki')
  ),
  p({ style: 'margin:0; font-size:0.9rem; color:#718093; line-height:1.4;' },
    chrome.i18n.getMessage('exportSendToAnkiDescription1') || 'Use ',
    a({ href: 'https://ankiweb.net/shared/info/2055492159', target: '_blank', style: 'color:#ff4757; text-decoration:none;' }, 'Anki Connect'),
    chrome.i18n.getMessage('exportSendToAnkiDescription2') || ' to add cards directly to a deck.',
    mainState.listeningMode ? ` (Note Type: ${LISTENING_MODEL_NAME})` : ''
  ),

  !!mainState.error?.message && p({ style: 'color:#ff4757; font-weight:bold; font-size:0.9rem;' }, mainState.error.message),
  !!mainState.error?.message && button({
    style: 'padding:8px; border:1px solid #ced6e0; border-radius:6px; background:#fff; cursor:pointer;',
    onclick: async () => { mainState.error = {}; await initDecks(mainState.title) }
  }, chrome.i18n.getMessage('exportSendToAnkiReconnect') || 'Reconnect'),

  !!mainState.deckNames &&
  form(
    {
      style: 'display: flex; flex-direction: column; gap: 10px;',
      onsubmit: async (e) => {
        e.preventDefault()
        const formData = new FormData(e.target)
        const deckName = formData.get('deckName')
        const explanation = document.getElementById('userExplanation')?.value ?? ''
        const modelName = getActiveModelName()

        const submitBtn = document.getElementById('anki-submit-btn')
        if (submitBtn) {
          submitBtn.innerText = 'Sending...'
          submitBtn.disabled = true
          submitBtn.style.backgroundColor = '#a4b0be'
        }

        try {
          const subtitles = getEnabledSubtitles(mainState.subtitles)

          if (subtitles.length === 0) {
            throw new Error('No cards selected!')
          }

          await createDeck(deckName)
          await ensureModel(modelName)
          await ensureExplanationField(modelName)

          const result = await openAddCardsWindows(subtitles, deckName, modelName, explanation)

          const addedCount = result ? result.filter(id => id !== null).length : 0
          const duplicateCount = subtitles.length - addedCount

          let successMessage = addedCount > 0
            ? `${addedCount} new cards sent to Anki successfully.`
            : 'Operation finished.'

          if (duplicateCount > 0) {
            successMessage += ` (${duplicateCount} duplicate cards were skipped).`
          }

          sendNotification('Success', successMessage, () => { mainState.view = 'list' })
          mainState.view = 'list'
        } catch (error) {
          console.error(error)
          sendNotification('Error', error.message)
        } finally {
          if (submitBtn) {
            submitBtn.innerText = chrome.i18n.getMessage('exportSendToAnkiSend') || 'Send'
            submitBtn.disabled = false
            submitBtn.style.backgroundColor = '#2ed573'
          }
        }
      }
    },
    label({ for: 'deckName', style: 'font-size:0.85rem; font-weight:bold; color:#353b48;' }, chrome.i18n.getMessage('exportSendToAnkiDeckName') || 'Deck name'),
    input({
      id: 'deckName',
      name: 'deckName',
      type: 'text',
      required: true,
      list: 'deckList',
      value: mainState.title,
      style: 'padding:10px; border-radius:6px; border:1px solid #ced6e0; width:100%; box-sizing:border-box; outline:none;'
    }),
    datalist({ id: 'deckList' }, mainState.deckNames.map(name => option({ value: name }, name))),

    !mainState.listeningMode && textarea({
      id: 'userExplanation',
      name: 'userExplanation',
      placeholder: 'Default explanation for cards without a custom note...',
      rows: '3',
      style: 'padding:10px; border-radius:6px; border:1px solid #ced6e0; width:100%; box-sizing:border-box; outline:none; resize:vertical; font-family:inherit;'
    }),

    button({
      id: 'anki-submit-btn',
      type: 'submit',
      style: 'padding:10px; border-radius:6px; border:none; background-color:#2ed573; color:white; font-weight:bold; cursor:pointer; margin-top:5px; transition: background-color 0.2s;'
    }, chrome.i18n.getMessage('exportSendToAnkiSend') || 'Send')
  )
)
