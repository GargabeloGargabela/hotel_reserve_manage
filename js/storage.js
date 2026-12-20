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
        owner_instapay: { label: 'إنستاباي ل{owner}', badge: 'badge-purple', ownerSide: true },
        owner_wallet: { label: 'محفظة ل{owner}', badge: 'badge-warning', ownerSide: true },
        owner_cash: { label: 'كاش مع {owner}', badge: 'badge-teal', ownerSide: true },
        direct_supplier_bank: { label: 'تحويل بنكي للمتعاقد', badge: 'badge-info', ownerSide: false }
      };

      // اسم صاحب الشغل المعروض في التطبيق كله: من الإعدادات، وافتراضياً "مدير الشركة"
      const DEFAULT_OWNER_LABEL = 'مدير الشركة';
      function ownerLabel() {
        const n = state && state.settings && typeof state.settings.ownerName === 'string' ? state.settings.ownerName.trim() : '';
        return n || DEFAULT_OWNER_LABEL;
      }
      function paymentMethodLabel(key) {
        const m = PAYMENT_METHODS[key];
        return m ? m.label.replace('{owner}', ownerLabel()) : key;
      }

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

      // صورة اللوجو: بنسمح بـ data:image أو https فقط (أي حاجة تانية بتتحول لفاضي)
      function safeImgSrc(u) {
        const x = String(u == null ? '' : u).trim();
        return /^data:image\/(png|jpe?g|gif|webp|svg\+xml|bmp|x-icon);/i.test(x) || /^https:\/\//i.test(x) ? x : '';
      }

      // حماية تصدير CSV من حقن المعادلات في Excel: أي نص بيبدأ بـ = + - @ أو tab/CR بنحط قبله '
      function csvSafe(v) {
        if (typeof v !== 'string') return v;
        if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?\d[\d\s.,-]*$/.test(v)) return "'" + v;
        return v;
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
            ownerName: '',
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
        if (s.settings.ownerName === 'أحمد (صاحب الشركة)') s.settings.ownerName = ''; // قيمة تجريبية قديمة
        if (!s.meta || typeof s.meta !== 'object') s.meta = {};
        s.bookings.forEach(b => {
          if (!Array.isArray(b.payments)) b.payments = [];
          // دفعات قديمة من غير id: id ثابت (نفس القيمة على كل الأجهزة) عشان تتزامن كوثائق مستقلة
          b.payments.forEach((p, i) => { if (p && p.id == null) p.id = 'pay_' + b.id + '_' + i; });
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
        await _loadStateInner();
        loadSyncedIds();
        rebuildMirror();
      }

      async function _loadStateInner() {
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
        const changes = diffAgainstMirror();
        await saveLocalOnly();
        await writeToLinkedFile();
        pushChanges(changes); // الرفع للسحابة في الخلفية (Firestore بيحتفظ بالطابور أوفلاين)، من غير ما نعطّل الواجهة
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
let fbWsRef = null;            // workspaces/{WORKSPACE_ID}
let fbLegacyAccessRef = null;  // config/access (توافق مؤقت مع النسخة القديمة)
let localMirror = { settings: '' };
let syncedIds = {};
let cloudStarted = false;
let cloudStatus = 'idle';
let cloudUnsubs = [];
let cloudReconciled = {};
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
    fbWsRef = fbDocRef;
    fbAccessRef = fbWsRef.collection('meta').doc('access');
    fbLegacyAccessRef = fbDb.collection('config').doc('access');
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

// قراءة قائمة إيميلات من وثيقة: بترجع null لو الوثيقة مش موجودة
async function _readAllowList(ref) {
  const snap = await ref.get();
  if (!snap.exists) return null;
  const data = snap.data();
  return (data && Array.isArray(data.allowed)) ? data.allowed.map(normEmail).filter(Boolean) : [];
}

// بترجع { ok, isOwner, reason? }
// المصدر الأساسي: workspaces/{id}/meta/access، وبنرجع لـ config/access القديمة لو الأساسية لسه مش موجودة (فترة الانتقال)
async function checkAccess(user) {
  const email = normEmail(user && user.email);
  if (!email) return { ok: false, isOwner: false, reason: 'no_email' };
  if (email === OWNER_EMAIL) return { ok: true, isOwner: true };
  // الشركات اللي الإيميل ده عضو فيها (فهرس directory)
  if (fbDb) {
    try {
      const q = await fbDb.collection('directory').where('members', 'array-contains', email).get();
      const ids = [];
      q.forEach(d => ids.push(String(d.id)));
      if (ids.length) return { ok: true, isOwner: false, workspaces: ids };
    } catch (e) {
      if (!(e && e.code === 'permission-denied')) {
        let last = null;
        try { last = localStorage.getItem(LOCAL_WS_KEY); } catch (x) {}
        return { ok: true, isOwner: false, offline: true, workspaces: last ? [last] : [] };
      }
    }
  }
  if (!fbAccessRef) return { ok: true, isOwner: false };
  let list = null;
  let denied = false;
  try {
    list = await _readAllowList(fbAccessRef);
  } catch (e) {
    if (e && e.code === 'permission-denied') denied = true;
    else return { ok: true, isOwner: false, offline: true }; // مفيش نت: نشتغل على بيانات الجهاز
  }
  if (list === null && fbLegacyAccessRef) {
    try {
      list = await _readAllowList(fbLegacyAccessRef);
    } catch (e) {
      if (e && e.code === 'permission-denied') return { ok: false, isOwner: false, reason: 'denied' };
      return { ok: true, isOwner: false, offline: true };
    }
  }
  if (list === null) return { ok: false, isOwner: false, reason: denied ? 'denied' : 'not_listed' };
  return list.includes(email) ? { ok: true, isOwner: false } : { ok: false, isOwner: false, reason: 'not_listed' };
}

function _accessRefOf(wid) {
  if (!wid || wid === WORKSPACE_ID) return fbAccessRef;
  return fbDb ? fbDb.collection('workspaces').doc(wid).collection('meta').doc('access') : null;
}

async function loadAllowedEmails(wid) {
  const ref = _accessRefOf(wid);
  if (!ref) return [];
  let list = await _readAllowList(ref);
  if (list === null && fbLegacyAccessRef && (!wid || wid === DEFAULT_WORKSPACE_ID)) {
    try { list = await _readAllowList(fbLegacyAccessRef); } catch (e) {}
  }
  return list || [];
}

async function saveAllowedEmails(list, wid) {
  wid = wid || WORKSPACE_ID;
  const accessRef = _accessRefOf(wid);
  if (!accessRef) throw new Error('no-firebase');
  const clean = Array.from(new Set(list.map(normEmail).filter(e => e && e !== OWNER_EMAIL)));
  const doc = { owner: OWNER_EMAIL, allowed: clean };
  await accessRef.set(doc);
  // الفهرس: بيخلّي المستخدم يلاقي شركته
  if (fbDb) { try { await fbDb.collection('directory').doc(wid).set({ members: clean }, { merge: true }); } catch (e) {} }
  // نسخة مطابقة في المسار القديم طول فترة التوافق (للشركة الأولى فقط)، عشان حذف إيميل يسري على النسخة القديمة كمان
  if (wid === DEFAULT_WORKSPACE_ID && fbLegacyAccessRef) { try { await fbLegacyAccessRef.set(doc); } catch (e) {} }
  return clean;
}


// --- البيانات التجريبية: كشفها وحذفها (من غير ما نلمس بياناتك الحقيقية) ---
const DEMO_IDS = {
  bookings: ['bk_101', 'bk_102', 'bk_103'],
  suppliers: ['sup_nile', 'sup_redsea'],
  salesReps: ['rep_karim', 'rep_mona'],
  hotels: ['ht_savoy', 'ht_porto', 'ht_albatros'],
  settlements: ['st_1'],
  payouts: ['po_1']
};

function hasDemoData(s) {
  if (!s) return false;
  return Object.keys(DEMO_IDS).some(k => (s[k] || []).some(x => x && DEMO_IDS[k].includes(x.id)));
}

// بيحذف العناصر التجريبية بس. المتعاقد/السيلز/الفندق التجريبي بيفضل لو فيه حجز أو حركة حقيقية مرتبطة بيه.
function removeDemoData() {
  const isDemo = (k, x) => DEMO_IDS[k].includes(x && x.id);
  let total = 0;
  const strip = (k) => {
    const before = (state[k] || []).length;
    state[k] = (state[k] || []).filter(x => !isDemo(k, x));
    total += before - state[k].length;
  };
  strip('bookings');
  strip('settlements');
  strip('payouts');

  const usedSup = new Set(state.bookings.map(b => b.supplierId).concat(state.settlements.map(x => x.supplierId)));
  const usedRep = new Set(state.bookings.map(b => b.sellerId).concat(state.payouts.map(x => x.repId)));
  const usedHotel = new Set(state.bookings.map(b => (b.hotel || '').trim()));

  const before = { s: state.suppliers.length, r: state.salesReps.length, h: state.hotels.length };
  state.suppliers = state.suppliers.filter(x => !(isDemo('suppliers', x) && !usedSup.has(x.id)));
  state.salesReps = state.salesReps.filter(x => !(isDemo('salesReps', x) && !usedRep.has(x.id)));
  state.hotels = state.hotels.filter(x => !(isDemo('hotels', x) && !usedHotel.has((x.name || '').trim())));
  total += (before.s - state.suppliers.length) + (before.r - state.salesReps.length) + (before.h - state.hotels.length);

  if (!state.meta || typeof state.meta !== 'object') state.meta = {};
  state.meta.demo = false;
  return { total };
}

// --- عزل بيانات الجهاز بين الحسابات ---
const LOCAL_OWNER_KEY = 'masayef_pro_local_owner';

async function clearLocalData() {
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete('main');
      store.delete('linkedFileHandle');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch (e) {}
  try { localStorage.removeItem(FALLBACK_KEY); } catch (e) {}
  try { localStorage.removeItem(SYNCED_IDS_KEY); localStorage.removeItem(SCHEMA_OK_KEY); localStorage.removeItem(LOCAL_WS_KEY); } catch (e) {}
  linkedFileHandle = null;
  state = createDefaultState();
  syncedIds = {};
  rebuildMirror();
}

// لو الجهاز كان لحساب تاني، بنمسح بياناته المحلية قبل ما الحساب الجديد يشتغل (البيانات الأصلية في السحابة)
async function claimLocalDataFor(email) {
  const e = normEmail(email);
  let last = null;
  try { last = localStorage.getItem(LOCAL_OWNER_KEY); } catch (x) {}
  if (last && last !== e) await clearLocalData();
  try { localStorage.setItem(LOCAL_OWNER_KEY, e); } catch (x) {}
}


// ==========================================================================
// Cloud sync v2: وثيقة لكل سجل تحت workspaces/{WORKSPACE_ID}/{collection}/{id}
// - الحذف بيتزامن فعلاً بين الأجهزة
// - كل سجل عليه _u (وقت آخر تعديل) والأحدث يكسب
// - الدفعات (payments) وثائق مستقلة (فيها bookingId) عشان دفعتين من جهازين على نفس الحجز ما يضيعوش
// - الوثيقة القديمة workspaces/{id} (الشكل v1) بتتساب كما هي كنسخة احتياطية
// - كل شركة = workspace مستقل (بيانات + قائمة إيميلات)، والمالك بيديرهم من directory
// ==========================================================================
const DEFAULT_WORKSPACE_ID = 'temo_main';
let WORKSPACE_ID = DEFAULT_WORKSPACE_ID;
const SCHEMA_VERSION = 2;
const CLOUD_COLLECTIONS = ['bookings', 'suppliers', 'salesReps', 'hotels', 'settlements', 'payouts', 'extraCustomers', 'payments'];
const SYNCED_IDS_KEY = 'masayef_pro_synced_ids_v2';
const SCHEMA_OK_KEY = 'masayef_pro_schema_ok';
const LAST_WS_KEY = 'masayef_pro_active_ws';
const LOCAL_WS_KEY = 'masayef_pro_local_ws';
const SETTINGS_DOC_LIMIT_CHARS = 900000;
let orphanPayments = {};

function schemaKey() { return WORKSPACE_ID === DEFAULT_WORKSPACE_ID ? SCHEMA_OK_KEY : SCHEMA_OK_KEY + '_' + WORKSPACE_ID; }

function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
    .map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}
function stripU(item) { const c = Object.assign({}, item); delete c._u; return c; }
function settingsForCloud(st) { const c = Object.assign({}, st || {}); delete c._u; delete c.lastBackupAt; return c; }
function plain(o) { return JSON.parse(JSON.stringify(o)); }
function sset(col) { return syncedIds[col] || (syncedIds[col] = new Set()); }
function wsCol(col) { return fbWsRef.collection(col); }
function wsMeta(name) { return fbWsRef.collection('meta').doc(name); }
function cloudActive() { return !!(fbWsRef && fbDb && fbAuth && fbAuth.currentUser && cloudStarted); }

// --- تحويل الحالة إلى سجلات سحابية: {id, doc (شكل السحابة), src (الكائن الأصلي)} ---
function entriesOf(st, col) {
  const out = [];
  if (col === 'payments') {
    (st.bookings || []).forEach(b => {
      if (!b || b.id == null) return;
      (Array.isArray(b.payments) ? b.payments : []).forEach(p => {
        if (p && p.id != null) out.push({ id: String(p.id), src: p, doc: Object.assign({}, p, { bookingId: b.id }) });
      });
    });
    return out;
  }
  (st[col] || []).forEach(it => {
    if (!it || it.id == null) return;
    const doc = Object.assign({}, it);
    if (col === 'bookings') delete doc.payments;
    out.push({ id: String(it.id), src: it, doc });
  });
  return out;
}
function localEntries(col) { return entriesOf(state, col); }

function findPayment(id) {
  for (const b of (state.bookings || [])) {
    const arr = Array.isArray(b.payments) ? b.payments : [];
    const idx = arr.findIndex(p => p && String(p.id) === id);
    if (idx !== -1) return { booking: b, idx };
  }
  return null;
}

function loadSyncedIds() {
  syncedIds = {};
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(SYNCED_IDS_KEY) || 'null'); } catch (e) {}
  CLOUD_COLLECTIONS.forEach(c => { syncedIds[c] = new Set((raw && Array.isArray(raw[c])) ? raw[c] : []); });
}
function saveSyncedIds() {
  try {
    const o = {};
    CLOUD_COLLECTIONS.forEach(c => { o[c] = Array.from(sset(c)); });
    localStorage.setItem(SYNCED_IDS_KEY, JSON.stringify(o));
  } catch (e) {}
}

