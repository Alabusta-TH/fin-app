/**
 * core.js — คำนวณล้วน (ไม่มี Firebase) สำหรับแอปการเงินบน Firestore
 * รับ "state" (ข้อมูลจาก Firestore ที่แปลงเวลาเป็น ms แล้ว) → คืนข้อมูลรูปแบบเดียวกับเซิร์ฟเวอร์ Apps Script เดิม
 * เวลาทั้งหมดคิดเป็นเวลาไทย (+07:00) ไม่ขึ้นกับเขตเวลาของเครื่อง
 */

export const DIV_TH = 'ปันผล — ไทย (Thai Dividend)';
export const DIV_US = 'ปันผล — US ETF (USD Dividend)';
export const CARD = 'บัตรเครดิต';
export const CASH = 'เงินสด';
export const DIME = 'Dime';
export const DIME_START = { yearBE: 2570, month: 1 };   // กระเป๋าบาท/ดอลลาร์เริ่มนับที่นี่ รายการก่อนหน้านี้ไม่นับ
export const T = {
  EXP: 'รายจ่าย', INC: 'รายรับ', DIV: 'ปันผล', INT: 'ดอกเบี้ยจำนอง',
  CARD: 'ชำระบัตรเครดิต', CARRY: 'ยกยอดบัตรเครดิต', WITHDRAW: 'ถอนเงินสด', DEPOSIT: 'ฝากเงินสด',
  TRANSFER: 'โอนระหว่างบัญชี', CASH_ADJ: 'ปรับยอดเงินสด', CASH_CARRY: 'ยกยอดเงินสด', ACC_ADJ: 'ปรับยอดบัญชี'
};
export const VERSION = { v: '2.3.2', date: '1 ม.ค. 2570', note: 'หน้าลงทุน: พอร์ต · ซื้อขาย · ปันผล · Jitta' };

/* หน้าต่างที่ล็อกอินด้วย Google ไม่ได้ (ป็อปอัปค้าง): 'inapp' = เบราว์เซอร์ในแอปแชท/WebView, 'installed' = แอปที่ติดตั้งบนหน้าจอ, '' = เบราว์เซอร์ปกติ */
export function loginWindow(ua, standalone) {
  if (/\bLine\/|FBAN|FBAV|FB_IAB|Instagram|Messenger|MicroMessenger|TikTok|; wv\)/i.test(ua || '')) return 'inapp';
  return standalone ? 'installed' : '';
}
export const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const TZ = 7 * 3600 * 1000;
const DAY = 86400000;

/* ───────── เวลา / ตัวเลข ───────── */

export function bkk(ms) {
  const d = new Date(ms + TZ);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mi: d.getUTCMinutes() };
}
export function bkkMs(y, m, d, hh, mi) { return Date.UTC(y, m - 1, d, hh || 0, mi || 0) - TZ; }
export function dateMs(iso) { return iso ? Date.parse(iso + 'T00:00:00+07:00') : NaN; }   // 'YYYY-MM-DD' → ms
export function thDate(ms) { const b = bkk(ms); return b.d + ' ' + TH_MONTHS[b.m - 1] + ' ' + String(b.y + 543).slice(-2); }
export function round2(n) { return Math.round(n * 100) / 100; }
export function fmtTerm(n) { return String(Math.round(n * 100) / 100); }
export function validateAmount(x) {
  const n = typeof x === 'number' ? x : Number(String(x === null || x === undefined ? '' : x).replace(/,/g, '').trim());
  if (x === '' || x === null || x === undefined || isNaN(n) || n <= 0) throw new Error('จำนวนเงินต้องเป็นตัวเลขมากกว่า 0');
  return Math.round(n * 100) / 100;
}

/* ───────── ปี ───────── */

export function yearState(fileBE, nowMs) {
  const fy = fileBE - 543, ny = bkk(nowMs).y;
  const s = { file: fy, fileBE: fileBE, now: ny, nowBE: ny + 543, state: 'ok', msg: '' };
  if (fy === ny) return s;
  if (ny > fy) {
    if (ny === fy + 1 && nowMs < bkkMs(fy + 1, 2, 1)) {
      s.state = 'grace';
      s.msg = 'กำลังดูปี ' + fileBE + ' — บันทึกได้เฉพาะเดือน ธ.ค. ' + String(fileBE).slice(-2) + ' (ถึง 31 ม.ค.) · รายการปี ' + s.nowBE + ' ให้กดเปลี่ยนเป็นปี ' + s.nowBE;
    } else {
      s.state = 'past';
      s.msg = 'กำลังดูปี ' + fileBE + ' — ปิดการบันทึกแล้ว (ยังดูและแก้รายการเดิมได้) · กดเปลี่ยนเป็นปี ' + s.nowBE + ' เพื่อบันทึก';
    }
  } else {
    s.state = 'future';
    s.msg = 'ปี ' + fileBE + ' เริ่มบันทึกได้ตั้งแต่ 1 ม.ค. ' + fileBE;
  }
  return s;
}

/* ───────── บัญชี / หมวด ───────── */

export function accountList(settings, includeHidden) {
  const out = [];
  ((settings && settings.accounts) || []).forEach(a => {
    if (a.hidden && !includeHidden) return;
    (a.split && a.split.length ? a.split : [a.name]).forEach(n => { if (out.indexOf(n) < 0) out.push(n); });
  });
  if (out.indexOf(CARD) < 0) out.push(CARD);
  return out;
}

/** บัญชีออม (ฝากประจำของลูก): โอนเข้าออกได้ แต่ไม่ใช่บัญชีสำหรับจ่ายหรือรับเงินทั่วไป */
export function savingAccounts(settings) {
  const out = [];
  ((settings && settings.accounts) || []).forEach(a => {
    if (a.saving && !a.hidden) (a.split && a.split.length ? a.split : [a.name]).forEach(n => { if (out.indexOf(n) < 0) out.push(n); });
  });
  return out;
}

function expandFirst(settings, name) {
  const a = ((settings && settings.accounts) || []).find(x => x.name === name);
  if (a && a.hidden) return '';
  return a && a.split && a.split.length ? a.split[0] : name;
}

export function categoryAccounts(st) {
  const map = {};
  (st.categories || []).forEach(c => {
    const acc = c.mainAccount ? expandFirst(st.settings, c.mainAccount) : '';
    if (acc) map[c.name] = acc;
  });
  return map;
}

const TERM_TYPES = [T.EXP, T.INC, T.DIV];

export function catalog(st) {
  const by = (st.budgets && st.budgets.byCategory) || {};
  const out = (st.categories || []).filter(c => c.active !== false).slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map(c => ({ key: c.id, id: c.id, name: c.name, group: c.group || '', type: c.type || '', budget: by[c.id] || 0, order: c.order || 0, orphan: false }));
  const ids = {};
  out.forEach(c => { ids[c.id] = 1; });
  (st.entries || []).forEach(e => {
    if (TERM_TYPES.indexOf(e.type) < 0 || (e.categoryId && ids[e.categoryId])) return;
    const key = 'name:' + e.categoryName;
    if (ids[key]) return;
    ids[key] = 1;
    out.push({ key: key, id: '', name: e.categoryName, group: '', type: e.type === T.DIV ? T.INC : e.type, budget: 0, order: 999, orphan: true });
  });
  return out;
}

export function catKeyOf(entry, cat) {
  if (entry.categoryId && cat.some(c => c.id === entry.categoryId)) return entry.categoryId;
  return 'name:' + entry.categoryName;
}

/* ───────── งวดดอกเบี้ย ───────── */

function isPendingInst(x) {
  if (x.contractNo === '' || x.contractNo === null || x.contractNo === undefined) return false;
  if (x.received !== null && x.received !== undefined && x.received !== '') return false;
  const s = String(x.status || '');
  return s.indexOf('รับแล้ว') < 0 && s.indexOf('ไถ่ถอน') < 0;
}

export function pending(st, nowMs) {
  const cs = {};
  (st.contracts || []).forEach(c => { cs[String(c.no)] = c; });
  const t = bkk(nowMs), today = bkkMs(t.y, t.m, t.d);
  const out = (st.installments || []).filter(isPendingInst).map(x => {
    const c = cs[String(x.contractNo)] || {}, due = dateMs(x.dueDate), ok = !isNaN(due);
    return { row: Number(x.contractNo) * 1000 + Number(x.inst), id: x.id, contract: Number(x.contractNo), inst: Number(x.inst),
      due: ok ? thDate(due) : String(x.dueDate || ''), dueTs: ok ? due : 9e15, days: ok ? Math.round((due - today) / DAY) : null,
      amount: Number(x.amountDue) || 0, province: c.province || '', propType: c.propertyType || '',
      label: (c.province || 'สัญญา') + ' (สัญญาที่ ' + x.contractNo + ')' };
  });
  out.sort((a, b) => a.dueTs - b.dueTs);
  return out;
}

/* ───────── ตั้งต้น ───────── */

