// NGL-Salary — профілі та хмара (Firebase). Збирається в ../cloud.js командою `npm run build`.
// Кожен користувач бачить лише свій документ users/{uid}. Копія даних лишається на пристрої,
// тому програма працює без інтернету й синхронізується, щойно зв'язок повернеться.
import { initializeApp } from 'firebase/app';
import {
  getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, GoogleAuthProvider,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, updateProfile, signOut,
  setPersistence, browserLocalPersistence, browserSessionPersistence, EmailAuthProvider, reauthenticateWithCredential, updatePassword
} from 'firebase/auth';
import { connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, onSnapshot, setDoc, getDoc, getDocs,
  deleteDoc, addDoc, updateDoc, collection, query, where, serverTimestamp, terminate, clearIndexedDbPersistence,
  connectFirestoreEmulator
} from 'firebase/firestore';

const cfg = window.NGL_FIREBASE_CONFIG;
const ERR = {
  'auth/invalid-email': 'Неправильна адреса e-mail.',
  'auth/missing-password': 'Введи пароль.',
  'auth/weak-password': 'Пароль має бути щонайменше 6 символів.',
  'auth/email-already-in-use': 'Такий e-mail уже зареєстрований — просто увійди.',
  'auth/invalid-credential': 'Неправильний e-mail або пароль.',
  'auth/wrong-password': 'Неправильний e-mail або пароль.',
  'auth/current-password': 'Поточний пароль неправильний.',
  'auth/requires-recent-login': 'З міркувань безпеки вийди й увійди знову, а потім зміни пароль.',
  'auth/user-not-found': 'Такого користувача немає — створи акаунт.',
  'auth/too-many-requests': 'Забагато спроб. Спробуй трохи пізніше.',
  'auth/network-request-failed': 'Немає інтернету. Для першого входу потрібне зʼєднання.',
  'auth/popup-closed-by-user': 'Вікно входу закрито.',
  'auth/unauthorized-domain': 'Цей сайт не доданий у Firebase → Authentication → Авторизовані домени.',
  'auth/operation-not-allowed': 'Цей спосіб входу не увімкнений у Firebase → Authentication.',
  'permission-denied': 'Немає доступу. Перевір свою роль або правила Firestore.'
};
const tr = (x) => (window.NGLi18n ? window.NGLi18n.t(x) : x);
const msg = (e) => tr(ERR[e && e.code] || '') || (e && e.message) || tr('Щось пішло не так.');

