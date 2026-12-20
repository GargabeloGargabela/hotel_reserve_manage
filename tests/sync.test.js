// تيستات المزامنة v2 (وثيقة لكل سجل) والترحيل من الوثيقة القديمة، على فايرستور وهمي في الذاكرة.
process.env.TZ = 'Africa/Cairo';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 5));

// ---------- Firestore وهمي ----------
class FakeDB {
  constructor() { this.data = new Map(); this.listeners = []; this.failWrites = false; this.failReads = null; this.batchSizes = []; }
  collection(p) { return new Col(this, p); }
  batch() {
    const ops = [];
    const db = this;
    return {
      set: (ref, d) => ops.push(['set', ref, d]),
      delete: (ref) => ops.push(['delete', ref]),
      commit: async () => {
        if (db.failWrites) { const e = new Error('denied'); e.code = 'permission-denied'; throw e; }
        db.batchSizes.push(ops.length);
        ops.forEach(o => (o[0] === 'set' ? db._put(o[1].path, o[2], true) : db._del(o[1].path, true)));
      }
    };
  }
  _put(p, d, pending) {
    const existed = this.data.has(p);
    this.data.set(p, JSON.parse(JSON.stringify(d)));
    this._notify(p, existed ? 'modified' : 'added', pending);
  }
  _del(p, pending) {
    if (!this.data.has(p)) return;
    this.data.delete(p);
    this._notify(p, 'removed', pending);
  }
  // كأن جهاز تاني كتب/حذف
  remoteSet(p, d) { this._put(p, d, false); }
  remoteDelete(p) { this._del(p, false); }
  _children(colPath) {
    const out = [];
    this.data.forEach((v, k) => {
      if (k.startsWith(colPath + '/') && !k.slice(colPath.length + 1).includes('/')) out.push([k, v]);
    });
    return out;
  }
  _docSnap(p, pending) {
    const has = this.data.has(p);
    return {
      id: p.split('/').pop(), exists: has,
      data: () => (has ? JSON.parse(JSON.stringify(this.data.get(p))) : undefined),
      metadata: { hasPendingWrites: !!pending }
    };
  }
  _notify(p, type, pending) {
    const parent = p.slice(0, p.lastIndexOf('/'));
    this.listeners.forEach(l => {
      if (l.kind === 'col' && l.path === parent) {
        l.cb({
          metadata: { fromCache: false },
          docs: this._children(parent).map(([k]) => this._docSnap(k)),
          docChanges: () => [{ type, doc: this._docSnap(p, pending) }]
        });
      } else if (l.kind === 'doc' && l.path === p) {
        l.cb(this._docSnap(p, pending));
      }
    });
  }
}
class Col {
  constructor(db, p) { this.db = db; this.path = p; }
  doc(id) { return new Doc(this.db, this.path + '/' + id); }
  where(field, op, val) {
    const self = this;
    return { async get() {
      if (self.db.failDirectory) throw self.db.failDirectory;
      const docs = self.db._children(self.path).filter(([, v]) => Array.isArray(v[field]) && v[field].includes(val)).map(([k]) => self.db._docSnap(k));
      return { docs, forEach: (f) => docs.forEach(f) };
    } };
  }
  async get() {
    if (this.db.failReads) throw this.db.failReads;
    const docs = this.db._children(this.path).map(([k]) => this.db._docSnap(k));
    return { docs, forEach: (f) => docs.forEach(f) };
  }
  onSnapshot(cb) {
    const l = { kind: 'col', path: this.path, cb };
    this.db.listeners.push(l);
    Promise.resolve().then(() => {
      const kids = this.db._children(this.path);
      cb({
        metadata: { fromCache: false },
        docs: kids.map(([k]) => this.db._docSnap(k)),
        docChanges: () => kids.map(([k]) => ({ type: 'added', doc: this.db._docSnap(k) }))
      });
    });
    return () => { this.db.listeners = this.db.listeners.filter(x => x !== l); };
  }
}
class Doc {
  constructor(db, p) { this.db = db; this.path = p; }
  collection(n) { return new Col(this.db, this.path + '/' + n); }
  async get() { if (this.db.failReads) throw this.db.failReads; return this.db._docSnap(this.path); }
  async set(d, opts) { if (this.db.failWrites) { const e = new Error('denied'); e.code = 'permission-denied'; throw e; } const nd = (opts && opts.merge && this.db.data.has(this.path)) ? Object.assign({}, this.db.data.get(this.path), d) : d; this.db._put(this.path, nd, true); }
  async delete() { this.db._del(this.path, true); }
  onSnapshot(cb) {
    const l = { kind: 'doc', path: this.path, cb };
    this.db.listeners.push(l);
    Promise.resolve().then(() => cb(this.db._docSnap(this.path)));
    return () => { this.db.listeners = this.db.listeners.filter(x => x !== l); };
  }
}