export function bootstrap(st, nowMs) {
  const year = yearState(st.yearBE, nowMs);
  const catAcc = categoryAccounts(st);
  const tickers = [];
  (st.assets || []).forEach(a => {
    const t = String(a.ticker || '').trim();
    if (!t || t.indexOf('CASH') === 0 || /^ticker$/i.test(t)) return;
    const cur = String(a.currency || '').trim().toUpperCase() || 'USD';
    tickers.push({ ticker: t, currency: cur, market: cur === 'THB' ? 'TH' : 'US' });
  });
  return {
    accounts: accountList(st.settings),
    saving: savingAccounts(st.settings),
    pockets: hasPockets(st),
    card: CARD,
    cardPayFrom: (st.settings && st.settings.cardPayFrom) || 'BAY ตัดบัตร',
    yearBE: st.yearBE,
    month: year.state === 'grace' || year.state === 'past' ? 12 : year.state === 'future' ? 1 : bkk(nowMs).m,
    year: year,
    fileName: 'ปี ' + st.yearBE,
    fx: (st.settings && st.settings.fx) || 0,
    categories: catalog(st).filter(c => !c.orphan).map(c => ({ group: c.group, name: c.name, type: c.type, budget: c.budget, account: catAcc[c.name] || '' })),
    tickers: tickers,
    pending: pending(st, nowMs),
    divTH: DIV_TH,
    divUS: DIV_US,
    version: VERSION
  };
}

/* ───────── ยอดรายเดือน / ประวัติ ───────── */

const pad2 = n => (n < 10 ? '0' : '') + n;
const BAL_ONLY = [T.CARRY, T.CASH_CARRY, T.CASH_ADJ, T.ACC_ADJ];
const TRANSFER_TYPES = [T.CARD, T.WITHDRAW, T.DEPOSIT, T.TRANSFER];
const CARRY_TYPES = [T.CARRY, T.CASH_CARRY];
export const isTransferType = t => TRANSFER_TYPES.indexOf(t) >= 0;
export const isBalanceOnly = t => BAL_ONLY.indexOf(t) >= 0;

export function byTime(a, b) {
  return (a.at || 0) - (b.at || 0) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
}
export function termOf(e) { return e.expr || fmtTerm(e.amount); }
export function entriesOf(st, yearBE) { return yearBE === st.yearBE ? (st.entries || []) : ((st.prevEntries || {})[yearBE] || []); }

/** {[catKey]: {[month]: Entry[]}} เฉพาะรายการที่อยู่ในช่องหมวด (รายจ่าย/รายรับ/ปันผล) */
export function cellLists(st) {
  if (st._cells && st._cells.src === st.entries && st._cells.cats === st.categories) return st._cells.map;
  const cat = catalog(st), map = {};
  (st.entries || []).filter(e => TERM_TYPES.indexOf(e.type) >= 0).slice().sort(byTime).forEach(e => {
    const k = catKeyOf(e, cat);
    ((map[k] = map[k] || {})[e.month] = map[k][e.month] || []).push(e);
  });
  Object.defineProperty(st, '_cells', { value: { src: st.entries, cats: st.categories, map: map }, configurable: true, writable: true });
  return map;
}

export function catTotal(st, key, month) {
  const l = (cellLists(st)[key] || {})[month] || [];
  return round2(l.reduce((s, e) => s + (Number(e.amount) || 0), 0));
}

export function history(st, month) {
  const cells = cellLists(st), out = [];
  catalog(st).forEach(c => {
    const l = (cells[c.key] || {})[month] || [];
    if (!l.length) return;
    out.push({
      category: c.name, group: c.group, type: c.type, note: '', total: catTotal(st, c.key, month),
      terms: l.map((e, i) => {
        const b = bkk(e.at || 0);
        return { index: i, term: termOf(e), value: round2(Number(e.amount) || 0),
          date: e.noDate ? '' : pad2(b.d) + '/' + pad2(b.m), time: e.noDate || e.noTime ? '' : pad2(b.hh) + ':' + pad2(b.mi),
          note: e.note || '', account: (e.type === T.EXP ? e.fromAccount : e.toAccount) || '', manual: !!e.noDate, id: e.id };
      })
    });
  });
  return out;
}

/* ───────── ยอดบัญชี (งบดุลอัตโนมัติ) ───────── */

export function startMonth(st, yearBE) {
  const bs = st.settings && st.settings.balStart;
  if (!bs) return 1;
  if (yearBE < bs.yearBE) return 0;
  return yearBE === bs.yearBE ? bs.month : 1;
}

function isDebt(acc) { return acc === CARD; }
function effect(e, acc) {
  if (CARRY_TYPES.indexOf(e.type) >= 0 || (acc === DIME && isPocketUsd(e))) return 0;
  let s = (e.toAccount === acc ? 1 : 0) - (e.fromAccount === acc ? 1 : 0);
  if (isDebt(acc)) s = -s;
  return s * (Number(e.amount) || 0);
}
function sheetRow(st, acc) {
  return ((st.balanceSheet && st.balanceSheet.rows) || []).find(r => r.auto && r.account === acc) || null;
}

export function opening(st, acc, yearBE) {
  const bs = (st.settings && st.settings.balStart) || { yearBE: yearBE, month: 1 };
  const op = st.openings || {};
  if (yearBE === bs.yearBE) return Number((op[yearBE + '-' + pad2(bs.month)] || {})[acc]) || 0;
  const jan = op[yearBE + '-01'];
  if (jan && acc in jan) return Number(jan[acc]) || 0;
  return balanceAt(st, acc, yearBE - 1, 12);
}

export function balanceAt(st, acc, yearBE, month) {
  const s = startMonth(st, yearBE);
  if (!s || month < s) {
    const r = yearBE === st.yearBE ? sheetRow(st, acc) : null;
    return r && r.months && r.months[month] !== undefined ? Number(r.months[month]) || 0 : 0;
  }
  let v = opening(st, acc, yearBE);
  entriesOf(st, yearBE).forEach(e => { if (e.month >= s && e.month <= month) v += effect(e, acc); });
  return round2(v);
}

/* ───────── กระเป๋า Dime: บาท / ดอลลาร์ (ชื่อบัญชีเดียว แยกจากสกุลเงินของรายการ) ───────── */

const USD_EXPR = /^([0-9.]+)\*([0-9.]+)$/;

/** สกุลเงินของรายการ: cur = USD หรือปันผล US รุ่นเก่าที่มีแค่ expr "ดอลลาร์*อัตรา" · นอกนั้นเป็นบาท */
export function entryCur(e) {
  if (!USD_EXPR.test(e.expr || '')) return 'THB';
  if (e.cur) return e.cur === 'USD' ? 'USD' : 'THB';
  return e.type === T.DIV && e.categoryName === DIV_US ? 'USD' : 'THB';
}
function inDimeEra(yearBE) { return yearBE >= DIME_START.yearBE; }
function isPocketUsd(e) { return inDimeEra(e.yearBE) && entryCur(e) === 'USD'; }

/** เงินเข้าออกกระเป๋า Dime ของปีนั้น → [{month, at, cur, amount (มีเครื่องหมาย ในสกุลของกระเป๋า), ticker, adj}] */
export function pocketMoves(st, yearBE) {
  if (!inDimeEra(yearBE)) return [];
  const known = {};
  (st.assets || []).forEach(a => { const t = String(a.ticker || '').trim(); if (t) known[t] = 1; });
  const out = [];
  entriesOf(st, yearBE).slice().sort(byTime).forEach(e => {
    if (CARRY_TYPES.indexOf(e.type) >= 0) return;
    const s = (e.toAccount === DIME ? 1 : 0) - (e.fromAccount === DIME ? 1 : 0);
    if (!s) return;
    const cur = entryCur(e), first = String(e.note || '').trim().split(/\s+/)[0];
    const v = cur === 'USD' ? Number(USD_EXPR.exec(e.expr)[1]) : Number(e.amount) || 0;
    out.push({ month: e.month, at: e.at, cur: cur, amount: v ? s * v : 0, ticker: e.ticker || (known[first] ? first : ''), adj: e.type === T.ACC_ADJ });
  });
  (st.trades || []).forEach(t => {
    const m = t.bookYearBE === yearBE && tradeMove(t);
    if (m) out.push({ month: tradeMonth(t), at: t.at, cur: m.cur, amount: m.amount, ticker: t.ticker, adj: false });
  });
  return out;
}

/** ยอดสองกระเป๋าสิ้นเดือน · ready = เคยปรับยอดครบทั้งสองกระเป๋าแล้ว (ก่อนนั้นยังใช้ยอดที่พิมพ์ในชีต) */
export function dimePockets(st, yearBE, month) {
  let thb = 0, usd = 0;
  const set = {};
  for (let y = DIME_START.yearBE; y <= yearBE; y++) {
    pocketMoves(st, y).forEach(m => {
      if (y === yearBE && m.month > month) return;
      if (m.cur === 'USD') usd += m.amount; else thb += m.amount;
      if (m.adj) set[m.cur] = 1;
    });
  }
  const need = ['THB', 'USD'].filter(c => !set[c]);
  return { ready: !need.length, need: need, thb: round2(thb), usd: round2(usd) };
}

const isEfPort = port => /^Emergency/.test(String(port || ''));

/** เงินสด Dime ของปีไฟล์ล่าสุด แบ่งตาม 3 แถวใน 📦: บาท · ดอลลาร์ Main · ดอลลาร์ Emergency
 * ปรับยอด / ไม่รู้ ticker = Main · ฝั่งไหนติดลบ ให้อีกฝั่งรับไว้ ผลรวมต้องเท่ายอดกระเป๋าดอลลาร์ */
