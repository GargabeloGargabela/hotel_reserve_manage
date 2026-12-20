// تيستات storage.js و sw.js — بتشغّل الملفات داخل بيئة vm بدل المتصفح.
// التيستات اللي بتبدأ بـ "BUG:" بتوصف السلوك الصح؛ فشلها = مشكلة حقيقية في الكود.
process.env.TZ = 'Africa/Cairo';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function loadApp({ fixedNow } = {}) {
  const store = {};
  const toasts = [];
  const ctx = vm.createContext({
    window: {},
    navigator: {},
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    document: {
      getElementById: () => ({ appendChild() {}, classList: { add() {}, remove() {} }, textContent: '' }),
      createElement: () => ({ remove() {} })
    },
    console, setTimeout, clearTimeout, Blob, URL,
    __toasts: toasts
  });
  vm.runInContext(read('js/storage.js'), ctx);
  vm.runInContext(read('js/finance.js'), ctx);
  vm.runInContext('showToast = (m, t) => __toasts.push([m, t || "success"]);', ctx);
  if (fixedNow) {
    vm.runInContext(
      `Date = class extends Date { constructor(...a){ a.length ? super(...a) : super(${fixedNow}); } static now(){ return ${fixedNow}; } };`,
      ctx
    );
  }
  const run = (code) => vm.runInContext(code, ctx);
  return { ctx, run, store, toasts };
}

// ---------- دوال مساعدة ----------
test('uid: بادئة صحيحة وقيم مختلفة', () => {
  const { run } = loadApp();
  const a = run('uid("bk")'), b = run('uid("bk")');
  assert.match(a, /^bk_/);
  assert.notEqual(a, b);
});

test('fmtMoney: تنسيق الأرقام والقيم الفاسدة', () => {
  const { run } = loadApp();
  assert.equal(run('fmtMoney(14000)'), '14,000 ج.م');
  assert.equal(run('fmtMoney("abc")'), '0 ج.م');
  assert.equal(run('fmtMoney(null)'), '0 ج.م');
});

test('esc: بيهرّب & < > " ويتعامل مع null', () => {
  const { run } = loadApp();
  assert.equal(run(`esc('<img src="x" onerror=1>&')`), '&lt;img src=&quot;x&quot; onerror=1&gt;&amp;');
  assert.equal(run('esc(null)'), '');
});

test('normalizeEgyptPhone: صيغ الموبايل المصري المختلفة', () => {
  const { run } = loadApp();
  assert.equal(run('normalizeEgyptPhone("01011223344")'), '201011223344');
  assert.equal(run('normalizeEgyptPhone("+20 101 122 3344")'), '201011223344');
  assert.equal(run('normalizeEgyptPhone("0020 101 122 3344")'), '201011223344');
  assert.equal(run('normalizeEgyptPhone("1011223344")'), '201011223344');
  assert.equal(run('normalizeEgyptPhone("")'), '');
});

test('normalizeEgyptPhone: أرقام دولية ما بتتشوهش', () => {
  const { run } = loadApp();
  assert.equal(run('normalizeEgyptPhone("+966 50 123 4567")'), '966501234567');
});

test('normalizePhoneForTest (نسخة التيستات) = normalizeEgyptPhone (النسخة الحقيقية)', () => {
  const { run } = loadApp();
  for (const p of ['01011223344', '+201011223344', '00201011223344', '1011223344', '', '12', '+966501234567']) {
    assert.equal(run(`normalizePhoneForTest(${JSON.stringify(p)})`), run(`normalizeEgyptPhone(${JSON.stringify(p)})`), p);
  }
});

test('BUG: todayISO بيرجع تاريخ اليوم بتوقيت القاهرة (بعد منتصف الليل بنص ساعة)', () => {
  // 2026-12-19 00:30 بتوقيت القاهرة = 2026-12-18 22:30 UTC
  const { run } = loadApp({ fixedNow: Date.UTC(2026, 11, 18, 22, 30) });
  assert.equal(run('todayISO()'), '2026-12-19');
});

