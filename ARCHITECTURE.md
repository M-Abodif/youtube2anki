# Youtube2Anki Pro — شرح المشروع

إضافة متصفح (Manifest V3) تقرأ الـ Transcript من صفحة يوتيوب، وتعرضها في شريط جانبي كبطاقات جمل، وتصدّرها إلى Anki مباشرة عبر AnkiConnect أو إلى ملف CSV. تقسيم الجمل يتم بالترقيم أو بالـ AI عبر FreeLLMAPI المحلي. كل شيء يعمل محليًا ولا يُنشر.

## 1. كيف تعمل (مسار البيانات)

```
 يوتيوب (صفحة المشاهدة)                         iframe الشريط الجانبي (popup.html)
┌──────────────────────────┐   رسائل chrome.tabs   ┌─────────────────────────────┐
│ youtube2Anki.js          │ <───────────────────> │ popup.js + components/*     │
│ (content script)         │                       │ الحالة المشتركة: state.js   │
│ - يقرأ لوحة Transcript   │                       └───────┬───────────────┬─────┘
│ - يتحكم في الفيديو       │                               │ fetch         │ fetch
│ - sessionStorage للجمل   │                               ▼               ▼
│ - ينزّل CSV              │                      AnkiConnect          FreeLLMAPI
└────────────▲─────────────┘                      localhost:8765       127.0.0.1:31415/v1
             │ toggleSidebar
┌────────────┴─────────────┐
│ background.js            │  أيقونة الإضافة / Alt+X
└──────────────────────────┘
```

1. الضغط على الأيقونة (أو Alt+X) يجعل `background.js` يرسل `toggleSidebar` فيظهر الشريط.
2. `popup.js` يطلب الجمل (`getSubtitles`): إما المحفوظة سابقًا في `sessionStorage` أو من لوحة الـ Transcript.
3. الجمل الجديدة تُدمج تلقائيًا بالترقيم (`autoMerge.js`). زر ✨ AI Split يعيد التقسيم (`aiSplit.js`).
4. المستخدم يحدد الجمل، ثم **Export** يفتح شاشة التصدير: Anki (`ExportAnki.js`) أو CSV.

## 2. الملفات

المسارات نسبة إلى `src/`.

| الملف | وظيفته |
|---|---|
| `manifest.json` | الصلاحيات (`tabs`, `notifications`, `storage`)، `host_permissions` لسيرفر الـ AI، تسجيل الـ content script، `web_accessible_resources`، اختصار Alt+X |
| `background.js` | يفعّل الأيقونة على يوتيوب فقط، ويرسل `toggleSidebar` عند الضغط، ويعرض إشعارًا إن لم يكن الـ content script محمّلًا |
| `youtube2Anki.js` | الـ content script: بناء الشريط (iframe + مقبض تغيير العرض)، قراءة الجمل من الـ DOM، التحكم في الفيديو، `sessionStorage`، تنزيل الـ CSV، وإعادة تحميل الشريط عند `yt-navigate-finish` |
| `interfaces.d.ts` | نوع `Subtitle` (شكل الكارت) |
| `popup/popup.html` | صفحة الـ iframe: تحمّل `style.css` ثم `popup.js` كـ module |
| `popup/style.css` | ألوان وتنسيق عام (`.btn`, `.card`, `input[type=text]`...). كل مكوّن يضيف تنسيقه الخاص بـ css`` من skruv، وهو يتغلّب على العام داخل نطاقه |
| `popup/popup.js` | نقطة البداية: يجلب الجمل، يختار الشاشة حسب `state.view`، يحفظ الجمل بـ debounce، ويشغّل فحص الحالة |
| `popup/state.js` | الحالة المشتركة (انظر القسم 5) |
| `popup/utils.js` | `sendNotification` و`getEnabledSubtitles` و`toPlainSubtitles` و`getId` |
| `popup/autoMerge.js` | دمج بطاقات متتالية حتى علامة نهاية جملة أو 10 ثوانٍ |
| `popup/aiSplit.js` | التقسيم بالـ AI: وضع الترقيم السريع، النوافذ المتوازية، الـ cache، إعدادات الـ AI |
| `popup/debouncedStore.js` | حفظ الجمل في الصفحة فقط عند تغيّرها ومع debounce |
| `popup/status.js` | فحص AnkiConnect وسيرفر الـ AI كل 10 ثوانٍ لمؤشرات الفوتر |
| `popup/components/List.js` | القائمة: تحديد، تعديل، Merge/Unmerge، Undo، Jump/Sync، Auto-merge، ✨ AI Split، ⚙️ الإعدادات |
| `popup/components/Export.js` | شاشة التصدير (Anki + ملف CSV) |
| `popup/components/ExportAnki.js` | AnkiConnect: إنشاء الـ deck والـ model وإضافة الـ notes |
| `popup/components/Instructions.js` | شاشة "افتح الـ Transcript" مع زر Refresh |
| `popup/components/Loading.js` | شاشة التحميل |
| `popup/components/About.js` | الفوتر: مؤشرا Anki و AI (ضغطة تعيد الفحص) |
| `popup/skruv-0.7.7/` | مكتبة الواجهة (`elementFactory`, `render`, `css`, `createState`). لا تعدّلها |
| `_locales/en/messages.json` | نصوص الواجهة (`chrome.i18n.getMessage`) واسم الإضافة `00_Youtube2Anki Pro`. مفاتيح `aboutDonate` و`aboutIssues` و`aboutSuggestions` لم تعد مستخدمة بعد تغيير الفوتر |
| `icons/`, `instructions/` | الأيقونات وصور التعليمات (لم أراجعها) |
| `package.json` (في جذر المشروع) | السكربتات: `lint` (eslint + neostandard)، `types` (tsc)، `build` (web-ext)، و`test:unit` للاختبارات. الرخصة GPL3 |