export function dimeCashRows(st) {
  const last = bookYear(st), k = dimePockets(st, last, 12), ports = {};
  (st.assets || []).forEach(a => { ports[String(a.ticker || '').trim()] = a.port; });
  let ef = 0;
  for (let y = DIME_START.yearBE; y <= last; y++) {
    pocketMoves(st, y).forEach(m => { if (m.cur === 'USD' && !m.adj && isEfPort(ports[m.ticker])) ef += m.amount; });
  }
  const usdEf = round2(Math.min(Math.max(ef, 0), Math.max(k.usd, 0)));
  return { ready: k.ready, thb: k.thb, usdMain: round2(k.usd - usdEf), usdEf: usdEf };
}

/** อัตราแลกเปลี่ยนของเดือน: เดือนที่ตัวซิงก์บันทึกไว้ใช้อัตรานั้น ไม่งั้นใช้อัตราล่าสุด */
export function fxOf(st, yearBE, month) {
  const s = st.settings || {};
  return Number((s.fxByMonth || {})['m' + yearBE + pad2(month)]) || Number(s.fx) || 0;
}

function hasPockets(st) { return inDimeEra(st.yearBE) && accountList(st.settings).indexOf(DIME) >= 0; }
function dimeView(st, month) {
  if (!hasPockets(st)) return null;
  const p = dimePockets(st, st.yearBE, month), fx = fxOf(st, st.yearBE, month), usdThb = round2(p.usd * fx);
  return Object.assign(p, { fx: fx, usdThb: usdThb, totalThb: round2(p.thb + usdThb) });
}

/** เดือนล่าสุดที่งบดุลมีข้อมูลในปีที่ดู */
export function lastMonth(st, nowMs) {
  const now = bkk(nowMs), nowBE = now.y + 543, s = startMonth(st, st.yearBE);
  if (st.yearBE < nowBE) return 12;
  let m = st.yearBE === nowBE ? now.m : 0;
  (st.entries || []).forEach(e => { if (e.month >= s && (e.fromAccount || e.toAccount) && CARRY_TYPES.indexOf(e.type) < 0 && e.month > m) m = e.month; });
  return m;
}

export function balances(st, month) {
  const s = startMonth(st, st.yearBE);
  if (!s) return { active: false, msg: 'งบดุลอัตโนมัติเริ่มตั้งแต่ ' + TH_MONTHS[(st.settings.balStart.month || 12) - 1] + ' ' + String(st.settings.balStart.yearBE).slice(-2) };
  if (month < s) return { active: false, msg: 'งบดุลอัตโนมัติเริ่มตั้งแต่ ' + TH_MONTHS[s - 1] + ' · เดือนนี้ใช้ยอดที่กรอกเองในชีต' };
  const hasSheet = ((st.balanceSheet && st.balanceSheet.rows) || []).length > 0;
  return {
    active: true, month: month, startMonth: s, dime: dimeView(st, month),
    // บัญชีที่ปีนั้นยังไม่มีแถวในงบดุล (เช่น ฝากประจำของลูก ตอนดูปี 2569) ซ่อนไว้ถ้ายอดเป็น 0
    list: ((st.settings && st.settings.balMap) || []).map(b => {
      const r = sheetRow(st, b.account);
      return { row: r, item: { account: b.account, label: r ? r.label : b.labelPrefix, value: balanceAt(st, b.account, st.yearBE, month), debt: isDebt(b.account), empty: false } };
    }).filter(x => x.row || x.item.value || !hasSheet).map(x => x.item)
  };
}

function statusMonth(st, nowMs) {
  const n = bkk(nowMs), nowBE = n.y + 543;
  return Math.max(st.yearBE === nowBE ? n.m : st.yearBE < nowBE ? 12 : 1, startMonth(st, st.yearBE));
}

export function cardStatus(st, nowMs) {
  let spent = 0, paid = 0;
  (st.entries || []).forEach(e => {
    if (e.fromAccount === CARD) spent += Number(e.amount) || 0;
    if (e.toAccount === CARD) paid += Number(e.amount) || 0;
  });
  return { spent: round2(spent), paid: round2(paid), outstanding: balanceAt(st, CARD, st.yearBE, statusMonth(st, nowMs)) };
}

export function cashStatus(st, nowMs) {
  const seen = (st.entries || []).some(e => e.fromAccount === CASH || e.toAccount === CASH) ||
    Object.keys(st.openings || {}).some(k => CASH in st.openings[k]);
  return { balance: balanceAt(st, CASH, st.yearBE, statusMonth(st, nowMs)), hasData: seen };
}

export function accountSummary(st, month, nowMs) {
  const by = {}, order = [], payments = [], usd = { in: 0, out: 0 };
  const acc = n => { if (!by[n]) { by[n] = { name: n, in: 0, out: 0 }; order.push(n); } return by[n]; };
  const rows = (st.entries || []).filter(e => e.month === month).sort(byTime);
  rows.forEach(e => {
    if (isBalanceOnly(e.type)) return;
    const amt = Number(e.amount) || 0, dollars = isPocketUsd(e) ? Number(USD_EXPR.exec(e.expr)[1]) : 0;
    if (e.fromAccount === DIME && dollars) usd.out += dollars; else if (e.fromAccount) acc(e.fromAccount).out += amt;
    if (e.toAccount === DIME && dollars) usd.in += dollars; else if (e.toAccount) acc(e.toAccount).in += amt;
    if (isTransferType(e.type)) payments.push({ id: e.id, type: e.type, amount: amt, from: e.fromAccount, to: e.toAccount, note: e.note || '', date: e.at ? thDate(e.at) : '' });
  });
  if (inDimeEra(st.yearBE)) (st.trades || []).forEach(t => {   // ซื้อขายของปีที่ดู ลงบรรทัดของกระเป๋าที่ขยับ ในสกุลของกระเป๋านั้น
    const m = t.bookYearBE === st.yearBE && tradeMonth(t) === month && tradeMove(t);
    if (m) (m.cur === 'USD' ? usd : acc(DIME))[m.amount < 0 ? 'out' : 'in'] += Math.abs(m.amount);
  });
  const list = order.map(n => { const a = by[n]; return { name: n, in: round2(a.in), out: round2(a.out), net: round2(a.in - a.out) }; });
  list.sort((a, b) => (b.in + b.out) - (a.in + a.out));
  if (usd.in || usd.out) {   // ดอลลาร์เทียบขนาดกับบาทไม่ได้ → วางต่อจากบรรทัด Dime (ไม่มีก็ท้ายสุด)
    const at = list.findIndex(x => x.name === DIME);
    list.splice(at < 0 ? list.length : at + 1, 0, { name: DIME + ' ดอลลาร์', in: round2(usd.in), out: round2(usd.out), net: round2(usd.in - usd.out), cur: 'USD' });
  }
  const cash = cashStatus(st, nowMs);
  cash.monthIn = by[CASH] ? round2(by[CASH].in) : 0;
  cash.monthOut = by[CASH] ? round2(by[CASH].out) : 0;
  return { accounts: list, card: cardStatus(st, nowMs), cash: cash, transfers: payments,
    cardPayments: payments.filter(x => x.type === T.CARD), count: (st.entries || []).length };
}

/* ───────── มูลค่าสุทธิ ───────── */

const GOLD_QTY = 'ทองคำ — จำนวน', GOLD_PRICE = 'ทองคำ — ราคาต่อหน่วย', DIME_ROW = 'Dime เงินสด';

/** ค่าแถวที่กรอกเองของเดือน m: ว่าง → ยกจากเดือนก่อน (เฉพาะเดือน ≥ startMonth และไม่ใช่ ม.ค.) */
function manualValue(r, m, s) {
  for (let k = m; k >= 1; k--) {
    if (r.months && r.months[k] !== undefined) return Number(r.months[k]) || 0;
    if (!(s && k >= s && k > 1)) return 0;
  }
  return 0;
}

export function netWorth(st, month, nowMs) {
  const s = startMonth(st, st.yearBE), rows = (st.balanceSheet && st.balanceSheet.rows) || [];
  const live = s && month >= s && month <= lastMonth(st, nowMs), dime = live ? dimeView(st, month) : null;
  const val = r => r.auto ? (live ? balanceAt(st, r.account, st.yearBE, month) : (r.months && r.months[month] !== undefined ? Number(r.months[month]) || 0 : 0))
    : dime && dime.ready && String(r.label).indexOf(DIME_ROW) === 0 ? dime.totalThb : manualValue(r, month, live ? s : 0);
  let assets = 0, debt = 0, qty = 0, price = 0;
  rows.forEach(r => {
    const sec = String(r.section || '');
    if (/^[123]\.\s/.test(sec)) assets += val(r);
    else if (sec.indexOf('▌ หนี้สิน') === 0) debt += val(r);
    else if (String(r.label).indexOf(GOLD_QTY) === 0) qty = val(r);
    else if (String(r.label).indexOf(GOLD_PRICE) === 0) price = val(r);
  });
  return round2(assets + qty * price - debt);
}

/* ───────── ภาพรวม / กราฟ ───────── */

function monthTotals(st, cat, m) {
  const t = {};
  cat.forEach(c => { t[c.key] = catTotal(st, c.key, m); });
  return t;
}
function sumType(cat, t, type) { return round2(cat.reduce((s, c) => s + (c.type === type ? t[c.key] : 0), 0)); }
function budgetType(cat, type) { return round2(cat.reduce((s, c) => s + (c.type === type ? c.budget : 0), 0)); }

