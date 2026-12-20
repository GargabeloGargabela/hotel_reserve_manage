// اختبارات قواعد Firestore الحقيقية على Firebase Emulator (مش وهمي).
// التشغيل: npm run test:rules   (محتاج Java + npm install، الشرح في README)
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, deleteDoc, collection, getDocs, query, where } = require('firebase/firestore');

const OWNER = 'ggargabela@gmail.com';
const A = 'a@x.com';        // مدير شركة co_a
const B = 'b@x.com';        // مدير شركة co_b
const LEGACY = 'legacy@gmail.com'; // عضو في القائمة القديمة للشركة الأولى
const STRANGER = 'stranger@gmail.com';

let env;

const as = (email, verified = true) =>
  env.authenticatedContext('uid_' + email, { email, email_verified: verified }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'masayef-rules-test',
    firestore: { rules: fs.readFileSync(path.join(__dirname, '..', '..', 'firestore.rules'), 'utf8') }
  });
});
test.after(async () => { if (env) await env.cleanup(); });

test.beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const put = (p, d) => setDoc(doc(db, p), d);
    await put('config/access', { owner: OWNER, allowed: [LEGACY] });
    await put('directory/temo_main', { name: 'الأولى', members: [LEGACY] });
    await put('directory/co_a', { name: 'أ', members: [A] });
    await put('directory/co_b', { name: 'ب', members: [B] });
    // الشركة الأولى (نظام قديم + جديد)
    await put('workspaces/temo_main', { bookings: [] });
    await put('workspaces/temo_main/meta/access', { owner: OWNER, allowed: [LEGACY] });
    await put('workspaces/temo_main/meta/main', { schemaVersion: 2 });
    await put('workspaces/temo_main/bookings/m1', { id: 'm1' });
    // شركتين جداد
    for (const [wid, mgr] of [['co_a', A], ['co_b', B]]) {
      await put(`workspaces/${wid}/meta/access`, { owner: OWNER, allowed: [mgr] });
      await put(`workspaces/${wid}/meta/main`, { schemaVersion: 2 });
      await put(`workspaces/${wid}/meta/settings`, { companyName: wid });
      await put(`workspaces/${wid}/bookings/b1`, { id: 'b1' });
      await put(`workspaces/${wid}/payments/p1`, { id: 'p1', bookingId: 'b1' });
    }
    // مساحة من غير meta/access (فترة الانتقال): بتعتمد على القائمة القديمة
    await put('workspaces/temo_legacy/bookings/x1', { id: 'x1' });
  });
});

// ---------- من غير تسجيل / إيميل غير موثّق ----------
test('زائر من غير تسجيل: كل حاجة مرفوضة', async () => {
  const db = anon();
  await assertFails(getDoc(doc(db, 'workspaces/co_a/bookings/b1')));
  await assertFails(getDoc(doc(db, 'directory/co_a')));
  await assertFails(getDoc(doc(db, 'config/access')));
});

test('إيميل مدير صح لكن غير موثّق (email_verified=false): مرفوض', async () => {
  const db = as(A, false);
  await assertFails(getDoc(doc(db, 'workspaces/co_a/bookings/b1')));
  await assertFails(getDocs(query(collection(db, 'directory'), where('members', 'array-contains', A))));
});

test('حساب غريب موثّق مش في أي قائمة: مرفوض في كل المسارات', async () => {
  const db = as(STRANGER);
  for (const p of ['workspaces/co_a/bookings/b1', 'workspaces/co_b/payments/p1', 'workspaces/temo_main/bookings/m1',
    'workspaces/co_a/meta/settings', 'workspaces/co_a/meta/access', 'workspaces/co_a/meta/main', 'workspaces/temo_main', 'config/access']) {
    await assertFails(getDoc(doc(db, p)));
  }
  await assertFails(setDoc(doc(db, 'workspaces/co_a/bookings/hack'), { id: 'hack' }));
});

