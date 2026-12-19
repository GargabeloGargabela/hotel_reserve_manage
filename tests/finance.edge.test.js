// تيستات الحالات الحدّية لمنطق الحسابات.
// التيستات اللي اسمها يبدأ بـ "BUG:" بتوصف سلوك المفروض يكون صح؛ لو فشلت يبقى فيه مشكلة حقيقية في الكود.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getBookingFinancials,
  getSupplierSummary,
  getRepSummary,
  getChannelTotals,
  getAggregatedCustomers
} = require('../js/finance.js');

const base = () => ({
  suppliers: [{ id: 's1' }],
  salesReps: [{ id: 'r1', rate: 50 }],
  bookings: [],
  settlements: [],
  payouts: [],
  extraCustomers: []
});

const bk = (over = {}) => ({
  id: 'b', customerName: 'عميل', customerPhone: '01000000001', hotel: 'ه',
  checkIn: '2026-12-20', supplierId: 's1', sellerId: 'owner',
  sellPrice: 1000, costPrice: 800, status: 'confirmed', payments: [], ...over
});

// ---------- سلوك سليم (لازم ينجح) ----------
test('عمولة سالبة (البيع أقل من التكلفة) بتظهر كخسارة على تيمو', () => {
  const f = getBookingFinancials(bk({ sellPrice: 1000, costPrice: 1200 }), base());
  assert.equal(f.commission, -200);
  assert.equal(f.ownerComm, -200);
});

test('تقريب عمولة السيلز: المجموع ownerComm + repComm = العمولة دايماً', () => {
  const st = base();
  st.salesReps[0].rate = 33;
  const f = getBookingFinancials(bk({ sellerId: 'r1', sellPrice: 1001, costPrice: 1000 }), st);
  assert.equal(f.ownerComm + f.repComm, f.commission);
});

test('الدفعات بقيم نصية أو فاسدة ما بتكسرش الحساب', () => {
  const f = getBookingFinancials(bk({ payments: [{ amount: '500', method: 'owner_cash' }, { amount: 'abc', method: 'owner_cash' }] }), base());
  assert.equal(f.paidTotal, 500);
});

test('دفع زيادة عن السعر بيطلع متبقي بالسالب (مش بيتمنع)', () => {
  const f = getBookingFinancials(bk({ payments: [{ amount: 1500, method: 'owner_cash' }] }), base());
  assert.equal(f.remainingOnCustomer, -500);
});

test('قناة دفع مجهولة ما بتتحسبش في إجمالي القنوات', () => {
  const st = base();
  st.bookings.push(bk({ payments: [{ amount: 100, method: 'paypal' }] }));
  const ch = getChannelTotals(st);
  assert.equal(Object.values(ch).reduce((a, b) => a + b, 0), 0);
});

// ---------- مشاكل حقيقية ----------
test('BUG: حجز ملغي دفع فيه العميل دايركت للمتعاقد لازم يظهر في حساب المتعاقد (فلوس عنده)', () => {
  const st = base();
  st.bookings.push(bk({ status: 'cancelled', payments: [{ amount: 1000, method: 'direct_supplier_bank' }] }));
  const s = getSupplierSummary('s1', st);
  // المتعاقد استلم 1000 ج من عميل الحجز الملغي، المفروض يتسجل عليه كرصيد ليك عنده (أو مستردّ للعميل)
  assert.equal(s.netBalance, -1000);
});

test('BUG: حجز ملغي عليه دفعات لازم يظهر مبلغ مردود للعميل (refund due)', () => {
  const f = getBookingFinancials(bk({ status: 'cancelled', payments: [{ amount: 400, method: 'owner_instapay' }] }), base());
  assert.ok('refundDue' in f && f.refundDue === 400, 'لا يوجد حقل refundDue للمبالغ المدفوعة على حجز ملغي');
});

test('FIXED: تغيير نسبة السيلز بعدين ما بيغيّرش عمولة الحجوزات القديمة (نسبة مثبّتة في الحجز)', () => {
  const st = base();
  const b = bk({ sellerId: 'r1', sellPrice: 2000, costPrice: 1000, repRate: 50 }); // repRate بيتثبّت وقت الحجز
  const before = getBookingFinancials(b, st).repComm; // 500
  st.salesReps[0].rate = 70;
  const after = getBookingFinancials(b, st).repComm;
  assert.equal(after, before, 'نسبة العمولة لازم تتثبّت وقت الحجز (snapshot)');
});

test('BUG: نسبة سيلز = 0% بترجع 50% بدل 0 (Number(rate) || 50)', () => {
  const st = base();
  st.salesReps[0].rate = 0;
  const f = getBookingFinancials(bk({ sellerId: 'r1', sellPrice: 2000, costPrice: 1000 }), st);
  assert.equal(f.repComm, 0);
});

test('BUG: عمولة سيلز اتحذف من القائمة بتتحسب 50% بصمت بدل ما تنبّه', () => {
  const st = base();
  st.salesReps = [];
  const f = getBookingFinancials(bk({ sellerId: 'r1', sellPrice: 2000, costPrice: 1000 }), st);
  assert.equal(f.repComm, 0, 'سيلز غير موجود لازم ما ياخدش عمولة مجهولة المصدر');
});

test('BUG: صرف عمولة أكتر من المستحق بيظهر رصيد سالب بدل ما يتمنع/يتنبّه', () => {
  const st = base();
  st.salesReps[0].rate = 50;
  st.bookings.push(bk({ sellerId: 'r1', sellPrice: 2000, costPrice: 1000 })); // 500 مستحق
  st.payouts.push({ repId: 'r1', amount: 800 });
  const r = getRepSummary('r1', st);
  assert.equal(r.overpaid, 300, 'لازم الواجهة تعرف إن اتصرف 300 زيادة');
});

test('القنوات بتحسب الفلوس المستلمة فعلاً حتى لو الحجز اتلغى (والمردود بيظهر في refundDue)', () => {
  const st = base();
  st.bookings.push(bk({ status: 'cancelled', payments: [{ amount: 700, method: 'owner_cash' }] }));
  const ch = getChannelTotals(st);
  // باقي الداشبورد (المبيعات/المتبقي) بيستبعد الحجز الملغي، لكن القنوات بتعرض 700 كاش كأنه تحصيل عادي
  assert.equal(ch.owner_cash, 700);
  assert.equal(getBookingFinancials(st.bookings[0], st).refundDue, 700);
});

test('BUG: عميل بدون اسم وبدون موبايل بيكسر getAggregatedCustomers', () => {
  const st = base();
  st.bookings.push(bk({ customerName: undefined, customerPhone: '' }));
  assert.doesNotThrow(() => getAggregatedCustomers(st));
});

test('عدد الحجوزات الفعلية للعميل (activeBookingsCount) بيستبعد الملغي', () => {
  const st = base();
  st.bookings.push(bk({ id: 'a' }), bk({ id: 'b', status: 'cancelled' }));
  const c = getAggregatedCustomers(st)[0];
  assert.equal(c.activeBookingsCount, 1);
  assert.equal(c.bookingsCount, 2);
});

test('BUG (بسيط): نفس العميل بدون موبايل بإملاء مختلف (أحمد/احمد) بيظهر كعميلين', () => {
  const st2 = base();
  st2.bookings.push(bk({ id: 'a', customerName: 'أحمد', customerPhone: '' }), bk({ id: 'b', customerName: 'احمد', customerPhone: '' }));
  assert.equal(getAggregatedCustomers(st2).length, 1, 'أحمد/احمد لازم يتعاملوا كعميل واحد');
});