const W = 'workspaces/temo_main';

function loadApp({ email = 'ggargabela@gmail.com', owner = true } = {}) {
  const store = {};
  const toasts = [];
  const db = new FakeDB();
  const ctx = vm.createContext({
    window: {}, navigator: {},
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
    __toasts: toasts, __db: db
  });
  vm.runInContext(read('js/storage.js'), ctx);
  vm.runInContext(read('js/finance.js'), ctx);
  vm.runInContext('showToast = (m, t) => __toasts.push([m, t || "success"]);', ctx);
  vm.runInContext(`
    fbDb = __db;
    fbDocRef = __db.collection('workspaces').doc('temo_main');
    fbWsRef = fbDocRef;
    fbAccessRef = fbWsRef.collection('meta').doc('access');
    fbLegacyAccessRef = __db.collection('config').doc('access');
    fbAuth = { currentUser: { email: ${JSON.stringify(email)} } };
    currentUserIsOwner = ${owner};
  `, ctx);
  const run = (c) => vm.runInContext(c, ctx);
  const J = (c) => JSON.parse(JSON.stringify(run(c)));
  return { ctx, run, J, store, toasts, db };
}

const realState = (extra = {}) => ({
  meta: { demo: false, updatedAt: 1000 },
  settings: { companyName: 'شركة' },
  hotels: [{ id: 'h1', name: 'فندق 1' }],
  suppliers: [{ id: 's1', name: 'متعاقد' }],
  salesReps: [],
  bookings: [{ id: 'b1', customer: 'أحمد', payments: [] }, { id: 'b2', customer: 'منى', payments: [] }],
  settlements: [], payouts: [], extraCustomers: [],
  ...extra
});
const ids = (db, col) => db._children(`${W}/${col}`).map(([k]) => k.split('/').pop()).sort();

// ---------- الترحيل ----------
test('ترحيل: الوثيقة القديمة بتتنسخ سجلاً سجلاً، وتفضل زي ما هي، وعلامة الإصدار بتتكتب', async () => {
  const { run, db } = loadApp();
  const legacy = realState();
  db.data.set(W, JSON.parse(JSON.stringify(legacy)));
  db.data.set('config/access', { owner: 'ggargabela@gmail.com', allowed: ['sales@gmail.com'] });
  run('state = createDefaultState()'); // الجهاز لسه تجريبي
  const res = await run('syncWithFirestoreOnLogin(() => {})');
  assert.equal(res.status, 'ready');
  assert.equal(res.migrated.kind, 'legacy-doc');
  assert.deepEqual(ids(db, 'bookings'), ['b1', 'b2']);
  assert.deepEqual(ids(db, 'suppliers'), ['s1']);
  assert.equal(db.data.get(`${W}/meta/settings`).companyName, 'شركة');
  assert.deepEqual(db.data.get(`${W}/meta/access`).allowed, ['sales@gmail.com']);
  assert.equal(db.data.get(`${W}/meta/main`).schemaVersion, 2);
  assert.deepEqual(db.data.get(W), legacy, 'الوثيقة القديمة اتغيرت!');
});

test('ترحيل: بيدمج بيانات الجهاز الحقيقية مع القديمة ولا يضيّع أي حجز من الطرفين', async () => {
  const { run, db } = loadApp();
  db.data.set(W, realState({ bookings: [{ id: 'b1', payments: [] }] }));
  run(`state = normalizeState(${JSON.stringify(realState({ bookings: [{ id: 'local_only', payments: [] }] }))})`);
  await run('syncWithFirestoreOnLogin(() => {})');
  assert.deepEqual(ids(db, 'bookings'), ['b1', 'local_only']);
});

test('ترحيل: مرتين = مرة واحدة فقط (idempotent)، والتاني ما بيكتبش حاجة', async () => {
  const { run, db } = loadApp();
  db.data.set(W, realState());
  run('state = createDefaultState()');
  await run('syncWithFirestoreOnLogin(() => {})');
  const before = db.batchSizes.length;
  const r2 = await run('syncWithFirestoreOnLogin(() => {})');
  assert.equal(r2.status, 'ready');
  assert.equal(r2.migrated, null);
  assert.equal(db.batchSizes.length, before);
});

