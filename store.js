/**
 * store.js — ชั้น Firebase ของแอป: ล็อกอิน · ฟังข้อมูลจาก Firestore ใส่ state · api() 15 คำสั่งแบบเดียวกับเซิร์ฟเวอร์เดิม + ซื้อขาย/พอร์ต 5 คำสั่ง
 * คำนวณทั้งหมดอยู่ใน core.js · ข้อมูลเก็บในเครื่องด้วย (persistentLocalCache) จึงเปิด/บันทึกได้ตอนออฟไลน์
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut as fbSignOut }
  from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, query, where, limit,
  onSnapshot, getDocs, getDocsFromCache, getDocsFromServer, writeBatch, increment, Timestamp, enableNetwork, disableNetwork }
  from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';
import * as C from './core.js';

let app = null, auth = null, db = null, uid = null;
let unsubs = [], readyP = null, readyResolve = null, isReady = false;
const blank = () => ({ yearBE: 0, settings: null, categories: [], budgets: { byCategory: {} }, entries: [], prevEntries: {}, openings: {},
  balanceSheet: null, contracts: [], installments: [], assets: [], trades: [] });
const S = blank();
const all = { budgets: {}, balanceSheet: {} };
let epoch = 0;             // +1 ทุกครั้งที่เลิกฟัง (ออกจากระบบ/เปลี่ยนผู้ใช้) → งานเปิดแอปที่ค้างอยู่ต้องหยุด
let entrySub = null, prevJobs = {};                    // รายการของปีที่เปิดดู · งานโหลดปีอื่น {ปี: promise}
let tradeSub = null, tradeYear = 0, oldTrades = {};    // ซื้อขายของปีไฟล์ล่าสุด · งานโหลดปีก่อนหน้า {ปี: promise}
let loading = null, gap = null;    // งานโหลดชุดล่าสุด · ช่วงที่ข้อมูลยังไม่ครบ (เปลี่ยนปี / ปีของไฟล์เปลี่ยน) คำสั่งเขียนต้องรอให้จบก่อน
let marks = null, prevMark = {};    // ตัวนับใน meta/lastChange ที่เซิร์ฟเวอร์ยืนยันแล้ว · ตัวนับของข้อมูลปีอื่นที่ถืออยู่ {ปี: n · null = ยังไม่ได้ของครบ · ไม่มี = กำลังโหลด}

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
  [entrySub, tradeSub].forEach(x => { if (x) x.stop(); });
  clearTimeout(changeTimer);
  isReady = false; epoch++;
  // ล้างข้อมูลของคนเดิม · งานโหลดที่ยังค้างถือกล่องเดิม (prevEntries / oldTrades) ผลจึงไม่ลงของคนใหม่
  entrySub = tradeSub = loading = gap = marks = null; tradeYear = 0; prevJobs = {}; prevMark = {}; oldTrades = {};
  all.budgets = {}; all.balanceSheet = {};
  Object.assign(S, blank());
}

/** ฟังคำค้นหนึ่งชุด · first เสร็จเมื่อได้ชุดแรก อ่านไม่ได้ หรือเลิกฟัง (ไม่ให้งานที่รออยู่ค้างตลอดไป) · onDead = ฟังล้ม (SDK เลิกฟังถาวร) */
function listen(q, apply, errText, onDead) {
  let got = false, done = null;
  const first = new Promise(r => { done = r; });
  const unsub = onSnapshot(q, s => { apply(s); if (!got) { got = true; done(); } else changed(s); },
    e => { if (onDead) onDead(); emit('store-error', errText + (e && e.message || e)); got = true; done(); });
  return { first: first, stop: () => { unsub(); done(); } };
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
  watch(doc(db, 'users', uid, 'settings', 'main'), d => { S.settings = d.exists() ? fromFs(d) : null; followBook(); });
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
  // ตัวนับการเปลี่ยนแปลง (ไม่นับรอเริ่ม): ต้องขอ metadata ด้วย ไม่งั้นถ้าเซิร์ฟเวอร์ยืนยันค่าเดิมกับในแคช จะไม่มีการแจ้ง
  unsubs.push(onSnapshot(doc(db, 'users', uid, 'meta', 'lastChange'), { includeMetadataChanges: true }, d => {
    if (d.metadata.hasPendingWrites || d.metadata.fromCache) return;
    marks = d.exists() ? d.data() : {};
    checkMarks();
  }, onErr));
  void told;
}

