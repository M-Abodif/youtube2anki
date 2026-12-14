// @ts-nocheck
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAnki, checkLlm, refreshStatus } from '../src/popup/status.js'

const reply = (ok, status, body) => ({ ok, status, json: async () => { if (body === undefined) throw new Error('not json'); return body } })
const mockFetch = fn => { globalThis.fetch = async (url, opts) => fn(url, opts) }
const down = () => { throw new TypeError('Failed to fetch') }

test('Anki: ok / warn / down', async () => {
  mockFetch(() => reply(true, 200, { result: 6, error: null }))
  assert.equal(await checkAnki(), 'ok')
  mockFetch(() => reply(true, 200, { result: null, error: 'boom' }))
  assert.equal(await checkAnki(), 'warn')
  mockFetch(() => reply(true, 200))
  assert.equal(await checkAnki(), 'warn')
  mockFetch(down)
  assert.equal(await checkAnki(), 'down')
})

test('AI: يفحص /models بالعنوان الافتراضي، و401 = warn، وانقطاع = down', async () => {
  let url
  mockFetch(u => { url = u; return reply(true, 200, { data: [] }) })
  assert.equal(await checkLlm(), 'ok')
  assert.equal(url, 'http://127.0.0.1:31415/v1/models')
  mockFetch(() => reply(false, 401, {}))
  assert.equal(await checkLlm(), 'warn')
  mockFetch(down)
  assert.equal(await checkLlm(), 'down')
})

test('سيرفر لا يردّ: ينتهي بمهلة ويعتبر down', async () => {
  mockFetch((url, opts) => new Promise((resolve, reject) => {
    opts.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  }))
  const started = Date.now()
  assert.equal(await checkAnki(), 'down')
  assert.ok(Date.now() - started < 4000)
})

test('refreshStatus يكتب في الـ state عند التغيّر فقط', async () => {
  let writes = 0
  const target = { status: { anki: null, llm: null } }
  const state = new Proxy(target, { set (t, k, v) { if (k === 'status') writes++; t[k] = v; return true } })
  mockFetch(url => url.includes('8765') ? reply(true, 200, { result: 6, error: null }) : reply(true, 200, {}))
  await refreshStatus(state)
  await refreshStatus(state)
  await refreshStatus(state)
  assert.equal(writes, 1)
  assert.deepEqual(target.status, { anki: 'ok', llm: 'ok' })
})