// ---------- البيانات الافتراضية ----------
test('createDefaultState: كل الروابط (متعاقد/سيلز/فندق) سليمة والـ ids فريدة', () => {
  const { run } = loadApp();
  const s = JSON.parse(JSON.stringify(run('createDefaultState()')));
  const sup = new Set(s.suppliers.map(x => x.id));
  const reps = new Set(s.salesReps.map(x => x.id));
  s.bookings.forEach(b => {
    assert.ok(sup.has(b.supplierId), 'متعاقد غير موجود: ' + b.id);
    assert.ok(b.sellerId === 'owner' || reps.has(b.sellerId), 'سيلز غير موجود: ' + b.id);
    assert.ok(b.checkOut >= b.checkIn);
  });
  s.hotels.forEach(h => assert.ok(!h.supplierId || sup.has(h.supplierId)));
  const ids = s.bookings.flatMap(b => [b.id, ...b.payments.map(p => p.id)]);
  assert.equal(new Set(ids).size, ids.length);
});

// ---------- ensureHotelsList ----------
test('ensureHotelsList: بيضيف الفنادق الناقصة من الحجوزات وما بيكررش', () => {
  const { run } = loadApp();
  run(`state = { hotels: [], bookings: [{ hotel: ' الباتروس ', supplierId: 's' }, { hotel: 'الباتروس' }] }`);
  run('ensureHotelsList(); ensureHotelsList();');
  assert.equal(run('state.hotels.length'), 1);
});

test('BUG: ensureHotelsList بيكسر لو فندق محفوظ من غير اسم (بيانات قديمة/مستوردة)', () => {
  const { run } = loadApp();
  run(`state = { hotels: [{ id: 'x' }], bookings: [] }`);
  assert.doesNotThrow(() => run('ensureHotelsList()'));
});

// ---------- الحفظ والتحميل ----------
test('saveState ثم loadState بيرجّعوا نفس البيانات (localStorage fallback)', async () => {
  const a = loadApp();
  await a.run(`state.settings.companyName = 'شركة اختبار'; saveState()`);
  const b = loadApp();
  b.store['masayef_pro_local_v1'] = a.store['masayef_pro_local_v1'];
  await b.run('loadState()');
  assert.equal(b.run('state.settings.companyName'), 'شركة اختبار');
});

test('BUG: loadState من نسخة قديمة/ناقصة لازم يكمّل الحقول الناقصة (settings, settlements, payouts...)', async () => {
  const { run, store } = loadApp();
  store['masayef_pro_local_v1'] = JSON.stringify({ bookings: [], suppliers: [] });
  await run('loadState()');
  assert.equal(typeof run('state.settings'), 'object', 'state.settings مفقود → الواجهة هتكسر عند render');
  assert.ok(Array.isArray(run('state.settlements')), 'state.settlements مفقود');
  assert.ok(Array.isArray(run('state.payouts')), 'state.payouts مفقود');
  assert.ok(Array.isArray(run('state.salesReps')), 'state.salesReps مفقود');
});

// ---------- مزامنة Firestore ----------
// (اختبارات المزامنة اتنقلت لـ tests/sync.test.js بعد الانتقال لنظام وثيقة لكل سجل)

// ---------- Service Worker ----------
function loadSW({ cachedIndex, networkIndex }) {
  const handlers = {};
  const cacheStore = { './index.html': cachedIndex };
  const self = {
    addEventListener: (n, h) => { handlers[n] = h; },
    skipWaiting() {}, clients: { claim() {} }
  };
  const ctx = vm.createContext({
    self,
    caches: {
      match: async (req) => cacheStore[req.url] ?? cacheStore['./index.html'],
      open: async () => ({ addAll: async () => {}, put: async () => {} }),
      keys: async () => [], delete: async () => true
    },
    fetch: async () => networkIndex,
    Promise
  });
  vm.runInContext(read('sw.js'), ctx);
  return handlers;
}

test('BUG: Service Worker بيقدّم النسخة المخزّنة القديمة دايماً (cache-first) فالتحديثات ما بتوصلش للمستخدم', async () => {
  const handlers = loadSW({ cachedIndex: 'OLD_VERSION', networkIndex: { status: 200, clone: () => ({}), body: 'NEW_VERSION' } });
  let responded;
  handlers.fetch({ request: { url: './index.html' }, respondWith: (p) => { responded = p; } });
  const res = await responded;
  assert.notEqual(res, 'OLD_VERSION', 'المستخدم هيفضل على النسخة القديمة لحد ما يتغير CACHE_NAME يدوياً');
});

