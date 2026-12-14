#!/usr/bin/env bash
# يتأكد أن ملفات التحديث وُضعت في أماكنها الصحيحة. شغّله من جذر المشروع:  bash verify.sh
#   ✅ الملف مطابق حرفيًا لما سُلّم
#   🟡 نسخة جديدة لكن محتواها يختلف قليلًا (تنسيق المحرر أو تعديل منك): ليس خطأ بالضرورة
#   ❌ الملف غير موجود، أو ما زال النسخة القديمة
cd "$(dirname "$0")" || exit 1
ok=0; warn=0; bad=0

# check <الملف> <نص يجب أن يوجد فيه> [أول 12 حرفًا من sha256 للنسخة المسلَّمة]
check() {
  local file="$1" marker="$2" want="$3" got
  if [ ! -f "$file" ]; then echo "❌ $file  (الملف غير موجود)"; bad=$((bad + 1)); return; fi
  if ! grep -qF -- "$marker" "$file"; then echo "❌ $file  (نسخة قديمة: لا يحتوي على «$marker»)"; bad=$((bad + 1)); return; fi
  if [ -z "$want" ]; then echo "✅ $file  (فُحصت العلامة فقط)"; ok=$((ok + 1)); return; fi
  got=$(sha256sum "$file" | cut -c1-12)
  if [ "$got" = "$want" ]; then echo "✅ $file"; ok=$((ok + 1))
  else echo "🟡 $file  (جديد، لكن محتواه يختلف عن المسلَّم)"; warn=$((warn + 1)); fi
}

# absent <الملف> <نص يجب ألا يوجد>: علامة على بقاء كود قديم
absent() {
  if [ -f "$1" ] && grep -qF -- "$2" "$1"; then echo "❌ $1  (ما زال فيه كود قديم: «$2»)"; bad=$((bad + 1)); fi
}

check src/popup/aiSplit.js                   "retryDelayMs"                       0ce265d7669f
check src/popup/debouncedStore.js            "createDebouncedStore"               2a0379c7a561
check src/popup/status.js                    "startStatusPolling"                 b429335087ab
check src/popup/popup.js                     "createDebouncedStore"               6e9146192b31
check src/popup/state.js                     "status: { anki: null, llm: null }"  50e94d1a36d2
check src/popup/components/List.js           "content-visibility"                 243d479b4eae
check src/popup/components/About.js          "refreshStatus"                      3da2fb960bb7
check src/popup/components/Instructions.js   "location.reload()"                  0e962f26dba3
check src/popup/components/ExportAnki.js     "ensureModel"                        3e8d810bd4b1
check src/youtube2Anki.js                    "yt-navigate-finish"                 df945de89f37
check src/manifest.json                      '"host_permissions"'
check src/manifest.json                      '"storage"'
check package.json                           '"test:unit"'
check ARCHITECTURE.md                        "Youtube2Anki Pro"                   61530afdeda4
check test/aiSplit.test.mjs                  "aiSplitSubtitles"                   8144cc91a909
check test/debouncedStore.test.mjs           "createDebouncedStore"               98ae648357cf
check test/status.test.mjs                   "refreshStatus"                      b553e3a28cb9

absent src/popup/components/ExportAnki.js    "errorCreateModel"
absent src/popup/popup.js                    "toPlainSubtitles"
absent src/popup/components/About.js         "paypal"

echo
echo "النتيجة: ✅ $ok   🟡 $warn   ❌ $bad"
[ "$bad" -eq 0 ]