// ---------- المالك ----------
test('المالك: يقرأ ويكتب كل الشركات ويعدّل الصلاحيات والفهرس', async () => {
  const db = as(OWNER);
  await assertSucceeds(getDoc(doc(db, 'workspaces/co_a/bookings/b1')));
  await assertSucceeds(setDoc(doc(db, 'workspaces/co_b/bookings/new'), { id: 'new' }));
  await assertSucceeds(setDoc(doc(db, 'workspaces/co_a/meta/access'), { owner: OWNER, allowed: [A, 'second@x.com'] }));
  await assertSucceeds(setDoc(doc(db, 'directory/co_c'), { name: 'ج', members: ['c@x.com'] }));
  await assertSucceeds(setDoc(doc(db, 'workspaces/co_c/meta/main'), { schemaVersion: 2 }));
  await assertSucceeds(setDoc(doc(db, 'config/access'), { owner: OWNER, allowed: [LEGACY, 'n@x.com'] }));
});

test('المالك: بيقرأ الفهرس كله (list بدون فلتر)', async () => {
  const snap = await assertSucceeds(getDocs(collection(as(OWNER), 'directory')));
  if (snap.size !== 3) throw new Error('المفروض 3 شركات، لقيت ' + snap.size);
});

test('إيميل المالك بحروف كبيرة في التوكن: برضه مالك', async () => {
  await assertSucceeds(getDoc(doc(as('GGargabela@Gmail.com'), 'workspaces/co_a/bookings/b1')));
});

// ---------- مدير شركة (A) ----------
test('مدير A: يقرأ ويكتب ويحذف بيانات شركته (سجلات ودفعات وإعدادات)', async () => {
  const db = as(A);
  await assertSucceeds(getDoc(doc(db, 'workspaces/co_a/bookings/b1')));
  await assertSucceeds(setDoc(doc(db, 'workspaces/co_a/bookings/b2'), { id: 'b2' }));
  await assertSucceeds(setDoc(doc(db, 'workspaces/co_a/payments/p2'), { id: 'p2', bookingId: 'b2' }));
  await assertSucceeds(setDoc(doc(db, 'workspaces/co_a/meta/settings'), { companyName: 'جديد' }));
  await assertSucceeds(deleteDoc(doc(db, 'workspaces/co_a/bookings/b2')));
  await assertSucceeds(getDoc(doc(db, 'workspaces/co_a/meta/main')));
});

test('مدير A: ما يقدرش يقرأ ولا يكتب في شركة B', async () => {
  const db = as(A);
  await assertFails(getDoc(doc(db, 'workspaces/co_b/bookings/b1')));
  await assertFails(getDoc(doc(db, 'workspaces/co_b/payments/p1')));
  await assertFails(getDoc(doc(db, 'workspaces/co_b/meta/settings')));
  await assertFails(setDoc(doc(db, 'workspaces/co_b/bookings/hack'), { id: 'hack' }));
  await assertFails(deleteDoc(doc(db, 'workspaces/co_b/bookings/b1')));
});

test('مدير A: ما يقدرش يقرأ الشركة الأولى', async () => {
  await assertFails(getDoc(doc(as(A), 'workspaces/temo_main/bookings/m1')));
});

test('مدير A: ما يقدرش يعدّل قائمة الإيميلات ولا علامة الإصدار ولا الفهرس ولا القائمة القديمة', async () => {
  const db = as(A);
  await assertFails(setDoc(doc(db, 'workspaces/co_a/meta/access'), { owner: A, allowed: [A, STRANGER] }));
  await assertFails(setDoc(doc(db, 'workspaces/co_a/meta/main'), { schemaVersion: 99 }));
  await assertFails(setDoc(doc(db, 'directory/co_a'), { name: 'أ', members: [A, STRANGER] }));
  await assertFails(setDoc(doc(db, 'directory/co_x'), { name: 'x', members: [A] }));
  await assertFails(setDoc(doc(db, 'config/access'), { owner: A, allowed: [A] }));
});