test('ترحيل: غير المالك من غير علامة إصدار = needs_owner ومفيش أي كتابة', async () => {
  const { run, db } = loadApp({ email: 'sales@gmail.com', owner: false });
  db.data.set(W, realState());
  const res = await run('syncWithFirestoreOnLogin(() => {})');
  assert.equal(res.status, 'needs_owner');
  assert.equal(db.batchSizes.length, 0);
  assert.equal(db.data.has(`${W}/meta/main`), false);
});

test('ترحيل: لو التحقق فشل (سجل ما اتكتبش) علامة الإصدار ما بتتكتبش', async () => {
  const { run, db, ctx } = loadApp();
  db.data.set(W, realState());
  run('state = createDefaultState()');
  // نخلّي الـ batch يبلع الكتابة من غير ما يكتب فعلاً
  db.batch = () => ({ set() {}, delete() {}, commit: async () => {} });
  const res = await run('syncWithFirestoreOnLogin(() => {})');
  assert.equal(res.status, 'error');
  assert.equal(db.data.has(`${W}/meta/main`), false);
});

test('ترحيل: سحابة فاضية وجهاز عليه بيانات حقيقية = البيانات بتترفع (kind=local)', async () => {
  const { run, db } = loadApp();
  run(`state = normalizeState(${JSON.stringify(realState())})`);
  const res = await run('syncWithFirestoreOnLogin(() => {})');
  assert.equal(res.migrated.kind, 'local');
  assert.deepEqual(ids(db, 'bookings'), ['b1', 'b2']);
});

test('ترحيل: سحابة فاضية وجهاز تجريبي = ما بيترفعش أي حاجة تجريبية', async () => {
  const { run, db } = loadApp();
  run('state = createDefaultState()');
  await run('syncWithFirestoreOnLogin(() => {})');
  assert.deepEqual(ids(db, 'bookings'), []);
  assert.deepEqual(ids(db, 'suppliers'), []);
});

// ---------- الكتابة والحذف ----------
async function readyApp(opts) {
  const app = loadApp(opts);
  app.db.data.set(W, realState());
  app.db.data.set(`${W}/meta/main`, { schemaVersion: 2 });
  for (const b of realState().bookings) app.db.data.set(`${W}/bookings/${b.id}`, { ...b, _u: 1 });
  for (const s of realState().suppliers) app.db.data.set(`${W}/suppliers/${s.id}`, { ...s, _u: 1 });
  for (const h of realState().hotels) app.db.data.set(`${W}/hotels/${h.id}`, { ...h, _u: 1 });
  app.db.data.set(`${W}/meta/settings`, { companyName: 'شركة', _u: 1 });
  app.run(`state = normalizeState(${JSON.stringify(realState())})`);
  const res = await app.run('syncWithFirestoreOnLogin(() => { globalThis.__renders = (globalThis.__renders||0)+1; })');
  assert.equal(res.status, 'ready');
  await tick();
  return app;
}

test('حجز جديد بيترفع كوثيقة لوحده، والباقي ما بيتلمسش', async () => {
  const { run, db } = await readyApp();
  const before = db.batchSizes.length;
  run(`state.bookings.push({ id: 'b3', customer: 'جديد', payments: [] })`);
  await run('saveState()');
  await tick();
  assert.equal(db.data.get(`${W}/bookings/b3`).customer, 'جديد');
  assert.ok(db.data.get(`${W}/bookings/b3`)._u > 0);
  assert.equal(db.batchSizes.at(-1), 1, 'لازم يرفع الحجز المتغير بس');
  assert.equal(db.batchSizes.length, before + 1);
});

test('حذف حجز بيتحذف من السحابة (مش بيرجع تاني)', async () => {
  const { run, db } = await readyApp();
  run(`state.bookings = state.bookings.filter(b => b.id !== 'b1')`);
  await run('saveState()');
  await tick();
  assert.equal(db.data.has(`${W}/bookings/b1`), false);
  assert.equal(db.data.has(`${W}/bookings/b2`), true);
});

test('دفعة جديدة = وثيقة مستقلة في payments، ووثيقة الحجز ما بتتغيرش', async () => {
  const { run, db } = await readyApp();
  run(`state.bookings.find(b => b.id === 'b2').payments.push({ id: 'p1', amount: 500 })`);
  await run('saveState()');
  await tick();
  const p = db.data.get(`${W}/payments/p1`);
  assert.equal(p.amount, 500);
  assert.equal(p.bookingId, 'b2');
  assert.equal(db.batchSizes.at(-1), 1);
  assert.equal((db.data.get(`${W}/bookings/b2`).payments || []).length, 0, 'الدفعات ما تتخزنش جوه الحجز');
});