test('ملفات الـ Service Worker والـ index.html كلها موجودة فعلاً', () => {
  const assets = [...read('sw.js').matchAll(/'\.\/([^']+)'/g)].map(m => m[1]).filter(f => f && f !== 'masayef-pro-v1');
  const html = read('index.html');
  const scripts = [...html.matchAll(/src="(js\/[^"]+)"/g)].map(m => m[1]);
  const links = [...html.matchAll(/href="((?:css\/|manifest)[^"]+)"/g)].map(m => m[1]);
  for (const f of [...assets, ...scripts, ...links]) {
    assert.ok(fs.existsSync(path.join(root, f)), 'ملف ناقص: ' + f);
  }
});

test('manifest.json: فيه أيقونات (شرط تثبيت PWA على أندرويد)', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(Array.isArray(m.icons) && m.icons.length > 0, 'manifest بدون icons → Chrome ممكن ما يعرضش زر التثبيت');
});

// ---------- تيستات الإصلاحات الجديدة ----------
test('normalizeState: بيثبّت repRate للحجوزات القديمة من نسبة السيلز الحالية', () => {
  const { run } = loadApp();
  const out = run(`normalizeState({ salesReps: [{ id: 'r1', rate: 40 }], bookings: [{ id: 'b', sellerId: 'r1' }, { id: 'c', sellerId: 'owner' }] })`);
  assert.equal(out.bookings[0].repRate, 40);
  assert.equal(out.bookings[1].repRate, undefined);
});

test('mergeStates: النسخة الأحدث تكسب في التعارض والعناصر الوحيدة من الطرفين بتتحفظ (والدفعات بتتدمج)', () => {
  const { run } = loadApp();
  const out = JSON.parse(run(`JSON.stringify(mergeStates(
    { meta: { updatedAt: 200 }, bookings: [{ id: 'a', customerName: 'جديد', payments: [{ id: 'p1' }] }, { id: 'only_local', payments: [] }] },
    { meta: { updatedAt: 100 }, bookings: [{ id: 'a', customerName: 'قديم', payments: [{ id: 'p2' }] }, { id: 'only_remote', payments: [] }] }
  ))`));
  const ids = out.bookings.map(b => b.id).sort();
  assert.deepEqual(ids, ['a', 'only_local', 'only_remote']);
  const a = out.bookings.find(b => b.id === 'a');
  assert.equal(a.customerName, 'جديد');
  assert.deepEqual(a.payments.map(p => p.id).sort(), ['p1', 'p2']);
});

test('كل ملفات الجافاسكربت سليمة من ناحية الـ syntax', () => {
  for (const f of ['js/storage.js', 'js/finance.js', 'js/ui.js', 'js/app.js', 'sw.js']) {
    assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f);
  }
});

test('index.html: كل العناصر اللي ui.js/app.js بيجيبها بالـ id موجودة', () => {
  const html = read('index.html');
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  const code = read('js/app.js') + read('js/ui.js') + read('js/storage.js');
  const wanted = new Set([...code.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]));
  // عناصر بتتولّد ديناميكياً داخل الصفحة (مش في index.html)
  const dynamic = /^(bk-|ht-add|sup-add|rep-add|dash-go|channels-chart|wa-|btn-(export|copy|remove|req|link|sync|unlink|share|backup|clear)|banner-|set-|settings-form)/;
  const missing = [...wanted].filter(i => !ids.has(i) && !dynamic.test(i));
  assert.deepEqual(missing, []);
});

// ---------- الصلاحيات (قائمة الإيميلات المسموحة) ----------
function accessApp(refImpl) {
  const app = loadApp();
  app.ctx.__aref = refImpl;
  app.run('fbAccessRef = __aref;');
  return app;
}
const snapOf = (data) => ({ exists: !!data, data: () => data });

test('checkAccess: المالك دايماً مسموح بدون ما يقرأ من السحابة (حتى بحروف كبيرة)', async () => {
  let reads = 0;
  const { run } = accessApp({ get: async () => { reads++; return snapOf(null); } });
  const r = await run(`checkAccess({ email: ' GGargabela@Gmail.com ' })`);
  assert.equal(r.ok, true);
  assert.equal(r.isOwner, true);
  assert.equal(reads, 0);
});

