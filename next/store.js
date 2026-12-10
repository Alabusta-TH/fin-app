/**
 * store.js — ชั้น Firebase ของแอป: ล็อกอิน · ฟังข้อมูลจาก Firestore ใส่ state · api() 15 คำสั่งแบบเดียวกับเซิร์ฟเวอร์เดิม
 * คำนวณทั้งหมดอยู่ใน core.js · ข้อมูลเก็บในเครื่องด้วย (persistentLocalCache) จึงเปิด/บันทึกได้ตอนออฟไลน์
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut as fbSignOut }
  from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, query, where, limit,
  onSnapshot, getDocs, getDocsFromServer, writeBatch, Timestamp, enableNetwork, disableNetwork }
  from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';
import * as C from './core.js';

let app = null, auth = null, db = null, uid = null;
let unsubs = [], entryUnsub = null, readyP = null, readyResolve = null, isReady = false;
const S = { yearBE: 0, settings: null, categories: [], budgets: { byCategory: {} }, entries: [], prevEntries: {}, openings: {},
  balanceSheet: null, contracts: [], installments: [], assets: [] };
const all = { budgets: {}, balanceSheet: {} };

const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail: detail }));
const col = name => collection(db, 'users', uid, name);
const nowBE = () => C.bkk(Date.now()).y + 543;

/** Timestamp → ms (ชั้นบนสุดของเอกสาร) */
function fromFs(d) {
  const o = { id: d.id }, data = d.data();
  Object.keys(data).forEach(k => { const v = data[k]; o[k] = v && typeof v.toMillis === 'function' ? v.toMillis() : v; });
  return o;
}
function toFs(data) {
  const o = {};
  Object.keys(data).forEach(k => { o[k] = k === 'at' && typeof data[k] === 'number' ? Timestamp.fromMillis(data[k]) : data[k]; });
  return o;
}

export async function startStore() {
  if (app) return;
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  getRedirectResult(auth).catch(() => {});
}

export function onAuth(cb) {
  onAuthStateChanged(auth, user => {
    stopAll();
    if (!user) { uid = null; cb({ user: null }); return; }
    uid = user.uid;
    startListening(user, cb);
  });
}

export async function signIn() {
  const p = new GoogleAuthProvider();
  // ใช้หน้าต่างป็อปอัปก่อนเสมอ (รวมตอนติดตั้งเป็นแอป): แบบ redirect มักใช้ไม่ได้บนเบราว์เซอร์มือถือรุ่นใหม่
  // เมื่อหน้าแอป (github.io) กับโดเมนล็อกอิน (firebaseapp.com) อยู่คนละโดเมน · redirect เป็นทางสำรองเท่านั้น
  try { await signInWithPopup(auth, p); }
  catch (e) {
    if (e && /popup-blocked|cancelled-popup-request|operation-not-supported/.test(e.code || '')) return signInWithRedirect(auth, p);
    throw e;
  }
}
export function signOut() { return fbSignOut(auth); }
export function ready() { return readyP || Promise.reject(new Error('ยังไม่ได้เข้าสู่ระบบ')); }

function stopAll() {
  unsubs.forEach(u => u()); unsubs = [];
  if (entryUnsub) { entryUnsub(); entryUnsub = null; }
  isReady = false;
}

function startListening(user, cb) {
  readyP = new Promise(r => { readyResolve = r; });
  let pending = 6, denied = false, told = false;
  const first = () => { if (--pending === 0) finishBoot(user, cb); };
  const onErr = e => {
    if (e && e.code === 'permission-denied') { if (!denied) { denied = true; stopAll(); cb({ denied: true }); } return; }
    emit('store-error', 'อ่านข้อมูลไม่ได้: ' + (e && e.message || e));
  };
  const watch = (q, apply) => {
    let got = false;
    unsubs.push(onSnapshot(q, snap => {
      apply(snap);
      if (!got) { got = true; first(); } else changed(snap);
    }, onErr));
  };
  watch(doc(db, 'users', uid, 'settings', 'main'), d => { S.settings = d.exists() ? fromFs(d) : null; });
  watch(col('categories'), s => { S.categories = s.docs.map(fromFs); });
  watch(col('contracts'), s => { S.contracts = s.docs.map(fromFs); });
  watch(col('installments'), s => { S.installments = s.docs.map(fromFs); });
  watch(col('assets'), s => { S.assets = s.docs.map(fromFs); });
  watch(col('budgets'), s => {
    all.budgets = {}; s.docs.forEach(d => { all.budgets[d.id] = fromFs(d); });
    S.budgets = all.budgets[S.yearBE] || { byCategory: {} };
  });
  // งบดุล + ยอดยกมา: ฟังด้วย แต่ไม่นับรอเริ่ม (เล็ก มาพร้อมกัน)
  unsubs.push(onSnapshot(col('balanceSheet'), s => {
    all.balanceSheet = {}; s.docs.forEach(d => { all.balanceSheet[d.id] = fromFs(d); });
    S.balanceSheet = all.balanceSheet[S.yearBE] || null; if (isReady) changed(s);
  }, onErr));
  unsubs.push(onSnapshot(col('openings'), s => {
    S.openings = {}; s.docs.forEach(d => { S.openings[d.id] = fromFs(d); }); if (isReady) changed(s);
  }, onErr));
  void told;
}

async function finishBoot(user, cb) {
  if (!S.settings) { cb({ denied: true, empty: true }); return; }
  await setYear(await defaultYear());
  isReady = true;
  readyResolve();
  cb({ user: { uid: user.uid, name: user.displayName || '' } });
}