export function overview(st, month, nowMs) {
  const cat = catalog(st), t = monthTotals(st, cat, month);
  const income = sumType(cat, t, T.INC), expense = sumType(cat, t, T.EXP);
  const groups = ((st.settings && st.settings.groups) || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)).map(g => ({
    name: g.name,
    budget: round2(cat.reduce((s, c) => s + (c.type === T.EXP && c.group === g.name ? c.budget : 0), 0)),
    actual: round2(cat.reduce((s, c) => s + (c.type === T.EXP && c.group === g.name ? t[c.key] : 0), 0))
  }));
  let dividends = 0;
  const top = [];
  cat.forEach(c => {
    const v = t[c.key];
    if (!v) return;
    if (c.name === DIV_TH || c.name === DIV_US) dividends += v;
    if (c.type === T.EXP) top.push({ name: c.name, group: c.group, value: v, budget: c.budget });
  });
  top.sort((a, b) => b.value - a.value);
  const trendIncome = [], trendExpense = [];
  for (let m = 1; m <= 12; m++) { const tm = monthTotals(st, cat, m); trendIncome.push(sumType(cat, tm, T.INC)); trendExpense.push(sumType(cat, tm, T.EXP)); }
  let nw = 0, nwMonth = 0, nwPrev = 0;
  for (let m = month; m >= 1; m--) {
    const x = netWorth(st, m, nowMs);
    if (!x) continue;
    if (!nw) { nw = x; nwMonth = m; } else { nwPrev = x; break; }
  }
  const pend = pending(st, nowMs);
  return {
    month: month, income: income, expense: expense, net: round2(income - expense),
    savingsRate: income ? (income - expense) / income : 0,
    incomeBudget: budgetType(cat, T.INC), expenseBudget: budgetType(cat, T.EXP),
    dividends: round2(dividends), groups: groups, top: top.slice(0, 5),
    trendIncome: trendIncome, trendExpense: trendExpense,
    netWorth: nw, netWorthMonth: nwMonth, netWorthChange: nwPrev ? round2(nw - nwPrev) : 0,
    nextInterest: pend.length ? pend[0] : null, pendingCount: pend.length,
    accounts: accountSummary(st, month, nowMs), balances: balances(st, month)
  };
}

export function charts(st, nowMs) {
  const zeros = () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const cat = catalog(st), Y = st.yearBE, yearCE = Y - 543;
  const income = zeros(), expense = zeros(), per = {};
  for (let m = 1; m <= 12; m++) {
    const t = monthTotals(st, cat, m);
    income[m - 1] = sumType(cat, t, T.INC); expense[m - 1] = sumType(cat, t, T.EXP);
    cat.forEach(c => { (per[c.key] = per[c.key] || zeros())[m - 1] = t[c.key]; });
  }
  const total = a => a.reduce((s, x) => s + x, 0);
  const incCats = [], groups = [], gIdx = {};
  cat.forEach(c => {
    const s = per[c.key];
    if (!total(s)) return;
    if (c.type === T.INC) { incCats.push({ name: c.name, data: s }); return; }
    if (c.type !== T.EXP) return;
    const g = c.group || 'อื่นๆ';
    if (!(g in gIdx)) { gIdx[g] = groups.length; groups.push({ name: g, data: zeros(), cats: [] }); }
    const G = groups[gIdx[g]];
    G.cats.push({ name: c.name, data: s });
    for (let m = 0; m < 12; m++) G.data[m] = round2(G.data[m] + s[m]);
  });
  const cardUse = zeros(), cardPay = zeros(), logged = zeros(), daily = {};
  (st.entries || []).forEach(e => {
    const m = e.month, amt = Number(e.amount) || 0;
    if (!(m >= 1 && m <= 12) || isBalanceOnly(e.type)) return;
    if (e.type === T.CARD) cardPay[m - 1] += amt;
    else if (e.fromAccount === CARD) cardUse[m - 1] += amt;
    if (e.type !== T.EXP) return;
    logged[m - 1] += amt;
    const days = new Date(Date.UTC(yearCE, m, 0)).getUTCDate(), b = bkk(e.at || 0);
    const day = !e.noDate && b.m === m ? b.d : days;   // ไม่รู้วัน / จดข้ามเดือน → วันสุดท้ายของเดือน
    if (!daily[m]) daily[m] = [];
    while (daily[m].length < days) daily[m].push(0);
    daily[m][day - 1] = round2(daily[m][day - 1] + amt);
  });
  const s = startMonth(st, Y), last = lastMonth(st, nowMs), row = (pre) => {
    const r = ((st.balanceSheet && st.balanceSheet.rows) || []).find(x => String(x.label).indexOf(pre) === 0);
    return zeros().map((_, i) => r && r.months && r.months[i + 1] !== undefined ? round2(Number(r.months[i + 1]) || 0) : 0);
  };
  const owed = zeros().map((_, i) => {
    const m = i + 1;
    if (s && m >= s) return m <= last ? balanceAt(st, CARD, Y, m) : 0;
    return balanceAt(st, CARD, Y, m);
  });
  const nw = zeros().map((_, i) => netWorth(st, i + 1, nowMs));
  const budIn = budgetType(cat, T.INC), budEx = budgetType(cat, T.EXP);
  return {
    yearBE: Y, income: income, expense: expense,
    incomeBudget: zeros().map(() => budIn), expenseBudget: zeros().map(() => budEx),
    incCats: incCats, groups: groups,
    card: { use: cardUse.map(round2), pay: cardPay.map(round2), owed: owed },
    dca: { plan: row('DCA ตามแผน'), actual: row('DCA ทำจริง') },
    balHas: nw.map(v => (v ? 1 : 0)),
    logged: logged.map(round2), daily: daily
  };
}

/* ───────── วางแผนการเขียน (คืน {writes, result}) ───────── */

export function termValue(term) {
  const s = String(term).replace(/\s/g, '');
  if (!/^-?\d+(\.\d+)?([*\/]-?\d+(\.\d+)?)*$/.test(s)) return 0;
  const parts = s.split(/([*\/])/);
  let v = Number(parts[0]);
  for (let i = 1; i < parts.length; i += 2) v = parts[i] === '*' ? v * Number(parts[i + 1]) : v / Number(parts[i + 1]);
  return v;
}

/** ใส่ writes ลงสำเนาของ state (ไม่แก้ตัวเดิม) */
export function applyWrites(st, writes) {
  const out = Object.assign({}, st), copied = {};
  writes.forEach(w => {
    if (!copied[w.col]) { out[w.col] = (st[w.col] || []).slice(); copied[w.col] = 1; }
    const list = out[w.col], i = list.findIndex(x => x.id === w.id);
    if (w.op === 'delete') { if (i >= 0) list.splice(i, 1); return; }
    if (w.op === 'set') { const d = Object.assign({ id: w.id }, w.data); if (i >= 0) list[i] = d; else list.push(d); return; }
    if (i >= 0) list[i] = Object.assign({}, list[i], w.data);
  });
  return out;
}

/** ปีของ entries ที่ชุดการเขียนนี้แตะ เรียงน้อยไปมาก (st = state ก่อนเขียน) · ใช้เพิ่มตัวนับ y<ปี> ใน meta/lastChange · ซื้อขายไม่นับปี */
export function changeYears(st, writes) {
  const ys = {};
  writes.filter(w => w.col === 'entries').forEach(w => {
    ys[(w.op === 'set' ? w.data : (st.entries || []).find(e => e.id === w.id) || st).yearBE] = 1;
  });
  return Object.keys(ys).map(Number).sort((a, b) => a - b);
}

/** รายการปีเก่าเอาจากไหน: ในเครื่องเมื่อเคยโหลดครบ (จำนวนตรงกับที่จดไว้) และไม่เกิน 30 วัน · saved = { count, mark, at } | null */
export function prevYearSource(saved, cachedCount, nowMs) {
  return saved && cachedCount === saved.count && nowMs - saved.at < 30 * DAY ? 'cache' : 'server';
}

function monthArg(m) {
  const n = Number(m);
  if (!(n >= 1 && n <= 12 && Math.floor(n) === n)) throw new Error('เดือนไม่ถูกต้อง');
  return n;
}
function guardWrite(st, month, nowMs) {
  const y = yearState(st.yearBE, nowMs);
  if (y.state === 'ok' || (y.state === 'grace' && Number(month) === 12)) return;
  throw new Error(y.msg);
}
function checkAccount(st, name, allowBlank) {
  name = String(name || '').trim();
  if (!name) { if (allowBlank) return ''; throw new Error('เลือกบัญชี'); }
  if (accountList(st.settings).indexOf(name) < 0) throw new Error('ไม่พบบัญชี "' + name + '" ในชีต ⚙️ ตั้งค่า');
  return name;
}
function findCat(st, name, msg) {
  const c = catalog(st).find(x => x.name === name);
  if (!c) throw new Error(msg || 'ไม่พบหมวด "' + name + '" ในชีตสรุปรายเดือน');
  return c;
}
function entryTime(at, nowMs) {
  const t = Number(at);
  return !(t > 0) || t > nowMs + 5 * 60000 || t < nowMs - 40 * DAY ? nowMs : t;
}
const isDivCat = name => name === DIV_TH || name === DIV_US;
const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

function newEntry(st, o) {
  return Object.assign({ yearBE: st.yearBE, month: o.month, type: o.type, categoryId: '', categoryName: '', amount: o.amount, expr: '',
    fromAccount: '', toAccount: '', note: '', noTime: false, at: o.at, source: 'app' }, o);
}
function setEntry(st, ctx, o) {
  const id = ctx.newId();
  return { id: id, write: { op: 'set', col: 'entries', id: id, data: newEntry(st, Object.assign({ at: ctx.nowMs }, o)) } };
}

