// ==========================================
// finance.js - Commission Split (100% vs 50/50),
// Supplier Direct-Bank Ledger & Aggregations
// ==========================================

function _getState(appState) {
  return appState || (typeof state !== 'undefined' ? state : { bookings: [], suppliers: [], salesReps: [], settlements: [], payouts: [], extraCustomers: [] });
}

function normalizePhoneForTest(phone) {
  let p = String(phone || '').replace(/\D/g, '');
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('01') && p.length === 11) p = '20' + p.slice(1);
  else if (p.startsWith('1') && p.length === 10) p = '20' + p;
  return p;
}

// مفتاح اسم موحّد للعملاء بدون موبايل (أحمد = احمد، مسافات زيادة، تشكيل)
function normalizeNameKey(name) {
  return String(name || '')
    .trim()
    .replace(/[\u064B-\u065F\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function getBookingFinancials(b, appState) {
  const st = _getState(appState);
  const sell = Number(b.sellPrice) || 0;
  const cost = Number(b.costPrice) || 0;
  const isCancelled = b.status === 'cancelled';
  const commission = isCancelled ? 0 : (sell - cost);

  let ownerComm = 0;
  let repComm = 0;
  let repRate = 0;

  if (!isCancelled) {
    if (b.sellerId === 'owner') {
      ownerComm = commission;
      repComm = 0;
    } else {
      // النسبة المثبّتة وقت الحجز لها الأولوية؛ لو مفيش بنرجع لنسبة السيلز الحالية؛ سيلز غير موجود = 0% (صاحب الشغل ياخد العمولة)
      if (typeof b.repRate === 'number' && Number.isFinite(b.repRate)) {
        repRate = b.repRate;
      } else {
        const rep = (st.salesReps || []).find(r => r.id === b.sellerId);
        const r = rep ? Number(rep.rate) : NaN;
        repRate = Number.isFinite(r) ? r : 0;
      }
      repComm = Math.round(commission * (repRate / 100));
      ownerComm = commission - repComm;
    }
  }

  const payments = Array.isArray(b.payments) ? b.payments : [];
  let paidTotal = 0;
  let paidToOwner = 0;
  let paidDirectToSupplier = 0;

  payments.forEach(p => {
    const amt = Number(p.amount) || 0;
    paidTotal += amt;
    if (p.method === 'direct_supplier_bank') paidDirectToSupplier += amt;
    else paidToOwner += amt;
  });

  const remainingOnCustomer = isCancelled ? 0 : (sell - paidTotal);
  const effectiveCost = isCancelled ? 0 : cost;
  // حجز ملغي عليه دفعات = مبلغ لازم يتردّ للعميل (جزء عند صاحب الشغل وجزء عند المتعاقد)
  const refundDue = isCancelled ? paidTotal : 0;

  return {
    sell,
    cost: effectiveCost,
    commission,
    ownerComm,
    repComm,
    repRate,
    paidTotal,
    paidToOwner,
    paidDirectToSupplier,
    remainingOnCustomer,
    refundDue,
    refundFromOwner: isCancelled ? paidToOwner : 0,
    refundFromSupplier: isCancelled ? paidDirectToSupplier : 0
  };
}

function getSupplierSummary(supplierId, appState) {
  const st = _getState(appState);
  const allSupBookings = (st.bookings || []).filter(b => b.supplierId === supplierId);
  const supBookings = allSupBookings.filter(b => b.status !== 'cancelled');
  let totalCostDue = 0;
  let directFromCustomers = 0;
  let totalSellValue = 0;

  supBookings.forEach(b => {
    const f = getBookingFinancials(b, st);
    totalCostDue += f.cost;
    directFromCustomers += f.paidDirectToSupplier;
    totalSellValue += f.sell;
  });

  // فلوس العميل اللي وصلت المتعاقد دايركت على حجز اتلغى: بتفضل عنده (ليك عنده / مردودة للعميل)
  let cancelledDirectHeld = 0;
  allSupBookings.filter(b => b.status === 'cancelled').forEach(b => {
    cancelledDirectHeld += getBookingFinancials(b, st).paidDirectToSupplier;
  });
  directFromCustomers += cancelledDirectHeld;

  const supSettlements = (st.settlements || []).filter(s => s.supplierId === supplierId);
  let ownerTransferred = 0;
  let recoveredFromSupplier = 0;
  supSettlements.forEach(s => {
    const amt = Number(s.amount) || 0;
    if (s.direction === 'from_supplier') recoveredFromSupplier += amt;
    else ownerTransferred += amt;
  });

  const netBalance = totalCostDue - directFromCustomers - ownerTransferred + recoveredFromSupplier;

  return {
    bookingsCount: supBookings.length,
    totalSellValue,
    totalCostDue,
    directFromCustomers,
    cancelledDirectHeld,
    ownerTransferred,
    recoveredFromSupplier,
    netBalance
  };
}

function getRepSummary(repId, appState) {
  const st = _getState(appState);
  const repBookings = (st.bookings || []).filter(b => b.sellerId === repId && b.status !== 'cancelled');
  let totalSales = 0;
  let totalCommissionEarned = 0;
  repBookings.forEach(b => {
    const f = getBookingFinancials(b, st);
    totalSales += f.sell;
    totalCommissionEarned += f.repComm;
  });

  const paidOut = (st.payouts || [])
    .filter(p => p.repId === repId)
    .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

  return {
    bookingsCount: repBookings.length,
    totalSales,
    totalCommissionEarned,
    paidOut,
    remainingDue: totalCommissionEarned - paidOut,
    // مبلغ اتصرف زيادة عن المستحق (مثلاً بعد إلغاء حجز اتصرفت عمولته)
    overpaid: Math.max(0, paidOut - totalCommissionEarned)
  };
}

// ملاحظة: القنوات بتحسب كل الفلوس اللي استلمتها فعلاً (حتى لو الحجز اتلغى) لأنها فلوس حقيقية؛
// المبلغ المطلوب رده للعميل بيظهر في refundDue لكل حجز ملغي.
function getChannelTotals(appState) {
  const st = _getState(appState);
  const totals = {
    owner_instapay: 0,
    owner_wallet: 0,
    owner_cash: 0,
    direct_supplier_bank: 0
  };
  (st.bookings || []).forEach(b => {
    (b.payments || []).forEach(p => {
      if (totals[p.method] !== undefined) {
        totals[p.method] += (Number(p.amount) || 0);
      }
    });
  });
  return totals;
}

function getAggregatedCustomers(appState) {
  const st = _getState(appState);
  const norm = typeof normalizeEgyptPhone === 'function' ? normalizeEgyptPhone : normalizePhoneForTest;
  const map = new Map();
  (st.bookings || []).forEach(b => {
    const key = norm(b.customerPhone) || normalizeNameKey(b.customerName) || ('id_' + b.id);
    const f = getBookingFinancials(b, st);
    if (!map.has(key)) {
      map.set(key, {
        key,
        name: b.customerName || '',
        phone: b.customerPhone || '',
        bookingsCount: 0,
        activeBookingsCount: 0,
        totalSpent: 0,
        totalPaid: 0,
        remaining: 0,
        lastHotel: b.hotel,
        lastDate: b.checkIn || b.createdAt || ''
      });
    }
    const c = map.get(key);
    c.bookingsCount += 1;
    if (b.status !== 'cancelled') {
      c.activeBookingsCount += 1;
      c.totalSpent += f.sell;
      c.totalPaid += f.paidTotal;
      c.remaining += f.remainingOnCustomer;
    }
    if ((b.checkIn || '') >= c.lastDate) {
      c.lastDate = b.checkIn || c.lastDate;
      c.lastHotel = b.hotel;
      c.name = b.customerName || c.name;
    }
  });
  (st.extraCustomers || []).forEach(ec => {
    const key = norm(ec.phone) || normalizeNameKey(ec.name);
    if (key && !map.has(key)) {
      map.set(key, {
        key,
        name: ec.name,
        phone: ec.phone,
        bookingsCount: 0,
        activeBookingsCount: 0,
        totalSpent: 0,
        totalPaid: 0,
        remaining: 0,
        lastHotel: '-',
        lastDate: '-'
      });
    }
  });
  return Array.from(map.values());
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizePhoneForTest,
    normalizeNameKey,
    getBookingFinancials,
    getSupplierSummary,
    getRepSummary,
    getChannelTotals,
    getAggregatedCustomers
  };
}