// المرآة = آخر حالة اتحفظت (بنقارن بيها عشان نعرف إيه اللي اتغير وإيه اللي اتحذف)
function rebuildMirror() {
  localMirror = { settings: canon(settingsForCloud(state.settings)) };
  CLOUD_COLLECTIONS.forEach(col => {
    const m = new Map();
    localEntries(col).forEach(e => m.set(e.id, canon(stripU(e.doc))));
    localMirror[col] = m;
  });
}

function diffAgainstMirror() {
  const now = Date.now();
  const out = { upserts: {}, deletes: {}, settings: null };
  CLOUD_COLLECTIONS.forEach(col => {
    const m = localMirror[col] || (localMirror[col] = new Map());
    const seen = new Set();
    const ups = [];
    localEntries(col).forEach(e => {
      seen.add(e.id);
      const c = canon(stripU(e.doc));
      if (m.get(e.id) !== c) {
        e.src._u = now; e.doc._u = now;
        ups.push(e.doc);
        m.set(e.id, c);
      }
    });
    const dels = [];
    m.forEach((_, id) => { if (!seen.has(id)) dels.push(id); });
    dels.forEach(id => m.delete(id));
    if (ups.length) out.upserts[col] = ups;
    if (dels.length) out.deletes[col] = dels;
  });
  if (!state.settings || typeof state.settings !== 'object') state.settings = {};
  const sc = canon(settingsForCloud(state.settings));
  if (sc !== localMirror.settings) {
    state.settings._u = now;
    localMirror.settings = sc;
    out.settings = Object.assign(plain(settingsForCloud(state.settings)), { _u: now });
  }
  return out;
}