test('checkAccess: إيميل في القائمة مسموح (بغض النظر عن حالة الحروف) وليس owner', async () => {
  const { run } = accessApp({ get: async () => snapOf({ allowed: ['Sales@Gmail.com'] }) });
  const r = await run(`checkAccess({ email: 'sales@gmail.com' })`);
  assert.equal(r.ok, true);
  assert.equal(r.isOwner, false);
});

test('checkAccess: إيميل مش في القائمة مرفوض', async () => {
  const { run } = accessApp({ get: async () => snapOf({ allowed: ['a@gmail.com'] }) });
  assert.equal((await run(`checkAccess({ email: 'stranger@gmail.com' })`)).ok, false);
});

test('checkAccess: لو وثيقة الصلاحيات مش موجودة، غير المالك مرفوض', async () => {
  const { run } = accessApp({ get: async () => snapOf(null) });
  assert.equal((await run(`checkAccess({ email: 'x@gmail.com' })`)).ok, false);
});

test('checkAccess: permission-denied من قواعد Firestore = مرفوض', async () => {
  const { run } = accessApp({ get: async () => { const e = new Error('no'); e.code = 'permission-denied'; throw e; } });
  assert.equal((await run(`checkAccess({ email: 'x@gmail.com' })`)).ok, false);
});

test('checkAccess: مفيش نت (unavailable) = بيشتغل على بيانات الجهاز', async () => {
  const { run } = accessApp({ get: async () => { const e = new Error('offline'); e.code = 'unavailable'; throw e; } });
  const r = await run(`checkAccess({ email: 'x@gmail.com' })`);
  assert.equal(r.ok, true);
  assert.equal(r.offline, true);
});

test('checkAccess: مستخدم من غير إيميل مرفوض', async () => {
  const { run } = accessApp({ get: async () => snapOf({ allowed: [] }) });
  assert.equal((await run(`checkAccess({})`)).ok, false);
});

test('saveAllowedEmails: بينضّف ويشيل المكرر وإيميل المالك ويحفظ owner ثابت', async () => {
  let saved;
  const { run } = accessApp({ set: async (d) => { saved = d; } });
  await run(`saveAllowedEmails([' A@x.com ', 'a@x.com', 'ggargabela@gmail.com', '', 'b@x.com'])`);
  assert.deepEqual([...saved.allowed], ['a@x.com', 'b@x.com']);
  assert.equal(saved.owner, 'ggargabela@gmail.com');
});

test('isValidEmail: صيغ صحيحة وغلط', () => {
  const { run } = loadApp();
  assert.equal(run('isValidEmail("a@b.com")'), true);
  assert.equal(run('isValidEmail("a@b")'), false);
  assert.equal(run('isValidEmail("a b@c.com")'), false);
});

test('firestore.rules: مفيش وصول لأي مستخدم مسجل، المالك ثابت، وأي مسار تاني مقفول', () => {
  const rules = read('firestore.rules');
  assert.ok(!/allow read, write: if request\.auth != null/.test(rules), 'القاعدة القديمة المفتوحة لأي حساب');
  assert.ok(rules.includes("ggargabela@gmail.com"));
  assert.ok(rules.includes('email_verified == true'));
  assert.ok(/match \/config\/access[\s\S]*allow write: if isOwner\(\)/.test(rules), 'التعديل على القائمة القديمة لازم يكون للمالك فقط');
  assert.ok(/match \/meta\/access[\s\S]*allow write: if isWsOwner\(wid\)/.test(rules), 'قائمة المساحة: تعديلها للمالك فقط');
  assert.ok(/match \/workspaces\/\{wid\}[\s\S]*allow write: if false/.test(rules), 'الوثيقة القديمة لازم تبقى للقراءة فقط (نسخة احتياطية)');
  assert.ok(/match \/\{document=\*\*\}[\s\S]*if false/.test(rules), 'لازم أي مسار تاني يكون مقفول');
  const fb = JSON.parse(read('firebase.json'));
  assert.equal(fb.firestore.rules, 'firestore.rules');
});

test('ثابت المالك في الكود = المالك في القواعد', () => {
  const { run } = loadApp();
  assert.ok(read('firestore.rules').includes(run('OWNER_EMAIL')));
});