test('دفعتين من جهازين على نفس الحجز: الاتنين بيفضلوا (مفيش ضياع)', async () => {
  const { run, J, db } = await readyApp();
  run(`state.bookings.find(b => b.id === 'b2').payments.push({ id: 'mine', amount: 100 })`);
  await run('saveState()');
  await tick();
  db.remoteSet(`${W}/payments/theirs`, { id: 'theirs', bookingId: 'b2', amount: 250, _u: 99 });
  await tick();
  assert.deepEqual(J(`state.bookings.find(b => b.id === 'b2').payments.map(p => p.id).sort()`), ['mine', 'theirs']);
  assert.equal(db.data.has(`${W}/payments/mine`), true);
});

test('حذف دفعة بيتحذف من السحابة، وحذف دفعة من جهاز تاني بيتطبق محلياً', async () => {
  const { run, J, db } = await readyApp();
  run(`state.bookings.find(b => b.id === 'b2').payments.push({ id: 'p1', amount: 1 }, { id: 'p2', amount: 2 })`);
  await run('saveState()');
  await tick();
  run(`state.bookings.find(b => b.id === 'b2').payments = state.bookings.find(b => b.id === 'b2').payments.filter(p => p.id !== 'p1')`);
  await run('saveState()');
  await tick();
  assert.equal(db.data.has(`${W}/payments/p1`), false);
  db.remoteDelete(`${W}/payments/p2`);
  await tick();
  assert.deepEqual(J(`state.bookings.find(b => b.id === 'b2').payments`), []);
});

test('دفعة وصلت قبل حجزها: بتتعلّق وتتربط أول ما الحجز يوصل', async () => {
  const app = loadApp();
  app.db.data.set(`${W}/meta/main`, { schemaVersion: 2 });
  app.db.data.set(`${W}/payments/px`, { id: 'px', bookingId: 'late', amount: 70, _u: 5 });
  app.run(`state = normalizeState(${JSON.stringify(realState({ bookings: [] }))})`);
  await app.run('syncWithFirestoreOnLogin(() => {})');
  await tick();
  assert.deepEqual(app.J('state.bookings'), []);
  app.db.remoteSet(`${W}/bookings/late`, { id: 'late', customer: 'متأخر', _u: 6 });
  await tick();
  assert.deepEqual(app.J(`state.bookings.find(b => b.id === 'late').payments.map(p => p.id)`), ['px']);
});

test('حذف حجز بيحذف دفعاته من السحابة كمان', async () => {
  const { run, db } = await readyApp();
  run(`state.bookings.find(b => b.id === 'b2').payments.push({ id: 'p1', amount: 1 })`);
  await run('saveState()');
  await tick();
  run(`state.bookings = state.bookings.filter(b => b.id !== 'b2')`);
  await run('saveState()');
  await tick();
  assert.equal(db.data.has(`${W}/payments/p1`), false);
});

test('ترحيل: دفعات الحجوزات القديمة بتتحول لوثائق payments بـ id ثابت لو ناقص', async () => {
  const { run, db } = loadApp();
  db.data.set(W, realState({ bookings: [{ id: 'bk', payments: [{ amount: 5 }, { id: 'keep', amount: 6 }] }] }));
  run('state = createDefaultState()');
  await run('syncWithFirestoreOnLogin(() => {})');
  assert.deepEqual(ids(db, 'payments'), ['keep', 'pay_bk_0']);
  assert.equal(db.data.get(`${W}/payments/pay_bk_0`).bookingId, 'bk');
  assert.equal(db.data.get(`${W}/bookings/bk`).payments, undefined);
});

test('نسخة السحابة الكاملة بترجّع الدفعات جوه حجوزاتها', async () => {
  const { run } = await readyApp();
  run(`state.bookings.find(b => b.id === 'b1').payments.push({ id: 'pp', amount: 9 })`);
  await run('saveState()');
  await tick();
  const b = JSON.parse(JSON.stringify(await run('exportCloudBackup()')));
  assert.deepEqual(b.bookings.find(x => x.id === 'b1').payments.map(p => p.id), ['pp']);
});

test('حفظ من غير تغيير = مفيش كتابة للسحابة', async () => {
  const { run, db } = await readyApp();
  const before = db.batchSizes.length;
  await run('saveState()');
  await tick();
  assert.equal(db.batchSizes.length, before);
});

