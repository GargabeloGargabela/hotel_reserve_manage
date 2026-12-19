// =====================================================================
// storage-firebase.example.js
// نموذج جاهز لربط التطبيق مع Firebase Firestore مع الحفاظ على العمل أوفلاين
// لاستخدامه:
// 1. أضف مكتبات Firebase (app + firestore + auth) في index.html قبل هذا الملف
// 2. ضع بيانات مشروعك في firebaseConfig بالأسفل
// 3. استبدل دوال loadState / saveState في storage.js بهذا الكود
// =====================================================================

/*
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js"></script>
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js"></script>
*/

const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// تهيئة Firebase مع تفعيل الكاش الأوفلاين (IndexedDB Persistence)
if (typeof firebase !== 'undefined') {
  firebase.initializeApp(firebaseConfig);
  const db = firebase.firestore();
  db.enablePersistence({ synchronizeTabs: true }).catch(() => {});

  const DOC_REF = db.collection('workspaces').doc('temo_main');

  window.loadStateFromFirebase = async function () {
    const snap = await DOC_REF.get();
    if (snap.exists && snap.data()) {
      return snap.data();
    }
    return null;
  };

  window.saveStateToFirebase = async function (appState) {
    // ملاحظة: لو اللوجو حجمه كبير (> 500KB) يفضل ضغطه أو رفعه على Firebase Storage
    await DOC_REF.set(appState, { merge: true });
  };
}