export function planAddEntry(st, p, ctx) {
  const month = monthArg(p && p.month), amount = validateAmount(p && p.amount);
  if (isDivCat(p.category)) throw new Error('ปันผลให้บันทึกที่หน้า ลงทุน → ปันผล');
  guardWrite(st, month, ctx.nowMs);
  const account = checkAccount(st, p.account, true), cat = findCat(st, p.category), isInc = cat.type === T.INC;
  if (isInc && account === CARD) throw new Error('รายรับเข้าบัตรเครดิตไม่ได้ — เลือกบัญชีธนาคาร');
  const n = setEntry(st, ctx, { month: month, type: isInc ? T.INC : T.EXP, categoryId: cat.id, categoryName: cat.name, amount: amount,
    fromAccount: isInc ? '' : account, toAccount: isInc ? account : '', note: clean(p.note), at: entryTime(p.at, ctx.nowMs) });
  const st2 = applyWrites(st, [n.write]);
  return { writes: [n.write], result: { ok: true, id: n.id, category: cat.name, month: month, amount: amount, account: account, newTotal: catTotal(st2, cat.key, month) } };
}

export function planAddDividend(st, p, ctx) {
  const month = monthArg(p && p.month), amount = validateAmount(p && p.amount);
  guardWrite(st, month, ctx.nowMs);
  const account = checkAccount(st, p.account, true);
  if (account === CARD) throw new Error('ปันผลเข้าบัตรเครดิตไม่ได้ — เลือกบัญชีธนาคาร');
  const cat = findCat(st, p.market === 'TH' ? DIV_TH : DIV_US);
  let term = fmtTerm(amount), fx = null;
  if (p.currency === 'USD') {
    fx = Number(st.settings && st.settings.fx);
    if (!(fx > 0)) throw new Error('ไม่พบอัตราแลกเปลี่ยน');
    term = fmtTerm(amount) + '*' + fx;
  }
  const note = clean([p.ticker || '', p.currency === 'USD' ? '$' + fmtTerm(amount) + ' @' + fx : '', p.note || ''].join(' '));
  const thb = round2(termValue(term));
  const n = setEntry(st, ctx, { month: month, type: T.DIV, categoryId: cat.id, categoryName: cat.name, amount: thb, expr: fx ? term : '', toAccount: account, note: note,
    cur: fx ? 'USD' : 'THB', ticker: clean(p.ticker) });
  const st2 = applyWrites(st, [n.write]);
  return { writes: [n.write], result: { ok: true, id: n.id, month: month, thb: thb, fx: fx, account: account, newTotal: catTotal(st2, cat.key, month) } };
}

function transferType(from, to) {
  if (to === CARD) return T.CARD;
  if (to === CASH) return T.WITHDRAW;
  if (from === CASH) return T.DEPOSIT;
  return T.TRANSFER;
}

/** ยอดหลังโอนของสองฝั่ง (เฉพาะบัญชีที่แอปรู้ยอด) */
function balancesAfter(st, accs, month) {
  const linked = ((st.settings && st.settings.balMap) || []).map(b => b.account), s = startMonth(st, st.yearBE);
  return accs.map(a => {
    if (a === DIME) { const p = dimePockets(st, st.yearBE, month); return p.need.indexOf('THB') < 0 ? { account: a, value: p.thb } : null; }
    return s && month >= s && linked.indexOf(a) >= 0 ? { account: a, value: balanceAt(st, a, st.yearBE, month) } : null;
  }).filter(Boolean);
}

export function planTransfer(st, p, ctx) {
  const month = monthArg(p && p.month), amount = validateAmount(p && p.amount);
  const from = checkAccount(st, p.from), to = checkAccount(st, p.to);
  if (from === CARD) throw new Error('เลือกบัญชีที่ใช้จ่ายค่าบัตร');
  if (from === to) throw new Error('บัญชีต้นทางกับปลายทางต้องไม่ซ้ำกัน');
  guardWrite(st, month, ctx.nowMs);
  const type = transferType(from, to);
  const n = setEntry(st, ctx, { month: month, type: type, amount: amount, fromAccount: from, toAccount: to, note: clean(p.note) });
  const st2 = applyWrites(st, [n.write]);
  return { writes: [n.write], result: { ok: true, id: n.id, type: type, month: month, amount: amount, from: from, to: to, after: balancesAfter(st2, [from, to], month),
    card: cardStatus(st2, ctx.nowMs), cash: cashStatus(st2, ctx.nowMs) } };
}

export function planSetCash(st, p, ctx) {
  const raw = p && p.amount != null ? p.amount : '';
  let counted = Number(String(raw).replace(/,/g, ''));
  if (!(counted >= 0) || String(raw).trim() === '') throw new Error('ใส่จำนวนเงินสดที่นับได้ (0 ขึ้นไป)');
  counted = round2(counted);
  checkAccount(st, CASH);
  const month = bkk(ctx.nowMs).m;
  guardWrite(st, month, ctx.nowMs);
  const before = cashStatus(st, ctx.nowMs).balance, diff = round2(counted - before);
  if (Math.abs(diff) < 0.01) return { writes: [], result: { ok: true, id: null, before: before, balance: counted, diff: diff } };
  const n = setEntry(st, ctx, { month: month, type: T.CASH_ADJ, amount: Math.abs(diff), fromAccount: diff < 0 ? CASH : '', toAccount: diff > 0 ? CASH : '',
    note: (p && p.note ? p.note + ' · ' : '') + 'นับได้ ' + counted + ' (เดิม ' + before + ')' });
  return { writes: [n.write], result: { ok: true, id: n.id, before: before, balance: counted, diff: diff } };
}

/** ปรับยอดกระเป๋า Dime ทีละกระเป๋า (ดอลลาร์กรอกเป็น $) · ครั้งแรกของแต่ละกระเป๋าบันทึกเสมอแม้ส่วนต่างเป็น 0 เพื่อให้รู้ว่าตั้งยอดแล้ว */
function adjustPocket(st, p, ctx, month, actual) {
  const cur = p.cur, usd = cur === 'USD';
  checkAccount(st, DIME);
  if (!inDimeEra(st.yearBE)) throw new Error('กระเป๋า Dime เริ่มนับตั้งแต่ ' + TH_MONTHS[DIME_START.month - 1] + ' ' + DIME_START.yearBE + ' — เปลี่ยนเป็นปีนั้นก่อน');
  guardWrite(st, month, ctx.nowMs);
  const k = dimePockets(st, st.yearBE, month), before = usd ? k.usd : k.thb, diff = round2(actual - before), first = k.need.indexOf(cur) >= 0;
  const result = { ok: true, id: null, account: DIME, cur: cur, month: month, before: before, balance: actual, diff: diff };
  if (Math.abs(diff) < 0.01 && !first) return { writes: [], result: Object.assign(result, { diff: 0 }) };
  const fx = usd ? Number(st.settings && st.settings.fx) : 0, size = Math.abs(diff), sign = usd ? '$' : '';
  if (usd && !(fx > 0)) throw new Error('ไม่พบอัตราแลกเปลี่ยน');
  const expr = usd ? fmtTerm(size) + '*' + fx : '';
  const n = setEntry(st, ctx, { month: month, type: T.ACC_ADJ, amount: usd ? round2(termValue(expr)) : size, expr: expr, cur: cur,
    fromAccount: diff < 0 ? DIME : '', toAccount: diff < 0 ? '' : DIME,
    note: (clean(p.note) ? clean(p.note) + ' · ' : '') + 'Dime ' + (usd ? 'ดอลลาร์' : 'บาท') + ' ยอดจริง ' + sign + actual + ' (เดิม ' + sign + before + ')' });
  return { writes: [n.write], result: Object.assign(result, { id: n.id }) };
}

export function planAdjustBalance(st, p, ctx) {
  const acc = String(p && p.account || '').trim(), month = monthArg(p && p.month);
  if (acc === DIME && p.cur !== 'THB' && p.cur !== 'USD') throw new Error('เลือกกระเป๋า Dime ที่จะปรับ (บาทหรือดอลลาร์)');
  const raw = String(p && p.amount != null ? p.amount : '').replace(/,/g, '').trim();
  let actual = Number(raw);
  if (raw === '' || isNaN(actual)) throw new Error('ใส่ยอดคงเหลือจริง (ตัวเลข)');
  actual = round2(actual);
  if (acc === CASH) throw new Error('เงินสดในมือ ให้ใช้ปุ่ม "ปรับยอด" ในกล่องเงินสด');
  if (acc === DIME) return adjustPocket(st, p, ctx, month, actual);
  if (!((st.settings && st.settings.balMap) || []).some(b => b.account === acc)) throw new Error('บัญชี "' + acc + '" ไม่ได้ผูกกับงบดุล');
  const start = startMonth(st, st.yearBE);
  if (!start || month < start) throw new Error('งบดุลอัตโนมัติเริ่มตั้งแต่ ' + TH_MONTHS[(start || st.settings.balStart.month || 12) - 1] + ' — เลือกเดือนนั้นก่อน');
  guardWrite(st, month, ctx.nowMs);
  const before = balanceAt(st, acc, st.yearBE, month), diff = round2(actual - before);
  if (Math.abs(diff) < 0.01) return { writes: [], result: { ok: true, id: null, account: acc, month: month, before: before, balance: actual, diff: 0 } };
  const into = isDebt(acc) ? diff < 0 : diff > 0;
  const n = setEntry(st, ctx, { month: month, type: T.ACC_ADJ, amount: Math.abs(diff), fromAccount: into ? '' : acc, toAccount: into ? acc : '',
    note: (p && p.note ? String(p.note).trim() + ' · ' : '') + 'ยอดจริง ' + actual + ' (เดิม ' + before + ')' });
  return { writes: [n.write], result: { ok: true, id: n.id, account: acc, month: month, before: before, balance: actual, diff: diff } };
}