// ---------- البيانات التجريبية وعزل الحسابات ----------
test('hasDemoData: الحالة الافتراضية فيها بيانات تجريبية، والحالة الفاضية لأ', () => {
  const { run } = loadApp();
  assert.equal(run('hasDemoData(createDefaultState())'), true);
  assert.equal(run('hasDemoData({ bookings: [{ id: "real" }], suppliers: [] })'), false);
});

test('removeDemoData: بيشيل التجريبي بس ويسيب الحجز الحقيقي والمتعاقد المربوط بيه', () => {
  const { run } = loadApp();
  run(`state = createDefaultState();
       state.bookings.push({ id: 'real_1', customerName: 'عميل حقيقي', hotel: 'فندق جديد', supplierId: 'sup_nile', sellerId: 'owner', sellPrice: 1000, costPrice: 800, status: 'confirmed', payments: [] });
       state.suppliers.push({ id: 'sup_real', name: 'متعاقد حقيقي' });`);
  const r = run('removeDemoData()');
  assert.ok(r.total > 0);
  const out = JSON.parse(run('JSON.stringify(state)'));
  assert.deepEqual(out.bookings.map(b => b.id), ['real_1']);
  // المتعاقد التجريبي المربوط بحجز حقيقي بيفضل، والتاني بيتشال
  assert.deepEqual(out.suppliers.map(x => x.id).sort(), ['sup_nile', 'sup_real']);
  assert.equal(out.salesReps.length, 0);
  assert.equal(out.settlements.length, 0);
  assert.equal(out.payouts.length, 0);
  assert.equal(out.meta.demo, false);
});

test('removeDemoData: لو مفيش حاجة حقيقية، كل شيء بيتفضّى', () => {
  const { run } = loadApp();
  run('state = createDefaultState()');
  run('removeDemoData()');
  assert.equal(run('hasDemoData(state)'), false);
  assert.equal(run('state.bookings.length + state.suppliers.length + state.hotels.length + state.salesReps.length'), 0);
});

test('claimLocalDataFor: حساب مختلف على نفس الجهاز = بيانات الحساب القديم بتتمسح محلياً', async () => {
  const { run, store } = loadApp();
  store['masayef_pro_local_v1'] = JSON.stringify({ bookings: [{ id: 'secret' }], suppliers: [] });
  store['masayef_pro_local_owner'] = 'owner@gmail.com';
  await run(`claimLocalDataFor('Other@Gmail.com')`);
  assert.equal(store['masayef_pro_local_v1'], undefined);
  assert.equal(store['masayef_pro_local_owner'], 'other@gmail.com');
});

test('claimLocalDataFor: نفس الحساب = البيانات المحلية بتفضل', async () => {
  const { run, store } = loadApp();
  store['masayef_pro_local_v1'] = JSON.stringify({ bookings: [{ id: 'mine' }], suppliers: [] });
  store['masayef_pro_local_owner'] = 'owner@gmail.com';
  await run(`claimLocalDataFor(' OWNER@gmail.com ')`);
  assert.ok(store['masayef_pro_local_v1']);
});

// ---------- الأمان: XSS و CSV ----------
test('csvSafe: النصوص اللي بتبدأ بمعادلة بتتعطّل، والأرقام والموبايلات العادية لأ', () => {
  const { run } = loadApp();
  assert.equal(run(`csvSafe('=HYPERLINK("http://x","y")')`), `'=HYPERLINK("http://x","y")`);
  assert.equal(run(`csvSafe('+cmd|calc')`), `'+cmd|calc`);
  assert.equal(run(`csvSafe('@SUM(A1)')`), `'@SUM(A1)`);
  assert.equal(run(`csvSafe('-2+3')`), `'-2+3`);
  assert.equal(run(`csvSafe('أحمد')`), 'أحمد');
  assert.equal(run(`csvSafe('+201001234567')`), '+201001234567');
  assert.equal(run(`csvSafe(-500)`), -500);
  assert.equal(run(`csvSafe(null)`), null);
});

test('safeImgSrc: data:image و https مسموحين، وأي حاجة تانية (javascript: وغيره) بتتشال', () => {
  const { run } = loadApp();
  assert.equal(run(`safeImgSrc('data:image/png;base64,AAAA')`), 'data:image/png;base64,AAAA');
  assert.equal(run(`safeImgSrc('https://x.com/a.png')`), 'https://x.com/a.png');
  assert.equal(run(`safeImgSrc('javascript:alert(1)')`), '');
  assert.equal(run(`safeImgSrc('" onerror="alert(1)')`), '');
  assert.equal(run(`safeImgSrc('data:text/html;base64,AAAA')`), '');
});

