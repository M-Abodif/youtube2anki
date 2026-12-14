// @ts-nocheck
// حفظ الجمل في الصفحة (sessionStorage عبر الـ content script) فقط عند تغيّرها فعلًا، ومع debounce.
// قبل هذا الملف كان popup.js يحوّل كل الجمل إلى JSON ويرسلها عند أي تغيير في الـ state
// (حتى تمرير الماوس أثناء الدمج أو تغيير حالة الاتصال).

/**
 * @param {(id: number, storageId: string, subtitles: object[]) => void} send
 * @param {number} [delay] مهلة الـ debounce بالمللي ثانية
 */
export const createDebouncedStore = (send, delay = 400) => {
  let lastSent = null // آخر JSON أُرسل فعلًا
  let pending = null // { id, storageId, json } بانتظار انتهاء المهلة
  let timer = null

  const flush = () => {
    clearTimeout(timer)
    timer = null
    if (!pending) return
    const job = pending
    pending = null
    lastSent = job.json
    send(job.id, job.storageId, JSON.parse(job.json))
  }

  const schedule = (id, storageId, subtitles) => {
    const list = subtitles ? [...subtitles.values()] : []
    if (!id || !storageId || !list.length) return

    const json = JSON.stringify(list)
    if (json === (pending ? pending.json : lastSent)) return // لم يتغيّر شيء

    pending = { id, storageId, json }
    clearTimeout(timer)
    timer = setTimeout(flush, delay)
  }

  return { schedule, flush }
}