function commitOps(ops) {
  const chunks = [];
  for (let i = 0; i < ops.length; i += 400) chunks.push(ops.slice(i, i + 400));
  return Promise.all(chunks.map(ch => {
    const b = fbDb.batch();
    ch.forEach(o => { if (o.type === 'delete') b.delete(o.ref); else b.set(o.ref, o.data); });
    return b.commit();
  }));
}

function pushChanges(ch) {
  if (!ch || !cloudActive()) return;
  const ops = [];
  CLOUD_COLLECTIONS.forEach(col => {
    (ch.upserts[col] || []).forEach(doc => {
      ops.push({ type: 'set', ref: wsCol(col).doc(String(doc.id)), data: plain(doc) });
      sset(col).add(String(doc.id));
    });
    (ch.deletes[col] || []).forEach(id => {
      ops.push({ type: 'delete', ref: wsCol(col).doc(id) });
      sset(col).delete(id);
    });
  });
  if (ch.settings) {
    if (JSON.stringify(ch.settings).length > SETTINGS_DOC_LIMIT_CHARS) {
      if (typeof showToast === 'function') showToast('تم الحفظ محلياً فقط: إعدادات الشركة (غالباً اللوجو) أكبر من حد السحابة، صغّر اللوجو', 'error');
    } else {
      ops.push({ type: 'set', ref: wsMeta('settings'), data: ch.settings });
    }
  }
  if (!ops.length) return;
  saveSyncedIds();
  commitOps(ops).catch(() => {
    if (typeof showToast === 'function') showToast('تم الحفظ محلياً؛ تعذر الرفع للسحابة (تحقق من الاتصال أو الصلاحيات)', 'error');
  });
}