/** ปีเริ่มต้น = ปีปัจจุบัน · ช่วงเก็บตก 1–31 ม.ค. ที่ยังไม่มีรายการปีใหม่ → ปีก่อน */
async function defaultYear() {
  const be = nowBE(), b = C.bkk(Date.now());
  if (b.m !== 1) return be;
  try {
    const s = await getDocs(query(col('entries'), where('yearBE', '==', be), limit(1)));
    return s.empty ? be - 1 : be;
  } catch (e) { return be; }
}

let changeTimer = null;
function changed(snap) {
  if (!isReady || (snap && snap.metadata && snap.metadata.hasPendingWrites)) return;   // รายการที่เพิ่งบันทึกเองในเครื่อง ไม่ต้องแจ้ง
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => emit('store-change'), 50);
}

export async function setYear(yearBE) {
  S.yearBE = Number(yearBE);
  S.budgets = all.budgets[S.yearBE] || { byCategory: {} };
  S.balanceSheet = all.balanceSheet[S.yearBE] || null;
  if (entryUnsub) { entryUnsub(); entryUnsub = null; }
  const firstEntries = new Promise(resolve => {
    let got = false;
    entryUnsub = onSnapshot(query(col('entries'), where('yearBE', '==', S.yearBE)), s => {
      S.entries = s.docs.map(fromFs);
      if (!got) { got = true; resolve(); } else changed(s);
    }, e => { emit('store-error', 'อ่านรายการไม่ได้: ' + (e && e.message || e)); if (!got) { got = true; resolve(); } });
  });
  S.prevEntries = {};
  const bs = (S.settings && S.settings.balStart) || { yearBE: S.yearBE };
  const prev = [];
  for (let y = bs.yearBE; y < S.yearBE; y++) {
    prev.push(getDocs(query(col('entries'), where('yearBE', '==', y))).then(s => { S.prevEntries[y] = s.docs.map(fromFs); }, () => { S.prevEntries[y] = []; }));
  }
  await Promise.all([firstEntries].concat(prev));
}

export function availableYears() {
  const ys = {};
  ys[nowBE()] = 1;
  Object.keys(all.budgets).concat(Object.keys(all.balanceSheet)).forEach(k => { if (/^\d{4}$/.test(k)) ys[k] = 1; });
  return Object.keys(ys).map(Number).sort((a, b) => b - a);
}

/** ดึงจากเซิร์ฟเวอร์ใหม่ (ถ้าออนไลน์) */
async function refresh() {
  if (navigator.onLine === false) return;
  try {
    const s = await getDocsFromServer(query(col('entries'), where('yearBE', '==', S.yearBE)));
    S.entries = s.docs.map(fromFs);
  } catch (e) { /* ใช้ข้อมูลในเครื่อง */ }
  await setYear(S.yearBE);
}

function commit(writes) {
  if (!writes.length) return;
  const b = writeBatch(db), stamp = Timestamp.fromMillis(Date.now());
  writes.forEach(w => {
    const ref = doc(db, 'users', uid, w.col, w.id);
    if (w.op === 'delete') b.delete(ref);
    else if (w.op === 'set') b.set(ref, Object.assign(toFs(w.data), { createdAt: stamp, updatedAt: stamp }));
    else b.update(ref, Object.assign(toFs(w.data), { updatedAt: stamp }));
  });
  b.commit().catch(e => emit('store-error', 'บันทึกขึ้นเซิร์ฟเวอร์ไม่สำเร็จ: ' + (e && e.message || e)));   // ออฟไลน์: รอส่งเองเมื่อมีเน็ต
}

const PLANS = { addEntry: C.planAddEntry, addDividend: C.planAddDividend, receiveInterest: C.planReceiveInterest, transfer: C.planTransfer,
  setCash: C.planSetCash, adjustBalance: C.planAdjustBalance, undoLast: C.planUndoLast, undoTransfer: C.planUndoTransfer, editEntry: C.planEditEntry };

function month(m) { return m ? Math.max(1, Math.min(12, Number(m))) : C.bootstrap(S, Date.now()).month; }

export function api(name, ...args) {
  return new Promise((resolve, reject) => {
    try {
      if (!isReady) throw new Error('ยังโหลดข้อมูลไม่เสร็จ');
      const now = Date.now();
      if (PLANS[name]) {
        const r = PLANS[name](S, args[0] || {}, { nowMs: now, newId: () => doc(col('entries')).id });
        const next = C.applyWrites(S, r.writes);
        Object.keys(next).forEach(k => { S[k] = next[k]; });
        commit(r.writes);
        return resolve(r.result);
      }
      switch (name) {
        case 'getBootstrap': return resolve(C.bootstrap(S, now));
        case 'getOverview': return resolve(C.overview(S, month(args[0]), now));
        case 'getHistory': return resolve(C.history(S, month(args[0])));
        case 'getCharts': return resolve(C.charts(S, now));
        case 'getInitial': { const m = month(args[0]); return resolve({ boot: C.bootstrap(S, now), overview: C.overview(S, m, now), history: C.history(S, m) }); }
        case 'refreshAll': return refresh().then(() => { const m = month(args[0]), t = Date.now(); resolve({ boot: C.bootstrap(S, t), overview: C.overview(S, m, t), history: C.history(S, m) }); }, reject);
        default: throw new Error('ไม่รู้จักคำสั่ง ' + name);
      }
    } catch (e) { reject(e); }
  });
}

/** สำหรับทดสอบตอนออฟไลน์ */
export const network = { off: () => disableNetwork(db), on: () => enableNetwork(db) };
export const _state = S;