## 3. الرسائل بين الـ popup والصفحة

كلها عبر `chrome.tabs.sendMessage(tabId, { type, ... })` ويستقبلها `chrome.runtime.onMessage` في `youtube2Anki.js` (والمستقبِل يرد بـ `sendResponse` ويرجع `true`).

| `type` | من | الوظيفة |
|---|---|---|
| `toggleSidebar` | `background.js` | إظهار/إخفاء الشريط |
| `getSubtitles` | `popup.js` | يرجع `{ subtitles, fromStorage }` (المحفوظة أو من الـ DOM) |
| `storeSubtitles` | `popup.js` (عبر `debouncedStore.js`) | حفظ الجمل في `sessionStorage` بمفتاح `storageId` |
| `clearSubtitles` | `List.js` (Reset All) | حذف المحفوظ |
| `pauseVideo` | `List.js` | إيقاف الفيديو |
| `seekTo` | `List.js` | قفز لوقت (يُتجاهل أثناء الإعلان) |
| `getCurrentTime` | `List.js` (Sync) | وقت الفيديو الحالي |
| `download` | `Export.js` | تنزيل CSV |

## 4. شكل الكارت (`Subtitle`)

حقول الكارت بالترتيب (ترتيب المفاتيح يحدد أعمدة الـ CSV): `time, nextTime, text, prevText, nextText, id, startSeconds, endSeconds, title, hash`.

حقول داخلية لا تذهب للـ CSV ولا لـ Anki (يحذفها `download` في `youtube2Anki.js`): `disabled` (غير محدد)، `mergedFrom` (البطاقات الأصلية للـ Unmerge)، `originalText` (للـ Undo)، `aiSplit` (علامة تمنع Auto-merge من إعادة لصق جمل الـ AI).

## 5. الحالة (`state.js`)

مكتبة skruv تراقب الـ state: أي تعديل فعلي (حتى داخل عنصر من `subtitles`) يجعل الحلقة `for await` في `popup.js` تعيد رسم الشاشة كلها، وتعيين قيمة مساوية للحالية لا يفعل شيئًا. لذلك نكتب في الـ state فقط عند التغيّر (كما في `refreshStatus`).

| المفتاح | المعنى |
|---|---|
| `view` | `loading` / `list` / `export` / `instructions` |
| `title`, `activeTabId` | عنوان الفيديو (اسم الـ deck) وتبويب يوتيوب النشط |
| `subtitles` | قائمة الكروت |
| `deckNames`, `error` | قوائم Anki ورسالة الخطأ |
| `mergeStart`, `mergeEnd` | نطاق الدمج اليدوي |
| `showResetModal` | نافذة تأكيد Reset |
| `aiBusy`, `aiProgress` | تقسيم الـ AI جارٍ ونسبته |
| `showAiSettings`, `aiSettings` | نافذة إعدادات الـ AI وقيمها |
| `status` | `{ anki, llm }` بقيم `ok` / `warn` / `down` للفوتر |

## 6. الخدمات الخارجية

**AnkiConnect** (`http://localhost:8765`، النسخة 6): `deckNames`, `createDeck`, `modelNames`, `createModel`, `modelFieldNames`, `modelFieldAdd`, `addNotes` (مع `allowDuplicate: false`)، و`version` لمؤشر الحالة.

الـ Note Type اسمه `Youtube2AnkiV2` وحقوله بالترتيب: `time, nextTime, text, prevText, nextText, id, startSeconds, endSeconds, title, hash, Explanation`. الواجهة الأمامية للكارت تضمّن فيديو يوتيوب بـ `start` و`end`، والخلفية تضيف `Explanation`.

**FreeLLMAPI** (الافتراضي `http://127.0.0.1:31415/v1`): `POST /chat/completions` للتقسيم، و`GET /models` لمؤشر الحالة. العنوان والموديل والمفتاح تُحفظ من ⚙️.

## 7. التخزين

- جمل الفيديو واختياراتك وتعديلاتك: `sessionStorage` في صفحة يوتيوب (تختفي عند إغلاق التبويب). قرار مقصود.
- `chrome.storage.local`: `aiSplitSettings` (إعدادات الـ AI) و`aiSplitCache` (أرقام بدايات الجمل لآخر 200 فيديو).