function isoDate(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }

/** งวดถัดไปตามกฎ v1.6 (addNextInstallment_) → {id, data, row, inst, due} หรือ null */
function nextInstallment(st, x) {
  const due = dateMs(x.dueDate);
  if (isNaN(due)) return null;
  const c = (st.contracts || []).find(k => String(k.no) === String(x.contractNo));
  if (!c || String(c.status || '').indexOf('ใช้งานอยู่') < 0) return null;
  const nextInst = Number(x.inst) + 1, b = bkk(due), y = b.y + 1;
  const nextDue = isoDate(y, b.m, Math.min(b.d, new Date(Date.UTC(y, b.m, 0)).getUTCDate()));
  const years = Number(c.years);
  if (years > 0 && nextInst > years - 1) return null;
  if (c.endDate && dateMs(nextDue) > dateMs(c.endDate)) return null;
  if ((st.installments || []).some(k => String(k.contractNo) === String(x.contractNo) && Number(k.inst) >= nextInst)) return null;
  return { id: x.contractNo + '-' + nextInst, row: Number(x.contractNo) * 1000 + nextInst, inst: nextInst, due: thDate(dateMs(nextDue)),
    data: { contractNo: Number(x.contractNo), inst: nextInst, dueDate: nextDue, amountDue: Number(x.amountDue) || 0, received: null, status: '',
      note: 'สร้างอัตโนมัติหลังรับงวดที่ ' + x.inst + ' — วันครบกำหนด = งวดก่อน + 1 ปี (แก้ได้ถ้าวันจริงต่างไป)' } };
}

export function planReceiveInterest(st, p, ctx) {
  const amount = validateAmount(p && p.amount), account = checkAccount(st, p && p.account, true);
  if (account === CARD) throw new Error('ดอกเบี้ยเข้าบัตรเครดิตไม่ได้ — เลือกบัญชีธนาคาร');
  const row = Number(p && p.row);
  if (!(row >= 1000)) throw new Error('แถวงวดดอกเบี้ยไม่ถูกต้อง');
  const month = bkk(ctx.nowMs).m;
  guardWrite(st, month, ctx.nowMs);
  const c = Math.floor(row / 1000), i = row % 1000;
  const x = (st.installments || []).find(k => Number(k.contractNo) === c && Number(k.inst) === i);
  if (!x || !isPendingInst(x)) throw new Error('งวดนี้ไม่ได้อยู่ในสถานะรอรับแล้ว — รีเฟรชหน้า');
  const b = bkk(ctx.nowMs);
  let stamp = 'รับผ่านแอป ' + pad2(b.d) + '/' + pad2(b.m) + '/' + b.y;
  if (account) stamp += ' เข้า ' + account;
  const note = String(x.note || '').trim();
  const writes = [{ op: 'update', col: 'installments', id: x.id, data: { received: amount, status: 'รับแล้ว', note: note ? note + ' · ' + stamp : stamp } }];
  const n = setEntry(st, ctx, { month: month, type: T.INT, categoryName: 'สัญญาที่ ' + c + ' งวดที่ ' + i, amount: amount, toAccount: account, contractNo: c, inst: i });
  writes.push(n.write);
  const nx = nextInstallment(st, x);
  if (nx) writes.push({ op: 'set', col: 'installments', id: nx.id, data: nx.data });
  return { writes: writes, result: { ok: true, id: n.id, row: row, amount: amount, account: account, next: nx ? { row: nx.row, inst: nx.inst, due: nx.due } : null } };
}

function cellOf(st, name, month) {
  const cat = findCat(st, name);
  return { cat: cat, list: (cellLists(st)[cat.key] || {})[month] || [] };
}

export function planUndoLast(st, p, ctx) {
  const month = monthArg(p && p.month), c = cellOf(st, p.category, month);
  if (!c.list.length) throw new Error('หมวดนี้ไม่มีรายการในเดือนนี้');
  const e = c.list[c.list.length - 1], writes = [{ op: 'delete', col: 'entries', id: e.id }];
  return { writes: writes, result: { ok: true, removed: termOf(e), value: round2(Number(e.amount) || 0), newTotal: catTotal(applyWrites(st, writes), c.cat.key, month) } };
}

export function planUndoTransfer(st, p, ctx) {
  const id = String(p && p.id || '');
  const e = (st.entries || []).find(x => x.id === id && isTransferType(x.type));
  if (!e) throw new Error('ไม่พบรายการนี้แล้ว');
  return { writes: [{ op: 'delete', col: 'entries', id: id }], result: { ok: true, amount: Number(e.amount) || 0 } };
}

export function planEditEntry(st, p, ctx) {
  const month = monthArg(p && p.month), action = p.action === 'delete' ? 'delete' : 'update';
  const c = cellOf(st, p.category, month), index = Number(p.index);
  if (!(index >= 0 && index < c.list.length) || termOf(c.list[index]) !== String(p.term)) throw new Error('ข้อมูลในชีตเปลี่ยนไปแล้ว — รีเฟรชหน้าแล้วลองใหม่');
  const e = c.list[index], oldTerm = termOf(e), oldValue = round2(Number(e.amount) || 0);
  if (action === 'delete') {
    const writes = [{ op: 'delete', col: 'entries', id: e.id }];
    return { writes: writes, result: { ok: true, action: 'delete', removed: oldTerm, value: oldValue, newTotal: catTotal(applyWrites(st, writes), c.cat.key, month) } };
  }
  const newCat = findCat(st, p.newCategory || p.category, 'ไม่พบหมวด "' + (p.newCategory || p.category) + '"');
  if (newCat.name !== c.cat.name && (isDivCat(newCat.name) || isDivCat(c.cat.name))) throw new Error('ย้ายเข้า/ออกหมวดปันผลไม่ได้ — ลบแล้วบันทึกใหม่ที่หน้า ลงทุน → ปันผล');
  const amount = validateAmount(p.amount), account = checkAccount(st, p.account, true), isInc = newCat.type === T.INC;
  if (isInc && account === CARD) throw new Error('รายรับเข้าบัตรเครดิตไม่ได้ — เลือกบัญชีธนาคาร');
  const usd = oldTerm.match(/^([0-9.]+)\*([0-9.]+)$/);
  const newTerm = usd ? fmtTerm(amount) + '*' + usd[2] : fmtTerm(amount), newValue = round2(termValue(newTerm));
  let text = clean(p.note == null ? e.note : p.note);
  if (usd) text = text.replace(/\$[0-9.]+ @[0-9.]+/, '$' + fmtTerm(amount) + ' @' + usd[2]);
  const data = { amount: newValue, expr: usd ? newTerm : '', categoryId: newCat.id, categoryName: newCat.name,
    type: isDivCat(newCat.name) ? T.DIV : isInc ? T.INC : T.EXP, fromAccount: isInc ? '' : account, toAccount: isInc ? account : '', note: text };
  if (e.noDate) { data.noDate = false; data.noTime = true; data.at = ctx.nowMs; }   // เดิมไม่รู้วัน → ใช้วันที่แก้ (เหมือนแอปเดิม)
  const writes = [{ op: 'update', col: 'entries', id: e.id, data: data }];
  return { writes: writes, result: { ok: true, action: 'update', category: newCat.name, term: newTerm, value: newValue, account: account,
    newTotal: catTotal(applyWrites(st, writes), newCat.key, month) } };
}

/* ───────── ซื้อขาย (trades) — รายการเดียวต่อครั้ง กระเป๋า Dime คิดจากรายการนี้ตรง ๆ ไม่มีรายการเงินสดคู่ ───────── */

export function bookYear(st) { return Number(st.settings && st.settings.bookYearBE) || st.yearBE; }   // ปีของไฟล์ชีตที่ซิงก์ล่าสุด
export function isCashTicker(t) { return /^CASH/.test(t); }
const roundUnits = n => Math.round(n * 1e8) / 1e8;   // กันเศษทศนิยมจากการบวกหน่วย

export function heldUnits(st, ticker) {
  const y = bookYear(st), a = (st.assets || []).find(x => x.ticker === ticker);
  return roundUnits((st.trades || []).reduce((s, t) => s + (t.bookYearBE === y && t.ticker === ticker ? Number(t.units) || 0 : 0), Number(a && a.units0) || 0));
}

/** เดือนของรายการในปีไฟล์ · วันที่ก่อนปีนั้นนับเป็น ม.ค. หลังปีนั้นนับเป็น ธ.ค. */
export function tradeMonth(t) {
  const y = Number(String(t.date).slice(0, 4)), book = t.bookYearBE - 543;
  return y < book ? 1 : y > book ? 12 : Number(String(t.date).slice(5, 7));
}