test('تغيير الإعدادات بيروح meta/settings', async () => {
  const { run, db } = await readyApp();
  run(`state.settings.companyName = 'اسم جديد'`);
  await run('saveState()');
  await tick();
  assert.equal(db.data.get(`${W}/meta/settings`).companyName, 'اسم جديد');
});

test('لوجو أكبر من حد السحابة: بيتحفظ محلياً ويظهر تنبيه، وما بيترفعش', async () => {
  const { run, db, toasts, store } = await readyApp();
  run(`state.settings.logoDataUrl = 'data:image/png;base64,' + 'A'.repeat(1.5 * 1024 * 1024)`);
  await run('saveState()');
  await tick();
  assert.equal(db.data.get(`${W}/meta/settings`).logoDataUrl, undefined);
  assert.ok(toasts.some(t => t[1] === 'error'));
  assert.ok(store['masayef_pro_local_v1']);
});

test('فشل الرفع: البيانات تتحفظ محلياً ويظهر تنبيه خطأ، والواجهة ما بتتعلقش', async () => {
  const { run, db, toasts, store } = await readyApp();
  db.failWrites = true;
  run(`state.bookings.push({ id: 'b9', payments: [] })`);
  await run('saveState()');
  await tick();
  assert.ok(store['masayef_pro_local_v1'].includes('b9'));
  assert.ok(toasts.some(t => t[1] === 'error'));
});

test('تعديلات كتيرة (>400 سجل) بتتقسم على batches', async () => {
  const { run, db } = await readyApp();
  run(`for (let i = 0; i < 950; i++) state.bookings.push({ id: 'bulk' + i, payments: [] })`);
  await run('saveState()');
  await tick();
  assert.ok(db.batchSizes.slice(-3).every(n => n <= 400));
  assert.equal(ids(db, 'bookings').length, 952);
});

// ---------- الاستقبال من أجهزة تانية ----------
test('حذف من جهاز تاني بيتطبق محلياً ويعمل render', async () => {
  const { run, J, db } = await readyApp();
  db.remoteDelete(`${W}/bookings/b1`);
  await tick();
  assert.deepEqual(J('state.bookings.map(b => b.id)'), ['b2']);
  assert.ok(run('globalThis.__renders') >= 1);
});

test('إضافة وتعديل من جهاز تاني بيتطبقوا محلياً', async () => {
  const { run, J, db } = await readyApp();
  db.remoteSet(`${W}/bookings/b7`, { id: 'b7', customer: 'بعيد', payments: [], _u: 5 });
  db.remoteSet(`${W}/bookings/b2`, { id: 'b2', customer: 'منى معدّل', payments: [], _u: 9 });
  await tick();
  assert.deepEqual(J('state.bookings.map(b => b.id).sort()'), ['b1', 'b2', 'b7']);
  assert.equal(run(`state.bookings.find(b => b.id === 'b2').customer`), 'منى معدّل');
});

test('صدى كتابتنا المحلية (hasPendingWrites) ما بيكرر ولا بيرجّع نسخة قديمة', async () => {
  const { run, J } = await readyApp();
  run(`state.bookings.find(b => b.id === 'b1').customer = 'تعديل محلي'`);
  await run('saveState()');
  await tick();
  assert.equal(run(`state.bookings.find(b => b.id === 'b1').customer`), 'تعديل محلي');
  assert.equal(J('state.bookings.filter(b => b.id === "b1")').length, 1);
});

test('تعديل أقدم جاي من السحابة ما بيكتبش فوق تعديل محلي أحدث', async () => {
  const { run, db } = await readyApp();
  run(`state.bookings.find(b => b.id === 'b2').customer = 'أحدث محلياً'`);
  await run('saveState()');
  await tick();
  db.remoteSet(`${W}/bookings/b2`, { id: 'b2', customer: 'قديم', payments: [], _u: 2 });
  await tick();
  assert.equal(run(`state.bookings.find(b => b.id === 'b2').customer`), 'أحدث محلياً');
});

// ---------- التسوية الأولى (offline ثم online) ----------
test('جهاز كان أوفلاين: حجز جديد محلي (عمره ما اتزامن) بيترفع بدل ما يتمسح', async () => {
  const app = loadApp();
  app.db.data.set(`${W}/meta/main`, { schemaVersion: 2 });
  app.db.data.set(`${W}/bookings/b1`, { id: 'b1', payments: [], _u: 1 });
  app.run(`state = normalizeState(${JSON.stringify(realState({ bookings: [{ id: 'b1', payments: [], _u: 1 }, { id: 'offline_new', payments: [] }] }))})`);
  app.run(`localStorage.setItem('masayef_pro_synced_ids_v2', JSON.stringify({ bookings: ['b1'] }))`);
  await app.run('syncWithFirestoreOnLogin(() => {})');
  await tick();
  assert.equal(app.db.data.has(`${W}/bookings/offline_new`), true);
  assert.ok(app.run(`state.bookings.some(b => b.id === 'offline_new')`));
});