function _pushEntries(col, entries) {
  if (!entries.length || !cloudActive()) return;
  const now = Date.now();
  const ops = entries.map(e => {
    if (!e.src._u) { e.src._u = now; }
    e.doc._u = e.src._u;
    sset(col).add(e.id);
    if (localMirror[col]) localMirror[col].set(e.id, canon(stripU(e.doc)));
    return { type: 'set', ref: wsCol(col).doc(e.id), data: plain(e.doc) };
  });
  saveSyncedIds();
  commitOps(ops).catch(() => {});
}

function _removeLocal(col, id) {
  if (col === 'payments') {
    const f = findPayment(id);
    delete orphanPayments[id];
    if (!f) return false;
    f.booking.payments.splice(f.idx, 1);
    return true;
  }
  const before = (state[col] || []).length;
  state[col] = (state[col] || []).filter(x => !(x && String(x.id) === id));
  return state[col].length !== before;
}

function _attachOrphans(booking) {
  Object.keys(orphanPayments).forEach(pid => {
    const d = orphanPayments[pid];
    if (String(d.bookingId) === String(booking.id)) {
      const p = Object.assign({}, d); delete p.bookingId;
      if (!Array.isArray(booking.payments)) booking.payments = [];
      if (!booking.payments.some(x => x && String(x.id) === pid)) booking.payments.push(p);
      if (localMirror.payments) localMirror.payments.set(pid, canon(stripU(d)));
      delete orphanPayments[pid];
    }
  });
}