async function finishBoot(user, cb) {
  if (!S.settings) { cb({ denied: true, empty: true }); return; }
  const mine = epoch, year = await defaultYear();
  if (mine !== epoch) return;
  await setYear(year);
  if (mine !== epoch) return;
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

const entriesOfYear = y => query(col('entries'), where('yearBE', '==', y));
const tradesOfYear = y => query(col('trades'), where('bookYearBE', '==', y));

export async function setYear(yearBE) {
  S.yearBE = Number(yearBE);
  S.budgets = all.budgets[S.yearBE] || { byCategory: {} };
  S.balanceSheet = all.balanceSheet[S.yearBE] || null;
  S.prevEntries = {}; prevJobs = {}; prevMark = {};
  await begin([watchEntries(), watchTrades()].concat(loadPrevYears()), true);
}
function watchEntries() {
  if (entrySub) entrySub.stop();
  entrySub = listen(entriesOfYear(S.yearBE), s => { S.entries = s.docs.map(fromFs); }, 'อ่านรายการไม่ได้: ');
  return entrySub.first;
}

/** เริ่มงานโหลดชุดใหม่ → promise ที่เสร็จเมื่อข้อมูลนิ่ง · partial = ระหว่างนี้ข้อมูลไม่ครบ คำสั่งเขียนต้องรอ (ไม่งั้นปรับยอดจากข้อมูลครึ่งเดียว) */
function begin(jobs, partial) {
  loading = Promise.all(jobs);
  const done = settle();
  if (partial) { gap = done; done.then(() => { if (gap === done) gap = null; }); }
  return done;
}

/** รอจนไม่มีงานโหลดใหม่กว่านี้ (เปลี่ยนปีซ้อนกัน / ปีของไฟล์เปลี่ยนระหว่างโหลด) */
async function settle() { for (let w = null; w !== loading;) { w = loading; await w; } }

/** รายการของปีอื่นที่ต้องใช้คิดยอด: ปีเริ่มงบดุล ถึงปีที่เปิดดูหรือปีไฟล์ล่าสุด (แล้วแต่ปีไหนมากกว่า) · ปีที่โหลดแล้วไม่โหลดซ้ำ */
function loadPrevYears() {
  const bs = (S.settings && S.settings.balStart) || { yearBE: S.yearBE }, last = Math.max(S.yearBE, C.bookYear(S)), jobs = [];
  for (let y = bs.yearBE; y <= last; y++) if (y !== S.yearBE) jobs.push(prevJobs[y] || (prevJobs[y] = loadPrevYear(y)));
  return jobs;
}

/** ปีอื่น: ในเครื่องครบและไม่เก่า = ใช้เลย (ไม่อ่านเซิร์ฟเวอร์) ไม่งั้นดึงใหม่ · ดึงไม่ได้ (ออฟไลน์) = ใช้ของในเครื่องเท่าที่มี ไม่จดทับ */
async function loadPrevYear(y) {
  const box = S.prevEntries, saved = readSaved(prevKey(y));   // เปลี่ยนปีหรือออกจากระบบระหว่างโหลด = กล่องเดิมถูกทิ้ง
  const list = await getDocsFromCache(entriesOfYear(y)).then(s => s.docs.map(fromFs), () => []);
  if (S.prevEntries !== box) return;
  if (C.prevYearSource(saved, list.length, Date.now()) === 'cache') { box[y] = list; prevMark[y] = saved.mark; }
  else {
    try { await fetchPrevYear(y, box); }
    catch (e) { if (S.prevEntries === box) { box[y] = list; prevMark[y] = null; } }
  }
  checkMarks();   // ตัวนับอาจมาถึงระหว่างโหลด
}

const prevKey = y => 'fin-next-prev-' + uid + '-' + y;
function readSaved(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }

/** ดึงปีนั้นจากเซิร์ฟเวอร์ แล้วจดไว้ใช้ครั้งหน้า · อ่านตัวนับก่อนดึง: ถ้ามีการเปลี่ยนระหว่างดึง ตัวนับจะไม่ตรงและโหลดซ้ำเอง */
async function fetchPrevYear(y, box) {
  const key = prevKey(y), mark = markOf(y), s = await getDocsFromServer(entriesOfYear(y));
  try { localStorage.setItem(key, JSON.stringify({ count: s.docs.length, mark: mark, at: Date.now() })); } catch (e) { /* จดไม่ได้ = ครั้งหน้าโหลดใหม่ */ }
  if (S.prevEntries === box) { box[y] = s.docs.map(fromFs); prevMark[y] = mark; }
}

const markOf = y => Number(marks && marks['y' + y]) || 0;

/** ดึงปีที่ถืออยู่ใหม่ ของเดิมใช้ต่อจนชุดใหม่มา → true เมื่อได้ของใหม่ · ไม่ได้ = คงของเดิม
 * ลองอีกเฉพาะเมื่อมีตัวนับแจ้งเข้ามาระหว่างนั้น (ล้มซ้ำ ๆ จึงไม่วนเอง) */
async function reloadPrevYear(y) {
  const box = S.prevEntries, had = prevMark[y], seen = marks;
  delete prevMark[y];
  try { await fetchPrevYear(Number(y), box); return S.prevEntries === box; }
  catch (e) {
    if (S.prevEntries === box) { prevMark[y] = had; if (marks !== seen) checkMarks(); }
    return false;
  }
}

/** ปีที่ตัวนับไม่ตรงกับตอนโหลด (เครื่องอื่นบันทึก หรือเปิดตอนไม่มีเน็ต) → โหลดใหม่เบื้องหลังแล้วแจ้งหน้าจอ */
function checkMarks() {
  if (!marks) return;
  Object.keys(prevMark).filter(y => prevMark[y] !== markOf(y))
    .forEach(y => reloadPrevYear(y).then(ok => { if (ok) { changed(); checkMarks(); } }));
}

/* ───────── ซื้อขาย: ฟังสดเฉพาะปีไฟล์ล่าสุด · ปีก่อนหน้า (ตั้งแต่ DIME_START) โหลดครั้งเดียว ให้ยอดกระเป๋ายกข้ามปีถูก ───────── */

const putTrades = (y, s) => { S.trades = S.trades.filter(t => t.bookYearBE !== y).concat(s.docs.map(fromFs)); };

function watchTrades(fromServer) {
  const book = C.bookYear(S);
  if (fromServer) oldTrades = {};
  if (book !== tradeYear) {
    if (tradeSub) tradeSub.stop();
    tradeYear = book; delete oldTrades[book];
    S.trades = S.trades.filter(t => t.bookYearBE <= book);
    tradeSub = listen(tradesOfYear(book), s => putTrades(book, s), 'อ่านรายการซื้อขายไม่ได้: ', () => { tradeYear = 0; });   // ล้ม = ครั้งหน้าฟังใหม่
  }
  const jobs = [tradeSub.first];
  for (let y = C.DIME_START.yearBE; y < book; y++) jobs.push(oldTrades[y] || (oldTrades[y] = loadTrades(y)));
  return Promise.all(jobs);
}
function loadTrades(y) {
  const box = oldTrades, live = () => box === oldTrades && y !== tradeYear;
  return getDocs(tradesOfYear(y)).then(s => { if (live()) putTrades(y, s); },
    e => { if (live()) emit('store-error', 'อ่านรายการซื้อขายปี ' + y + ' ไม่ได้: ' + (e && e.message || e)); });
}

/** การตั้งค่าเปลี่ยน: ตัวซิงก์ย้ายไปไฟล์ปีใหม่ (หรือตัวฟังซื้อขายเคยล้ม) → ฟังใหม่ และเติมรายการของปีที่ยังไม่มี */
function followBook() {
  if (!tradeSub || C.bookYear(S) === tradeYear) return;
  begin([loading, watchTrades()].concat(loadPrevYears()), true).then(() => changed());
}

export function availableYears() {
  const ys = {};
  ys[nowBE()] = 1;
  Object.keys(all.budgets).concat(Object.keys(all.balanceSheet)).forEach(k => { if (/^\d{4}$/.test(k)) ys[k] = 1; });
  return Object.keys(ys).map(Number).sort((a, b) => b - a);
}

/** ดึงทุกปีจากเซิร์ฟเวอร์ใหม่ (ถ้าออนไลน์) · ของเดิมใช้ต่อจนชุดใหม่มา จึงบันทึกระหว่างนี้ได้ */
async function refresh() {
  if (navigator.onLine === false) return;
  const mine = epoch, sub = entrySub;
  try {
    const s = await getDocsFromServer(entriesOfYear(S.yearBE));
    if (sub === entrySub) S.entries = s.docs.map(fromFs);   // เปลี่ยนปีระหว่างรอ = ทิ้งผลของปีเดิม
  } catch (e) { /* ใช้ข้อมูลในเครื่อง */ }
  if (mine !== epoch) return;
  await begin([loading, watchEntries(), watchTrades(true)].concat(Object.keys(prevMark).map(y => reloadPrevYear(y)), loadPrevYears()));
  checkMarks();
}

/** years = ปีของ entries ที่เปลี่ยน · ตัวนับอยู่ใน batch เดียวกับรายการ จึงขึ้นเซิร์ฟเวอร์พร้อมกันเสมอแม้จดตอนออฟไลน์ */
function commit(writes, years) {
  if (!writes.length) return;
  const b = writeBatch(db), stamp = Timestamp.fromMillis(Date.now());
  writes.forEach(w => {
    const ref = doc(db, 'users', uid, w.col, w.id);
    if (w.op === 'delete') b.delete(ref);
    else if (w.op === 'set') b.set(ref, Object.assign(toFs(w.data), { createdAt: stamp, updatedAt: stamp }));
    else b.update(ref, Object.assign(toFs(w.data), { updatedAt: stamp }));
  });
  const count = { n: increment(1) };
  years.forEach(y => { count['y' + y] = increment(1); });
  b.set(doc(db, 'users', uid, 'meta', 'lastChange'), count, { merge: true });
  b.commit().catch(e => emit('store-error', 'บันทึกขึ้นเซิร์ฟเวอร์ไม่สำเร็จ: ' + (e && e.message || e)));   // ออฟไลน์: รอส่งเองเมื่อมีเน็ต
}

const PLANS = { addEntry: C.planAddEntry, addDividend: C.planAddDividend, receiveInterest: C.planReceiveInterest, transfer: C.planTransfer,
  setCash: C.planSetCash, adjustBalance: C.planAdjustBalance, undoLast: C.planUndoLast, undoTransfer: C.planUndoTransfer, editEntry: C.planEditEntry,
  addTrade: C.planAddTrade, editTrade: C.planEditTrade, deleteTrade: C.planDeleteTrade };

function month(m) { return m ? Math.max(1, Math.min(12, Number(m))) : C.bootstrap(S, Date.now()).month; }

export function api(name, ...args) {
  return new Promise((resolve, reject) => {
    try {
      if (!isReady) throw new Error('ยังโหลดข้อมูลไม่เสร็จ');
      const now = Date.now();
      if (PLANS[name] && gap) {
        const mine = epoch;
        return gap.then(() => { if (mine !== epoch) throw new Error('ยังไม่ได้เข้าสู่ระบบ'); return api(name, ...args); }).then(resolve, reject);
      }
      if (PLANS[name]) {
        const r = PLANS[name](S, args[0] || {}, { nowMs: now, newId: () => doc(col('entries')).id });
        const years = C.changeYears(S, r.writes), next = C.applyWrites(S, r.writes);
        Object.keys(next).forEach(k => { S[k] = next[k]; });
        commit(r.writes, years);
        return resolve(r.result);
      }
      switch (name) {
        case 'getBootstrap': return resolve(C.bootstrap(S, now));
        case 'getOverview': return resolve(C.overview(S, month(args[0]), now));
        case 'getHistory': return resolve(C.history(S, month(args[0])));
        case 'getCharts': return resolve(C.charts(S, now));
        case 'getPortfolio': return resolve(Object.assign(C.portfolio(S), { fund: C.fundCard(S), overview: C.investOverview(S) }));
        case 'getTrades': return resolve(C.tradeHistory(S, now));
        case 'getInitial': { const m = month(args[0]); return resolve({ boot: C.bootstrap(S, now), overview: C.overview(S, m, now), history: C.history(S, m) }); }
        case 'refreshAll': return refresh().then(() => api('getInitial', args[0])).then(resolve, reject);
        default: throw new Error('ไม่รู้จักคำสั่ง ' + name);
      }
    } catch (e) { reject(e); }
  });
}

/** สำหรับทดสอบตอนออฟไลน์ */
export const network = { off: () => disableNetwork(db), on: () => enableNetwork(db) };
export const _state = S;