test('ui.js: كل data-id وقيم الحقول والـ src بتتهرّب بـ esc()', () => {
  const ui = read('js/ui.js');
  const bad = ui.match(/(data-[a-z-]+|value|src)="\$\{(?!esc\()[^}]*\}"/g) || [];
  assert.deepEqual(bad, [], 'قيم غير مهرّبة: ' + bad.join(' | '));
  assert.ok(/csvSafe/.test(ui), 'التصدير لازم يعقّم الخلايا');
});

// ---------- اسم صاحب الشغل ----------
test('ownerLabel: الافتراضي "مدير الشركة"، وبيتبع الاسم المكتوب في الإعدادات', () => {
  const { run } = loadApp();
  run(`state.settings.ownerName = ''`);
  assert.equal(run('ownerLabel()'), 'مدير الشركة');
  run(`state.settings.ownerName = '  سامي  '`);
  assert.equal(run('ownerLabel()'), 'سامي');
  assert.equal(run(`paymentMethodLabel('owner_instapay')`), 'إنستاباي لسامي');
  assert.equal(run(`paymentMethodLabel('owner_cash')`), 'كاش مع سامي');
  assert.equal(run(`paymentMethodLabel('direct_supplier_bank')`), 'تحويل بنكي للمتعاقد');
});

test('مفيش اسم شخص ثابت في الواجهة (index.html وملفات js)', () => {
  ['index.html', 'js/ui.js', 'js/app.js', 'js/storage.js', 'js/finance.js'].forEach(f => {
    assert.ok(!read(f).includes('تيمو'), f + ' فيه اسم ثابت');
  });
});

test('normalizeState: الاسم التجريبي القديم بيتفضّى', () => {
  const { run } = loadApp();
  assert.equal(run(`normalizeState({ settings: { ownerName: 'أحمد (صاحب الشركة)' } }).settings.ownerName`), '');
});

test('ui.js: مفيش ${...} جوه نصوص بين علامات اقتباس عادية (بتظهر حرفياً في الشاشة)', () => {
  const src = read('js/ui.js');
  // ماسح بسيط: بيتتبع النصوص العادية والقوالب (backtick) المتداخلة، ويبلّغ عن ${ جوه نص عادي
  const stack = []; // 'tpl' | 'expr'
  const bad = [];
  let i = 0, line = 1;
  while (i < src.length) {
    const c = src[i];
    const top = stack[stack.length - 1];
    if (c === '\n') line++;
    if (top === 'tpl') {
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { stack.pop(); i++; continue; }
      if (c === '$' && src[i + 1] === '{') { stack.push('expr'); i += 2; continue; }
      i++; continue;
    }
    // كود عادي (أو جوه ${ })
    if (c === '`') { stack.push('tpl'); i++; continue; }
    if (c === '}' && top === 'expr') { stack.pop(); i++; continue; }
    if (c === '{' && top === 'expr') { stack.push('expr'); i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 2; continue; }
    if (c === '/') { // regex literal؟ (بعد رمز عملية/قوس) ننطّه كله عشان علامات الاقتباس اللي جواه ما تلخبطش الماسح
      let k = i - 1; while (k >= 0 && /\s/.test(src[k])) k--;
      if (k < 0 || /[(,=:\[!&|?{};+]/.test(src[k]) || /\breturn$/.test(src.slice(Math.max(0, k - 5), k + 1))) {
        let j = i + 1, inCls = false;
        while (j < src.length && src[j] !== '\n') { const d = src[j]; if (d === '\\') j++; else if (d === '[') inCls = true; else if (d === ']') inCls = false; else if (d === '/' && !inCls) break; j++; }
        i = j + 1; continue;
      }
    }
    if (c === "'" || c === '"') {
      let j = i + 1, has = false;
      while (j < src.length && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; else if (src[j] === '$' && src[j + 1] === '{') has = true; j++; }
      if (has) bad.push(line);
      i = j + 1; continue;
    }
    i++;
  }
  assert.deepEqual(bad, [], 'أسطر فيها ${} جوه نص عادي: ' + bad.join(','));
});
