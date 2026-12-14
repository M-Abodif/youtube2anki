// @ts-nocheck
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDebouncedStore } from '../src/popup/debouncedStore.js'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const setup = () => {
  const sent = []
  const store = createDebouncedStore((id, storageId, subtitles) => sent.push({ id, storageId, subtitles }), 40)
  return { sent, store }
}

test('نفس المحتوى مرات كثيرة = إرسال واحد', async () => {
  const { sent, store } = setup()
  const subs = [{ text: 'a' }, { text: 'b' }]
  for (let i = 0; i < 10; i++) store.schedule(1, 'k', subs)
  await sleep(90)
  assert.equal(sent.length, 1)
  store.schedule(1, 'k', subs)
  await sleep(90)
  assert.equal(sent.length, 1, 'لم يتغيّر شيء بعد الإرسال')
})

test('تعديلان سريعان = إرسال واحد بآخر نسخة', async () => {
  const { sent, store } = setup()
  const subs = [{ text: 'a' }, { text: 'b' }]
  store.schedule(1, 'k', subs)
  await sleep(90)
  subs[0].text = 'changed'
  store.schedule(1, 'k', subs)
  subs[1].text = 'changed too'
  store.schedule(1, 'k', subs)
  await sleep(90)
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1].subtitles.map(s => s.text), ['changed', 'changed too'])
})

test('flush يرسل فورًا', () => {
  const { sent, store } = setup()
  store.schedule(7, 'k', [{ text: 'x' }])
  store.flush()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, 7)
  assert.equal(sent[0].storageId, 'k')
})

test('قائمة فارغة أو بلا tab id أو بلا storageId: يُتجاهل', async () => {
  const { sent, store } = setup()
  store.schedule(1, 'k', [])
  store.schedule(NaN, 'k', [{ text: 'x' }])
  store.schedule(1, '', [{ text: 'x' }])
  store.schedule(1, 'k', undefined)
  await sleep(90)
  assert.equal(sent.length, 0)
})

test('يعمل مع كائن له values() مثل مصفوفة الـ state', async () => {
  const { sent, store } = setup()
  const fakeStateArray = { values: () => [{ text: 'p' }, { text: 'q' }][Symbol.iterator]() }
  store.schedule(1, 'k', fakeStateArray)
  store.flush()
  assert.deepEqual(sent[0].subtitles, [{ text: 'p' }, { text: 'q' }])
})