if (!cfg || !cfg.apiKey) {
  window.NGLCloud = { enabled: false };
} else {
  const app = initializeApp(cfg);
  const auth = getAuth(app);
  auth.languageCode = (window.NGLi18n && window.NGLi18n.lang) || 'uk';
  const fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (cfg.emulator) { // лише для перевірки на компʼютері розробника
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(fs, '127.0.0.1', 8081);
  }
  const snapList = (q) => getDocs(q).then((r) => r.docs.map((d) => ({ id: d.id, ...d.data() })));
  let roleUnsub = null, memberUnsub = null, reqUnsub = null;
  let unsub = null;
  let pushTimer = null;

  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  window.NGLCloud = {
    enabled: true,
    errorText: msg,
    // cb(user|null) — викликається при вході й виході
    onUser(cb) {
      getRedirectResult(auth).catch((e) => cb(null, msg(e)));
      onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, name: u.displayName || '', email: u.email || '', photo: u.photoURL || '' } : null));
    },
    // «Запамʼятати мене»: так — вхід лишається після закриття браузера; ні — лише до закриття
    remember: (on) => setPersistence(auth, on ? browserLocalPersistence : browserSessionPersistence),
    async google() {
      const p = new GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      if (standalone()) return signInWithRedirect(auth, p);
      try { await signInWithPopup(auth, p); } catch (e) {
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return signInWithRedirect(auth, p);
        throw e;
      }
    },
    login: (email, pass) => signInWithEmailAndPassword(auth, email.trim(), pass),
    async register(name, email, pass) {
      const r = await createUserWithEmailAndPassword(auth, email.trim(), pass);
      if (name.trim()) await updateProfile(r.user, { displayName: name.trim() });
      return r;
    },
    reset: (email) => sendPasswordResetEmail(auth, email.trim()),
    // Чи входить людина з паролем (а не лише через Google)
    hasPassword: () => !!(auth.currentUser && auth.currentUser.providerData.some((p) => p.providerId === 'password')),
    // Зміна пароля: Firebase вимагає ще раз підтвердити поточний пароль
    async changePassword(current, next) {
      const u = auth.currentUser;
      if (!u) throw new Error('no user');
      try {
        await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, current));
      } catch (e) {
        if (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password') e.code = 'auth/current-password';
        throw e;
      }
      await updatePassword(u, next);
    },
    async rename(name) { if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: name.trim() }); },
    // Слухати документ користувача; cb(data|null, fromServer)
    watch(uid, cb) {
      if (unsub) unsub();
      unsub = onSnapshot(doc(fs, 'users', uid), { includeMetadataChanges: true }, (s) => cb(s.exists() ? s.data() : null, !s.metadata.fromCache), () => {});
    },
    // Записати весь стан (з невеликою затримкою, щоб не писати на кожну літеру)
    push(uid, data, now) {
      clearTimeout(pushTimer);
      const go = () => setDoc(doc(fs, 'users', uid), { ...JSON.parse(JSON.stringify(data)), serverAt: serverTimestamp() }).catch(() => {});
      if (now) return go();
      pushTimer = setTimeout(go, 600);
    },
    // ---------- Ролі: admin | manager | worker ----------
    // roles/{uid} змінює лише адмін; першого адміна створюють вручну в консолі Firebase.
    watchRole(uid, cb) {
      if (roleUnsub) roleUnsub();
      // Немає ролі — людина ще чекає підтвердження адміна. Порожня відповідь із кешу ще нічого не означає.
      roleUnsub = onSnapshot(doc(fs, 'roles', uid), { includeMetadataChanges: true }, (s) => {
        if (!s.exists() && s.metadata.fromCache) return;
        cb((s.exists() && s.data().role) || 'pending');
      }, () => cb('pending'));
    },
    // Картка людини для пошуку за e-mail (імʼя та пошта, без годин)
    // merge: не стирає фото, яке людина завантажила раніше
    savePerson(u) {
      return setDoc(doc(fs, 'people', u.uid), { name: u.name || '', email: u.email || '', emailLower: (u.email || '').toLowerCase(), updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
    },
    readPerson: (uid) => getDoc(doc(fs, 'people', uid)).then((s) => (s.exists() ? s.data() : null)),
    // Аватар — маленька картинка (data:image/jpeg), '' — прибрати
    setPhoto: (u, photo) => setDoc(doc(fs, 'people', u.uid), { photo, email: u.email || '', emailLower: (u.email || '').toLowerCase(), updatedAt: serverTimestamp() }, { merge: true }),
    listPeople: () => snapList(collection(fs, 'people')),
    listRoles: () => snapList(collection(fs, 'roles')),
    // Для адміна: живий список людей і ролей (запити на доступ)
    watchRequests(cb) {
      let people = null, roles = null;
      const out = () => { if (people && roles) cb(people, roles); };
      // лише відповіді сервера: у кеші пристрою ролі можуть бути неповні — людина хибно виглядала б новою
      const u1 = onSnapshot(collection(fs, 'people'), { includeMetadataChanges: true }, (r) => { if (r.metadata.fromCache) return; people = r.docs.map((d) => ({ id: d.id, ...d.data() })); out(); }, () => {});
      const u2 = onSnapshot(collection(fs, 'roles'), { includeMetadataChanges: true }, (r) => { if (r.metadata.fromCache) return; roles = Object.fromEntries(r.docs.map((d) => [d.id, d.data().role])); out(); }, () => {});
      reqUnsub = () => { u1(); u2(); };
      return reqUnsub;
    },
    setRole: (uid, role) => setDoc(doc(fs, 'roles', uid), { role, updatedAt: serverTimestamp() }),
    async findPerson(email) {
      const r = await snapList(query(collection(fs, 'people'), where('emailLower', '==', email.trim().toLowerCase())));
      return r[0] || null;
    },
    // ---------- Проєкти ----------
    listProjects: (ownerUid) => snapList(ownerUid ? query(collection(fs, 'projects'), where('ownerUid', '==', ownerUid)) : collection(fs, 'projects')),
    createProject: (name, owner) => addDoc(collection(fs, 'projects'), { name: name.trim(), ownerUid: owner.uid, ownerName: owner.name || owner.email || '', createdAt: serverTimestamp() }),
    renameProject: (pid, name) => updateDoc(doc(fs, 'projects', pid), { name: name.trim() }),
    deleteProject: (pid) => deleteDoc(doc(fs, 'projects', pid)),
    // members/{workerUid}: працівник належить до одного проєкту
    listMembers: (managerUid) => snapList(managerUid ? query(collection(fs, 'members'), where('managerUid', '==', managerUid)) : collection(fs, 'members')),
    addMember: (wid, p, person) => setDoc(doc(fs, 'members', wid), {
      projectId: p.id, projectName: p.name, managerUid: p.ownerUid, managerName: p.ownerName || '',
      name: person.name || '', email: person.email || '', addedAt: serverTimestamp()
    }),
    removeMember: (wid) => deleteDoc(doc(fs, 'members', wid)),
    watchMembership(uid, cb) {
      if (memberUnsub) memberUnsub();
      memberUnsub = onSnapshot(doc(fs, 'members', uid), (s) => cb(s.exists() ? s.data() : null), () => cb(null));
    },
    readUser: (uid) => getDoc(doc(fs, 'users', uid)).then((s) => (s.exists() ? s.data() : null)),
    async logout() {
      clearTimeout(pushTimer);
      if (unsub) unsub();
      if (roleUnsub) roleUnsub();
      if (memberUnsub) memberUnsub();
      if (reqUnsub) reqUnsub();
      await signOut(auth);
      try { await terminate(fs); await clearIndexedDbPersistence(fs); } catch (e) { /* інша вкладка ще відкрита */ }
    }
  };
}
window.dispatchEvent(new Event('ngl-cloud-ready'));