function _applyRemoteItem(col, rawData, id) {
  const data = plain(rawData);
  if (data.id == null) data.id = id;
  const m = localMirror[col] || (localMirror[col] = new Map());

  if (col === 'payments') {
    const booking = (state.bookings || []).find(b => b && String(b.id) === String(data.bookingId));
    if (!booking) { orphanPayments[id] = data; return 'same'; }
    if (!Array.isArray(booking.payments)) booking.payments = [];
    const idx = booking.payments.findIndex(p => p && String(p.id) === id);
    const p = Object.assign({}, data); delete p.bookingId;
    if (idx === -1) { booking.payments.push(p); m.set(id, canon(stripU(data))); return 'changed'; }
    const loc = booking.payments[idx];
    if ((Number(data._u) || 0) >= (Number(loc._u) || 0)) {
      if (canon(p) === canon(loc)) return 'same';
      booking.payments[idx] = p; m.set(id, canon(stripU(data)));
      return 'changed';
    }
    return 'local-newer';
  }

  const arr = state[col] || (state[col] = []);
  if (col === 'bookings') delete data.payments; // الدفعات بتيجي من كوليكشن payments
  const idx = arr.findIndex(x => x && String(x.id) === id);
  if (idx === -1) {
    if (col === 'bookings') { data.payments = []; arr.push(data); _attachOrphans(data); }
    else arr.push(data);
    m.set(id, canon(stripU(data)));
    return 'changed';
  }
  const loc = arr[idx];
  if ((Number(data._u) || 0) >= (Number(loc._u) || 0)) {
    const locDoc = Object.assign({}, loc); if (col === 'bookings') delete locDoc.payments;
    if (canon(data) === canon(locDoc)) return 'same';
    if (col === 'bookings') data.payments = Array.isArray(loc.payments) ? loc.payments : [];
    arr[idx] = data; m.set(id, canon(stripU(col === 'bookings' ? Object.assign({}, data, { payments: undefined }) : data)));
    return 'changed';
  }
  return 'local-newer';
}

function handleCollectionSnapshot(col, snap, onRemoteUpdate) {
  let changed = false;
  const toPush = [];
  const firstServer = !cloudReconciled[col] && !(snap.metadata && snap.metadata.fromCache);
  snap.docChanges().forEach(ch => {
    const d = ch.doc;
    if (d.metadata && d.metadata.hasPendingWrites) return; // صدى كتابتنا المحلية
    const id = String(d.id);
    if (ch.type === 'removed') {
      if (_removeLocal(col, id)) changed = true;
      if (localMirror[col]) localMirror[col].delete(id);
      sset(col).delete(id);
      return;
    }
    const res = _applyRemoteItem(col, d.data(), id);
    sset(col).add(id);
    if (res === 'changed') changed = true;
    else if (res === 'local-newer') {
      const e = localEntries(col).find(x => x.id === id);
      if (e) toPush.push(e);
    }
  });
  if (firstServer) {
    cloudReconciled[col] = true;
    const remoteIds = new Set(snap.docs.map(d => String(d.id)));
    localEntries(col).forEach(e => {
      if (remoteIds.has(e.id)) return;
      if (sset(col).has(e.id)) {
        // كان متزامن قبل كده واتحذف من جهاز تاني
        _removeLocal(col, e.id);
        if (localMirror[col]) localMirror[col].delete(e.id);
        sset(col).delete(e.id);
        changed = true;
      } else {
        toPush.push(e); // عنصر جديد اتعمل محلياً
      }
    });
  }
  _pushEntries(col, toPush);
  saveSyncedIds();
  if (changed) {
    saveLocalOnly().catch(() => {});
    if (typeof onRemoteUpdate === 'function') onRemoteUpdate();
  }
}