test('مدير A: ما يقدرش يكتب كوليكشن غير معروف جوه شركته', async () => {
  await assertFails(setDoc(doc(as(A), 'workspaces/co_a/secrets/s1'), { x: 1 }));
});

test('مدير A: يقرأ قائمة إيميلات شركته (meta/access) لكن مش شركة تانية', async () => {
  await assertSucceeds(getDoc(doc(as(A), 'workspaces/co_a/meta/access')));
  await assertFails(getDoc(doc(as(A), 'workspaces/co_b/meta/access')));
});

test('إيميل المدير بحروف كبيرة في التوكن: بيشتغل (الفحص بيحوّله لحروف صغيرة)', async () => {
  await assertSucceeds(getDoc(doc(as('A@X.com'), 'workspaces/co_a/bookings/b1')));
});

// ---------- فهرس الشركات (directory) ----------
test('directory: المدير بيستعلم بإيميله ويرجع له شركته بس', async () => {
  const snap = await assertSucceeds(getDocs(query(collection(as(A), 'directory'), where('members', 'array-contains', A))));
  const ids = snap.docs.map(d => d.id);
  if (ids.length !== 1 || ids[0] !== 'co_a') throw new Error('المتوقع co_a بس، رجع: ' + ids.join(','));
});

test('directory: المدير ما يقدرش يستعلم بإيميل حد تاني، ولا يعمل list من غير فلتر', async () => {
  const db = as(A);
  await assertFails(getDocs(query(collection(db, 'directory'), where('members', 'array-contains', B))));
  await assertFails(getDocs(collection(db, 'directory')));
});

test('directory: المدير يقرأ وثيقة شركته بس', async () => {
  await assertSucceeds(getDoc(doc(as(A), 'directory/co_a')));
  await assertFails(getDoc(doc(as(A), 'directory/co_b')));
});

// ---------- النظام القديم والانتقال ----------
test('الوثيقة القديمة workspaces/temo_main: العضو يقرأها، ولا أحد يكتبها (حتى المالك)', async () => {
  await assertSucceeds(getDoc(doc(as(LEGACY), 'workspaces/temo_main')));
  await assertFails(setDoc(doc(as(LEGACY), 'workspaces/temo_main'), { bookings: [1] }));
  await assertFails(setDoc(doc(as(OWNER), 'workspaces/temo_main'), { bookings: [1] }));
  await assertFails(deleteDoc(doc(as(OWNER), 'workspaces/temo_main')));
});

test('الشركة الأولى: عضو القائمة بيقرأ ويكتب سجلاتها', async () => {
  const db = as(LEGACY);
  await assertSucceeds(getDoc(doc(db, 'workspaces/temo_main/bookings/m1')));
  await assertSucceeds(setDoc(doc(db, 'workspaces/temo_main/bookings/m2'), { id: 'm2' }));
});

test('انتقال: مساحة من غير meta/access بتعتمد على القائمة القديمة config/access', async () => {
  await assertSucceeds(getDoc(doc(as(LEGACY), 'workspaces/temo_legacy/bookings/x1')));
  await assertFails(getDoc(doc(as(A), 'workspaces/temo_legacy/bookings/x1')));
  await assertFails(getDoc(doc(as(STRANGER), 'workspaces/temo_legacy/bookings/x1')));
});

test('config/access القديمة: العضو يقرأها، والمالك بس يكتبها', async () => {
  await assertSucceeds(getDoc(doc(as(LEGACY), 'config/access')));
  await assertFails(getDoc(doc(as(A), 'config/access')));
  await assertFails(setDoc(doc(as(LEGACY), 'config/access'), { owner: LEGACY, allowed: [LEGACY] }));
});

test('أي مسار تاني مقفول (حتى للمالك)', async () => {
  await assertFails(setDoc(doc(as(OWNER), 'random/doc1'), { x: 1 }));
  await assertFails(getDoc(doc(as(OWNER), 'users/u1')));
});