/** เงินที่รายการนี้ขยับในกระเป๋า · payCur '' (นำเข้าจากชีต) = ไม่กระทบกระเป๋า */
export function tradeMove(t) {
  if (!t.payCur) return null;
  return { cur: t.payCur, amount: -(t.payCur === t.currency ? t.total : round2(t.total * t.fx)) };
}

const numArg = x => { const s = String(x == null ? '' : x).replace(/,/g, '').trim(); return s === '' ? NaN : Number(s); };

/** วันที่ของรายการ: ตั้งแต่ 1 ธ.ค. ของปีก่อนปีไฟล์ (ยกมาต้นปี) ถึงวันนี้ตามเวลาไทย */
function checkTradeDate(date, bookYearBE, nowMs) {
  const n = bkk(nowMs);
  if (date > n.y + '-' + pad2(n.m) + '-' + pad2(n.d)) throw new Error('วันที่ยังมาไม่ถึง');
  if (date < (bookYearBE - 544) + '-12-01') throw new Error('วันที่เก่ากว่าไฟล์ปี ' + bookYearBE);
}

/** ตรวจค่าที่กรอก แล้วประกอบเอกสาร trade · base = ส่วนที่แก้ไม่ได้ (bookYearBE side ticker currency source at payCur ของรายการนำเข้า) */
function tradeDoc(base, p, nowMs) {
  const date = String(p.date || ''), ms = dateMs(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(ms) || bkk(ms).d !== Number(date.slice(8))) throw new Error('วันที่ไม่ถูกต้อง');
  if (date !== base.date) checkTradeDate(date, base.bookYearBE, nowMs);   // แก้รายการโดยไม่เปลี่ยนวันที่ = ไม่ตรวจ (รายการนำเข้าอาจเก่ากว่า)
  const units = numArg(p.units), price = numArg(p.price), fee = numArg(p.fee || 0), usd = base.currency === 'USD';
  if (!(units > 0)) throw new Error('จำนวนหน่วยต้องเป็นตัวเลขมากกว่า 0');
  if (!(price > 0)) throw new Error('ราคาต่อหน่วยต้องเป็นตัวเลขมากกว่า 0');
  if (!(fee >= 0)) throw new Error('ค่าธรรมเนียมต้องเป็นตัวเลข 0 ขึ้นไป');
  const fx = usd ? numArg(p.fx) : null;
  if (usd && !(fx > 0)) throw new Error('ไม่พบอัตราแลกเปลี่ยน');
  const imported = base.source === 'import' && base.payCur === '', payCur = imported ? '' : usd ? p.payCur : 'THB';
  if (!imported && payCur !== 'USD' && payCur !== 'THB') throw new Error('เลือกว่าใช้เงินบาทหรือดอลลาร์ใน Dime');
  const sign = base.side === 'sell' ? -1 : 1;
  if (sign < 0 && !(round2(units * price - fee) > 0)) throw new Error('ค่าธรรมเนียมต้องน้อยกว่ายอดขาย');
  return { bookYearBE: base.bookYearBE, side: base.side, date: date, ticker: base.ticker, units: sign * units, price: price, fee: fee,
    total: sign * round2(units * price + sign * fee), currency: base.currency, fx: fx, payCur: payCur, note: clean(p.note), source: base.source, at: base.at };
}

/** ขายได้ไม่เกินหน่วยที่ถือ (st = state ที่ยังไม่รวมรายการนี้) */
function checkHeld(st, d) {
  const held = heldUnits(st, d.ticker);
  if (d.side === 'sell' && roundUnits(held + d.units) < 0) throw new Error('ขายเกินจำนวนที่ถืออยู่ (มี ' + held + ' หน่วย)');
}

/** แก้/ลบรายการซื้อ ต้องไม่ทำให้หน่วยติดลบกว่าเดิม (ข้อมูลที่ติดลบอยู่แล้วยังแก้ให้ดีขึ้นได้) */
function checkUsed(st, st2, ticker) {
  const after = heldUnits(st2, ticker);
  if (after < 0 && after < heldUnits(st, ticker)) throw new Error('ทำไม่ได้ เพราะมีรายการขายที่ใช้หน่วยนี้ไปแล้ว — แก้หรือลบรายการขายก่อน');
}

function tradeResult(st2, id, d) {
  let pocket = null;
  if (d.payCur) {
    const k = dimePockets(st2, bookYear(st2), 12), left = d.payCur === 'USD' ? k.usd : k.thb;
    if (k.ready) pocket = { cur: d.payCur, left: left, low: left < 0 };
  }
  return { ok: true, id: id, total: d.total, thb: round2(Math.abs(d.total) * (d.currency === 'USD' ? d.fx : 1)), payCur: d.payCur, pocket: pocket };
}

export function planAddTrade(st, p, ctx) {
  if (p.side !== 'buy' && p.side !== 'sell') throw new Error('เลือกซื้อหรือขาย');
  const a = (st.assets || []).find(x => x.ticker === p.ticker);
  if (!a || isCashTicker(a.ticker)) throw new Error('เลือกหุ้นหรือกองทุนจากพอร์ต');
  const d = tradeDoc({ bookYearBE: bookYear(st), side: p.side, ticker: a.ticker, currency: String(a.currency || '').trim().toUpperCase() || 'USD',
    source: 'app', at: entryTime(p.at, ctx.nowMs) }, p, ctx.nowMs);
  checkHeld(st, d);
  const id = ctx.newId(), writes = [{ op: 'set', col: 'trades', id: id, data: d }];
  return { writes: writes, result: tradeResult(applyWrites(st, writes), id, d) };
}

function findTrade(st, id) {
  const t = (st.trades || []).find(x => x.id === id);
  if (!t) throw new Error('ไม่พบรายการนี้แล้ว');
  if (t.bookYearBE !== bookYear(st)) throw new Error('รายการนี้อยู่ในไฟล์ปีก่อน แก้หรือลบไม่ได้แล้ว');
  return t;
}

export function planEditTrade(st, p, ctx) {
  const old = findTrade(st, p.id), d = tradeDoc(old, p, ctx.nowMs);
  checkHeld(applyWrites(st, [{ op: 'delete', col: 'trades', id: old.id }]), d);
  const writes = [{ op: 'update', col: 'trades', id: old.id, data: d }], st2 = applyWrites(st, writes);
  checkUsed(st, st2, d.ticker);
  return { writes: writes, result: tradeResult(st2, old.id, d) };
}

export function planDeleteTrade(st, p, ctx) {
  const t = findTrade(st, p.id), writes = [{ op: 'delete', col: 'trades', id: t.id }];
  checkUsed(st, applyWrites(st, writes), t.ticker);
  return { writes: writes, result: { ok: true, id: t.id } };
}

/* ───────── พอร์ตและสรุปรายการซื้อขาย (ปีของไฟล์ล่าสุดเสมอ ไม่ตามปีที่เปิดดู) ───────── */

const sumBy = (list, f) => list.reduce((s, x) => s + f(x), 0);
const bookTrades = st => { const y = bookYear(st); return (st.trades || []).filter(t => t.bookYearBE === y); };
const byTradeDate = (a, b) => String(a.date).localeCompare(String(b.date)) || byTime(a, b);
const tradeRate = t => t.currency === 'USD' ? Number(t.fx) || 0 : 1;   // แปลงยอดของรายการเป็นบาท

/** ชีตมีมูลค่ายกมาแต่ไม่มีหน่วย */
const noUnitValue = a => !!a && !Number(a.units0) && !!Number(a.value0Thb);

/** ไล่รายการของตัวหนึ่งตามวันที่ด้วยต้นทุนเฉลี่ย → หน่วย/ต้นทุนคงเหลือ (สกุลเดิม) และกำไรขายแล้วเป็นบาท รวมและรายรายการ */
function avgWalk(asset, trades) {
  // noUnitValue: ต้นทุนยกมาคิดแยกใน portfolioRow ไม่ปนกับหน่วยที่ซื้อเพิ่ม
  let units = Number(asset && asset.units0) || 0, cost = noUnitValue(asset) ? 0 : Number(asset && asset.cost0) || 0, realized = 0;
  const byId = {};
  trades.slice().sort(byTradeDate).forEach(t => {
    const u = Number(t.units) || 0, total = Number(t.total) || 0;
    if (u >= 0) cost += total;
    else {
      const used = (units > 0 ? cost / units : 0) * -u, gain = (-total - used) * tradeRate(t);
      byId[t.id] = round2(gain);
      realized += gain;
      cost -= used;
    }
    units = roundUnits(units + u);
  });
  return { units: units, cost: units ? cost : 0, realized: round2(realized), byId: byId };
}