function handleSettingsSnapshot(doc, onRemoteUpdate) {
  if (doc.metadata && doc.metadata.hasPendingWrites) return;
  if (!doc.exists) {
    // السحابة لسه فيها إعدادات؟ لو لأ والجهاز عليه إعدادات حقيقية نرفعها
    if (!isDemoState(state) && cloudActive()) {
      const now = Date.now();
      state.settings._u = state.settings._u || now;
      localMirror.settings = canon(settingsForCloud(state.settings));
      commitOps([{ type: 'set', ref: wsMeta('settings'), data: Object.assign(plain(settingsForCloud(state.settings)), { _u: state.settings._u }) }]).catch(() => {});
    }
    return;
  }
  const remote = plain(doc.data());
  const loc = state.settings || {};
  if ((Number(remote._u) || 0) >= (Number(loc._u) || 0)) {
    if (canon(settingsForCloud(remote)) === canon(settingsForCloud(loc)) && remote._u === loc._u) return;
    const keepBackup = loc.lastBackupAt ? { lastBackupAt: loc.lastBackupAt } : {};
    state.settings = Object.assign({}, createDefaultState().settings, remote, keepBackup);
    localMirror.settings = canon(settingsForCloud(state.settings));
    saveLocalOnly().catch(() => {});
    if (typeof onRemoteUpdate === 'function') onRemoteUpdate();
  } else if (cloudActive()) {
    commitOps([{ type: 'set', ref: wsMeta('settings'), data: Object.assign(plain(settingsForCloud(loc)), { _u: loc._u }) }]).catch(() => {});
  }
}

function stopCloudSync() {
  cloudUnsubs.forEach(u => { try { u(); } catch (e) {} });
  cloudUnsubs = [];
  cloudStarted = false;
}

function startCloudListeners(onRemoteUpdate) {
  stopCloudSync();
  loadSyncedIds();
  orphanPayments = {};
  if (isDemoState(state)) {
    // بيانات تجريبية محلية: بنستبدلها ببيانات السحابة بدل ما نرفعها
    ['hotels', 'suppliers', 'salesReps', 'bookings', 'settlements', 'payouts', 'extraCustomers'].forEach(c => { state[c] = []; });
    if (typeof onRemoteUpdate === 'function') onRemoteUpdate();
  }
  rebuildMirror();
  cloudReconciled = {};
  cloudStarted = true;
  // bookings الأول عشان الدفعات تلاقي الحجز بتاعها
  CLOUD_COLLECTIONS.forEach(col => {
    cloudUnsubs.push(wsCol(col).onSnapshot(snap => handleCollectionSnapshot(col, snap, onRemoteUpdate), () => {}));
  });
  cloudUnsubs.push(wsMeta('settings').onSnapshot(doc => handleSettingsSnapshot(doc, onRemoteUpdate), () => {}));
  fbUnsubscribe = stopCloudSync;
}

function _hasAnyData(s) {
  return ['hotels', 'suppliers', 'salesReps', 'bookings', 'settlements', 'payouts', 'extraCustomers'].some(c => (s[c] || []).length > 0);
}

// ترحيل غير مدمّر من الوثيقة الواحدة (v1) إلى وثيقة لكل سجل. المالك فقط.
// الوثيقة القديمة ما بتتعدلش ولا بتتحذف، وعلامة الإصدار بتتكتب آخر حاجة بعد التحقق.
async function migrateToV2() {
  const email = normEmail(fbAuth && fbAuth.currentUser && fbAuth.currentUser.email);
  const legacySnap = await fbWsRef.get();
  const legacy = (legacySnap.exists && legacySnap.data() && Array.isArray(legacySnap.data().bookings))
    ? normalizeState(plain(legacySnap.data())) : null;
  let source = null;
  let kind = 'empty';
  if (legacy) {
    source = isDemoState(state) ? legacy : normalizeState(mergeStates(plain(state), legacy));
    kind = 'legacy-doc';
  } else if (!isDemoState(state) && _hasAnyData(state)) {
    source = normalizeState(plain(state));
    kind = 'local';
  }

  // 1) قائمة الإيميلات المسموحة (من المسار القديم لو موجودة)
  const accSnap = await wsMeta('access').get();
  if (!accSnap.exists) {
    let allowed = [];
    if (fbLegacyAccessRef) {
      try {
        const l = await fbLegacyAccessRef.get();
        if (l.exists && l.data() && Array.isArray(l.data().allowed)) allowed = l.data().allowed.map(normEmail);
      } catch (e) {}
    }
    await wsMeta('access').set({ owner: OWNER_EMAIL, allowed: Array.from(new Set(allowed.filter(e => e && e !== OWNER_EMAIL))) });
  }

  // 2) كتابة السجلات
  const counts = {};
  if (source) {
    const stamp = (source.meta && Number(source.meta.updatedAt)) || Date.now();
    const ops = [];
    CLOUD_COLLECTIONS.forEach(col => {
      counts[col] = 0;
      entriesOf(source, col).forEach(e => {
        const d = plain(e.doc);
        if (!d._u) d._u = stamp;
        ops.push({ type: 'set', ref: wsCol(col).doc(e.id), data: d });
        counts[col]++;
      });
    });
    ops.push({ type: 'set', ref: wsMeta('settings'), data: Object.assign(plain(settingsForCloud(source.settings)), { _u: stamp }) });
    await commitOps(ops);

    // 3) تحقق: كل سجل لازم يكون اتكتب فعلاً قبل ما نعلّم الترحيل كمكتمل
    for (const col of CLOUD_COLLECTIONS) {
      const snap = await wsCol(col).get();
      const ids = new Set();
      snap.forEach(d => ids.add(String(d.id)));
      const missing = entriesOf(source, col).filter(e => !ids.has(e.id));
      if (missing.length) throw new Error('migration-verify-failed:' + col);
    }
  }

  // 4) علامة الإصدار (آخر خطوة)
  await wsMeta('main').set({ schemaVersion: SCHEMA_VERSION, migratedAt: Date.now(), migratedBy: email, source: kind, counts });
  return { kind, counts };
}