## 8. لو غيّرت X، غيّر Y

| التغيير | ما يلزم تعديله أيضًا |
|---|---|
| حقل جديد في الكارت | `interfaces.d.ts`، توليده في `youtube2Anki.js` (`getSubtitles`) و`aiSplit.js` (`buildSubtitles`)، و`getNote` + `inOrderFields` + قالب الكارت في `ExportAnki.js`، وفحص الحقل للـ model القديم (مثل `ensureExplanationField`). إن كان داخليًا أضفه لسطر `cleanSubtitles` في `youtube2Anki.js` وإلا ظهر عمود زائد في الـ CSV |
| مفتاح حالة جديد | `state.js` (القيمة الافتراضية + الـ typedef) ثم استخدامه |
| رسالة جديدة بين الـ popup والصفحة | المُرسِل في الـ popup + `onMessage` في `youtube2Anki.js` (مع `sendResponse` و`return true`) |
| سيرفر أو بورت جديد | `host_permissions` في `manifest.json` ثم Reload للإضافة |
| عنوان AnkiConnect | موجود في مكانين: `ExportAnki.js` (`scheme`/`host`/`port`) و`status.js` (`ANKI_URL`) |
| إعدادات الـ AI (`AI_DEFAULTS`) | نموذج الإعدادات في `List.js` (حقول `ai-base-url` و`ai-model` و`ai-api-key` و`ai-force`)، و`status.js` يقرأ `baseUrl` و`apiKey` |
| شاشة جديدة | قيمة جديدة لـ `state.view` + مكوّن في `components/` + سطر الرسم في `popup.js` |
| ارتفاع الفوتر | `calc(100vh - 30px)` في `List.js` و`Export.js` |
| `getId` | موجودة مرتين (`utils.js` و`youtube2Anki.js`) لأن الـ content script لا يستورد modules. غيّر الاثنتين |
| الدمج التلقائي (`autoMerge.js`) | يستخدمه `popup.js` عند أول تحميل و`List.js` (زر Auto-merge). وهو يتجاهل بطاقات `aiSplit` |
| اسم الإضافة أو نصوص الواجهة | `_locales/en/messages.json` |
| يوتيوب غيّر هيكل الـ Transcript | `getCues` في `youtube2Anki.js` فقط |
| صور تعليمات جديدة | مجلد `instructions/` + `Instructions.js` |

## 9. العمل على المشروع

1. عدّل الملفات في `src/`.
2. من `chrome://extensions` اضغط **Reload** للإضافة (ضروري عند تغيير `manifest.json`).
3. حدّث صفحة يوتيوب (F5): الـ content script لا يُحقن في تبويبات مفتوحة قبل التحديث.
4. للأخطاء: Console الـ iframe (انقر بيمين على الشريط ← Inspect) لـ `popup.js`، وConsole صفحة يوتيوب لـ `youtube2Anki.js`.
5. `npm test` يشغّل `lint` و`types` ثم الاختبارات (`npm run test:unit`: ملفات `test/*.test.mjs` بـ `node:test`، تحتاج Node 22.7 أو أحدث). `npm run build` يبني حزمة الإضافة بـ web-ext.

## 10. ملاحظات وقرارات معروفة

- **تكرار الكروت في Anki:** أول حقل في الـ Note Type هو `time`، وAnki يكتشف التكرار بأول حقل، فجملة عند `2:34` في فيديو جديد قد تُتخطى لأنها "مكررة" لجملة عند `2:34` في فيديو سابق (`addNotes` يرجع `null` لها، وتظهر رسالة "duplicate cards were skipped"). قرار مؤجل: إبقاؤه كما هو. الحل لاحقًا: جعل `text` أول حقل (يتطلب full sync مرة واحدة).
- **الـ Explanation:** النص في خانة الـ textarea يُوضع على **كل** الكروت المصدّرة.
- **توقيت جمل الـ AI تقديري** داخل السطر الواحد (يوتيوب يعطي وقت بداية كل سطر فقط بدقة ثانية). الـ iframe لا يقبل إلا ثواني صحيحة، و`padEnd` يضيف ثانية لتغطية الخطأ.
- **أيقونة الإشعارات:** الكود يستخدم `icons/icon128.png` بينما `manifest.json` يسرد 16/24/48/96 فقط. تأكد أن الملف موجود وإلا قد لا تظهر الإشعارات.
- ملفات لم أراجعها: `skruv-0.7.7/` (عدا `utils/state.js`)، و`tsconfig.json`، وإعدادات eslint، ومجلدا `icons/` و`instructions/`.

## 11. أفكار مؤجلة

- توليد `Explanation` مختلف لكل بطاقة بالـ AI.
- تعليم الجمل المفيدة (idioms وphrasal verbs) وتحديدها تلقائيًا.
- صوت محلي بدل iframe يوتيوب (yt-dlp + Whisper + ffmpeg + `storeMediaFile`) ليعمل الكارت أوفلاين وبتوقيت دقيق.
