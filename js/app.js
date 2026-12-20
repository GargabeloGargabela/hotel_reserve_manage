// ==========================================
// app.js - Event Bindings & PWA Bootstrap
// ==========================================
// --- Event Bindings ---
      function bindGlobalEvents() {
        document.querySelectorAll('.nav-item, .mob-nav-item').forEach(btn => {
          btn.addEventListener('click', () => {
            currentTab = btn.dataset.tab;
            document.getElementById('sidebar').classList.remove('open');
            document.getElementById('sidebar-overlay').classList.remove('open');
            render();
            if (btn.classList.contains('mob-nav-item')) {
              btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
            }
          });
        });

        document.getElementById('menu-toggle').addEventListener('click', () => {
          document.getElementById('sidebar').classList.toggle('open');
          document.getElementById('sidebar-overlay').classList.toggle('open');
        });

        document.getElementById('sidebar-overlay').addEventListener('click', () => {
          document.getElementById('sidebar').classList.remove('open');
          document.getElementById('sidebar-overlay').classList.remove('open');
        });

        document.getElementById('btn-new-booking-top').addEventListener('click', () => openBookingModal(null));

        document.querySelectorAll('[data-close]').forEach(btn => {
          btn.addEventListener('click', () => closeModal(btn.dataset.close));
        });

        document.getElementById('confirm-yes').addEventListener('click', async () => {
          closeModal('modal-confirm');
          if (confirmCallback) await confirmCallback();
          confirmCallback = null;
        });

        ['b-sell-price', 'b-cost-price', 'b-seller'].forEach(id => {
          document.getElementById(id).addEventListener('input', updateBookingCalcPreview);
          document.getElementById(id).addEventListener('change', updateBookingCalcPreview);
        });

        document.getElementById('booking-form').addEventListener('submit', async e => {
          e.preventDefault();
          const checkInVal = document.getElementById('b-checkin').value;
          const checkOutVal = document.getElementById('b-checkout').value;
          if (checkInVal && checkOutVal && checkOutVal < checkInVal) {
            showToast('تاريخ الخروج لا يمكن أن يكون قبل تاريخ الدخول', 'error');
            return;
          }
          const id = document.getElementById('b-id').value;
          const payload = {
            customerName: document.getElementById('b-cust-name').value.trim(),
            customerPhone: document.getElementById('b-cust-phone').value.trim(),
            hotel: document.getElementById('b-hotel').value.trim(),
            roomType: document.getElementById('b-room').value.trim(),
            checkIn: document.getElementById('b-checkin').value,
            checkOut: document.getElementById('b-checkout').value,
            supplierId: document.getElementById('b-supplier').value,
            sellerId: document.getElementById('b-seller').value,
            sellPrice: Number(document.getElementById('b-sell-price').value) || 0,
            costPrice: Number(document.getElementById('b-cost-price').value) || 0,
            status: document.getElementById('b-status').value,
            notes: document.getElementById('b-notes').value.trim()
          };

          // نسبة السيلز بتتثبّت في الحجز وقت اختيار البائع، عشان تغيير النسبة بعدين ما يغيّرش العمولات القديمة
          const repRateFor = (sid) => {
            if (!sid || sid === 'owner') return undefined;
            const r = state.salesReps.find(x => x.id === sid);
            const n = r ? Number(r.rate) : NaN;
            return Number.isFinite(n) ? n : undefined;
          };
          if (id) {
            const idx = state.bookings.findIndex(x => x.id === id);
            if (idx !== -1) {
              const old = state.bookings[idx];
              const merged = { ...old, ...payload };
              if (old.sellerId !== payload.sellerId || typeof old.repRate !== 'number') {
                const rr = repRateFor(payload.sellerId);
                if (rr === undefined) delete merged.repRate; else merged.repRate = rr;
              }
              state.bookings[idx] = merged;
            }
            showToast('تم تحديث الحجز');
          } else {
            const initAmt = Number(document.getElementById('b-init-pay').value) || 0;
            const initMethod = document.getElementById('b-init-method').value;
            const payments = initAmt > 0
              ? [{ id: uid('pay'), amount: initAmt, method: initMethod, date: todayISO(), note: 'دفعة أولى عند الحجز' }]
              : [];
            const rr = repRateFor(payload.sellerId);
            state.bookings.push({ id: uid('bk'), ...payload, ...(rr !== undefined ? { repRate: rr } : {}), payments, createdAt: todayISO() });
            showToast('تمت إضافة الحجز بنجاح');
          }
          await saveState();
          closeModal('modal-booking');
          render();
        });

        document.getElementById('payment-form').addEventListener('submit', async e => {
          e.preventDefault();
          const bId = document.getElementById('p-booking-id').value;
          const b = state.bookings.find(x => x.id === bId);
          if (!b) return;
          const payAmt = Number(document.getElementById('p-amount').value) || 0;
          if (payAmt <= 0) {
            showToast('المبلغ لازم يكون أكبر من صفر', 'error');
            return;
          }
          if (b.status !== 'cancelled') {
            const fin = getBookingFinancials(b);
            if (payAmt > fin.remainingOnCustomer) {
              showToast('المبلغ أكبر من المتبقي على العميل (' + fmtMoney(fin.remainingOnCustomer) + ')', 'error');
              return;
            }
          }
          if (!Array.isArray(b.payments)) b.payments = [];
          b.payments.push({
            id: uid('pay'),
            amount: Number(document.getElementById('p-amount').value) || 0,
            method: document.getElementById('p-method').value,
            date: document.getElementById('p-date').value,
            note: document.getElementById('p-note').value.trim()
          });
          await saveState();
          closeModal('modal-payment');
          showToast('تم تسجيل الدفعة وتحديث الحسابات');
          render();
        });

        document.getElementById('b-hotel').addEventListener('change', e => {
          if (!document.getElementById('b-id').value) {
            const h = state.hotels.find(x => x.name === e.target.value);
            if (h && h.supplierId) document.getElementById('b-supplier').value = h.supplierId;
          }
        });

        document.getElementById('hotel-form').addEventListener('submit', async e => {
          e.preventDefault();
          ensureHotelsList();
          const id = document.getElementById('ht-id').value;
          const payload = {
            name: document.getElementById('ht-name').value.trim(),
            city: document.getElementById('ht-city').value.trim(),
            supplierId: document.getElementById('ht-supplier').value,
            notes: document.getElementById('ht-notes').value.trim()
          };
          if (id) {
            const idx = state.hotels.findIndex(x => x.id === id);
            if (idx !== -1) state.hotels[idx] = { ...state.hotels[idx], ...payload };
          } else {
            state.hotels.push({ id: uid('ht'), ...payload });
          }
          await saveState();
          closeModal('modal-hotel');
          showToast('تم حفظ الفندق');
          render();
        });

        document.getElementById('supplier-form').addEventListener('submit', async e => {
          e.preventDefault();
          const id = document.getElementById('sup-id').value;
          const payload = {
            name: document.getElementById('sup-name').value.trim(),
            phone: document.getElementById('sup-phone').value.trim(),
            bank: document.getElementById('sup-bank').value.trim(),
            hotels: document.getElementById('sup-hotels').value.trim()
          };
          if (id) {
            const idx = state.suppliers.findIndex(x => x.id === id);
            if (idx !== -1) state.suppliers[idx] = { ...state.suppliers[idx], ...payload };
          } else {
            state.suppliers.push({ id: uid('sup'), ...payload });
          }
          await saveState();
          closeModal('modal-supplier');
          showToast('تم حفظ المتعاقد');
          render();
        });

        document.getElementById('settlement-form').addEventListener('submit', async e => {
          e.preventDefault();
          state.settlements.push({
            id: uid('st'),
            supplierId: document.getElementById('st-supplier-id').value,
            direction: document.getElementById('st-direction').value,
            amount: Number(document.getElementById('st-amount').value) || 0,
            method: document.getElementById('st-method').value,
            date: document.getElementById('st-date').value,
            note: document.getElementById('st-note').value.trim()
          });
          await saveState();
          closeModal('modal-settlement');
          showToast('تم تسجيل التسوية مع المتعاقد');
          render();
        });

        document.getElementById('rep-form').addEventListener('submit', async e => {
          e.preventDefault();
          const id = document.getElementById('rep-id').value;
          const payload = {
            name: document.getElementById('rep-name').value.trim(),
            phone: document.getElementById('rep-phone').value.trim(),
            rate: Number(document.getElementById('rep-rate').value) || 50
          };
          if (id) {
            const idx = state.salesReps.findIndex(x => x.id === id);
            if (idx !== -1) state.salesReps[idx] = { ...state.salesReps[idx], ...payload };
          } else {
            state.salesReps.push({ id: uid('rep'), ...payload });
          }
          await saveState();
          closeModal('modal-rep');
          showToast('تم حفظ بيانات السيلز');
          render();
        });

        document.getElementById('payout-form').addEventListener('submit', async e => {
          e.preventDefault();
          {
            const poAmt = Number(document.getElementById('po-amount').value) || 0;
            const poSum = getRepSummary(document.getElementById('po-rep-id').value);
            if (poAmt <= 0) {
              showToast('المبلغ لازم يكون أكبر من صفر', 'error');
              return;
            }
            if (poAmt > Math.max(0, poSum.remainingDue)) {
              showToast('المبلغ أكبر من العمولة المتبقية (' + fmtMoney(Math.max(0, poSum.remainingDue)) + ')', 'error');
              return;
            }
          }
          state.payouts.push({
            id: uid('po'),
            repId: document.getElementById('po-rep-id').value,
            amount: Number(document.getElementById('po-amount').value) || 0,
            method: document.getElementById('po-method').value,
            date: document.getElementById('po-date').value,
            note: document.getElementById('po-note').value.trim()
          });
          await saveState();
          closeModal('modal-payout');
          showToast('تم تسجيل صرف العمولة');
          render();
        });

        document.getElementById('btn-print-invoice').addEventListener('click', () => {
          window.print();
        });

        document.getElementById('btn-wa-receipt').addEventListener('click', () => {
          const b = state.bookings.find(x => x.id === currentInvoiceBookingId);
          if (!b) return;
          const f = getBookingFinancials(b);
          const phone = normalizeEgyptPhone(b.customerPhone);
          const msg = `تأكيد حجز من ${state.settings.companyName}\nالعميل: ${b.customerName}\nالفندق: ${b.hotel}\nالدخول: ${b.checkIn} | الخروج: ${b.checkOut}\nالإجمالي: ${fmtMoney(f.sell)}\nالمدفوع: ${fmtMoney(f.paidTotal)}\nالمتبقي: ${fmtMoney(f.remainingOnCustomer)}`;
          if (phone) {
            window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
          } else {
            copyText(msg);
            showToast('تم نسخ ملخص الحجز');
          }
        });
      }

      // --- Init & Firebase Google Auth ---
      window.addEventListener('DOMContentLoaded', async () => {
        bindGlobalEvents();

        const authGate = document.getElementById('auth-gate');
        const authErr = document.getElementById('auth-error-msg');
        const signInBtn = document.getElementById('btn-google-signin');
        const signOutBtn = document.getElementById('btn-google-signout');
        const userBar = document.getElementById('auth-user-bar');
        const userEmailEl = document.getElementById('auth-user-email');

        if (signInBtn && fbAuth) {
          signInBtn.addEventListener('click', async () => {
            if (authErr) authErr.style.display = 'none';
            const provider = new firebase.auth.GoogleAuthProvider();
            try {
              await fbAuth.signInWithPopup(provider);
            } catch (err) {
              if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
                fbAuth.signInWithRedirect(provider);
              } else if (authErr) {
                authErr.textContent = 'تعذر تسجيل الدخول: ' + (err.message || 'تأكد من تفعيل Google Sign-In في Firebase');
                authErr.style.display = 'block';
              }
            }
          });
        }

        if (signOutBtn && fbAuth) {
          signOutBtn.addEventListener('click', () => {
            askConfirm('تسجيل الخروج', 'هيتم مسح بيانات التطبيق من هذا الجهاز (البيانات محفوظة في السحابة). لو سجلت تعديلات وإنت أوفلاين ولسه مترفعتش، نزّل نسخة احتياطية الأول. متابعة؟', async () => {
              if (fbUnsubscribe) fbUnsubscribe();
              await clearLocalData();
              try { localStorage.removeItem(LOCAL_OWNER_KEY); } catch (e) {}
              await fbAuth.signOut();
            });
          });
        }

        if (fbAuth) {
          fbAuth.onAuthStateChanged(async (user) => {
            if (user) {
              const access = await checkAccess(user);
              if (!access.ok) {
                currentUserIsOwner = false;
                if (fbUnsubscribe) fbUnsubscribe();
                await fbAuth.signOut();
                if (userBar) userBar.style.display = 'none';
                if (authGate) authGate.style.display = 'flex';
                if (authErr) {
                  authErr.textContent = 'الحساب ' + (user.email || '') + ' غير مصرح له بدخول التطبيق. اطلب من صاحب التطبيق إضافة إيميلك.';
                  authErr.style.display = 'block';
                }
                return;
              }
              currentUserIsOwner = !!access.isOwner;
              setWorkspace(pickWorkspaceFor(access));
              await claimLocalDataFor(user.email);
              await claimWorkspaceLocal(WORKSPACE_ID);
              if (authGate) authGate.style.display = 'none';
              if (userBar) userBar.style.display = 'flex';
              const showUserBar = () => { if (userEmailEl) userEmailEl.textContent = (user.email || '') + (currentUserIsOwner && state.settings.companyName ? ' · ' + state.settings.companyName : ''); };
              showUserBar();
              await loadState();
              await initStorageProtection();
              render();
              const syncRes = await syncWithFirestoreOnLogin(() => { showUserBar(); render(); });
              showUserBar();
              if (syncRes && syncRes.status === 'needs_owner') {
                showToast('بياناتك على السحابة بتتحدّث لنظام جديد. اطلب من المالك يفتح التطبيق مرة واحدة الأول، وبعدها هتتزامن بياناتك.', 'error');
              } else if (syncRes && syncRes.migrated) {
                showToast('تم ترحيل البيانات للنظام الجديد بنجاح ✓ (النسخة القديمة محفوظة كما هي)');
              } else if (syncRes && (syncRes.status === 'denied' || syncRes.status === 'error')) {
                showToast('تعذر الاتصال بالسحابة، البيانات محفوظة محلياً (تحقق من الصلاحيات والقواعد)', 'error');
              }
            } else {
              currentUserIsOwner = false;
              if (userBar) userBar.style.display = 'none';
              if (authGate) authGate.style.display = 'flex';
            }
          });
        } else {
          // Firebase ما اتحمّلش: لو التطبيق على موقع حقيقي نقفل البوابة بدل ما نفتح بدون تسجيل دخول
          const isLocalDev = ['localhost', '127.0.0.1', ''].includes(location.hostname) || location.protocol === 'file:';
          if (isLocalDev) {
            await loadState();
            await initStorageProtection();
            render();
          } else {
            if (authGate) authGate.style.display = 'flex';
            if (authErr) {
              authErr.textContent = 'تعذر تحميل خدمة تسجيل الدخول. تأكد من الإنترنت، وأوقف مانع الإعلانات أو برنامج الحماية لهذا الموقع، ثم أعد المحاولة.';
              authErr.style.display = 'block';
            }
            if (signInBtn) {
              signInBtn.textContent = 'إعادة المحاولة';
              signInBtn.addEventListener('click', () => location.reload());
            }
          }
        }
      });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