async function ensureSchema() {
  let snap;
  try {
    snap = await wsMeta('main').get();
  } catch (e) {
    if (e && e.code === 'permission-denied') return { ok: false, reason: 'denied' };
    let flag = null;
    try { flag = localStorage.getItem(schemaKey()); } catch (x) {}
    return flag === String(SCHEMA_VERSION) ? { ok: true, offline: true } : { ok: false, reason: 'offline' };
  }
  if (snap.exists && Number((snap.data() || {}).schemaVersion) >= SCHEMA_VERSION) {
    try { localStorage.setItem(schemaKey(), String(SCHEMA_VERSION)); } catch (e) {}
    return { ok: true };
  }
  if (!currentUserIsOwner) return { ok: false, reason: 'needs_owner' };
  const migrated = await migrateToV2();
  try { localStorage.setItem(schemaKey(), String(SCHEMA_VERSION)); } catch (e) {}
  return { ok: true, migrated };
}

// بيرجّع { status: 'ready' | 'needs_owner' | 'denied' | 'offline' | 'error' | 'no-firebase', migrated? }
async function syncWithFirestoreOnLogin(onRemoteUpdate) {
  if (!fbWsRef) return { status: 'no-firebase' };
  stopCloudSync();
  let schema;
  try {
    schema = await ensureSchema();
  } catch (e) {
    cloudStatus = 'error';
    return { status: 'error', error: String(e && e.message || e) };
  }
  if (!schema.ok) { cloudStatus = schema.reason; return { status: schema.reason }; }
  startCloudListeners(onRemoteUpdate);
  cloudStatus = 'ready';
  return { status: 'ready', migrated: schema.migrated || null };
}

// معلومات للمالك: حالة الترحيل ووجود النسخة القديمة
async function loadWorkspaceInfo() {
  const info = { workspaceId: WORKSPACE_ID, schemaVersion: null, migratedAt: null, source: null, counts: null, legacyBackupExists: false };
  if (!fbWsRef) return info;
  const m = await wsMeta('main').get();
  if (m.exists) {
    const d = m.data() || {};
    info.schemaVersion = d.schemaVersion || null;
    info.migratedAt = d.migratedAt || null;
    info.source = d.source || null;
    info.counts = d.counts || null;
  }
  try { const l = await fbWsRef.get(); info.legacyBackupExists = !!(l.exists && l.data() && l.data().bookings); } catch (e) {}
  return info;
}

// نسخة كاملة من السحابة (بنفس شكل النسخة الاحتياطية العادية: الدفعات جوه الحجوزات)
async function exportCloudBackup() {
  if (!fbWsRef) throw new Error('no-firebase');
  const out = { exportedAt: new Date().toISOString(), workspaceId: WORKSPACE_ID, schemaVersion: SCHEMA_VERSION };
  const pays = {};
  for (const col of CLOUD_COLLECTIONS) {
    const snap = await wsCol(col).get();
    const docs = snap.docs.map(d => plain(d.data()));
    if (col === 'payments') {
      docs.forEach(p => { const b = p.bookingId; delete p.bookingId; (pays[b] = pays[b] || []).push(p); });
    } else {
      out[col] = docs;
    }
  }
  (out.bookings || []).forEach(b => { b.payments = pays[b.id] || []; });
  const st = await wsMeta('settings').get();
  out.settings = st.exists ? plain(st.data()) : {};
  return out;
}

// ==========================================================================
// الشركات المتعددة: كل شركة workspace مستقل. الفهرس directory/{wid} = { name, members[] }
// بيخلّي المستخدم العادي يلاقي شركته، والمالك يشوفها كلها. التحكم في الإيميلات للمالك فقط.
// ==========================================================================
function setWorkspace(wid) {
  WORKSPACE_ID = wid || DEFAULT_WORKSPACE_ID;
  if (fbDb) {
    fbWsRef = fbDocRef = fbDb.collection('workspaces').doc(WORKSPACE_ID);
    fbAccessRef = fbWsRef.collection('meta').doc('access');
    fbLegacyAccessRef = WORKSPACE_ID === DEFAULT_WORKSPACE_ID ? fbDb.collection('config').doc('access') : null;
  }
  try { if (currentUserIsOwner) localStorage.setItem(LAST_WS_KEY, WORKSPACE_ID); } catch (e) {}
}