test('جهاز غاب: سجل كان متزامن واتحذف من جهاز تاني بيتشال محلياً ومش بيرجع للسحابة', async () => {
  const app = loadApp();
  app.db.data.set(`${W}/meta/main`, { schemaVersion: 2 });
  app.db.data.set(`${W}/bookings/b1`, { id: 'b1', payments: [], _u: 1 });
  app.run(`state = normalizeState(${JSON.stringify(realState({ bookings: [{ id: 'b1', payments: [], _u: 1 }, { id: 'deleted_elsewhere', payments: [], _u: 1 }] }))})`);
  app.run(`localStorage.setItem('masayef_pro_synced_ids_v2', JSON.stringify({ bookings: ['b1', 'deleted_elsewhere'] }))`);
  await app.run('syncWithFirestoreOnLogin(() => {})');
  await tick();
  assert.equal(app.run(`state.bookings.some(b => b.id === 'deleted_elsewhere')`), false);
  assert.equal(app.db.data.has(`${W}/bookings/deleted_elsewhere`), false);
});

test('بيانات تجريبية محلية بتتستبدل ببيانات السحابة (ما بتترفعش ولا بتختلط)', async () => {
  const app = loadApp();
  app.db.data.set(`${W}/meta/main`, { schemaVersion: 2 });
  app.db.data.set(`${W}/bookings/real1`, { id: 'real1', payments: [], _u: 3 });
  app.run('state = createDefaultState()');
  await app.run('syncWithFirestoreOnLogin(() => {})');
  await tick();
  assert.deepEqual(ids(app.db, 'bookings'), ['real1']);
  assert.deepEqual(app.J('state.bookings.map(b => b.id)'), ['real1']);
});

// ---------- أوفلاين وصلاحيات ----------
test('مفيش نت وقت التشغيل: لو الجهاز اشتغل بنظام v2 قبل كده بيكمل محلياً، وإلا بيبلّغ offline', async () => {
  const a = loadApp();
  a.db.failReads = Object.assign(new Error('offline'), { code: 'unavailable' });
  assert.equal((await a.run('syncWithFirestoreOnLogin(() => {})')).status, 'offline');
  const b = loadApp();
  b.run(`localStorage.setItem('masayef_pro_schema_ok', '2')`);
  b.db.failReads = Object.assign(new Error('offline'), { code: 'unavailable' });
  const r = await b.run('syncWithFirestoreOnLogin(() => {})');
  assert.equal(r.status, 'ready');
});

test('permission-denied وقت قراءة علامة الإصدار = denied', async () => {
  const a = loadApp({ email: 'x@gmail.com', owner: false });
  a.db.failReads = Object.assign(new Error('no'), { code: 'permission-denied' });
  assert.equal((await a.run('syncWithFirestoreOnLogin(() => {})')).status, 'denied');
});

test('stopCloudSync: بعد الإيقاف التغييرات مش بترفع ولا بتستقبل', async () => {
  const { run, db } = await readyApp();
  run('stopCloudSync()');
  run(`state.bookings.push({ id: 'after_stop', payments: [] })`);
  await run('saveState()');
  await tick();
  assert.equal(db.data.has(`${W}/bookings/after_stop`), false);
});

// ---------- الصلاحيات ----------
test('saveAllowedEmails: بيكتب في المسار الجديد وبيعمل مرآة في config/access القديم', async () => {
  const { run, db } = loadApp();
  await run(`saveAllowedEmails(['a@x.com', 'b@x.com'])`);
  assert.deepEqual(db.data.get(`${W}/meta/access`).allowed, ['a@x.com', 'b@x.com']);
  assert.deepEqual(db.data.get('config/access').allowed, ['a@x.com', 'b@x.com']);
});

test('checkAccess: لو القائمة الجديدة مش موجودة بيرجع للقديمة (فترة الانتقال)', async () => {
  const { run, db } = loadApp({ email: 'sales@gmail.com', owner: false });
  db.data.set('config/access', { owner: 'ggargabela@gmail.com', allowed: ['sales@gmail.com'] });
  assert.equal((await run(`checkAccess({ email: 'sales@gmail.com' })`)).ok, true);
  assert.equal((await run(`checkAccess({ email: 'other@gmail.com' })`)).ok, false);
});

