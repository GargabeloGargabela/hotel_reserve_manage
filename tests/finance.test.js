const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePhoneForTest,
  getBookingFinancials,
  getSupplierSummary,
  getRepSummary,
  getChannelTotals,
  getAggregatedCustomers
} = require('../js/finance.js');

const sampleState = {
  suppliers: [
    { id: 'sup_1', name: 'شركة النيل' },
    { id: 'sup_2', name: 'أبو علي للسياحة' }
  ],
  salesReps: [
    { id: 'rep_1', name: 'كريم', rate: 50 },
    { id: 'rep_2', name: 'منى', rate: 40 }
  ],
  bookings: [
    {
      id: 'b1',
      customerName: 'محمد طارق',
      customerPhone: '01011223344',
      hotel: 'سافوي شرم الشيخ',
      checkIn: '2026-12-18',
      supplierId: 'sup_1',
      sellerId: 'owner',
      sellPrice: 10000,
      costPrice: 8500,
      status: 'confirmed',
      payments: [
        { amount: 10000, method: 'direct_supplier_bank' }
      ]
    },
    {
      id: 'b2',
      customerName: 'سارة إبراهيم',
      customerPhone: '01144556677',
      hotel: 'بورتو السخنة',
      checkIn: '2026-12-24',
      supplierId: 'sup_2',
      sellerId: 'rep_1',
      sellPrice: 9000,
      costPrice: 7000,
      status: 'confirmed',
      payments: [
        { amount: 4000, method: 'owner_instapay' },
        { amount: 1000, method: 'owner_wallet' }
      ]
    },
    {
      id: 'b3',
      customerName: 'محمد طارق',
      customerPhone: '01011223344',
      hotel: 'الباتروس الغردقة',
      checkIn: '2026-12-29',
      supplierId: 'sup_2',
      sellerId: 'rep_2',
      sellPrice: 5000,
      costPrice: 4000,
      status: 'cancelled',
      payments: []
    }
  ],
  settlements: [
    { supplierId: 'sup_2', direction: 'to_supplier', amount: 3000 }
  ],
  payouts: [
    { repId: 'rep_1', amount: 400 }
  ],
  extraCustomers: []
};

test('1. صاحب الشغل (تيمو) يأخذ 100% من العمولة عند البيع المباشر', () => {
  const f = getBookingFinancials(sampleState.bookings[0], sampleState);
  assert.equal(f.commission, 1500);
  assert.equal(f.ownerComm, 1500);
  assert.equal(f.repComm, 0);
  assert.equal(f.remainingOnCustomer, 0);
});

test('2. تقسيم العمولة 50/50 عند بيع السيلز', () => {
  const f = getBookingFinancials(sampleState.bookings[1], sampleState);
  assert.equal(f.commission, 2000);
  assert.equal(f.ownerComm, 1000);
  assert.equal(f.repComm, 1000);
  assert.equal(f.remainingOnCustomer, 4000);
});

test('3. الحجز الملغي لا يحسب عمولة ولا تكلفة على المتعاقد', () => {
  const f = getBookingFinancials(sampleState.bookings[2], sampleState);
  assert.equal(f.commission, 0);
  assert.equal(f.ownerComm, 0);
  assert.equal(f.repComm, 0);
  assert.equal(f.cost, 0);
  assert.equal(f.remainingOnCustomer, 0);
});

test('4. التحويل المباشر للمتعاقد بكامل سعر البيع يجعل الرصيد بالسالب (ليك عند المتعاقد)', () => {
  const sup1 = getSupplierSummary('sup_1', sampleState);
  // التكلفة 8500 والعميل حول للمتعاقد 10000 دايركت => ليك عند المتعاقد 1500 (-1500)
  assert.equal(sup1.totalCostDue, 8500);
  assert.equal(sup1.directFromCustomers, 10000);
  assert.equal(sup1.netBalance, -1500);
});

test('5. حساب المتبقي للمتعاقد بعد خصم التوريدات', () => {
  const sup2 = getSupplierSummary('sup_2', sampleState);
  // تكلفة الحجز المؤكد 7000 - توريد 3000 = عليك للمتعاقد 4000 (الحجز الملغي لا يُحسب)
  assert.equal(sup2.bookingsCount, 1);
  assert.equal(sup2.totalCostDue, 7000);
  assert.equal(sup2.ownerTransferred, 3000);
  assert.equal(sup2.netBalance, 4000);
});

test('6. حساب عمولات السيلز والمتبقي بعد الصرف', () => {
  const rep1 = getRepSummary('rep_1', sampleState);
  assert.equal(rep1.totalCommissionEarned, 1000);
  assert.equal(rep1.paidOut, 400);
  assert.equal(rep1.remainingDue, 600);
});

test('7. تجميع قنوات الدفع (إنستاباي، محفظة، كاش، بنكي للمتعاقد)', () => {
  const ch = getChannelTotals(sampleState);
  assert.equal(ch.direct_supplier_bank, 10000);
  assert.equal(ch.owner_instapay, 4000);
  assert.equal(ch.owner_wallet, 1000);
  assert.equal(ch.owner_cash, 0);
});

test('8. تنسيق رقم الموبايل المصري وتجميع بيانات العملاء بدون تكرار', () => {
  assert.equal(normalizePhoneForTest('01011223344'), '201011223344');
  const customers = getAggregatedCustomers(sampleState);
  assert.equal(customers.length, 2);
  const mohamed = customers.find(c => c.key === '201011223344');
  assert.equal(mohamed.bookingsCount, 2);
  assert.equal(mohamed.totalSpent, 10000);
});