function pickWorkspaceFor(access) {
  if (access && access.isOwner) {
    let last = null;
    try { last = localStorage.getItem(LAST_WS_KEY); } catch (e) {}
    return last || DEFAULT_WORKSPACE_ID;
  }
  const list = (access && access.workspaces) || [];
  return list[0] || DEFAULT_WORKSPACE_ID;
}

function createEmptyState() {
  const s = normalizeState({ meta: { demo: false } });
  s.settings.companyName = '';
  return s;
}

// لو البيانات المحلية بتاعة شركة تانية، بنمسحها قبل ما نفتح الشركة دي (بياناتها الأصلية في السحابة)
// ده بيمنع تمامًا خلط بيانات شركتين أو رفع بيانات شركة على التانية
async function claimWorkspaceLocal(wid) {
  let stored = null;
  try { stored = localStorage.getItem(LOCAL_WS_KEY); } catch (e) {}
  stored = stored || DEFAULT_WORKSPACE_ID;
  if (stored !== wid) {
    await clearLocalData();
    state = createEmptyState();
    syncedIds = {};
    rebuildMirror();
    await saveLocalOnly();
  }
  try { localStorage.setItem(LOCAL_WS_KEY, wid); } catch (e) {}
}

async function ensureDefaultDirectory() {
  if (!fbDb || !currentUserIsOwner) return;
  const ref = fbDb.collection('directory').doc(DEFAULT_WORKSPACE_ID);
  const snap = await ref.get();
  if (snap.exists) return;
  let members = [];
  try { members = await loadAllowedEmails(DEFAULT_WORKSPACE_ID); } catch (e) {}
  const name = (WORKSPACE_ID === DEFAULT_WORKSPACE_ID && state.settings && state.settings.companyName) || 'الشركة الأولى';
  await ref.set({ name, members, createdAt: Date.now() });
}

// للمالك: كل الشركات [{id, name, members}]
async function listWorkspaces() {
  if (!fbDb) return [];
  try { await ensureDefaultDirectory(); } catch (e) {}
  const snap = await fbDb.collection('directory').get();
  return snap.docs.map(d => {
    const x = d.data() || {};
    return { id: String(d.id), name: x.name || d.id, members: Array.isArray(x.members) ? x.members : [] };
  }).sort((a, b) => (a.id === DEFAULT_WORKSPACE_ID ? -1 : b.id === DEFAULT_WORKSPACE_ID ? 1 : a.name.localeCompare(b.name)));
}

// إنشاء شركة جديدة بمساحة منفصلة تمامًا. المالك فقط.
async function createWorkspace(name, emails) {
  if (!fbDb || !currentUserIsOwner) throw new Error('owner-only');
  name = String(name || '').trim();
  if (!name) throw new Error('name-required');
  const clean = Array.from(new Set((emails || []).map(normEmail).filter(e => e && e !== OWNER_EMAIL)));
  if (clean.some(e => !isValidEmail(e))) throw new Error('bad-email');
  let id = '';
  for (let i = 0; i < 5; i++) {
    id = 'co_' + Math.random().toString(36).slice(2, 10);
    const ex = await fbDb.collection('workspaces').doc(id).collection('meta').doc('main').get();
    if (!ex.exists) break;
    if (i === 4) throw new Error('id-collision');
  }
  const w = fbDb.collection('workspaces').doc(id);
  const now = Date.now();
  const settings = Object.assign(plain(settingsForCloud(createEmptyState().settings)), { companyName: name, _u: now });
  await commitOps([
    { type: 'set', ref: w.collection('meta').doc('access'), data: { owner: OWNER_EMAIL, allowed: clean } },
    { type: 'set', ref: w.collection('meta').doc('settings'), data: settings },
    { type: 'set', ref: w.collection('meta').doc('main'), data: { schemaVersion: SCHEMA_VERSION, createdAt: now, createdBy: OWNER_EMAIL, source: 'new', counts: {} } },
    { type: 'set', ref: fbDb.collection('directory').doc(id), data: { name, members: clean, createdAt: now } }
  ]);
  return { id, name, members: clean };
}

// تبديل الشركة المفتوحة (المالك): بنحفظ آخر تعديلات، نغيّر الاختيار، ونعيد تحميل الصفحة
async function switchWorkspace(wid) {
  if (!currentUserIsOwner) return;
  try { await saveState(); } catch (e) {}
  try { localStorage.setItem(LAST_WS_KEY, wid); } catch (e) {}
  if (typeof location !== 'undefined' && location.reload) location.reload();
}