/** แถวของพอร์ต 1 ตัว · sheet = ตัวเลขแบบคอลัมน์ P Q S ของ 📦 · ที่เหลือ = ชุดแสดงในแอป (ต้นทุนเฉลี่ย) */
function portfolioRow(asset, trades, fx) {
  const ticker = String(asset.ticker || '').trim(), currency = String(asset.currency || '').trim().toUpperCase() || 'USD';
  const rate = currency === 'USD' ? fx : 1, units0 = Number(asset.units0) || 0, price = Number(asset.manualPrice) || Number(asset.price) || 0;
  const units = roundUnits(units0 + sumBy(trades, t => Number(t.units) || 0)), total = sumBy(trades, t => Number(t.total) || 0);
  const mode = isCashTicker(ticker) ? 'CASH' : units0 > 0 && price > 0 ? 'LIVE' : 'MANUAL';
  const valueThb = round2(mode === 'LIVE' ? units * price * rate : (Number(asset.value0Thb) || 0) + total * rate);
  const row = { ticker: ticker, port: isEfPort(asset.port) ? 'Emergency' : 'Main', group: asset.group || '', currency: currency, mode: mode,
    units: 0, avgCost: 0, price: 0, valueThb: valueThb, costThb: valueThb, unrealThb: 0, unrealPct: 0, realizedThb: 0, targetPct: Number(asset.targetPct) || 0, usd: null,
    sheet: { units: units, cost: round2((Number(asset.cost0) || 0) + total), valueThb: valueThb } };
  if (mode === 'CASH') return row;
  const w = avgWalk(asset, trades), value0 = Number(asset.value0Thb) || 0, left = w.cost * rate;
  // ชีตมีมูลค่าแต่ไม่มีหน่วย: ต้นทุนยกมา = ต้นทุนในชีต · ไม่มีต้นทุนด้วย = ไม่รู้กำไร ถือว่าเท่ามูลค่ายกมา · avgCost คิดเฉพาะหน่วยที่ซื้อเพิ่ม
  const costThb = round2((noUnitValue(asset) ? Number(asset.cost0) * rate || value0 : 0) + left);
  // ไม่มีหน่วยยกมา: สูตรชีตจะติดลบหลังขาย จึงแสดงมูลค่า = มูลค่ายกมา + ต้นทุนส่วนที่ซื้อเพิ่มและยังเหลือ (sheet คงสูตรเดิม)
  const shown = mode === 'MANUAL' && !units0 ? round2(value0 + left) : valueThb, unreal = round2(shown - costThb);
  return Object.assign(row, { units: w.units, avgCost: w.units ? w.cost / w.units : 0, price: price, valueThb: shown, costThb: costThb, unrealThb: unreal,
    unrealPct: costThb > 0 ? unreal / costThb : 0, realizedThb: w.realized,
    atCost: mode === 'MANUAL' && !units0 && !value0 && w.units > 0 });   // ซื้อครั้งแรกปีนี้: มูลค่า = เงินที่ซื้อ ไม่ใช่ราคาตลาด จึงยังไม่รู้กำไร
}

/** ใส่ยอดกระเป๋า Dime ลง 3 แถวเงินสด · ยังไม่พร้อม = คงยอดจากชีต · ไม่มีแถวดอลลาร์ = รวมไว้ใน CASH เงินไม่หาย
 * ไม่มีอัตราแลกเปลี่ยน = แถวดอลลาร์คงยอดจากชีต (ไม่ให้กลายเป็น 0) */
function fillCashRows(st, rows, fx) {
  const c = dimeCashRows(st);
  if (!c.ready) return;
  const find = t => rows.find(r => r.ticker === t), set = (r, v) => { r.valueThb = r.costThb = r.sheet.valueThb = round2(v); };
  let thb = c.thb;
  if (fx > 0) [['CASH-USD', c.usdMain], ['CASH-EF', c.usdEf]].forEach(x => {
    const r = find(x[0]), v = round2(x[1] * fx);
    if (r) { set(r, v); r.usd = x[1]; } else thb += v;
  });
  const cash = find('CASH');
  if (cash) set(cash, thb);
}

/** ยอดรวมของพอร์ต · สัดส่วนกลุ่มรวมเงินสด · เงินที่ลงและกำไรยังไม่ขายไม่รวมเงินสด · เป้า % แสดงเฉพาะรายพอร์ต */
function portSum(rows, withTarget) {
  const value = round2(sumBy(rows, r => r.valueThb)), held = rows.filter(r => r.mode !== 'CASH'), groups = [];
  rows.forEach(r => {
    let g = groups.find(x => x.group === r.group);
    if (!g) groups.push(g = { group: r.group, valueThb: 0, actualPct: 0, targetPct: withTarget ? 0 : null });
    g.valueThb = round2(g.valueThb + r.valueThb);
    if (withTarget) g.targetPct = round2(g.targetPct + r.targetPct);
  });
  groups.forEach(g => { g.actualPct = value ? g.valueThb / value : 0; });
  return { valueThb: value, investedThb: round2(sumBy(held, r => r.costThb)), unrealThb: round2(sumBy(held, r => r.unrealThb)),
    realizedThb: round2(sumBy(rows, r => r.realizedThb)), groups: groups };
}

export function portfolio(st) {
  const s = st.settings || {}, fx = Number(s.fx) || 0, trades = bookTrades(st);
  const rows = (st.assets || []).filter(a => { const t = String(a.ticker || '').trim(); return t && !/^ticker$/i.test(t); })
    .map(a => portfolioRow(a, trades.filter(t => t.ticker === String(a.ticker).trim()), fx));
  fillCashRows(st, rows, fx);
  const of = port => portSum(rows.filter(r => r.port === port), true);
  return { yearBE: bookYear(st), fx: fx, pricesAt: s.pricesAt || null, dime: dimePockets(st, bookYear(st), 12), rows: rows,   // dime.need = กระเป๋าที่ยังไม่ได้ตั้งยอด
    ports: { Main: of('Main'), Emergency: of('Emergency'), all: portSum(rows, false) } };
}

const CLS_CASH = 'เงินสด', CLS_OTHER = 'อื่น ๆ';

/** กองทุน Jitta จาก settings.fundMix (ตัวซิงก์อ่านจากงบดุล) · null = ไม่มีข้อมูล ซ่อนการ์ด · mixOk = false = สัดส่วนในชีตใช้ไม่ได้ มีแค่ยอดรวม
 * หารด้วย sumPct (99–101) เพื่อให้เงินรายตัวรวมกันเท่ายอดรวม · ตัวที่อ่านไม่ได้ถูกตัดออก ถ้าที่เหลือรวมไม่ตรง sumPct ถือว่าใช้ไม่ได้ทั้งชุด (เงินไม่หาย) */
export function fundCard(st) {
  const f = (st.settings || {}).fundMix, value = f && f.valueThb;
  if (!Number.isFinite(value)) return null;
  const sum = Number(f.sumPct) || 0, mix = (Array.isArray(f.mix) ? f.mix : []).filter(x => x && Number.isFinite(x.pct) && x.pct > 0);
  const items = Math.abs(sumBy(mix, x => x.pct) - sum) < 0.01 ? mix.map(x => ({ ticker: x.ticker, pct: x.pct, cls: x.cls || CLS_OTHER, valueThb: round2(value * x.pct / sum) })) : [];
  return { label: f.label || '', month: f.month, valueThb: value, asOf: f.asOf || '', sumPct: sum, mixOk: items.length > 0, items: items };
}

/** เงินลงทุนทุกพอร์ต (Dime + Jitta) แยกตามประเภทสินทรัพย์ มากไปน้อย · ไม่แตะยอดของ portfolio() */
export function investOverview(st) {
  const p = portfolio(st), f = fundCard(st), dime = p.ports.all.valueThb, fund = f ? f.valueThb : 0, total = round2(dime + fund), cls = {}, sums = {};
  const add = (c, v) => { sums[c] = (sums[c] || 0) + v; };
  (st.assets || []).forEach(a => { cls[String(a.ticker || '').trim()] = a.cls; });
  p.rows.forEach(r => add(isCashTicker(r.ticker) ? CLS_CASH : cls[r.ticker] || CLS_OTHER, r.valueThb));
  if (f && f.mixOk) f.items.forEach(x => add(x.cls, x.valueThb));
  else if (f) add(CLS_OTHER, fund);
  const classes = Object.keys(sums).map(c => ({ cls: c, valueThb: round2(sums[c]), pct: total ? sums[c] / total : 0 })).sort((a, b) => b.valueThb - a.valueThb);
  return { totalThb: total, dimeThb: dime, fundThb: fund, classes: classes };
}

export function tradeHistory(st, nowMs) {
  const trades = bookTrades(st), now = bkk(nowMs), nowKey = now.y + '-' + pad2(now.m), gains = {}, months = [];
  trades.map(t => t.ticker).filter((t, i, a) => a.indexOf(t) === i).forEach(ticker => {
    Object.assign(gains, avgWalk((st.assets || []).find(a => a.ticker === ticker), trades.filter(t => t.ticker === ticker)).byId);
  });
  const sum = { buyThb: 0, sellThb: 0, feeThb: 0, count: 0 };
  trades.slice().sort(byTradeDate).reverse().forEach(t => {
    const key = String(t.date).slice(0, 7), thb = round2(Math.abs(t.total) * tradeRate(t));
    let m = months[months.length - 1];
    if (!m || m.key !== key) months.push(m = { key: key, label: TH_MONTHS_FULL[Number(key.slice(5)) - 1] + ' ' + (Number(key.slice(0, 4)) + 543), items: [] });
    m.items.push({ id: t.id, side: t.side, ticker: t.ticker, date: t.date, units: t.units, price: t.price, fee: t.fee, total: t.total, currency: t.currency, fx: t.fx,
      thb: thb, payCur: t.payCur, note: t.note, source: t.source, realizedThb: t.id in gains ? gains[t.id] : null });
    if (key !== nowKey) return;
    const k = t.side === 'sell' ? 'sellThb' : 'buyThb';
    sum[k] = round2(sum[k] + thb);
    sum.feeThb = round2(sum.feeThb + (Number(t.fee) || 0) * tradeRate(t));
    sum.count++;
  });
  return { thisMonth: sum, months: months };
}
