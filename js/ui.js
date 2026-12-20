// ==========================================
// ui.js - Dashboard, Bookings, Hotels, Suppliers,
// Sales Team, Customers, WhatsApp & PDF Invoice
// ==========================================
// --- Header & Logo Sync ---
      function refreshBrandUI() {
        const s = state.settings;
        document.getElementById('sidebar-company-name').textContent = s.companyName || 'مصايف برو';
        const box = document.getElementById('sidebar-logo-box');
        if (s.logoDataUrl) {
          box.innerHTML = `<img src="${esc(safeImgSrc(s.logoDataUrl))}" alt="Logo" />`;
        } else {
          box.textContent = (s.companyName || 'م').trim().charAt(0) || 'م';
        }
      }

      function renderBackupBanner() {
        _renderBackupBannerCore();
        renderDemoBanner();
      }

      function renderDemoBanner() {
        const wrap = document.getElementById('backup-banner-wrap');
        if (!wrap || !hasDemoData(state)) return;
        wrap.insertAdjacentHTML('afterbegin', `
          <div class="backup-banner" style="background:#eff6ff; border-color:#93c5fd; color:#1e3a8a;">
            <div><strong>بيانات تجريبية:</strong> الحجوزات والمتعاقدين والفنادق والسيلز الظاهرة هنا أمثلة جاهزة، مش بياناتك الحقيقية.</div>
            <div><button class="btn btn-danger btn-xs" id="banner-remove-demo">حذف البيانات التجريبية</button></div>
          </div>
        `);
        document.getElementById('banner-remove-demo').addEventListener('click', confirmRemoveDemo);
      }

      function confirmRemoveDemo() {
        askConfirm('حذف البيانات التجريبية', 'هيتحذف المحتوى التجريبي فقط. أي بيانات حقيقية سجلتها (وأي متعاقد أو فندق أو سيلز مربوط بحجز حقيقي) هتفضل زي ما هي. متابعة؟', async () => {
          const r = removeDemoData();
          await saveState();
          showToast('تم حذف ' + r.total + ' عنصر تجريبي');
          render();
        });
      }

      function _renderBackupBannerCore() {
        const wrap = document.getElementById('backup-banner-wrap');
        if (!wrap) return;
        if (backupBannerDismissed || !state.bookings.length) {
          wrap.innerHTML = '';
          return;
        }
        const last = state.settings.lastBackupAt;
        let daysSince = 999;
        if (last) {
          const diff = Date.now() - new Date(last).getTime();
          daysSince = Math.floor(diff / (1000 * 60 * 60 * 24));
        }
        if (daysSince < 7) {
          wrap.innerHTML = '';
          return;
        }
        wrap.innerHTML = `
          <div class="backup-banner">
            <div>
              <strong>تنبيه النسخ الاحتياطي الأسبوعي:</strong>
              ${last ? `آخر نسخة احتياطية كانت منذ ${daysSince} يوم (${esc(last)}).` : 'لم تقم بأخذ نسخة احتياطية من بياناتك حتى الآن.'}
            </div>
            <div style="display:flex; gap:8px; align-items:center;">
              <button class="btn btn-warning btn-xs" id="banner-backup-now">تنزيل نسخة الآن</button>
              <button class="btn btn-secondary btn-xs" id="banner-backup-dismiss">لاحقاً</button>
            </div>
          </div>
        `;
        document.getElementById('banner-backup-now').addEventListener('click', downloadJsonBackup);
        document.getElementById('banner-backup-dismiss').addEventListener('click', () => {
          backupBannerDismissed = true;
          wrap.innerHTML = '';
          renderDemoBanner();
        });
      }

      // --- Render Router ---
      // النصوص الثابتة في index.html اللي فيها اسم صاحب الشغل
      function applyOwnerName() {
        const n = ownerLabel();
        document.querySelectorAll('[data-owner-tpl]').forEach(el => { el.textContent = el.dataset.ownerTpl.replace('{owner}', n); });
        document.querySelectorAll('.owner-name').forEach(el => { el.textContent = n; });
      }

      function render() {
        refreshBrandUI();
        applyOwnerName();
        updateStorageStatusUI();
        renderBackupBanner();
        const titles = {
          dashboard: 'لوحة التحكم والملخص المالي',
          bookings: 'إدارة الحجوزات والتحصيل',
          hotels: 'إدارة الفنادق والقرى السياحية',
          suppliers: 'حسابات المتعاقدين والتوريدات',
          sales: 'تيم السيلز وصرف العمولات',
          customers: 'العملاء وتصدير الداتا وحملات واتساب',
          settings: 'إعدادات الشركة واللوجو والنسخ الاحتياطي'
        };
        document.getElementById('page-title').textContent = titles[currentTab] || '';

        document.querySelectorAll('.nav-item, .mob-nav-item').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.tab === currentTab);
        });

        const container = document.getElementById('app-content');
        if (currentTab === 'dashboard') renderDashboard(container);
        else if (currentTab === 'bookings') renderBookings(container);
        else if (currentTab === 'hotels') renderHotels(container);
        else if (currentTab === 'suppliers') renderSuppliers(container);
        else if (currentTab === 'sales') renderSales(container);
        else if (currentTab === 'customers') renderCustomers(container);
        else if (currentTab === 'settings') renderSettings(container);
      }

      // --- 1. Dashboard ---
      function renderDashboard(el) {
        const activeBookings = state.bookings.filter(b => b.status !== 'cancelled');
        let totalSales = 0, totalComm = 0, ownerProfit = 0, repsShare = 0, custRemaining = 0;
        activeBookings.forEach(b => {
          const f = getBookingFinancials(b);
          totalSales += f.sell;
          totalComm += f.commission;
          ownerProfit += f.ownerComm;
          repsShare += f.repComm;
          custRemaining += f.remainingOnCustomer;
        });

        let totalOwedToSuppliers = 0;
        let totalOwedBySuppliers = 0;
        state.suppliers.forEach(sup => {
          const sum = getSupplierSummary(sup.id);
          if (sum.netBalance > 0) totalOwedToSuppliers += sum.netBalance;
          else if (sum.netBalance < 0) totalOwedBySuppliers += Math.abs(sum.netBalance);
        });

        let totalRepsRemaining = 0;
        state.salesReps.forEach(rep => {
          totalRepsRemaining += Math.max(0, getRepSummary(rep.id).remainingDue);
        });

        const channels = getChannelTotals();
        const ownerCollected = channels.owner_instapay + channels.owner_wallet + channels.owner_cash;

        // Upcoming check-ins
        const today = todayISO();
        const upcoming = activeBookings
          .filter(b => (b.checkIn || '') >= today)
          .sort((a, b) => (a.checkIn > b.checkIn ? 1 : -1))
          .slice(0, 5);

        el.innerHTML = `
          <div class="kpi-grid">
            <div class="kpi-card">
              <div class="kpi-label">إجمالي المبيعات (${activeBookings.length} حجز)</div>
              <div class="kpi-value">${fmtMoney(totalSales)}</div>
              <div class="kpi-sub">متبقي عند العملاء: <strong style="color:var(--accent)">${fmtMoney(custRemaining)}</strong></div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">صافي ربح ${esc(ownerLabel())} (عمولته)</div>
              <div class="kpi-value" style="color:var(--primary)">${fmtMoney(ownerProfit)}</div>
              <div class="kpi-sub">من إجمالي عمولات ${fmtMoney(totalComm)}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">حسابات المتعاقدين</div>
              <div class="kpi-value" style="color:${totalOwedToSuppliers > 0 ? 'var(--danger)' : 'var(--success)'}">${fmtMoney(totalOwedToSuppliers)}</div>
              <div class="kpi-sub">ليك عند متعاقدين: <strong>${fmtMoney(totalOwedBySuppliers)}</strong></div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">عمولات تيم السيلز</div>
              <div class="kpi-value" style="color:var(--purple)">${fmtMoney(repsShare)}</div>
              <div class="kpi-sub">متبقي للصرف للتيم: <strong>${fmtMoney(totalRepsRemaining)}</strong></div>
            </div>
          </div>

          <div class="channel-bar">
            <div class="channel-box">
              <span class="ch-name">إنستاباي (ل${esc(ownerLabel())})</span>
              <span class="ch-val" style="color:var(--purple)">${fmtMoney(channels.owner_instapay)}</span>
            </div>
            <div class="channel-box">
              <span class="ch-name">محفظة إلكترونية (ل${esc(ownerLabel())})</span>
              <span class="ch-val" style="color:var(--accent)">${fmtMoney(channels.owner_wallet)}</span>
            </div>
            <div class="channel-box">
              <span class="ch-name">كاش (مع ${esc(ownerLabel())})</span>
              <span class="ch-val" style="color:var(--primary)">${fmtMoney(channels.owner_cash)}</span>
            </div>
            <div class="channel-box">
              <span class="ch-name">تحويل بنكي مباشر للمتعاقد</span>
              <span class="ch-val" style="color:var(--info)">${fmtMoney(channels.direct_supplier_bank)}</span>
            </div>
          </div>

          <div class="two-col">
            <div class="card">
              <div class="card-header">
                <div class="card-title">توزيع قنوات التحصيل (محلي: ${fmtMoney(ownerCollected + channels.direct_supplier_bank)})</div>
              </div>
              <div class="card-body">
                <div class="ch-bars-list" id="channels-chart"></div>
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <div class="card-title">الحجوزات القادمة (Check-in قريب)</div>
                <button class="btn btn-secondary btn-sm" id="dash-go-bookings">عرض الكل</button>
              </div>
              <div class="table-wrap">
                ${upcoming.length ? `
                  <table>
                    <thead><tr><th>العميل</th><th>الفندق</th><th>الدخول</th><th>المتبقي</th></tr></thead>
                    <tbody>
                      ${upcoming.map(b => {
                        const f = getBookingFinancials(b);
                        return `<tr>
                          <td><strong>${esc(b.customerName)}</strong><br><small style="color:var(--text-muted)">${esc(b.customerPhone)}</small></td>
                          <td>${esc(b.hotel)}</td>
                          <td>${esc(b.checkIn)}</td>
                          <td>${f.remainingOnCustomer > 0 ? `<span class="badge badge-warning">${fmtMoney(f.remainingOnCustomer)}</span>` : `<span class="badge badge-success">خالص</span>`}</td>
                        </tr>`;
                      }).join('')}
                    </tbody>
                  </table>
                ` : '<div class="empty-state">لا توجد حجوزات قادمة مسجلة</div>'}
              </div>
            </div>
          </div>
        `;

        document.getElementById('dash-go-bookings').addEventListener('click', () => {
          currentTab = 'bookings';
          render();
        });

        drawChannelsChart(channels);
      }

      function drawChannelsChart(channels) {
        const container = document.getElementById('channels-chart');
        if (!container) return;
        const items = [
          { label: `إنستاباي (ل${ownerLabel()})`, val: channels.owner_instapay, color: '#7c3aed' },
          { label: `محفظة إلكترونية (ل${ownerLabel()})`, val: channels.owner_wallet, color: '#d97706' },
          { label: `كاش (مع ${ownerLabel()})`, val: channels.owner_cash, color: '#0f766e' },
          { label: 'تحويل بنكي مباشر للمتعاقد', val: channels.direct_supplier_bank, color: '#2563eb' }
        ];
        const total = items.reduce((sum, i) => sum + i.val, 0);

        container.innerHTML = items.map(it => {
          const pct = total > 0 ? Math.round((it.val / total) * 100) : 0;
          return `
            <div class="ch-bar-item">
              <div class="ch-bar-head">
                <span>${esc(it.label)}</span>
                <span style="color:${it.color}; font-weight:800;">${fmtMoney(it.val)} <small style="color:var(--text-muted); font-weight:600;">(${pct}%)</small></span>
              </div>
              <div class="ch-bar-track">
                <div class="ch-bar-fill" style="width:${pct}%; background:${it.color};"></div>
              </div>
            </div>
          `;
        }).join('');
      }

      // --- 2. Bookings Tab ---
      let bookingFilter = { q: '', status: 'all', seller: 'all' };

      function renderBookingsTableOnly() {
        const wrap = document.getElementById('bk-table-container');
        if (!wrap) return;
        const filtered = state.bookings.filter(b => {
          if (bookingFilter.status !== 'all' && b.status !== bookingFilter.status) return false;
          if (bookingFilter.seller !== 'all' && b.sellerId !== bookingFilter.seller) return false;
          if (bookingFilter.q) {
            const q = bookingFilter.q.trim().toLowerCase();
            const hay = `${b.customerName} ${b.customerPhone} ${b.hotel} ${b.roomType || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        }).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

        wrap.innerHTML = filtered.length ? `
          <table>
            <thead>
              <tr>
                <th>العميل</th>
                <th>الفندق والتواريخ</th>
                <th>المتعاقد</th>
                <th>البائع والعمولة</th>
                <th>السعر والتحصيل</th>
                <th>الحالة</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(b => {
                const f = getBookingFinancials(b);
                const sup = state.suppliers.find(s => s.id === b.supplierId);
                const rep = b.sellerId === 'owner' ? null : state.salesReps.find(r => r.id === b.sellerId);
                const st = STATUS_LABELS[b.status] || STATUS_LABELS.confirmed;
                return `
                  <tr>
                    <td>
                      <strong>${esc(b.customerName)}</strong><br>
                      <small style="color:var(--text-muted)">${esc(b.customerPhone)}</small>
                    </td>
                    <td>
                      <strong>${esc(b.hotel)}</strong><br>
                      <small style="color:var(--text-muted)">${esc(b.checkIn)} ← ${esc(b.checkOut)}</small>
                    </td>
                    <td>${esc(sup ? sup.name : '-')}</td>
                    <td>
                      ${b.sellerId === 'owner'
                        ? `<span class="badge badge-teal">${esc(ownerLabel())} (100%)</span>`
                        : `<span class="badge badge-purple">${esc(rep ? rep.name : 'سيلز')}</span>`}
                      <div style="font-size:11px; margin-top:4px; color:var(--text-muted)">
                        عمولة: <strong>${fmtMoney(f.commission)}</strong>
                        ${b.sellerId !== 'owner' ? ` (${esc(ownerLabel())} ${fmtMoney(f.ownerComm)} / سيلز ${fmtMoney(f.repComm)})` : ''}
                      </div>
                    </td>
                    <td>
                      <div>البيع: <strong>${fmtMoney(f.sell)}</strong> | التكلفة: ${fmtMoney(f.cost)}</div>
                      <div style="font-size:11px; margin-top:3px;">
                        محصل: <strong style="color:var(--success)">${fmtMoney(f.paidTotal)}</strong>
                        ${f.paidDirectToSupplier > 0 ? `<span class="badge badge-info">دايركت ${fmtMoney(f.paidDirectToSupplier)}</span>` : ''}
                        ${f.remainingOnCustomer > 0 ? `• متبقي: <strong style="color:var(--danger)">${fmtMoney(f.remainingOnCustomer)}</strong>` : ''}
                      </div>
                    </td>
                    <td><span class="badge ${st.badge}">${st.label}</span>${f.refundDue > 0 ? `<div style="margin-top:4px;"><span class="badge badge-danger">مردود للعميل ${fmtMoney(f.refundDue)}</span></div>` : ''}</td>
                    <td>
                      <div style="display:flex; gap:5px; flex-wrap:wrap;">
                        <button class="btn btn-success btn-xs act-pay" data-id="${esc(b.id)}">+ دفعة</button>
                        <button class="btn btn-secondary btn-xs act-pays" data-id="${esc(b.id)}">الدفعات</button>
                        <button class="btn btn-secondary btn-xs act-inv" data-id="${esc(b.id)}">فاتورة PDF</button>
                        <button class="btn btn-secondary btn-xs act-edit-bk" data-id="${esc(b.id)}">تعديل</button>
                        <button class="btn btn-danger-outline btn-xs act-del-bk" data-id="${esc(b.id)}">حذف</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        ` : '<div class="empty-state">لا توجد حجوزات مطابقة للبحث</div>';

        wrap.querySelectorAll('.act-pay').forEach(btn => btn.addEventListener('click', () => openPaymentModal(btn.dataset.id)));
        wrap.querySelectorAll('.act-pays').forEach(btn => btn.addEventListener('click', () => openPaymentsListModal(btn.dataset.id)));
        wrap.querySelectorAll('.act-inv').forEach(btn => btn.addEventListener('click', () => openInvoiceModal(btn.dataset.id)));
        wrap.querySelectorAll('.act-edit-bk').forEach(btn => btn.addEventListener('click', () => openBookingModal(btn.dataset.id)));
        wrap.querySelectorAll('.act-del-bk').forEach(btn => btn.addEventListener('click', () => {
          askConfirm('حذف الحجز', 'هل أنت متأكد من حذف هذا الحجز وجميع دفعاته؟', async () => {
            state.bookings = state.bookings.filter(x => x.id !== btn.dataset.id);
            await saveState();
            showToast('تم حذف الحجز');
            render();
          });
        }));
      }

      function renderBookings(el) {
        el.innerHTML = `
          <div class="card">
            <div class="card-body">
              <div class="filter-bar">
                <input type="text" id="bk-search" placeholder="بحث باسم العميل، الموبايل، أو الفندق..." value="${esc(bookingFilter.q)}" />
                <select id="bk-filter-status">
                  <option value="all">كل الحالات</option>
                  <option value="confirmed" ${bookingFilter.status === 'confirmed' ? 'selected' : ''}>مؤكد</option>
                  <option value="pending" ${bookingFilter.status === 'pending' ? 'selected' : ''}>مبدئي</option>
                  <option value="checked_in" ${bookingFilter.status === 'checked_in' ? 'selected' : ''}>تم التسكين</option>
                  <option value="cancelled" ${bookingFilter.status === 'cancelled' ? 'selected' : ''}>ملغي</option>
                </select>
                <select id="bk-filter-seller">
                  <option value="all">كل البائعين</option>
                  <option value="owner" ${bookingFilter.seller === 'owner' ? 'selected' : ''}>${esc(ownerLabel())} (100%)</option>
                  ${state.salesReps.map(r => `<option value="${esc(r.id)}" ${bookingFilter.seller === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
                </select>
                <button class="btn btn-primary" id="bk-add-btn">+ حجز جديد</button>
              </div>
              <div class="table-wrap" id="bk-table-container"></div>
            </div>
          </div>
        `;

        document.getElementById('bk-search').addEventListener('input', e => {
          bookingFilter.q = e.target.value;
          renderBookingsTableOnly();
        });
        document.getElementById('bk-filter-status').addEventListener('change', e => {
          bookingFilter.status = e.target.value;
          renderBookingsTableOnly();
        });
        document.getElementById('bk-filter-seller').addEventListener('change', e => {
          bookingFilter.seller = e.target.value;
          renderBookingsTableOnly();
        });
        document.getElementById('bk-add-btn').addEventListener('click', () => openBookingModal(null));
        renderBookingsTableOnly();
      }

      // --- 2b. Hotels Tab ---
      function renderHotels(el) {
        ensureHotelsList();
        el.innerHTML = `
          <div class="card">
            <div class="card-header">
              <div class="card-title">قائمة الفنادق والقرى السياحية (${state.hotels.length})</div>
              <button class="btn btn-primary btn-sm" id="ht-add-btn">+ إضافة فندق / قرية</button>
            </div>
            <div class="table-wrap">
              ${state.hotels.length ? `
                <table>
                  <thead>
                    <tr>
                      <th>اسم الفندق / القرية</th>
                      <th>المدينة / الوجهة</th>
                      <th>المتعاقد الافتراضي</th>
                      <th>عدد الحجوزات</th>
                      <th>ملاحظات</th>
                      <th>إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.hotels.map(h => {
                      const sup = state.suppliers.find(s => s.id === h.supplierId);
                      const bkCount = state.bookings.filter(b => b.hotel === h.name && b.status !== 'cancelled').length;
                      return `
                        <tr>
                          <td><strong>${esc(h.name)}</strong></td>
                          <td>${esc(h.city || '-')}</td>
                          <td>${esc(sup ? sup.name : '-')}</td>
                          <td><span class="badge badge-teal">${bkCount} حجز</span></td>
                          <td>${esc(h.notes || '-')}</td>
                          <td>
                            <div style="display:flex; gap:5px; flex-wrap:wrap;">
                              <button class="btn btn-secondary btn-xs act-edit-ht" data-id="${esc(h.id)}">تعديل</button>
                              <button class="btn btn-danger-outline btn-xs act-del-ht" data-id="${esc(h.id)}">حذف</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              ` : '<div class="empty-state">لا توجد فنادق مضافة بعد. أضف فندقاً ليظهر في قائمة الحجز.</div>'}
            </div>
          </div>
        `;

        document.getElementById('ht-add-btn').addEventListener('click', () => openHotelModal(null));
        el.querySelectorAll('.act-edit-ht').forEach(btn => btn.addEventListener('click', () => openHotelModal(btn.dataset.id)));
        el.querySelectorAll('.act-del-ht').forEach(btn => btn.addEventListener('click', () => {
          askConfirm('حذف فندق', 'هل تريد حذف هذا الفندق من القائمة؟ (لن تتأثر الحجوزات السابقة)', async () => {
            state.hotels = state.hotels.filter(x => x.id !== btn.dataset.id);
            await saveState();
            showToast('تم حذف الفندق');
            render();
          });
        }));
      }

      function openHotelModal(id) {
        const form = document.getElementById('hotel-form');
        form.reset();
        const supSel = document.getElementById('ht-supplier');
        supSel.innerHTML = `<option value="">-- بدون متعاقد افتراضي --</option>` +
          state.suppliers.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');

        if (id) {
          const h = state.hotels.find(x => x.id === id);
          if (!h) return;
          document.getElementById('hotel-modal-title').textContent = 'تعديل بيانات الفندق';
          document.getElementById('ht-id').value = h.id;
          document.getElementById('ht-name').value = h.name;
          document.getElementById('ht-city').value = h.city || '';
          document.getElementById('ht-supplier').value = h.supplierId || '';
          document.getElementById('ht-notes').value = h.notes || '';
        } else {
          document.getElementById('hotel-modal-title').textContent = 'إضافة فندق / قرية';
          document.getElementById('ht-id').value = '';
        }
        openModal('modal-hotel');
      }

      // --- 3. Suppliers Tab ---
      function renderSuppliers(el) {
        el.innerHTML = `
          <div class="card">
            <div class="card-header">
              <div class="card-title">حسابات المتعاقدين مع الفنادق (التوريدات والمدفوعات المباشرة)</div>
              <button class="btn btn-primary btn-sm" id="sup-add-btn">+ متعاقد جديد</button>
            </div>
            <div class="table-wrap">
              ${state.suppliers.length ? `
                <table>
                  <thead>
                    <tr>
                      <th>المتعاقد / الشركة</th>
                      <th>الحجوزات</th>
                      <th>إجمالي التكلفة المستحقة له</th>
                      <th>حولها العملاء دايركت</th>
                      <th>توريدات ${esc(ownerLabel())}</th>
                      <th>صافي الرصيد الحالي</th>
                      <th>إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.suppliers.map(s => {
                      const sum = getSupplierSummary(s.id);
                      let balHtml = `<span class="badge badge-success">خالص (0 ج.م)</span>`;
                      if (sum.netBalance > 0) {
                        balHtml = `<span class="badge badge-danger">عليك للمتعاقد: ${fmtMoney(sum.netBalance)}</span>`;
                      } else if (sum.netBalance < 0) {
                        balHtml = `<span class="badge badge-info">ليك عند المتعاقد: ${fmtMoney(Math.abs(sum.netBalance))}</span>`;
                      }
                      return `
                        <tr>
                          <td>
                            <strong>${esc(s.name)}</strong><br>
                            <small style="color:var(--text-muted)">${esc(s.phone || '')} ${s.bank ? '• ' + esc(s.bank) : ''}</small>
                          </td>
                          <td>${sum.bookingsCount}</td>
                          <td><strong>${fmtMoney(sum.totalCostDue)}</strong></td>
                          <td style="color:var(--info); font-weight:700">${fmtMoney(sum.directFromCustomers)}</td>
                          <td style="color:var(--primary); font-weight:700">${fmtMoney(sum.ownerTransferred)}</td>
                          <td>${balHtml}</td>
                          <td>
                            <div style="display:flex; gap:5px; flex-wrap:wrap;">
                              <button class="btn btn-primary btn-xs act-settle" data-id="${esc(s.id)}">تسجيل توريد / تسوية</button>
                              <button class="btn btn-secondary btn-xs act-edit-sup" data-id="${esc(s.id)}">تعديل</button>
                              <button class="btn btn-danger-outline btn-xs act-del-sup" data-id="${esc(s.id)}">حذف</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              ` : '<div class="empty-state">لا يوجد متعاقدين مضافين</div>'}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div class="card-title">سجل حركات التوريد والتسويات مع المتعاقدين</div>
            </div>
            <div class="table-wrap">
              ${state.settlements.length ? `
                <table>
                  <thead>
                    <tr><th>التاريخ</th><th>المتعاقد</th><th>نوع الحركة</th><th>المبلغ</th><th>الطريقة</th><th>ملاحظة</th><th>حذف</th></tr>
                  </thead>
                  <tbody>
                    ${[...state.settlements].reverse().map(st => {
                      const sup = state.suppliers.find(s => s.id === st.supplierId);
                      return `<tr>
                        <td>${esc(st.date)}</td>
                        <td><strong>${esc(sup ? sup.name : '-')}</strong></td>
                        <td>${st.direction === 'from_supplier' ? '<span class="badge badge-info">استرداد عمولة من المتعاقد</span>' : '<span class="badge badge-teal">توريد إلى المتعاقد</span>'}</td>
                        <td><strong>${fmtMoney(st.amount)}</strong></td>
                        <td>${esc(st.method)}</td>
                        <td>${esc(st.note || '-')}</td>
                        <td><button class="btn btn-danger-outline btn-xs act-del-st" data-id="${esc(st.id)}">حذف</button></td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              ` : '<div class="empty-state">لم يتم تسجيل حركات توريد بعد</div>'}
            </div>
          </div>
        `;

        document.getElementById('sup-add-btn').addEventListener('click', () => openSupplierModal(null));
        el.querySelectorAll('.act-settle').forEach(btn => btn.addEventListener('click', () => openSettlementModal(btn.dataset.id)));
        el.querySelectorAll('.act-edit-sup').forEach(btn => btn.addEventListener('click', () => openSupplierModal(btn.dataset.id)));
        el.querySelectorAll('.act-del-sup').forEach(btn => btn.addEventListener('click', () => {
          const linked = state.bookings.filter(b => b.supplierId === btn.dataset.id).length;
          if (linked > 0) {
            showToast(`لا يمكن حذف المتعاقد لوجود ${linked} حجز مرتبط به`, 'error');
            return;
          }
          askConfirm('حذف متعاقد', 'هل أنت متأكد من حذف هذا المتعاقد؟', async () => {
            state.suppliers = state.suppliers.filter(x => x.id !== btn.dataset.id);
            await saveState();
            showToast('تم حذف المتعاقد');
            render();
          });
        }));
        el.querySelectorAll('.act-del-st').forEach(btn => btn.addEventListener('click', () => {
          askConfirm('حذف حركة توريد', 'هل تريد حذف هذه الحركة من السجل؟', async () => {
            state.settlements = state.settlements.filter(x => x.id !== btn.dataset.id);
            await saveState();
            showToast('تم الحذف');
            render();
          });
        }));
      }

      // --- 4. Sales Team Tab ---
      function renderSales(el) {
        el.innerHTML = `
          <div class="card">
            <div class="card-header">
              <div class="card-title">تيم السيلز وحساب العمولات (50% افتراضياً)</div>
              <button class="btn btn-primary btn-sm" id="rep-add-btn">+ فرد سيلز جديد</button>
            </div>
            <div class="table-wrap">
              ${state.salesReps.length ? `
                <table>
                  <thead>
                    <tr>
                      <th>الاسم</th>
                      <th>النسبة</th>
                      <th>عدد الحجوزات</th>
                      <th>إجمالي المبيعات</th>
                      <th>إجمالي العمولة المستحقة</th>
                      <th>تم صرفه</th>
                      <th>المتبقي للصرف</th>
                      <th>إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.salesReps.map(r => {
                      const sum = getRepSummary(r.id);
                      return `
                        <tr>
                          <td><strong>${esc(r.name)}</strong><br><small style="color:var(--text-muted)">${esc(r.phone || '')}</small></td>
                          <td><span class="badge badge-purple">${r.rate}%</span></td>
                          <td>${sum.bookingsCount}</td>
                          <td>${fmtMoney(sum.totalSales)}</td>
                          <td><strong>${fmtMoney(sum.totalCommissionEarned)}</strong></td>
                          <td style="color:var(--success)">${fmtMoney(sum.paidOut)}</td>
                          <td>
                            ${sum.remainingDue > 0
                              ? `<span class="badge badge-warning">${fmtMoney(sum.remainingDue)}</span>`
                              : (sum.overpaid > 0 ? `<span class="badge badge-danger">صُرف زيادة ${fmtMoney(sum.overpaid)}</span>` : `<span class="badge badge-success">خالص</span>`)}
                          </td>
                          <td>
                            <div style="display:flex; gap:5px; flex-wrap:wrap;">
                              <button class="btn btn-success btn-xs act-payout" data-id="${esc(r.id)}">صرف عمولة</button>
                              <button class="btn btn-secondary btn-xs act-edit-rep" data-id="${esc(r.id)}">تعديل</button>
                              <button class="btn btn-danger-outline btn-xs act-del-rep" data-id="${esc(r.id)}">حذف</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              ` : '<div class="empty-state">لا يوجد أفراد سيلز مضافين</div>'}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div class="card-title">سجل صرف العمولات لتيم السيلز</div>
            </div>
            <div class="table-wrap">
              ${state.payouts.length ? `
                <table>
                  <thead>
                    <tr><th>التاريخ</th><th>فرد السيلز</th><th>المبلغ</th><th>الطريقة</th><th>ملاحظة</th><th>حذف</th></tr>
                  </thead>
                  <tbody>
                    ${[...state.payouts].reverse().map(po => {
                      const rep = state.salesReps.find(r => r.id === po.repId);
                      return `<tr>
                        <td>${esc(po.date)}</td>
                        <td><strong>${esc(rep ? rep.name : '-')}</strong></td>
                        <td><strong style="color:var(--success)">${fmtMoney(po.amount)}</strong></td>
                        <td>${esc(po.method)}</td>
                        <td>${esc(po.note || '-')}</td>
                        <td><button class="btn btn-danger-outline btn-xs act-del-po" data-id="${esc(po.id)}">حذف</button></td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              ` : '<div class="empty-state">لم يتم صرف عمولات بعد</div>'}
            </div>
          </div>
        `;

        document.getElementById('rep-add-btn').addEventListener('click', () => openRepModal(null));
        el.querySelectorAll('.act-payout').forEach(btn => btn.addEventListener('click', () => openPayoutModal(btn.dataset.id)));
        el.querySelectorAll('.act-edit-rep').forEach(btn => btn.addEventListener('click', () => openRepModal(btn.dataset.id)));
        el.querySelectorAll('.act-del-rep').forEach(btn => btn.addEventListener('click', () => {
          const linked = state.bookings.filter(b => b.sellerId === btn.dataset.id).length;
          if (linked > 0) {
            showToast(`لا يمكن حذف فرد السيلز لوجود ${linked} حجز مسجل باسمه`, 'error');
            return;
          }
          askConfirm('حذف فرد سيلز', 'هل تريد حذف هذا الفرد من القائمة؟', async () => {
            state.salesReps = state.salesReps.filter(x => x.id !== btn.dataset.id);
            await saveState();
            showToast('تم الحذف');
            render();
          });
        }));
        el.querySelectorAll('.act-del-po').forEach(btn => btn.addEventListener('click', () => {
          askConfirm('حذف سجل صرف', 'هل تريد حذف عملية الصرف هذه؟', async () => {
            state.payouts = state.payouts.filter(x => x.id !== btn.dataset.id);
            await saveState();
            showToast('تم الحذف');
            render();
          });
        }));
      }

      // --- 5. Customers & WhatsApp Campaigns Tab ---
      let waMessageText = 'أهلاً بك يا {الاسم} 🌴\nكل عام وحضرتك بخير! بمناسبة الموسم الجديد، عندنا عروض وخصومات خاصة على فنادق شرم الشيخ والغردقة والساحل.\nلو حابب تعرف الأسعار تواصل معانا!';

      function renderCustomers(el) {
        const customers = getAggregatedCustomers();
        if (waSelectedPhones.size === 0 && customers.length > 0) {
          customers.forEach(c => waSelectedPhones.add(c.key));
        }

        el.innerHTML = `
          <div class="two-col">
            <div class="card">
              <div class="card-header">
                <div class="card-title">قائمة العملاء (${customers.length})</div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button class="btn btn-success btn-sm" id="btn-export-csv">تصدير Excel (CSV)</button>
                  <button class="btn btn-secondary btn-sm" id="btn-copy-phones">نسخ الأرقام</button>
                </div>
              </div>
              <div class="table-wrap" style="max-height: 460px; overflow-y:auto;">
                ${customers.length ? `
                  <table>
                    <thead>
                      <tr>
                        <th style="width:36px;"><input type="checkbox" id="wa-check-all" ${waSelectedPhones.size === customers.length ? 'checked' : ''} /></th>
                        <th>العميل</th>
                        <th>آخر فندق</th>
                        <th>إجمالي التعاملات</th>
                        <th>واتساب سريع</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${customers.map(c => {
                        const checked = waSelectedPhones.has(c.key) ? 'checked' : '';
                        const sent = waSentPhones.has(c.key);
                        return `
                          <tr>
                            <td><input type="checkbox" class="wa-check" data-key="${esc(c.key)}" ${checked} /></td>
                            <td>
                              <strong>${esc(c.name)}</strong><br>
                              <small style="color:var(--text-muted)">${esc(c.phone)}</small>
                            </td>
                            <td>${esc(c.lastHotel)}<br><small style="color:var(--text-muted)">${c.activeBookingsCount} حجز</small></td>
                            <td>${fmtMoney(c.totalSpent)}</td>
                            <td>
                              <button class="btn ${sent ? 'btn-secondary' : 'btn-success'} btn-xs act-wa-send" data-key="${esc(c.key)}" data-name="${esc(c.name)}" data-phone="${esc(c.phone)}">
                                ${sent ? 'تم الفتح ✓' : 'إرسال واتساب'}
                              </button>
                            </td>
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                ` : '<div class="empty-state">لا يوجد عملاء بعد</div>'}
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <div class="card-title">حملة رسائل واتساب (أعياد / عروض وخصومات)</div>
              </div>
              <div class="card-body">
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
                  <button class="btn btn-secondary btn-xs wa-preset" data-type="eid">تهنئة عيد</button>
                  <button class="btn btn-secondary btn-xs wa-preset" data-type="promo">إعلان خصومات الصيف</button>
                  <button class="btn btn-secondary btn-xs wa-preset" data-type="vip">عرض لعملائنا المميزين</button>
                </div>
                <div class="form-group">
                  <label>نص الرسالة (استخدم <code>{الاسم}</code> لإدراج اسم العميل تلقائياً)</label>
                  <textarea id="wa-msg-box" rows="6">${esc(waMessageText)}</textarea>
                </div>
                <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                  <button class="btn btn-primary btn-sm" id="wa-copy-template">نسخ نص الرسالة</button>
                  <button class="btn btn-secondary btn-sm" id="wa-reset-sent">تصفير علامات الإرسال</button>
                  <span style="font-size:12px; color:var(--text-muted);">المحدد: <strong>${waSelectedPhones.size}</strong> عميل</span>
                </div>
                <p style="font-size:12px; color:var(--text-muted); margin-top:12px; line-height:1.6;">
                  اضغط على زر <strong>"إرسال واتساب"</strong> بجانب أي عميل في الجدول لفتح محادثته بالرسالة مخصصة باسمه فوراً، مع تعليم كل عميل تم التواصل معه بعلامة ✓.
                </p>
              </div>
            </div>
          </div>
        `;

        document.getElementById('wa-msg-box').addEventListener('input', e => {
          waMessageText = e.target.value;
        });

        el.querySelectorAll('.wa-preset').forEach(btn => {
          btn.addEventListener('click', () => {
            const type = btn.dataset.type;
            if (type === 'eid') {
              waMessageText = 'كل عام وحضرتك بخير يا {الاسم} 🌙✨\nبمناسبة العيد، فريق ' + (state.settings.companyName || 'الشركة') + ' بيتمنى لك إجازة سعيدة. لو بتخطط لمصيف قريب عندنا عروض ممتازة!';
            } else if (type === 'promo') {
              waMessageText = 'أهلاً يا {الاسم} 🏖️\nالحق عروض وخصومات الصيف الحالية على فنادق شرم الشيخ والغردقة والساحل الشمالي بأسعار خاصة لعملائنا. تواصل معنا الآن لمعرفة التفاصيل!';
            } else {
              waMessageText = 'تحياتنا لحضرتك يا {الاسم} 🌟\nتقديراً لثقتك فينا، لك خصم خاص على حجزك القادم في أي فندق خلال الشهر الحالي. يسعدنا تواصلك!';
            }
            document.getElementById('wa-msg-box').value = waMessageText;
          });
        });

        const checkAll = document.getElementById('wa-check-all');
        if (checkAll) {
          checkAll.addEventListener('change', e => {
            if (e.target.checked) customers.forEach(c => waSelectedPhones.add(c.key));
            else waSelectedPhones.clear();
            renderCustomers(el);
          });
        }

        el.querySelectorAll('.wa-check').forEach(cb => {
          cb.addEventListener('change', e => {
            if (e.target.checked) waSelectedPhones.add(cb.dataset.key);
            else waSelectedPhones.delete(cb.dataset.key);
          });
        });

        el.querySelectorAll('.act-wa-send').forEach(btn => {
          btn.addEventListener('click', () => {
            const phone = normalizeEgyptPhone(btn.dataset.phone);
            if (!phone) {
              showToast('رقم الموبايل غير صالح', 'error');
              return;
            }
            const firstName = (btn.dataset.name || '').split(' ')[0] || btn.dataset.name;
            const personalized = waMessageText.replace(/\{الاسم\}/g, firstName);
            waSentPhones.add(btn.dataset.key);
            const url = `https://wa.me/${phone}?text=${encodeURIComponent(personalized)}`;
            window.open(url, '_blank', 'noopener,noreferrer');
            renderCustomers(el);
          });
        });

        document.getElementById('btn-export-csv').addEventListener('click', () => {
          const rows = [['الاسم', 'الموبايل', 'عدد الحجوزات', 'آخر فندق', 'إجمالي التعاملات', 'المدفوع', 'المتبقي']];
          customers.forEach(c => {
            rows.push([c.name, c.phone, c.bookingsCount, c.lastHotel, c.totalSpent, c.totalPaid, c.remaining].map(csvSafe));
          });
          const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `customers_${todayISO()}.csv`;
          a.click();
          showToast('تم تصدير ملف العملاء بنجاح');
        });

        document.getElementById('btn-copy-phones').addEventListener('click', () => {
          const selected = customers.filter(c => waSelectedPhones.has(c.key)).map(c => c.phone).join('\n');
          copyText(selected || customers.map(c => c.phone).join('\n'));
          showToast('تم نسخ أرقام العملاء المحددين');
        });

        document.getElementById('wa-copy-template').addEventListener('click', () => {
          copyText(waMessageText);
          showToast('تم نسخ نص الرسالة');
        });

        document.getElementById('wa-reset-sent').addEventListener('click', () => {
          waSentPhones.clear();
          renderCustomers(el);
        });
      }

      // --- 6. Settings, Logo & Backup Tab ---
      function renderSettings(el) {
        const s = state.settings;
        el.innerHTML = `
          <div class="two-col">
            <div class="card">
              <div class="card-header"><div class="card-title">بيانات شركة السياحة واللوجو (يظهر في الفواتير PDF)</div></div>
              <div class="card-body">
                <form id="settings-form">
                  <div class="form-grid" style="grid-template-columns:1fr;">
                    <div class="form-group">
                      <label>شعار / لوجو الشركة (PNG / JPG / SVG)</label>
                      <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
                        <div style="width:76px; height:76px; border:1px dashed var(--border); border-radius:10px; display:flex; align-items:center; justify-content:center; overflow:hidden; background:#f8fafc;">
                          ${s.logoDataUrl ? `<img src="${esc(safeImgSrc(s.logoDataUrl))}" style="max-width:100%; max-height:100%; object-fit:contain;" />` : '<span style="font-size:11px; color:var(--text-muted)">بدون لوجو</span>'}
                        </div>
                        <div style="display:flex; flex-direction:column; gap:6px;">
                          <input type="file" id="set-logo-file" accept="image/*" style="width:auto;" />
                          ${s.logoDataUrl ? `<button type="button" class="btn btn-danger-outline btn-xs" id="btn-remove-logo" style="width:fit-content;">حذف اللوجو</button>` : ''}
                        </div>
                      </div>
                    </div>
                    <div class="form-group">
                      <label>اسم الشركة</label>
                      <input type="text" id="set-company" value="${esc(s.companyName)}" required />
                    </div>
                    <div class="form-group">
                      <label>اسم صاحب الشغل (بيظهر في كل التطبيق)</label>
                      <input type="text" id="set-owner" value="${esc(s.ownerName)}" placeholder="${esc(DEFAULT_OWNER_LABEL)}" />
                    </div>
                    <div class="form-group">
                      <label>رقم هاتف الشركة / الواتساب</label>
                      <input type="tel" id="set-phone" value="${esc(s.companyPhone)}" />
                    </div>
                    <div class="form-group">
                      <label>العنوان</label>
                      <input type="text" id="set-address" value="${esc(s.companyAddress)}" />
                    </div>
                    <div class="form-group">
                      <label>نص أسفل الفاتورة (Footer)</label>
                      <input type="text" id="set-footer" value="${esc(s.invoiceFooter)}" />
                    </div>
                  </div>
                  <button type="submit" class="btn btn-primary" style="margin-top:14px;">حفظ الإعدادات</button>
                </form>
              </div>
            </div>

            <div class="card">
              <div class="card-header"><div class="card-title">الأمان والتخزين الدائم والنسخ الاحتياطي</div></div>
              <div class="card-body">
                <div style="background:var(--surface-alt); border:1px solid var(--border); border-radius:10px; padding:12px; margin-bottom:14px; font-size:13px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span>حالة التخزين في المتصفح:</span>
                    ${isStoragePersisted
                      ? '<span class="badge badge-success">تخزين دائم مفعّل ✓ (محمي من المسح التلقائي)</span>'
                      : '<span class="badge badge-warning">تخزين عادي</span>'}
                  </div>
                  ${!isStoragePersisted ? `<button class="btn btn-secondary btn-xs" id="btn-req-persist" style="margin-top:8px;">تفعيل التخزين الدائم</button>` : ''}
                  <div style="margin-top:8px; font-size:12px; color:var(--text-muted);">
                    آخر نسخة احتياطية: <strong>${esc(state.settings.lastBackupAt || 'لم يتم بعد')}</strong>
                  </div>
                </div>

                <div style="display:flex; flex-direction:column; gap:10px;">
                  ${supportsFilePicker ? `
                    <button class="btn btn-success" id="btn-link-pc-file">
                      ${linkedFileHandle ? `تغيير ملف الحفظ التلقائي (${esc(linkedFileHandle.name || 'مربوط')})` : 'ربط بملف حفظ تلقائي على الكمبيوتر (Chrome / Edge)'}
                    </button>
                    ${linkedFileHandle ? `
                      <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button class="btn btn-secondary btn-sm" id="btn-sync-pc-now" style="flex:1;">حفظ في الملف المربوط الآن</button>
                        <button class="btn btn-danger-outline btn-sm" id="btn-unlink-pc">فك الربط</button>
                      </div>
                    ` : ''}
                  ` : `
                    <button class="btn btn-success" id="btn-share-backup">مشاركة النسخة الاحتياطية (واتساب / Google Drive)</button>
                  `}
                  <button class="btn btn-primary" id="btn-backup-export">تنزيل نسخة احتياطية كاملة (JSON)</button>
                  <label class="btn btn-secondary" style="cursor:pointer;">
                    استرجاع نسخة احتياطية من ملف (JSON)
                    <input type="file" id="btn-backup-import" accept=".json,application/json" style="display:none;" />
                  </label>
                  <hr style="border:none; border-top:1px solid var(--border); margin:8px 0;" />
                  <button class="btn btn-danger-outline" id="btn-clear-all">حذف البيانات التجريبية فقط (بياناتك الحقيقية تفضل)</button>
                </div>
              </div>
            </div>
          </div>
        `;

        if (typeof currentUserIsOwner !== 'undefined' && currentUserIsOwner) renderAccessCard(el);
        if (typeof currentUserIsOwner !== 'undefined' && currentUserIsOwner) renderWorkspaceCard(el);
        if (typeof currentUserIsOwner !== 'undefined' && currentUserIsOwner) renderCompaniesCard(el);

        document.getElementById('set-logo-file').addEventListener('change', e => {
          const file = e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = async () => {
            state.settings.logoDataUrl = reader.result;
            await saveState();
            showToast('تم رفع اللوجو وحفظه في الفواتير');
            render();
          };
          reader.readAsDataURL(file);
        });

        const rmLogo = document.getElementById('btn-remove-logo');
        if (rmLogo) {
          rmLogo.addEventListener('click', async () => {
            state.settings.logoDataUrl = '';
            await saveState();
            showToast('تم حذف اللوجو');
            render();
          });
        }

        document.getElementById('settings-form').addEventListener('submit', async e => {
          e.preventDefault();
          state.settings.companyName = document.getElementById('set-company').value.trim();
          state.settings.ownerName = document.getElementById('set-owner').value.trim();
          state.settings.companyPhone = document.getElementById('set-phone').value.trim();
          state.settings.companyAddress = document.getElementById('set-address').value.trim();
          state.settings.invoiceFooter = document.getElementById('set-footer').value.trim();
          await saveState();
          showToast('تم حفظ إعدادات الشركة');
          render();
        });

        const reqPersistBtn = document.getElementById('btn-req-persist');
        if (reqPersistBtn) {
          reqPersistBtn.addEventListener('click', async () => {
            await initStorageProtection();
            showToast(isStoragePersisted ? 'تم تفعيل التخزين الدائم ✓' : 'المتصفح لم يمنح صلاحية التخزين الدائم هنا', isStoragePersisted ? 'success' : 'error');
            render();
          });
        }

        const linkPcBtn = document.getElementById('btn-link-pc-file');
        if (linkPcBtn) {
          linkPcBtn.addEventListener('click', async () => {
            try {
              const handle = await window.showSaveFilePicker({
                suggestedName: 'masayef_auto_backup.json',
                types: [{ description: 'JSON Backup', accept: { 'application/json': ['.json'] } }]
              });
              linkedFileHandle = handle;
              try {
                const db = await openDB();
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(handle, 'linkedFileHandle');
              } catch (err) {}
              const ok = await writeToLinkedFile();
              await saveState();
              showToast(ok ? 'تم ربط الملف وسيتم الحفظ التلقائي فيه مع كل تعديل ✓' : 'تم اختيار الملف');
              render();
            } catch (err) {
              if (err && err.name !== 'AbortError') {
                showToast('تعذر ربط الملف، استخدم تنزيل النسخة الاحتياطية JSON', 'error');
              }
            }
          });
        }

        const syncNowBtn = document.getElementById('btn-sync-pc-now');
        if (syncNowBtn) {
          syncNowBtn.addEventListener('click', async () => {
            try {
              if (linkedFileHandle && linkedFileHandle.requestPermission) {
                await linkedFileHandle.requestPermission({ mode: 'readwrite' });
              }
              const ok = await writeToLinkedFile();
              if (ok) {
                showToast('تم الحفظ في الملف المربوط بنجاح ✓');
              } else {
                showToast('انتهت صلاحية الملف، اضغط تغيير ملف الحفظ لإعادة اختياره', 'error');
              }
              render();
            } catch (e) {
              showToast('تعذر الكتابة في الملف', 'error');
            }
          });
        }

        const unlinkBtn = document.getElementById('btn-unlink-pc');
        if (unlinkBtn) {
          unlinkBtn.addEventListener('click', async () => {
            linkedFileHandle = null;
            try {
              const db = await openDB();
              const tx = db.transaction(STORE_NAME, 'readwrite');
              tx.objectStore(STORE_NAME).delete('linkedFileHandle');
            } catch (e) {}
            showToast('تم فك ربط الملف');
            render();
          });
        }

        const shareBackupBtn = document.getElementById('btn-share-backup');
        if (shareBackupBtn) {
          shareBackupBtn.addEventListener('click', async () => {
            try {
              state.settings.lastBackupAt = todayISO();
              await saveState();
              const fileName = `masayef_backup_${todayISO()}.json`;
              const file = new File([JSON.stringify(state, null, 2)], fileName, { type: 'application/json' });
              if (navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: 'نسخة احتياطية - مصايف برو' });
                showToast('تمت مشاركة النسخة الاحتياطية ✓');
                renderBackupBanner();
                return;
              }
            } catch (err) {
              if (err && err.name === 'AbortError') return;
            }
            downloadJsonBackup();
          });
        }

        document.getElementById('btn-backup-export').addEventListener('click', downloadJsonBackup);

        document.getElementById('btn-backup-import').addEventListener('change', e => {
          const file = e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              const parsed = JSON.parse(reader.result);
              if (!parsed.bookings || !parsed.suppliers) throw new Error('Invalid');
              askConfirm('استرجاع النسخة', 'سيتم استبدال البيانات الحالية بمحتوى النسخة الاحتياطية. متابعة؟', async () => {
                state = normalizeState(parsed);
                await saveState();
                showToast('تم استرجاع البيانات بنجاح');
                render();
              });
            } catch (err) {
              showToast('ملف النسخة الاحتياطية غير صالح', 'error');
            }
          };
          reader.readAsText(file);
        });

        document.getElementById('btn-clear-all').addEventListener('click', confirmRemoveDemo);
      }

      // --- Modal Handlers ---
      function populateBookingSelects(extraHotelName) {
        ensureHotelsList();
        const hotelSel = document.getElementById('b-hotel');
        let hotelOpts = state.hotels.map(h => `<option value="${esc(h.name)}">${esc(h.name)}${h.city ? ' (' + esc(h.city) + ')' : ''}</option>`);
        if (extraHotelName && !state.hotels.some(h => h.name === extraHotelName)) {
          hotelOpts.unshift(`<option value="${esc(extraHotelName)}">${esc(extraHotelName)}</option>`);
        }
        hotelSel.innerHTML = hotelOpts.length
          ? hotelOpts.join('')
          : `<option value="">-- أضف فندقاً أولاً من تبويب الفنادق --</option>`;

        const supSel = document.getElementById('b-supplier');
        supSel.innerHTML = state.suppliers.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');

        const repSel = document.getElementById('b-seller');
        repSel.innerHTML = `<option value="owner">${esc(ownerLabel())} / صاحب الشغل (العمولة كاملة 100%)</option>` +
          state.salesReps.map(r => `<option value="${esc(r.id)}">${esc(r.name)} (سيلز - ${r.rate}%)</option>`).join('');
      }

      function updateBookingCalcPreview() {
        const sell = Number(document.getElementById('b-sell-price').value) || 0;
        const cost = Number(document.getElementById('b-cost-price').value) || 0;
        const sellerId = document.getElementById('b-seller').value;
        const comm = sell - cost;
        let ownerC = comm, repC = 0;
        if (sellerId !== 'owner') {
          const rep = state.salesReps.find(r => r.id === sellerId);
          const rate = rep ? (Number(rep.rate) || 50) : 50;
          repC = Math.round(comm * (rate / 100));
          ownerC = comm - repC;
        }
        document.getElementById('prev-comm').textContent = fmtMoney(comm);
        document.getElementById('prev-owner-comm').textContent = fmtMoney(ownerC);
        document.getElementById('prev-rep-comm').textContent = fmtMoney(repC);
      }

      function openBookingModal(id) {
        ensureHotelsList();
        if (!state.suppliers.length) {
          showToast('أضف متعاقد واحد على الأقل أولاً من تبويب المتعاقدين', 'error');
          return;
        }
        if (!state.hotels.length && !id) {
          showToast('أضف فندق واحد على الأقل أولاً من تبويب الفنادق والقرى', 'error');
          return;
        }
        const existingBk = id ? state.bookings.find(x => x.id === id) : null;
        populateBookingSelects(existingBk ? existingBk.hotel : '');
        const form = document.getElementById('booking-form');
        form.reset();

        if (id) {
          const b = existingBk;
          if (!b) return;
          document.getElementById('booking-modal-title').textContent = 'تعديل بيانات الحجز';
          document.getElementById('b-id').value = b.id;
          document.getElementById('b-cust-name').value = b.customerName;
          document.getElementById('b-cust-phone').value = b.customerPhone;
          document.getElementById('b-hotel').value = b.hotel;
          document.getElementById('b-room').value = b.roomType || '';
          document.getElementById('b-checkin').value = b.checkIn;
          document.getElementById('b-checkout').value = b.checkOut;
          document.getElementById('b-supplier').value = b.supplierId;
          document.getElementById('b-seller').value = b.sellerId;
          document.getElementById('b-sell-price').value = b.sellPrice;
          document.getElementById('b-cost-price').value = b.costPrice;
          document.getElementById('b-status').value = b.status;
          document.getElementById('b-notes').value = b.notes || '';
          document.getElementById('b-init-pay-wrap').style.display = 'none';
          document.getElementById('b-init-method-wrap').style.display = 'none';
        } else {
          document.getElementById('booking-modal-title').textContent = 'إضافة حجز جديد';
          document.getElementById('b-id').value = '';
          document.getElementById('b-checkin').value = todayISO();
          document.getElementById('b-checkout').value = todayISO();
          document.getElementById('b-init-pay-wrap').style.display = 'flex';
          document.getElementById('b-init-method-wrap').style.display = 'flex';
          const firstHotel = state.hotels.find(h => h.name === document.getElementById('b-hotel').value);
          if (firstHotel && firstHotel.supplierId) {
            document.getElementById('b-supplier').value = firstHotel.supplierId;
          }
        }
        updateBookingCalcPreview();
        openModal('modal-booking');
      }

      function openPaymentModal(bookingId) {
        const b = state.bookings.find(x => x.id === bookingId);
        if (!b) return;
        const f = getBookingFinancials(b);
        document.getElementById('p-booking-id').value = b.id;
        document.getElementById('p-booking-info').textContent = `${b.customerName} — ${b.hotel} (المتبقي: ${fmtMoney(f.remainingOnCustomer)})`;
        document.getElementById('p-amount').value = Math.max(0, f.remainingOnCustomer) || '';
        document.getElementById('p-date').value = todayISO();
        document.getElementById('p-note').value = '';
        openModal('modal-payment');
      }

      function openSupplierModal(id) {
        const form = document.getElementById('supplier-form');
        form.reset();
        if (id) {
          const s = state.suppliers.find(x => x.id === id);
          if (!s) return;
          document.getElementById('sup-modal-title').textContent = 'تعديل بيانات المتعاقد';
          document.getElementById('sup-id').value = s.id;
          document.getElementById('sup-name').value = s.name;
          document.getElementById('sup-phone').value = s.phone || '';
          document.getElementById('sup-bank').value = s.bank || '';
          document.getElementById('sup-hotels').value = s.hotels || '';
        } else {
          document.getElementById('sup-modal-title').textContent = 'إضافة متعاقد / مورد فنادق';
          document.getElementById('sup-id').value = '';
        }
        openModal('modal-supplier');
      }

      function openSettlementModal(supplierId) {
        const s = state.suppliers.find(x => x.id === supplierId);
        if (!s) return;
        const sum = getSupplierSummary(supplierId);
        document.getElementById('st-supplier-id').value = supplierId;
        const msg = sum.netBalance >= 0
          ? `${s.name} — الرصيد الحالي: عليك للمتعاقد ${fmtMoney(sum.netBalance)}`
          : `${s.name} — الرصيد الحالي: ليك عند المتعاقد ${fmtMoney(Math.abs(sum.netBalance))}`;
        document.getElementById('st-info').textContent = msg;
        document.getElementById('st-direction').value = sum.netBalance < 0 ? 'from_supplier' : 'to_supplier';
        document.getElementById('st-amount').value = Math.abs(sum.netBalance) || '';
        document.getElementById('st-date').value = todayISO();
        document.getElementById('st-note').value = '';
        openModal('modal-settlement');
      }

      function openRepModal(id) {
        const form = document.getElementById('rep-form');
        form.reset();
        if (id) {
          const r = state.salesReps.find(x => x.id === id);
          if (!r) return;
          document.getElementById('rep-modal-title').textContent = 'تعديل فرد سيلز';
          document.getElementById('rep-id').value = r.id;
          document.getElementById('rep-name').value = r.name;
          document.getElementById('rep-phone').value = r.phone || '';
          document.getElementById('rep-rate').value = r.rate;
        } else {
          document.getElementById('rep-modal-title').textContent = 'إضافة فرد سيلز';
          document.getElementById('rep-id').value = '';
          document.getElementById('rep-rate').value = 50;
        }
        openModal('modal-rep');
      }

      function openPayoutModal(repId) {
        const r = state.salesReps.find(x => x.id === repId);
        if (!r) return;
        const sum = getRepSummary(repId);
        document.getElementById('po-rep-id').value = repId;
        document.getElementById('po-info').textContent = `${r.name} — المتبقي له: ${fmtMoney(sum.remainingDue)}`;
        document.getElementById('po-amount').value = Math.max(0, sum.remainingDue) || '';
        document.getElementById('po-date').value = todayISO();
        document.getElementById('po-note').value = '';
        openModal('modal-payout');
      }

      function openInvoiceModal(bookingId) {
        const b = state.bookings.find(x => x.id === bookingId);
        if (!b) return;
        currentInvoiceBookingId = bookingId;
        const f = getBookingFinancials(b);
        const s = state.settings;
        const payments = b.payments || [];

        const logoHtml = s.logoDataUrl
          ? `<img class="inv-logo" src="${esc(safeImgSrc(s.logoDataUrl))}" alt="شعار الشركة" />`
          : `<div class="inv-logo" style="display:flex;align-items:center;justify-content:center;font-weight:800;font-size:22px;color:var(--primary);">${esc((s.companyName || 'م').charAt(0))}</div>`;

        document.getElementById('print-area').innerHTML = `
          <div class="invoice-sheet">
            <div class="inv-header">
              <div class="inv-company">
                ${logoHtml}
                <div>
                  <h2 style="font-size:18px; color:var(--primary);">${esc(s.companyName)}</h2>
                  <div style="font-size:12px; color:var(--text-muted);">${esc(s.companyAddress)} • ${esc(s.companyPhone)}</div>
                </div>
              </div>
              <div class="inv-meta">
                <div><strong>إيصال تأكيد حجز</strong></div>
                <div>رقم الحجز: #${esc(b.id.slice(-5).toUpperCase())}</div>
                <div>تاريخ الإصدار: ${todayISO()}</div>
              </div>
            </div>

            <div class="inv-grid">
              <div><strong>اسم العميل:</strong> ${esc(b.customerName)}</div>
              <div><strong>رقم الموبايل:</strong> ${esc(b.customerPhone)}</div>
              <div><strong>الفندق / القرية:</strong> ${esc(b.hotel)}</div>
              <div><strong>نوع الغرفة:</strong> ${esc(b.roomType || 'قياسية')}</div>
              <div><strong>تاريخ الدخول:</strong> ${esc(b.checkIn)}</div>
              <div><strong>تاريخ الخروج:</strong> ${esc(b.checkOut)}</div>
            </div>

            <h4 style="font-size:13px; margin-bottom:8px;">سجل الدفعات المستلمة</h4>
            <table style="border:1px solid var(--border); margin-bottom:12px;">
              <thead>
                <tr><th>التاريخ</th><th>طريقة الدفع</th><th>المبلغ</th><th>ملاحظة</th></tr>
              </thead>
              <tbody>
                ${payments.length ? payments.map(p => `
                  <tr>
                    <td>${esc(p.date)}</td>
                    <td>${esc(paymentMethodLabel(p.method))}</td>
                    <td><strong>${fmtMoney(p.amount)}</strong></td>
                    <td>${esc(p.note || '-')}</td>
                  </tr>
                `).join('') : '<tr><td colspan="4" style="text-align:center;">لا توجد دفعات مسجلة</td></tr>'}
              </tbody>
            </table>

            <div class="inv-totals">
              <div class="inv-totals-row"><span>إجمالي قيمة الحجز:</span><strong>${fmtMoney(f.sell)}</strong></div>
              <div class="inv-totals-row"><span>إجمالي المدفوع:</span><strong style="color:var(--success)">${fmtMoney(f.paidTotal)}</strong></div>
              <div class="inv-totals-row big"><span>المتبقي للسداد:</span><span>${fmtMoney(f.remainingOnCustomer)}</span></div>
            </div>

            ${b.notes ? `<p style="font-size:12px; margin-top:14px; color:var(--text-muted);"><strong>ملاحظات:</strong> ${esc(b.notes)}</p>` : ''}
            <div style="margin-top:24px; padding-top:12px; border-top:1px dashed var(--border); text-align:center; font-size:12px; color:var(--text-muted);">
              ${esc(s.invoiceFooter)}
            </div>
          </div>
        `;
        openModal('modal-invoice');
      }

      function copyText(txt) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).catch(() => fallbackCopy(txt));
        } else {
          fallbackCopy(txt);
        }
      }

      function fallbackCopy(txt) {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        ta.remove();
      }


      // --- قائمة دفعات الحجز مع إمكانية حذف دفعة غلط ---
      function openPaymentsListModal(bookingId) {
        const b = state.bookings.find(x => x.id === bookingId);
        if (!b) return;
        const payments = Array.isArray(b.payments) ? b.payments : [];
        document.getElementById('pl-info').textContent = `${b.customerName} — ${b.hotel}`;
        const body = document.getElementById('pl-body');
        body.innerHTML = payments.length ? `
          <table>
            <thead><tr><th>التاريخ</th><th>الطريقة</th><th>المبلغ</th><th>ملاحظة</th><th>حذف</th></tr></thead>
            <tbody>
              ${payments.map(p => `
                <tr>
                  <td>${esc(p.date)}</td>
                  <td>${esc(paymentMethodLabel(p.method))}</td>
                  <td><strong>${fmtMoney(p.amount)}</strong></td>
                  <td>${esc(p.note || '-')}</td>
                  <td><button class="btn btn-danger-outline btn-xs act-del-pay" data-pid="${esc(p.id)}">حذف</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div class="empty-state">لا توجد دفعات مسجلة على هذا الحجز</div>';
        body.querySelectorAll('.act-del-pay').forEach(btn => btn.addEventListener('click', () => {
          askConfirm('حذف دفعة', 'هل تريد حذف هذه الدفعة؟ هيتعدّل حساب العميل والمتعاقد تلقائياً. (لو الدفعة غلط، احذفها وسجّلها من جديد)', async () => {
            b.payments = (b.payments || []).filter(p => p.id !== btn.dataset.pid);
            await saveState();
            showToast('تم حذف الدفعة');
            render();
            openPaymentsListModal(bookingId);
          });
        }));
        openModal('modal-payments-list');
      }


      // --- شاشة صلاحيات الدخول (تظهر للمالك فقط) ---
      async function renderAccessCard(el, wid, titleText) {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
          <div class="card-header"><div class="card-title">${esc(titleText || 'صلاحيات الدخول لهذه الشركة (للمالك فقط)')}</div></div>
          <div class="card-body">
            <p style="font-size:12px; color:var(--text-muted); margin-bottom:12px; line-height:1.7;">
              المالك: <strong dir="ltr">${esc(OWNER_EMAIL)}</strong> (ثابت). أضف هنا إيميلات Google اللي مسموح لها تفتح التطبيق وتعدّل فيه. الإيميل لازم يكون حساب Google فعلي.
            </p>
            <form id="access-form" style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="email" id="access-email" dir="ltr" placeholder="example@gmail.com" required style="flex:1; min-width:220px;" />
              <button type="submit" class="btn btn-primary">إضافة إيميل</button>
            </form>
            <div id="access-list" style="margin-top:14px; font-size:13px;">جاري تحميل القائمة...</div>
          </div>
        `;
        el.appendChild(card);

        const listEl = card.querySelector('#access-list');
        let list = [];
        let loaded = false;

        function draw() {
          if (!loaded) return;
          listEl.innerHTML = list.length ? `
            <table>
              <thead><tr><th>الإيميل المسموح</th><th>إجراء</th></tr></thead>
              <tbody>
                ${list.map(m => `
                  <tr>
                    <td dir="ltr" style="text-align:right;">${esc(m)}</td>
                    <td><button class="btn btn-danger-outline btn-xs act-del-access" data-email="${esc(m)}">حذف</button></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          ` : '<div class="empty-state">لم تضف أي إيميل بعد. حالياً أنت (المالك) الوحيد المسموح له.</div>';
          listEl.querySelectorAll('.act-del-access').forEach(btn => btn.addEventListener('click', () => {
            const email = btn.dataset.email;
            askConfirm('حذف صلاحية', 'هل تريد منع ' + email + ' من دخول التطبيق؟', async () => {
              try {
                list = await saveAllowedEmails(list.filter(x => x !== email), wid);
                showToast('تم حذف الصلاحية');
              } catch (err) {
                showToast('تعذر الحفظ، تأكد من الاتصال بالإنترنت وقواعد Firestore', 'error');
              }
              draw();
            });
          }));
        }

        try {
          list = await loadAllowedEmails(wid);
          loaded = true;
          draw();
        } catch (err) {
          listEl.innerHTML = '<div class="empty-state">تعذر تحميل القائمة (تأكد من الإنترنت ومن نشر قواعد Firestore)</div>';
        }

        card.querySelector('#access-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const input = card.querySelector('#access-email');
          const email = normEmail(input.value);
          if (!isValidEmail(email)) { showToast('الإيميل غير صالح', 'error'); return; }
          if (email === OWNER_EMAIL) { showToast('ده إيميل المالك وله صلاحية دايماً', 'error'); return; }
          if (!loaded) { showToast('استنى لما القائمة تتحمّل', 'error'); return; }
          if (list.includes(email)) { showToast('الإيميل موجود بالفعل', 'error'); return; }
          try {
            list = await saveAllowedEmails([...list, email], wid);
            input.value = '';
            showToast('تمت إضافة الإيميل');
          } catch (err) {
            showToast('تعذر الحفظ، تأكد من الاتصال بالإنترنت وقواعد Firestore', 'error');
          }
          draw();
        });
      }

      // --- مساحة العمل والنسخ (للمالك فقط) ---
      async function renderWorkspaceCard(el) {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
          <div class="card-header"><div class="card-title">مساحة العمل والنسخ (للمالك فقط)</div></div>
          <div class="card-body">
            <div id="ws-info" style="font-size:13px; line-height:1.9;">جاري التحميل...</div>
            <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
              <button class="btn btn-primary" id="ws-backup">تنزيل نسخة كاملة من السحابة</button>
            </div>
            <p style="font-size:12px; color:var(--text-muted); margin-top:14px; line-height:1.8;">
              <strong>خيار التوسّع:</strong> بيانات كل شركة محفوظة في مساحة عمل مستقلة (<span dir="ltr">workspaces/{id}</span>) بقواعد وصلاحيات خاصة بيها. شركتك الحالية في المساحة <span dir="ltr">${esc(WORKSPACE_ID)}</span> وبياناتها مش هتتأثر لو أضفت شركات تانية لاحقاً؛ الإضافة بتكون مساحة جديدة بجانبها، مش تعديل عليها.
              ننصح بتفعيل النسخ الاحتياطي المجدول (أو Point-in-time recovery) لقاعدة Firestore من لوحة Firebase.
            </p>
          </div>
        `;
        el.appendChild(card);
        const infoEl = card.querySelector('#ws-info');
        try {
          const i = await loadWorkspaceInfo();
          const counts = {
            bookings: (state.bookings || []).length, suppliers: (state.suppliers || []).length,
            salesReps: (state.salesReps || []).length, hotels: (state.hotels || []).length
          };
          infoEl.innerHTML = `
            <div>معرّف المساحة: <strong dir="ltr">${esc(i.workspaceId)}</strong></div>
            <div>نظام التخزين: <strong>${i.schemaVersion ? 'v' + esc(String(i.schemaVersion)) + ' (وثيقة لكل سجل)' : 'لم يتم الترحيل بعد'}</strong>${i.migratedAt ? ' · ترحيل بتاريخ ' + esc(new Date(i.migratedAt).toLocaleDateString('ar-EG')) : ''}</div>
            <div>النسخة القديمة (احتياطي): <strong>${i.legacyBackupExists ? 'محفوظة كما هي' : 'غير موجودة'}</strong></div>
            <div>على هذا الجهاز: ${counts.bookings} حجز · ${counts.suppliers} متعاقد · ${counts.salesReps} سيلز · ${counts.hotels} فندق</div>`;
        } catch (e) {
          infoEl.textContent = 'تعذر تحميل المعلومات (تأكد من الإنترنت ومن نشر قواعد Firestore)';
        }
        card.querySelector('#ws-backup').addEventListener('click', async () => {
          try {
            const data = await exportCloudBackup();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `masayef_cloud_backup_${todayISO()}.json`;
            a.click();
            showToast('تم تنزيل نسخة السحابة الكاملة');
          } catch (e) {
            showToast('تعذر تنزيل النسخة، تأكد من الاتصال', 'error');
          }
        });
      }

      // --- الشركات (للمالك فقط): إنشاء شركة بمساحة منفصلة، وفتحها، وإدارة إيميلات مديرها ---
      async function renderCompaniesCard(el) {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
          <div class="card-header"><div class="card-title">الشركات (للمالك فقط)</div></div>
          <div class="card-body">
            <p style="font-size:12px; color:var(--text-muted); margin-bottom:12px; line-height:1.8;">
              كل شركة ليها مساحة بيانات منفصلة تماماً وإيميلات مديرها الخاصة بيها. المدير بيشوف شركته بس. حالياً مفتوح عندك: <strong>${esc(state.settings.companyName || WORKSPACE_ID)}</strong>.
            </p>
            <div id="co-list" style="font-size:13px;">جاري التحميل...</div>
            <hr style="margin:16px 0; border:none; border-top:1px solid var(--border, #ddd);" />
            <form id="co-form" style="display:flex; gap:8px; flex-wrap:wrap; align-items:flex-start;">
              <input type="text" id="co-name" placeholder="اسم الشركة الجديدة" required style="flex:1; min-width:180px;" />
              <input type="text" id="co-emails" dir="ltr" placeholder="إيميل المدير (أو أكتر، مفصولين بفاصلة)" style="flex:2; min-width:240px;" />
              <button type="submit" class="btn btn-primary">إنشاء شركة جديدة</button>
            </form>
          </div>
        `;
        el.appendChild(card);
        const listEl = card.querySelector('#co-list');

        async function draw() {
          let items = [];
          try { items = await listWorkspaces(); }
          catch (e) { listEl.innerHTML = '<div class="empty-state">تعذر تحميل الشركات (تأكد من الإنترنت ومن نشر قواعد Firestore)</div>'; return; }
          listEl.innerHTML = `
            <table>
              <thead><tr><th>الشركة</th><th>المديرين</th><th>إجراء</th></tr></thead>
              <tbody>
                ${items.map(c => `
                  <tr>
                    <td>${esc(c.name)}${c.id === WORKSPACE_ID ? ' <span class="badge">مفتوحة الآن</span>' : ''}</td>
                    <td dir="ltr" style="text-align:right;">${c.members.length ? c.members.map(esc).join('<br>') : '—'}</td>
                    <td>
                      ${c.id === WORKSPACE_ID ? '' : `<button class="btn btn-primary btn-xs act-open-co" data-id="${esc(c.id)}">فتح</button>`}
                      <button class="btn btn-secondary btn-xs act-emails-co" data-id="${esc(c.id)}" data-name="${esc(c.name)}">الإيميلات</button>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
            <div id="co-emails-host"></div>`;
          listEl.querySelectorAll('.act-open-co').forEach(btn => btn.addEventListener('click', () => {
            askConfirm('فتح شركة', 'سيتم فتح الشركة المختارة (بياناتها من السحابة). تأكد إنك متصل بالإنترنت وإن تعديلاتك الأخيرة اتحفظت. متابعة؟', async () => {
              await switchWorkspace(btn.dataset.id);
            });
          }));
          listEl.querySelectorAll('.act-emails-co').forEach(btn => btn.addEventListener('click', async () => {
            const host = listEl.querySelector('#co-emails-host');
            host.innerHTML = '';
            await renderAccessCard(host, btn.dataset.id, 'إيميلات مدير شركة: ' + btn.dataset.name);
            const rendered = host.lastElementChild;
            if (rendered && rendered.scrollIntoView) rendered.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }));
        }
        draw();

        card.querySelector('#co-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const name = card.querySelector('#co-name').value.trim();
          const emails = card.querySelector('#co-emails').value.split(/[,;\s]+/).map(normEmail).filter(Boolean);
          if (!name) { showToast('اكتب اسم الشركة', 'error'); return; }
          if (emails.some(x => !isValidEmail(x))) { showToast('فيه إيميل غير صالح', 'error'); return; }
          if (emails.includes(OWNER_EMAIL)) { showToast('إيميلك أنت (المالك) له صلاحية على كل الشركات تلقائياً، شيله من القائمة', 'error'); return; }
          try {
            const c = await createWorkspace(name, emails);
            card.querySelector('#co-name').value = '';
            card.querySelector('#co-emails').value = '';
            showToast('تم إنشاء الشركة "' + c.name + '". تقدر تفتحها من القائمة.');
            draw();
          } catch (err) {
            showToast('تعذر إنشاء الشركة، تأكد من الاتصال ومن نشر قواعد Firestore', 'error');
          }
        });
      }