test('checkAccess: لما القائمة الجديدة موجودة هي اللي بتحكم (الإزالة منها = رفض)', async () => {
  const { run, db } = loadApp({ email: 'sales@gmail.com', owner: false });
  db.data.set(`${W}/meta/access`, { owner: 'ggargabela@gmail.com', allowed: [] });
  db.data.set('config/access', { owner: 'ggargabela@gmail.com', allowed: ['sales@gmail.com'] });
  assert.equal((await run(`checkAccess({ email: 'sales@gmail.com' })`)).ok, false);
});

// ---------- معلومات المالك والنسخة الاحتياطية ----------
test('exportCloudBackup: بيرجّع كل السجلات من السحابة مباشرة', async () => {
  const { run } = await readyApp();
  const b = JSON.parse(JSON.stringify(await run('exportCloudBackup()')));
  assert.deepEqual(b.bookings.map(x => x.id).sort(), ['b1', 'b2']);
  assert.equal(b.settings.companyName, 'شركة');
  assert.equal(b.schemaVersion, 2);
});

test('loadWorkspaceInfo: بيعرض حالة الترحيل ووجود النسخة القديمة', async () => {
  const { run } = await readyApp();
  const info = JSON.parse(JSON.stringify(await run('loadWorkspaceInfo()')));
  assert.equal(info.workspaceId, 'temo_main');
  assert.equal(info.schemaVersion, 2);
  assert.equal(info.legacyBackupExists, true);
});

test('firestore.rules: عزل مساحات العمل وحماية النسخة القديمة', () => {
  const rules = read('firestore.rules');
  assert.ok(/function isMember\(wid\)/.test(rules));
  assert.ok(/allow read: if isMember\(wid\);\s*allow write: if false;/.test(rules), 'الوثيقة القديمة قراءة فقط');
  assert.ok(rules.includes("'bookings', 'suppliers', 'salesReps', 'hotels', 'settlements', 'payouts', 'extraCustomers', 'payments'"));
  const m = read('js/storage.js').match(/CLOUD_COLLECTIONS = \[([^\]]+)\]/)[1].replace(/\s/g, '');
  assert.ok(rules.replace(/\s/g, '').includes(m), 'قائمة الكوليكشنز في الكود لازم تطابق القواعد');
});


// ---------- الشركات المتعددة ----------
test('createWorkspace: بيعمل مساحة منفصلة (صلاحيات + إعدادات + علامة إصدار + فهرس) بإيميلات المدير', async () => {
  const { run, db } = loadApp();
  const r = JSON.parse(JSON.stringify(await run(`createWorkspace('شركة النيل', [' Manager@Gmail.com ', 'manager@gmail.com', 'ggargabela@gmail.com'])`)));
  assert.match(r.id, /^co_/);
  assert.deepEqual(r.members, ['manager@gmail.com']);
  const base = `workspaces/${r.id}`;
  assert.deepEqual(db.data.get(`${base}/meta/access`).allowed, ['manager@gmail.com']);
  assert.equal(db.data.get(`${base}/meta/settings`).companyName, 'شركة النيل');
  assert.equal(db.data.get(`${base}/meta/main`).schemaVersion, 2);
  assert.equal(db.data.get(`directory/${r.id}`).name, 'شركة النيل');
  assert.equal(db.data.has('workspaces/temo_main/meta/access'), false, 'الشركة الأولى ما اتلمستش');
});

test('createWorkspace: غير المالك أو اسم فاضي أو إيميل غلط = رفض', async () => {
  const a = loadApp({ email: 'x@gmail.com', owner: false });
  await assert.rejects(() => a.run(`createWorkspace('س', [])`));
  const b = loadApp();
  await assert.rejects(() => b.run(`createWorkspace('  ', [])`));
  await assert.rejects(() => b.run(`createWorkspace('س', ['not-an-email'])`));
});

