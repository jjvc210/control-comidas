// Capa de datos: Firebase (real) o memoria (modo demo). Misma interfaz para las dos.
import { firebaseConfig } from "./config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
export const configured = !!firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith("PEGA_AQUI")
  && !new URLSearchParams(location.search).has("demo");

// ---------- Firebase ----------
async function firebaseStore() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js"),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  const ref = p => F.doc(db, ...p.split("/"));
  const unsubs = [];
  return {
    demo: false,
    onAuth: cb => A.onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: u.email } : null)),
    login: (email, pass) => A.signInWithEmailAndPassword(auth, email, pass),
    logout: () => A.signOut(auth),
    resetPassword: email => A.sendPasswordResetEmail(auth, email),
    listenCol(col, cb, err) {
      const u = F.onSnapshot(F.collection(db, col), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err);
      unsubs.push(u); return u;
    },
    listenDoc(path, cb, err) {
      const u = F.onSnapshot(ref(path), s => cb(s.exists() ? s.data() : null), err);
      unsubs.push(u); return u;
    },
    stopAll() { while (unsubs.length) unsubs.pop()(); },
    set: (p, d) => F.setDoc(ref(p), d),
    update: (p, d) => F.updateDoc(ref(p), d),
    del: p => F.deleteDoc(ref(p)),
    addSugerencia: d => F.addDoc(F.collection(db, "sugerencias"), { ...d, fecha: F.serverTimestamp() }),
  };
}

// ---------- Memoria (demo) ----------
function memoryStore(seed) {
  const data = structuredClone(seed || {}); // {col: {id: obj}}
  const subs = [];
  let authCb = null;
  const notify = () => { for (const s of subs) s(); };
  const split = p => { const [c, id] = p.split("/"); data[c] ??= {}; return [c, id]; };
  return {
    demo: true,
    onAuth: cb => { authCb = cb; cb(null); },
    login: async (email, pass) => { if (!email || !pass) throw { code: "auth/invalid-credential" }; authCb?.({ uid: "demo", email }); },
    logout: async () => authCb?.(null),
    resetPassword: async () => {},
    listenCol(col, cb) { const f = () => cb(Object.entries(data[col] || {}).map(([id, v]) => ({ id, ...structuredClone(v) }))); subs.push(f); f(); return () => {}; },
    listenDoc(path, cb) { const f = () => { const [c, id] = split(path); cb(data[c][id] ? structuredClone(data[c][id]) : null); }; subs.push(f); f(); return () => {}; },
    stopAll() { subs.length = 0; },
    async set(p, d) { const [c, id] = split(p); data[c][id] = structuredClone(d); notify(); },
    async update(p, d) { const [c, id] = split(p); data[c][id] = { ...data[c][id], ...structuredClone(d) }; notify(); },
    async del(p) { const [c, id] = split(p); delete data[c][id]; notify(); },
    async addSugerencia(d) { data.sugerencias ??= {}; data.sugerencias[Math.random().toString(36).slice(2)] = { ...d, fecha: new Date().toISOString() }; notify(); },
  };
}

export async function createStore(seed) {
  return configured ? firebaseStore() : memoryStore(seed);
}
