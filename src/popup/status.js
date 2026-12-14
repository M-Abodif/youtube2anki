// @ts-nocheck
// مؤشرات الحالة في الفوتر: هل AnkiConnect وسيرفر الـ AI (FreeLLMAPI) متصلان؟
// القيم: 'ok' (يعمل) | 'warn' (السيرفر يردّ لكن الرد غير سليم: مفتاح/عنوان خاطئ) | 'down' (لا يوجد اتصال)

import { getAiSettings } from './aiSplit.js'

const ANKI_URL = 'http://localhost:8765'

const request = async (url, init = {}, timeoutMs = 2500) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export const checkAnki = async () => {
  let res
  try {
    res = await request(ANKI_URL, { method: 'POST', body: JSON.stringify({ action: 'version', version: 6 }) })
  } catch {
    return 'down'
  }
  const data = await res.json().catch(() => null)
  return res.ok && data && !data.error && Number.isFinite(data.result) ? 'ok' : 'warn'
}

export const checkLlm = async () => {
  const { baseUrl, apiKey } = await getAiSettings()
  try {
    const res = await request(`${baseUrl.replace(/\/+$/, '')}/models`, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
    })
    return res.ok ? 'ok' : 'warn'
  } catch {
    return 'down'
  }
}

/** نكتب في الـ state فقط عند تغيّر الحالة، حتى لا نُعيد الرسم بلا داعٍ */
export const refreshStatus = async (state) => {
  const [anki, llm] = await Promise.all([checkAnki(), checkLlm()])
  if (state.status?.anki !== anki || state.status?.llm !== llm) {
    state.status = { anki, llm }
  }
}

export const startStatusPolling = (state, intervalMs = 10000) => {
  refreshStatus(state)
  return setInterval(() => refreshStatus(state), intervalMs)
}