test('checkAccess: المدير بيلاقي شركته من الفهرس (حتى لو مش في قائمة الشركة الأولى)', async () => {
  const { run, db } = loadApp({ email: 'mgr@gmail.com', owner: false });
  db.data.set('directory/co_abc', { name: 'ب', members: ['mgr@gmail.com'] });
  db.data.set('directory/co_other', { name: 'ج', members: ['someone@gmail.com'] });
  const r = JSON.parse(JSON.stringify(await run(`checkAccess({ email: 'MGR@gmail.com' })`)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.workspaces, ['co_abc']);
});

test('checkAccess: إيميل مش في أي شركة ولا في القائمة القديمة = مرفوض', async () => {
  const { run } = loadApp({ email: 'x@gmail.com', owner: false });
  assert.equal((await run(`checkAccess({ email: 'x@gmail.com' })`)).ok, false);
});

test('setWorkspace + pickWorkspaceFor: المدير بيفتح شركته، والمالك آخر شركة اشتغل عليها', async () => {
  const { run } = loadApp({ owner: false, email: 'm@gmail.com' });
  assert.equal(run(`pickWorkspaceFor({ isOwner: false, workspaces: ['co_z'] })`), 'co_z');
  assert.equal(run(`pickWorkspaceFor({ isOwner: false })`), 'temo_main');
  run(`currentUserIsOwner = true; setWorkspace('co_q')`);
  assert.equal(run(`pickWorkspaceFor({ isOwner: true })`), 'co_q');
  assert.equal(run('fbWsRef.path'), 'workspaces/co_q');
  assert.equal(run('fbLegacyAccessRef'), null);
});

test('عزل الشركات محلياً: فتح شركة تانية بيمسح بيانات الأولى المحلية ومش بيرفعها للتانية', async () => {
  const { run, db, J } = loadApp();
  run(`state = normalizeState(${JSON.stringify(realState())})`);
  await run('saveLocalOnly()');
  run(`localStorage.setItem('masayef_pro_local_ws', 'temo_main')`);
  db.data.set('workspaces/co_new/meta/main', { schemaVersion: 2 });
  await run(`claimWorkspaceLocal('co_new')`);
  assert.deepEqual(J('state.bookings'), []);
  assert.equal(run('hasDemoData(state)'), false, 'شركة جديدة لازم تبدأ فاضية مش ببيانات تجريبية');
  run(`setWorkspace('co_new')`);
  await run('loadState()');
  await run('syncWithFirestoreOnLogin(() => {})');
  await tick();
  assert.deepEqual(ids(db, 'bookings'), [], 'بيانات الشركة الأولى اترفعت للتانية!');
  assert.equal(db.data.has('workspaces/co_new/bookings/b1'), false);
});

test('claimWorkspaceLocal: نفس الشركة = البيانات المحلية بتفضل', async () => {
  const { run, J } = loadApp();
  run(`state = normalizeState(${JSON.stringify(realState())})`);
  await run('saveLocalOnly()');
  await run(`claimWorkspaceLocal('temo_main')`);
  assert.equal(J('state.bookings').length, 2);
});

test('بيانات شركتين في السحابة منفصلة تماماً: تعديل في B ما بيظهرش في A', async () => {
  const { run, db } = await readyApp();
  db.data.set('workspaces/co_b/meta/main', { schemaVersion: 2 });
  db.data.set('workspaces/co_b/bookings/zz', { id: 'zz', _u: 1 });
  assert.equal(run('state.bookings.some(b => b.id === "zz")'), false);
});

test('saveAllowedEmails لشركة معينة: بيكتب meta/access بتاعتها وفهرسها، ومش بيلمس config القديمة', async () => {
  const { run, db } = loadApp();
  db.data.set('directory/co_x', { name: 'س', members: [] });
  await run(`saveAllowedEmails(['a@x.com'], 'co_x')`);
  assert.deepEqual(db.data.get('workspaces/co_x/meta/access').allowed, ['a@x.com']);
  assert.deepEqual(db.data.get('directory/co_x').members, ['a@x.com']);
  assert.equal(db.data.get('directory/co_x').name, 'س', 'الاسم لازم يفضل');
  assert.equal(db.data.has('config/access'), false);
});

test('listWorkspaces: بيعمل فهرس الشركة الأولى لو ناقص بقائمة الإيميلات القديمة، ويرجّع كل الشركات', async () => {
  const { run, db } = loadApp();
  db.data.set('config/access', { owner: 'ggargabela@gmail.com', allowed: ['old@gmail.com'] });
  await run(`createWorkspace('شركة ٢', ['n@gmail.com'])`);
  const list = JSON.parse(JSON.stringify(await run('listWorkspaces()')));
  assert.equal(list[0].id, 'temo_main');
  assert.deepEqual(list[0].members, ['old@gmail.com']);
  assert.equal(list.length, 2);
  assert.equal(list[1].name, 'شركة ٢');
});

test('firestore.rules: فهرس الشركات للمالك فقط كتابةً، وقراءة العضو لشركته بس', () => {
  const rules = read('firestore.rules');
  assert.ok(/match \/directory\/\{wid\}[\s\S]*allow write: if isOwner\(\)/.test(rules));
  assert.ok(/request\.auth\.token\.email in resource\.data\.members/.test(rules));
});
