// ==========================================
// storage.js - Local Persistence (IndexedDB),
// Persistent Storage, PC File Sync & Backups
// ==========================================
// --- Constants & Helpers ---
      const DB_NAME = 'MasayefProDB';
      const DB_VERSION = 1;
      const STORE_NAME = 'appState';
      const FALLBACK_KEY = 'masayef_pro_local_v1';

      const PAYMENT_METHODS = {
        owner_instapay: { label: 'إنستاباي لتيمو', badge: 'badge-purple', ownerSide: true },
        owner_wallet: { label: 'محفظة لتيمو', badge: 'badge-warning', ownerSide: true },
        owner_cash: { label: 'كاش مع تيمو', badge: 'badge-teal', ownerSide: true },
        direct_supplier_bank: { label: 'تحويل بنكي للمتعاقد', badge: 'badge-info', ownerSide: false }
      };

      const STATUS_LABELS = {
        confirmed: { label: 'مؤكد', badge: 'badge-success' },
        pending: { label: 'مبدئي', badge: 'badge-warning' },
        checked_in: { label: 'تم التسكين', badge: 'badge-teal' },
        cancelled: { label: 'ملغي', badge: 'badge-danger' }
      };

      let currentTab = 'dashboard';
      let currentInvoiceBookingId = null;
      let confirmCallback = null;
      let waSelectedPhones = new Set();
      let waSentPhones = new Set();
      let isStoragePersisted = false;
      let linkedFileHandle = null;
      let backupBannerDismissed = false;

      function uid(prefix) {
        return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      }

      // تاريخ اليوم بالتوقيت المحلي للجهاز (toISOString بيرجّع UTC وبيدّي تاريخ امبارح بعد منتصف الليل في مصر)
      function todayISO() {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      }

      function fmtMoney(n) {
        const num = Number(n) || 0;
        return num.toLocaleString('en-US') + ' ج.م';
      }

      function esc(str) {
        return String(str == null ? '' : str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function normalizeEgyptPhone(phone) {
        let p = String(phone || '').replace(/\D/g, '');
        if (p.startsWith('00')) p = p.slice(2);
        if (p.startsWith('01') && p.length === 11) p = '20' + p.slice(1);
        else if (p.startsWith('1') && p.length === 10) p = '20' + p;
        return p;
      }

      function showToast(msg, type = 'success') {
        const container = document.getElementById('toast-container');
        const t = document.createElement('div');
        t.className = 'toast ' + type;
        t.textContent = msg;
        container.appendChild(t);
        setTimeout(() => { t.remove(); }, 3200);
      }

      function openModal(id) {
        document.getElementById(id).classList.add('open');
      }

      function closeModal(id) {
        document.getElementById(id).classList.remove('open');
      }

      function askConfirm(title, msg, onYes) {
        document.getElementById('confirm-title').textContent = title;
        document.getElementById('confirm-msg').textContent = msg;
        confirmCallback = onYes;
        openModal('modal-confirm');
      }

      // --- Default / Initial Realistic Data ---
      function createDefaultState() {
        const s1 = 'sup_nile';
        const s2 = 'sup_redsea';
        const r1 = 'rep_karim';
        const r2 = 'rep_mona';
        return {
          settings: {
            companyName: 'ترافيل هوب للسياحة والمصايف',
            ownerName: 'أحمد (صاحب الشركة)',
            companyPhone: '01001234567',
            companyAddress: 'الجيزة - المهندسين',
            invoiceFooter: 'شكراً لاختياركم شركتنا • نتمنى لكم إقامة سعيدة',
            logoDataUrl: '',
            lastBackupAt: ''
          },
          hotels: [
            { id: 'ht_savoy', name: 'سافوي شرم الشيخ', city: 'شرم الشيخ', supplierId: s1, notes: '' },
            { id: 'ht_porto', name: 'بورتو السخنة', city: 'العين السخنة', supplierId: s1, notes: '' },
            { id: 'ht_albatros', name: 'الباتروس وايت بيتش الغردقة', city: 'الغردقة', supplierId: s2, notes: '' }
          ],
          suppliers: [
            { id: s1, name: 'شركة النيل للسياحة (متعاقد)', phone: '01112223334', bank: 'CIB - 1000458921', hotels: 'شرم الشيخ، العين السخنة' },
            { id: s2, name: 'أبو علي للقرى السياحية', phone: '01223334445', bank: 'بنك مصر - 200451290', hotels: 'الغردقة، الساحل الشمالي' }
          ],
          salesReps: [
            { id: r1, name: 'كريم عادل', phone: '01098887776', rate: 50 },
            { id: r2, name: 'منى سامي', phone: '01554443332', rate: 50 }
          ],
          bookings: [
            {
              id: 'bk_101',
              customerName: 'محمد طارق',
              customerPhone: '01011223344',
              hotel: 'سافوي شرم الشيخ',
              roomType: 'غرفة دبل إطلالة حديقة - نصف إقامة',
              checkIn: '2026-12-18',
              checkOut: '2026-12-22',
              supplierId: s1,
              sellerId: 'owner',
              sellPrice: 14000,
              costPrice: 11800,
              status: 'confirmed',
              notes: 'دور علوي قريب من البسين',
              payments: [
                { id: 'pay_1', amount: 5000, method: 'owner_instapay', date: '2026-12-01', note: 'عربون إنستاباي' },
                { id: 'pay_2', amount: 9000, method: 'direct_supplier_bank', date: '2026-12-04', note: 'باقي المبلغ تحويل بنكي للشركة' }
              ],
              createdAt: '2026-12-01'
            },
            {
              id: 'bk_102',
              customerName: 'سارة إبراهيم',
              customerPhone: '01144556677',
              hotel: 'بورتو السخنة',
              roomType: 'شاليه غرفتين صف أول',
              checkIn: '2026-12-24',
              checkOut: '2026-12-27',
              supplierId: s1,
              sellerId: r1,
              sellPrice: 9500,
              costPrice: 8000,
              status: 'confirmed',
              notes: '',
              payments: [
                { id: 'pay_3', amount: 4500, method: 'owner_wallet', date: '2026-12-03', note: 'فودافون كاش' }
              ],
              createdAt: '2026-12-03'
            },
            {
              id: 'bk_103',
              customerName: 'خالد المنشاوي',
              customerPhone: '01277889900',
              hotel: 'الباتروس وايت بيتش الغردقة',
              roomType: 'غرفة ثلاثية - إقامة شاملة',
              checkIn: '2026-12-28',
              checkOut: '2027-01-02',
              supplierId: s2,
              sellerId: r2,
              sellPrice: 22000,
              costPrice: 19000,
              status: 'pending',
              notes: 'رحلة رأس السنة',
              payments: [
                { id: 'pay_4', amount: 10000, method: 'owner_instapay', date: '2026-12-05', note: 'دفعة حجز' }
              ],
              createdAt: '2026-12-05'
            }
          ],
          settlements: [
            { id: 'st_1', supplierId: s2, direction: 'to_supplier', amount: 8000, method: 'تحويل بنكي', date: '2026-12-05', note: 'توريد دفعة حجز الغردقة' }
          ],
          payouts: [
            { id: 'po_1', repId: r1, amount: 500, method: 'إنستاباي', date: '2026-12-04', note: 'جزء من عمولة السخنة' }
          ],
          extraCustomers: [],
          meta: { demo: true }
        };
      }

      let state = createDefaultState();

      // --- Normalization & Merge (لحماية التطبيق من نسخ ناقصة ولدمج بيانات الجهاز مع السحابة) ---
      const CLOUD_DOC_LIMIT_CHARS = 900000; // حد Firestore 1MB للوثيقة، نسيب هامش أمان

      function normalizeState(s) {
        if (!s || typeof s !== 'object') s = {};
        const defaults = createDefaultState();
        ['hotels', 'suppliers', 'salesReps', 'bookings', 'settlements', 'payouts', 'extraCustomers'].forEach(k => {
          if (!Array.isArray(s[k])) s[k] = [];
        });
        s.settings = Object.assign({}, defaults.settings, (s.settings && typeof s.settings === 'object') ? s.settings : {});
        if (!s.meta || typeof s.meta !== 'object') s.meta = {};
        s.bookings.forEach(b => {
          if (!Array.isArray(b.payments)) b.payments = [];
          // تثبيت نسبة السيلز وقت الحجز كي لا تتغير العمولات القديمة لو اتعدلت النسبة بعدين
          if (b.sellerId && b.sellerId !== 'owner' && typeof b.repRate !== 'number') {
            const rep = s.salesReps.find(r => r.id === b.sellerId);
            const r = rep ? Number(rep.rate) : NaN;
            if (Number.isFinite(r)) b.repRate = r;
          }
        });
        return s;
      }

      function _keyOf(x, i) {
        return (x && x.id != null) ? String(x.id) : ('__i' + i + '_' + JSON.stringify(x));
      }

      function _mergeById(preferred, other, mergeItem) {
        const map = new Map();
        (other || []).forEach((x, i) => map.set(_keyOf(x, i), x));
        (preferred || []).forEach((x, i) => {
          const k = _keyOf(x, i);
          map.set(k, (map.has(k) && mergeItem) ? mergeItem(x, map.get(k)) : x);
        });
        return Array.from(map.values());
      }

      // دمج نسختين: الأحدث (حسب meta.updatedAt) ليها الأولوية في التعارض، والعناصر الموجودة في طرف واحد بس بتتحفظ.
      // ملاحظة: الحذف مش بيتزامن (عنصر اتحذف في جهاز ممكن يرجع من جهاز تاني).
      function mergeStates(local, remote) {
        local = normalizeState(local);
        remote = normalizeState(remote);
        const lt = Number(local.meta.updatedAt) || 0;
        const rt = Number(remote.meta.updatedAt) || 0;
        const pref = lt >= rt ? local : remote;
        const other = pref === local ? remote : local;
        const mergeBooking = (a, b) => Object.assign({}, a, { payments: _mergeById(a.payments, b.payments) });
        const merged = Object.assign({}, pref);
        ['hotels', 'suppliers', 'salesReps', 'settlements', 'payouts', 'extraCustomers'].forEach(k => {
          merged[k] = _mergeById(pref[k], other[k]);
        });
        merged.bookings = _mergeById(pref.bookings, other.bookings, mergeBooking);
        merged.settings = Object.assign({}, other.settings, pref.settings);
        merged.meta = Object.assign({}, other.meta, pref.meta, { demo: false });
        return merged;
      }

      function isDemoState(s) {
        return !!(s && s.meta && s.meta.demo);
      }

      function cloudSizeOk(s) {
        try { return JSON.stringify(s).length <= CLOUD_DOC_LIMIT_CHARS; } catch (e) { return false; }
      }

      // --- IndexedDB + LocalStorage Persistence ---
      function openDB() {
        return new Promise((resolve, reject) => {
          if (!window.indexedDB) return reject(new Error('No IndexedDB'));
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME);
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }

      async function loadState() {
        try {
          const db = await openDB();
          const data = await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get('main');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          if (data && data.bookings) {
            state = normalizeState(data);
            ensureHotelsList();
            return;
          }
        } catch (e) {}

        try {
          const raw = localStorage.getItem(FALLBACK_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.bookings) {
              state = normalizeState(parsed);
              ensureHotelsList();
              return;
            }
          }
        } catch (e) {}

        if (fbDocRef && fbAuth && fbAuth.currentUser) {
          try {
            const snap = await fbDocRef.get();
            if (snap.exists && snap.data() && snap.data().bookings) {
              state = normalizeState(snap.data());
              ensureHotelsList();
              return;
            }
          } catch (e) {}
        }
        // أول تشغيل: بيانات تجريبية محلية فقط (علامة meta.demo) ومش بتتبعت للسحابة
        state = createDefaultState();
        await saveLocalOnly();
      }

      async function syncWithFirestoreOnLogin(onRemoteUpdate) {
        if (!fbDocRef) return;
        try {
          const snap = await fbDocRef.get();
          const remote = (snap.exists && snap.data() && snap.data().bookings) ? snap.data() : null;
          if (remote) {
            if (isDemoState(state)) {
              // الجهاز عليه بيانات تجريبية بس: ناخد السحابة كما هي
              state = normalizeState(remote);
            } else {
              // الجهاز عليه شغل حقيقي: ندمجه مع السحابة بدل ما نمسحه
              state = mergeStates(state, remote);
            }
            ensureHotelsList();
            await saveLocalOnly();
            if (!isDemoState(state) && cloudSizeOk(state)) await fbDocRef.set(state);
          } else if (!isDemoState(state)) {
            if (cloudSizeOk(state)) await fbDocRef.set(state);
            else if (typeof showToast === 'function') showToast('حجم البيانات (غالباً اللوجو) أكبر من حد السحابة، صغّر اللوجو للمزامنة', 'error');
          }
          // لو السحابة فاضية والجهاز عليه بيانات تجريبية: مفيش رفع
        } catch (e) {}

        if (fbUnsubscribe) fbUnsubscribe();
        fbUnsubscribe = fbDocRef.onSnapshot((doc) => {
          if (!doc.exists || doc.metadata.hasPendingWrites) return;
          const remote = doc.data();
          if (remote && remote.bookings) {
            isSyncingFromCloud = true;
            state = normalizeState(remote);
            ensureHotelsList();
            saveLocalOnly().then(() => {
              isSyncingFromCloud = false;
              if (typeof onRemoteUpdate === 'function') onRemoteUpdate();
            });
          }
        }, () => {});
      }

      function ensureHotelsList() {
        if (!Array.isArray(state.hotels)) state.hotels = [];
        state.hotels = state.hotels.filter(h => h && typeof h.name === 'string' && h.name.trim());
        const existingNames = new Set(state.hotels.map(h => h.name.trim()));
        state.bookings.forEach(b => {
          const hn = (b.hotel || '').trim();
          if (hn && !existingNames.has(hn)) {
            existingNames.add(hn);
            state.hotels.push({ id: uid('ht'), name: hn, city: '', supplierId: b.supplierId || '', notes: '' });
          }
        });
      }

      const supportsFilePicker = typeof window.showSaveFilePicker === 'function';

      async function initStorageProtection() {
        try {
          if (navigator.storage && navigator.storage.persisted) {
            isStoragePersisted = await navigator.storage.persisted();
            if (!isStoragePersisted && navigator.storage.persist) {
              isStoragePersisted = await navigator.storage.persist();
            }
          }
        } catch (e) {}
        if (supportsFilePicker) {
          try {
            const db = await openDB();
            const handle = await new Promise((resolve) => {
              const tx = db.transaction(STORE_NAME, 'readonly');
              const req = tx.objectStore(STORE_NAME).get('linkedFileHandle');
              req.onsuccess = () => resolve(req.result || null);
              req.onerror = () => resolve(null);
            });
            if (handle) linkedFileHandle = handle;
          } catch (e) {}
        } else {
          linkedFileHandle = null;
        }
        updateStorageStatusUI();
      }

      function updateStorageStatusUI() {
        const el = document.getElementById('storage-status');
        if (!el) return;
        const cloudText = (fbAuth && fbAuth.currentUser) ? 'سحابي + أوفلاين ✓' : (isStoragePersisted ? 'تخزين دائم مفعّل ✓' : 'تخزين محلي (IndexedDB)');
        const persistText = cloudText;
        const fileText = (supportsFilePicker && linkedFileHandle) ? ' • مربوط بملف ✓' : '';
        el.textContent = persistText + fileText;
      }

      async function writeToLinkedFile() {
        if (!linkedFileHandle) return false;
        try {
          if (linkedFileHandle.queryPermission) {
            const perm = await linkedFileHandle.queryPermission({ mode: 'readwrite' });
            if (perm !== 'granted') return false;
          }
          const writable = await linkedFileHandle.createWritable();
          await writable.write(JSON.stringify(state, null, 2));
          await writable.close();
          state.settings.lastBackupAt = todayISO();
          return true;
        } catch (e) {
          return false;
        }
      }

      function downloadJsonBackup() {
        state.settings.lastBackupAt = todayISO();
        saveState();
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `masayef_backup_${todayISO()}.json`;
        a.click();
        showToast('تم تنزيل النسخة الاحتياطية');
        renderBackupBanner();
      }

      async function saveLocalOnly() {
        try {
          const db = await openDB();
          await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).put(state, 'main');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        } catch (e) {}
        try {
          localStorage.setItem(FALLBACK_KEY, JSON.stringify(state));
        } catch (e) {}
      }

      async function saveState() {
        if (!state.meta || typeof state.meta !== 'object') state.meta = {};
        state.meta.demo = false;
        state.meta.updatedAt = Date.now();
        await saveLocalOnly();
        await writeToLinkedFile();
        if (!isSyncingFromCloud && fbDocRef && fbAuth && fbAuth.currentUser) {
          if (!cloudSizeOk(state)) {
            if (typeof showToast === 'function') {
              showToast('تم الحفظ محلياً فقط: حجم البيانات (غالباً اللوجو) أكبر من حد السحابة 1MB، صغّر اللوجو', 'error');
            }
            return;
          }
          try {
            await fbDocRef.set(state);
          } catch (e) {
            if (typeof showToast === 'function') {
              showToast('تم الحفظ محلياً؛ تعذر الرفع السحابي (تحقق من الصلاحيات أو حجم اللوجو)', 'error');
            }
          }
        }
      }


// --- Firebase Configuration & Offline Firestore Sync ---
const firebaseConfig = {
  apiKey: "AIzaSyD2o2yWG-XvN4nOFPlPsvJkn2_Ky7CYOSk",
  authDomain: "masayef-pro.firebaseapp.com",
  projectId: "masayef-pro",
  storageBucket: "masayef-pro.firebasestorage.app",
  messagingSenderId: "161492789080",
  appId: "1:161492789080:web:362529c034c50e4ba0a72d"
};

let fbDb = null;
let fbAuth = null;
let fbDocRef = null;
let fbAccessRef = null;
let currentUserIsOwner = false;
let fbUnsubscribe = null;
let isSyncingFromCloud = false;

if (typeof firebase !== 'undefined') {
  try {
    firebase.initializeApp(firebaseConfig);
    fbAuth = firebase.auth();
    fbDb = firebase.firestore();
    fbDb.enablePersistence({ synchronizeTabs: true }).catch(() => {});
    fbDocRef = fbDb.collection('workspaces').doc('temo_main');
    fbAccessRef = fbDb.collection('config').doc('access');
  } catch (e) {}
}


// --- Access Control (قائمة الإيميلات المسموحة) ---
// ملاحظة: الفحص هنا لتجربة المستخدم فقط؛ الحماية الحقيقية في قواعد Firestore (firestore.rules)
const OWNER_EMAIL = 'ggargabela@gmail.com';

function normEmail(e) {
  return String(e == null ? '' : e).trim().toLowerCase();
}

function isValidEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

// بترجع { ok, isOwner, reason? }
async function checkAccess(user) {
  const email = normEmail(user && user.email);
  if (!email) return { ok: false, isOwner: false, reason: 'no_email' };
  if (email === OWNER_EMAIL) return { ok: true, isOwner: true };
  if (!fbAccessRef) return { ok: true, isOwner: false };
  try {
    const snap = await fbAccessRef.get();
    const data = snap.exists ? snap.data() : null;
    const list = (data && Array.isArray(data.allowed)) ? data.allowed.map(normEmail) : [];
    return list.includes(email) ? { ok: true, isOwner: false } : { ok: false, isOwner: false, reason: 'not_listed' };
  } catch (e) {
    if (e && e.code === 'permission-denied') return { ok: false, isOwner: false, reason: 'denied' };
    // مفيش نت: نسمح بالشغل على بيانات الجهاز (الحساب كان مسجل دخول قبل كده)
    return { ok: true, isOwner: false, offline: true };
  }
}

async function loadAllowedEmails() {
  if (!fbAccessRef) return [];
  const snap = await fbAccessRef.get();
  const data = snap.exists ? snap.data() : null;
  return (data && Array.isArray(data.allowed)) ? data.allowed.map(normEmail).filter(Boolean) : [];
}

async function saveAllowedEmails(list) {
  if (!fbAccessRef) throw new Error('no-firebase');
  const clean = Array.from(new Set(list.map(normEmail).filter(e => e && e !== OWNER_EMAIL)));
  await fbAccessRef.set({ owner: OWNER_EMAIL, allowed: clean });
  return clean;
}
