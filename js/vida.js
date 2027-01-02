/*
 * vida.js
 * Vida pessoal: um diário de evolução. Hoje (água, sono, peso, humor, comida,
 * movimento, meditação e leitura), Diário, Finanças, Progresso e Metas.
 *
 * Os dados ficam na coleção "life" da central e sincronizam entre os aparelhos.
 * Com a senha ativada, cada item é criptografado no próprio aparelho
 * (AES-GCM, chave derivada da senha com PBKDF2): o servidor e quem tiver o
 * link da central só veem texto embaralhado.
 */
import { photoCard, photoDue } from './photos.js';
import { runToday, runPlan, runTotals } from './run.js';
import { growSection, growWeek, growReport, openArea, GROW_AREAS, focusToday } from './grow.js';
import { debtsSection, debtsSummary, debtToday, debtsForMonth, reserveCard } from './debts.js';
import { yearCard, reviewDue } from './year.js';
import { Sync } from './sync.js';
import { esc, downloadCsv, shareText } from './ui.js';
import { micButton } from './myday.js';
import { askAssistant } from './assistant.js';

const C = window.Core;
let H = null;
const V = { cardEdit: false, rtEdit: false, gp: 'w', planEdit: false, custom: false, txq: '', txcat: '', editTx: null, jar: 0, budgetEdit: false, tab: 'hoje', date: null, month: null, kind: 'out', q: '', pending: false, el: null, range: 30 };

// -----------------------------------------------------------------------------
// Datas e números
// -----------------------------------------------------------------------------
const todayKey = () => C.toDateKey(new Date());
const addDays = (key, n) => { const d = C.fromDateKey(key); d.setDate(d.getDate() + n); return C.toDateKey(d); };
const monthOf = (key) => key.slice(0, 7);
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const dayLabel = (key) => {
  const t = todayKey();
  if (key === t) return 'Hoje';
  if (key === addDays(t, -1)) return 'Ontem';
  return C.fromDateKey(key).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
};
const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return s.charAt(0).toUpperCase() + s.slice(1); };
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v, d = 1) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });
const parseNum = (v) => { let s = String(v == null ? '' : v).trim().replace(/\s|R\$/g, ''); if (!s) return null; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); const n = Number(s); return Number.isFinite(n) ? n : null; };
const uid = () => (C.uid ? C.uid() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const sleepHours = (a, b) => {
  if (!/^\d{2}:\d{2}$/.test(a || '') || !/^\d{2}:\d{2}$/.test(b || '')) return null;
  const [ah, am] = a.split(':').map(Number); const [bh, bm] = b.split(':').map(Number);
  let m = bh * 60 + bm - (ah * 60 + am);
  if (m <= 0) m += 1440;
  return m / 60;
};
const hm = (h) => { if (h == null) return '—'; const t = Math.round(h * 60); return `${Math.floor(t / 60)}h${String(t % 60).padStart(2, '0')}`; };

// -----------------------------------------------------------------------------
// Criptografia (WebCrypto)
// -----------------------------------------------------------------------------
const TE = new TextEncoder();
const TD = new TextDecoder();
function b64(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
let KEY = null;
const keyName = () => 'ct-life-k:' + Sync.id;
const store = () => { try { return localStorage.getItem('ct-life-session') === '1' ? sessionStorage : localStorage; } catch { return null; } };

async function derive(pass, salt) {
  const base = await crypto.subtle.importKey('raw', TE.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(salt), iterations: 210000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
async function seal(obj, key = KEY) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, TE.encode(JSON.stringify(obj)));
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), 12);
  return b64(out);
}
async function unseal(s, key = KEY) {
  const u = unb64(s);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12));
  return JSON.parse(TD.decode(pt));
}
async function rememberKey(key) {
  KEY = key;
  try { const raw = await crypto.subtle.exportKey('raw', key); const st = store(); st && st.setItem(keyName(), b64(raw)); } catch {}
}
function forgetKey() {
  KEY = null;
  PLAIN.clear(); dirty();
  try { localStorage.removeItem(keyName()); sessionStorage.removeItem(keyName()); } catch {}
}
let restoring = false;
async function restoreKey() {
  if (KEY || restoring) return;
  const m = meta();
  if (!m || !m.salt) return;
  let raw = null;
  try { raw = localStorage.getItem(keyName()) || sessionStorage.getItem(keyName()); } catch {}
  if (!raw) return;
  restoring = true;
  try {
    const key = await crypto.subtle.importKey('raw', unb64(raw), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    if ((await unseal(m.check, key)) === 'ok') KEY = key;
  } catch { forgetKey(); }
  restoring = false;
  rerender();
}

// -----------------------------------------------------------------------------
// Dados
// -----------------------------------------------------------------------------
const PLAIN = new Map(); // id -> { u: updatedAt, v: item legível }
const meta = () => (Sync.life || []).find((x) => x.id === 'life-meta' && !x.deletedAt) || null;
const encrypted = () => { const m = meta(); return !!(m && m.salt && m.check); };
const locked = () => encrypted() && !KEY;
let decrypting = false;

let ITEMS = null; // cache: refeito só quando algo muda
const dirty = () => { ITEMS = null; };
let ITEMS_REF = null, ITEMS_LEN = -1;
function items() {
  if (ITEMS && ITEMS_REF === Sync.life && ITEMS_LEN === (Sync.life || []).length) return ITEMS;
  const out = [];
  let missing = false;
  for (const x of Sync.life || []) {
    if (x.deletedAt || x.id === 'life-meta') continue;
    if (x.enc) {
      const c = PLAIN.get(x.id);
      if (c) out.push(c.v); // versão anterior serve até a nova ser aberta
      if (!c || c.u !== x.updatedAt) missing = true;
    } else out.push(Object.assign({}, x.data || {}, { id: x.id, type: x.type, date: x.date, createdAt: x.createdAt, updatedAt: x.updatedAt }));
  }
  if (missing && KEY && !decP) decryptAll();
  ITEMS = out; ITEMS_REF = Sync.life; ITEMS_LEN = (Sync.life || []).length;
  return out;
}
let decP = null;
function decryptAll() {
  if (decP) return decP;
  decP = decryptRun().finally(() => { decP = null; });
  return decP;
}
async function decryptRun() {
  decrypting = true;
  for (const x of Sync.life || []) {
    if (!x.enc || x.deletedAt) continue;
    const c = PLAIN.get(x.id);
    if (c && c.u === x.updatedAt) continue;
    try {
      const v = await unseal(x.enc);
      (dirty(), PLAIN).set(x.id, { u: x.updatedAt, v: Object.assign({}, v, { id: x.id, createdAt: x.createdAt, updatedAt: x.updatedAt }) });
    } catch {
      (dirty(), PLAIN).set(x.id, { u: x.updatedAt, v: { id: x.id, type: 'ilegivel' } });
    }
  }
  decrypting = false;
  rerender();
  if (H && H.render && (!V.el || V.el.closest('[hidden]'))) H.render();
}

async function save(rec) {
  if (locked()) return H.toast('Desbloqueie a Vida pessoal primeiro.');
  const now = new Date().toISOString();
  const createdAt = rec.createdAt || now;
  const fields = Object.assign({}, rec);
  delete fields.id; delete fields.createdAt; delete fields.updatedAt;
  let item;
  if (encrypted()) {
    (dirty(), PLAIN).set(rec.id, { u: now, v: Object.assign({}, rec, { createdAt, updatedAt: now }) });
    item = { id: rec.id, type: 'x', createdAt, updatedAt: now, enc: await seal(fields) };
  } else {
    const data = Object.assign({}, fields);
    delete data.type; delete data.date;
    item = { id: rec.id, type: rec.type, date: rec.date || null, data, createdAt, updatedAt: now };
  }
  const p = Sync.upsert('life', C.normalizeLife(item));
  dirty();
  await p;
  dirty();
}
const removeItem = (id) => { PLAIN.delete(id); const p = Sync.remove('life', id); dirty(); return p.then(() => dirty()); };

const DEFAULTS = { waterGoal: 2500, cup: 250, sleepGoal: 8, weightGoal: null, height: null, readGoal: 20, medGoal: 10, exGoal: 30, book: '' };
const settings = () => Object.assign({}, DEFAULTS, items().find((x) => x.type === 'settings') || {});
const saveSettings = (patch) => { dayQ = dayQ.catch(() => {}).then(async () => { await fresh(); await save(Object.assign({ id: 'life-settings', type: 'settings' }, items().find((x) => x.type === 'settings') || {}, typeof patch === 'function' ? patch(settings()) : patch)); }); return dayQ; };
const days = () => items().filter((x) => x.type === 'day' && x.date);
const day = (date) => items().find((x) => x.type === 'day' && x.date === date) || { id: 'd-' + date, type: 'day', date };
/**
 * Alterações do dia em fila: confere se há versão mais nova do servidor (outro
 * aparelho) e aplica em cima dela. `patch` pode ser uma função (ex.: +1 copo).
 */
let dayQ = Promise.resolve();
async function fresh() {
  try {
    if (Sync.lastPullAt && Date.now() - Sync.lastPullAt > 20000 && navigator.onLine !== false) await Promise.race([Sync.pull(), new Promise((r) => setTimeout(r, 2500))]);
  } catch {}
  if (KEY && (Sync.life || []).some((x) => x.enc && !x.deletedAt && (!PLAIN.get(x.id) || PLAIN.get(x.id).u !== x.updatedAt))) await decryptAll();
}
function patchDay(date, patch) {
  dayQ = dayQ.catch(() => {}).then(async () => {
    await fresh();
    const cur = day(date);
    await save(Object.assign({}, cur, typeof patch === 'function' ? patch(cur) : patch));
  });
  return dayQ;
}
const txs = () => items().filter((x) => x.type === 'tx' && x.date);
const books = () => items().filter((x) => x.type === 'book');
const goals = () => items().filter((x) => x.type === 'goal');
const AREAS = [['corpo', '💪 Corpo'], ['mente', '🧠 Mente'], ['dinheiro', '💰 Dinheiro'], ['carreira', '🚀 Carreira'], ['relacoes', '❤️ Relações'], ['experiencias', '✈️ Experiências']];
const habitsOf = (s) => (Array.isArray(s.habits) ? s.habits : []).filter((h) => h && h.id && !h.archived);
const HABIT_IDEAS = [['💊', 'Vitaminas'], ['🚫🍬', 'Sem açúcar'], ['🇺🇸', 'Inglês 15 min'], ['🤸', 'Alongar'], ['📵', 'Sem celular na cama'], ['🧴', 'Skincare'], ['🙏', 'Oração'], ['🚶', '10 mil passos'], ['🍺', 'Sem álcool'], ['🧹', 'Organizar a casa']];
/** Lançamento rápido: "uber 23,50", "recebi 1500 freela". */
const KW = [
  [/uber|99|t[aá]xi|metr[oô]|[oô]nibus|gasolina|combust|estacion|ped[aá]gio|bilhete/i, 'Transporte'],
  [/mercado|supermerc|feira|hortifruti|a[cç]ougue|padaria/i, 'Mercado'],
  [/ifood|restaurante|lanche|almo[cç]o|jantar|caf[eé]|pizza|hamb|bar\b|cerveja|delivery|rappi/i, 'Alimentação'],
  [/aluguel|condom[ií]nio|iptu|reforma/i, 'Moradia'],
  [/luz|energia|[aá]gua|internet|celular|telefone|g[aá]s\b|conta/i, 'Contas'],
  [/farm[aá]cia|rem[eé]dio|m[eé]dico|consulta|exame|academia|dentista|psic/i, 'Saúde'],
  [/cinema|show|ingresso|viagem|passeio|jogo|steam|lazer/i, 'Lazer'],
  [/netflix|spotify|prime|disney|hbo|max\b|youtube|assinatura|icloud|google one|chatgpt|claude/i, 'Assinaturas'],
  [/curso|livro|faculdade|escola|udemy|alura/i, 'Educação'],
  [/roupa|t[eê]nis|shopping|amazon|mercado livre|shopee|compra/i, 'Compras'],
  [/presente|anivers/i, 'Presentes'],
  [/invest|tesouro|cdb|a[cç][oõ]es|cripto|poupan/i, 'Investimento'],
];
const KW_IN = [[/sal[aá]rio|pagamento|holerite/i, 'Salário'], [/freela|job|servi[cç]o/i, 'Freela'], [/reembolso/i, 'Reembolso'], [/rendimento|dividendo|juros/i, 'Rendimentos'], [/vend/i, 'Vendas']];
const PAYS = [['pix', 'Pix'], ['debito', 'Débito'], ['credito', 'Crédito'], ['dinheiro', 'Dinheiro']];
const payName = (k) => (PAYS.find((p) => p[0] === k) || [null, ''])[1];
const addMonthsKey = (key, n) => { const [y, m, d] = key.split('-').map(Number); const dim = new Date(y, m - 1 + n + 1, 0).getDate(); const dt = new Date(y, m - 1 + n, Math.min(d, dim)); return C.toDateKey(dt); };
/** Cria o lançamento; no crédito parcelado vira N lançamentos, um por mês. */
async function addTx(base, n = 1) {
  n = Math.max(1, Math.min(48, Math.round(n || 1)));
  if (n === 1) return save(Object.assign({ id: 'tx-' + uid(), type: 'tx' }, base));
  const grp = 'in' + uid().slice(0, 8);
  const cents = Math.round(base.amount * 100);
  const each = Math.floor(cents / n);
  for (let i = 0; i < n; i++) {
    const amt = (i === n - 1 ? cents - each * (n - 1) : each) / 100;
    await save(Object.assign({ id: 'tx-' + uid(), type: 'tx' }, base, { amount: amt, date: addMonthsKey(base.date, i), desc: `${base.desc || base.cat} (${i + 1}/${n})`, inst: grp, instN: i + 1, instT: n, total: base.amount }));
  }
}
/** Período da fatura que fecha no mês `ym` (dia de fechamento do cartão). */
function invoiceRange(ym, close) {
  const dim = (y, m) => new Date(y, m, 0).getDate();
  const [y, m] = ym.split('-').map(Number);
  const end = `${ym}-${String(Math.min(close, dim(y, m))).padStart(2, '0')}`;
  const p = addMonths(ym, -1); const [py, pm] = p.split('-').map(Number);
  const start = addDays(`${p}-${String(Math.min(close, dim(py, pm))).padStart(2, '0')}`, 1);
  return { start, end };
}
function renderCard() {
  const s = settings();
  const c = s.card || null;
  if (!c || !c.close) {
    return V.cardEdit ? cardForm(c || {}) : `<button type="button" class="card lf-cta" data-lf="cardedit">💳 Configurar cartão de crédito (fechamento, vencimento e limite) →</button>`;
  }
  if (V.cardEdit) return cardForm(c);
  const t = todayKey();
  let ym = monthOf(t);
  if (t > invoiceRange(ym, c.close).end) ym = addMonths(ym, 1);
  const cur = invoiceRange(ym, c.close);
  const next = invoiceRange(addMonths(ym, 1), c.close);
  const cr = txs().filter((x) => x.kind !== 'in' && x.pay === 'credito');
  const sumR = (r) => cr.filter((x) => x.date >= r.start && x.date <= r.end).reduce((a, x) => a + x.amount, 0);
  const vCur = sumR(cur); const vNext = sumR(next);
  const future = cr.filter((x) => x.date >= cur.start).reduce((a, x) => a + x.amount, 0);
  const due = addMonthsKey(`${monthOf(cur.end)}-${String(c.due || 10).padStart(2, '0')}`, (c.due || 10) <= c.close ? 1 : 0);
  const insts = [...new Map(cr.filter((x) => x.inst && x.date >= cur.start).map((x) => [x.inst, x])).values()];
  const fmt = (k) => C.fromDateKey(k).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `<section class="card lf-card">
    <div class="lf-hrow"><h3>💳 Cartão de crédito</h3><button type="button" class="btn btn-sm btn-ghost" data-lf="cardedit">Editar</button></div>
    <div class="lf-plansum">
      <div><span>Fatura aberta · fecha ${fmt(cur.end)}</span><b>${brl(vCur)}</b><small class="muted">vence ${fmt(due)}</small></div>
      <div><span>Próxima fatura (já comprometido)</span><b>${brl(vNext)}</b><small class="muted">${fmt(next.start)} a ${fmt(next.end)}</small></div>
      ${c.limit ? `<div><span>Limite usado</span><b class="${future > c.limit * 0.9 ? 'lf-out' : ''}">${Math.round((future / c.limit) * 100)}%</b><small class="muted">livre ${brl(Math.max(0, c.limit - future))} de ${brl(c.limit)}</small></div>` : ''}
    </div>
    ${c.limit ? bar(future / c.limit, future > c.limit * 0.9 ? 'is-red' : future > c.limit * 0.7 ? 'is-amber' : 'is-blue') : ''}
    ${insts.length ? `<span class="lf-label">Parcelamentos em andamento</span>${insts.map((x) => { const left = cr.filter((y) => y.inst === x.inst && y.date >= cur.start); return `<div class="lf-bigrow"><span>${esc((x.desc || '').replace(/ \(\d+\/\d+\)$/, ''))}<small class="muted">${left.length} parcela${left.length > 1 ? 's' : ''} restante${left.length > 1 ? 's' : ''} de ${brl(x.amount)} · total ${brl(x.total || x.amount * x.instT)}</small></span><b>${brl(left.reduce((a, y) => a + y.amount, 0))}</b></div>`; }).join('')}` : ''}
    <p class="muted lf-small">Compras no crédito entram nas Finanças na data da compra (parcelas, uma por mês). Não lance o pagamento da fatura como gasto, para não contar duas vezes.</p>
  </section>`;
}
const cardForm = (c) => `<form class="card lf-card" data-lf-form="card"><h3>💳 Cartão de crédito</h3><div class="lf-goals">
  <label class="lf-goal"><span>Dia do fechamento</span><input class="input lf-in-num" name="close" inputmode="numeric" value="${c.close || ''}" placeholder="25" required></label>
  <label class="lf-goal"><span>Dia do vencimento</span><input class="input lf-in-num" name="due" inputmode="numeric" value="${c.due || ''}" placeholder="5"></label>
  <label class="lf-goal"><span>Limite</span><input class="input lf-in-num" name="limit" inputmode="decimal" value="${c.limit ? String(c.limit).replace('.', ',') : ''}" placeholder="opcional"></label>
  </div><div class="lf-row"><button class="btn btn-primary btn-sm" type="submit">Salvar</button><button type="button" class="btn btn-sm" data-lf="cardedit">Cancelar</button></div></form>`;

function parseQuick(text) {
  const instM = String(text).match(/\b(\d{1,2})\s*x\b/i);
  const inst = instM ? Number(instM[1]) : 1;
  if (instM) text = String(text).replace(instM[0], ' ');
  let when = null;
  const dm = String(text).match(/\banteontem\b|\bdia (\d{1,2})\b/i);
  if (dm) {
    if (!dm[1]) when = addDays(todayKey(), -2);
    else { const n = Number(dm[1]); const t = todayKey(); let ym = monthOf(t); if (n > Number(t.slice(8))) ym = addMonths(ym, -1); const [y, mo] = ym.split('-').map(Number); if (n >= 1 && n <= new Date(y, mo, 0).getDate()) when = `${ym}-${String(n).padStart(2, '0')}`; }
    if (when) text = String(text).replace(dm[0], ' ');
  }
  const m = String(text).match(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d])/);
  if (!m) return null;
  const amount = parseNum(m[1].includes(',') ? m[1] : m[1].replace(/\.(?=\d{3}(\D|$))/g, ''));
  if (!amount) return null;
  const kind = /recebi|receb|entrou|ganhei|sal[aá]rio|freela|reembolso|rendimento|dividendo|vendi/i.test(text) ? 'in' : 'out';
  const rest = text.replace(m[0], '').replace(/\b(reais|real|r\$|gastei|paguei|recebi|com|no|na|de|do|da|em)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const cat = ((kind === 'in' ? KW_IN : KW).find(([re]) => re.test(text)) || [null, 'Outros'])[1];
  let date = todayKey();
  if (/\bontem\b/i.test(text)) date = addDays(date, -1);
  if (when) date = when;
  const pay = /cr[eé]dito|cart[aã]o|parcel/i.test(text) || inst > 1 ? 'credito' : /\bpix\b/i.test(text) ? 'pix' : /d[eé]bito/i.test(text) ? 'debito' : /dinheiro/i.test(text) ? 'dinheiro' : null;
  const desc2 = rest.replace(/\bontem\b/i, '').replace(/\b(no |em )?(cr[eé]dito|cart[aã]o|pix|d[eé]bito|dinheiro|parcelad[oa])\b/gi, '').replace(/\s+/g, ' ').trim();
  return { amount, kind, cat, desc: desc2.replace(/^./, (c) => c.toUpperCase()).slice(0, 120), date, pay: kind === 'in' ? null : pay, inst: kind === 'in' ? 1 : inst };
}

/** Metas cumpridas no dia (0–1). */
function dayScore(d, s) {
  const checks = [];
  const f = d.light ? 0.5 : 1; // dia leve: metas pela metade
  checks.push(((d.water || 0) * s.cup) / (s.waterGoal * f));
  const sl = sleepHours(d.sleepStart, d.sleepEnd);
  checks.push(sl == null ? 0 : sl / (s.sleepGoal * (d.light ? 0.85 : 1)));
  checks.push((d.medMin || 0) / (s.medGoal * f));
  checks.push((d.readPages || 0) / (s.readGoal * f));
  checks.push((d.exMin || 0) / (s.exGoal * f));
  checks.push(d.journal || (d.grat || []).some(Boolean) ? 1 : 0);
  return checks.reduce((a, b) => a + Math.min(1, b), 0) / checks.length;
}
// -----------------------------------------------------------------------------
// Energia: dívida de sono, prontidão e curva do dia (ritmo circadiano)
// -----------------------------------------------------------------------------
const toMinK = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmtMin = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
function sleepNeed(s) { return s.sleepNeed || s.sleepGoal || 8; }
function sleepDebt(s, ref = todayKey()) {
  const need = sleepNeed(s);
  const map = new Map(days().map((d) => [d.date, d]));
  let debt = 0, n = 0;
  for (let i = 0; i < 14; i++) {
    const d = map.get(addDays(ref, -i));
    const h = d ? sleepHours(d.sleepStart, d.sleepEnd) : null;
    if (h == null) continue;
    n++;
    debt += (need - h) * (1 - i * 0.045); // noites recentes pesam mais
  }
  return { debt: Math.max(0, debt), n };
}
function readiness(s, date = todayKey()) {
  const d = day(date);
  const need = sleepNeed(s);
  const sl = sleepHours(d.sleepStart, d.sleepEnd);
  const { debt, n } = sleepDebt(s, date);
  const y = day(addDays(date, -1));
  const strain = (y.exMin || 0) > 90 ? 0.5 : (y.exMin || 0) > 45 ? 0.8 : 1;
  const parts = [[sl == null ? null : Math.min(1, sl / need), 40], [n >= 3 ? 1 - Math.min(1, debt / 10) : null, 20], [d.sleepQ ? d.sleepQ / 5 : null, 15], [d.energy ? d.energy / 5 : null, 15], [strain, 10]];
  const have = parts.filter(([v]) => v != null);
  if (have.length < 3) return null;
  const wsum = have.reduce((a, [, w]) => a + w, 0);
  return Math.round((have.reduce((a, [v, w]) => a + v * w, 0) / wsum) * 100);
}
function wakeMin(s) {
  const d = day(todayKey());
  if (/^\d{2}:\d{2}$/.test(d.sleepEnd || '')) return { m: toMinK(d.sleepEnd), real: true };
  const ws = days().filter((x) => /^\d{2}:\d{2}$/.test(x.sleepEnd || '') && x.date >= addDays(todayKey(), -10)).map((x) => toMinK(x.sleepEnd));
  return ws.length ? { m: avg(ws), real: false } : { m: 7 * 60, real: false };
}
const CURVE = [[0, 35], [1.5, 62], [3, 88], [5, 86], [7.5, 55], [8.5, 57], [10.5, 80], [12, 72], [14, 45], [16, 25]];
function energyAt(h) { if (h <= 0) return CURVE[0][1]; for (let i = 1; i < CURVE.length; i++) { const [x1, y1] = CURVE[i]; const [x0, y0] = CURVE[i - 1]; if (h <= x1) return y0 + ((y1 - y0) * (h - x0)) / (x1 - x0); } return CURVE[CURVE.length - 1][1]; }
function bedInfo(s) {
  const w = wakeMin(s);
  const bed = ((w.m - sleepNeed(s) * 60) % 1440 + 1440) % 1440;
  const now = new Date(); const nm = now.getHours() * 60 + now.getMinutes();
  let diff = bed - nm; if (diff < -180) diff += 1440;
  return { bed, diff };
}
function bedLine(s) {
  const h = new Date().getHours();
  if (h < 19 && h > 3) return '';
  const b = bedInfo(s);
  if (b.diff > 240) return '';
  return b.diff > 0 ? `🛏️ Deitar em ${hm(b.diff / 60)} (às ${fmtMin(b.bed)}) para ${num(sleepNeed(s))}h de sono` : `🛏️ Já passou da sua hora de deitar (${fmtMin(b.bed)}). Cada 15 min contam.`;
}

function energyCard(s) {
  const r = readiness(s);
  const { debt, n } = sleepDebt(s);
  const w = wakeMin(s);
  const need = sleepNeed(s);
  const amp = r == null ? 1 : 0.65 + 0.35 * (r / 100);
  const W = 320, Hh = 96;
  const pts = [];
  for (let h = 0; h <= 16; h += 0.25) { const e = 20 + (energyAt(h) - 20) * amp; pts.push([(h / 16) * W, Hh - 6 - (e / 100) * (Hh - 14)]); }
  const now = new Date(); const nowH = ((now.getHours() * 60 + now.getMinutes() - w.m + 1440) % 1440) / 60;
  const nx = (Math.min(16, Math.max(0, nowH)) / 16) * W;
  const win = (a, b) => `${fmtMin(w.m + a * 60)}–${fmtMin(w.m + b * 60)}`;
  const phase = nowH < 1.5 ? ['😪', 'Inércia do sono: evite decisões grandes, tome sol e água.'] : nowH < 6 ? ['🚀', 'Pico da manhã: hora do trabalho mais difícil.'] : nowH < 9.5 ? ['🥱', 'Queda da tarde: tarefas leves, reuniões, caminhada de 10 min.'] : nowH < 12.5 ? ['⚡', 'Segundo pico: bom para treino e tarefas criativas.'] : nowH < 16 ? ['🌙', 'Desacelerando: luz baixa e telas longe para dormir bem.'] : ['😴', 'Hora de dormir.'];
  const bed = w.m - need * 60;
  const lvl = debt < 5 ? ['baixa', 'lf-in'] : debt < 10 ? ['moderada', 'lf-warn'] : ['alta', 'lf-out'];
  const adv = r == null ? 'Registre sono, qualidade e energia para calcular sua prontidão.' : r >= 80 ? 'Dia de ir forte: treino intenso e o trabalho mais difícil no pico.' : r >= 60 ? 'Dia moderado: treino leve ou médio e foco no essencial.' : 'Dia de recuperação: treino leve, cochilo de 20 min se der e deitar mais cedo.';
  return `<section class="card lf-card lf-wide lf-energy" data-card="energia">
    <div class="lf-hrow"><h3>⚡ Energia de hoje</h3><span class="muted lf-small">${w.real ? 'acordou ' + fmtMin(w.m) : 'baseado no seu horário médio'}</span></div>
    <div class="lf-energy-top">
      <div class="lf-ready" style="--p:${r || 0}"><span>${r == null ? '—' : r}</span><small>prontidão</small></div>
      <div class="lf-energy-info">
        <p><b>${phase[0]} ${phase[1]}</b></p>
        <p class="muted lf-small">${esc(adv)}</p>
        <p class="lf-small">${n >= 3 ? `Dívida de sono: <b class="${lvl[1]}">${hm(debt)}</b> (${lvl[0]})${debt >= 2 ? ` · durma uns ${debt >= 8 ? '60' : '30'} min a mais por noite para pagar` : ''}` : 'Dívida de sono: registre pelo menos 3 noites.'}</p>
      </div>
    </div>
    <svg class="lf-chart lf-ecurve" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Curva de energia do dia">
      <defs><linearGradient id="lfEg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--amber)" stop-opacity=".35"/><stop offset="1" stop-color="var(--amber)" stop-opacity="0"/></linearGradient></defs>
      <path d="M0,${Hh} ${pts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} L${W},${Hh} Z" fill="url(#lfEg)"/>
      <path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="var(--amber)" stroke-width="2.2" vector-effect="non-scaling-stroke"/>
      ${nowH >= 0 && nowH <= 16 ? `<line x1="${nx.toFixed(1)}" x2="${nx.toFixed(1)}" y1="0" y2="${Hh}" stroke="var(--text)" stroke-width="1.5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>` : ''}
    </svg>
    <div class="lf-chart-foot"><span>${fmtMin(w.m)}</span><span>${fmtMin(w.m + 8 * 60)} · tracejado = agora</span><span>${fmtMin(w.m + 16 * 60)}</span></div>
    <div class="lf-windows"><span>🚀 Pico ${win(2.5, 5.5)}</span><span>🥱 Queda ${win(7, 9)}</span><span>⚡ 2º pico ${win(10, 12)}</span><span>🛏️ Deitar ~${fmtMin(bed)}</span></div>
  </section>`;
}

/** XP: nota de cada dia + livros, objetivos e hábitos. */
function xpInfo() {
  const s = settings();
  const ds = days();
  let xp = 0;
  ds.forEach((d) => { xp += Math.round(dayScore(d, s) * 100); if (d.journal) xp += 10; if (d.ckMorning) xp += 5; if (d.ckNight) xp += 5; if (d.one && d.one.done) xp += 15; if (d.bonus) xp += 10; if (d.avoid && d.avoid.ok) xp += 10; xp += Object.keys(d.habits || {}).length * 5; });
  xp += books().filter((b) => b.status === 'lido').length * 150;
  xp += goals().filter((g) => g.done).length * 300;
  xp += txs().length * 2;
  const level = Math.floor(Math.sqrt(xp / 150)) + 1;
  const base = Math.pow(level - 1, 2) * 150, next = Math.pow(level, 2) * 150;
  return { xp, level, pct: (xp - base) / (next - base), toNext: next - xp };
}
const LEVELS = ['Começando', 'Aquecendo', 'Constante', 'Focado', 'Disciplinado', 'Inabalável', 'Mestre de si', 'Lenda'];
function achievements() {
  const s = settings();
  const ds = days();
  const best = (test) => { const set = new Set(ds.filter(test).map((d) => d.date)); let b = 0, cur = 0, prev = null; [...set].sort().forEach((k) => { cur = prev && addDays(prev, 1) === k ? cur + 1 : 1; b = Math.max(b, cur); prev = k; }); return b; };
  const water = best((d) => (d.water || 0) * s.cup >= s.waterGoal);
  const jour = best((d) => !!d.journal);
  const med = best((d) => (d.medMin || 0) >= s.medGoal);
  const medTotal = ds.reduce((a, d) => a + (d.medMin || 0), 0);
  const pages = ds.reduce((a, d) => a + (d.readPages || 0), 0);
  const read = books().filter((b) => b.status === 'lido').length;
  const full = ds.filter((d) => dayScore(d, s) >= 1).length;
  const ck = ds.filter((d) => d.ckMorning && d.ckNight).length;
  const txn = txs().length;
  const gdone = goals().filter((g) => g.done).length;
  const hbest = Math.max(0, ...habitsOf(s).map((h) => best((d) => !!(d.habits || {})[h.id])));
  return [
    ['💧', 'Hidratado', '7 dias seguidos na meta de água', water >= 7, `${Math.min(water, 7)}/7`],
    ['🌊', 'Oceano', '30 dias seguidos na meta de água', water >= 30, `${Math.min(water, 30)}/30`],
    ['✍️', 'Escritor', '7 dias seguidos de diário', jour >= 7, `${Math.min(jour, 7)}/7`],
    ['📔', 'Memorialista', '30 dias seguidos de diário', jour >= 30, `${Math.min(jour, 30)}/30`],
    ['🧘', 'Mente calma', '7 dias seguidos de meditação', med >= 7, `${Math.min(med, 7)}/7`],
    ['🕉️', '1.000 minutos', '1.000 min de meditação no total', medTotal >= 1000, `${Math.min(medTotal, 1000)}/1000`],
    ['📖', 'Leitor', '500 páginas lidas', pages >= 500, `${Math.min(pages, 500)}/500`],
    ['📚', 'Estante', '5 livros terminados', read >= 5, `${Math.min(read, 5)}/5`],
    ['🔥', 'Dia perfeito', '1 dia com 100% das metas', full >= 1, `${Math.min(full, 1)}/1`],
    ['🏅', 'Semana de ouro', '7 dias com 100% das metas', full >= 7, `${Math.min(full, 7)}/7`],
    ['☀️', 'Ritual', '10 dias com check-in de manhã e de noite', ck >= 10, `${Math.min(ck, 10)}/10`],
    ['💰', 'No controle', '50 lançamentos nas finanças', txn >= 50, `${Math.min(txn, 50)}/50`],
    ['🎯', 'Conquistador', 'Primeiro objetivo conquistado', gdone >= 1, `${Math.min(gdone, 1)}/1`],
    ['⛓️', 'Inquebrável', '21 dias seguidos num hábito', hbest >= 21, `${Math.min(hbest, 21)}/21`],
    ...(() => { const o = onePct(); const comp = ds.filter((d) => dayComplete(d, s)).length; return [['🌱', 'Primeiro passo', 'Primeiro dia de 1%', o.doneDays >= 1, `${Math.min(o.doneDays, 1)}/1`], ['📅', 'Semana 1%', '7 dias seguidos de 1%', o.best >= 7, `${Math.min(o.best, 7)}/7`], ['🌳', 'Raízes', '30 dias de 1%', o.doneDays >= 30, `${Math.min(o.doneDays, 30)}/30`], ['🌟', 'Dias completos', '10 dias completos', comp >= 10, `${Math.min(comp, 10)}/10`]]; })(),
  ];
}

function lastWeight(before) {
  return days().filter((d) => d.weight && d.date < before).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}
function streak(test) {
  let k = todayKey();
  const map = new Map(days().map((d) => [d.date, d]));
  if (!test(map.get(k) || {})) k = addDays(k, -1); // hoje ainda pode estar em andamento
  let n = 0;
  while (test(map.get(k) || {}) && n < 3650) { n++; k = addDays(k, -1); }
  return n;
}

// -----------------------------------------------------------------------------
// Render
// -----------------------------------------------------------------------------
const TABS = [['hoje', '☀️ Hoje'], ['metasp', '🎯 Metas'], ['habitos', '✅ Hábitos'], ['diario', '✍️ Diário'], ['financas', '💰 Finanças'], ['livros', '📚 Livros'], ['objetivos', '🏔️ Objetivos'], ['proposito', '🧭 Propósito'], ['semana', '🗓️ Semana'], ['progresso', '📈 Progresso'], ['pessoas', '❤️ Pessoas'], ['metas', '⚙️ Ajustes']];
const CARDS = [['dica', '💡 Dica do dia'], ['calma', '🫁 1 minuto para respirar'], ['grat1', '🙏 Uma coisa boa'], ['wins', '🏅 Pequenas vitórias'], ['vsme', '🪞 Você vs você'], ['rotina', '🌅 Rotinas'], ['agua', '💧 Água'], ['sono', '😴 Sono'], ['peso', '⚖️ Peso'], ['medidas', '📏 Medidas'], ['humor', '🙂 Humor'], ['alimentacao', '🍽️ Alimentação'], ['marcadores', '🥗 Marcadores de comida'], ['jejum', '⏳ Jejum'], ['movimento', '🏃 Movimento'], ['meditacao', '🧘 Meditação'], ['habitos', '✅ Hábitos'], ['leitura', '📖 Leitura'], ['estudo', '🎓 Estudos'], ['agenda', '📅 Próximos 7 dias'], ['energia', '⚡ Energia e prontidão'], ['pessoas', '❤️ Lembretes de pessoas']];
const MOODS = ['😣', '🙁', '😐', '🙂', '😄'];
/** Uma frase por aba, para saber o que fazer ali. O Hoje não precisa. */
const TAB_HINTS = {
  crescer: 'Registre um passo em qualquer área e compare mês a mês.',
  jornada: 'Melhorar 1% por dia: escolha uma ação pequena e marque quando fizer.',
  destravar: 'Para quando estiver adiando: escreva a tarefa e comece pelo menor passo.',
  diario: 'Escreva ou fale sobre o seu dia e releia quando quiser.',
  habitos: 'Crie hábitos e marque todo dia para ver a sequência.',
  financas: 'Anote entradas e gastos, planeje o mês e acompanhe as dívidas.',
  metasp: 'Metas de 2027, rotina, corrida e corpo.',
  semana: 'Escolha 3 prioridades e revise a semana em 5 minutos.',
  objetivos: 'Sonhos de longo prazo, divididos em etapas.',
  proposito: 'Por que você faz tudo isso.',
  progresso: 'Seus números ao longo do tempo.',
  livros: 'O que está lendo, o que quer ler e o que já leu.',
  pessoas: 'Quem é importante e quando falar com cada um.',
  metas: 'Metas diárias, senha e backup.',
};
const ENERGY = ['🪫', '😮‍💨', '🙂', '💪', '⚡'];
const MEALS = [['cafe', 'Café da manhã'], ['almoco', 'Almoço'], ['lanche', 'Lanche'], ['jantar', 'Jantar'], ['extra', 'Extra/beliscos']];
const FOODTAGS = [['🥗', 'Saudável'], ['🍗', 'Proteína'], ['🍔', 'Fast food'], ['🍰', 'Doce'], ['🥤', 'Refri'], ['🍺', 'Álcool']];
const QUAL = [['b', '🟢', 'Bem'], ['m', '🟡', 'Mais ou menos'], ['r', '🔴', 'Pesou']];
const PROMPTS = ['O que te deu energia hoje e o que te drenou?', 'Qual foi a conversa mais importante do dia?', 'Se o dia de hoje fosse um capítulo, qual seria o título?', 'O que você faria diferente se pudesse repetir hoje?', 'Qual decisão você está adiando e por quê?', 'O que te deixou orgulhoso hoje, mesmo que pequeno?', 'Que pensamento ficou se repetindo na sua cabeça?', 'Com quem você quer passar mais tempo, e o que te impede?', 'O que você aprendeu sobre você mesmo hoje?', 'Qual foi o momento mais leve do dia?', 'O que está sob seu controle agora e o que não está?', 'Que hábito te aproximou de quem você quer ser?', 'Qual problema você resolveria se tivesse uma hora livre amanhã?', 'O que te preocupa e qual é o primeiro passo para resolver?', 'Pelo que você quer ser lembrado no trabalho?', 'O que você disse sim e deveria ter dito não?', 'Qual foi o melhor investimento de tempo do dia?', 'Como seu corpo se sentiu hoje?', 'Quem te ajudou hoje e você ainda não agradeceu?', 'O que você está evitando sentir?', 'Que meta pessoal merece mais atenção esta semana?', 'O que te fez rir hoje?', 'Qual foi o maior desafio e como você lidou com ele?', 'O que você quer que amanhã tenha de diferente?', 'Que conselho você daria para você de um ano atrás?', 'Onde você gastou dinheiro que não valeu a pena?', 'O que você está construindo que ainda ninguém vê?', 'Qual pequena vitória você quase não percebeu?', 'O que te tirou do foco hoje?', 'Que pessoa te inspirou recentemente e por quê?'];
const promptOf = (key) => { const d = C.fromDateKey(key); const start = new Date(d.getFullYear(), 0, 0); return PROMPTS[Math.floor((d - start) / 86400000) % PROMPTS.length]; };
const TAGS = ['Trabalho', 'Família', 'Relacionamento', 'Amigos', 'Treino', 'Sono', 'Saúde', 'Dinheiro', 'Estudos', 'Lazer', 'Fluxo', 'Ansiedade', 'Cansaço', 'Viagem'];
const MODES = { box: { n: 'Caixa 4-4-4-4', ph: [[4, 'Inspire', 1], [4, 'Segure', 1], [4, 'Solte', 0], [4, 'Segure', 0]], tip: 'Foco e calma: inspire, segure, solte e segure, 4 segundos cada.' }, r478: { n: 'Relaxar 4-7-8', ph: [[4, 'Inspire', 1], [7, 'Segure', 1], [8, 'Solte', 0]], tip: 'Para desacelerar e dormir melhor: inspire 4, segure 7, solte 8.' }, coer: { n: 'Coerência 5-5', ph: [[5, 'Inspire', 1], [5, 'Solte', 0]], tip: 'Ritmo de 6 respirações por minuto para baixar a ansiedade.' }, livre: { n: 'Livre', ph: null, tip: 'Respire naturalmente e volte a atenção para a respiração quando se distrair.' } };
const EX = ['Academia', 'Corrida', 'Caminhada', 'Futebol', 'Bike', 'Luta', 'Alongamento', 'Outro'];
const CATS = {
  out: ['Alimentação', 'Mercado', 'Transporte', 'Moradia', 'Contas', 'Saúde', 'Lazer', 'Compras', 'Educação', 'Assinaturas', 'Presentes', 'Investimento', 'Outros'],
  in: ['Salário', 'Freela', 'Reembolso', 'Rendimentos', 'Vendas', 'Outros'],
};

// -----------------------------------------------------------------------------
// Jornada 1%: uma ação pequena por dia, que sobe de nível sozinha
// -----------------------------------------------------------------------------
const TRACKS = {
  corpo: ['💪 Corpo', ['Beber 1 copo d’água ao acordar', 'Alongar por 1 minuto', 'Caminhar 5 minutos', 'Subir de escada uma vez', 'Fazer 10 agachamentos', 'Caminhar 15 minutos', 'Trocar o doce por uma fruta', 'Fazer 20 minutos de exercício', 'Dormir 15 minutos mais cedo', 'Fazer 30 minutos de exercício', 'Treinar 45 minutos', 'Fazer um dia inteiro sem açúcar']],
  mente: ['🧠 Mente', ['Respirar fundo 3 vezes', 'Ler 1 página', 'Ficar 1 minuto em silêncio', 'Ler 5 páginas', 'Escrever uma frase sobre o dia', 'Meditar 3 minutos', 'Ler 10 páginas', 'Meditar 5 minutos', 'Ficar sem celular 30 min antes de dormir', 'Meditar 10 minutos', 'Ler 20 páginas', 'Uma hora sem redes sociais']],
  dinheiro: ['💰 Dinheiro', ['Anotar 1 gasto de hoje', 'Olhar o saldo da conta', 'Anotar todos os gastos de hoje', 'Evitar uma compra por impulso', 'Guardar R$ 5', 'Revisar uma assinatura', 'Guardar R$ 10', 'Levar comida de casa', 'Guardar R$ 20', 'Revisar os gastos da semana', 'Guardar R$ 50', 'Um dia sem gastar nada']],
  relacoes: ['❤️ Relações', ['Mandar uma mensagem para alguém querido', 'Elogiar alguém de verdade', 'Agradecer alguém pessoalmente', 'Ligar para alguém da família', 'Conversar sem olhar o celular', 'Ajudar alguém sem pedirem', 'Perguntar “como você está, de verdade?”', 'Marcar um encontro com um amigo', 'Escrever um bilhete para alguém', 'Passar 1 hora de qualidade com quem você ama']],
  ordem: ['🧹 Organização', ['Arrumar a cama', 'Guardar 5 coisas fora do lugar', 'Lavar a louça logo depois de comer', 'Planejar amanhã em 3 linhas', 'Limpar a mesa de trabalho', 'Organizar uma gaveta', 'Apagar 20 fotos ou arquivos inúteis', 'Preparar a roupa de amanhã', 'Doar uma coisa que não usa', '15 minutos de faxina rápida']],
};
const BASE_TRACKS = Object.keys(TRACKS);
const TRACK_KEYS = Object.keys(TRACKS);
/** Trilhas criadas pelo usuário entram junto das fixas. */
function syncTracks(s) {
  Object.keys(TRACKS).forEach((k) => { if (!BASE_TRACKS.includes(k)) delete TRACKS[k]; });
  (Array.isArray(s.myTracks) ? s.myTracks : []).forEach((t) => { if (t && t.id && Array.isArray(t.steps) && t.steps.length) TRACKS[t.id] = [`${t.emoji || '⭐'} ${t.name}`, t.steps]; });
  TRACK_KEYS.splice(0, TRACK_KEYS.length, ...Object.keys(TRACKS));
}
const REPS = 3; // vezes para subir de nível
function onePct() {
  const s = settings();
  syncTracks(s);
  const lv = Object.assign({}, s.pctLevels || {});
  const ds = days().filter((d) => d.one && d.one.done).sort((a, b) => a.date.localeCompare(b.date));
  const doneDays = ds.length;
  // nível de cada trilha = feitos na trilha / REPS
  const count = {}; ds.forEach((d) => { if (!d.one.mini) count[d.one.t] = (count[d.one.t] || 0) + 1; });
  const adj = s.pctAdj || {};
  TRACK_KEYS.forEach((k) => { lv[k] = Math.max(0, Math.min(TRACKS[k][1].length - 1, Math.floor((count[k] || 0) / REPS) + (adj[k] || 0))); });
  let streakN = 0, freezes = 0;
  {
    const set = new Set(ds.map((d) => d.date));
    let k = todayKey();
    if (!set.has(k)) k = addDays(k, -1);
    let lastMiss = -99, i = 0;
    while (i < 3650) {
      const pz = s.pause && s.pause.from && k >= s.pause.from && k <= s.pause.to;
      if (set.has(k)) { streakN++; }
      else if (pz) { /* pausa: não quebra a sequência */ }
      else if (i - lastMiss >= 7 && set.has(addDays(k, -1)) && streakN > 0) { freezes++; lastMiss = i; } // 1 folga por semana
      else break;
      k = addDays(k, -1); i++;
    }
  }
  const lastWeek = (() => { const mon = addDays(mondayOf(todayKey()), -7); const set = new Set(ds.map((d) => d.date)); return Array.from({ length: 7 }, (_, j) => addDays(mon, j)).filter((k) => set.has(k)).length; })();
  let best = 0; { let cur = 0, prev = null; ds.forEach((d) => { cur = prev && addDays(prev, 1) === d.date ? cur + 1 : 1; best = Math.max(best, cur); prev = d.date; }); }
  best = Math.max(best, streakN);
  return { lv, count, doneDays, streakN, freezes, lastWeek, best, mult: Math.pow(1.01, doneDays), first: ds[0] };
}
function todayOne(s, date) {
  syncTracks(s);
  const d = day(date);
  if (d.one && d.one.t && TRACKS[d.one.t]) return d.one;
  const focus = s.pctFocus && TRACKS[s.pctFocus] && (!s.pctFocusUntil || s.pctFocusUntil >= date) ? s.pctFocus : null;
  const t = focus || TRACK_KEYS[(Math.floor(C.fromDateKey(date) / 86400000)) % TRACK_KEYS.length];
  return { t, done: false };
}
function vsMeCard(s) {
  const t = todayKey();
  const map = new Map(days().map((d) => [d.date, d]));
  const win = (endOff) => Array.from({ length: 7 }, (_, i) => map.get(addDays(t, -endOff - i))).filter(Boolean);
  const now = win(0), then = win(28);
  if (now.length < 3 || then.length < 3) return '';
  const rows = [
    ['🌱 Dias de 1%', (ds) => ds.filter((d) => d.one && d.one.done).length, (v) => `${v}`, 1],
    ['💧 Água por dia', (ds) => avg(ds.map((d) => (d.water ? (d.water * s.cup) / 1000 : null))), (v) => `${num(v, 1)} L`, 1],
    ['😴 Sono', (ds) => avg(ds.map((d) => sleepHours(d.sleepStart, d.sleepEnd))), (v) => hm(v), 1],
    ['🙂 Humor', (ds) => avg(ds.map((d) => d.mood || null)), (v) => `${num(v)}/5`, 1],
    ['✅ Hábitos', (ds) => ds.reduce((a, d) => a + Object.keys(d.habits || {}).length, 0), (v) => `${v}`, 1],
  ].map(([n, f, fmt]) => { const a = f(now), b = f(then); return a == null || b == null ? null : { n, a, b, fmt, up: a > b + 0.01, down: a < b - 0.01 }; }).filter(Boolean);
  if (!rows.length) return '';
  const ups = rows.filter((r) => r.up).length;
  return `<section class="card lf-card" data-card="vsme"><h3>🪞 Você vs você de 4 semanas atrás</h3>
    ${rows.map((r) => `<div class="lf-vs"><span>${r.n}</span><small class="muted">${r.fmt(r.b)}</small><span>→</span><b class="${r.up ? 'lf-in' : r.down ? 'lf-out' : ''}">${r.fmt(r.a)} ${r.up ? '▲' : r.down ? '▼' : '='}</b></div>`).join('')}
    <p class="lf-small ${ups >= rows.length / 2 ? 'lf-in' : 'muted'}">${ups >= rows.length / 2 ? `Você melhorou em ${ups} de ${rows.length} pontos. É assim que se sobe: 1% de cada vez.` : 'Comparar com você mesmo é a única comparação que importa. Bora subir 1% esta semana.'}</p>
  </section>`;
}

const PLANT = [[0, '🌰', 'semente', 'sua'], [1, '🌱', 'broto', 'seu'], [3, '🌿', 'mudinha', 'sua'], [7, '🪴', 'planta', 'sua'], [21, '🌳', 'árvore', 'sua'], [66, '🌳✨', 'árvore forte', 'sua'], [180, '🏞️', 'floresta', 'sua']];
const plantOf = (n) => PLANT.filter(([k]) => n >= k).pop();
const rewardsOf = (s) => (Array.isArray(s.rewards) ? s.rewards : []).filter((r) => r && r.at > 0 && r.txt).sort((a, b) => a.at - b.at);
function ritualCard() {
  const wd = new Date().getDay();
  if (![0, 1, 6].includes(wd) || V.date !== todayKey()) return '';
  const mon = wd === 1 ? addDays(mondayOf(todayKey()), -7) : mondayOf(todayKey());
  const w = items().find((x) => x.id === 'w-' + mon) || {};
  if (w.ritualDone) return `<section class="card lf-card" data-card="ritual"><h3>☕ Ritual da semana feito ✓</h3><p class="muted lf-small">Nota ${w.rate || '—'}/10${w.worked ? ` · funcionou: ${esc(w.worked)}` : ''}${w.next1 ? ` · próxima semana: ${esc(w.next1)}` : ''}</p></section>`;
  return `<form class="card lf-card lf-ritual" data-card="ritual" data-lf-form="ritual" data-mon="${mon}">
    <h3>☕ Ritual da semana (2 minutos)</h3>
    <span class="lf-label">1. Que nota você dá para esta semana?</span>
    <div class="lf-rate">${Array.from({ length: 10 }, (_, i) => `<label><input type="radio" name="rate" value="${i + 1}"${w.rate === i + 1 ? ' checked' : ''}><span>${i + 1}</span></label>`).join('')}</div>
    <label><span class="lf-label">2. Uma coisa que funcionou</span><input class="input" name="worked" value="${esc(w.worked || '')}" maxlength="100" autocapitalize="sentences"></label>
    <label><span class="lf-label">3. Seu 1% para a próxima semana</span><input class="input" name="next1" value="${esc(w.next1 || '')}" placeholder="Ex.: dormir antes da meia-noite" maxlength="100" autocapitalize="sentences"></label>
    <button class="btn btn-primary" type="submit">Fechar a semana</button>
  </form>`;
}

function dayComplete(d, s) { return !!(d.one && d.one.done) && (d.water || 0) * s.cup >= s.waterGoal * (d.light ? 0.5 : 1) && !!d.mood && ((Array.isArray(d.wins) && d.wins.length) || (d.grat || []).some(Boolean)); }

function winsCard(d) {
  const wins = Array.isArray(d.wins) ? d.wins : [];
  const mon = mondayOf(todayKey());
  const weekN = days().filter((x) => x.date >= mon).reduce((a, x) => a + (Array.isArray(x.wins) ? x.wins.length : 0), 0);
  return `<section class="card lf-card" data-card="wins"><div class="lf-hrow"><h3>🏅 Pequenas vitórias</h3><span class="muted lf-small">${weekN} nesta semana</span></div>
    ${wins.length ? `<div class="lf-wins">${wins.map((w, i) => `<span>✨ ${esc(w)}<button type="button" data-lf="delwin" data-v="${i}" aria-label="Remover">×</button></span>`).join('')}</div>` : '<p class="muted lf-small">Anotar o que deu certo, por menor que seja, é o que mais mantém a motivação. Acordou no horário? Conta.</p>'}
    <form class="lf-row" data-lf-form="win"><input class="input" name="w" placeholder="Ex.: recusei o doce, terminei aquele e-mail" maxlength="80" autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm btn-primary" type="submit">+ Vitória</button></form>
    <div class="lf-ideas">${['Acordei no horário', 'Bebi água', 'Fui gentil com alguém', 'Resisti a uma tentação', 'Terminei algo que adiava'].filter((x) => !wins.includes(x)).slice(0, 3).map((x) => `<button type="button" class="chip" data-lf="winq" data-v="${esc(x)}">+ ${esc(x)}</button>`).join('')}</div>
  </section>`;
}

const TIPS = ['Deixe a garrafa d’água à vista: o que você vê, você faz.', 'Separe a roupa do treino na noite anterior. Menos decisões, mais ação.', 'Quando bater a preguiça, combine com você: só 2 minutos. Quase sempre você continua.', 'Celular fora do quarto melhora o sono já na primeira noite.', 'Anote o gasto na hora: depois você esquece e o controle vira chute.', 'Tome sol nos primeiros 30 minutos do dia: ajuda o relógio do corpo e o sono à noite.', 'Uma refeição com proteína e verdura por dia já muda muito.', 'Coloque o livro em cima do travesseiro. Ler 1 página antes de dormir vira hábito.', 'Responda “como foi seu dia” em uma frase. O diário não precisa ser longo.', 'Diga não para uma coisa hoje. Seu tempo é o recurso mais caro.', 'Faça a tarefa mais chata primeiro. O resto do dia fica leve.', 'Respire 4 segundos para dentro e 6 para fora quando estiver nervoso.', 'Caminhe enquanto fala ao telefone. Movimento escondido conta.', 'Guarde primeiro, gaste depois: separe o investimento no dia em que o salário cair.', 'Mande mensagem para alguém que você admira. Relações também precisam de 1%.', 'Arrume a cama ao levantar: a primeira vitória do dia em 1 minuto.', 'Troque o refrigerante por água com gás e limão por uma semana.', 'Desative as notificações que não são de pessoas.', 'Antes de comprar algo não planejado, espere 24 horas.', 'Durma e acorde no mesmo horário, inclusive no fim de semana.', 'Escreva 3 prioridades de amanhã antes de dormir.', 'Faça uma pausa de 5 minutos a cada hora sentado.', 'Agradeça alguém pelo nome hoje.', 'Coma devagar: pouse o garfo entre as garfadas.', 'Revise suas assinaturas uma vez por mês.', 'Comemore pequenas vitórias: o cérebro repete o que dá prazer.', 'Planeje o “quando e onde” do seu hábito. Intenção vaga não sai do papel.', 'Se falhar um dia, volte no seguinte. Nunca falhe duas vezes.', 'Deixe um copo d’água ao lado da cama para beber ao acordar.', 'Leia algo inspirador no lugar das redes nos primeiros 15 minutos do dia.'];
const BONUS = ['Tomar 10 minutos de sol', 'Comer uma fruta a mais', 'Mandar um áudio carinhoso para alguém', 'Beber um copo d’água agora', 'Fazer 10 polichinelos', 'Arrumar a mesa em 2 minutos', 'Ler 2 páginas de um livro', 'Sair para uma volta de 5 minutos', 'Escrever 1 coisa que aprendeu hoje', 'Ficar 10 minutos sem o celular', 'Alongar o pescoço e os ombros', 'Elogiar alguém por mensagem'];
const AVOID = ['Celular na cama', 'Doce', 'Reclamar', 'Redes sociais antes das 10h', 'Café depois das 16h', 'Delivery', 'Compras por impulso', 'Refrigerante'];
const PRAISE = ['Isso! Um degrau de cada vez.', 'Feito é melhor que perfeito.', 'Você está votando em quem quer ser.', 'Pequeno hoje, gigante em um ano.', 'Constância vence intensidade.', 'Mais um dia contando a seu favor.', 'O você de amanhã agradece.', 'É assim que se sobe: 1% por vez.'];
function celebrate() {
  try {
    const st0 = settings();
    if (st0.haptic !== false) { try { navigator.vibrate && navigator.vibrate(30); } catch {} }
    if (st0.sound) { try { const a = new (window.AudioContext || window.webkitAudioContext)(); [660, 880].forEach((f, i) => { const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = f; o.type = 'sine'; const t0 = a.currentTime + i * 0.12; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35); o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + 0.4); }); } catch {} }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div');
    box.className = 'lf-confetti';
    const cols = ['#30A46C', '#FFC53D', '#7C5CFF', '#E5484D', '#2F6FEB', '#F76B15'];
    box.innerHTML = Array.from({ length: 28 }, (_, i) => `<i style="left:${Math.round(Math.random() * 100)}%;background:${cols[i % cols.length]};animation-delay:${(Math.random() * 0.25).toFixed(2)}s;transform:rotate(${Math.round(Math.random() * 360)}deg)"></i>`).join('');
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 1800);
  } catch {}
}
const praise = () => PRAISE[Math.floor(Math.random() * PRAISE.length)];

const MILESTONES = { 10: '🔟 10 dias de 1%! Você já está 10% melhor.', 25: '🥉 25 dias de 1%! Isso já é um hábito começando.', 50: '🥈 50 dias de 1%! Você está 64% melhor que no dia 1.', 100: '🥇 100 dias de 1%! 2,7 vezes melhor. Lenda.', 200: '💎 200 dias de 1%!', 365: '👑 Um ano de 1%: 37 vezes melhor.' };
async function doOne(date, extra = {}) {
  const s = settings(); const st = onePct(); const cur = todayOne(s, date); const lvl = st.lv[cur.t];
  await patchDay(date, { one: Object.assign({ t: cur.t, done: true, lv: lvl, custom: cur.custom || null }, extra) });
  const after = onePct();
  const [tn, steps] = TRACKS[cur.t];
  const gotR = rewardsOf(s).find((r) => r.at === after.doneDays);
  const gotP = PLANT.find(([k]) => k === after.doneDays && k > 0);
  const undo = { label: 'Desfazer', fn: () => patchDay(date, { one: { t: cur.t, done: false, custom: cur.custom || null } }) };
  const msg = MILESTONES[after.doneDays] ? MILESTONES[after.doneDays]
    : gotR ? `🎁 ${after.doneDays} dias de 1%! Você ganhou: ${gotR.txt}. Aproveite, você mereceu.`
    : after.streakN > st.best && after.streakN >= 3 ? `🏆 Novo recorde: ${after.streakN} dias seguidos!`
    : gotP ? `${gotP[1]} ${gotP[3] === 'seu' ? 'Seu' : 'Sua'} ${gotP[2]} cresceu! ${after.doneDays} dias de 1%.`
    : after.lv[cur.t] > lvl ? `🆙 Subiu de nível em ${tn}! Próximo degrau: “${steps[after.lv[cur.t]]}”.`
    : `🌱 +1%! ${praise()} ${after.doneDays} dia${after.doneDays > 1 ? 's' : ''} de 1%.`;
  H.toast(msg, undo);
  celebrate();
}
let helloShown = false;
function maybeHello() {
  if (helloShown) return;
  const h = new Date().getHours();
  if (h < 5 || h >= 13) return;
  const key = 'ct-1pct-hello:' + todayKey();
  try { if (localStorage.getItem(key)) return; } catch {}
  const s = settings();
  if (s.hello === false) return;
  const one = todayOne(s, todayKey());
  if (one.done) return;
  helloShown = true;
  try { localStorage.setItem(key, '1'); } catch {}
  const st = onePct();
  const [tn, steps] = TRACKS[one.t];
  const act = one.custom || steps[st.lv[one.t]];
  const pl = plantOf(st.doneDays);
  const plan = day(todayKey()).plan1;
  document.body.insertAdjacentHTML('beforeend', `<dialog id="lfHello" class="dialog lf-hello"><div class="lf-hello-in"><span class="lf-plant">${pl[1]}</span><p class="muted">Bom dia! ${st.streakN ? `${st.streakN} dia${st.streakN > 1 ? 's' : ''} seguidos. ` : ''}Seu 1% de hoje (${tn}):</p><h2>${esc(act)}</h2>${plan ? `<p class="lf-small">📍 Você planejou: <b>${esc(plan)}</b></p>` : ''}<div class="lf-row lf-center"><button type="button" class="btn btn-primary" data-hello="done">Feito agora ✓</button><button type="button" class="btn" data-hello="later">Faço mais tarde</button></div><button type="button" class="btn btn-sm btn-ghost" data-hello="off">Não mostrar mais este aviso</button></div></dialog>`);
  const dlg = document.getElementById('lfHello');
  dlg.addEventListener('click', async (e) => { const b = e.target.closest('[data-hello]'); if (!b) return; dlg.close(); dlg.remove(); if (b.dataset.hello === 'done') await doOne(todayKey()); if (b.dataset.hello === 'off') { await saveSettings({ hello: false }); H.toast('Ok, o aviso de bom dia foi desligado.'); } });
  dlg.showModal();
}

function onePctCard(s, d) {
  const st = onePct();
  const one = todayOne(s, V.date);
  const [tname, steps] = TRACKS[one.t];
  const lvl = one.done && one.lv != null ? one.lv : st.lv[one.t];
  const action = one.custom || steps[Math.min(lvl, steps.length - 1)];
  const inLevel = (st.count[one.t] || 0) % REPS;
  const pct = Math.round((st.mult - 1) * 100);
  const pl = plantOf(st.doneDays);
  const nextPl = PLANT.find(([k]) => k > st.doneDays);
  const thirsty = !one.done && V.date === todayKey() && new Date().getHours() >= 18;
  const rw = rewardsOf(s).find((r) => r.at > st.doneDays);
  const isMon = [1, 2].includes(new Date().getDay());
  return `<section class="card lf-card lf-one${one.done ? ' is-done' : ''}" data-card="1pct">
    <div class="lf-one-head"><span class="lf-plant${thirsty ? ' is-thirsty' : ''}" title="Sua planta 1%: ${pl[2]}">${pl[1]}</span><div><h3>Seu 1% de hoje</h3><span class="muted lf-small">${tname} · nível ${lvl + 1} · ${thirsty ? `${pl[3]} ${pl[2]} está com sede 💧` : `${pl[3]} ${pl[2]}${nextPl ? ` vira ${nextPl[2]} em ${nextPl[0] - st.doneDays} dia${nextPl[0] - st.doneDays > 1 ? 's' : ''}` : ''}`}</span></div></div>
    <p class="lf-one-act">${esc(action)}</p>
    ${V.date === todayKey() && new Date().getHours() < 14 && (() => { const y = day(addDays(todayKey(), -1)); return !(y.one && y.one.done); })() ? `<button type="button" class="btn btn-sm btn-ghost lf-lightbtn" data-lf="yesterday">↩️ Fez o 1% ontem e esqueceu de marcar?</button>` : ''}
    ${d.plan1 && !one.done ? `<p class="lf-small">📍 Você planejou: <b>${esc(d.plan1)}</b></p>` : ''}
    <div class="lf-row">${one.done ? `<span class="lf-in"><b>✓ Feito${one.mini ? ' (versão mini)' : ''}!</b> Amanhã tem mais um degrau.</span><button type="button" class="btn btn-sm btn-ghost" data-lf="oneundo">Desfazer</button>` : `<button type="button" class="btn btn-primary" data-lf="onedone">Feito ✓</button><button type="button" class="btn btn-sm btn-ghost" data-lf="oneswap">Trocar de área</button>`}</div>
    ${!one.done && V.date === todayKey() && new Date().getHours() >= 20 ? `<div class="lf-bonus lf-mini"><span>🌙 Sem tempo ou sem energia? Faça a <b>versão mini</b>: ${esc(lvl > 0 ? steps[lvl - 1] : 'só 1 minuto de ' + action.toLowerCase())}</span><button type="button" class="btn btn-sm btn-primary" data-lf="onemini">Fiz a mini</button></div>` : ''}
    <div class="lf-one-prog"><span>${'●'.repeat(inLevel)}${'○'.repeat(REPS - inLevel)}</span><small class="muted">${REPS - inLevel === REPS && (st.count[one.t] || 0) > 0 && !one.done ? 'nível novo!' : `faltam ${REPS - inLevel} para o próximo nível`}</small></div>
    <div class="lf-one-week">${Array.from({ length: 7 }, (_, i) => { const k = addDays(todayKey(), i - 6); const x = day(k); const ok = x.one && x.one.done; return `<span class="${ok ? 'on' : ''}${k === todayKey() ? ' is-today' : ''}"><i>${ok ? '✓' : ''}</i><small>${C.fromDateKey(k).toLocaleDateString('pt-BR', { weekday: 'narrow' })}</small></span>`; }).join('')}</div>
    <div class="lf-one-stats"><div><b>${st.doneDays}</b><small>dias de 1%</small></div><div><b>${st.streakN}🔥</b><small>${st.best > st.streakN ? `recorde ${st.best} · ` : st.streakN >= 3 ? 'recorde! · ' : ''}em sequência${st.freezes ? ` · ${st.freezes} folga${st.freezes > 1 ? 's' : ''} 🧊` : ''}</small></div><div><b>+${pct}%</b><small>melhor que no dia 1</small></div></div>
    ${rw ? `<p class="lf-small">🎁 ${rw.at - st.doneDays > 1 ? 'Faltam' : 'Falta'} <b>${rw.at - st.doneDays}</b> dia${rw.at - st.doneDays > 1 ? 's' : ''} de 1% para o seu prêmio: <b>${esc(rw.txt)}</b></p>` : `<button type="button" class="btn btn-sm btn-ghost" data-lf="tab" data-v="jornada">🎁 Defina um prêmio para quando chegar a 7 dias</button>`}
    ${one.done && !one.feel ? `<div class="lf-feel"><span class="lf-small">Como foi?</span>${[['facil', '😌 Fácil'], ['ok', '🙂 Ok'], ['dificil', '😓 Difícil']].map(([k, n]) => `<button type="button" class="lf-chip" data-lf="feel" data-v="${k}">${n}</button>`).join('')}</div>` : ''}
    ${one.done ? (() => { const bi = Math.floor(C.fromDateKey(V.date) / 86400000 + (V.bonusN || 0)) % BONUS.length; return d.bonus ? `<p class="lf-small lf-in">⭐ Bônus feito: ${esc(d.bonus)}</p>` : `<div class="lf-bonus"><span>⭐ Bônus opcional: <b>${esc(BONUS[bi])}</b></span><span class="lf-row"><button type="button" class="btn btn-sm" data-lf="bonus" data-v="${esc(BONUS[bi])}">Feito</button><button type="button" class="btn btn-sm btn-ghost" data-lf="bonusnext" aria-label="Outro bônus">↻</button></span></div>`; })() : ''}
    ${(() => { const av = d.avoid; if (!av) return ''; return `<div class="lf-bonus"><span>🚫 Hoje sem: <b>${esc(av.t)}</b>${av.ok === true ? ' <span class="lf-in">✓ consegui</span>' : av.ok === false ? ' <span class="muted">· amanhã tem outra chance</span>' : ''}</span>${av.ok == null ? `<span class="lf-row"><button type="button" class="btn btn-sm" data-lf="avoidok" data-v="1">Consegui</button><button type="button" class="btn btn-sm btn-ghost" data-lf="avoidok" data-v="0">Não deu</button></span>` : ''}</div>`; })()}
    ${(one.done || new Date().getHours() >= 17) && V.date === todayKey() ? (() => { const tm = day(addDays(todayKey(), 1)); return tm.plan1 ? `<p class="lf-small">🗓️ Amanhã: ${tm.one && tm.one.t ? TRACKS[tm.one.t][0] + ' · ' : ''}<b>${esc(tm.plan1)}</b> <button type="button" class="btn btn-sm btn-ghost" data-lf="unplan">mudar</button></p>` : `<form class="lf-plan1" data-lf-form="plan1"><span class="lf-label">🗓️ Planeje o 1% de amanhã: quando e onde?</span><div class="lf-row"><select class="input lf-bcat" name="t">${TRACK_KEYS.map((k) => `<option value="${k}"${k === todayOne(s, addDays(todayKey(), 1)).t ? ' selected' : ''}>${TRACKS[k][0]}</option>`).join('')}</select><input class="input" name="plan" placeholder="Ex.: às 7h, logo depois do café" maxlength="80" autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm" type="submit">Ok</button></div><small class="muted">Quem decide quando e onde vai fazer tem muito mais chance de fazer.</small></form>`; })() : ''}
    ${V.date === todayKey() ? (d.light ? `<div class="lf-light">🫶 <span><b>Dia leve ativado.</b> Metas pela metade e a versão mais fácil do 1% já vale. Cuidar de si também é evoluir.</span><button type="button" class="btn btn-sm btn-ghost" data-lf="light" data-v="0">Desativar</button></div>` : '') : ''}
    ${V.date === todayKey() ? `<details class="lf-more"><summary>⋯ Mais opções</summary>${one.done ? '' : `<div class="lf-row"><button type="button" class="btn btn-sm btn-ghost" data-lf="oneadj" data-v="-1" ${lvl === 0 ? 'disabled' : ''}>😅 Mais fácil</button><button type="button" class="btn btn-sm btn-ghost" data-lf="oneadj" data-v="1">😎 Fácil demais</button><button type="button" class="btn btn-sm btn-ghost" data-lf="onecustom">✏️ Meu próprio 1%</button></div>`}${d.avoid ? '' : `<span class="lf-small">🚫 Uma coisa a menos hoje:</span><div class="lf-chips">${AVOID.map((x) => `<button type="button" class="lf-chip" data-lf="avoid" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>`}${d.light ? '' : `<button type="button" class="btn btn-sm btn-ghost" data-lf="light" data-v="1">😮‍💨 Dia difícil? Ativar dia leve</button>`}</details>` : ''}
    ${isMon && st.lastWeek ? `<p class="muted lf-small">Semana passada: ${st.lastWeek} de 7 dias de 1%. ${st.lastWeek >= 5 ? 'Semana forte!' : 'Esta semana dá para subir.'}</p>` : ''}
  </section>`;
}
function sinceStart() {
  const s = settings();
  const all = days().sort((a, b) => a.date.localeCompare(b.date));
  if (all.length < 10) return '';
  const first = all.slice(0, 7), last = all.slice(-7);
  const spanDays = Math.round((C.fromDateKey(all[all.length - 1].date) - C.fromDateKey(all[0].date)) / 86400000);
  if (spanDays < 14) return '';
  const m = [
    ['💧 Água/dia', (ds) => avg(ds.map((d) => (d.water ? (d.water * s.cup) / 1000 : null))), (v) => `${num(v, 1)} L`],
    ['😴 Sono', (ds) => avg(ds.map((d) => sleepHours(d.sleepStart, d.sleepEnd))), (v) => hm(v)],
    ['🙂 Humor', (ds) => avg(ds.map((d) => d.mood || null)), (v) => `${num(v)}/5`],
    ['🌱 1% na semana', (ds) => ds.filter((d) => d.one && d.one.done).length, (v) => `${v}/7`],
    ['🏅 Vitórias', (ds) => ds.reduce((a, d) => a + (Array.isArray(d.wins) ? d.wins.length : 0), 0), (v) => `${v}`],
    ['⚖️ Peso', (ds) => avg(ds.map((d) => d.weight || null)), (v) => `${num(v)} kg`],
  ].map(([n, f, fmt]) => [n, f(first), f(last), fmt]).filter(([, a, b]) => a != null && b != null && (a || b));
  if (!m.length) return '';
  return `<div class="lf-since"><span class="lf-label">🏁 Desde o começo (${C.fromDateKey(all[0].date).toLocaleDateString('pt-BR')} → hoje, ${spanDays} dias)</span>${m.map(([n, a, b, fmt]) => `<div class="lf-vs"><span>${n}</span><small class="muted">${fmt(a)}</small><span>→</span><b class="${b > a ? (n.includes('Peso') ? '' : 'lf-in') : ''}">${fmt(b)}</b></div>`).join('')}</div>`;
}

const REFLECT = ['O que ficou mais fácil nesta semana do que era antes?', 'Qual pequena mudança teve o maior efeito em você?', 'O que te atrapalhou e como deixar isso mais difícil de acontecer?', 'Em que momento do dia o seu 1% funciona melhor?', 'Do que você se orgulha nesta semana?', 'O que você faria se não tivesse medo de falhar?', 'Que hábito o você de daqui a um ano vai agradecer?', 'Qual foi a desculpa que mais apareceu e o que tem por trás dela?'];
function reflectCard() {
  const mon = mondayOf(todayKey());
  const q = REFLECT[Math.floor(C.fromDateKey(mon) / 86400000 / 7) % REFLECT.length];
  const w = items().find((x) => x.id === 'w-' + mon) || {};
  return `<div class="lf-reflect"><span class="lf-label">🤔 Pergunta da semana</span><b>${esc(q)}</b><textarea class="input" id="lfReflect" data-lf-week="reflect" rows="2" placeholder="Responda em uma ou duas frases" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(w.reflect || '')}</textarea></div>`;
}

function oneHistory() {
  const ds = days().filter((d) => d.one && d.one.done).sort((a, b) => b.date.localeCompare(a.date)).slice(0, V.histAll ? 1000 : 14);
  const total = days().filter((d) => d.one && d.one.done).length;
  if (!ds.length) return '';
  return `<details class="lf-hist"${V.histAll ? ' open' : ''}><summary class="lf-label">📜 Seus últimos 1% (${ds.length})</summary>${ds.map((d) => { const tr = TRACKS[d.one.t]; const act = d.one.custom || (tr ? tr[1][Math.min(d.one.lv || 0, tr[1].length - 1)] : ''); return `<div class="lf-upc"><span class="lf-upc-d">${C.fromDateKey(d.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span><span>${tr ? tr[0].split(' ')[0] : '⭐'} ${esc(act)}${d.one.mini ? ' <small class="muted">(mini)</small>' : ''}${d.one.feel === 'facil' ? ' 😌' : d.one.feel === 'dificil' ? ' 😓' : ''}</span></div>`; }).join('')}${total > 14 ? `<button type="button" class="btn btn-sm btn-ghost" data-lf="histall">${V.histAll ? 'Mostrar só os últimos 14' : `Ver todos os ${total}`}</button>` : ''}</details>`;
}

const oneDays = () => days().filter((d) => d.one && d.one.done).sort((a, b) => a.date.localeCompare(b.date));

function last30() {
  const ds = oneDays();
  if (!ds.length) return '';
  const t = todayKey();
  const span = Math.min(30, Math.round((C.fromDateKey(t) - C.fromDateKey(ds[0].date)) / 86400000) + 1);
  const n = ds.filter((d) => d.date > addDays(t, -30)).length;
  return `<p class="lf-small">📊 Nos últimos ${span} dia${span > 1 ? 's' : ''}: <b>${n}</b> com 1% feito (<b>${Math.round((n / span) * 100)}%</b>).</p>`;
}

const WD = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
function weekdayOne() {
  const ds = oneDays();
  if (ds.length < 14) return '';
  const first = ds[0].date;
  const tot = [0, 0, 0, 0, 0, 0, 0], ok = tot.slice();
  const done = new Set(ds.map((d) => d.date));
  for (let k = first; k < todayKey(); k = addDays(k, 1)) { const w = C.fromDateKey(k).getDay(); tot[w]++; if (done.has(k)) ok[w]++; }
  const r = tot.map((n, i) => [i, n ? ok[i] / n : null]).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
  const best = r[0], worst = r[r.length - 1];
  if (!worst || best[1] === worst[1]) return '';
  return `<p class="lf-small">📅 Dia mais forte: <b>${WD[best[0]]}</b> (${Math.round(best[1] * 100)}%). Pede mais atenção: <b>${WD[worst[0]]}</b> (${Math.round(worst[1] * 100)}%).</p>`;
}

function forecast() {
  const ds = oneDays();
  const t = todayKey();
  const rate = ds.filter((d) => d.date > addDays(t, -14)).length / 14;
  const next = [7, 30, 66, 100, 365].find((k) => k > ds.length);
  if (!next || rate < 0.2 || ds.length < 3) return '';
  const when = addDays(t, Math.ceil((next - ds.length) / Math.min(1, rate)));
  return `<p class="lf-small">🔭 No ritmo das últimas 2 semanas, você chega a <b>${next} dias de 1%</b> por volta de <b>${C.fromDateKey(when).toLocaleDateString('pt-BR')}</b>.</p>`;
}

function feelMix() {
  const l = oneDays().filter((d) => d.one.feel).slice(-30);
  if (l.length < 5) return '';
  return `<p class="lf-small">🎚️ Nos últimos ${l.length} passos avaliados: ${[['facil', '😌 fácil'], ['ok', '🙂 ok'], ['dificil', '😓 difícil']].map(([k, n]) => `${n} <b>${l.filter((d) => d.one.feel === k).length}</b>`).join(' · ')}.</p>`;
}

function comebacks() {
  const ds = oneDays();
  let n = 0;
  for (let i = 1; i < ds.length; i++) if (addDays(ds[i - 1].date, 1) < ds[i].date) n++;
  return n ? `<p class="lf-small">💪 Você já voltou <b>${n} vez${n > 1 ? 'es' : ''}</b> depois de parar. Voltar também conta.</p>` : '';
}

function monthVs() {
  const t = todayKey();
  const ds = oneDays();
  const day_ = Number(t.slice(8));
  const prev = ds.filter((d) => monthOf(d.date) === addMonths(monthOf(t), -1) && Number(d.date.slice(8)) <= day_).length;
  const cur = ds.filter((d) => monthOf(d.date) === monthOf(t)).length;
  return prev ? `<p class="lf-small">🗓️ Este mês: <b>${cur}</b> dia${cur === 1 ? '' : 's'} de 1% · mesmo período do mês passado: <b>${prev}</b> ${cur > prev ? '<span class="lf-in">▲</span>' : cur < prev ? '<span class="lf-out">▼</span>' : '='}</p>` : '';
}

function bestRun(id) {
  const l = days().filter((d) => (d.habits || {})[id]).map((d) => d.date).sort();
  let best = 0, run = 0;
  l.forEach((k, i) => { run = i && addDays(l[i - 1], 1) === k ? run + 1 : 1; if (run > best) best = run; });
  return best;
}

function habitDay(id) {
  const c = [0, 0, 0, 0, 0, 0, 0];
  const l = days().filter((d) => (d.habits || {})[id] && d.date > addDays(todayKey(), -84));
  if (l.length < 10) return '';
  l.forEach((d) => c[C.fromDateKey(d.date).getDay()]++);
  const hi = Math.max(...c);
  return c.filter((n) => n === hi).length === 1 ? `<p class="muted lf-small">📅 Você mais cumpre na ${['de domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'de sábado'][c.indexOf(hi)]}.</p>`.replace('na de ', 'no ') : '';
}

function winsWall() {
  const ym = monthOf(todayKey());
  const all = [];
  days().filter((d) => d.date.startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date)).forEach((d) => { (Array.isArray(d.wins) ? d.wins : []).forEach((w) => all.push([d.date, w])); if (d.win) all.push([d.date, d.win]); if (d.bonus) all.push([d.date, '⭐ ' + d.bonus]); });
  if (!all.length) return '';
  return `<div class="lf-wall"><span class="lf-label">🏅 Mural de vitórias de ${esc(monthLabel(ym).split(' ')[0])} · ${all.length}</span><div class="lf-wins">${all.slice(0, 40).map(([k, w]) => `<span title="${C.fromDateKey(k).toLocaleDateString('pt-BR')}">✨ ${esc(w)}</span>`).join('')}</div></div>`;
}

function oneCalendar() {
  const t = todayKey();
  const weeks = 18;
  const start = addDays(mondayOf(t), -7 * (weeks - 1));
  const map = new Map(days().map((d) => [d.date, d]));
  let cols = '';
  for (let w = 0; w < weeks; w++) {
    let cells = '';
    for (let i = 0; i < 7; i++) {
      const k = addDays(start, w * 7 + i);
      const d = map.get(k) || {};
      const lv = k > t ? 'f' : d.one && d.one.done ? (d.bonus || (d.avoid && d.avoid.ok) ? '3' : '2') : '0';
      cells += `<i class="c${lv}${k === t ? ' t' : ''}" title="${C.fromDateKey(k).toLocaleDateString('pt-BR')}${d.one && d.one.done ? ' · 1% feito' : ''}${d.bonus ? ' + bônus' : ''}"></i>`;
    }
    cols += `<div>${cells}</div>`;
  }
  return `<div class="lf-heat-wrap"><span class="lf-label">Últimas 18 semanas</span><div class="lf-heat">${cols}</div><div class="lf-legend"><span><i class="lf-hl c0"></i>sem 1%</span><span><i class="lf-hl c2"></i>1% feito</span><span><i class="lf-hl c3"></i>1% + bônus</span></div></div>`;
}

const jDone = () => days().filter((d) => d.one && d.one.done).sort((a, b) => a.date.localeCompare(b.date));
const jRow = (a, b) => `<div class="lf-bigrow"><span>${a}</span><b>${b}</b></div>`;
const jBox = (t, body) => `<div class="lf-jbox"><h3>${t}</h3>${body}</div>`;
const jdate = (k) => C.fromDateKey(k).toLocaleDateString('pt-BR');
const trackName = (k) => (TRACKS[k] ? TRACKS[k][0] : k);
function lastPerTrack() {
  const l = jDone();
  if (l.length < 3) return '';
  const last = {};
  l.forEach((d) => (last[d.one.t] = d.date));
  const rows = Object.entries(last).filter(([k]) => TRACKS[k]).sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => { const n = Math.round((C.fromDateKey(todayKey()) - C.fromDateKey(v)) / 864e5); return jRow(esc(trackName(k)), n === 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`); });
  return jBox('🕰️ Última vez em cada área', rows.join(''));
}
function miniShare() {
  const l = jDone();
  const m = l.filter((d) => d.one.mini).length;
  return l.length >= 5 && m ? jBox('🐣 Versões mini', `<p class="lf-small"><b>${m} de ${l.length}</b> dias foram na versão mini. Contam do mesmo jeito: você apareceu.</p>`) : '';
}
function perMonth() {
  const m = new Map();
  jDone().forEach((d) => m.set(monthOf(d.date), (m.get(monthOf(d.date)) || 0) + 1));
  if (m.size < 2) return '';
  return jBox('📆 Dias de 1% por mês', [...m.entries()].slice(-6).map(([k, n]) => `<div class="lf-catrow"><span>${k.slice(5)}/${k.slice(2, 4)}</span><div class="lf-bar is-green"><i style="width:${Math.round((n / 31) * 100)}%"></i></div><b>${n}</b></div>`).join(''));
}
function marksHit() {
  const l = jDone();
  const rows = [1, 7, 30, 66, 100, 365].filter((n) => l.length >= n).map((n) => jRow(n === 1 ? 'Primeiro dia' : `${n}º dia`, jdate(l[n - 1].date)));
  return rows.length > 1 ? jBox('🏁 Quando você chegou', rows.join('')) : '';
}
function perWeek() {
  const l = jDone();
  if (!l.length) return '';
  const span = Math.round((C.fromDateKey(todayKey()) - C.fromDateKey(l[0].date)) / 864e5) + 1;
  return span >= 14 ? jBox('📏 Ritmo desde o começo', `<p class="lf-small">Média de <b>${num((l.length / span) * 7)} dias por semana</b> desde ${jdate(l[0].date)}.</p>`) : '';
}
function myActions() {
  const m = new Map();
  jDone().filter((d) => d.one.custom).forEach((d) => { const k = d.one.custom.toLowerCase(); const x = m.get(k) || { t: d.one.custom, n: 0 }; x.n += 1; m.set(k, x); });
  const top = [...m.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  return top.length ? jBox('✏️ Ações que você mesmo escreveu', top.map((x) => jRow(esc(x.t), `${x.n}x`)).join('')) : '';
}
function avoided() {
  const l = days().filter((d) => d.avoid && d.avoid.ok && d.avoid.t).sort((a, b) => b.date.localeCompare(a.date));
  return l.length ? jBox(`🛡️ O que você evitou (${l.length})`, l.slice(0, 5).map((d) => jRow(esc(d.avoid.t), jdate(d.date))).join('')) : '';
}
function bonuses() {
  const l = days().filter((d) => d.bonus).sort((a, b) => b.date.localeCompare(a.date));
  return l.length ? jBox(`⭐ Bônus que você fez (${l.length})`, l.slice(0, 5).map((d) => jRow(esc(typeof d.bonus === 'string' ? d.bonus : 'Bônus'), jdate(d.date))).join('')) : '';
}
function copyMonthBtn() {
  return jDone().some((d) => monthOf(d.date) === monthOf(todayKey())) ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="copyone">📋 Copiar o 1% deste mês</button>' : '';
}
function atRisk() {
  const y = day(addDays(todayKey(), -1)), t = day(todayKey());
  return y.one && y.one.done && !(t.one && t.one.done) ? '<p class="lf-small lf-light">🔥 Ontem você fez o seu 1%. Falta o de hoje para continuar.</p>' : '';
}
/** Junta leituras extras em um bloco que começa fechado e lembra se você abriu. */
function fold(key, title, parts) {
  const html = parts.filter(Boolean).join('');
  if (!html) return '';
  let on = false;
  try { on = localStorage.getItem('ct-fold-' + key) === '1'; } catch {}
  return `<details class="card lf-card lf-fold" data-fold="${key}"${on ? ' open' : ''}><summary><b>${title}</b></summary>${html}</details>`;
}
const PROC_WHY = {
  big: ['É grande demais', 'Não faça tudo: faça só o primeiro pedaço. Se ainda pesar, corte o passo pela metade.'],
  where: ['Não sei por onde começar', 'O primeiro passo é escrever três coisas que precisam acontecer e escolher a mais fácil.'],
  boring: ['É chato', 'Combine com algo bom: uma música, um café, e um prêmio quando o cronômetro acabar.'],
  fear: ['Medo de ficar ruim', 'Faça uma versão ruim de propósito. Rascunho dá para consertar, página em branco não.'],
  tired: ['Estou sem energia', 'Só 2 minutos. Se depois quiser parar, pode parar: você já começou.'],
};
const procs = () => items().filter((x) => x.type === 'proc');

const PROC_PULL = { cel: '📱 Celular e redes', tired: '😴 Cansaço', anx: '😬 Ansiedade', perf: '🎯 Querer perfeito', other: '🔀 Outra tarefa' };
const PROC_BELIEF = [['Eu sou preguiçoso', 'Estou evitando uma tarefa específica. Isso é um comportamento, não quem eu sou.'], ['Não tenho disciplina', 'Disciplina se monta com passo pequeno e ambiente preparado.'], ['Preciso estar com vontade', 'Posso começar sem vontade. Só preciso de um motivo e de um primeiro passo.'], ['Tem que sair perfeito', 'A primeira versão só precisa existir.']];
const PROC_ENV = ['📵 Celular em outro cômodo ou no modo foco', '🧹 Na tela e na mesa só o que a tarefa pede', '💧 Água e material à mão'];

/** O que ajuda a começar agora: sono da noite e o que mais costuma puxar você. */
function procNow(all) {
  const d = day(todayKey()), h = sleepHours(d.sleepStart, d.sleepEnd);
  const c = {};
  all.forEach((x) => (x.stuck || []).forEach((k) => (c[k] = (c[k] || 0) + 1)));
  const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  const lines = [];
  if (h != null && h < 6.5) lines.push(`😴 Você dormiu <b>${hm(h)}</b>. Hoje é normal pesar mais: use o passo de 2 minutos.`);
  if (top) lines.push(`Quando trava, o que mais aparece é <b>${PROC_PULL[top[0]]}</b>. Prepare um plano para isso antes de começar.`);
  return lines.map((l) => `<p class="lf-small lf-light"><span>${l}</span></p>`).join('');
}

function procPrep(x) {
  const f = (k, label, ph) => `<label class="lf-small">${label}<input class="input" id="lfPr-${k}-${x.id}" data-lf-pr="${k}" data-v="${x.id}" value="${esc(x[k] || '')}" placeholder="${ph}" maxlength="120"></label>`;
  return `<details class="lf-prep" data-prep="${x.id}"${V.prep === x.id ? ' open' : ''}><summary class="lf-small"><b>🧠 Preparar (1 minuto)</b></summary>
    ${f('motive', 'Por que isso importa para você?', 'Ex.: tirar um peso da cabeça')}
    ${f('plan', 'Se algo me puxar, então eu…', 'Ex.: viro o celular e volto ao passo')}
    ${f('reward', 'Depois de começar, eu ganho…', 'Ex.: um café, uma música')}
    <p class="lf-small">Antes do play:</p>
    ${PROC_ENV.map((e) => `<label class="lf-small lf-envck"><input type="checkbox"> ${e}</label>`).join('')}
  </details>`;
}

function procStudy() {
  const pillars = [['Entender o adiamento', 'Adiar alivia o desconforto na hora. A aba pede o motivo do travamento e um passo pequeno.'], ['Sono', 'Noite ruim tira foco. Se você registrou pouco sono, o app sugere encurtar o começo.'], ['O que você diz de si', '“Sou preguiçoso” sustenta o ciclo. Troque pela frase abaixo.'], ['Motivo', 'Escreva por que aquilo importa; ele aparece no cronômetro.'], ['Ambiente e gatilho', 'Prepare o entorno e um plano “se…, então…”.'], ['Sem culpa', 'Travou? Registre o que puxou e diminua o passo.']];
  return `<details class="card lf-card lf-fold" data-fold="prstudy"><summary><b>📖 Estudo de caso: a base desta aba</b></summary>
    <p class="muted lf-small">Inspirada nos pilares que Eslen Delanogare divulga publicamente (Reservatório de Dopamina). Não é o curso dele nem tem vínculo com ele.</p>
    ${pillars.map(([t, b], i) => `<p class="lf-small"><b>${i + 1}. ${t}.</b> ${b}</p>`).join('')}
    <p class="lf-small"><b>Sobre a dopamina:</b> ela está mais ligada a querer e ir atrás do que ao prazer. Não é um tanque que você esvazia ou enche, e “detox de dopamina” não tem comprovação.</p>
    ${PROC_BELIEF.map(([a, b]) => `<p class="lf-small"><s>${a}</s><br>➜ ${b}</p>`).join('')}
  </details>`;
}
/** Tarefas do trabalho que estão paradas: atrasadas primeiro, depois as mais antigas. */
function procFromWork() {
  const have = new Set(procs().filter((x) => !x.doneAt).map((x) => x.taskId));
  const l = (Sync.tasks || []).filter((t) => !t.deletedAt && t.status !== 'done' && t.status !== 'waiting' && !have.has(t.id))
    .map((t) => ({ t, late: t.dueDate && t.dueDate < todayKey() }))
    .filter((x) => x.late || (Date.now() - new Date(x.t.createdAt)) / 864e5 >= 7)
    .sort((a, b) => Number(b.late) - Number(a.late) || String(a.t.createdAt).localeCompare(String(b.t.createdAt))).slice(0, 5);
  if (!l.length) return '';
  return `<details class="card lf-card lf-fold" data-fold="prwork"><summary><b>💼 Paradas no trabalho (${l.length})</b></summary>${l.map(({ t, late }) => `<div class="lf-bigrow"><span>${esc(t.title)}<small class="muted">${late ? 'atrasada' : 'aberta há mais de uma semana'}</small></span><button type="button" class="btn btn-sm" data-lf="prwork" data-v="${esc(t.id)}">+ Destravar</button></div>`).join('')}</details>`;
}
function procWeek(all) {
  const by = {};
  all.forEach((x) => (x.log || []).forEach((l) => (by[l.d] = (by[l.d] || 0) + l.m)));
  const ks = Array.from({ length: 7 }, (_, i) => addDays(todayKey(), i - 6));
  const hi = Math.max(0, ...ks.map((k) => by[k] || 0));
  if (!hi) return '';
  let seq = 0;
  for (let k = by[todayKey()] ? todayKey() : addDays(todayKey(), -1); by[k]; k = addDays(k, -1)) seq++;
  return `<section class="card lf-card"><h3>⏱️ Seu foco nos últimos 7 dias</h3>${seq > 1 ? `<p class="lf-small">🔥 <b>${seq} dias seguidos</b> começando alguma coisa.</p>` : ''}${ks.map((k) => `<div class="lf-catrow"><span>${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][C.fromDateKey(k).getDay()]}</span><div class="lf-bar is-green"><i style="width:${Math.round(((by[k] || 0) / hi) * 100)}%"></i></div><b>${by[k] || 0}m</b></div>`).join('')}</section>`;
}
/** Sapo fervendo: o que piorou aos poucos, comparando 14 dias com os 14 anteriores. */
function drift() {
  const t = todayKey();
  const win = (from, to) => days().filter((x) => x.date > addDays(t, -from) && x.date <= addDays(t, -to));
  const a = win(14, 0), b = win(28, 14), out = [];
  const check = (label, pick, fmt) => {
    const x = a.map(pick).filter(Boolean), y = b.map(pick).filter(Boolean);
    if (x.length < 4 || y.length < 4) return;
    const m = avg(x), n = avg(y);
    if (m < n * 0.9) out.push(`${label}: de ${fmt(n)} para <b>${fmt(m)}</b>`);
  };
  check('😴 Sono', (d) => sleepHours(d.sleepStart, d.sleepEnd), hm);
  check('💧 Água', (d) => ((d.water || 0) * settings().cup) / 1000, (v) => `${num(v)} L`);
  check('🏃 Movimento', (d) => d.exMin, (v) => `${num(v, 0)} min`);
  check('📖 Leitura', (d) => d.readPages, (v) => `${num(v, 0)} págs`);
  const c = a.filter((d) => d.one && d.one.done).length, p = b.filter((d) => d.one && d.one.done).length;
  if (p >= 4 && c <= p - 3) out.push(`🌱 Dias de 1%: de ${p} para <b>${c}</b>`);
  const spent = (from, to) => txs().filter((x) => x.kind !== 'in' && x.cat !== 'Investimento' && x.date > addDays(t, -from) && x.date <= addDays(t, -to));
  const s1 = spent(14, 0), s0 = spent(28, 14);
  if (s1.length >= 3 && s0.length >= 3) {
    const m = s1.reduce((z, x) => z + x.amount, 0), n = s0.reduce((z, x) => z + x.amount, 0);
    if (m > n * 1.2) out.push(`💸 Gastos: de ${brl(n)} para <b>${brl(m)}</b>`);
  }
  return out;
}
function motivation() {
  const parts = [];
  const cooling = drift();
  if (cooling.length) parts.push(`<div class="lf-drift"><p class="lf-small"><b>🐸 Sapo fervendo:</b> isto caiu aos poucos nas últimas 2 semanas. Escolha só um para trazer de volta.</p>${cooling.map((x) => `<p class="lf-small">${x}</p>`).join('')}</div>`);
  const now = C.fromDateKey(todayKey());
  const fresh = now.getDate() === 1 ? 'Mês novo' : now.getDay() === 1 ? 'Semana nova' : now.getMonth() === 11 && now.getDate() >= 26 ? 'Fim de ano' : '';
  if (fresh) parts.push(`<p class="lf-small"><b>🌅 ${fresh}.</b> Datas de virada ajudam a recomeçar. O que ficou para trás não conta hoje.</p>`);
  const d = day(todayKey()), s = settings();
  const near = [[(d.water || 0) * s.cup, s.waterGoal, (l) => `${Math.ceil(l / s.cup)} copo(s) de água`], [d.readPages || 0, s.readGoal, (l) => `${l} página(s)`], [d.exMin || 0, s.exGoal, (l) => `${l} min de movimento`], [d.medMin || 0, s.medGoal, (l) => `${l} min de meditação`]]
    .filter(([v, g]) => g && v < g && v / g >= 0.5).sort((x, y) => y[0] / y[1] - x[0] / x[1])[0];
  if (near) parts.push(`<p class="lf-small"><b>🏁 Quase lá:</b> faltam <b>${near[2](near[1] - near[0])}</b> para fechar uma meta de hoje.</p>`);
  const votes = days().filter((x) => monthOf(x.date) === monthOf(todayKey()) && x.one && x.one.done).length;
  parts.push(`${s.identity ? `<p class="lf-small"><b>🪞 Quero ser alguém que ${esc(s.identity)}.</b>${votes ? ` Este mês você já deu <b>${votes}</b> prova(s) disso no 1%.` : ' Um passo pequeno hoje já é uma prova.'}</p>` : ''}<details class="lf-ident"><summary class="lf-small">✏️ ${s.identity ? 'Mudar a frase' : 'Quem você quer ser?'}</summary><label class="lf-small">Quero ser alguém que…<input class="input" id="lfIdent" data-lf-identity value="${esc(s.identity || '')}" placeholder="termina o que começa" maxlength="80"></label></details>`);
  parts.push(`<details class="lf-theory"><summary class="lf-small">📚 As ideias por trás</summary>${[['Sapo fervendo', 'Metáfora: piorar devagar passa despercebido. O sapo de verdade pularia da panela.'], ['Coma o sapo', 'Comece pelo que mais pesa, antes de o dia encher (Brian Tracy).'], ['Efeito recomeço', 'Estudos mostram mais disposição para metas em datas de virada.'], ['Gradiente de meta', 'O esforço tende a crescer quando o fim está perto.'], ['Identidade', 'Ideia popularizada por James Clear: cada ação conta como um voto em quem você quer ser.'], ['Se… então', 'Planejar a reação ao obstáculo ajuda a cumprir (está no Destravar).']].map(([a, b]) => `<p class="lf-small"><b>${a}:</b> ${b}</p>`).join('')}</details>`);
  return parts.length ? `<section class="card lf-card lf-mot"><h3>🔥 Motivação de hoje</h3>${parts.join('')}</section>` : '';
}
function renderProc() {
  const all = procs();
  const open = all.filter((x) => !x.doneAt).sort((a, b) => (b.pick || '').localeCompare(a.pick || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const done = all.filter((x) => x.doneAt).sort((a, b) => b.doneAt.localeCompare(a.doneAt));
  const week = done.filter((x) => x.doneAt > addDays(todayKey(), -7)).length;
  const mins = all.reduce((a, x) => a + (x.mins || 0), 0);
  const age = (x) => { const n = Math.floor((Date.now() - new Date(x.createdAt)) / 864e5); return n < 1 ? 'anotado hoje' : `adiando há ${n} dia${n > 1 ? 's' : ''}`; };
  return `<section class="card lf-card">
    <h3>🚀 Destravar</h3>
    <p class="muted lf-small">Não precisa ter vontade para começar. Escreva o que está adiando, escolha um passo bem pequeno e ligue o cronômetro.</p>
    <form class="lf-form" data-lf-form="proc">
      <input class="input" id="lfPrT" name="t" placeholder="O que você está adiando?" maxlength="120" autocomplete="off">
      <select class="input" id="lfPrW" name="w" aria-label="Por que está travando">${Object.entries(PROC_WHY).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
      <input class="input" id="lfPrS" name="s" placeholder="Primeiro passo de 2 minutos (ex.: abrir o arquivo)" maxlength="120" autocomplete="off">
      <div class="lf-chips">${['Abrir o arquivo', 'Escrever só o título', 'Listar 3 itens', 'Mandar uma mensagem', 'Separar o material'].map((t) => `<button type="button" class="lf-chip" data-lf="prsug" data-v="${t}">${t}</button>`).join('')}</div>
      <button class="btn btn-primary" type="submit">Anotar</button>
    </form>
    ${week || mins ? `<p class="lf-small">✅ <b>${week}</b> destravada${week === 1 ? '' : 's'} nos últimos 7 dias · ⏱️ <b>${mins} min</b> de foco no total.</p>` : ''}
  </section>
  ${procNow(all)}
  ${open.length > 1 ? '<button type="button" class="btn lf-prpick" data-lf="prpick">🎲 Não sei qual: escolhe por mim</button>' : ''}
  ${open.map((x, i) => `<section class="card lf-card lf-pr${x.pick && i === 0 ? ' is-pick' : ''}">
    <div class="lf-hrow"><b>${x.frog === todayKey() ? '🐸 ' : ''}${esc(x.title)}</b><button type="button" class="btn btn-sm btn-ghost" data-lf="prfrog" data-v="${x.id}">${x.frog === todayKey() ? 'Sapo de hoje' : '🐸 Marcar'}</button><button type="button" class="btn btn-sm btn-ghost" data-lf="prdel" data-v="${x.id}" aria-label="Apagar">✕</button></div>
    <p class="muted lf-small">${age(x)} · ${(PROC_WHY[x.why] || PROC_WHY.big)[0]}${x.mins ? ` · ${x.mins} min de foco` : ''}</p>
    <p class="lf-small">👣 Primeiro passo: <b>${esc(x.step || 'abrir o que você precisa')}</b> <button type="button" class="btn btn-sm btn-ghost" data-lf="prstep" data-v="${x.id}">✏️ trocar</button></p>
    <p class="lf-small">💡 ${(PROC_WHY[x.why] || PROC_WHY.big)[1]}</p>
    ${x.motive ? `<p class="lf-small">❤️ ${esc(x.motive)}</p>` : ''}
    ${procPrep(x)}
    <div class="lf-row lf-wrap">${[2, 10, 25].map((m) => `<button type="button" class="btn btn-sm${m === 2 ? ' btn-primary' : ''}" data-lf="prgo" data-v="${x.id}" data-m="${m}">▶ ${m} min</button>`).join('')}<button type="button" class="btn btn-sm" data-lf="prdone" data-v="${x.id}">✅ Feito</button><button type="button" class="btn btn-sm btn-ghost" data-lf="prstuck" data-v="${x.id}">😵 Travei</button></div>
    ${V.stuck === x.id ? `<div class="lf-light lf-stuck"><span>Sem culpa. O que puxou você?</span><div class="lf-chips">${Object.entries(PROC_PULL).map(([k, n]) => `<button type="button" class="lf-chip" data-lf="prpull" data-v="${x.id}" data-k="${k}">${n}</button>`).join('')}</div></div>` : ''}
  </section>`).join('')}
  ${procWeek(all)}
  ${procFromWork()}
  ${procStudy()}
  ${!open.length ? '<p class="muted lf-small">Nada travado agora. Quando algo começar a ficar para depois, anote aqui.</p>' : ''}
  ${done.length ? `<details class="card lf-card lf-fold" data-fold="prdone"><summary><b>🏅 O que você já destravou (${done.length})</b></summary>${done.slice(0, 15).map((x) => `<div class="lf-bigrow"><span>${esc(x.title)}</span><small class="muted">${C.fromDateKey(x.doneAt).toLocaleDateString('pt-BR')}</small></div>`).join('')}</details>` : ''}`;
}
function renderJourney() {
  const s = settings();
  const st = onePct();
  const ds = days().filter((d) => d.one && d.one.done).sort((a, b) => a.date.localeCompare(b.date));
  const W = 320, Hh = 110;
  const n = Math.max(30, ds.length + 5);
  const maxV = Math.pow(1.01, n);
  const pts = ds.map((d, i) => [(i + 1) / n * W, Hh - 6 - ((Math.pow(1.01, i + 1) - 1) / (maxV - 1)) * (Hh - 16)]);
  const goalPts = Array.from({ length: n + 1 }, (_, i) => [(i / n) * W, Hh - 6 - ((Math.pow(1.01, i) - 1) / (maxV - 1)) * (Hh - 16)]);
  const milestones = [[7, '1 semana'], [30, '1 mês: +35%'], [66, 'hábito formado'], [100, '100 dias: 2,7x'], [365, '1 ano: 37x']];
  const next = milestones.find(([k]) => k > st.doneDays);
  return `<section class="card lf-card lf-wide"><h3>📈 Jornada 1%</h3>
    <p class="muted lf-small">Melhorar 1% por dia parece nada, mas acumula: em 30 dias são 35% a mais e em um ano, 37 vezes. Uma ação pequena por dia, e ela fica um pouco mais difícil a cada ${REPS} vezes.</p>
    ${atRisk()}
    <svg class="lf-chart" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Curva do 1%"><path d="${goalPts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="var(--border-strong)" stroke-dasharray="4 4" stroke-width="1.5" vector-effect="non-scaling-stroke"/>${pts.length ? `<path d="M0,${Hh - 6} ${pts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="var(--green)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` : ''}</svg>
    ${last30()}
    ${weekdayOne()}
    ${forecast()}
    ${feelMix()}
    ${comebacks()}
    ${monthVs()}
    ${oneCalendar()}
    ${reflectCard()}
    ${fold('jor', '🔎 Mais sobre a sua jornada', [lastPerTrack(), miniShare(), perMonth(), marksHit(), perWeek(), myActions(), avoided(), bonuses(), copyMonthBtn()])}
    ${oneHistory()}
    ${sinceStart()}
    ${winsWall()}
    <div class="lf-row"><button type="button" class="btn btn-sm" data-lf="shareone">📤 Compartilhar minha evolução</button><button type="button" class="btn btn-sm btn-ghost" data-lf="sharepartner">🤝 Resumo para um parceiro</button></div>
    <div class="lf-chart-foot"><span>dia 1</span><span>${next ? `próximo marco: ${next[1]} (faltam ${next[0] - st.doneDays})` : 'lenda 🏆'}</span><b>+${Math.round((st.mult - 1) * 100)}%</b></div>
    ${(() => {
      const weak = TRACK_KEYS.map((k) => [k, st.count[k] || 0]).sort((a, b) => a[1] - b[1])[0][0];
      const active = s.pctFocus && s.pctFocusUntil && s.pctFocusUntil >= todayKey();
      return active ? `<div class="card lf-insight">🎯 Tema da semana: <b>${TRACKS[s.pctFocus][0]}</b> até ${C.fromDateKey(s.pctFocusUntil).toLocaleDateString('pt-BR')}. Depois as áreas voltam a alternar.</div>` : `<div class="card lf-insight lf-roll"><span>🎯 Sugestão de tema da semana: <b>${TRACKS[weak][0]}</b>, a área em que você menos praticou até agora.</span><button type="button" class="btn btn-sm btn-primary" data-lf="oneweek" data-v="${weak}">Focar 7 dias</button></div>`;
    })()}
    ${(() => { const tot = TRACK_KEYS.reduce((a, k) => a + (st.count[k] || 0), 0); if (tot < 5) return ''; const cols = ['var(--green)', '#7C5CFF', 'var(--amber)', 'var(--red)', 'var(--blue)', '#F76B15', '#30A46C']; return `<div class="lf-bal"><span class="lf-label">⚖️ Equilíbrio entre as áreas</span><div class="lf-split">${TRACK_KEYS.map((k, i) => `<i style="flex:${(st.count[k] || 0) || 0.001};background:${cols[i % cols.length]}" title="${esc(TRACKS[k][0])}"></i>`).join('')}</div><div class="lf-legend">${TRACK_KEYS.map((k, i) => `<span><i style="background:${cols[i % cols.length]}"></i>${esc(TRACKS[k][0])} ${Math.round(((st.count[k] || 0) / tot) * 100)}%</span>`).join('')}</div></div>`; })()}
    <div class="lf-tracks">${TRACK_KEYS.map((k) => { const [n2, steps] = TRACKS[k]; const l = st.lv[k]; return `<div class="lf-track${s.pctFocus === k ? ' is-focus' : ''}"><div class="lf-hrow"><b>${n2}</b><small class="muted">nível ${l + 1}/${steps.length}</small></div>${bar((l + ((st.count[k] || 0) % REPS) / REPS) / steps.length, 'is-green')}<small>${(st.count[k] || 0) >= REPS ? `Começou com “${esc(steps[0])}” → hoje: <b>${esc(steps[l])}</b>` : `Agora: <b>${esc(steps[l])}</b>`}</small><button type="button" class="btn btn-sm ${s.pctFocus === k ? 'btn-primary' : 'btn-ghost'}" data-lf="onefocus" data-v="${k}">${s.pctFocus === k ? 'Foco atual ✓' : 'Focar nesta área'}</button></div>`; }).join('')}</div>
    ${s.pctFocus ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="onefocus" data-v="">Voltar a alternar as áreas todo dia</button>' : ''}
    ${s.pause && s.pause.to >= todayKey() ? `<div class="lf-light">🏖️ <span><b>Sequência pausada</b> até ${C.fromDateKey(s.pause.to).toLocaleDateString('pt-BR')}. Descanse sem culpa: seus dias de pausa não quebram a sequência.</span><button type="button" class="btn btn-sm btn-ghost" data-lf="pause" data-v="0">Retomar</button></div>` : `<div class="lf-row"><span class="lf-small muted">🏖️ Viagem, doença ou férias?</span>${[3, 7, 14].map((n) => `<button type="button" class="btn btn-sm btn-ghost" data-lf="pause" data-v="${n}">Pausar ${n} dias</button>`).join('')}</div>`}
    <details class="lf-mytrack"><summary class="lf-small"><b>➕ Criar minha própria trilha 1%</b> (ex.: inglês, violão, corrida)</summary>
      <form class="lf-form" data-lf-form="mytrack"><div class="lf-row"><input class="input lf-emoji" name="emoji" placeholder="🎸" maxlength="4"><input class="input" name="name" placeholder="Nome da trilha (ex.: Violão)" maxlength="30" required autocomplete="off" autocapitalize="words"></div>
      <textarea class="input" name="steps" rows="5" placeholder="Um degrau por linha, do mais fácil ao mais difícil. Ex.:\nPegar o violão por 1 minuto\nTocar 1 acorde\nPraticar 5 minutos\nAprender uma música simples\nPraticar 20 minutos" required></textarea>
      <button class="btn btn-sm btn-primary" type="submit">Criar trilha</button></form>
      ${(s.myTracks || []).map((t) => `<div class="lf-bigrow"><span>${esc(t.emoji || '⭐')} ${esc(t.name)}<small class="muted">${t.steps.length} degraus</small></span><button type="button" class="icon-btn" data-lf="deltrack" data-v="${esc(t.id)}" aria-label="Remover trilha">×</button></div>`).join('')}
    </details>
    <div class="lf-rewards"><h3>🎁 Seus prêmios</h3><p class="muted lf-small">Recompense o progresso: escolha algo que você gosta para cada marco de dias de 1%. Hábito que dá prazer, repete.</p>
      ${rewardsOf(s).map((r) => `<div class="lf-bigrow"><span>${st.doneDays >= r.at ? '✅' : '🎁'} ${r.at} dias: <b>${esc(r.txt)}</b>${st.doneDays >= r.at ? '<small class="lf-in">conquistado!</small>' : `<small class="muted">faltam ${r.at - st.doneDays}</small>`}</span><button type="button" class="icon-btn" data-lf="delreward" data-v="${r.at}" aria-label="Remover prêmio">×</button></div>`).join('')}
      <form class="lf-row" data-lf-form="reward"><select class="input lf-bcat" name="at">${[7, 14, 30, 60, 100, 365].map((n) => `<option value="${n}">${n} dias</option>`).join('')}</select><input class="input" name="txt" placeholder="Ex.: um açaí, um jogo novo, um dia de folga" maxlength="60" required autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm btn-primary" type="submit">+</button></form>
    </div>
    <div class="lf-plants">${PLANT.map(([k, e, n]) => `<span class="${st.doneDays >= k ? 'on' : ''}"><b>${e}</b><small>${n}<br>${k} dia${k === 1 ? '' : 's'}</small></span>`).join('')}</div>
  </section>`;
}

export function renderLife() {
  if (!V.date) V.date = todayKey();
  if (!V.month) V.month = monthOf(todayKey());
  if (!Sync.v4() || !(Sync.serverColls || []).includes('life')) {
    return `<div class="card lf-card"><strong>Atualizando o servidor…</strong><p class="muted">A Vida pessoal fica disponível assim que o servidor terminar de atualizar (leva poucos minutos). Pode continuar usando a Central.</p></div>`;
  }
  if (encrypted() && !KEY) {
    restoreKey();
    return lockScreen();
  }
  const m = meta();
  if (!m) return setupScreen();
  const simple = settings().simple !== false;
  const tabList = simple ? [['hoje', '☀️ Hoje'], ['crescer', '🌳 Crescer'], ['jornada', '🌱 Jornada 1%'], ['destravar', '🚀 Destravar'], ['diario', '✍️ Diário'], ['financas', '💰 Finanças'], ['metasp', '🎯 Metas'], ['semana', '🗓️ Semana']] : [['crescer', '🌳 Crescer'], ['jornada', '🌱 1%'], ['destravar', '🚀 Destravar']].concat(TABS);
  if (simple && V.tab !== 'progresso' && V.tab !== 'livros' && V.tab !== 'pessoas' && !tabList.some(([id]) => id === V.tab)) V.tab = 'hoje';
  const tabs = `<div class="lf-tabs" role="tablist">${tabList.map(([id, n]) => `<button type="button" role="tab" class="lf-tab" data-lf="tab" data-v="${id}" aria-selected="${V.tab === id}">${n}</button>`).join('')}<button type="button" class="lf-tab lf-tab-mode" data-lf="simple">${simple ? '☰ Ver tudo' : '✨ Modo simples'}</button></div>`;
  const body = V.tab === 'crescer' ? growSection(growCtx()) : V.tab === 'destravar' ? renderProc() : V.tab === 'jornada' ? renderJourney() : V.tab === 'diario' ? renderDiary() : V.tab === 'habitos' ? renderHabits() : V.tab === 'livros' ? renderBooks() : V.tab === 'semana' ? renderWeek() : V.tab === 'objetivos' ? renderGoalsLong() : V.tab === 'metasp' ? renderPeriodGoals() : V.tab === 'proposito' ? renderPurpose() : V.tab === 'pessoas' ? renderPeople() : V.tab === 'financas' ? renderFin() : V.tab === 'progresso' ? renderProgress() : V.tab === 'metas' ? renderGoals() : renderToday();
  return tabs + (TAB_HINTS[V.tab] ? `<p class="muted lf-small tab-hint">${TAB_HINTS[V.tab]}</p>` : '') + body;
}

/** Nomes para o leitor de tela: botões só com emoji ou "+" e campos sem rótulo visível. */
const DOT_NAMES = {
  mood: ['Muito mal', 'Mal', 'Normal', 'Bem', 'Muito bem'],
  energy: ['Sem energia', 'Cansado', 'Normal', 'Disposto', 'A mil'],
};
const SELECT_NAMES = { at: 'Dias para ganhar a recompensa', cat: 'Categoria', kind: 'Tipo', len: 'Duração', area: 'Área', every: 'Com que frequência', habitId: 'Hábito', metric: 'O que medir', month: 'Mês', pay: 'Forma de pagamento', rel: 'Relação', status: 'Situação' };
const A11Y = [
  ['[data-lf="mealq"]', (e) => e.title],
  ['[data-lf-current]', () => 'Livro que está lendo'],
  ['[data-lf-txcat]', () => 'Filtrar por categoria'],
  ['[data-lf-goal="booksYear"]', () => 'Meta de livros no ano'],
  ['[data-lf-goal="course"]', () => 'Curso em andamento'],
  ['select[data-lf-field]', () => 'Escolher opção'],
  ['select[name]', (e) => SELECT_NAMES[e.name] || 'Escolher opção'],
  ['input[type="date"]', () => 'Data'],
  ['.lf-row button[type="submit"]', (e) => (e.textContent.trim() === '+' ? 'Adicionar' : '')],
];
function labelFields(root) {
  root.querySelectorAll('[data-lf="set"][data-f]').forEach((e) => {
    const name = DOT_NAMES[e.dataset.f]?.[Number(e.dataset.v) - 1];
    if (name) { e.setAttribute('aria-label', name); e.title = name; }
  });
  A11Y.forEach(([sel, label]) => root.querySelectorAll(sel).forEach((e) => {
    if (e.getAttribute('aria-label') || (e.tagName !== 'BUTTON' && e.closest('label'))) return;
    const n = label(e);
    if (n) e.setAttribute('aria-label', n);
  }));
}

function setupScreen() {
  return `<div class="card lf-card lf-setup">
    <div class="lf-big">🔒</div>
    <h2>Seu diário, só seu</h2>
    <p class="muted">A Central pode ser aberta por quem tem o link. Crie uma senha para a Vida pessoal: tudo que você registrar aqui é embaralhado no seu aparelho antes de ir para a nuvem. Nos outros aparelhos você digita a senha uma vez.</p>
    <form class="lf-form" data-lf-form="setpass">
      <input class="input" type="password" name="p1" autocomplete="new-password" placeholder="Crie uma senha (mín. 6 caracteres)" minlength="6" required>
      <input class="input" type="password" name="p2" autocomplete="new-password" placeholder="Repita a senha" minlength="6" required>
      <button class="btn btn-primary" type="submit">Proteger e começar</button>
    </form>
    <p class="muted lf-small">Guarde essa senha: sem ela não dá para recuperar o que foi escrito.</p>
    <button type="button" class="btn btn-ghost" data-lf="nopass">Usar sem senha</button>
  </div>`;
}
function lockScreen() {
  return `<div class="card lf-card lf-setup">
    <div class="lf-big">🔐</div>
    <h2>Vida pessoal protegida</h2>
    <p class="muted">Digite sua senha para abrir neste aparelho.</p>
    <form class="lf-form" data-lf-form="unlock">
      <input class="input" type="password" name="p" autocomplete="current-password" placeholder="Senha da Vida pessoal" required>
      <label class="lf-check"><input type="checkbox" name="session"> Pedir a senha de novo quando fechar o app</label>
      <button class="btn btn-primary" type="submit">Abrir</button>
    </form>
  </div>`;
}

function dateNav() {
  const t = todayKey();
  return `<div class="lf-datenav">
    <button type="button" class="icon-btn" data-lf="prev" aria-label="Dia anterior">‹</button>
    <strong>${esc(dayLabel(V.date))}${V.date !== t ? ` <span class="muted">${C.fromDateKey(V.date).toLocaleDateString('pt-BR')}</span>` : ''}</strong>
    <button type="button" class="icon-btn" data-lf="next" aria-label="Próximo dia" ${V.date >= t ? 'disabled' : ''}>›</button>
    ${V.date !== t ? '<button type="button" class="btn btn-sm" data-lf="today">Hoje</button>' : ''}
  </div>`;
}
const bar = (pct, tone = '') => `<div class="lf-bar ${tone}"><i style="width:${Math.max(0, Math.min(100, Math.round(pct * 100)))}%"></i></div>`;
const dots = (field, val, set) => `<div class="lf-dots" role="radiogroup">${set.map((e, i) => `<button type="button" data-lf="set" data-f="${field}" data-v="${i + 1}" aria-pressed="${val === i + 1}" title="${i + 1}">${e}</button>`).join('')}</div>`;

function missing(s, d) {
  if (V.date !== todayKey() || dayComplete(d, s)) return '';
  const m = [];
  if (!(d.one && d.one.done)) m.push('o 1%');
  const cups = Math.ceil((s.waterGoal * (d.light ? 0.5 : 1)) / s.cup) - (d.water || 0);
  if (cups > 0) m.push(`${cups} copo${cups > 1 ? 's' : ''}`);
  if (!d.mood) m.push('o humor');
  if (!(Array.isArray(d.wins) && d.wins.length) && !d.win && !(d.grat || []).some(Boolean)) m.push('uma vitória ou gratidão');
  return m.length && m.length <= 3 ? `<p class="muted lf-small lf-missing">🌟 Para o Dia completo falta: <b>${m.join(', ')}</b>.</p>` : '';
}

function lastSip(d, s) {
  if (V.date !== todayKey() || !d.waterAt || !d.water || d.water * s.cup >= s.waterGoal) return '';
  const min = Math.max(0, Math.round((Date.now() - d.waterAt) / 60000));
  return `<p class="muted lf-small lf-sip">🕐 Último copo ${min < 2 ? 'agora há pouco' : min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`}.</p>`;
}

function sameSleep(d) {
  const y = day(addDays(V.date, -1));
  return !d.sleepStart && !d.sleepEnd && y.sleepStart && y.sleepEnd ? `<button type="button" class="btn btn-sm btn-ghost" data-lf="samesleep">↻ Igual à noite anterior (${esc(y.sleepStart)} → ${esc(y.sleepEnd)})</button>` : '';
}

const lastN = (n) => days().filter((x) => x.date <= V.date && x.date > addDays(V.date, -n));
function weightAvg() {
  const l = lastN(7).filter((x) => x.weight);
  return l.length >= 3 ? `<p class="muted lf-small">Média dos últimos 7 dias: <b>${num(avg(l.map((x) => x.weight)))} kg</b> (${l.length} pesagens).</p>` : '';
}

function weekMove() {
  const mon = mondayOf(V.date);
  const l = days().filter((x) => x.date >= mon && x.date <= V.date && x.exMin > 0);
  return l.length ? `<p class="muted lf-small">Nesta semana: <b>${l.reduce((a, x) => a + x.exMin, 0)} min</b> em ${l.length} dia${l.length > 1 ? 's' : ''}.</p>` : '';
}

function bookEta(s) {
  const cur = books().filter((b) => b.status === 'lendo');
  const b = cur.find((x) => x.id === s.currentBook) || cur[0];
  if (!b || !b.pages || (b.read || 0) >= b.pages) return '';
  const rate = lastN(14).reduce((a, x) => a + (x.readPages || 0), 0) / 14;
  if (rate < 1) return '';
  return `<p class="muted lf-small">📅 No ritmo de 2 semanas, você termina “${esc(b.title)}” em cerca de <b>${Math.ceil((b.pages - (b.read || 0)) / rate)} dias</b>.</p>`;
}

function medMonth() {
  const m = monthOf(V.date);
  const t = days().filter((x) => monthOf(x.date) === m).reduce((a, x) => a + (x.medMin || 0), 0);
  return t ? `<p class="muted lf-small">Neste mês: <b>${t} min</b> de meditação.</p>` : '';
}

/** Lembretes de dinheiro, foto e backup num só lugar, para o Hoje não ficar comprido. */
function noticeFold() {
  const today = V.date === todayKey();
  const review = today && reviewDue(debtCtx()) ? '<button type="button" class="card lf-insight lf-ppl" data-lf="tab" data-v="metasp" data-meta-go="ano">🔍 <b>Revisar as metas do mês</b>: 5 minutos para ver o que mudar.</button>' : '';
  const list = [review, today ? debtToday(debtCtx()) : '', budgetToday(), closeMonth(), today ? photoDue(photoCtx()) : '', backupDue()].filter(Boolean);
  return fold('avisos', `🔔 Avisos (${list.length})`, list);
}

function renderToday() {
  const s = settings();
  const d = day(V.date);
  const sc = dayScore(d, s);
  const waterMl = (d.water || 0) * s.cup;
  const sl = sleepHours(d.sleepStart, d.sleepEnd);
  const lw = lastWeight(V.date);
  const delta = d.weight && lw ? Math.round((d.weight - lw.weight) * 10) / 10 : null;
  const bmi = d.weight && s.height ? d.weight / Math.pow(s.height / 100, 2) : null;
  const meals = d.meals || {};
  const hr = new Date().getHours();
  const isToday = V.date === todayKey();
  // à noite o registro rápido sobe; de dia, o foco vem antes
  const night = isToday && hr >= 18;
  const ck = `<div class="lf-ckrow">${!isToday || hr < 15 ? `<button type="button" class="btn${d.ckMorning ? '' : ' btn-primary'}" data-lf="checkin" data-v="manha">☀️ Check-in da manhã${d.ckMorning ? ' ✓' : ''}</button>` : ''}${!isToday || hr >= 15 ? `<button type="button" class="btn${d.ckNight ? '' : ' btn-primary'}" data-lf="checkin" data-v="noite">🌙 Check-in da noite${d.ckNight ? ' ✓' : ''}</button>` : ''}</div>`;
  const yIntent = (day(addDays(V.date, -1)) || {}).intent;
  const simpleMode = s.simple !== false;
  const hidden = simpleMode ? CARDS.map(([k]) => k).filter((k) => !['agua', 'humor', 'habitos', 'vsme', 'wins', 'ritual', 'calma', 'grat1', 'dica'].includes(k)).concat(['energia', 'agenda', 'rotina', 'estudo', 'pessoas']) : Array.isArray(s.hideCards) ? s.hideCards : [];
  const css = hidden.length ? `<style>${hidden.map((k) => `[data-view="life"] [data-card="${k}"]`).join(',')}{display:none!important}${simpleMode ? '[data-view="life"] .lf-minigoals,[data-view="life"] .lf-customize,[data-view="life"] .lf-insight:not(.lf-ppl),[data-view="life"] .lf-score{display:none!important}' + ['1pct', 'humor', 'agua', 'habitos', 'wins', 'grat1', 'diario1', 'ritual', 'vsme', 'dica', 'calma'].map((k, i) => `[data-view="life"] [data-card="${k}"]{order:${i}}`).join('') : ''}</style>` : '';
  const hasSettings = items().some((x) => x.type === 'settings');
  const onboard = !hasSettings ? `<form class="card lf-card lf-onboard" data-lf-form="onboard">
    <h3>👋 Primeiros passos: suas metas</h3>
    <p class="muted lf-small">Ajuste agora (dá para mudar depois em Metas e senha).</p>
    <div class="lf-goals">
      <label class="lf-goal"><span>Água por dia</span><span class="lf-row"><input class="input lf-in-num" name="waterGoal" inputmode="decimal" value="2500"><small>ml</small></span></label>
      <label class="lf-goal"><span>Horas de sono</span><span class="lf-row"><input class="input lf-in-num" name="sleepGoal" inputmode="decimal" value="8"><small>h</small></span></label>
      <label class="lf-goal"><span>Peso meta</span><span class="lf-row"><input class="input lf-in-num" name="weightGoal" inputmode="decimal" placeholder="opcional"><small>kg</small></span></label>
      <label class="lf-goal"><span>Altura</span><span class="lf-row"><input class="input lf-in-num" name="height" inputmode="decimal" placeholder="opcional"><small>cm</small></span></label>
      <label class="lf-goal"><span>Leitura</span><span class="lf-row"><input class="input lf-in-num" name="readGoal" inputmode="decimal" value="20"><small>págs/dia</small></span></label>
      <label class="lf-goal"><span>Meditação</span><span class="lf-row"><input class="input lf-in-num" name="medGoal" inputmode="decimal" value="10"><small>min/dia</small></span></label>
    </div>
    <button class="btn btn-primary" type="submit">Salvar metas e começar</button>
  </form>` : '';
  const fullN = days().filter((x) => dayComplete(x, s)).length;
  const chips = (() => { const one = todayOne(s, V.date); const hs = habitsOf(s); const w = Array.isArray(d.wins) ? d.wins.length : 0; return `<div class="lf-daychips"><span class="${one.done ? 'on' : ''}">🌱 1% ${one.done ? '✓' : '·'}</span><span class="${(d.water || 0) * s.cup >= s.waterGoal ? 'on' : ''}">💧 ${num(((d.water || 0) * s.cup) / 1000, 1)} L</span>${d.mood ? `<span class="on">${MOODS[d.mood - 1]}</span>` : '<span>🙂 ·</span>'}${hs.length ? `<span class="${hs.every((h) => (d.habits || {})[h.id]) ? 'on' : ''}">✅ ${hs.filter((h) => (d.habits || {})[h.id]).length}/${hs.length}</span>` : ''}${w ? `<span class="on">🏅 ${w}</span>` : ''}${dayComplete(d, s) ? `<span class="on lf-full">🌟 Dia completo · ${fullN}º</span>` : ''}</div>`; })();
  const guide = !s.guideOff && onePct().doneDays < 3 && V.date === todayKey() ? `<section class="card lf-card lf-guide"><div class="lf-hrow"><h3>👋 Como funciona (30 segundos por dia)</h3><button type="button" class="icon-btn" data-lf="guideoff" aria-label="Fechar">×</button></div><ol><li><b>Faça o seu 1%</b>: uma ação pequena, de 1 a 5 minutos.</li><li><b>Marque água e humor</b>: dois toques.</li><li><b>Anote uma vitória</b> ou uma coisa boa do dia.</li></ol><p class="muted lf-small">A ação sobe de nível sozinha a cada 3 vezes. Em 30 dias você estará 35% melhor que hoje.</p></section>` : '';
  return `${css}${dateNav()}
  ${guide}
  ${chips}
  ${missing(s, d)}
  ${onboard}
  ${onboard ? '' : startList()}
  ${!onboard && night ? quickAdd() : ''}
  ${ck}
  ${(() => { if (V.date !== todayKey()) return ''; const ws = weighs(), g = settings().weightGoal; if (!g || !ws.length) return ''; const c = ws[ws.length - 1].weight; return `<button type="button" class="card lf-insight lf-ppl" data-lf="tab" data-v="metasp">⚖️ Atual <b>${num(c)} kg</b> · meta <b>${num(g)} kg</b>${Math.abs(c - g) >= 0.1 ? ` · faltam ${num(Math.abs(c - g))} kg` : ' · alcançada!'}${weightEta().date ? ` · previsão ${br(weightEta().date)}` : ''}</button>`; })()}
  ${(() => { if (V.date !== todayKey()) return ''; const p = procs().filter((x) => !x.doneAt).sort((a, b) => Number(b.frog === todayKey()) - Number(a.frog === todayKey()) || (b.pick || '').localeCompare(a.pick || '') || (a.createdAt || '').localeCompare(b.createdAt || ''))[0]; return p ? `<button type="button" class="btn lf-prpick lf-ppl" data-lf="prgo" data-v="${p.id}" data-m="2">${p.frog === todayKey() ? '🐸 Seu sapo de hoje, ' : '▶ '}2 min em: ${esc(p.title)}</button>` : ''; })()}
  ${V.date === todayKey() ? runToday(runCtx()) : ''}
  ${yIntent || d.focus ? `<div class="card lf-insight${V.date === todayKey() ? ' lf-ppl' : ''}">🎯 ${d.focus ? `Prioridade pessoal de hoje: <b>${esc(d.focus)}</b>` : `Ontem você se propôs: <b>${esc(yIntent)}</b>${V.date === todayKey() ? ' <button type="button" class="btn btn-sm btn-ghost" data-lf="usefocus">📌 Virar prioridade de hoje</button>' : ''}`}</div>` : ''}
  ${(() => { if (V.date !== todayKey()) return ''; const w = items().find((x) => x.id === 'w-' + mondayOf(todayKey())) || {}; const b3 = (w.big3 || []).filter((x) => x && x.t); if (!b3.length) return [1, 2].includes(C.fromDateKey(V.date).getDay()) ? '<button type="button" class="card lf-cta big3-new" data-lf="tab" data-v="semana">⭐ Escolher as 3 prioridades da semana →</button>' : ''; return b3.length ? `<button type="button" class="card lf-big3mini" data-lf="tab" data-v="semana">⭐ <b>Semana:</b> ${b3.map((x) => `<span class="${x.done ? 'is-done' : ''}">${x.done ? '✓ ' : ''}${esc(x.t)}</span>`).join(' · ')}</button>` : ''; })()}
  ${!onboard && !night ? quickAdd() : ''}
  ${noticeFold()}
  ${V.date === todayKey() ? focusToday({ settings: s, items: items(), today: todayKey() }) : ''}
  ${(() => { const gl = pgoals(s).filter((g) => g.period === 'w' || g.period === 'd').slice(0, 4); if (!gl.length || V.date !== todayKey()) return ''; return `<button type="button" class="card lf-minigoals" data-lf="tab" data-v="metasp" data-meta-go="rotina">${gl.map((g) => { const r = periodRange(g.period); const st = goalState(g, r); return `<span><b>${esc(g.label)}</b>${bar(Math.min(1, st.pct), st.ok ? 'is-green' : 'is-blue')}<small>${st.fmtv(st.v)} / ${st.fmtv(g.target)}</small></span>`; }).join('')}</button>`; })()}
  ${(() => { if (V.date !== todayKey()) return ''; const ps = people(); const bd = ps.map((p) => ({ p, b: nextBirthday(p.bday) })).filter((x) => x.b && x.b.in <= 1); const late = ps.filter((p) => p.every && personDue(p) >= 0).sort((a, b) => personDue(b) - personDue(a)); const parts = bd.map(({ p, b }) => `🎂 ${b.in ? 'Amanhã' : 'Hoje'} é aniversário de <b>${esc(p.name)}</b>`).concat(late.length ? [`💬 Que tal mandar uma mensagem para <b>${esc(late[0].name)}</b>?`] : []); return parts.length ? `<button type="button" class="card lf-insight lf-ppl" data-card="pessoas" data-lf="tab" data-v="pessoas">${parts.join('<br>')}</button>` : ''; })()}
  ${V.date === todayKey() ? (() => { const id = 'mi-' + monthOf(todayKey()); const mi = items().find((x) => x.id === id); return mi && mi.text ? `<div class="lf-month"><span>🗓️ <b>${esc(monthLabel(monthOf(todayKey())).split(' ')[0])}:</b> ${esc(mi.text)}</span><button type="button" class="btn btn-sm btn-ghost" data-lf="mintent">✎</button></div>` : `<button type="button" class="btn btn-sm btn-ghost lf-lightbtn" data-lf="mintent">🗓️ Qual é a sua intenção para ${esc(monthLabel(monthOf(todayKey())).split(' ')[0].toLowerCase())}? (uma frase)</button>`; })() : ''}
  ${(() => { if (V.date !== todayKey()) return ''; const l = items().find((x) => x.type === 'letter' && !x.read && x.openAt <= todayKey()); return l ? `<button type="button" class="card lf-insight lf-ppl" data-lf="tab" data-v="proposito">💌 <b>Chegou uma carta do seu passado</b>, escrita em ${C.fromDateKey(l.writtenAt).toLocaleDateString('pt-BR')}. Toque para ler.</button>` : ''; })()}
  ${weekCta()}
  ${V.date === todayKey() ? upcoming(s) + (simpleMode ? upcoming(s, true) : '') : ''}
  ${V.date === todayKey() ? fold('hoje', '💬 Motivação e lembretes', [V.date === todayKey() ? motivation() : '', (() => { if (V.date !== todayKey()) return ''; const n = procs().filter((x) => !x.doneAt).length; return `<button type="button" class="card lf-insight lf-ppl" data-lf="tab" data-v="destravar">🚀 ${n ? `<b>${n}</b> coisa${n > 1 ? 's' : ''} esperando você começar. Toque para destravar.` : 'Adiando alguma coisa? Toque para destravar.'}</button>`; })(), V.date === todayKey() ? `<div class="lf-affline"><span>✨ ${esc(s.why && new Date().getDate() % 2 === 0 ? 'Lembre do seu porquê: ' + s.why : affirmOf(s, V.date))}</span>${(() => { const w = (items().find((x) => x.id === 'yr-' + todayKey().slice(0, 4)) || {}).word; return w ? `<small class="muted">Palavra do ano: <b>${esc(w)}</b></small>` : ''; })()}${bedLine(s) ? `<small class="muted">${bedLine(s)}</small>` : ''}${(() => { const pw = items().find((x) => x.id === 'w-' + addDays(mondayOf(todayKey()), -7)) || {}; return pw.next1 && new Date().getDay() !== 0 ? `<small class="muted">1% da semana: <b>${esc(pw.next1)}</b></small>` : ''; })()}${(s.values || []).length ? `<small class="muted">Meus valores: ${(s.values || []).map(esc).join(' · ')}</small>` : ''}</div>` : '']) : ''}
  <div class="lf-score card">
    <div class="lf-ring" style="--p:${Math.round(sc * 100)}"><span>${Math.round(sc * 100)}%</span></div>
    <div><strong>${sc >= 1 ? 'Dia completo! 🔥' : sc >= 0.66 ? 'Dia forte, falta pouco' : sc > 0 ? 'Bora completar o dia' : 'Comece pelo copo d’água'}</strong>
    <p class="muted">Metas do dia: água, sono, meditação, leitura, movimento e diário.</p>
    ${(() => { const x = xpInfo(); return `<p class="lf-level" title="${x.xp} XP">⭐ Nível ${x.level} · ${LEVELS[Math.min(LEVELS.length - 1, Math.floor((x.level - 1) / 2))]} <span class="lf-xpbar"><i style="width:${Math.round(x.pct * 100)}%"></i></span> <small class="muted">${x.toNext} XP para o próximo</small></p>`; })()}
    <p class="lf-streaks">💧 ${streak((x) => (x.water || 0) * s.cup >= s.waterGoal)}d · 🧘 ${streak((x) => (x.medMin || 0) >= s.medGoal)}d · 📖 ${streak((x) => (x.readPages || 0) >= s.readGoal)}d · ✍️ ${streak((x) => !!x.journal)}d</p></div>
  </div>
  <div class="lf-grid">
    ${onePctCard(s, d)}
    ${V.date === todayKey() ? vsMeCard(s) : ''}
    ${habitsOf(s).length ? `<section class="card lf-card" data-card="habitos">
      <div class="lf-hrow"><h3>✅ Hábitos</h3>${habitsOf(s).some((h) => !(d.habits || {})[h.id]) && habitsOf(s).length > 1 ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="allhabits">Marcar todos</button>' : ''}</div>
      <div class="lf-habits">${habitsOf(s).map((h) => `<button type="button" class="lf-habit${V.date === todayKey() && habitStats(h).risk ? ' is-risk' : ''}" data-lf="habit" data-v="${esc(h.id)}" aria-pressed="${!!(d.habits || {})[h.id]}" title="${V.date === todayKey() && habitStats(h).risk ? 'Ontem passou: não falhe duas vezes' : ''}"><span>${esc(h.emoji || '✅')}</span>${esc(h.name)}${V.date === todayKey() && habitStats(h).risk ? ' ⚠️' : ''}</button>`).join('')}</div>
    </section>` : ''}
    ${ritualCard()}
    ${(() => { const i = (Math.floor(C.fromDateKey(V.date) / 86400000) + (V.tipN || 0)) % TIPS.length; return `<section class="card lf-card lf-tip" data-card="dica"><div class="lf-q2"><span>💡</span><div><b>Dica do dia</b><small>${esc(TIPS[i])}</small></div><button type="button" class="btn btn-sm btn-ghost" data-lf="tipnext" aria-label="Outra dica">↻</button></div></section>`; })()}
    <section class="card lf-card lf-quick2" data-card="calma"><div class="lf-q2"><span>🫁</span><div><b>1 minuto para respirar</b><small class="muted">Ansioso, cansado ou disperso? Um minuto de respiração guiada já muda o estado.</small></div><button type="button" class="btn btn-sm btn-primary" data-lf="timer" data-v="1">Respirar</button></div></section>
    <section class="card lf-card" data-card="grat1"><h3>🙏 Uma coisa boa de hoje</h3>${(d.grat || []).filter(Boolean).length ? `<div class="lf-wins">${(d.grat || []).filter(Boolean).map((g) => `<span>🙏 ${esc(g)}</span>`).join('')}</div>` : ''}${(d.grat || []).filter(Boolean).length < 3 ? `<form class="lf-row" data-lf-form="grat1"><input class="input" name="g" placeholder="Pelo que você é grato hoje?" maxlength="100" autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm btn-primary" type="submit">+</button></form>` : ''}</section>
    ${winsCard(d)}
    ${simpleMode ? `<section class="card lf-card" data-card="diario1"><h3>✍️ Em uma frase, como foi hoje?</h3><div class="mic-wrap"><input class="input" id="lfOneLine" data-lf-field="journal" value="${esc(d.journal || '')}" placeholder="Escreva ou fale uma frase. Só isso já conta." autocorrect="on" spellcheck="true" autocapitalize="sentences">${micButton('lfOneLine', 'Falar a frase do dia')}</div>${(() => { const back = [[7, 'Há 1 semana'], [30, 'Há 1 mês'], [365, 'Há 1 ano']].map(([n, l]) => [l, day(addDays(V.date, -n))]).find(([, x]) => x.journal); return back ? `<small class="muted">🕰️ ${back[0]}: “${esc(back[1].journal.slice(0, 120))}${back[1].journal.length > 120 ? '…' : ''}”</small>` : ''; })()}</section>` : ''}
    ${V.date === todayKey() ? energyCard(s) : ''}
    ${routineCard(d, s)}
    <section class="card lf-card" data-card="agua">
      <h3>💧 Água${(() => { const n = streak((x) => (x.water || 0) * s.cup >= s.waterGoal * (x.light ? 0.5 : 1)); return n >= 2 ? ` <span class="lf-chipmini">🔥 ${n} dias na meta</span>` : ''; })()}</h3>
      <div class="lf-num">${num(waterMl / 1000, 2)} L <small>/ ${num(s.waterGoal / 1000, 1)} L</small></div>
      <div class="lf-cups">${Array.from({ length: Math.min(16, Math.ceil(s.waterGoal / s.cup)) }, (_, i) => `<button type="button" class="${i < (d.water || 0) ? 'on' : ''}" data-lf="cup" data-v="${i + 1}" aria-label="${i + 1} copos">${i < (d.water || 0) ? '🥛' : '○'}</button>`).join('')}</div>
      <div class="lf-wbar">${bar(waterMl / s.waterGoal, 'is-blue')}${V.date === todayKey() ? (() => { const h = new Date().getHours() + new Date().getMinutes() / 60; const exp = Math.max(0, Math.min(1, (h - 7) / 14)); return exp > 0 && exp < 1 ? `<i class="lf-wmark" style="left:${Math.round(exp * 100)}%" title="ritmo ideal até agora"></i>` : ''; })() : ''}</div>
      ${V.date === todayKey() ? (() => { const h = new Date().getHours() + new Date().getMinutes() / 60; const exp = Math.max(0, Math.min(1, (h - 7) / 14)); const ideal = s.waterGoal * exp; if (exp <= 0 || waterMl >= s.waterGoal) return ''; const diff = ideal - waterMl; return `<small class="${diff > s.cup ? 'lf-out' : 'lf-in'}">${diff > s.cup ? `Até agora o ideal seria ${num(ideal / 1000, 1)} L: faltam ${Math.ceil(diff / s.cup)} copo${Math.ceil(diff / s.cup) > 1 ? 's' : ''} para entrar no ritmo.` : 'No ritmo certo ✓'}</small>`; })() : ''}
      <div class="lf-row"><button type="button" class="btn btn-sm" data-lf="water" data-v="-1" aria-label="Tirar um copo">−</button><button type="button" class="btn btn-sm btn-primary" data-lf="water" data-v="1">+1 copo (${s.cup} ml)</button><button type="button" class="btn btn-sm" data-lf="water" data-v="2">+${s.cup * 2} ml</button></div>
      ${lastSip(d, s)}
    </section>
    <section class="card lf-card" data-card="sono">
      <h3>😴 Sono</h3>
      <div class="lf-row lf-times"><label>Dormi <input class="input" type="time" data-lf-field="sleepStart" value="${esc(d.sleepStart || '')}"></label><label>Acordei <input class="input" type="time" data-lf-field="sleepEnd" value="${esc(d.sleepEnd || '')}"></label></div>
      ${V.date === todayKey() ? `<div class="lf-row">${!d.sleepEnd ? '<button type="button" class="btn btn-sm" data-lf="stamp" data-v="wake">☀️ Acordei agora</button>' : ''}<button type="button" class="btn btn-sm" data-lf="stamp" data-v="bed">🌙 Vou dormir agora</button></div>` : ''}
      <div class="lf-num">${hm(sl)} <small>/ ${s.sleepGoal}h</small></div>
      ${bar((sl || 0) / s.sleepGoal, 'is-violet')}
      <span class="lf-label">Qualidade</span>${dots('sleepQ', d.sleepQ, ['1', '2', '3', '4', '5'])}
      ${sameSleep(d)}
    </section>
    <section class="card lf-card" data-card="peso">
      <h3>⚖️ Peso</h3>
      <div class="lf-row"><input class="input lf-in-num" type="text" inputmode="decimal" data-lf-field="weight" data-num="1" value="${d.weight ? esc(String(d.weight).replace('.', ',')) : ''}" placeholder="${lw ? esc(String(lw.weight).replace('.', ',')) : '0,0'}"> <span>kg</span></div>
      <p class="muted lf-small">${delta != null ? `${delta > 0 ? '▲' : delta < 0 ? '▼' : '='} ${num(Math.abs(delta))} kg desde ${esc(dayLabel(lw.date).toLowerCase())}` : lw ? `Último: ${num(lw.weight)} kg (${esc(dayLabel(lw.date).toLowerCase())})` : 'Pese de manhã, em jejum, para comparar melhor.'}${s.weightGoal && (d.weight || (lw && lw.weight)) ? ` · faltam ${num(Math.abs((d.weight || lw.weight) - s.weightGoal))} kg para a meta` : ''}${bmi ? ` · IMC ${num(bmi)}` : ''}</p>
      ${weightAvg()}
    </section>
    <section class="card lf-card" data-card="medidas">
      <h3>📏 Medidas <span class="muted lf-small">(1x por mês)</span></h3>
      <div class="lf-measures">${[['waist', 'Cintura', 'cm'], ['hip', 'Quadril', 'cm'], ['arm', 'Braço', 'cm'], ['fat', 'Gordura', '%']].map(([k, n, u]) => { const prev = days().filter((x) => x[k] && x.date < V.date).sort((a, b) => b.date.localeCompare(a.date))[0]; return `<label><span>${n}</span><span class="lf-row"><input class="input lf-in-num" inputmode="decimal" data-lf-field="${k}" data-num="1" value="${d[k] ? esc(String(d[k]).replace('.', ',')) : ''}" placeholder="${prev ? esc(String(prev[k]).replace('.', ',')) : '—'}"><small>${u}</small></span>${prev && d[k] ? `<small class="${d[k] < prev[k] ? 'lf-in' : d[k] > prev[k] ? 'lf-out' : 'muted'}">${d[k] < prev[k] ? '▼' : d[k] > prev[k] ? '▲' : '='} ${num(Math.abs(d[k] - prev[k]))}</small>` : ''}</label>`; }).join('')}</div>
    </section>
    <section class="card lf-card" data-card="humor">
      <h3>🙂 Humor e energia</h3>
      <span class="lf-label">Humor</span>${dots('mood', d.mood, MOODS)}
      <span class="lf-label">Energia</span>${dots('energy', d.energy, ENERGY)}
    </section>
    <section class="card lf-card lf-wide" data-card="alimentacao">
      <h3>🍽️ Alimentação</h3>
      ${MEALS.map(([k, n]) => {
        const m = meals[k] || {};
        return `<div class="lf-meal"><span class="lf-label">${n}${m.at ? ` <span class="muted">· ${esc(m.at)}</span>` : ''}</span><input class="input" data-lf-meal="${k}" value="${esc(m.t || '')}" placeholder="O que comeu?" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences"><div class="lf-q">${QUAL.map(([q, e, t]) => `<button type="button" data-lf="mealq" data-k="${k}" data-v="${q}" aria-pressed="${m.q === q}" title="${t}">${e}</button>`).join('')}</div></div>`;
      }).join('')}
      <div class="lf-foodtags" data-card="marcadores"><span class="lf-label">Hoje teve:</span>${FOODTAGS.map(([e, t]) => `<button type="button" class="lf-chip" data-lf="foodtag" data-v="${esc(t)}" aria-pressed="${(d.food || []).includes(t)}">${e} ${t}</button>`).join('')}</div>
      ${(() => { const q = foodScore(7); return q ? `<p class="muted lf-small">Últimos 7 dias: <b>${q.pct}%</b> das refeições marcadas como 🟢 · ${q.n} ${q.n > 1 ? 'refeições' : 'refeição'} avaliada${q.n > 1 ? 's' : ''}${q.tags.length ? ' · ' + q.tags.map(([t, c]) => `${t} ${c}x`).join(', ') : ''}</p>` : ''; })()}
      ${renderFast(d)}
    </section>
    <section class="card lf-card" data-card="movimento">
      <h3>🏃 Movimento</h3>
      <div class="lf-row"><input class="input lf-in-num" type="number" inputmode="numeric" min="0" max="600" data-lf-field="exMin" data-num="1" value="${d.exMin || ''}" placeholder="0"> <span>min</span>
      <select class="input" data-lf-field="exType"><option value="">Tipo</option>${EX.map((x) => `<option${d.exType === x ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
      ${bar((d.exMin || 0) / s.exGoal, 'is-green')}
      <p class="muted lf-small">Meta: ${s.exGoal} min</p>
      ${weekMove()}
    </section>
    <section class="card lf-card" data-card="meditacao">
      <h3>🧘 Meditação</h3>
      <div class="lf-num">${d.medMin || 0} <small>/ ${s.medGoal} min</small></div>
      ${bar((d.medMin || 0) / s.medGoal, 'is-violet')}
      <div class="lf-chips">${Object.entries(MODES).map(([k, m]) => `<button type="button" class="lf-chip" data-lf="medmode" data-v="${k}" aria-pressed="${(s.medMode || 'box') === k}">${m.n}</button>`).join('')}</div>
      <div class="lf-row">${[3, 5, 10, 15, 20].map((n) => `<button type="button" class="btn btn-sm${n === s.medGoal ? ' btn-primary' : ''}" data-lf="timer" data-v="${n}">▶ ${n}</button>`).join('')}<button type="button" class="btn btn-sm btn-ghost" data-lf="add" data-f="medMin" data-v="5" title="Registrar sem timer">+5 min</button></div>
      ${medMonth()}
    </section>
    <section class="card lf-card" data-card="estudo">
      <h3>🎓 Estudos</h3>
      <div class="lf-num">${hm((d.studyMin || 0) / 60)} <small>/ ${hm((s.studyGoal || 30) / 60)}</small></div>
      ${bar((d.studyMin || 0) / (s.studyGoal || 30), 'is-blue')}
      <div class="lf-row"><button type="button" class="btn btn-sm btn-primary" data-lf="timer" data-v="25" data-k="study">▶ Foco 25 min</button><button type="button" class="btn btn-sm" data-lf="add" data-f="studyMin" data-v="15">+15 min</button><button type="button" class="btn btn-sm" data-lf="add" data-f="studyMin" data-v="30">+30 min</button><button type="button" class="btn btn-sm" data-lf="add" data-f="studyMin" data-v="60">+1h</button><button type="button" class="btn btn-sm btn-ghost" data-lf="add" data-f="studyMin" data-v="-15" aria-label="Tirar 15 min">−15</button></div>
      <input class="input" data-lf-goal="course" value="${esc(s.course || '')}" placeholder="Curso ou tema que está estudando" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences">
    </section>
    <section class="card lf-card" data-card="leitura">
      <h3>📖 Leitura</h3>
      <div class="lf-num">${d.readPages || 0} <small>/ ${s.readGoal} págs</small></div>
      ${bar((d.readPages || 0) / s.readGoal, 'is-amber')}
      <div class="lf-row"><button type="button" class="btn btn-sm" data-lf="add" data-f="readPages" data-v="5">+5</button><button type="button" class="btn btn-sm" data-lf="add" data-f="readPages" data-v="10">+10</button><button type="button" class="btn btn-sm" data-lf="add" data-f="readPages" data-v="-5" aria-label="Tirar 5 páginas">−5</button></div>
      ${(() => { const cur = books().filter((b) => b.status === 'lendo'); return cur.length ? `<select class="input" data-lf-current>${cur.map((b) => `<option value="${esc(b.id)}"${b.id === s.currentBook ? ' selected' : ''}>${esc(b.title)}${b.pages ? ` · ${b.read || 0}/${b.pages}` : ''}</option>`).join('')}</select><p class="muted lf-small">As páginas somam no livro selecionado.</p>` : '<button type="button" class="btn btn-sm btn-ghost" data-lf="tab" data-v="livros">+ Cadastrar o livro que está lendo</button>'; })()}
      ${bookEta(s)}
    </section>
  </div>
  <button type="button" class="btn btn-sm btn-ghost lf-customize" data-lf="shareday">📤 Compartilhar meu dia</button>
  ${V.custom ? `<section class="card lf-card"><h3>⚙️ O que aparece no Hoje</h3><div class="lf-chips">${CARDS.map(([k, n]) => `<button type="button" class="lf-chip" data-lf="togglecard" data-v="${k}" aria-pressed="${!hidden.includes(k)}">${n}</button>`).join('')}</div><button type="button" class="btn btn-sm btn-primary" data-lf="custom">Pronto</button></section>` : `<button type="button" class="btn btn-sm btn-ghost lf-customize" data-lf="custom">⚙️ Personalizar o Hoje</button>`}
  ${simpleMode ? `<button type="button" class="card lf-cta" data-lf="simple">☰ Quer mais? Ver o dia completo (sono, peso, comida, meditação, leitura…) →</button>` : `<button type="button" class="card lf-cta" data-lf="tab" data-v="diario">✍️ ${d.journal ? 'Continuar o diário de ' + esc(dayLabel(V.date).toLowerCase()) : 'Escrever o diário de ' + esc(dayLabel(V.date).toLowerCase())} →</button>`}`;
}

function foodScore(n) {
  const keys = Array.from({ length: n }, (_, i) => addDays(todayKey(), -i));
  const map = new Map(days().map((d) => [d.date, d]));
  let g = 0, tot = 0;
  const tc = {};
  keys.forEach((k) => { const d = map.get(k); if (!d) return; Object.values(d.meals || {}).forEach((m) => { if (m && m.q) { tot++; if (m.q === 'b') g++; } }); (d.food || []).forEach((t) => (tc[t] = (tc[t] || 0) + 1)); });
  if (!tot) return null;
  return { pct: Math.round((g / tot) * 100), n: tot, tags: Object.entries(tc).filter(([t]) => ['Fast food', 'Doce', 'Refri', 'Álcool'].includes(t)).sort((a, b) => b[1] - a[1]).slice(0, 3) };
}
/** Jejum: conta desde a última refeição registrada (hora). */
function renderFast(d) {
  const s = settings();
  const f = s.fast || null;
  if (f && f.start) {
    const h = (Date.now() - new Date(f.start).getTime()) / 3600000;
    const goal = f.goal || 16;
    return `<div class="lf-fast" data-card="jejum"><span>⏳ Jejum: <b>${hm(h)}</b> de ${goal}h</span>${bar(h / goal, h >= goal ? 'is-green' : 'is-amber')}<div class="lf-row"><button type="button" class="btn btn-sm" data-lf="fastend">Encerrar jejum</button></div></div>`;
  }
  return `<div class="lf-fast" data-card="jejum"><span class="muted lf-small">Faz jejum intermitente?</span><div class="lf-row">${[12, 14, 16, 18].map((g) => `<button type="button" class="btn btn-sm" data-lf="faststart" data-v="${g}">⏳ ${g}h</button>`).join('')}</div></div>`;
}

function renderDiary() {
  const d = day(V.date);
  const g = d.grat || [];
  const q = V.q.trim().toLowerCase();
  const past = days().filter((x) => x.journal || (x.grat || []).some(Boolean) || x.win)
    .filter((x) => !q || [x.journal, x.win, x.lesson].concat(x.grat || []).join(' ').toLowerCase().includes(q))
    .filter((x) => !V.fm || x.mood === V.fm)
    .filter((x) => !V.ft || (x.tags || []).includes(V.ft))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60);
  return `${dateNav()}
  ${writeStats()}
  ${writeGap()}
  ${intentCheck(d)}
  <section class="card lf-card lf-diary">
    <h3>✍️ Como foi ${esc(dayLabel(V.date).toLowerCase())}?</h3>
    <div class="lf-prompt">💭 <span>${esc(promptOf(addDays(V.date, V.promptN || 0)))}</span><button type="button" class="btn btn-sm btn-ghost" data-lf="useprompt">Responder</button><button type="button" class="btn btn-sm btn-ghost" data-lf="nextprompt" aria-label="Outra pergunta">↻</button>${d.journal ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="copyday">📋 Copiar</button>' : ''}</div>
    <div class="mic-wrap is-area"><textarea class="input" id="lfJournal" data-lf-field="journal" rows="7" placeholder="Escreva livre: o que aconteceu, como se sentiu, o que passou pela cabeça…" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(d.journal || '')}</textarea>${micButton('lfJournal', 'Ditar o diário')}</div>
    <p class="muted lf-small" id="lfWc">${wordsTxt(d.journal)}</p>
    <span class="lf-label">🙏 3 coisas pelas quais sou grato</span>
    ${[0, 1, 2].map((i) => `<input class="input" id="lfGrat${i}" data-lf-grat="${i}" value="${esc(g[i] || '')}" placeholder="${i + 1}." autocorrect="on" spellcheck="true" autocapitalize="sentences">`).join('')}
    <div class="lf-two">
      <label><span class="lf-label">🏆 Vitória do dia</span><input class="input" id="lfWin" data-lf-field="win" value="${esc(d.win || '')}" autocorrect="on" spellcheck="true" autocapitalize="sentences"></label>
      <label><span class="lf-label">💡 O que aprendi</span><input class="input" id="lfLesson" data-lf-field="lesson" value="${esc(d.lesson || '')}" autocorrect="on" spellcheck="true" autocapitalize="sentences"></label>
    </div>
    <label><span class="lf-label">🎯 Intenção para amanhã</span><input class="input" id="lfIntent" data-lf-field="intent" value="${esc(d.intent || '')}" autocorrect="on" spellcheck="true" autocapitalize="sentences"></label>
    <span class="lf-label">Humor</span>${dots('mood', d.mood, MOODS)}
    <span class="lf-label">O que mais marcou o dia?</span>
    <div class="lf-chips">${TAGS.map((t) => `<button type="button" class="lf-chip" data-lf="tag" data-v="${esc(t)}" aria-pressed="${(d.tags || []).includes(t)}">${esc(t)}</button>`).join('')}</div>
  </section>
  ${moodByTag()}
  ${monthTags()}
  ${fold('dia', '📚 Listas e leituras do seu diário', [diaryList('win', '🏆 Suas vitórias', fieldList('win')), diaryList('les', '💡 O que você aprendeu', fieldList('lesson')), diaryList('int', '🎯 Intenções recentes', fieldList('intent')), diaryList('top', '😄 Seus melhores dias', days().filter((x) => x.mood === 5).sort((a, b) => b.date.localeCompare(a.date)).map((x) => [x.date, x.win || (x.journal || '').slice(0, 80) || (x.tags || []).join(', ') || 'Humor no máximo'])), monthWriting(), moodVs(), moodWeekday(), topWords(), weekDigest()])}
  ${moodCalendar()}
  ${(() => { const g = []; days().sort((a, b) => b.date.localeCompare(a.date)).forEach((d) => (d.grat || []).filter(Boolean).forEach((x) => g.push([d.date, x]))); return g.length >= 3 ? `<details class="card lf-card lf-gratline"><summary><b>🙏 Linha do tempo da gratidão</b> <span class="muted lf-small">${g.length} coisas boas</span></summary>${g.slice(0, 60).map(([k, x]) => `<div class="lf-upc"><span class="lf-upc-d">${C.fromDateKey(k).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span><span>${esc(x)}</span></div>`).join('')}</details>` : ''; })()}
  ${memoryCard()}
  ${(() => { const all = []; days().forEach((x) => (x.grat || []).filter(Boolean).forEach((g) => all.push({ g, d: x.date }))); if (all.length < 5) return ''; const pick = all[(Math.floor(Date.now() / 60000) + V.jar) % all.length]; return `<div class="card lf-jar"><span class="lf-label">🫙 Pote da gratidão · ${all.length} coisas boas guardadas</span><span>“${esc(pick.g)}”</span><small class="muted">${C.fromDateKey(pick.d).toLocaleDateString('pt-BR')}</small><button type="button" class="btn btn-sm btn-ghost" data-lf="jar">Tirar outra</button></div>`; })()}
  <div class="lf-past-head"><h3>Entradas anteriores</h3><button type="button" class="btn btn-sm btn-ghost" data-lf="txtdiary">⬇️ .txt</button><input class="input" type="search" id="lfSearch" data-lf-search value="${esc(V.q)}" placeholder="Buscar no diário"></div>
  <div class="lf-chips">${MOODS.map((e, i) => `<button type="button" class="lf-chip" data-lf="fmood" data-v="${i + 1}" aria-pressed="${V.fm === i + 1}" aria-label="Filtrar pelo humor ${i + 1}">${e}</button>`).join('')}</div>
  ${(() => { const used = TAGS.filter((t) => days().some((x) => (x.tags || []).includes(t))); return used.length ? `<div class="lf-chips">${used.map((t) => `<button type="button" class="lf-chip" data-lf="ftag" data-v="${esc(t)}" aria-pressed="${V.ft === t}">${esc(t)}</button>`).join('')}</div>` : ''; })()}
  ${past.length ? `<div class="lf-past">${past.map((x) => `<button type="button" class="card lf-entry" data-lf="goto" data-v="${x.date}"><span class="lf-entry-d">${x.mood ? MOODS[x.mood - 1] + ' ' : ''}${esc(dayLabel(x.date))}${dayLabel(x.date).length < 7 ? ' · ' + C.fromDateKey(x.date).toLocaleDateString('pt-BR') : ''}</span><span class="lf-entry-t">${snippet([x.journal, x.win, x.lesson].concat(x.grat || []).filter(Boolean).join(' · '), q)}</span>${(x.tags || []).length ? `<span class="lf-entry-tags">${x.tags.map((t) => `<i>${esc(t)}</i>`).join('')}</span>` : ''}</button>`).join('')}</div>` : `<p class="muted">${q || V.fm || V.ft ? 'Nada encontrado.' : 'Suas entradas aparecem aqui. Um parágrafo por dia já faz diferença.'}</p>`}`;
}

function finSec() {
  try { return localStorage.getItem('ct-fin-sec') === 'dividas' ? 'dividas' : 'mes'; } catch { return 'mes'; }
}
document.addEventListener('click', (e) => {
  const go = e.target.closest?.('[data-fin-go]');
  const b = e.target.closest?.('[data-fin-sec]');
  if (!go && !b) return;
  try { localStorage.setItem('ct-fin-sec', go ? go.dataset.finGo : b.dataset.finSec); } catch {}
  if (go) return;
  document.activeElement?.blur();
  rerender();
}, true);
function renderFin() {
  const ym = V.month;
  const list = txs().filter((t) => monthOf(t.date) === ym).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const inc = list.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amount, 0);
  const out = list.filter((t) => t.kind !== 'in').reduce((a, t) => a + t.amount, 0);
  const byCat = {};
  list.filter((t) => t.kind !== 'in').forEach((t) => (byCat[t.cat || 'Outros'] = (byCat[t.cat || 'Outros'] || 0) + t.amount));
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const max = cats.length ? cats[0][1] : 1;
  const prevOut = txs().filter((t) => monthOf(t.date) === addMonths(ym, -1) && t.kind !== 'in').reduce((a, t) => a + t.amount, 0);
  const groups = [];
  const fq = V.txq.trim().toLowerCase();
  const shown = list.filter((t) => (!V.txcat || t.cat === V.txcat) && (!fq || `${t.desc} ${t.cat} ${t.amount}`.toLowerCase().includes(fq)));
  shown.forEach((t) => { const g = groups[groups.length - 1]; if (g && g.date === t.date) g.items.push(t); else groups.push({ date: t.date, items: [t] }); });
  const isNow = ym === monthOf(todayKey());
  const fsec = finSec();
  const fnav = `<div class="lf-tabs lf-subtabs meta-nav" role="tablist">${[['mes', '💰 Gastos do mês'], ['dividas', '💸 Dívidas e limite']].map(([k, n]) => `<button type="button" class="lf-tab" data-fin-sec="${k}" aria-selected="${fsec === k}">${n}</button>`).join('')}</div>`;
  if (fsec === 'dividas') return `${fnav}${debtsSection(debtCtx())}`;
  return `${fnav}<div class="lf-datenav">
    <button type="button" class="icon-btn" data-lf="mprev" aria-label="Mês anterior">‹</button>
    <strong>${esc(monthLabel(ym))}</strong>
    <button type="button" class="icon-btn" data-lf="mnext" aria-label="Próximo mês" ${isNow ? 'disabled' : ''}>›</button>
    <button type="button" class="btn btn-sm" data-lf="csv">Baixar CSV</button>
  </div>
  <form class="card lf-card lf-quick" data-lf-form="quick">
    <span class="lf-label">⚡ Lançamento rápido: escreva ou fale</span>
    ${requick()}
    <div class="mic-wrap"><input class="input" id="lfQuick" name="q" placeholder="Ex.: uber 23,50 pix · tv 3000 10x · recebi 1500 freela" autocomplete="off" autocorrect="on" spellcheck="true">${micButton('lfQuick', 'Falar o gasto')}<button class="btn btn-primary" type="submit">Lançar</button></div>
    <p class="muted lf-small" id="lfQuickPv" aria-live="polite"></p>
  </form>
  <div class="lf-stats">
    <div class="card stat"><span class="stat-label">Entradas</span><span class="stat-num lf-in">${brl(inc)}</span></div>
    <div class="card stat"><span class="stat-label">Saídas</span><span class="stat-num lf-out">${brl(out)}</span><span class="stat-sub">${prevOut ? `${out > prevOut ? '▲' : '▼'} ${Math.abs(Math.round(((out - prevOut) / prevOut) * 100))}% vs mês anterior` : '&nbsp;'}</span></div>
    <div class="card stat"><span class="stat-label">Saldo</span><span class="stat-num ${inc - out < 0 ? 'lf-out' : 'lf-in'}">${brl(inc - out)}</span>${inc ? `<span class="stat-sub">${Math.round(((inc - out) / inc) * 100)}% guardado</span>` : ''}</div>
  </div>
  ${finPace(ym, list, inc, out)}
  ${dupWarn(list)}
  ${dailyAvg(ym, out)}
  ${fixedShare(inc)}
  ${renderPlan(ym, list)}
  ${reserveCard(debtCtx(), !!runway(settings()))}
  <form class="card lf-card lf-txform" data-lf-form="tx">
    <div class="lf-seg"><button type="button" data-lf="kind" data-v="out" aria-pressed="${V.kind === 'out'}">Saída</button><button type="button" data-lf="kind" data-v="in" aria-pressed="${V.kind === 'in'}">Entrada</button></div>
    <input class="input" name="amount" inputmode="decimal" placeholder="Valor (R$)" required autocomplete="off">
    <select class="input" name="cat">${CATS[V.kind].map((c) => `<option>${c}</option>`).join('')}</select>
    <input class="input" name="desc" placeholder="Descrição (ex.: mercado, Uber, salário)" autocomplete="on" autocorrect="on" spellcheck="true" autocapitalize="sentences">
    <input class="input" name="date" type="date" value="${isNow ? todayKey() : ym + '-01'}">
    ${V.kind === 'out' ? `<select class="input" name="pay"><option value="">Forma de pagamento</option>${PAYS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><input class="input lf-inst" name="inst" inputmode="numeric" placeholder="Parcelas (1x)">` : ''}
    <button class="btn btn-primary" type="submit">Adicionar</button>
  </form>
  ${renderCard()}
  ${cats.length ? `<section class="card lf-card"><h3>Para onde foi o dinheiro</h3>${cats.map(([c, v]) => `<div class="lf-catrow lf-catpick" role="button" tabindex="0" data-lf="pickcat" data-v="${esc(c)}"><span>${esc(c)}</span><div class="lf-bar is-red"><i style="width:${Math.round((v / max) * 100)}%"></i></div><b>${brl(v)}</b><small class="muted">${out ? Math.round((v / out) * 100) : 0}%</small></div>`).join('')}</section>` : ''}
  ${catMoves(ym, byCat)}
  ${(() => {
    const months = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5));
    const all = txs();
    const data = months.map((m) => { const l = all.filter((t) => monthOf(t.date) === m); return { m, i: l.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amount, 0), o: l.filter((t) => t.kind !== 'in').reduce((a, t) => a + t.amount, 0) }; });
    if (data.filter((x) => x.i || x.o).length < 2) return '';
    const hi = Math.max(...data.map((x) => Math.max(x.i, x.o)), 1);
    return `<section class="card lf-card"><h3>📊 Últimos 6 meses</h3><div class="lf-mbars">${data.map((x) => `<div class="lf-mcol${x.m === ym ? ' is-cur' : ''}"><div class="lf-mpair"><i class="in" style="height:${Math.round((x.i / hi) * 100)}%" title="Entradas ${brl(x.i)}"></i><i class="out" style="height:${Math.round((x.o / hi) * 100)}%" title="Saídas ${brl(x.o)}"></i></div><span>${monthLabel(x.m).slice(0, 3)}</span><small class="${x.i - x.o < 0 ? 'lf-out' : 'lf-in'}">${x.i || x.o ? (x.i - x.o >= 0 ? '+' : '−') + Math.abs(Math.round((x.i - x.o) / 100) / 10).toLocaleString('pt-BR') + 'k' : ''}</small></div>`).join('')}</div><div class="lf-legend"><span><i style="background:var(--green)"></i>Entradas</span><span><i style="background:var(--red)"></i>Saídas</span></div></section>`;
  })()}
  ${(() => { const big = list.filter((t) => t.kind !== 'in').sort((a, b) => b.amount - a.amount).slice(0, 5); return big.length >= 3 ? `<section class="card lf-card"><h3>🔝 Maiores gastos do mês</h3>${big.map((t) => `<div class="lf-bigrow"><span>${esc(t.desc || t.cat)}<small class="muted">${esc(t.cat)} · ${C.fromDateKey(t.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</small></span><b>${brl(t.amount)}</b></div>`).join('')}</section>` : ''; })()}
  ${fold('fin', '📊 Mais análises do mês', [monthFacts(list), byWeek(list), byPlace(list), incomeMix(list), vsAverage(ym, list), yearSoFar(ym)])}
  ${payMix(list)}
  ${rollSuggestion(ym, byCat, settings())}
  ${renderBudget(ym, byCat)}
  ${renderFixed(ym, list)}
  ${renderAnnual(settings())}
  ${renderNetWorth()}
  ${list.length ? `<div class="lf-txfilter"><input class="input" type="search" id="lfTxq" data-lf-txq value="${esc(V.txq)}" placeholder="Buscar lançamento"><select class="input" data-lf-txcat><option value="">Todas as categorias</option>${[...new Set(list.map((t) => t.cat).filter(Boolean))].sort().map((c) => `<option${c === V.txcat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>${V.txcat || fq ? `<p class="muted lf-small">${shown.length} lançamento${shown.length === 1 ? '' : 's'} · ${brl(shown.reduce((a, t) => a + (t.kind === 'in' ? t.amount : -t.amount), 0))}</p>` : ''}` : ''}
  ${groups.length ? groups.map((g) => `<div class="lf-txday"><span class="lf-label">${esc(dayLabel(g.date))} · ${C.fromDateKey(g.date).toLocaleDateString('pt-BR')}</span>${g.items.map((t) => V.editTx === t.id ? `<form class="card lf-tx-edit" data-lf-form="edittx" data-id="${esc(t.id)}">
      <div class="lf-seg"><button type="button" data-lf="editkind" data-v="out" aria-pressed="${t.kind !== 'in'}">Saída</button><button type="button" data-lf="editkind" data-v="in" aria-pressed="${t.kind === 'in'}">Entrada</button></div>
      <input class="input" name="amount" inputmode="decimal" value="${esc(String(t.amount).replace('.', ','))}">
      <select class="input" name="cat">${CATS[t.kind === 'in' ? 'in' : 'out'].concat(CATS[t.kind === 'in' ? 'in' : 'out'].includes(t.cat) ? [] : [t.cat]).map((c) => `<option${c === t.cat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <input class="input" name="desc" value="${esc(t.desc || '')}" autocapitalize="sentences">
      <input class="input" name="date" type="date" value="${t.date}">
      ${t.kind !== 'in' ? `<select class="input" name="pay"><option value="">Forma de pagamento</option>${PAYS.map(([k, n]) => `<option value="${k}"${t.pay === k ? ' selected' : ''}>${n}</option>`).join('')}</select>` : ''}
      <div class="lf-row"><button class="btn btn-sm btn-primary" type="submit">Salvar</button><button type="button" class="btn btn-sm" data-lf="edittx" data-v="">Cancelar</button><button type="button" class="btn btn-sm" data-lf="duptx" data-v="${esc(t.id)}">↻ Repetir hoje</button><span style="flex:1"></span><button type="button" class="btn btn-sm btn-ghost" data-lf="deltx" data-v="${esc(t.id)}">Apagar</button></div>
    </form>` : `<button type="button" class="card lf-tx" data-lf="edittx" data-v="${esc(t.id)}"><span class="lf-tx-cat">${esc(t.cat || '')}${t.fixedId ? ' · fixa' : ''}${t.pay ? ' · ' + payName(t.pay) : ''}</span><span class="lf-tx-desc">${esc(t.desc || '')}</span><b class="${t.kind === 'in' ? 'lf-in' : 'lf-out'}">${t.kind === 'in' ? '+' : '−'} ${brl(t.amount)}</b><span class="lf-tx-go" aria-hidden="true">›</span></button>`).join('')}</div>`).join('') : list.length ? '<p class="muted">Nada encontrado com esse filtro.</p>' : '<p class="muted">Nenhum lançamento neste mês. Anote cada gasto na hora: leva 5 segundos e mostra para onde o dinheiro vai.</p>'}`;
}

function noSpend(list, upTo) {
  const spent = new Set(list.filter((t) => t.kind !== 'in' && Number(t.date.slice(8)) <= upTo).map((t) => t.date));
  return spent.size >= 3 ? ` <span class="muted">· ${upTo - spent.size} dia${upTo - spent.size === 1 ? '' : 's'} sem gasto neste mês.</span>` : '';
}
/** Gastos que se repetem, para lançar de novo em um toque. */
function requick() {
  const m = new Map();
  txs().filter((t) => t.kind !== 'in' && t.desc && !t.inst && !t.fixedId).sort((a, b) => a.date.localeCompare(b.date)).forEach((t) => { const k = t.desc.toLowerCase(); const x = m.get(k) || { n: 0 }; m.set(k, { n: x.n + 1, t }); });
  const top = [...m.values()].filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 4);
  return top.length ? `<div class="lf-ideas">${top.map(({ t }) => `<button type="button" class="chip" data-lf="requick" data-v="${esc(`${t.desc} ${String(t.amount).replace('.', ',')}${t.pay ? ' ' + payName(t.pay).toLowerCase() : ''}`)}">↻ ${esc(t.desc)} · ${brl(t.amount)}</button>`).join('')}</div>` : '';
}

/** Mesmo valor e descrição duas vezes no mesmo dia: pode ter sido lançado em dobro. */
function dupWarn(list) {
  const seen = new Set();
  const d = list.find((t) => { const k = `${t.date}|${t.kind}|${t.amount}|${(t.desc || '').toLowerCase()}`; if (seen.has(k)) return true; seen.add(k); return false; });
  return d ? `<button type="button" class="card lf-insight" data-lf="edittx" data-v="${esc(d.id)}">👀 Lançado duas vezes em ${C.fromDateKey(d.date).toLocaleDateString('pt-BR')}? <b>${esc(d.desc || d.cat)} · ${brl(d.amount)}</b>. Toque para conferir.</button>` : '';
}

const outs = (l) => l.filter((t) => t.kind !== 'in');
const total = (l) => l.reduce((a, t) => a + t.amount, 0);
const box = (title, body) => `<section class="card lf-card"><h3>${title}</h3>${body}</section>`;
const line2 = (a, b) => `<div class="lf-bigrow"><span>${a}</span><b>${b}</b></div>`;

/** Resumo do mês em números simples. */
function monthFacts(list) {
  const o = outs(list);
  if (o.length < 3) return '';
  const rows = [];
  rows.push(line2(`${o.length} lançamentos de saída · valor médio`, brl(total(o) / o.length)));
  const byDay = new Map();
  o.forEach((t) => byDay.set(t.date, (byDay.get(t.date) || 0) + t.amount));
  const [bd, bv] = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  rows.push(line2(`Dia que mais saiu: ${C.fromDateKey(bd).toLocaleDateString('pt-BR')}`, brl(bv)));
  const we = total(o.filter((t) => [0, 6].includes(C.fromDateKey(t.date).getDay())));
  if (total(o)) rows.push(line2('No fim de semana', `${brl(we)} <small class="muted">(${Math.round((we / total(o)) * 100)}%)</small>`));
  return box('🧮 Números do mês', rows.join('') + '<button type="button" class="btn btn-sm btn-ghost" data-lf="copyfin">📋 Copiar resumo do mês</button>');
}
function byWeek(list) {
  const o = outs(list);
  const w = [0, 0, 0, 0, 0];
  o.forEach((t) => (w[Math.min(4, Math.floor((Number(t.date.slice(8)) - 1) / 7))] += t.amount));
  if (w.filter(Boolean).length < 2) return '';
  const hi = Math.max(...w);
  return box('🗓️ Por semana do mês', w.map((v, i) => (v ? `<div class="lf-catrow"><span>${['1 a 7', '8 a 14', '15 a 21', '22 a 28', '29 ao fim'][i]}</span><div class="lf-bar is-blue"><i style="width:${Math.round((v / hi) * 100)}%"></i></div><b>${brl(v)}</b></div>` : '')).join(''));
}
function byPlace(list) {
  const m = new Map();
  outs(list).filter((t) => (t.desc || '').trim()).forEach((t) => { const k = t.desc.trim().toLowerCase(); const x = m.get(k) || { name: t.desc.trim(), v: 0, n: 0 }; x.v += t.amount; x.n += 1; m.set(k, x); });
  const top = [...m.values()].filter((x) => x.n >= 2).sort((a, b) => b.v - a.v).slice(0, 5);
  return top.length ? box('🔁 Onde você voltou a gastar', top.map((x) => line2(`${esc(x.name)} <small class="muted">${x.n}x</small>`, brl(x.v))).join('')) : '';
}
function incomeMix(list) {
  const m = {};
  list.filter((t) => t.kind === 'in').forEach((t) => (m[t.cat || 'Outros'] = (m[t.cat || 'Outros'] || 0) + t.amount));
  const rows = Object.entries(m).sort((a, b) => b[1] - a[1]);
  return rows.length > 1 ? box('💵 De onde veio o dinheiro', rows.map(([c, v]) => line2(esc(c), brl(v))).join('')) : '';
}
function vsAverage(ym, list) {
  const past = [1, 2, 3].map((i) => total(outs(txs().filter((t) => monthOf(t.date) === addMonths(ym, -i))))).filter(Boolean);
  const cur = total(outs(list));
  if (past.length < 2 || !cur) return '';
  const m = avg(past);
  return box('⚖️ Contra a sua média', `<p class="lf-small">Saídas deste mês: <b>${brl(cur)}</b>. Média dos ${past.length} meses anteriores: <b>${brl(m)}</b>.${ym === monthOf(todayKey()) ? ' O mês ainda não fechou.' : ` Diferença: <b>${brl(cur - m)}</b>.`}</p>`);
}
function yearSoFar(ym) {
  const y = ym.slice(0, 4);
  const l = txs().filter((t) => t.date.startsWith(y) && monthOf(t.date) <= ym);
  if (new Set(l.map((t) => monthOf(t.date))).size < 2) return '';
  const i = total(l.filter((t) => t.kind === 'in')), o = total(outs(l));
  const cats = {};
  outs(l).forEach((t) => (cats[t.cat || 'Outros'] = (cats[t.cat || 'Outros'] || 0) + t.amount));
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return box(`📅 No ano de ${y}`, line2('Entradas', brl(i)) + line2('Saídas', brl(o)) + line2('Sobra', brl(i - o)) + top.map(([c, v]) => line2(`<small class="muted">${esc(c)}</small>`, brl(v))).join(''));
}
function payMix(list) {
  const out = list.filter((t) => t.kind !== 'in');
  const tot = out.reduce((a, t) => a + t.amount, 0);
  const rows = PAYS.map(([k, n]) => [n, out.filter((t) => t.pay === k).reduce((a, t) => a + t.amount, 0)]).filter(([, v]) => v > 0);
  if (rows.length < 2) return '';
  return `<section class="card lf-card"><h3>💳 Como você pagou</h3>${rows.sort((a, b) => b[1] - a[1]).map(([n, v]) => `<div class="lf-catrow"><span>${n}</span><div class="lf-bar is-blue"><i style="width:${Math.round((v / tot) * 100)}%"></i></div><b>${brl(v)}</b></div>`).join('')}</section>`;
}
function catMoves(ym, byCat) {
  const prev = {};
  const isNow = ym === monthOf(todayKey());
  const lim = isNow ? Number(todayKey().slice(8)) : 31;
  txs().filter((t) => t.kind !== 'in' && monthOf(t.date) === addMonths(ym, -1) && Number(t.date.slice(8)) <= lim).forEach((t) => (prev[t.cat || 'Outros'] = (prev[t.cat || 'Outros'] || 0) + t.amount));
  if (!Object.keys(prev).length) return '';
  const rows = [...new Set([...Object.keys(prev), ...Object.keys(byCat)])].map((c) => [c, (byCat[c] || 0) - (prev[c] || 0)]).filter(([, d]) => Math.abs(d) >= 1).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4);
  return rows.length ? `<section class="card lf-card"><h3>🔀 O que mudou</h3><p class="muted lf-small">Contra ${isNow ? 'o mesmo período do ' : ''}mês anterior.</p>${rows.map(([c, d]) => `<div class="lf-bigrow"><span>${esc(c)}</span><b class="${d > 0 ? 'lf-out' : 'lf-in'}">${d > 0 ? '▲' : '▼'} ${brl(Math.abs(d))}</b></div>`).join('')}</section>` : '';
}
function wordsTxt(t) { const n = String(t || '').trim().split(/\s+/).filter(Boolean).length; return n ? `${n} palavra${n > 1 ? 's' : ''}` : ''; }

function writeStats() {
  const m = monthOf(todayKey());
  const n = days().filter((x) => x.journal && monthOf(x.date) === m).length;
  const seq = streak((x) => !!x.journal);
  return n || seq ? `<p class="muted lf-small">✍️ ${seq} dia${seq === 1 ? '' : 's'} seguido${seq === 1 ? '' : 's'} escrevendo · ${n} neste mês</p>` : '';
}

/** Trecho da entrada; na busca, centra e marca o termo. */
function snippet(text, q) {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return esc(text.slice(0, 180));
  const from = Math.max(0, i - 60);
  return `${from ? '…' : ''}${esc(text.slice(from, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length, from + 180))}`;
}

function moodByTag() {
  const ds = days().filter((x) => x.mood);
  const rows = TAGS.map((t) => { const l = ds.filter((x) => (x.tags || []).includes(t)); return [t, l.length, avg(l.map((x) => x.mood))]; }).filter(([, n]) => n >= 4).sort((a, b) => b[2] - a[2]);
  if (rows.length < 2) return '';
  return `<section class="card lf-card"><h3>🙂 Humor por marcador</h3><p class="muted lf-small">Média dos dias com cada marcador (mínimo de 4 dias). É uma relação, não prova de causa.</p>${rows.map(([t, n, m]) => `<div class="lf-bigrow"><span>${esc(t)} <small class="muted">${n} dias</small></span><b>${MOODS[Math.round(m) - 1]} ${num(m)}</b></div>`).join('')}</section>`;
}

function intentCheck(d) {
  const y = day(addDays(V.date, -1)).intent;
  if (!y) return '';
  return `<div class="card lf-insight">🎯 A intenção era <b>${esc(y)}</b>. Cumpriu?<div class="lf-row">${[['s', '✅ Sim'], ['p', '🟡 Em parte'], ['n', '↩️ Não']].map(([k, n]) => `<button type="button" class="btn btn-sm${d.intentOk === k ? ' btn-primary' : ''}" data-lf="intentok" data-v="${k}" aria-pressed="${d.intentOk === k}">${n}</button>`).join('')}</div></div>`;
}

const dbr = (k) => C.fromDateKey(k).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const thisMonth = () => days().filter((x) => monthOf(x.date) === monthOf(todayKey()));
const nWords = (t) => (String(t || '').trim() ? String(t).trim().split(/\s+/).length : 0);
function diaryList(key, title, entries) {
  if (!entries.length) return '';
  return `<details class="card lf-card lf-dl" data-k="${key}"${V['dl' + key] ? ' open' : ''}><summary><b>${title}</b> <small class="muted">(${entries.length})</small></summary>${entries.slice(0, 12).map(([d, t]) => `<button type="button" class="lf-dlrow" data-lf="goto" data-v="${d}"><small>${dbr(d)}</small><span>${esc(t)}</span></button>`).join('')}</details>`;
}
const fieldList = (f) => days().filter((x) => x[f]).sort((a, b) => b.date.localeCompare(a.date)).map((x) => [x.date, x[f]]);
function monthWriting() {
  const l = thisMonth().filter((x) => x.journal);
  if (l.length < 2) return '';
  const w = l.reduce((a, x) => a + nWords(x.journal), 0);
  const top = l.slice().sort((a, b) => nWords(b.journal) - nWords(a.journal))[0];
  return `<p class="muted lf-small">📝 No mês: <b>${w}</b> palavras · média de ${Math.round(w / l.length)} por dia escrito · mais longo em <button type="button" class="btn btn-sm btn-ghost" data-lf="goto" data-v="${top.date}">${dbr(top.date)}</button></p>`;
}
function moodVs() {
  const prev = monthOf(addDays(todayKey().slice(0, 8) + '01', -1));
  const a = thisMonth().filter((x) => x.mood), b = days().filter((x) => x.mood && monthOf(x.date) === prev);
  if (a.length < 4 || b.length < 4) return '';
  const x = avg(a.map((d) => d.mood)), y = avg(b.map((d) => d.mood));
  return `<p class="muted lf-small">🙂 Humor médio no mês: <b>${num(x)}/5</b> · mês passado: ${num(y)}/5.</p>`;
}
function moodWeekday() {
  const l = days().filter((x) => x.mood);
  if (l.length < 14) return '';
  const names = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const rows = names.map((n, i) => [n, avg(l.filter((x) => C.fromDateKey(x.date).getDay() === i).map((x) => x.mood))]).filter((r) => r[1] != null);
  return `<section class="card lf-card"><h3>📆 Humor por dia da semana</h3>${rows.map(([n, v]) => `<div class="lf-catrow"><span>${n}</span><div class="lf-bar is-green"><i style="width:${Math.round((v / 5) * 100)}%"></i></div><b>${num(v)}</b></div>`).join('')}</section>`;
}
const STOP = new Set('a o e é de do da dos das em no na um uma para pra com que eu me meu minha foi hoje muito mais não sim se por os as ao à mas como isso esse essa este esta dia ter tive estou está estava fiz fazer depois antes também só já vai vou ser era sobre entre quando onde porque pela pelo'.split(' '));
function topWords() {
  const c = {};
  thisMonth().forEach((x) => String(x.journal || '').toLowerCase().split(/[^a-zà-ú]+/).filter((w) => w.length > 3 && !STOP.has(w)).forEach((w) => (c[w] = (c[w] || 0) + 1)));
  const top = Object.entries(c).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return top.length >= 3 ? `<div class="lf-chips">${top.map(([w, n]) => `<button type="button" class="lf-chip" data-lf="qword" data-v="${esc(w)}">${esc(w)} · ${n}</button>`).join('')}</div>` : '';
}
function weekDigest() {
  const l = days().filter((x) => x.date > addDays(todayKey(), -7) && (x.win || x.lesson));
  return l.length ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="copyweek">📋 Copiar vitórias e aprendizados da semana</button>' : '';
}
function writeGap() {
  const l = days().filter((x) => x.journal).map((x) => x.date).sort();
  if (!l.length) return '';
  const d = Math.round((C.fromDateKey(todayKey()) - C.fromDateKey(l[l.length - 1])) / 864e5);
  return d > 2 ? `<p class="lf-small">📓 Faz <b>${d} dias</b> sem escrever. Uma linha já vale.</p>` : '';
}
function monthTags() {
  const m = monthOf(todayKey());
  const c = {};
  days().filter((x) => monthOf(x.date) === m).forEach((x) => (x.tags || []).forEach((t) => (c[t] = (c[t] || 0) + 1)));
  const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return top.length ? `<p class="muted lf-small">🏷️ Este mês marcaram: ${top.map(([t, n]) => `<b>${esc(t)}</b> ${n}x`).join(' · ')}</p>` : '';
}

function dailyAvg(ym, out) {
  if (!out) return '';
  const [y, m] = ym.split('-').map(Number);
  const n = ym === monthOf(todayKey()) ? Number(todayKey().slice(8)) : new Date(y, m, 0).getDate();
  return `<p class="muted lf-small">📆 Média de saídas: <b>${brl(out / n)}</b> por dia.</p>`;
}

function fixedShare(inc) {
  const f = fixedAll(settings()).filter((x) => x.kind !== 'in').reduce((a, x) => a + x.amount, 0);
  return f && inc ? `<p class="muted lf-small">📌 Seus fixos (${brl(f)}) são <b>${Math.round((f / inc) * 100)}%</b> das entradas do mês.</p>` : '';
}

/** Ritmo do mês: quanto dá para gastar por dia e dias sem gasto. */
function finPace(ym, list, inc, out) {
  if (ym !== monthOf(todayKey()) || !inc) return '';
  const now = new Date();
  const left = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const rest = inc - out;
  return `<div class="card lf-insight lf-pace">${rest > 0 ? `💡 Sobram <b>${brl(rest)}</b> para ${left} dia${left > 1 ? 's' : ''}: até <b>${brl(rest / left)}</b> por dia.` : `⚠️ As saídas do mês já passaram as entradas em <b>${brl(-rest)}</b>.`}${noSpend(list, now.getDate())}</div>`;
}

function renderBudget(ym, byCat) {
  const s = settings();
  const budget = s.budget && typeof s.budget === 'object' ? s.budget : {};
  const cats = CATS.out.filter((c) => budget[c] > 0);
  const totalB = cats.reduce((a, c) => a + budget[c], 0);
  const totalS = cats.reduce((a, c) => a + (byCat[c] || 0), 0);
  const isNow = ym === monthOf(todayKey());
  const dim = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
  const elapsed = isNow ? new Date().getDate() / dim : 1;
  if (V.budgetEdit) {
    return `<section class="card lf-card"><h3>🎯 Orçamento mensal por categoria</h3><p class="muted lf-small">Deixe em branco o que não quiser limitar.</p>
      <div class="lf-goals">${CATS.out.map((c) => `<label class="lf-goal"><span>${esc(c)}</span><span class="lf-row"><small>R$</small><input class="input lf-in-num" inputmode="decimal" data-lf-budget="${esc(c)}" value="${budget[c] ? esc(String(budget[c]).replace('.', ',')) : ''}"></span></label>`).join('')}</div>
      <button type="button" class="btn btn-primary" data-lf="budgetedit">Pronto</button></section>`;
  }
  if (!cats.length) return `<button type="button" class="card lf-cta" data-lf="budgetedit">🎯 Definir orçamento do mês por categoria →</button>`;
  return `<section class="card lf-card"><div class="lf-hrow"><h3>🎯 Orçamento</h3><button type="button" class="btn btn-sm" data-lf="budgetedit">Editar</button></div>
    <div class="lf-catrow lf-budget-total"><span>Total</span>${bar(totalS / totalB, totalS > totalB ? 'is-red' : totalS > totalB * elapsed ? 'is-amber' : 'is-green')}<b>${brl(totalS)} <small class="muted">/ ${brl(totalB)}</small></b></div>
    ${cats.map((c) => { const sp = byCat[c] || 0; const r = sp / budget[c]; return `<div class="lf-catrow"><span>${esc(c)}</span>${bar(r, r > 1 ? 'is-red' : r > Math.max(0.8, elapsed) ? 'is-amber' : 'is-green')}<b class="${r > 1 ? 'lf-out' : ''}">${brl(sp)} <small class="muted">/ ${brl(budget[c])}</small></b></div>`; }).join('')}
    ${isNow && totalB > totalS ? `<p class="muted lf-small">Dá para gastar ${brl((totalB - totalS) / Math.max(1, dim - new Date().getDate() + 1))} por dia até o fim do mês.</p>` : ''}
  </section>`;
}

function renderNetWorth() {
  const s = settings();
  const accs = (Array.isArray(s.accounts) ? s.accounts : []).filter((a) => a && a.id);
  const snaps = items().filter((x) => x.type === 'nw').sort((a, b) => a.date.localeCompare(b.date));
  const ym = monthOf(todayKey());
  const cur = snaps.find((x) => x.id === 'nw-' + ym) || { bal: {} };
  const bal = (a) => (cur.bal || {})[a.id] != null ? cur.bal[a.id] : (snaps.filter((x) => (x.bal || {})[a.id] != null).pop() || { bal: {} }).bal[a.id] || 0;
  const total = accs.reduce((t, a) => t + (a.debt ? -1 : 1) * bal(a), 0);
  const series = snaps.slice(-12).map((x) => ({ k: x.date, v: accs.reduce((t, a) => t + (a.debt ? -1 : 1) * ((x.bal || {})[a.id] || 0), 0) }));
  const prev = series.length > 1 ? series[series.length - 2].v : null;
  return `<section class="card lf-card">
    <div class="lf-hrow"><h3>💼 Patrimônio</h3><b class="lf-num-sm ${total < 0 ? 'lf-out' : ''}">${brl(total)}${prev != null ? ` <small class="${total >= prev ? 'lf-in' : 'lf-out'}">${total >= prev ? '▲' : '▼'} ${brl(Math.abs(total - prev))}</small>` : ''}</b></div>
    ${accs.length ? accs.map((a) => `<div class="lf-acc"><span>${a.debt ? '🔻' : '🏦'} ${esc(a.name)}${a.debt ? ' <small class="muted">dívida</small>' : ''}</span><input class="input lf-in-num" inputmode="decimal" data-lf-acc="${esc(a.id)}" value="${bal(a) ? esc(String(bal(a)).replace('.', ',')) : ''}" placeholder="0,00"><button type="button" class="icon-btn" data-lf="delacc" data-v="${esc(a.id)}" aria-label="Remover conta">×</button></div>`).join('') : '<p class="muted lf-small">Cadastre contas, investimentos e dívidas e atualize os saldos uma vez por mês para ver seu patrimônio crescer.</p>'}
    ${(() => { const rw = runway(s); return rw ? `<p class="lf-small">🛟 Reserva cobre <b>${num(rw.months, 1)} meses</b> de custo de vida (média de ${brl(rw.per)}/mês nos últimos 3 meses).</p>` : ''; })()}
    ${series.length >= 2 ? svgLine(series, { color: 'var(--green)', fmt: (v) => brl(v).replace(',00', '') }) : ''}
    <form class="lf-row" data-lf-form="acc"><input class="input" name="name" placeholder="Conta (ex.: Nubank, Tesouro, Cartão)" required autocomplete="off" autocapitalize="words"><label class="lf-check"><input type="checkbox" name="debt"> dívida</label><button class="btn btn-sm" type="submit">+ Conta</button></form>
  </section>`;
}

/** Fixos + salário (o salário é um fixo de entrada especial). */
function fixedAll(s) {
  const f = (Array.isArray(s.fixed) ? s.fixed : []).filter((x) => x && x.id);
  return s.salary && s.salary.amount > 0 ? [{ id: 'salary', desc: 'Salário', amount: s.salary.amount, day: s.salary.day || 5, cat: 'Salário', kind: 'in', salary: true }].concat(f) : f;
}
const NEEDS = ['Mercado', 'Transporte', 'Moradia', 'Contas', 'Saúde', 'Educação'];
const WANTS = ['Alimentação', 'Lazer', 'Compras', 'Assinaturas', 'Presentes', 'Outros'];
const annualOf = (s) => (Array.isArray(s.annual) ? s.annual : []).filter((x) => x && x.id && x.amount > 0);
function provisionMonthly(s) { return annualOf(s).reduce((a, x) => a + x.amount / 12, 0); }
function runway(s) {
  const accs = (Array.isArray(s.accounts) ? s.accounts : []).filter((a) => a && a.id && !a.debt);
  const snaps = items().filter((x) => x.type === 'nw').sort((a, b) => a.date.localeCompare(b.date));
  const bal = (a) => { const sn = snaps.filter((x) => (x.bal || {})[a.id] != null).pop(); return sn ? sn.bal[a.id] : 0; };
  const liquid = accs.reduce((t, a) => t + bal(a), 0);
  const months = [1, 2, 3].map((n) => addMonths(monthOf(todayKey()), -n));
  const spent = txs().filter((t) => t.kind !== 'in' && t.cat !== 'Investimento' && months.includes(monthOf(t.date))).reduce((a, t) => a + t.amount, 0);
  const per = spent / 3;
  return liquid > 0 && per > 0 ? { liquid, per, months: liquid / per, days: Math.round(liquid / (per / 30.4)) } : null;
}
function renderAnnual(s) {
  const list = annualOf(s);
  const t = todayKey(); const cm = Number(t.slice(5, 7));
  const next = (x) => { const m = x.month || 12; return m >= cm ? m - cm : m + 12 - cm; };
  return `<section class="card lf-card"><div class="lf-hrow"><h3>📆 Despesas do ano (provisão)</h3>${list.length ? `<b class="lf-num-sm">${brl(provisionMonthly(s))}<small class="muted">/mês</small></b>` : ''}</div>
    <p class="muted lf-small">IPVA, IPTU, seguro, presentes de Natal, viagem, material escolar… Divida o valor por 12 e guarde todo mês: quando chegar, o dinheiro já está lá.</p>
    ${list.sort((a, b) => next(a) - next(b)).map((x) => `<div class="lf-bigrow"><span>${esc(x.desc)}<small class="muted">${new Date(2026, (x.month || 12) - 1, 1).toLocaleDateString('pt-BR', { month: 'long' })}${next(x) === 0 ? ' · <b class="lf-out">é este mês</b>' : next(x) === 1 ? ' · mês que vem' : ` · em ${next(x)} meses`} · guardar ${brl(x.amount / 12)}/mês</small></span><span class="lf-row"><b>${brl(x.amount)}</b><button type="button" class="icon-btn" data-lf="delannual" data-v="${esc(x.id)}" aria-label="Remover">×</button></span></div>`).join('')}
    <form class="lf-fixedform lf-annualform" data-lf-form="annual"><input class="input" name="desc" placeholder="Ex.: IPVA, presentes de Natal" required autocomplete="off" autocapitalize="sentences"><input class="input" name="amount" inputmode="decimal" placeholder="Valor no ano" required><select class="input" name="month">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${new Date(2026, i, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</option>`).join('')}</select><button class="btn btn-sm" type="submit">+ Adicionar</button></form>
  </section>`;
}
/** Rolar com os imprevistos: sugere cobrir uma categoria estourada com a folga de outra. */
function rollSuggestion(ym, byCat, s) {
  const budget = s.budget || {};
  const over = CATS.out.filter((c) => budget[c] > 0 && (byCat[c] || 0) > budget[c]).map((c) => [c, (byCat[c] || 0) - budget[c]]).sort((a, b) => b[1] - a[1])[0];
  if (!over) return '';
  const slack = CATS.out.filter((c) => c !== over[0] && c !== 'Investimento' && budget[c] > 0 && budget[c] - (byCat[c] || 0) >= over[1]).map((c) => [c, budget[c] - (byCat[c] || 0)]).sort((a, b) => b[1] - a[1])[0];
  if (!slack) return `<div class="card lf-insight">🌧️ ${esc(over[0])} passou ${brl(over[1])} do orçamento. Nenhuma categoria tem folga suficiente: ajuste o plano do mês.</div>`;
  const amt = Math.ceil(over[1] / 10) * 10;
  return `<div class="card lf-insight lf-roll">🌧️ <span>${esc(over[0])} passou ${brl(over[1])} do orçamento. <b>${esc(slack[0])}</b> ainda tem ${brl(slack[1])} livres.</span><button type="button" class="btn btn-sm btn-primary" data-lf="roll" data-from="${esc(slack[0])}" data-to="${esc(over[0])}" data-v="${amt}">Mover ${brl(amt)}</button></div>`;
}

function renderPlan(ym, list) {
  const s = settings();
  const fx = fixedAll(s);
  const budget = s.budget && typeof s.budget === 'object' ? s.budget : {};
  const plan = items().find((x) => x.id === 'plan-' + ym) || {};
  const fixedIn = fx.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount, 0);
  const fixedOut = fx.filter((x) => x.kind !== 'in').reduce((a, x) => a + x.amount, 0);
  const fixedByCat = {}; fx.filter((x) => x.kind !== 'in').forEach((x) => (fixedByCat[x.cat] = (fixedByCat[x.cat] || 0) + x.amount));
  const varBudget = CATS.out.filter((c) => c !== 'Investimento').reduce((a, c) => a + Math.max(0, (budget[c] || 0) - (fixedByCat[c] || 0)), 0);
  const fixedInv = fixedByCat.Investimento || 0;
  const extraIn = Number(plan.extraIn) || 0;
  const pIn = fixedIn + extraIn;
  const prov = provisionMonthly(s);
  const pOut = fixedOut - fixedInv + varBudget + prov;
  const invPlan = Math.max(budget.Investimento || 0, fixedInv);
  const debt = debtsForMonth(debtCtx(), ym);
  const debtPlan = debt?.plan || 0;
  const unassigned = pIn - pOut - debtPlan - Math.max(invPlan, s.saveGoalPct ? (pIn * s.saveGoalPct) / 100 : 0);
  const rw = runway(s);
  const rIn = list.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amount, 0);
  // Pagamento de dívida lançado como gasto já aparece na linha Dívidas.
  const debtIds = new Set((Array.isArray(s.debts) ? s.debts : []).map((d) => d.id));
  const rOut = list.filter((t) => t.kind !== 'in' && t.cat !== 'Investimento' && !debtIds.has(t.debtId)).reduce((a, t) => a + t.amount, 0);
  const saveGoal = s.saveGoalPct ? (pIn * s.saveGoalPct) / 100 : 0;
  const sal = s.salary || {};
  const salPaid = list.find((t) => t.fixedId === 'salary');
  const split = { n: 0, w: 0, i: 0 };
  list.filter((t) => t.kind !== 'in').forEach((t) => { if (t.cat === 'Investimento') split.i += t.amount; else if (NEEDS.includes(t.cat)) split.n += t.amount; else split.w += t.amount; });
  const base = rIn || pIn;
  if (V.planEdit) {
    return `<section class="card lf-card lf-plan"><h3>🧮 Planejamento do mês</h3>
      <div class="lf-goals">
        <label class="lf-goal"><span>💼 Salário líquido fixo</span><span class="lf-row"><small>R$</small><input class="input lf-in-num" inputmode="decimal" data-lf-sal="amount" value="${sal.amount ? esc(String(sal.amount).replace('.', ',')) : ''}" placeholder="0,00"></span></label>
        <label class="lf-goal"><span>Dia do pagamento</span><span class="lf-row"><input class="input lf-in-num" inputmode="numeric" data-lf-sal="day" value="${sal.day || ''}" placeholder="5"></span></label>
        <label class="lf-goal"><span>Outras entradas previstas em ${esc(monthLabel(ym).split(' ')[0])}</span><span class="lf-row"><small>R$</small><input class="input lf-in-num" inputmode="decimal" data-lf-plan="extraIn" value="${extraIn ? esc(String(extraIn).replace('.', ',')) : ''}" placeholder="freela, 13º…"></span></label>
        <label class="lf-goal"><span>Meta de guardar</span><span class="lf-row"><input class="input lf-in-num" inputmode="decimal" data-lf-goal="saveGoalPct" value="${s.saveGoalPct || ''}" placeholder="20"><small>% das entradas</small></span></label>
      </div>
      <p class="muted lf-small">Contas fixas e receitas fixas ficam em “Fixos do mês”. O orçamento por categoria cobre os gastos variáveis (o que já é fixo na categoria é descontado para não contar duas vezes).</p>
      <div class="lf-row"><button type="button" class="btn btn-sm" data-lf="budgetavg">Orçamento = média dos últimos 3 meses</button><button type="button" class="btn btn-sm" data-lf="budget503020">Sugerir 50/30/20 pelo salário</button><span style="flex:1"></span><button type="button" class="btn btn-sm btn-primary" data-lf="planedit">Pronto</button></div>
    </section>`;
  }
  if (!sal.amount && !pIn && !pOut) return `<button type="button" class="card lf-cta" data-lf="planedit">🧮 Planejar o mês: salário fixo, entradas e saídas previstas →</button>`;
  const row = (label, prev, real, tone) => `<div class="lf-planrow"><span>${label}</span><div class="lf-planbars"><div class="lf-bar ${tone}"><i style="width:${prev ? Math.min(100, Math.round((real / prev) * 100)) : 0}%"></i></div></div><b>${brl(real)} <small class="muted">/ ${brl(prev)}</small></b></div>`;
  return `<section class="card lf-card lf-plan">
    <div class="lf-hrow"><h3>🧮 Planejamento de ${esc(monthLabel(ym).split(' ')[0])}</h3><button type="button" class="btn btn-sm" data-lf="planedit">Editar</button></div>
    ${sal.amount ? `<div class="lf-salary"><span>💼 Salário fixo <b>${brl(sal.amount)}</b> · dia ${sal.day || 5}</span>${salPaid ? '<span class="lf-in lf-small">✓ recebido</span>' : `<button type="button" class="btn btn-sm btn-primary" data-lf="payfixed" data-v="salary">Lançar salário</button>`}</div>` : '<button type="button" class="btn btn-sm btn-ghost" data-lf="planedit">+ Cadastrar salário fixo</button>'}
    ${row('Entradas', pIn, rIn, 'is-green')}
    ${row('Gastos', pOut, rOut, rOut > pOut && pOut ? 'is-red' : 'is-amber')}
    ${debtPlan ? row('Dívidas', debtPlan, debt.paid, 'is-green') + '<p class="muted lf-small plan-debt-note">Parcela definida na aba Dívidas, já descontada da sobra. Se ela também está nos Fixos, está contando duas vezes.</p>' : ''}
    ${debt?.unset ? '<button type="button" class="btn btn-sm btn-ghost plan-debt-set" data-lf="tab" data-v="financas" data-fin-go="dividas">💸 Definir quanto pagar de dívidas por mês →</button>' : ''}
    <p class="muted lf-small">Gastos não incluem o que vai para Investimento: isso conta como guardado.${prov ? ` Inclui ${brl(prov)} de provisão para despesas do ano.` : ''}</p>
    ${pIn ? `<div class="lf-assign ${unassigned < -1 ? 'is-neg' : unassigned > 1 ? 'is-pos' : 'is-zero'}">${unassigned > 1 ? `💡 <b>${brl(unassigned)}</b> ainda sem destino. Dê um trabalho a cada real: orçamento, objetivo ou investimento.` : unassigned < -1 ? `⚠️ O plano usa <b>${brl(-unassigned)}</b> a mais do que entra. Corte em alguma categoria.` : '✅ Cada real tem um destino. Plano fechado.'}</div>` : ''}
    ${rw ? `<div class="lf-assign is-zero">🛟 Fôlego: sua reserva cobre <b>${num(rw.months, 1)} meses</b> do seu custo de vida (${rw.days} dias)${rw.months < 3 ? ' · o ideal é ter de 3 a 6 meses' : rw.months >= 6 ? ' · excelente' : ''}.</div>` : ''}
    <div class="lf-plansum">
      <div><span>Sobra prevista</span><b class="${pIn - pOut - debtPlan < 0 ? 'lf-out' : 'lf-in'}">${brl(pIn - pOut - debtPlan)}</b></div>
      <div><span>Sobra real até agora</span><b class="${rIn - rOut - (debt?.paid || 0) < 0 ? 'lf-out' : 'lf-in'}">${brl(rIn - rOut - (debt?.paid || 0))}</b></div>
      ${saveGoal ? `<div><span>Meta de guardar (${s.saveGoalPct}%)</span><b>${brl(saveGoal)}</b><small class="${pIn - pOut - debtPlan >= saveGoal ? 'lf-in' : 'lf-out'}">${pIn - pOut - debtPlan >= saveGoal ? 'o plano fecha ✓' : `faltam ${brl(saveGoal - (pIn - pOut - debtPlan))} no plano`}</small></div>` : ''}
    </div>
    ${base && rOut ? `<div class="lf-5030"><span class="lf-label">Como o dinheiro foi dividido (ideal 50/30/20)</span><div class="lf-split"><i class="n" style="flex:${split.n || 0.001}"></i><i class="w" style="flex:${split.w || 0.001}"></i><i class="i" style="flex:${split.i || 0.001}"></i><i class="r" style="flex:${Math.max(0.001, base - split.n - split.w - split.i)}"></i></div><div class="lf-legend"><span><i style="background:var(--blue)"></i>Necessidades ${Math.round((split.n / base) * 100)}%</span><span><i style="background:var(--amber)"></i>Desejos ${Math.round((split.w / base) * 100)}%</span><span><i style="background:var(--green)"></i>Investido ${Math.round((split.i / base) * 100)}%</span><span><i style="background:var(--surface-2)"></i>Livre ${Math.max(0, Math.round(((base - split.n - split.w - split.i) / base) * 100))}%</span></div></div>` : ''}
  </section>`;
}

function renderFixed(ym, list) {
  const s = settings();
  const fixed = fixedAll(s);
  const paid = (id) => list.find((t) => t.fixedId === id);
  const pending = fixed.filter((x) => !paid(x.id));
  const total = fixed.filter((x) => x.kind !== 'in').reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const totalIn = fixed.filter((x) => x.kind === 'in').reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const subs = fixed.filter((x) => x.kind !== 'in' && x.cat === 'Assinaturas').reduce((a, x) => a + x.amount, 0);
  return `<section class="card lf-card">
    ${subs ? `<div class="card lf-insight">📺 Suas assinaturas fixas somam <b>${brl(subs)}/mês</b>, ou <b>${brl(subs * 12)} por ano</b>. Vale revisar o que você não usa.</div>` : ''}
    <div class="lf-hrow"><h3>📌 Fixos do mês <span class="muted">${brl(total)} de saída${totalIn ? ` · ${brl(totalIn)} de entrada` : ''}</span></h3>${pending.length > 1 ? `<button type="button" class="btn btn-sm btn-primary" data-lf="payall">Lançar ${pending.length} pendentes</button>` : ''}</div>
    ${fixed.length ? fixed.sort((a, b) => (a.day || 1) - (b.day || 1)).map((x) => { const p = paid(x.id); return `<div class="lf-fixed${p ? ' is-paid' : ''}"><span class="lf-fixed-day">dia ${x.day || 1}</span><span>${esc(x.desc)} <small class="muted">${esc(x.cat || '')}</small></span><b class="${x.kind === 'in' ? 'lf-in' : ''}">${x.kind === 'in' ? '+ ' : ''}${brl(x.amount)}</b>${p ? '<span class="lf-in lf-small">✓ lançada</span>' : `<button type="button" class="btn btn-sm" data-lf="payfixed" data-v="${esc(x.id)}">Lançar</button>`}${x.salary ? '<button type="button" class="icon-btn" data-lf="planedit" aria-label="Editar salário">✎</button>' : `<button type="button" class="icon-btn" data-lf="delfixed" data-v="${esc(x.id)}" aria-label="Remover conta fixa">×</button>`}</div>`; }).join('') : '<p class="muted lf-small">Aluguel, internet, academia, assinaturas… cadastre uma vez e lance todo mês com um toque.</p>'}
    <form class="lf-fixedform" data-lf-form="fixed"><select class="input" name="kind"><option value="out">Saída</option><option value="in">Entrada</option></select><input class="input" name="desc" placeholder="Conta ou receita (ex.: Internet, Salário)" required autocomplete="off" autocapitalize="sentences"><input class="input" name="amount" inputmode="decimal" placeholder="Valor" required><input class="input" name="day" inputmode="numeric" placeholder="Dia" maxlength="2"><select class="input" name="cat">${CATS.out.map((c) => `<option${c === 'Contas' ? ' selected' : ''}>${c}</option>`).join('')}<optgroup label="Entradas">${CATS.in.map((c) => `<option value="${c}">${c} (entrada)</option>`).join('')}</optgroup></select><button class="btn btn-sm" type="submit">+ Adicionar</button></form>
  </section>`;
}

const mondayOf = (key) => { const d = C.fromDateKey(key); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return C.toDateKey(d); };
/** De sexta a domingo, lembra a revisão da semana enquanto ela estiver em branco. */
function weekCta() {
  const t = todayKey();
  if (V.date !== t || ![0, 5, 6].includes(C.fromDateKey(t).getDay())) return '';
  const w = items().find((x) => x.id === 'w-' + mondayOf(t)) || {};
  if (w.good || w.better || w.focus) return '';
  return '<button type="button" class="card lf-cta week-cta" data-lf="tab" data-v="semana" data-week-go>🧭 Revisão da semana em 5 minutos: o que foi bem, o que melhorar e o foco da próxima →</button>';
}
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-week-go]')) setTimeout(() => document.getElementById('lfWk1')?.closest('section').scrollIntoView({ block: 'start' }), 200);
});

/** Lista do que falta configurar para a Central ficar completa. Some quando tudo estiver feito. */
function startList() {
  const s = settings();
  if (s.startOff || V.date !== todayKey()) return '';
  const has = (x) => Array.isArray(x) && x.length > 0;
  const steps = [
    ['Cadastrar salário e contas fixas', !!s.salary?.amount || has(s.fixed), 'data-v="financas" data-fin-go="mes"'],
    ['Anotar dívidas ou meta de limite', has(s.debts) || !!s.limitGoal, 'data-v="financas" data-fin-go="dividas"'],
    ['Escolher uma meta para 2027', has(s.goals2027), 'data-v="metasp" data-meta-go="ano"'],
    ['Definir os 3 grandes da semana', items().some((x) => x.type === 'week' && (x.big3 || []).some((b) => b && b.t)), 'data-v="semana"'],
  ];
  const n = steps.filter((x) => x[1]).length;
  if (n === steps.length) return '';
  return `<details class="card lf-card start-list"><summary>🚀 Deixar a Central completa · ${n} de ${steps.length}</summary>${steps.map(([t, ok, go]) => (ok ? `<p class="start-step is-done">✓ ${t}</p>` : `<button type="button" class="start-step" data-lf="tab" ${go}>○ ${t} →</button>`)).join('')}<button type="button" class="btn btn-sm btn-ghost" data-start-off>Não mostrar mais</button></details>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-start-off]');
  if (b) { b.closest('.start-list').remove(); saveSettings({ startOff: true }); }
});

/** Aviso no Hoje quando uma categoria passou do orçamento do mês. */
function budgetToday() {
  const t = todayKey();
  if (V.date !== t) return '';
  const budget = settings().budget || {};
  const byCat = {};
  txs().filter((x) => x.kind !== 'in' && monthOf(x.date) === monthOf(t)).forEach((x) => (byCat[x.cat] = (byCat[x.cat] || 0) + x.amount));
  const over = CATS.out.filter((c) => budget[c] > 0 && (byCat[c] || 0) > budget[c] + 0.005).map((c) => [c, byCat[c] - budget[c]]).sort((a, b) => b[1] - a[1]);
  if (!over.length) return '';
  return `<button type="button" class="card lf-insight lf-ppl budget-today" data-lf="tab" data-v="financas" data-fin-go="mes">⚠️ Orçamento estourado: <b>${esc(over[0][0])}</b> passou ${brl(over[0][1])}${over.length > 1 ? ` e mais ${over.length - 1} categoria${over.length > 2 ? 's' : ''}` : ''} →</button>`;
}

/** Nos primeiros 7 dias, resume o mês que acabou para fechar com calma. */
function closeMonth() {
  const t = todayKey();
  if (V.date !== t || Number(t.slice(8)) > 7) return '';
  const prev = addMonths(monthOf(t), -1);
  if (settings().monthClosed === prev) return '';
  const l = txs().filter((x) => monthOf(x.date) === prev);
  if (!l.length) return '';
  const inc = l.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount, 0);
  const out = l.filter((x) => x.kind !== 'in' && x.cat !== 'Investimento').reduce((a, x) => a + x.amount, 0);
  const name = monthLabel(prev).split(' ')[0].toLowerCase();
  return `<section class="card lf-card close-month"><h3>📅 Fechar ${esc(name)}</h3>
    <p class="lf-small">Entrou <b>${brl(inc)}</b>, gastou <b>${brl(out)}</b>, sobrou <b class="${inc - out < 0 ? 'lf-out' : 'lf-in'}">${brl(inc - out)}</b>.</p>
    <div class="lf-row lf-wrap"><button type="button" class="btn btn-sm" data-lf="closemonth" data-v="${prev}">Revisar gastos</button><button type="button" class="btn btn-sm" data-lf="report" data-v="month" data-ym="${prev}">📄 Relatório</button><button type="button" class="btn btn-sm btn-primary" data-lf="monthdone" data-v="${prev}">Fechado ✓</button></div></section>`;
}

/** Hábitos de segunda a domingo; tocar num dia abre o Hoje daquela data para marcar. */
function habitWeek(hs, keys, map) {
  if (!hs.length) return '';
  const t = todayKey();
  const dow = keys.map((k) => C.fromDateKey(k).toLocaleDateString('pt-BR', { weekday: 'narrow' }));
  const rows = hs.map((h) => {
    const n = keys.filter((k) => ((map.get(k) || {}).habits || {})[h.id]).length;
    return `<div class="hw-row"><span class="hw-name">${esc(h.emoji || '✅')} ${esc(h.name)} <small class="muted">${n}/7</small></span>${keys.map((k, i) => { const on = ((map.get(k) || {}).habits || {})[h.id]; return `<button type="button" class="hw-day${on ? ' is-on' : ''}" data-lf="gotohoje" data-v="${k}"${k > t ? ' disabled' : ''} aria-label="${esc(h.name)}, ${esc(dayLabel(k))}${on ? ', feito' : ''}">${on ? '✓' : dow[i]}</button>`; }).join('')}</div>`;
  }).join('');
  return `<section class="card lf-card habit-week"><h3>✅ Hábitos na semana</h3>${rows}<p class="muted lf-small">Toque num dia para marcar.</p></section>`;
}

/** Gasto e peso direto do Hoje, usando os mesmos registros das abas. */
function quickAdd() {
  if (V.date !== todayKey()) return '';
  const w = day(todayKey()).weight;
  return `<details class="card lf-card vida-quick"><summary>➕ Registro rápido: gasto ou peso</summary>
    <form data-lf-form="quick"><div class="mic-wrap"><input class="input" id="lfQuick" name="q" placeholder="uber 23,50 pix" autocomplete="off" autocorrect="on" spellcheck="true">${micButton('lfQuick', 'Falar o gasto')}<button class="btn btn-primary" type="submit">Lançar</button></div><p class="muted lf-small" id="lfQuickPv" aria-live="polite"></p></form>
    <label class="lf-goal"><span>⚖️ Peso de hoje</span><span class="lf-row"><input class="input lf-in-num" id="lfQW" inputmode="decimal" data-lf-now="weight" value="${w ? esc(String(w).replace('.', ',')) : ''}" placeholder="0,0"><small>kg</small></span></label>
  </details>`;
}

function renderWeek() {
  const s = settings();
  const mon = mondayOf(V.date);
  const keys = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const map = new Map(days().map((d) => [d.date, d]));
  const ds = keys.map((k) => map.get(k) || { date: k });
  const prevKeys = keys.map((k) => addDays(k, -7));
  const pds = prevKeys.map((k) => map.get(k) || {});
  const sum = (arr, f) => arr.reduce((a, d) => a + (f(d) || 0), 0);
  const sl = avg(ds.map((d) => sleepHours(d.sleepStart, d.sleepEnd)));
  const slP = avg(pds.map((d) => sleepHours(d.sleepStart, d.sleepEnd)));
  const water = sum(ds, (d) => (d.water || 0) * s.cup) / 1000;
  const med = sum(ds, (d) => d.medMin);
  const pages = sum(ds, (d) => d.readPages);
  const ex = sum(ds, (d) => d.exMin);
  const mood = avg(ds.map((d) => d.mood || null));
  const hs = habitsOf(s);
  const hPct = hs.length ? Math.round((sum(ds, (d) => hs.filter((h) => (d.habits || {})[h.id]).length) / (hs.length * 7)) * 100) : null;
  const spent = txs().filter((t) => t.kind !== 'in' && t.date >= keys[0] && t.date <= keys[6]);
  const spentT = spent.reduce((a, t) => a + t.amount, 0);
  const bycat = {};
  spent.forEach((t) => (bycat[t.cat] = (bycat[t.cat] || 0) + t.amount));
  const top = Object.entries(bycat).sort((a, b) => b[1] - a[1])[0];
  const scored = ds.filter((d) => map.has(d.date)).map((d) => ({ d, sc: dayScore(d, s) })).sort((a, b) => b.sc - a.sc);
  const wins = ds.filter((d) => d.win).map((d) => `<li><b>${esc(dayLabel(d.date))}:</b> ${esc(d.win)}</li>`).join('');
  const lessons = ds.filter((d) => d.lesson).map((d) => `<li><b>${esc(dayLabel(d.date))}:</b> ${esc(d.lesson)}</li>`).join('');
  const w = items().find((x) => x.type === 'week' && x.id === 'w-' + mon) || {};
  const isNow = mon === mondayOf(todayKey());
  const cmpTxt = (a, b, f) => (a != null && b != null && Math.abs(a - b) > 0.05 ? ` <span class="${a > b ? 'lf-in' : 'lf-out'}">${a > b ? '▲' : '▼'} ${f(Math.abs(a - b))}</span>` : '');
  const wkOne = ds.filter((d) => d.one && d.one.done).length;
  const wkOnePrev = pds.filter((d) => d.one && d.one.done).length;
  return `<div class="lf-datenav">
    <button type="button" class="icon-btn" data-lf="wprev" aria-label="Semana anterior">‹</button>
    <strong>Semana de ${C.fromDateKey(keys[0]).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} a ${C.fromDateKey(keys[6]).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</strong>
    <button type="button" class="icon-btn" data-lf="wnext" aria-label="Próxima semana" ${isNow ? 'disabled' : ''}>›</button>
  </div>
  ${(() => { const b3 = (w.big3 || [{}, {}, {}]).concat([{}, {}, {}]).slice(0, 3); return `<section class="card lf-card lf-big3"><h3>⭐ 3 grandes da semana</h3><p class="muted lf-small">As três coisas pessoais que fariam esta semana valer a pena.</p>${b3.map((x, i) => `<div class="lf-row"><button type="button" class="lf-check-btn lf-check-sm" data-lf="big3" data-v="${i}" aria-pressed="${!!x.done}" aria-label="Marcar prioridade ${i + 1} como feita">${x.done ? '✓' : ''}</button><input class="input" id="lfB3${i}" data-lf-big3="${i}" value="${esc(x.t || '')}" placeholder="${['Ex.: jantar com a família sem celular', 'Ex.: correr 3 vezes', 'Ex.: terminar o módulo do curso'][i]}" maxlength="80" autocapitalize="sentences"></div>`).join('')}</section>`; })()}
  <div class="lf-week">${ds.map((d) => { const sc = map.has(d.date) ? dayScore(d, s) : 0; return `<button type="button" class="lf-wday${d.date === todayKey() ? ' is-today' : ''}" data-lf="gotohoje" data-v="${d.date}" style="--p:${Math.round(sc * 100)}"><span>${C.fromDateKey(d.date).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</span><i></i><b>${d.mood ? MOODS[d.mood - 1] : '·'}</b></button>`; }).join('')}</div>
  ${habitWeek(hs, keys, map)}
  ${growWeek({ items }, keys, prevKeys)}
  <div class="lf-stats">
    <div class="card stat"><span class="stat-label">Dias de 1%</span><span class="stat-num">${wkOne}/7${wkOne !== wkOnePrev ? ` <span class="${wkOne > wkOnePrev ? 'lf-in' : 'lf-out'}">${wkOne > wkOnePrev ? '▲' : '▼'} ${Math.abs(wkOne - wkOnePrev)}</span>` : ''}</span><span class="stat-sub">vs semana anterior</span></div>
    <div class="card stat"><span class="stat-label">Sono médio</span><span class="stat-num">${hm(sl)}${cmpTxt(sl, slP, hm)}</span><span class="stat-sub">vs semana anterior</span></div>
    <div class="card stat"><span class="stat-label">Água</span><span class="stat-num">${num(water)} L</span><span class="stat-sub">${num(water / 7)} L/dia</span></div>
    <div class="card stat"><span class="stat-label">Meditação</span><span class="stat-num">${med} min</span></div>
    <div class="card stat"><span class="stat-label">Leitura</span><span class="stat-num">${pages} págs</span></div>
    <div class="card stat"><span class="stat-label">Movimento</span><span class="stat-num">${ex} min</span></div>
    <div class="card stat"><span class="stat-label">Humor</span><span class="stat-num">${mood ? num(mood) + '/5' : '—'}</span></div>
    ${hPct != null ? `<div class="card stat"><span class="stat-label">Hábitos</span><span class="stat-num">${hPct}%</span></div>` : ''}
    <div class="card stat"><span class="stat-label">Gastos</span><span class="stat-num">${brl(spentT)}</span>${top ? `<span class="stat-sub">mais em ${esc(top[0])}</span>` : ''}</div>
  </div>
  ${scored.length && scored[0].sc > 0 ? `<div class="card lf-insight">⭐ Melhor dia: <b>${esc(dayLabel(scored[0].d.date))}</b> (${Math.round(scored[0].sc * 100)}% das metas).${scored.length > 2 ? ` Dia mais fraco: ${esc(dayLabel(scored[scored.length - 1].d.date))} (${Math.round(scored[scored.length - 1].sc * 100)}%).` : ''}</div>` : ''}
  ${wins || lessons ? `<div class="lf-grid">${wins ? `<section class="card lf-card"><h3>🏆 Vitórias da semana</h3><ul class="lf-ul">${wins}</ul></section>` : ''}${lessons ? `<section class="card lf-card"><h3>💡 Aprendizados</h3><ul class="lf-ul">${lessons}</ul></section>` : ''}</div>` : ''}
  ${(() => { const gl = pgoals(s).filter((g) => g.period === 'w'); if (!gl.length) return ''; const r = periodRange('w', mon); const okN = gl.filter((g) => goalState(g, r).ok && METRICS[g.metric].cmp === 'min').length; return `<h3 class="lf-h">🎯 Metas da semana <span class="muted">${okN}/${gl.filter((g) => METRICS[g.metric].cmp === 'min').length} batidas</span></h3><div class="lf-pggrid">${gl.map((g) => goalCard(g, r, false)).join('')}</div>`; })()}
  <section class="card lf-card">
    <h3>🧭 Revisão da semana</h3>
    <label><span class="lf-label">O que foi bem?</span><textarea class="input" id="lfWk1" data-lf-week="good" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(w.good || '')}</textarea></label>
    <label><span class="lf-label">O que eu quero melhorar?</span><textarea class="input" id="lfWk2" data-lf-week="better" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(w.better || '')}</textarea></label>
    <label><span class="lf-label">Foco da próxima semana</span><textarea class="input" id="lfWk3" data-lf-week="focus" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(w.focus || '')}</textarea></label>
    <div class="lf-row"><button type="button" class="btn btn-sm" data-lf="shareweek">Copiar resumo da semana</button><button type="button" class="btn btn-sm btn-primary" data-lf="aiweek">✨ Análise da semana com IA</button></div>
  </section>`;
}

function yearPixels() {
  const y = Number(todayKey().slice(0, 4));
  const map = new Map(days().filter((d) => d.mood).map((d) => [d.date, d.mood]));
  const cols = ['#E5484D', '#F76B15', '#FFC53D', '#8BD17C', '#30A46C'];
  let rows = '';
  for (let m = 0; m < 12; m++) {
    const dim = new Date(y, m + 1, 0).getDate();
    let cells = '';
    for (let dd = 1; dd <= 31; dd++) {
      if (dd > dim) { cells += '<i class="x"></i>'; continue; }
      const k = `${y}-${String(m + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      const v = map.get(k);
      cells += `<i${v ? ` style="background:${cols[v - 1]}"` : ''} title="${k.split('-').reverse().join('/')}${v ? ' · ' + MOODS[v - 1] : ''}"></i>`;
    }
    rows += `<span>${new Date(y, m, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</span><div>${cells}</div>`;
  }
  return `<section class="card lf-card lf-wide"><h3>🟩 Seu ano em humor (${y})</h3><div class="lf-pixels">${rows}</div><div class="lf-legend">${MOODS.map((e, i) => `<span><i style="background:${cols[i]}"></i>${e}</span>`).join('')}</div></section>`;
}

function svgLine(points, { goal = null, color = 'var(--blue)', fmt = (v) => num(v), smooth = false } = {}) {
  const vals = points.filter((p) => p.v != null);
  if (vals.length < 2) return '<p class="muted lf-small">Registre pelo menos 2 dias para ver o gráfico.</p>';
  const W = 320, Hh = 110, P = 8;
  let lo = Math.min(...vals.map((p) => p.v), goal != null ? goal : Infinity), hi = Math.max(...vals.map((p) => p.v), goal != null ? goal : -Infinity);
  if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
  const x = (i) => P + (i / (points.length - 1)) * (W - 2 * P);
  const y = (v) => Hh - P - ((v - lo) / (hi - lo)) * (Hh - 2 * P);
  const path = points.map((p, i) => (p.v == null ? null : [x(i), y(p.v)])).filter(Boolean).map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
  const last = vals[vals.length - 1];
  let ma = '';
  if (smooth && vals.length >= 5) {
    const pts = [];
    points.forEach((p, i) => { const win = points.slice(Math.max(0, i - 6), i + 1).map((q) => q.v).filter((v) => v != null); if (p.v != null && win.length) pts.push([x(i), y(win.reduce((a, b) => a + b, 0) / win.length)]); });
    ma = `<path d="${pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ')}" fill="none" stroke="var(--orange)" stroke-width="2" stroke-dasharray="1 0" opacity="0.9" vector-effect="non-scaling-stroke"/>`;
  }
  return `<svg class="lf-chart" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Gráfico">${ma}
    ${goal != null ? `<line x1="${P}" x2="${W - P}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--muted)" stroke-dasharray="4 4" stroke-width="1"/>` : ''}
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
  </svg><div class="lf-chart-foot"><span>${fmt(vals[0].v)}</span><span>${goal != null ? 'meta ' + fmt(goal) : ''}${ma ? ' · <span style="color:var(--orange)">média 7 dias</span>' : ''}</span><b>${fmt(last.v)}</b></div>`;
}
function svgBars(points, { goal = null, color = 'var(--blue)' } = {}) {
  const vals = points.map((p) => p.v || 0);
  const hi = Math.max(goal || 0, ...vals, 1);
  const W = 320, Hh = 90, gap = 2, bw = (W - gap * (points.length - 1)) / points.length;
  return `<svg class="lf-chart" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Gráfico de barras">
    ${points.map((p, i) => { const h = ((p.v || 0) / hi) * (Hh - 4); return `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${(Hh - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${goal != null && (p.v || 0) >= goal ? color : 'color-mix(in srgb, ' + color + ' 45%, transparent)'}"/>`; }).join('')}
    ${goal != null ? `<line x1="0" x2="${W}" y1="${Hh - (goal / hi) * (Hh - 4)}" y2="${Hh - (goal / hi) * (Hh - 4)}" stroke="var(--muted)" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke"/>` : ''}
  </svg>`;
}
const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null; };

// -----------------------------------------------------------------------------
// O que me faz bem (correlações) e experimentos pessoais
// -----------------------------------------------------------------------------
const OUTCOMES = { mood: ['🙂 Humor', (d) => d.mood || null, 5], energy: ['⚡ Energia', (d) => d.energy || null, 5], nextq: ['😴 Sono da noite seguinte', (d, nx) => (nx && nx.sleepQ) || null, 5] };
function factorsOf(s) {
  const f = [
    ['🏃 Movimento', (d) => (d.exMin || 0) > 0], ['🧘 Meditou', (d) => (d.medMin || 0) > 0], ['📖 Leu', (d) => (d.readPages || 0) > 0], ['🎓 Estudou', (d) => (d.studyMin || 0) > 0],
    ['💧 Meta de água', (d) => (d.water || 0) * s.cup >= s.waterGoal], ['😴 Dormiu o suficiente', (d) => { const h = sleepHours(d.sleepStart, d.sleepEnd); return h == null ? null : h >= sleepNeed(s) - 0.5; }],
    ['✍️ Escreveu no diário', (d) => !!d.journal], ['☀️ Check-in da manhã', (d) => !!d.ckMorning],
  ];
  habitsOf(s).forEach((h) => f.push([`${h.emoji || '✅'} ${h.name}`, (d) => !!(d.habits || {})[h.id]]));
  FOODTAGS.forEach(([e, t]) => f.push([`${e} ${t}`, (d) => (d.food || []).includes(t)]));
  TAGS.forEach((t) => f.push([`🏷️ ${t}`, (d) => (d.tags || []).includes(t)]));
  return f;
}
function effects(outKey) {
  const s = settings();
  const [, get] = OUTCOMES[outKey];
  const map = new Map(days().map((d) => [d.date, d]));
  const ds = days().filter((d) => d.date >= addDays(todayKey(), -120));
  const rows = [];
  for (const [name, fn] of factorsOf(s)) {
    const yes = [], no = [];
    ds.forEach((d) => { const o = get(d, map.get(addDays(d.date, 1))); if (o == null) return; const v = fn(d); if (v == null) return; (v ? yes : no).push(o); });
    if (yes.length >= 3 && no.length >= 3) rows.push({ name, dv: avg(yes) - avg(no), n: yes.length });
  }
  return rows.filter((r) => Math.abs(r.dv) >= 0.2).sort((a, b) => b.dv - a.dv);
}
function renderEffects() {
  const k = V.eff || 'mood';
  const rows = effects(k);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.dv)));
  return `<section class="card lf-card lf-wide"><div class="lf-hrow"><h3>🔬 O que me faz bem</h3><div class="lf-chips">${Object.entries(OUTCOMES).map(([kk, [n]]) => `<button type="button" class="lf-chip" data-lf="eff" data-v="${kk}" aria-pressed="${k === kk}">${n}</button>`).join('')}</div></div>
    <p class="muted lf-small">Compara os dias com e sem cada fator (mínimo de 3 dias de cada) nos últimos 4 meses. Correlação não é prova, mas aponta pistas.</p>
    ${rows.length ? rows.map((r) => `<div class="lf-eff"><span>${esc(r.name)}</span><div class="lf-effbar"><i class="${r.dv > 0 ? 'pos' : 'neg'}" style="width:${Math.round((Math.abs(r.dv) / max) * 50)}%"></i></div><b class="${r.dv > 0 ? 'lf-in' : 'lf-out'}">${r.dv > 0 ? '+' : ''}${num(r.dv)}</b></div>`).join('') : '<p class="muted">Ainda não há dados suficientes. Continue registrando humor, energia e o que fez no dia: em 1 ou 2 semanas aparecem as primeiras pistas.</p>'}
  </section>`;
}
const EXP_METRICS = { mood: ['Humor (1–5)', (d) => d.mood || null, 1], energy: ['Energia (1–5)', (d) => d.energy || null, 1], sleepH: ['Horas de sono', (d) => sleepHours(d.sleepStart, d.sleepEnd), 1], sleepQ: ['Qualidade do sono (1–5)', (d) => d.sleepQ || null, 1], ready: ['Prontidão (0–100)', (d) => readiness(settings(), d.date), 1], spend: ['Gasto do dia (R$)', (d) => txs().filter((t) => t.date === d.date && t.kind !== 'in').reduce((a, t) => a + t.amount, 0), -1], weight: ['Peso (kg)', (d) => d.weight || null, -1] };
function renderExperiments() {
  const list = items().filter((x) => x.type === 'exp').sort((a, b) => b.start.localeCompare(a.start));
  const t = todayKey();
  const map = new Map(days().map((d) => [d.date, d]));
  const card = (e) => {
    const [mn, get, better] = EXP_METRICS[e.metric] || EXP_METRICS.mood;
    const len = e.length || 14;
    const end = addDays(e.start, len - 1);
    const val = (k) => { const d = map.get(k) || { date: k }; return e.metric === 'spend' ? (map.has(k) || txs().some((x) => x.date === k) ? get(d) : null) : get(d); };
    const before = Array.from({ length: len }, (_, i) => val(addDays(e.start, -len + i)));
    const during = Array.from({ length: len }, (_, i) => addDays(e.start, i)).filter((k) => k <= t).map(val);
    const a = avg(before), b = avg(during);
    const dayN = Math.min(len, Math.round((C.fromDateKey(t) - C.fromDateKey(e.start)) / 86400000) + 1);
    const over = t > end;
    const dv = a != null && b != null ? b - a : null;
    const scale = e.metric === 'ready' ? 5 : e.metric === 'spend' ? Math.max(10, (a || 0) * 0.1) : e.metric === 'sleepH' ? 0.25 : e.metric === 'weight' ? 0.3 : 0.3;
    const verdict = dv == null ? 'Sem dados suficientes para comparar ainda.' : Math.abs(dv) < scale ? 'Sem diferença clara até agora.' : dv * better > 0 ? '✅ Melhorou: parece que vale manter.' : '⚠️ Piorou: talvez não seja para você.';
    const f = (x) => (x == null ? '—' : e.metric === 'spend' ? brl(x) : e.metric === 'sleepH' ? hm(x) : num(x));
    return `<div class="card lf-exp${over ? ' is-over' : ''}"><div class="lf-hrow"><b>🧪 ${esc(e.title)}</b><button type="button" class="icon-btn" data-lf="delexp" data-v="${esc(e.id)}" aria-label="Apagar experimento">×</button></div>
      <span class="muted lf-small">${over ? 'Concluído' : `Dia ${Math.max(1, dayN)} de ${len}`} · medindo ${esc(mn)}</span>
      ${bar(dayN / len, over ? 'is-green' : 'is-blue')}
      <div class="lf-plansum"><div><span>Antes (${len} dias)</span><b>${f(a)}</b></div><div><span>${over ? 'Durante' : 'Até agora'}</span><b>${f(b)}</b>${dv != null ? `<small class="${dv * better > 0 ? 'lf-in' : 'lf-out'}">${dv > 0 ? '+' : ''}${f(dv)}</small>` : ''}</div></div>
      <span class="lf-small">${verdict}</span></div>`;
  };
  return `<section class="card lf-card lf-wide"><h3>🧪 Experimentos pessoais</h3>
    <p class="muted lf-small">Teste uma mudança por alguns dias e veja se ela realmente mexe no seu humor, sono, energia, gastos ou peso. A Central compara com o mesmo número de dias antes de começar.</p>
    ${list.length ? `<div class="lf-pggrid">${list.map(card).join('')}</div>` : ''}
    <form class="lf-expform" data-lf-form="exp"><input class="input" name="title" placeholder="Ex.: Sem café depois das 14h, celular fora do quarto" maxlength="60" required autocomplete="off" autocapitalize="sentences"><select class="input" name="metric">${Object.entries(EXP_METRICS).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select><select class="input" name="len"><option value="7">7 dias</option><option value="14" selected>14 dias</option><option value="21">21 dias</option><option value="30">30 dias</option></select><button class="btn btn-primary btn-sm" type="submit">Começar</button></form>
  </section>`;
}

/** Índice de vida do mês (0–100): metas do dia, hábitos, metas do período, roda da vida, poupança e humor. */
function lifeIndex(ym) {
  const s = settings();
  const start = ym + '-01', end = addDays(addMonths(ym, 1) + '-01', -1);
  const ds = days().filter((d) => d.date >= start && d.date <= end);
  if (ds.length < 3) return null;
  const parts = [];
  parts.push([avg(ds.map((d) => dayScore(d, s))), 30]);
  const hs = habitsOf(s);
  if (hs.length) parts.push([ds.reduce((a, d) => a + hs.filter((h) => (d.habits || {})[h.id]).length, 0) / (hs.length * ds.length), 15]);
  const r = periodRange('m', start);
  const gl = pgoals(s).filter((g) => g.period === 'm');
  if (gl.length) parts.push([gl.filter((g) => goalState(g, r).ok).length / gl.length, 15]);
  const wh = items().find((x) => x.id === 'wh-' + ym);
  if (wh) { const v = WHEEL.map(([k]) => wh[k]).filter(Boolean); if (v.length) parts.push([avg(v) / 10, 15]); }
  const tx = txs().filter((t) => monthOf(t.date) === ym);
  const inc = tx.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amount, 0);
  const out = tx.filter((t) => t.kind !== 'in' && t.cat !== 'Investimento').reduce((a, t) => a + t.amount, 0);
  if (inc > 0) parts.push([Math.max(0, Math.min(1, (inc - out) / inc / 0.2)), 15]);
  const mood = avg(ds.map((d) => d.mood || null));
  if (mood != null) parts.push([(mood - 1) / 4, 10]);
  const w = parts.reduce((a, [, x]) => a + x, 0);
  return Math.round((parts.reduce((a, [v, x]) => a + v * x, 0) / w) * 100);
}
function lifeIndexCard() {
  const ym = monthOf(todayKey());
  const months = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5));
  const vals = months.map((m) => ({ m, v: lifeIndex(m) }));
  const cur = vals[vals.length - 1].v;
  const prev = vals.slice(0, -1).filter((x) => x.v != null).pop();
  if (cur == null && !prev) return '';
  return `<section class="card lf-card lf-wide lf-lindex"><div class="lf-hrow"><h3>🌱 Índice de vida</h3><span class="muted lf-small">metas, hábitos, roda da vida, poupança e humor</span></div>
    <div class="lf-energy-top"><div class="lf-ready lf-ready-g" style="--p:${cur || 0}"><span>${cur ?? '—'}</span><small>${esc(monthLabel(ym).split(' ')[0].slice(0, 3))}</small></div>
    <div class="lf-mbars lf-lbars">${vals.map((x) => `<div class="lf-mcol${x.m === ym ? ' is-cur' : ''}"><div class="lf-mpair"><i class="in" style="height:${x.v || 0}%;width:60%;max-width:26px" title="${x.v ?? '—'}"></i></div><span>${monthLabel(x.m).slice(0, 3)}</span><small>${x.v ?? ''}</small></div>`).join('')}</div></div>
    ${cur != null && prev && prev.v != null ? `<p class="lf-small ${cur >= prev.v ? 'lf-in' : 'lf-out'}">${cur >= prev.v ? '▲' : '▼'} ${Math.abs(cur - prev.v)} pontos vs ${esc(monthLabel(prev.m).split(' ')[0])}</p>` : ''}
  </section>`;
}

/** Placar: dívidas, limite, metas do ano e corrida numa olhada. Só o que já tem dado. */
function scoreBoard() {
  const s = settings();
  const debts = Array.isArray(s.debts) ? s.debts : [];
  const total = debts.reduce((a, d) => a + d.total, 0);
  const paid = debts.reduce((a, d) => a + (d.pays || []).reduce((x, p) => x + p.v, 0), 0);
  const limit = (Array.isArray(s.cards) ? s.cards : []).reduce((a, c) => a + c.limit, 0);
  const goals = Array.isArray(s.goals2027) ? s.goals2027 : [];
  const run = runTotals(runCtx());
  const row = (label, value, pct, attrs) => `<button type="button" class="score-row" ${attrs}><span>${label}</span><b>${value}</b>${pct == null ? '' : `<div class="lf-bar is-green"><i style="width:${Math.min(100, Math.max(0, Math.round(pct)))}%"></i></div>`}</button>`;
  const rows = [
    total ? row('💸 Dívidas quitadas', `${Math.round((paid / total) * 100)}%`, (paid / total) * 100, 'data-lf="tab" data-v="financas" data-fin-go="dividas"') : '',
    s.limitGoal ? row('💳 Meta de limite', `${brl(limit)} de ${brl(s.limitGoal)}`, (limit / s.limitGoal) * 100, 'data-lf="tab" data-v="financas" data-fin-go="dividas"') : '',
    goals.length ? row('🌟 Passos nas metas 2027', `${goals.reduce((a, g) => a + (g.steps || 0), 0)} em ${goals.length} meta${goals.length > 1 ? 's' : ''}`, null, 'data-lf="tab" data-v="metasp" data-meta-go="ano"') : '',
    run.sum ? row('🏃 Desafio de corrida', `${num(run.sum)} de ${num(run.goal)} km`, (run.sum / run.goal) * 100, 'data-lf="tab" data-v="metasp" data-meta-go="corrida"') : '',
  ].join('');
  return rows ? `<section class="card lf-card score-board"><h3>📊 Meu placar</h3>${rows}</section>` : '';
}

function renderProgress() {
  const s = settings();
  const n = V.range;
  const keys = Array.from({ length: n }, (_, i) => addDays(todayKey(), i - n + 1));
  const map = new Map(days().map((d) => [d.date, d]));
  const get = (f) => keys.map((k) => ({ k, v: f(map.get(k) || {}) }));
  const weight = get((d) => d.weight || null);
  const sleep = get((d) => sleepHours(d.sleepStart, d.sleepEnd));
  const water = get((d) => (d.water ? (d.water * s.cup) / 1000 : null));
  const mood = get((d) => d.mood || null);
  const score = get((d) => (d.date ? Math.round(dayScore(d, s) * 100) : null));
  const half = Math.floor(n / 2);
  const cmp = (arr) => { const a = avg(arr.slice(half).map((p) => p.v)); const b = avg(arr.slice(0, half).map((p) => p.v)); return { a, b }; };
  const trend = (arr, f, unit, better = 1) => { const { a, b } = cmp(arr); if (a == null) return '<span class="muted">sem dados</span>'; const dv = b != null ? a - b : null; return `<b>${f(a)}${unit}</b>${dv != null && Math.abs(dv) > 0.05 ? ` <span class="${dv * better > 0 ? 'lf-in' : 'lf-out'}">${dv > 0 ? '▲' : '▼'} ${f(Math.abs(dv))}</span>` : ''}`; };
  // pequenos achados: sono x humor
  const pairs = keys.map((k) => map.get(k)).filter((d) => d && d.mood && sleepHours(d.sleepStart, d.sleepEnd) != null);
  const good = avg(pairs.filter((d) => sleepHours(d.sleepStart, d.sleepEnd) >= s.sleepGoal - 0.5).map((d) => d.mood));
  const bad = avg(pairs.filter((d) => sleepHours(d.sleepStart, d.sleepEnd) < s.sleepGoal - 0.5).map((d) => d.mood));
  const insight = good != null && bad != null && good - bad >= 0.4 ? `<div class="card lf-insight">💡 Nos dias em que você dormiu ${s.sleepGoal - 0.5}h ou mais, seu humor foi em média <b>${num(good)}</b> contra <b>${num(bad)}</b> nos outros. O sono está pesando no seu dia.</div>` : '';
  const spent = txs().filter((t) => t.kind !== 'in' && t.date >= keys[0]).reduce((a, t) => a + t.amount, 0);
  const insights = [];
  // humor x marcadores do dia
  const withMood = keys.map((k) => map.get(k)).filter((d) => d && d.mood);
  const tagFx = TAGS.map((t) => { const yes = withMood.filter((d) => (d.tags || []).includes(t)); const no = withMood.filter((d) => !(d.tags || []).includes(t)); return yes.length >= 3 && no.length >= 2 ? { t, dv: avg(yes.map((d) => d.mood)) - avg(no.map((d) => d.mood)), n: yes.length } : null; }).filter(Boolean).sort((a, b) => b.dv - a.dv);
  if (tagFx.length && tagFx[0].dv >= 0.4) insights.push(`😄 Dias marcados com <b>${esc(tagFx[0].t)}</b> têm humor ${num(tagFx[0].dv)} ponto${tagFx[0].dv >= 1.5 ? 's' : ''} acima da média.`);
  if (tagFx.length && tagFx[tagFx.length - 1].dv <= -0.4) insights.push(`🌧️ Dias com <b>${esc(tagFx[tagFx.length - 1].t)}</b> puxam o humor para baixo (${num(tagFx[tagFx.length - 1].dv)}).`);
  // horário de sono
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const sd = keys.map((k) => map.get(k)).filter((d) => d && /^\d{2}:\d{2}$/.test(d.sleepStart || '') && /^\d{2}:\d{2}$/.test(d.sleepEnd || ''));
  if (sd.length >= 4) {
    const beds = sd.map((d) => { const m = toMin(d.sleepStart); return m < 720 ? m + 1440 : m; });
    const wakes = sd.map((d) => toMin(d.sleepEnd));
    const mb = avg(beds); const mw = avg(wakes);
    const dev = Math.sqrt(avg(beds.map((x) => (x - mb) * (x - mb))));
    const fmt = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
    insights.push(`🛏️ Você deita em média às <b>${fmt(mb)}</b> e acorda às <b>${fmt(mw)}</b>${dev > 45 ? `, mas o horário varia ±${Math.round(dev)} min. Regularidade ajuda mais que dormir muito no fim de semana` : dev < 25 ? ', com horário bem regular 👏' : ''}. Para ${s.sleepGoal}h de sono acordando às ${fmt(mw)}, deite às <b>${fmt(mw - s.sleepGoal * 60)}</b>.`);
  }
  // peso: tendência e projeção
  const wp = days().filter((d) => d.weight && d.date >= addDays(todayKey(), -42)).sort((a, b) => a.date.localeCompare(b.date));
  if (wp.length >= 4) {
    const t0 = C.fromDateKey(wp[0].date).getTime();
    const xs = wp.map((d) => (C.fromDateKey(d.date).getTime() - t0) / (7 * 86400000)); const ys = wp.map((d) => d.weight);
    const mx = avg(xs); const my = avg(ys);
    const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / (xs.reduce((a, x) => a + (x - mx) * (x - mx), 0) || 1);
    let txt = `⚖️ Tendência de peso: <b>${slope > 0 ? '+' : ''}${num(slope, 2)} kg por semana</b>`;
    const lastW = ys[ys.length - 1];
    if (s.weightGoal && Math.abs(slope) > 0.05 && Math.sign(s.weightGoal - lastW) === Math.sign(slope)) { const wk = Math.abs((s.weightGoal - lastW) / slope); txt += `. Nesse ritmo, você chega em ${num(s.weightGoal)} kg em cerca de <b>${Math.ceil(wk)} semana${Math.ceil(wk) > 1 ? 's' : ''}</b>`; }
    else if (s.weightGoal && Math.abs(slope) > 0.05) txt += '. Está indo no sentido contrário da meta';
    insights.push(txt + '.');
  }
  // sem nenhum dia registrado, os gráficos só mostram "sem dados": dizer o primeiro passo
  const empty = days().length ? '' : '<section class="card lf-card progress-empty"><h3>🌱 Ainda não há o que comparar</h3><p class="lf-small">Anote hoje a água, o sono ou o humor. Os números desta tela aparecem a partir daí.</p><button type="button" class="btn btn-sm btn-primary" data-lf="tab" data-v="hoje">Registrar no Hoje →</button></section>';
  return `${empty}${settings().simple !== false ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="tab" data-v="metasp">‹ Metas</button>' : ''}${scoreBoard()}<div class="lf-row lf-reportbtns"><button type="button" class="btn btn-sm" data-lf="report" data-v="month">📄 Relatório do mês</button><button type="button" class="btn btn-sm" data-lf="report" data-v="year">📘 Retrospectiva do ano</button></div>
  <div class="lf-datenav"><strong>Últimos</strong>${[7, 30, 90].map((r) => `<button type="button" class="btn btn-sm${V.range === r ? ' btn-primary' : ''}" data-lf="range" data-v="${r}">${r} dias</button>`).join('')}</div>
  ${lifeIndexCard()}
  ${insight}${insights.map((t) => `<div class="card lf-insight">${t}</div>`).join('')}
  <div class="lf-stats">
    <div class="card stat"><span class="stat-label">Sono médio</span><span class="stat-num">${trend(sleep, (v) => hm(v), '', 1)}</span><span class="stat-sub">2ª metade vs 1ª do período</span></div>
    <div class="card stat"><span class="stat-label">Água média</span><span class="stat-num">${trend(water, (v) => num(v, 1), ' L', 1)}</span></div>
    <div class="card stat"><span class="stat-label">Humor médio</span><span class="stat-num">${trend(mood, (v) => num(v), '/5', 1)}</span></div>
    <div class="card stat"><span class="stat-label">Gastos no período</span><span class="stat-num">${brl(spent)}</span></div>
  </div>
  <div class="lf-grid">
    <section class="card lf-card"><h3>⚖️ Peso (kg)</h3>${svgLine(weight, { goal: s.weightGoal, color: 'var(--blue)', fmt: (v) => num(v), smooth: true })}</section>
    <section class="card lf-card"><h3>😴 Sono (h)</h3>${svgBars(sleep, { goal: s.sleepGoal, color: '#7C5CFF' })}<div class="lf-chart-foot"><span>${dayLabel(keys[0])}</span><span>meta ${s.sleepGoal}h</span><span>hoje</span></div></section>
    <section class="card lf-card"><h3>💧 Água (L)</h3>${svgBars(water, { goal: s.waterGoal / 1000, color: 'var(--blue)' })}<div class="lf-chart-foot"><span>${dayLabel(keys[0])}</span><span>meta ${num(s.waterGoal / 1000)} L</span><span>hoje</span></div></section>
    <section class="card lf-card"><h3>🔥 Metas do dia (%)</h3>${svgBars(score, { goal: 100, color: 'var(--green)' })}<div class="lf-chart-foot"><span>${dayLabel(keys[0])}</span><span></span><span>hoje</span></div></section>
    ${renderEffects()}
    ${renderExperiments()}
    ${(() => { const a = achievements(); const got = a.filter((x) => x[3]).length; return `<section class="card lf-card lf-wide"><h3>🏆 Conquistas <span class="muted">${got}/${a.length}</span></h3><div class="lf-badges">${a.map(([e, n, dsc, ok, prog]) => `<div class="lf-badge${ok ? ' is-on' : ''}" title="${esc(dsc)}"><span>${e}</span><b>${esc(n)}</b><small>${ok ? '✓ ' + esc(dsc) : esc(prog)}</small></div>`).join('')}</div></section>`; })()}
    ${yearPixels()}
    <section class="card lf-card lf-wide"><h3>🙂 Humor</h3><div class="lf-moodline">${mood.map((p) => `<span title="${esc(dayLabel(p.k))}" class="${p.v ? '' : 'is-empty'}">${p.v ? MOODS[p.v - 1] : '·'}</span>`).join('')}</div></section>
  </div>`;
}

/** Hábitos atômicos: “não falhe duas vezes”, votos de identidade e recuperações. */
function habitStats(h, ref = todayKey()) {
  const map = new Map(days().map((x) => [x.date, x]));
  const done = (k) => !!((map.get(k) || {}).habits || {})[h.id];
  const marks = [...map.values()].filter((x) => (x.habits || {})[h.id]).map((x) => x.date).sort();
  const since = h.since || marks[0] || ref;
  const y = addDays(ref, -1);
  const risk = !done(ref) && y >= since && !done(y);
  const twice = risk && addDays(y, -1) >= since && !done(addDays(y, -1));
  let recov = 0;
  marks.forEach((k) => { const p = addDays(k, -1); if (p >= since && !done(p) && done(addDays(p, -1))) recov++; });
  return { votes: marks.length, risk, twice, recov, done: done(ref) };
}

function renderHabits() {
  const s = settings();
  const list = habitsOf(s);
  const d = day(V.date);
  const map = new Map(days().map((x) => [x.date, x]));
  const keys = Array.from({ length: 35 }, (_, i) => addDays(todayKey(), i - 34));
  const streakH = (id) => streak((x) => !!(x.habits || {})[id]);
  const pct = (id) => Math.round((keys.slice(-30).filter((k) => ((map.get(k) || {}).habits || {})[id]).length / 30) * 100);
  const doneN = list.filter((h) => (d.habits || {})[h.id]).length;
  return `${dateNav()}
  ${list.length ? `<div class="lf-score card"><div class="lf-ring" style="--p:${Math.round((doneN / list.length) * 100)}"><span>${doneN}/${list.length}</span></div><div><strong>${doneN === list.length ? 'Todos feitos! 🔥' : `Faltam ${list.length - doneN}`}</strong><p class="muted">Hábitos de ${esc(dayLabel(V.date).toLowerCase())}.</p></div></div>` : ''}
  ${renderChallenges()}
  <div class="card lf-insight lf-atomic">⚛️ <b>Método dos hábitos atômicos:</b> comece pela versão de 2 minutos, amarre o hábito a algo que você já faz (“depois de…”) e lembre de quem você quer ser. Falhou um dia? Tudo bem. <b>Só não falhe duas vezes.</b></div>
  ${list.length ? `<div class="lf-hlist">${list.map((h) => { const st = habitStats(h, V.date); return `<section class="card lf-card lf-hcard${st.risk ? ' is-risk' : ''}">
    <div class="lf-hhead"><button type="button" class="lf-check-btn" data-lf="habit" data-v="${esc(h.id)}" aria-pressed="${!!(d.habits || {})[h.id]}" aria-label="Marcar ${esc(h.name)}">${(d.habits || {})[h.id] ? '✓' : ''}</button>
      <strong>${esc(h.emoji || '✅')} ${h.kind === 'break' ? '🚫 ' : ''}${esc(h.name)}</strong>
      <span class="lf-hmeta">🔥 ${streakH(h.id)}d · 🏆 recorde ${bestRun(h.id)}d · ${pct(h.id)}% em 30 dias · 🗳️ ${st.votes} votos${st.recov ? ` · 💪 ${st.recov} volta${st.recov > 1 ? 's' : ''}` : ''}</span>
      <span class="lf-hbtns"><button type="button" class="icon-btn" data-lf="hedit" data-v="${esc(h.id)}" aria-label="Editar hábito">✎</button><button type="button" class="icon-btn" data-lf="delhabit" data-v="${esc(h.id)}" aria-label="Remover hábito">×</button></span></div>
    ${st.risk ? `<p class="lf-small lf-out">⚠️ Ontem passou. ${st.twice ? 'Já são dois dias: volte hoje, nem que seja a versão de 2 minutos.' : 'Não falhe duas vezes: faça hoje, nem que seja a versão de 2 minutos.'}</p>` : ''}
    ${h.identity || h.stack || h.mini ? `<div class="lf-hinfo">${h.identity ? `<span>🪪 Sou uma pessoa que <b>${esc(h.identity)}</b>${st.votes ? ` · ${st.votes} votos` : ''}</span>` : ''}${h.stack ? `<span>🔗 Depois de <b>${esc(h.stack)}</b> → ${h.kind === 'break' ? 'evito ' : ''}<b>${esc(h.name)}</b></span>` : ''}${h.mini ? `<span>⏱️ Versão de 2 min: <b>${esc(h.mini)}</b></span>` : ''}</div>` : ''}
    ${V.hEdit === h.id ? `<form class="lf-hedit" data-lf-form="hedit" data-id="${esc(h.id)}">
      <label><span class="lf-label">🪪 Identidade: sou uma pessoa que…</span><input class="input" name="identity" value="${esc(h.identity || '')}" placeholder="cuida do corpo, estuda todo dia, é calma" maxlength="60" autocapitalize="off"></label>
      <label><span class="lf-label">🔗 Depois de… (algo que você já faz)</span><input class="input" name="stack" value="${esc(h.stack || '')}" placeholder="tomar o café da manhã, escovar os dentes" maxlength="60" autocapitalize="off"></label>
      <label><span class="lf-label">⏱️ Versão de 2 minutos</span><input class="input" name="mini" value="${esc(h.mini || '')}" placeholder="ler 1 página, colocar o tênis" maxlength="60" autocapitalize="off"></label>
      <label><span class="lf-label">Tipo</span><select class="input" name="kind"><option value="build"${h.kind !== 'break' ? ' selected' : ''}>Construir (marco quando faço)</option><option value="break"${h.kind === 'break' ? ' selected' : ''}>Largar (marco quando evito)</option></select></label>
      <div class="lf-row"><button class="btn btn-sm btn-primary" type="submit">Salvar</button><button type="button" class="btn btn-sm" data-lf="hedit" data-v="">Cancelar</button></div>
    </form>` : ''}
    ${habitDay(h.id)}
    <div class="lf-hgrid">${keys.map((k) => `<i class="${((map.get(k) || {}).habits || {})[h.id] ? 'on' : ''}${k === V.date ? ' is-sel' : ''}" title="${esc(dayLabel(k))}"></i>`).join('')}</div>
  </section>`; }).join('')}</div>` : '<p class="muted">Crie os hábitos que você quer construir (ou largar). Marque todo dia e veja a sequência crescer.</p>'}
  <form class="card lf-card lf-hform" data-lf-form="habit">
    <h3>Novo hábito</h3>
    <div class="lf-row"><input class="input lf-emoji" name="emoji" placeholder="🙂" maxlength="4"><input class="input" name="name" placeholder="Ex.: Inglês 15 min, Sem açúcar, Alongar" maxlength="40" required autocomplete="off" autocorrect="on" spellcheck="true" autocapitalize="sentences"><select class="input lf-bcat" name="kind"><option value="build">Construir</option><option value="break">Largar</option></select><button class="btn btn-primary" type="submit">Criar</button></div>
    <div class="lf-ideas">${HABIT_IDEAS.filter(([, n]) => !list.some((h) => h.name === n)).map(([e, n]) => `<button type="button" class="chip" data-lf="habitidea" data-e="${e}" data-v="${esc(n)}">${e} ${esc(n)}</button>`).join('')}</div>
  </form>`;
}

function bookPace(left) {
  if (left <= 0) return '<p class="lf-small lf-in">🏆 Meta de livros do ano batida!</p>';
  const months = 12 - Number(todayKey().slice(5, 7)) + 1;
  return `<p class="muted lf-small">📚 Faltam ${left} livro${left > 1 ? 's' : ''}: cerca de <b>${num(left / months)}</b> por mês até dezembro.</p>`;
}

function pagesRead() {
  const sum = (p) => days().filter((x) => x.date.startsWith(p)).reduce((a, x) => a + (x.readPages || 0), 0);
  const m = sum(todayKey().slice(0, 7)), y = sum(todayKey().slice(0, 4));
  return y ? `<p class="muted lf-small">📄 Páginas lidas: <b>${m}</b> neste mês · <b>${y}</b> no ano.</p>` : '';
}

function bestBook(all) {
  const l = all.filter((b) => b.status === 'lido' && b.rating >= 4 && (b.finishedAt || '').startsWith(todayKey().slice(0, 4))).sort((a, b) => b.rating - a.rating || (b.finishedAt || '').localeCompare(a.finishedAt || ''));
  return l.length ? `<p class="muted lf-small">⭐ Seu destaque do ano: <b>${esc(l[0].title)}</b>.</p>` : '';
}

function renderBooks() {
  const s = settings();
  const all = books();
  const by = (st) => all.filter((b) => b.status === st).sort((a, b) => (b.finishedAt || b.updatedAt || '').localeCompare(a.finishedAt || a.updatedAt || ''));
  const year = todayKey().slice(0, 4);
  const doneYear = all.filter((b) => b.status === 'lido' && (b.finishedAt || '').startsWith(year)).length;
  const goal = s.booksYear || 12;
  const card = (b) => {
    const p = b.pages ? Math.min(1, (b.read || 0) / b.pages) : 0;
    return `<div class="card lf-book">
      <div class="lf-book-main"><strong>${esc(b.title)}</strong>${b.author ? `<span class="muted">${esc(b.author)}</span>` : ''}
      ${b.status === 'lendo' ? `${bar(p, 'is-amber')}<span class="muted lf-small">${b.read || 0}${b.pages ? ` de ${b.pages} páginas · ${Math.round(p * 100)}%` : ' páginas'}${b.pages && (b.read || 0) < b.pages ? ` · faltam ${b.pages - (b.read || 0)}` : ''}</span>` : ''}
      ${b.status === 'lido' ? `<span class="lf-small">${'★'.repeat(b.rating || 0)}${'☆'.repeat(5 - (b.rating || 0))} · terminado em ${b.finishedAt ? C.fromDateKey(b.finishedAt).toLocaleDateString('pt-BR') : '—'}</span>` : ''}</div>
      <div class="lf-book-act">
        ${b.status === 'quero' ? `<button type="button" class="btn btn-sm" data-lf="bookstart" data-v="${esc(b.id)}">Começar</button>` : ''}
        ${b.status === 'lendo' ? `<button type="button" class="btn btn-sm btn-primary" data-lf="bookdone" data-v="${esc(b.id)}">Terminei</button>` : ''}
        ${b.status === 'lido' ? [1, 2, 3, 4, 5].map((n) => `<button type="button" class="lf-star" data-lf="bookrate" data-v="${esc(b.id)}" data-n="${n}" aria-label="${n} estrelas">${n <= (b.rating || 0) ? '★' : '☆'}</button>`).join('') : ''}
        <button type="button" class="icon-btn" data-lf="delbook" data-v="${esc(b.id)}" aria-label="Apagar livro">×</button>
      </div>
      ${b.status === 'quero' ? '' : `<details class="lf-learn"><summary class="lf-small">💡 ${b.learn ? 'O que aprendi' : 'Anotar o que aprendi'}</summary><form data-lf-form="booklearn" data-v="${esc(b.id)}"><textarea class="input" name="learn" rows="3" maxlength="600" placeholder="A ideia que vou levar comigo" aria-label="O que aprendi com ${esc(b.title)}">${esc(b.learn || '')}</textarea><button type="submit" class="btn btn-sm">Salvar</button></form></details>`}
    </div>`;
  };
  return `<div class="lf-score card">
    <div class="lf-ring" style="--p:${Math.min(100, Math.round((doneYear / goal) * 100))}"><span>${doneYear}</span></div>
    <div><strong>${doneYear} de ${goal} livros em ${year}</strong><p class="muted">Meta do ano: <input class="input lf-in-num lf-inline" type="text" inputmode="numeric" data-lf-goal="booksYear" value="${goal}"> livros</p></div>
  </div>
  ${bookPace(goal - doneYear)}
  ${pagesRead()}
  ${bestBook(all)}
  <form class="card lf-card lf-bookform" data-lf-form="book">
    <input class="input" name="title" placeholder="Título do livro" required autocomplete="off" autocorrect="on" spellcheck="true" autocapitalize="words">
    <input class="input" name="author" placeholder="Autor" autocomplete="off" autocapitalize="words">
    <input class="input" name="pages" inputmode="numeric" placeholder="Nº de páginas">
    <select class="input" name="status"><option value="lendo">Lendo agora</option><option value="quero">Quero ler</option><option value="lido">Já li</option></select>
    <button class="btn btn-primary" type="submit">Adicionar</button>
  </form>
  ${['lendo', 'quero', 'lido'].map((st) => { const l = by(st); return l.length ? `<h3 class="lf-h">${({ lendo: '📖 Lendo', quero: '🔖 Quero ler', lido: '✅ Lidos' })[st]} <span class="muted">${l.length}</span></h3><div class="lf-books">${l.map(card).join('')}</div>` : ''; }).join('')}
  ${all.length ? '' : '<p class="muted">Cadastre o livro que está lendo: as páginas que você marcar em Hoje vão somando no progresso dele.</p>'}`;
}

function goalsSummary(open) {
  if (open.length < 2) return '';
  const next = open.find((g) => g.deadline && g.deadline >= todayKey());
  return `<div class="card lf-insight">🏔️ <b>${open.length}</b> objetivos em andamento${next ? `. Próximo prazo: <b>${esc(next.title)}</b>, ${C.fromDateKey(next.deadline).toLocaleDateString('pt-BR')}` : ''}.</div>`;
}

function renderGoalsLong() {
  const all = goals();
  const open = all.filter((g) => !g.done).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
  const done = all.filter((g) => g.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const t = todayKey();
  const fmtV = (g, v) => (g.kind === 'money' ? brl(v) : `${num(v)}${g.unit ? ' ' + esc(g.unit) : ''}`);
  const card = (g) => {
    const p = g.kind === 'check' ? (g.done ? 1 : 0) : g.target ? Math.min(1, (g.current || 0) / g.target) : 0;
    let pace = '';
    if (!g.done && g.deadline && g.kind !== 'check' && g.target) {
      const daysLeft = Math.round((C.fromDateKey(g.deadline) - C.fromDateKey(t)) / 86400000);
      const rest = g.target - (g.current || 0);
      if (daysLeft < 0) pace = `<span class="lf-out">prazo passou há ${-daysLeft} dia${daysLeft === -1 ? '' : 's'}</span>`;
      else if (rest > 0) { const months = Math.max(1, daysLeft / 30.4); pace = `faltam ${fmtV(g, rest)} em ${daysLeft} dias · <b>${fmtV(g, rest / (daysLeft > 60 ? months : Math.max(1, daysLeft / 7)))}/${daysLeft > 60 ? 'mês' : 'semana'}</b>`; }
    } else if (!g.done && g.deadline) { const dl = Math.round((C.fromDateKey(g.deadline) - C.fromDateKey(t)) / 86400000); pace = dl >= 0 ? `${dl} dias até o prazo` : `<span class="lf-out">prazo passou</span>`; }
    const area = (AREAS.find(([k]) => k === g.area) || [null, ''])[1];
    return `<div class="card lf-goalcard${g.done ? ' is-done' : ''}">
      <div class="lf-hrow"><div><span class="lf-label">${area}</span><strong class="lf-gtitle">${esc(g.title)}</strong></div><button type="button" class="icon-btn" data-lf="delgoal" data-v="${esc(g.id)}" aria-label="Apagar objetivo">×</button></div>
      ${g.kind !== 'check' ? `<div class="lf-num">${fmtV(g, g.current || 0)} <small>/ ${fmtV(g, g.target || 0)} · ${Math.round(p * 100)}%</small></div>${bar(p, g.done ? 'is-green' : g.area === 'dinheiro' ? 'is-green' : 'is-blue')}` : ''}
      ${pace || g.deadline ? `<p class="muted lf-small">${pace}${g.deadline ? ` · prazo ${C.fromDateKey(g.deadline).toLocaleDateString('pt-BR')}` : ''}</p>` : ''}
      ${g.done ? `<p class="lf-in lf-small">✓ Conquistado em ${g.doneAt ? C.fromDateKey(g.doneAt).toLocaleDateString('pt-BR') : ''}</p>` : `<div class="lf-row">${g.kind !== 'check' ? `<input class="input lf-in-num" inputmode="decimal" placeholder="${g.kind === 'money' ? 'R$' : '+'}" data-lf-gadd="${esc(g.id)}"><button type="button" class="btn btn-sm" data-lf="gadd" data-v="${esc(g.id)}">${g.kind === 'money' ? 'Guardar' : 'Somar'}</button>` : ''}<button type="button" class="btn btn-sm btn-primary" data-lf="gdone" data-v="${esc(g.id)}">Conquistei 🎉</button></div>`}
      ${(g.log || []).length ? `<details class="lf-glog"><summary class="muted lf-small">Histórico (${g.log.length})</summary>${g.log.slice(-8).reverse().map((l) => `<span class="lf-small">${C.fromDateKey(l.date).toLocaleDateString('pt-BR')}: ${l.v > 0 ? '+' : ''}${fmtV(g, l.v)}</span>`).join('')}</details>` : ''}
    </div>`;
  };
  return `${renderWheel()}<p class="muted">Objetivos maiores que um dia: juntar dinheiro, correr uma prova, aprender algo, viajar. Registre o avanço e veja o ritmo necessário até o prazo.</p>
  ${goalsSummary(open)}
  ${open.length ? `<div class="lf-goalsgrid">${open.map(card).join('')}</div>` : ''}
  <form class="card lf-card" data-lf-form="goal">
    <h3>Novo objetivo</h3>
    <input class="input" name="title" placeholder="Ex.: Reserva de emergência, Correr 10 km, Viagem para o Japão" required maxlength="80" autocomplete="off" autocorrect="on" spellcheck="true" autocapitalize="sentences">
    <div class="lf-goalform">
      <select class="input" name="area">${AREAS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
      <select class="input" name="kind"><option value="money">Valor em R$</option><option value="num">Número (km, kg, aulas…)</option><option value="check">Sim/não</option></select>
      <input class="input" name="target" inputmode="decimal" placeholder="Meta (ex.: 10.000)">
      <input class="input" name="unit" placeholder="Unidade (ex.: km)" maxlength="12">
      <label class="lf-goal"><span>Prazo</span><input class="input" type="date" name="deadline"></label>
    </div>
    <button class="btn btn-primary" type="submit">Criar objetivo</button>
  </form>
  ${done.length ? `<h3 class="lf-h">🏆 Conquistados <span class="muted">${done.length}</span></h3><div class="lf-goalsgrid">${done.map(card).join('')}</div>` : ''}`;
}

const WHEEL = [['saude', 'Saúde'], ['carreira', 'Carreira'], ['financas', 'Finanças'], ['relac', 'Relacionamento'], ['familia', 'Família'], ['amigos', 'Amigos'], ['lazer', 'Lazer'], ['cresc', 'Crescimento'], ['proposito', 'Propósito']];
function renderWheel() {
  const ym = monthOf(todayKey());
  const all = items().filter((x) => x.type === 'wheel').sort((a, b) => a.date.localeCompare(b.date));
  const cur = all.find((x) => x.id === 'wh-' + ym) || { id: 'wh-' + ym, type: 'wheel', date: ym + '-01' };
  const prev = all.filter((x) => x.id !== cur.id).pop();
  const N = WHEEL.length, R = 90, cx = 120, cy = 115;
  const pt = (i, v) => { const ang = -Math.PI / 2 + (i * 2 * Math.PI) / N; const r = (R * (v || 0)) / 10; return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)]; };
  const poly = (w) => WHEEL.map(([k], i) => pt(i, w[k] || 0).map((n) => n.toFixed(1)).join(',')).join(' ');
  const rated = WHEEL.filter(([k]) => cur[k]).length;
  const low = WHEEL.filter(([k]) => cur[k]).sort((a, b) => cur[a[0]] - cur[b[0]]).slice(0, 2);
  const svg = `<svg viewBox="-48 -4 336 238" class="lf-wheel" role="img" aria-label="Roda da vida">
    ${[2, 4, 6, 8, 10].map((v) => `<polygon points="${WHEEL.map((_, i) => pt(i, v).map((n) => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="var(--border)" stroke-width="1"/>`).join('')}
    ${WHEEL.map((_, i) => { const [x, y] = pt(i, 10); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1"/>`; }).join('')}
    ${prev ? `<polygon points="${poly(prev)}" fill="none" stroke="var(--muted)" stroke-dasharray="3 3" stroke-width="1.5"/>` : ''}
    ${rated ? `<polygon points="${poly(cur)}" fill="color-mix(in srgb, var(--green) 25%, transparent)" stroke="var(--green)" stroke-width="2"/>` : ''}
    ${WHEEL.map(([, n], i) => { const [x, y] = pt(i, 12.2); return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" font-size="9" fill="var(--text-2)">${n}</text>`; }).join('')}
  </svg>`;
  return `<section class="card lf-card lf-wheelcard">
    <div class="lf-hrow"><h3>🎡 Roda da vida · ${esc(monthLabel(ym))}</h3>${prev ? `<span class="muted lf-small">tracejado: ${esc(monthLabel(prev.date.slice(0, 7)))}</span>` : ''}</div>
    <div class="lf-wheelwrap">${svg}<div class="lf-wheelin">${WHEEL.map(([k, n]) => `<label><span>${n}</span><input type="range" min="1" max="10" step="1" value="${cur[k] || 5}" data-lf-wheel="${k}" class="${cur[k] ? '' : 'is-unset'}"><b>${cur[k] || '–'}</b></label>`).join('')}</div></div>
    <p class="muted lf-small">${rated < N ? 'Dê uma nota de 1 a 10 para cada área como ela está hoje. Refaça uma vez por mês.' : `Áreas mais baixas agora: <b>${low.map(([, n]) => n).join(' e ')}</b>. Que tal criar um objetivo para uma delas?`}</p>
  </section>`;
}

function moodCalendar() {
  const ym = monthOf(V.date);
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const pad = (first.getDay() + 6) % 7;
  const dim = new Date(y, m, 0).getDate();
  const map = new Map(days().map((d) => [d.date, d]));
  const cols = ['#E5484D', '#F76B15', '#FFC53D', '#8BD17C', '#30A46C'];
  let cells = '<span></span>'.repeat(pad);
  for (let i = 1; i <= dim; i++) {
    const k = `${ym}-${String(i).padStart(2, '0')}`;
    const d = map.get(k);
    const has = d && (d.journal || d.win || (d.grat || []).some(Boolean));
    cells += `<button type="button" class="lf-calday${k === V.date ? ' is-sel' : ''}${k > todayKey() ? ' is-future' : ''}" data-lf="goto" data-v="${k}" ${k > todayKey() ? 'disabled' : ''} style="${d && d.mood ? `--c:${cols[d.mood - 1]}` : ''}"><span>${i}</span>${has ? '<i></i>' : ''}</button>`;
  }
  return `<section class="card lf-card"><div class="lf-hrow"><h3>📅 ${esc(monthLabel(ym))}</h3><span class="muted lf-small">cor = humor · ponto = escreveu</span></div><div class="lf-cal">${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((x) => `<b>${x}</b>`).join('')}${cells}</div></section>`;
}

function memoryCard() {
  const map = new Map(days().map((d) => [d.date, d]));
  for (const [n, label] of [[365, 'Há 1 ano'], [180, 'Há 6 meses'], [90, 'Há 3 meses'], [30, 'Há 1 mês'], [7, 'Há 1 semana']]) {
    const d = map.get(addDays(V.date, -n));
    if (d && (d.journal || d.win || (d.grat || []).some(Boolean))) {
      const txt = d.journal || d.win || (d.grat || []).filter(Boolean).join(' · ');
      return `<button type="button" class="card lf-memory" data-lf="goto" data-v="${d.date}"><span class="lf-label">🕰️ ${label} você escreveu</span><span>${d.mood ? MOODS[d.mood - 1] + ' ' : ''}${esc(txt.slice(0, 220))}${txt.length > 220 ? '…' : ''}</span></button>`;
    }
  }
  return '';
}

// -----------------------------------------------------------------------------
// Propósito: valores, visão, afirmações, lista da vida; rotinas e desafios
// -----------------------------------------------------------------------------
const VALUES = ['Saúde', 'Família', 'Liberdade', 'Crescimento', 'Disciplina', 'Honestidade', 'Coragem', 'Gratidão', 'Amor', 'Amizade', 'Respeito', 'Excelência', 'Criatividade', 'Aventura', 'Fé', 'Generosidade', 'Humildade', 'Lealdade', 'Paz', 'Prosperidade', 'Propósito', 'Responsabilidade', 'Sabedoria', 'Simplicidade', 'Diversão', 'Equilíbrio', 'Comunidade', 'Legado', 'Autonomia', 'Paciência'];
const AFFIRM = ['Eu escolho o que fazer com as próximas 24 horas.', 'Pequenos passos todos os dias constroem grandes resultados.', 'Eu cuido do meu corpo porque é nele que eu vivo.', 'Eu sou constante, não perfeito.', 'O que eu planto hoje, eu colho amanhã.', 'Eu termino o que começo.', 'Minha energia vai para o que importa.', 'Eu aprendo com cada erro e sigo.', 'Eu sou grato pelo que tenho enquanto construo o que quero.', 'Disciplina é lembrar do que eu quero de verdade.', 'Eu controlo minha atitude, não as circunstâncias.', 'Hoje eu faço o difícil primeiro.', 'Eu mereço descanso, e descansar também é produtivo.', 'Eu sou a média das escolhas que repito.', 'Eu falo com gentileza comigo mesmo.', 'Cada dia é uma nova chance de ser quem eu quero ser.', 'Eu protejo meu tempo e minha paz.', 'Eu prefiro progresso a desculpas.', 'Eu estou exatamente onde preciso estar para dar o próximo passo.', 'O dinheiro é ferramenta: eu decido para onde ele vai.'];
const BUCKET_CATS = [['viagem', '✈️ Viagem'], ['experiencia', '🎢 Experiência'], ['aprender', '🎓 Aprender'], ['conquista', '🏆 Conquista'], ['pessoas', '❤️ Pessoas'], ['coisa', '🎁 Ter']];
const DEFAULT_RT = { manha: [['Beber um copo d’água'], ['Arrumar a cama'], ['5 min de respiração'], ['Revisar a prioridade do dia']], noite: [['Preparar a roupa de amanhã'], ['Desligar telas 30 min antes'], ['Escrever o diário'], ['Ler 10 páginas']] };
const routinesOf = (s) => { const r = s.routines && typeof s.routines === 'object' ? s.routines : null; return r || { manha: DEFAULT_RT.manha.map(([t], i) => ({ id: 'm' + i, t })), noite: DEFAULT_RT.noite.map(([t], i) => ({ id: 'n' + i, t })) }; };
const affirmOf = (s, key) => { const all = AFFIRM.concat(Array.isArray(s.affirm) ? s.affirm : []); const d = C.fromDateKey(key); const n = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000) + (V.aff || 0); return all[((n % all.length) + all.length) % all.length]; };

function routineCard(d, s) {
  const rt = routinesOf(s);
  const done = d.rt || {};
  const block = (k, title) => {
    const steps = rt[k] || [];
    if (!steps.length) return '';
    const n = steps.filter((x) => done[x.id]).length;
    return `<div class="lf-rt"><div class="lf-hrow"><b>${title}</b><span class="muted lf-small">${n}/${steps.length}${n === steps.length ? ' ✓' : ''}</span></div>${steps.map((x) => `<button type="button" class="lf-rtstep" data-lf="rtstep" data-v="${esc(x.id)}" aria-pressed="${!!done[x.id]}"><i>${done[x.id] ? '✓' : ''}</i><span>${esc(x.t)}</span></button>`).join('')}</div>`;
  };
  return `<section class="card lf-card" data-card="rotina"><div class="lf-hrow"><h3>🌅 Rotinas</h3><button type="button" class="btn btn-sm btn-ghost" data-lf="rtedit">Editar</button></div>
    ${V.rtEdit ? ['manha', 'noite'].map((k) => `<div class="lf-rtedit"><b>${k === 'manha' ? '☀️ Manhã' : '🌙 Noite'}</b>${(rt[k] || []).map((x) => `<div class="lf-row"><span class="lf-rtname">${esc(x.t)}</span><button type="button" class="icon-btn" data-lf="rtdel" data-k="${k}" data-v="${esc(x.id)}" aria-label="Remover passo">×</button></div>`).join('')}<form class="lf-row" data-lf-form="rtadd" data-k="${k}"><input class="input" name="t" placeholder="Novo passo" maxlength="60" autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm" type="submit">+</button></form></div>`).join('') + '<button type="button" class="btn btn-sm btn-primary" data-lf="rtedit">Pronto</button>'
      : `<div class="lf-rtgrid">${block('manha', '☀️ Manhã')}${block('noite', '🌙 Noite')}</div>`}
  </section>`;
}

function lettersCard() {
  const t = todayKey();
  const list = items().filter((x) => x.type === 'letter').sort((a, b) => a.openAt.localeCompare(b.openAt));
  return `<section class="card lf-card"><h3>💌 Cartas para o seu eu do futuro</h3>
    <p class="muted lf-small">Escreva para você daqui a alguns meses. A carta fica lacrada até a data e aparece no Hoje quando chegar.</p>
    ${list.map((l) => l.openAt > t ? `<div class="lf-letter is-sealed"><span>🔒 Carta escrita em ${C.fromDateKey(l.writtenAt).toLocaleDateString('pt-BR')}</span><small class="muted">abre em ${C.fromDateKey(l.openAt).toLocaleDateString('pt-BR')}</small></div>` : `<details class="lf-letter"${l.read ? '' : ' open'}><summary>💌 De ${C.fromDateKey(l.writtenAt).toLocaleDateString('pt-BR')} para ${C.fromDateKey(l.openAt).toLocaleDateString('pt-BR')}${l.read ? '' : ' · nova!'}</summary><p>${esc(l.text).replace(/\n/g, '<br>')}</p>${l.read ? '' : `<button type="button" class="btn btn-sm" data-lf="letterread" data-v="${esc(l.id)}">Marcar como lida</button>`}</details>`).join('')}
    <form class="lf-form" data-lf-form="letter"><textarea class="input" name="text" id="lfLetter" rows="4" placeholder="Querido eu do futuro… como você está? Conseguiu aquilo que tanto queria? O que eu espero que você não tenha esquecido…" required autocorrect="on" spellcheck="true" autocapitalize="sentences"></textarea><div class="lf-row"><select class="input lf-bcat" name="when"><option value="3">Abrir em 3 meses</option><option value="6">Em 6 meses</option><option value="12" selected>Em 1 ano</option><option value="60">Em 5 anos</option></select><button class="btn btn-primary btn-sm" type="submit">Lacrar carta</button></div></form>
  </section>`;
}

function renderPurpose() {
  const s = settings();
  const vals = Array.isArray(s.values) ? s.values : [];
  const bucket = items().filter((x) => x.type === 'bucket').sort((a, b) => (a.status === 'feito') - (b.status === 'feito') || (b.doneAt || b.createdAt || '').localeCompare(a.doneAt || a.createdAt || ''));
  const doneN = bucket.filter((b) => b.status === 'feito').length;
  const vscore = days().filter((d) => d.valuesScore && d.date >= addDays(todayKey(), -29));
  return `<section class="card lf-card lf-aff"><span class="lf-label">✨ Afirmação do dia</span><p class="lf-affirm">“${esc(affirmOf(s, todayKey()))}”</p><div class="lf-row"><button type="button" class="btn btn-sm btn-ghost" data-lf="affnext">Outra</button><form class="lf-row lf-grow" data-lf-form="affadd"><input class="input" name="t" placeholder="Escreva uma afirmação sua" maxlength="140" autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm" type="submit">+</button></form></div></section>
  <section class="card lf-card">
    <h3>🧭 Meus valores ${vals.length ? `<span class="muted">${vals.length}/5</span>` : ''}</h3>
    <p class="muted lf-small">Escolha até 5 valores que guiam suas decisões. No check-in da noite você avalia se viveu de acordo com eles.</p>
    <div class="lf-chips">${VALUES.map((v) => `<button type="button" class="lf-chip" data-lf="value" data-v="${esc(v)}" aria-pressed="${vals.includes(v)}" ${!vals.includes(v) && vals.length >= 5 ? 'disabled' : ''}>${esc(v)}</button>`).join('')}</div>
    ${vscore.length >= 3 ? `<p class="lf-small">Nos últimos 30 dias você viveu seus valores com nota média <b>${num(avg(vscore.map((d) => d.valuesScore)))}/5</b> (${vscore.length} avaliações).</p>` : ''}
  </section>
  <section class="card lf-card">
    <h3>🔭 Visão e propósito</h3>
    <label><span class="lf-label">Quem eu quero ser daqui a 5 anos</span><textarea class="input" id="lfVision" data-lf-goal="vision" rows="3" placeholder="Ex.: saudável, presente com a família, referência no que faço, livre financeiramente…" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(s.vision || '')}</textarea></label>
    <label><span class="lf-label">Meu porquê</span><textarea class="input" id="lfWhy" data-lf-goal="why" rows="2" placeholder="O que te move quando ninguém está olhando?" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(s.why || '')}</textarea></label>
  </section>
  ${lettersCard()}
  <section class="card lf-card">
    <div class="lf-hrow"><h3>🌍 Lista da vida</h3>${bucket.length ? `<span class="muted lf-small">${doneN} de ${bucket.length} realizados</span>` : ''}</div>
    <p class="muted lf-small">Tudo o que você quer viver, aprender ou conquistar um dia.</p>
    ${bucket.map((b) => `<div class="lf-bucket${b.status === 'feito' ? ' is-done' : ''}"><button type="button" class="lf-check-btn lf-check-sm" data-lf="bucketdone" data-v="${esc(b.id)}" aria-pressed="${b.status === 'feito'}" aria-label="Marcar como realizado">${b.status === 'feito' ? '✓' : ''}</button><span><b>${esc(b.title)}</b><small class="muted">${(BUCKET_CATS.find(([k]) => k === b.cat) || [null, ''])[1]}${b.status === 'feito' && b.doneAt ? ` · realizado em ${C.fromDateKey(b.doneAt).toLocaleDateString('pt-BR')}` : b.status === 'planejando' ? ' · planejando' : ''}</small></span>${b.status !== 'feito' ? `<button type="button" class="btn btn-sm btn-ghost" data-lf="bucketplan" data-v="${esc(b.id)}">${b.status === 'planejando' ? 'Planejando ✓' : 'Planejar'}</button>` : ''}<button type="button" class="icon-btn" data-lf="delbucket" data-v="${esc(b.id)}" aria-label="Apagar">×</button></div>`).join('')}
    <form class="lf-row" data-lf-form="bucket"><select class="input lf-bcat" name="cat">${BUCKET_CATS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><input class="input" name="title" placeholder="Ex.: Ver a aurora boreal, aprender a surfar" maxlength="90" required autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm btn-primary" type="submit">+</button></form>
  </section>`;
}

const RELS = ['Família', 'Relacionamento', 'Amigo', 'Trabalho', 'Mentor', 'Outro'];
const people = () => items().filter((x) => x.type === 'person');
const daysSince = (k) => (k ? Math.round((C.fromDateKey(todayKey()) - C.fromDateKey(k)) / 86400000) : null);
function nextBirthday(md) {
  if (!/^\d{2}-\d{2}$/.test(md || '')) return null;
  const t = todayKey(); const y = Number(t.slice(0, 4));
  let k = `${y}-${md}`; if (k < t) k = `${y + 1}-${md}`;
  return { key: k, in: Math.round((C.fromDateKey(k) - C.fromDateKey(t)) / 86400000) };
}
function personDue(p) { const base = p.last || (p.createdAt || '').slice(0, 10) || todayKey(); const ds = daysSince(base); return p.every ? ds - p.every : -1; }
function upcoming(s, billsOnly) {
  const t = todayKey();
  const lim = addDays(t, 7);
  const ev = [];
  const fmt = (k) => (k === t ? 'hoje' : k === addDays(t, 1) ? 'amanhã' : C.fromDateKey(k).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' }));
  const ym = monthOf(t);
  const paidIds = txs().filter((x) => monthOf(x.date) === ym).map((x) => x.fixedId).filter(Boolean);
  fixedAll(s).filter((x) => !billsOnly || x.kind !== 'in').forEach((x) => {
    const dim = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
    let k = `${ym}-${String(Math.min(dim, x.day || 1)).padStart(2, '0')}`;
    let paid = paidIds.includes(x.id);
    if (k < t) { if (!paid) { ev.push([t, `${x.kind === 'in' ? '💼' : '⚠️'} ${x.desc} ${x.kind === 'in' ? 'ainda não lançado' : 'venceu dia ' + (x.day || 1)} · ${brl(x.amount)}`]); return; } const nm = addMonths(ym, 1); k = `${nm}-${String(Math.min(new Date(Number(nm.slice(0, 4)), Number(nm.slice(5, 7)), 0).getDate(), x.day || 1)).padStart(2, '0')}`; paid = false; }
    if (!paid && k <= lim) ev.push([k, `${x.kind === 'in' ? '💼' : '📌'} ${x.desc} · ${brl(x.amount)}`]);
  });
  if (s.card && s.card.due) { const dk = addMonthsKey(`${ym}-${String(s.card.due).padStart(2, '0')}`, `${ym}-${String(s.card.due).padStart(2, '0')}` < t ? 1 : 0); if (dk <= lim) ev.push([dk, '💳 Vencimento da fatura do cartão']); }
  if (billsOnly) {
    if (!ev.length) return '';
    ev.sort((a, b) => a[0].localeCompare(b[0]));
    return `<section class="card lf-card lf-upcoming lf-bills" data-card="contas"><h3>📌 Contas a vencer</h3>${ev.slice(0, 5).map(([k, txt]) => `<div class="lf-upc"><span class="lf-upc-d">${esc(fmt(k))}</span><span>${esc(txt)}</span></div>`).join('')}${ev.length > 5 ? `<small class="muted">e mais ${ev.length - 5}</small>` : ''}<button type="button" class="btn btn-sm" data-lf="tab" data-v="financas" data-fin-go="mes">Abrir Finanças →</button></section>`;
  }
  people().forEach((p) => { const b = nextBirthday(p.bday); if (b && b.in <= 7) ev.push([b.key, `🎂 Aniversário de ${p.name}`]); });
  goals().filter((g) => !g.done && g.deadline && g.deadline >= t && g.deadline <= lim).forEach((g) => ev.push([g.deadline, `🏔️ Prazo: ${g.title}`]));
  items().filter((x) => x.type === 'chal' && !x.done).forEach((c) => { const end = addDays(c.start, (c.length || 30) - 1); if (end >= t && end <= lim) ev.push([end, `🔥 Último dia do desafio: ${c.title}`]); });
  if (!ev.length) return '';
  ev.sort((a, b) => a[0].localeCompare(b[0]));
  return `<section class="card lf-card lf-upcoming" data-card="agenda"><h3>📅 Próximos 7 dias</h3>${ev.slice(0, 8).map(([k, txt]) => `<div class="lf-upc"><span class="lf-upc-d">${esc(fmt(k))}</span><span>${esc(txt)}</span></div>`).join('')}</section>`;
}

function contactsMonth() {
  const m = todayKey().slice(0, 7);
  const n = people().filter((p) => (p.log || []).some((l) => l.date.startsWith(m))).length;
  return n ? `<p class="muted lf-small">💬 Você falou com <b>${n}</b> pessoa${n > 1 ? 's' : ''} da lista neste mês.</p>` : '';
}

function renderPeople() {
  const list = people().sort((a, b) => personDue(b) - personDue(a));
  const bdays = list.map((p) => ({ p, b: nextBirthday(p.bday) })).filter((x) => x.b && x.b.in <= 30).sort((a, b) => a.b.in - b.b.in);
  const late = list.filter((p) => personDue(p) >= 0 && p.every);
  return `<p class="muted">As pessoas que importam merecem lembrete também. Defina de quanto em quanto tempo quer falar com cada uma e a Central avisa quando passar do ponto.</p>
  ${bdays.length ? `<section class="card lf-card lf-bday"><h3>🎂 Aniversários nos próximos 30 dias</h3>${bdays.map(({ p, b }) => `<div class="lf-bigrow"><span>${esc(p.name)}<small class="muted">${b.in === 0 ? '<b class="lf-in">é hoje!</b>' : b.in === 1 ? 'amanhã' : `em ${b.in} dias`} · ${C.fromDateKey(b.key).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' })}</small></span>${b.in <= 1 ? `<button type="button" class="btn btn-sm btn-primary" data-lf="talk" data-v="${esc(p.id)}">Dei parabéns</button>` : ''}</div>`).join('')}</section>` : ''}
  ${late.length ? `<div class="card lf-insight">💬 ${late.length === 1 ? `Faz tempo que você não fala com <b>${esc(late[0].name)}</b>.` : `${late.length} pessoas estão esperando notícias suas: <b>${late.slice(0, 3).map((p) => esc(p.name)).join(', ')}</b>${late.length > 3 ? '…' : ''}.`}</div>` : ''}
  ${contactsMonth()}
  ${list.length > 4 ? '<input class="input" type="search" data-lf-pplq placeholder="Buscar pessoa" aria-label="Buscar pessoa">' : ''}
  ${list.length ? `<div class="lf-people">${list.map((p) => {
    const ds = daysSince(p.last); const due = personDue(p);
    const bd = nextBirthday(p.bday);
    return `<div class="card lf-person${p.every && due >= 0 ? ' is-late' : ''}">
      <div class="lf-hrow"><span><b>${esc(p.name)}</b> <small class="muted">${esc(p.rel || '')}${p.every ? ` · a cada ${p.every} dias` : ''}</small></span><button type="button" class="icon-btn" data-lf="delperson" data-v="${esc(p.id)}" aria-label="Remover">×</button></div>
      <span class="lf-small ${p.every && due >= 0 ? 'lf-out' : 'muted'}">${ds == null ? 'Nenhum contato registrado' : ds === 0 ? 'Falou hoje ✓' : `Último contato há ${ds} dia${ds > 1 ? 's' : ''}`}${p.every && due > 0 ? ` · ${due} dia${due > 1 ? 's' : ''} além do combinado` : ''}${bd ? ` · 🎂 ${C.fromDateKey(bd.key).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : ''}</span>
      ${(p.log || []).length ? `<span class="lf-small muted">“${esc(p.log[p.log.length - 1].note || 'contato')}” · ${C.fromDateKey(p.log[p.log.length - 1].date).toLocaleDateString('pt-BR')}</span>` : ''}
      <form class="lf-row" data-lf-form="talk" data-id="${esc(p.id)}"><input class="input" name="note" placeholder="Sobre o que falaram? (opcional)" maxlength="120" autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm ${ds === 0 ? '' : 'btn-primary'}" type="submit">Falei hoje</button></form>
    </div>`; }).join('')}</div>` : ''}
  <form class="card lf-card" data-lf-form="person">
    <h3>Adicionar pessoa</h3>
    <div class="lf-pfields">
      <input class="input" name="name" placeholder="Nome" required maxlength="40" autocomplete="off" autocapitalize="words">
      <select class="input" name="rel">${RELS.map((r) => `<option>${r}</option>`).join('')}</select>
      <select class="input" name="every"><option value="7">Falar toda semana</option><option value="14">A cada 2 semanas</option><option value="30" selected>Todo mês</option><option value="90">A cada 3 meses</option><option value="0">Sem lembrete</option></select>
      <label class="lf-goal"><span>Aniversário</span><input class="input" name="bday" type="date"></label>
      <button class="btn btn-primary" type="submit">Adicionar</button>
    </div>
  </form>`;
}

function renderChallenges() {
  const ch = items().filter((x) => x.type === 'chal').sort((a, b) => (a.done - b.done) || b.start.localeCompare(a.start));
  const t = todayKey();
  return `<section class="card lf-card">
    <h3>🔥 Desafios</h3>
    ${ch.map((c) => {
      const len = c.length || 30;
      const keys = Array.from({ length: len }, (_, i) => addDays(c.start, i));
      const marks = c.marks || {};
      const n = keys.filter((k) => marks[k]).length;
      const dayN = Math.min(len, Math.round((C.fromDateKey(t) - C.fromDateKey(c.start)) / 86400000) + 1);
      const over = dayN >= len && t > keys[len - 1];
      return `<div class="lf-chal${c.done ? ' is-done' : ''}"><div class="lf-hrow"><span><b>${esc(c.title)}</b> <small class="muted">${c.done ? `concluído · ${n}/${len} dias` : over ? `terminou · ${n}/${len} dias` : `dia ${Math.max(1, dayN)} de ${len} · ${n} feitos`}</small></span><span class="lf-row">${!c.done && !over && t >= c.start ? `<button type="button" class="btn btn-sm ${marks[t] ? '' : 'btn-primary'}" data-lf="chalmark" data-v="${esc(c.id)}">${marks[t] ? 'Feito hoje ✓' : 'Marcar hoje'}</button>` : ''}<button type="button" class="icon-btn" data-lf="delchal" data-v="${esc(c.id)}" aria-label="Apagar desafio">×</button></span></div>
        <div class="lf-chalgrid" style="--n:${Math.min(len, 15)}">${keys.map((k) => `<i class="${marks[k] ? 'on' : ''}${k === t ? ' is-today' : ''}${k > t ? ' is-future' : ''}"></i>`).join('')}</div></div>`;
    }).join('')}
    <form class="lf-row" data-lf-form="chal"><input class="input" name="title" placeholder="Ex.: 30 dias sem açúcar, 21 dias acordando 6h" maxlength="60" required autocomplete="off" autocapitalize="sentences"><select class="input lf-bcat" name="len"><option value="7">7 dias</option><option value="21">21 dias</option><option value="30" selected>30 dias</option><option value="66">66 dias</option><option value="100">100 dias</option></select><button class="btn btn-sm btn-primary" type="submit">Começar</button></form>
  </section>`;
}

// -----------------------------------------------------------------------------
// Metas por período (dia, semana, mês, ano), calculadas pelos registros
// -----------------------------------------------------------------------------
const PERIODS = [['d', 'Dia'], ['w', 'Semana'], ['m', 'Mês'], ['y', 'Ano']];
function periodRange(p, ref = todayKey()) {
  let start, end, label;
  if (p === 'd') { start = end = ref; label = dayLabel(ref); }
  else if (p === 'w') { start = mondayOf(ref); end = addDays(start, 6); label = `Semana ${C.fromDateKey(start).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}–${C.fromDateKey(end).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`; }
  else if (p === 'm') { start = monthOf(ref) + '-01'; end = addDays(addMonths(monthOf(ref), 1) + '-01', -1); label = monthLabel(monthOf(ref)); }
  else { start = ref.slice(0, 4) + '-01-01'; end = ref.slice(0, 4) + '-12-31'; label = ref.slice(0, 4); }
  const total = Math.round((C.fromDateKey(end) - C.fromDateKey(start)) / 86400000) + 1;
  const done = Math.min(total, Math.max(0, Math.round((C.fromDateKey(todayKey()) - C.fromDateKey(start)) / 86400000) + 1));
  return { start, end, label, key: p + ':' + start, elapsed: p === 'd' ? Math.min(1, (new Date().getHours() + 1) / 22) : done / total, left: total - done };
}
const METRICS = {
  ex_days: { n: 'Treinos (dias com movimento)', u: 'treinos', cmp: 'min', p: 'wmy' },
  ex_min: { n: 'Minutos de movimento', u: 'min', cmp: 'min', p: 'dwmy' },
  med_min: { n: 'Minutos de meditação', u: 'min', cmp: 'min', p: 'dwmy' },
  study_min: { n: 'Minutos de estudo', u: 'min', cmp: 'min', p: 'dwmy' },
  read_pages: { n: 'Páginas lidas', u: 'págs', cmp: 'min', p: 'dwmy' },
  books: { n: 'Livros terminados', u: 'livros', cmp: 'min', p: 'my' },
  water_days: { n: 'Dias na meta de água', u: 'dias', cmp: 'min', p: 'wmy' },
  water_l: { n: 'Litros de água', u: 'L', cmp: 'min', p: 'd' },
  sleep_avg: { n: 'Média de sono', u: 'h', cmp: 'min', p: 'dwm' },
  journal_days: { n: 'Dias com diário', u: 'dias', cmp: 'min', p: 'wmy' },
  full_days: { n: 'Dias com 100% das metas', u: 'dias', cmp: 'min', p: 'wmy' },
  habit: { n: 'Dias com o hábito', u: 'dias', cmp: 'min', p: 'wmy' },
  spend: { n: 'Gastar no máximo', u: 'R$', cmp: 'max', p: 'dwmy' },
  save: { n: 'Guardar (entradas − saídas)', u: 'R$', cmp: 'min', p: 'my' },
  invest: { n: 'Investir / guardar em objetivos', u: 'R$', cmp: 'min', p: 'my' },
  weight: { n: 'Peso até', u: 'kg', cmp: 'max', p: 'my' },
  custom: { n: 'Personalizada (eu marco)', u: 'x', cmp: 'min', p: 'dwmy' },
};
const SUGGEST = {
  d: [['Movimento 30 min', 'ex_min', 30], ['Ler 20 páginas', 'read_pages', 20], ['Meditar 10 min', 'med_min', 10], ['Gastar até R$ 100', 'spend', 100], ['Sem açúcar', 'custom', 1]],
  w: [['Estudar 5h', 'study_min', 300], ['Treinar 4x', 'ex_days', 4], ['Meditar 60 min', 'med_min', 60], ['Ler 120 páginas', 'read_pages', 120], ['Diário 5 dias', 'journal_days', 5], ['Água na meta 6 dias', 'water_days', 6], ['Gastar até R$ 700', 'spend', 700], ['Sair com amigos', 'custom', 1]],
  m: [['Estudar 20h', 'study_min', 1200], ['Guardar R$ 1.000', 'save', 1000], ['Ler 1 livro', 'books', 1], ['16 treinos', 'ex_days', 16], ['Diário 20 dias', 'journal_days', 20], ['Gastar até R$ 3.000', 'spend', 3000], ['Investir R$ 500', 'invest', 500], ['2 encontros especiais', 'custom', 2]],
  y: [['Ler 12 livros', 'books', 12], ['Guardar R$ 12.000', 'save', 12000], ['150 treinos', 'ex_days', 150], ['Meditar 3.000 min', 'med_min', 3000], ['Viajar 2x', 'custom', 2]],
};
function metricValue(g, r) {
  const s = settings();
  const ds = days().filter((d) => d.date >= r.start && d.date <= r.end);
  const tx = txs().filter((t) => t.date >= r.start && t.date <= r.end);
  const sum = (f) => ds.reduce((a, d) => a + (f(d) || 0), 0);
  switch (g.metric) {
    case 'ex_days': return ds.filter((d) => (d.exMin || 0) > 0).length;
    case 'ex_min': return sum((d) => d.exMin);
    case 'med_min': return sum((d) => d.medMin);
    case 'study_min': return sum((d) => d.studyMin);
    case 'read_pages': return sum((d) => d.readPages);
    case 'books': return books().filter((b) => b.status === 'lido' && b.finishedAt >= r.start && b.finishedAt <= r.end).length;
    case 'water_days': return ds.filter((d) => (d.water || 0) * s.cup >= s.waterGoal).length;
    case 'water_l': return Math.round((sum((d) => d.water) * s.cup) / 100) / 10;
    case 'sleep_avg': { const v = avg(ds.map((d) => sleepHours(d.sleepStart, d.sleepEnd))); return v == null ? 0 : Math.round(v * 10) / 10; }
    case 'journal_days': return ds.filter((d) => d.journal).length;
    case 'full_days': return ds.filter((d) => dayScore(d, s) >= 1).length;
    case 'habit': return ds.filter((d) => (d.habits || {})[g.habitId]).length;
    case 'spend': return Math.round(tx.filter((t) => t.kind !== 'in').reduce((a, t) => a + t.amount, 0) * 100) / 100;
    case 'save': return Math.round(tx.reduce((a, t) => a + (t.kind === 'in' ? t.amount : -t.amount), 0) * 100) / 100;
    case 'invest': return tx.filter((t) => t.kind !== 'in' && t.cat === 'Investimento').reduce((a, t) => a + t.amount, 0);
    case 'weight': { const w = days().filter((d) => d.weight && d.date <= r.end).sort((a, b) => b.date.localeCompare(a.date))[0]; return w ? w.weight : null; }
    case 'custom': { const rec = items().find((x) => x.id === `pgc-${g.id}-${r.start}`); return rec ? rec.count || 0 : 0; }
  }
  return 0;
}
const pgoals = (s) => (Array.isArray(s.pgoals) ? s.pgoals : []).filter((g) => g && g.id && METRICS[g.metric]);
function goalState(g, r) {
  const m = METRICS[g.metric];
  const v = metricValue(g, r);
  const SING = { treinos: 'treino', dias: 'dia', livros: 'livro', 'págs': 'pág' };
  const fmtv = (x) => (x == null ? '—' : m.u === 'R$' ? brl(x) : m.u === 'x' ? num(x) : `${num(x)} ${x === 1 && SING[m.u] ? SING[m.u] : m.u}`);
  let pct, ok, status;
  if (m.cmp === 'max') {
    if (g.metric === 'weight') { ok = v != null && v <= g.target; pct = ok ? 1 : 0.5; status = v == null ? 'sem pesagem no período' : ok ? 'meta batida ✓' : `faltam ${num(v - g.target)} kg`; }
    else { pct = g.target ? v / g.target : 0; ok = v <= g.target; status = ok ? `restam ${fmtv(g.target - v)}${r.left > 0 && g.metric === 'spend' ? ` · ${brl((g.target - v) / Math.max(1, r.left + 1))}/dia` : ''}` : `estourou ${fmtv(v - g.target)}`; }
  } else {
    pct = g.target ? v / g.target : 0;
    ok = v >= g.target;
    const expected = g.target * r.elapsed;
    status = ok ? 'meta batida ✓' : v >= expected * 0.9 ? `no ritmo · faltam ${fmtv(g.target - v)}` : `atrás do ritmo · faltam ${fmtv(g.target - v)}`;
  }
  return { v, pct, ok, status, fmtv, m };
}
function shiftRef(p, i) {
  const t = todayKey();
  if (p === 'd') return addDays(t, -i);
  if (p === 'w') return addDays(t, -7 * i);
  if (p === 'm') return addMonths(monthOf(t), -i) + '-01';
  return `${Number(t.slice(0, 4)) - i}-06-01`;
}
function goalHistory(g, n) {
  return Array.from({ length: n }, (_, k) => { const i = n - k; const r = periodRange(g.period, shiftRef(g.period, i)); return { r, ok: goalState(g, r).ok }; });
}
function goalCard(g, r, hist = true) {
  const st = goalState(g, r);
  const h = hist && g.period !== 'y' ? goalHistory(g, g.period === 'd' ? 7 : 6) : [];
  let streakN = 0; for (let i = h.length - 1; i >= 0 && h[i].ok; i--) streakN++;
  const pname = ({ d: 'dia', w: 'semana', m: 'mês', y: 'ano' })[g.period];
  const proj = st.m.cmp === 'min' && !st.ok && r.elapsed > 0.15 && r.elapsed < 1 && g.metric !== 'sleep_avg' && g.metric !== 'weight' ? st.v / r.elapsed : null;
  const tone = st.m.cmp === 'max' ? (st.ok ? (st.pct > 0.85 ? 'is-amber' : 'is-green') : 'is-red') : st.ok ? 'is-green' : st.status.startsWith('no ritmo') ? 'is-blue' : 'is-amber';
  return `<div class="card lf-pg${st.ok && st.m.cmp === 'min' ? ' is-ok' : ''}">
    <div class="lf-hrow"><strong>${esc(g.label)}</strong><span class="lf-row">${g.metric === 'custom' ? `<button type="button" class="btn btn-sm" data-lf="pgc" data-v="${esc(g.id)}" data-n="-1" aria-label="Tirar">−</button><button type="button" class="btn btn-sm btn-primary" data-lf="pgc" data-v="${esc(g.id)}" data-n="1">+1</button>` : ''}<button type="button" class="icon-btn" data-lf="delpg" data-v="${esc(g.id)}" aria-label="Apagar meta">×</button></span></div>
    <div class="lf-pgnum">${st.fmtv(st.v)} <small class="muted">${st.m.cmp === 'max' ? 'de no máximo' : 'de'} ${st.fmtv(g.target)}</small></div>
    ${bar(Math.min(1, st.pct), tone)}
    <span class="lf-small ${st.ok ? 'lf-in' : st.status.startsWith('estourou') || st.status.startsWith('atrás') ? 'lf-out' : 'muted'}">${esc(st.status)}</span>
    ${proj != null ? `<span class="lf-small muted">No ritmo atual: ~${esc(st.fmtv(['L', 'h', 'kg'].includes(st.m.u) ? Math.round(proj * 10) / 10 : st.m.u === 'R$' ? Math.round(proj) : Math.round(proj)))} ao fim do ${pname}</span>` : ''}
    ${h.length ? `<div class="lf-ghist" title="Períodos anteriores">${h.map((x) => `<i class="${x.ok ? 'on' : ''}" title="${esc(x.r.label)}"></i>`).join('')}<small class="muted">${streakN >= 2 ? `🔥 ${streakN} ${g.period === 'd' ? 'dias' : g.period === 'w' ? 'semanas' : 'meses'} seguidos` : 'anteriores'}</small></div>` : ''}
  </div>`;
}
const MEASURES = { waist: ['📏 Cintura', 'cm', 'waistGoal'], hip: ['🍑 Quadril', 'cm', 'hipGoal'], arm: ['💪 Braço', 'cm', 'armGoal'], fat: ['🧪 Gordura', '%', 'fatGoal'] };
function measureRow(k) {
  const [name, u, gk] = MEASURES[k];
  const s = settings();
  const l = days().filter((x) => x[k]).sort((a, b) => a.date.localeCompare(b.date));
  const first = l[0], cur = l[l.length - 1], goal = s[gk];
  const val = (v) => (v ? esc(String(v).replace('.', ',')) : '');
  const diff = cur && l.length > 1 ? Math.round((cur[k] - first[k]) * 10) / 10 : null;
  const last = l.length > 1 ? Math.round((cur[k] - l[l.length - 2][k]) * 10) / 10 : null;
  const left = cur && goal ? Math.round(Math.abs(cur[k] - goal) * 10) / 10 : null;
  return `<div class="lf-goals lf-nowrow"><label class="lf-goal"><span>${name} atual</span><span class="lf-row"><input class="input lf-in-num" id="lfNow-${k}" inputmode="decimal" data-lf-now="${k}" value="${val(cur && cur[k])}"><small>${u}</small></span></label>
    <label class="lf-goal"><span>Meta</span><span class="lf-row"><input class="input lf-in-num" id="lfNowG-${k}" inputmode="decimal" data-lf-goal="${gk}" value="${val(goal)}"><small>${u}</small></span></label></div>
    ${diff != null && goal && first[k] !== goal ? bar(Math.max(0, Math.min(1, (first[k] - cur[k]) / (first[k] - goal))), 'is-green') : ''}
    ${last != null ? `<p class="muted lf-small">Desde a última medição: ${sign(last)} ${u}.</p>` : ''}
    ${diff != null || left != null ? `<p class="muted lf-small">${diff != null ? `Desde ${br(first.date)} (${num(first[k])} ${u}): ${diff > 0 ? '+' : diff < 0 ? '−' : ''}${num(Math.abs(diff))} ${u}.` : ''}${left != null ? (left < 0.1 ? ' <b class="lf-in">Meta alcançada!</b>' : ` Faltam ${num(left)} ${u}.`) : ''}</p>` : ''}${measureHist(k, u, l)}`;
}

/** Média dos últimos 7 dias x meta, comparada com os 7 dias anteriores. */
function avgRow(label, pick, goal, fmt) {
  const span = (from, to) => avg(days().filter((x) => x.date > addDays(todayKey(), -from) && x.date <= addDays(todayKey(), -to)).map((x) => pick(x) || null));
  const cur = span(7, 0);
  const n = days().filter((x) => x.date > addDays(todayKey(), -7) && x.date <= todayKey() && pick(x)).length;
  if (cur == null) return `<p class="lf-small">${label}: <b>sem registro nos últimos 7 dias</b> · meta ${fmt(goal)}.</p>`;
  const prev = span(14, 7);
  const d = prev == null ? 0 : cur - prev;
  const m = avg(days().filter((x) => x.date > addDays(todayKey(), -30) && x.date <= todayKey()).map((x) => pick(x) || null));
  return `<p class="lf-small">${label}: <b>${fmt(cur)}</b> em média · meta ${fmt(goal)} (${Math.round((cur / goal) * 100)}%) · ${n} de 7 dias${m != null ? ` · 30 dias: ${fmt(m)}` : ''}${Math.abs(d) >= 0.05 ? ` <span class="${d > 0 ? 'lf-in' : 'lf-out'}">${d > 0 ? '▲' : '▼'}</span>` : ''}</p>`;
}

function savedRow(s) {
  const l = txs().filter((t) => monthOf(t.date) === monthOf(todayKey()));
  const inc = l.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amount, 0);
  const out = l.filter((t) => t.kind !== 'in' && t.cat !== 'Investimento').reduce((a, t) => a + t.amount, 0);
  const pm = monthOf(addDays(todayKey().slice(0, 8) + '01', -1));
  const prevL = txs().filter((t) => monthOf(t.date) === pm);
  const pIncome = prevL.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amount, 0);
  const pLeft = pIncome - prevL.filter((t) => t.kind !== 'in' && t.cat !== 'Investimento').reduce((a, t) => a + t.amount, 0);
  const vs = pIncome ? `<br><span class="muted">Mês passado: ${brl(pLeft)}.</span>` : '';
  if (!inc) return '<p class="lf-small">💰 Guardado no mês: <b>lance suas entradas em Finanças</b> para ver.</p>';
  const pct = Math.round(((inc - out) / inc) * 100);
  return `<p class="lf-small">💰 Não gasto neste mês: <b>${brl(inc - out)}</b> (${pct}% das entradas)${s.saveGoalPct ? ` · meta ${num(s.saveGoalPct)}% ${pct >= s.saveGoalPct ? '<span class="lf-in">✓</span>' : ''}` : ''}.${vs}</p>`;
}

function oneRow() {
  const n = days().filter((x) => x.date > addDays(todayKey(), -7) && x.one && x.one.done).length;
  return `<p class="lf-small">🌱 1%: <b>${n} de 7 dias</b> na última semana.</p>`;
}

const br = (k) => C.fromDateKey(k).toLocaleDateString('pt-BR');
const weighs = () => days().filter((x) => x.weight).sort((a, b) => a.date.localeCompare(b.date));
const sign = (d) => (d > 0 ? '+' : d < 0 ? '−' : '') + num(Math.abs(d));
const gap = (a, b) => Math.round((C.fromDateKey(b) - C.fromDateKey(a)) / 864e5);
function pastWeight() {
  return `<details class="lf-past"${V.pastOpen ? ' open' : ''}><summary class="lf-small"><b>Registrar peso ou medida de outro dia</b></summary><div class="lf-row lf-wrap"><select class="input" id="lfPastK" aria-label="O que registrar"><option value="weight">Peso (kg)</option><option value="waist">Cintura (cm)</option><option value="hip">Quadril (cm)</option><option value="arm">Braço (cm)</option><option value="fat">Gordura (%)</option></select><input class="input" type="date" id="lfPastD" max="${todayKey()}" aria-label="Data"><input class="input lf-in-num" id="lfPastW" inputmode="decimal" placeholder="valor" aria-label="Valor"><button type="button" class="btn btn-sm" data-lf="pastw">Salvar</button></div></details>`;
}
function weightList() {
  const ws = weighs();
  if (!ws.length) return '';
  const rows = ws.map((x, i) => ({ x, prev: ws[i - 1] })).reverse().slice(0, V.allW ? 60 : 5);
  return `<details class="lf-past lf-whist"${V.histOpen ? ' open' : ''}><summary class="lf-small"><b>Histórico de peso (${ws.length})</b></summary>${ws.length > 5 ? `<button type="button" class="btn btn-sm btn-ghost" data-lf="allw">${V.allW ? 'Mostrar só 5' : `Ver histórico (${ws.length})`}</button>` : ''}<div class="lf-wlist">${rows.map(({ x, prev }) => `<div class="lf-wrow"><span>${br(x.date)}</span><b>${num(x.weight)} kg</b><small class="muted">${prev ? sign(Math.round((x.weight - prev.weight) * 10) / 10) : 'início'}</small><button type="button" class="btn btn-sm btn-ghost" data-lf="delw" data-v="${x.date}" aria-label="Apagar pesagem de ${br(x.date)}">✕</button></div>`).join('')}</div></details>`;
}
/** Data estimada para a meta, pelo ritmo das últimas 4 semanas (exige 2 semanas de registros). */
function weightEta() {
  const ws = weighs(), goal = settings().weightGoal;
  if (!goal || !ws.length) return { need: false };
  const last = ws[ws.length - 1].weight;
  if (Math.abs(last - goal) < 0.1) return { need: false };
  const month = ws.filter((x) => gap(x.date, todayKey()) <= 28);
  const span = month.length > 1 ? gap(month[0].date, month[month.length - 1].date) : 0;
  if (span < 14) return { need: true };
  const pace = ((month[month.length - 1].weight - month[0].weight) / span) * 7;
  if (Math.abs(pace) < 0.05 || Math.sign(goal - last) !== Math.sign(pace)) return { away: true };
  const date = addDays(todayKey(), Math.ceil(((goal - last) / pace) * 7));
  return gap(todayKey(), date) <= 730 ? { date } : { away: true };
}

function weightStats() {
  const ws = weighs();
  if (ws.length < 2) return '';
  const out = [];
  const between = (from, to) => avg(ws.filter((x) => x.date > addDays(todayKey(), -from) && x.date <= addDays(todayKey(), -to)).map((x) => x.weight));
  const w1 = between(7, 0), w0 = between(14, 7);
  if (w1 != null) out.push(`Média dos últimos 7 dias: <b>${num(w1)} kg</b>${w0 != null ? ` (${sign(Math.round((w1 - w0) * 10) / 10)} kg contra os 7 anteriores)` : ''}.`);
  const all = ws.map((x) => x.weight);
  out.push(`Menor: <b>${num(Math.min(...all))} kg</b> · maior: <b>${num(Math.max(...all))} kg</b>.`);
  const month = ws.filter((x) => gap(x.date, todayKey()) <= 28);
  const span = month.length > 1 ? gap(month[0].date, month[month.length - 1].date) : 0;
  const pace = span >= 14 ? ((month[month.length - 1].weight - month[0].weight) / span) * 7 : null;
  if (pace != null) out.push(`Ritmo das últimas 4 semanas: <b>${sign(Math.round(pace * 100) / 100)} kg por semana</b>.`);
  const goal = settings().weightGoal, last = ws[ws.length - 1].weight;
  const eta = weightEta();
  if (eta.date) out.push(`Nesse ritmo, você chega na meta por volta de <b>${br(eta.date)}</b> (estimativa).`);
  else if (eta.need) out.push('🔮 A previsão da meta aparece com registros ao longo de 2 semanas.');
  if (goal && settings().weightDate && gap(todayKey(), settings().weightDate) >= 7 && Math.abs(last - goal) >= 0.1) out.push(`Para chegar até ${br(settings().weightDate)}: cerca de <b>${num((Math.abs(last - goal) / gap(todayKey(), settings().weightDate)) * 7, 2)} kg por semana</b>.`);
  if (goal) {
    const half = (ws[0].weight + goal) / 2;
    if (ws[0].weight !== goal && (goal < ws[0].weight ? last <= half : last >= half)) out.push('🏁 Você já passou da metade do caminho.');
  }
  const weeks = new Set(ws.map((x) => Math.floor(gap('2024-01-01', x.date) / 7)));
  let n = 0;
  for (let w = Math.floor(gap('2024-01-01', todayKey()) / 7); weeks.has(w); w--) n++;
  if (n > 1) out.push(`📅 <b>${n} semanas seguidas</b> com pelo menos um registro.`);
  return out.map((t) => `<p class="lf-small">${t}</p>`).join('');
}
function weightNudge() {
  const ws = weighs();
  const d = ws.length ? gap(ws[ws.length - 1].date, todayKey()) : 0;
  return d > 7 ? `<p class="lf-small">⏰ Faz <b>${d} dias</b> sem registrar o peso.</p>` : '';
}
function monthly() {
  const by = new Map();
  weighs().forEach((x) => { const k = x.date.slice(0, 7); by.set(k, (by.get(k) || []).concat(x.weight)); });
  if (by.size < 2) return '';
  const rows = [...by.entries()].slice(-6).map(([k, l]) => `<div class="lf-wrow"><span>${k.slice(5)}/${k.slice(0, 4)}</span><b>${num(avg(l))} kg</b></div>`);
  return `<details class="lf-past"><summary class="lf-small"><b>Média por mês</b></summary>${rows.join('')}</details>`;
}
function deadline() {
  const s = settings(), ws = weighs();
  if (!s.weightGoal) return '';
  let t = '';
  if (s.weightDate) {
    const left = gap(todayKey(), s.weightDate), last = ws.length ? ws[ws.length - 1].weight : null;
    t = left < 0 ? 'O prazo já passou. Escolha uma nova data se quiser.' : `${left} dias até o prazo${last != null && Math.abs(last - s.weightGoal) >= 0.1 ? ` para ${num(Math.abs(last - s.weightGoal))} kg` : ''}.`;
  }
  return `<div class="lf-past"><label class="lf-small">Prazo da meta (opcional) <input class="input" type="date" data-lf-deadline value="${esc(s.weightDate || '')}"></label>${t ? `<p class="muted lf-small">${t}</p>` : ''}</div>`;
}
function exportRow() {
  return days().some((x) => x.weight || x.waist || x.hip || x.arm || x.fat) ? `<div class="lf-row lf-wrap lf-past"><button type="button" class="btn btn-sm btn-ghost" data-lf="csvbody">⬇️ Baixar planilha (CSV)</button><button type="button" class="btn btn-sm btn-ghost" data-lf="copyprog">📋 Copiar progresso</button></div>` : '';
}
function booksRow(s) {
  if (!s.booksYear) return '';
  const n = items().filter((x) => x.type === 'book' && String(x.finishedAt || '').startsWith(todayKey().slice(0, 4))).length;
  return `<p class="lf-small">📚 Livros no ano: <b>${n}</b> · meta ${s.booksYear}.</p>`;
}
function measureHist(k, u, l) {
  if (!l.length) return '';
  return `<details class="lf-past"><summary class="lf-small">Ver registros (${l.length})</summary>${l.slice(-10).reverse().map((x) => `<div class="lf-wrow"><span>${br(x.date)}</span><b>${num(x[k])} ${u}</b><button type="button" class="btn btn-sm btn-ghost" data-lf="delm" data-v="${k}|${x.date}" aria-label="Apagar registro de ${br(x.date)}">✕</button></div>`).join('')}</details>`;
}
function hitRow(s) {
  const mean = (pick) => avg(days().filter((x) => x.date > addDays(todayKey(), -7) && x.date <= todayKey()).map((x) => pick(x) || null));
  const list = [['água', mean((x) => ((x.water || 0) * s.cup) / 1000), s.waterGoal / 1000], ['leitura', mean((x) => x.readPages), s.readGoal], ['movimento', mean((x) => x.exMin), s.exGoal], ['meditação', mean((x) => x.medMin), s.medGoal], ['sono', mean((x) => sleepHours(x.sleepStart, x.sleepEnd)), s.sleepGoal]].filter((x) => x[1] != null && x[2]);
  if (!list.length) return '';
  const ok = list.filter((x) => x[1] >= x[2] - 0.01);
  const near = list.filter((x) => x[1] < x[2] - 0.01).sort((a, b) => b[1] / b[2] - a[1] / a[2])[0];
  return `<p class="lf-small">🏅 <b>${ok.length} de ${list.length}</b> hábitos na meta pela média da semana${near ? ` · o mais perto de chegar: ${near[0]}` : ''}.</p>`;
}
function todayQuick(s) {
  const d = day(todayKey());
  const f = [['readPages', '📖 Páginas hoje'], ['exMin', '🏃 Minutos de movimento'], ['medMin', '🧘 Minutos de meditação']];
  const cups = d.water || 0;
  return `<div class="lf-row lf-wrap"><span class="lf-small">💧 Hoje: <b>${num((cups * s.cup) / 1000)} L</b></span><button type="button" class="btn btn-sm" data-lf="qwater" data-v="1">+ 1 copo</button>${cups ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="qwater" data-v="-1">− 1</button>' : ''}</div><div class="lf-today">${f.map(([k, l]) => `<label class="lf-small">${l}<input class="input lf-in-num${d[k] && d[k] >= s[{ readPages: 'readGoal', exMin: 'exGoal', medMin: 'medGoal' }[k]] ? ' is-hit' : ''}" id="lfQ-${k}" inputmode="numeric" data-lf-quick="${k}" value="${d[k] || ''}" placeholder="0"></label>`).join('')}</div>`;
}
function readingNow() {
  const l = books().filter((b) => b.status === 'lendo' && b.pages);
  return l.map((b) => `<div class="lf-reading"><p class="lf-small">📕 <b>${esc(b.title)}</b>: página <input class="input lf-in-num" id="lfBk-${esc(b.id)}" inputmode="numeric" data-lf-bk="${esc(b.id)}" value="${b.read || 0}" aria-label="Página atual"> de ${b.pages}${(() => { const p = avg(days().filter((x) => x.date > addDays(todayKey(), -7)).map((x) => x.readPages || null)); const left = b.pages - (b.read || 0); return p && left > 0 ? ` · cerca de ${Math.ceil(left / p)} dias de leitura` : ''; })()}</p>${bar(Math.min(1, (b.read || 0) / b.pages), 'is-green')}</div>`).join('');
}
function nextStep(s) {
  const d = day(todayKey()), todo = [];
  if (!weighs().some((x) => x.date > addDays(todayKey(), -7))) todo.push('registrar o peso');
  if (((d.water || 0) * s.cup) < s.waterGoal) todo.push('água');
  if (s.readGoal && (d.readPages || 0) < s.readGoal) todo.push('leitura');
  if (s.exGoal && (d.exMin || 0) < s.exGoal) todo.push('movimento');
  if (s.medGoal && (d.medMin || 0) < s.medGoal) todo.push('meditação');
  return `<p class="lf-small lf-todo">${todo.length ? `Falta hoje: <b>${todo.join(', ')}</b>.` : '🎉 <b>Tudo em dia hoje.</b>'}</p>`;
}
/** Meta x atual: peso (com avanço desde o primeiro registro) e sono médio. */
const runCtx = () => ({ today: todayKey, rerender, day, patchDay, settings, saveSettings, toast: H.toast });
const debtCtx = () => ({ addTx: save, delTx: removeItem, today: todayKey, rerender, settings, saveSettings, brl, toast: H.toast, confirm: H.confirmDialog, celebrate });
const growCtx = () => ({ settings, saveSettings, celebrate, items, save, del: removeItem, today: todayKey, rerender, toast: H.toast, confirm: H.confirmDialog, brl });
const photoCtx = () => ({ today: todayKey, rerender, toast: H.toast, confirm: H.confirmDialog, weightOf: (m) => { const l = days().filter((x) => x.weight && x.date.startsWith(m)).sort((a, b) => a.date.localeCompare(b.date)); return l.length ? l[l.length - 1].weight : null; } });
function bodyPhotos() {
  return photoCard(photoCtx());
}
function nowVsGoal() {
  const s = settings();
  const prevSl = avg(days().filter((x) => x.date > addDays(todayKey(), -14) && x.date <= addDays(todayKey(), -7)).map((x) => sleepHours(x.sleepStart, x.sleepEnd)));
  const ws = days().filter((x) => x.weight).sort((a, b) => a.date.localeCompare(b.date));
  const first = ws[0], cur = ws[ws.length - 1];
  const goal = s.weightGoal;
  const kg = (v) => `${num(v)} kg`;
  const input = (v) => (v ? esc(String(v).replace('.', ',')) : '');
  let line = '<p class="muted lf-small">Digite o seu peso atual para começar a acompanhar.</p>';
  if (cur) {
    const moved = Math.round((cur.weight - first.weight) * 10) / 10;
    const since = ws.length > 1 ? `Desde ${C.fromDateKey(first.date).toLocaleDateString('pt-BR')} (${kg(first.weight)}): <b>${moved > 0 ? '+' : moved < 0 ? '−' : ''}${kg(Math.abs(moved))}</b>.` : 'Este é o seu ponto de partida. Registre de novo outro dia para ver a evolução.';
    let target = ' Defina a meta acima para ver quanto falta.';
    let meter = '';
    if (goal) {
      const left = Math.round(Math.abs(cur.weight - goal) * 10) / 10;
      const total = first.weight - goal;
      const p = total ? Math.max(0, Math.min(1, (first.weight - cur.weight) / total)) : left ? 0 : 1;
      target = left < 0.1 ? ' <b class="lf-in">Meta alcançada!</b>' : ` Faltam <b>${kg(left)}</b> para a meta.`;
      if (ws.length > 1 && total) meter = `${bar(p, 'is-green')}<p class="muted lf-small">${Math.round(p * 100)}% do caminho.</p>`;
    }
    line = `<p class="lf-small">${since}${target}</p>${meter}${ws.length > 2 ? svgLine(ws.filter((x) => !V.wRange || gap(x.date, todayKey()) <= V.wRange).map((x) => ({ v: x.weight })), { goal }) : ''}<p class="muted lf-small">Último registro: ${esc(dayLabel(cur.date).toLowerCase())}.</p>`;
  }
  const sl = avg(days().filter((x) => x.date > addDays(todayKey(), -7)).map((x) => sleepHours(x.sleepStart, x.sleepEnd)));
  if (ws.length > 2) line += `<div class="lf-row lf-wrap">${[[30, '30 dias'], [90, '90 dias'], [0, 'Tudo']].map(([n, l]) => `<button type="button" class="btn btn-sm ${(V.wRange || 0) === n ? '' : 'btn-ghost'}" data-lf="wrange" data-v="${n}">${l}</button>`).join('')}</div>`;
  return `<section class="card lf-card lf-now"><h3>📍 Onde estou x onde quero chegar</h3>
    <div class="lf-row lf-wrap"><button type="button" class="btn btn-sm btn-ghost" data-lf="jump" data-v="lfNowW">⚖️ Peso</button><button type="button" class="btn btn-sm btn-ghost" data-lf="jump" data-v="lfSecHab">🔁 Hábitos</button></div>
    ${nextStep(s)}
    <div class="lf-goals">
      <label class="lf-goal"><span>Peso atual</span><span class="lf-row"><input class="input lf-in-num" id="lfNowW" type="text" inputmode="decimal" data-lf-now="weight" value="${input(cur && cur.weight)}" placeholder="0,0"><small>kg</small></span></label>
      <label class="lf-goal"><span>Peso meta</span><span class="lf-row"><input class="input lf-in-num" id="lfNowG" type="text" inputmode="decimal" data-lf-goal="weightGoal" value="${input(goal)}" placeholder="0,0"><small>kg</small></span></label>
    </div>
    ${line}
    ${weightNudge()}
    ${weightStats()}
    ${fold('peso', '⚖️ Histórico e prazo do peso', [monthly(), deadline(), pastWeight(), weightList(), exportRow()])}
    ${`<details class="lf-meas"${V.measOpen ? ' open' : ''}><summary class="lf-small"><b>Medidas do corpo</b> (opcional)</summary>${measureRow('waist')}${measureRow('hip')}${measureRow('arm')}${measureRow('fat')}</details>`}
    <h4 class="lf-sec" id="lfSecHab">Hábitos</h4>
    ${todayQuick(s)}
    ${avgRow('💧 Água', (x) => ((x.water || 0) * settings().cup) / 1000, s.waterGoal / 1000, (v) => `${num(v)} L`)}
    ${avgRow('📖 Leitura', (x) => x.readPages, s.readGoal, (v) => `${num(v, 0)} págs`)}
    ${avgRow('🏃 Movimento', (x) => x.exMin, s.exGoal, (v) => `${num(v, 0)} min`)}
    ${avgRow('🧘 Meditação', (x) => x.medMin, s.medGoal, (v) => `${num(v, 0)} min`)}
    ${booksRow(s)}
    ${readingNow()}
    ${hitRow(s)}
    <p class="lf-small">😴 Sono: <b>${sl == null ? 'sem registro nos últimos 7 dias' : `${hm(sl)} de média em 7 dias`}</b> · meta ${num(s.sleepGoal)}h${sl != null && prevSl != null && Math.abs(sl - prevSl) >= 0.25 ? ` <span class="${sl > prevSl ? 'lf-in' : 'lf-out'}">${sl > prevSl ? '▲' : '▼'}</span>` : ''}.</p>
    <h4 class="lf-sec">Dinheiro e constância</h4>
    ${savedRow(s)}
    ${oneRow()}
  </section>`;
}

const META_SECS = [['ano', '🌟 2027'], ['rotina', '📅 Rotina'], ['corrida', '🏃 Corrida'], ['corpo', '⚖️ Corpo']];
function metaSec() {
  let k = null;
  try { k = localStorage.getItem('ct-meta-sec'); } catch {}
  return META_SECS.some(([x]) => x === k) ? k : 'ano';
}
document.addEventListener('click', (e) => {
  const go = e.target.closest?.('[data-meta-go]');
  if (go) { try { localStorage.setItem('ct-meta-sec', go.dataset.metaGo); } catch {} return; }
  const b = e.target.closest?.('[data-meta-sec]');
  if (!b) return;
  try { localStorage.setItem('ct-meta-sec', b.dataset.metaSec); } catch {}
  document.activeElement?.blur();
  rerender();
}, true);
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-jump="photos"]')) return;
  document.getElementById('lfPhotosTop')?.nextElementSibling?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
function renderPeriodGoals() {
  const s = settings();
  const p = V.gp;
  const r = periodRange(p);
  const list = pgoals(s).filter((g) => g.period === p);
  const okN = list.filter((g) => goalState(g, r).ok && METRICS[g.metric].cmp === 'min').length;
  const daily = p === 'd' ? (() => {
    const d = day(todayKey());
    const items_ = [['💧 Água', ((d.water || 0) * s.cup) / 1000, s.waterGoal / 1000, 'L', 'waterGoal', 'ml'], ['😴 Sono', sleepHours(d.sleepStart, d.sleepEnd) || 0, s.sleepGoal, 'h', 'sleepGoal', 'h'], ['🧘 Meditação', d.medMin || 0, s.medGoal, 'min', 'medGoal', 'min'], ['📖 Leitura', d.readPages || 0, s.readGoal, 'págs', 'readGoal', 'págs'], ['🏃 Movimento', d.exMin || 0, s.exGoal, 'min', 'exGoal', 'min'], ['🎓 Estudos', d.studyMin || 0, s.studyGoal || 30, 'min', 'studyGoal', 'min']];
    return `<section class="card lf-card"><h3>Metas fixas de todo dia</h3><p class="muted lf-small">Elas formam a nota do dia. Ajuste o alvo direto aqui.</p>
      ${items_.map(([n, v, t, u, k, ku]) => `<div class="lf-dgoal"><span>${n}</span>${bar(t ? v / t : 0, v >= t ? 'is-green' : 'is-blue')}<b>${num(v)} ${u}</b><span class="lf-row"><input class="input lf-in-num" inputmode="decimal" data-lf-goal="${k}" value="${esc(String(s[k]).replace('.', ','))}"><small>${ku}</small></span></div>`).join('')}
      <div class="lf-dgoal lf-dgoal-cup"><span>🥤 Tamanho do copo</span><span class="lf-row"><input class="input lf-in-num" inputmode="decimal" data-lf-goal="cup" value="${s.cup}"><small>ml</small></span></div>
    </section>`;
  })() : '';
  const hs = habitsOf(s);
  const sec = metaSec();
  const nav = `<div class="lf-tabs lf-subtabs meta-nav" role="tablist">${META_SECS.map(([k, n]) => `<button type="button" class="lf-tab" data-meta-sec="${k}" aria-selected="${sec === k}">${n}</button>`).join('')}</div>`;
  if (sec === 'ano') return `${nav}<button type="button" class="card lf-cta progress-cta" data-lf="tab" data-v="progresso">📊 Ver meu progresso em uma tela →</button>${yearCard(debtCtx())}${debtsSummary(debtCtx())}`;
  if (sec === 'corrida') return `${nav}${runPlan(runCtx()) || '<p class="muted">O desafio de corrida já terminou.</p>'}`;
  if (sec === 'corpo') return `${nav}<div class="lf-row lf-wrap"><button type="button" class="btn btn-sm btn-ghost" data-jump="photos">📸 Ir para as fotos</button></div>${nowVsGoal()}<div id="lfPhotosTop"></div>${bodyPhotos()}`;
  return `${nav}<div class="lf-tabs lf-subtabs">${PERIODS.map(([k, n]) => { const c = pgoals(s).filter((g) => g.period === k).length; return `<button type="button" class="lf-tab" data-lf="gp" data-v="${k}" aria-selected="${p === k}">${n}${c ? ` <small>${c}</small>` : ''}</button>`; }).join('')}</div>
  <div class="lf-hrow lf-pghead"><strong>${esc(r.label)}</strong>${list.length ? `<span class="muted lf-small">${okN} de ${list.filter((g) => METRICS[g.metric].cmp === 'min').length} batidas${p !== 'd' ? ` · ${r.left} dia${r.left === 1 ? '' : 's'} restante${r.left === 1 ? '' : 's'}` : ''}</span>` : ''}</div>
  ${daily}
  ${list.length ? `<div class="lf-pggrid">${list.map((g) => goalCard(g, r)).join('')}</div>` : `<p class="muted">${p === 'd' ? 'Crie metas extras para todo dia (ex.: gastar até R$ 100, sem açúcar).' : `Nenhuma meta ${({ w: 'da semana', m: 'do mês', y: 'do ano' })[p]} ainda. Comece por uma sugestão:`}</p>`}
  ${p === 'm' || p === 'y' ? (() => {
    const id = (p === 'm' ? 'mr-' : 'yr-') + r.start.slice(0, p === 'm' ? 7 : 4);
    const rv = items().find((x) => x.id === id) || {};
    const q = p === 'm' ? [['won', 'O que eu conquistei este mês?'], ['learned', 'O que aprendi?'], ['next', 'Foco do próximo mês']] : [['won', 'Como eu quero lembrar deste ano?'], ['learned', 'Maiores aprendizados'], ['next', 'O que deixo para trás']];
    return `<section class="card lf-card"><h3>${p === 'm' ? '🗓️ Revisão do mês' : '🌟 Ano'}</h3>
      ${p === 'y' ? `<label><span class="lf-label">Palavra do ano</span><input class="input lf-word" id="lfWord" data-lf-rev="word" data-id="${id}" value="${esc(rv.word || '')}" placeholder="Ex.: Consistência, Coragem, Presença" maxlength="30" autocomplete="off" autocapitalize="words"></label>` : ''}
      ${q.map(([k, l], i) => `<label><span class="lf-label">${l}</span><textarea class="input" id="lfRev${i}" data-lf-rev="${k}" data-id="${id}" rows="2" autocorrect="on" spellcheck="true" autocapitalize="sentences">${esc(rv[k] || '')}</textarea></label>`).join('')}
    </section>`;
  })() : ''}
  <form class="card lf-card lf-pgform" data-lf-form="pgoal">
    <h3>Nova meta ${({ d: 'diária', w: 'semanal', m: 'mensal', y: 'anual' })[p]}</h3>
    <div class="lf-ideas">${SUGGEST[p].filter(([n]) => !list.some((g) => g.label === n)).map(([n, m, t]) => `<button type="button" class="chip" data-lf="pgsug" data-v="${esc(n)}" data-m="${m}" data-t="${t}">+ ${esc(n)}</button>`).join('')}</div>
    <div class="lf-pgfields">
      <select class="input" name="metric">${Object.entries(METRICS).filter(([, m]) => m.p.includes(p)).map(([k, m]) => `<option value="${k}">${m.n}</option>`).join('')}</select>
      ${hs.length ? `<select class="input" name="habitId">${hs.map((h) => `<option value="${esc(h.id)}">${esc(h.emoji || '')} ${esc(h.name)}</option>`).join('')}</select>` : ''}
      <input class="input" name="target" inputmode="decimal" placeholder="Alvo (número)" required>
      <input class="input" name="label" placeholder="Nome (opcional)" maxlength="50" autocomplete="off" autocapitalize="sentences">
      <button class="btn btn-primary" type="submit">Criar</button>
    </div>
    <p class="muted lf-small">O progresso é calculado sozinho pelo que você registra no Hoje, no Diário e nas Finanças. Só a “Personalizada” você marca com +1.</p>
  </form>`;
}

function backupInfo() {
  let k = null;
  try { k = localStorage.getItem('ct-life-backup'); } catch {}
  if (!k) return '<p class="lf-small">💾 Ainda não há backup baixado neste aparelho.</p>';
  const n = Math.round((C.fromDateKey(todayKey()) - C.fromDateKey(k)) / 86400000);
  return `<p class="lf-small">💾 Último backup neste aparelho: ${C.fromDateKey(k).toLocaleDateString('pt-BR')}${n > 30 ? ' · <b>já faz mais de um mês, vale baixar outro</b>' : ''}.</p>`;
}

/** Lembra do backup no Hoje: depois de 2 semanas de registros, a cada 30 dias. */
function backupDue() {
  if (V.date !== todayKey() || days().length < 14) return '';
  const age = (key) => { try { const k = localStorage.getItem(key); return k ? gap(k, todayKey()) : Infinity; } catch { return 0; } };
  if (age('ct-life-backup') <= 30 || age('ct-backup-later') < 7) return '';
  return `<section class="card lf-card backup-due"><p class="lf-small">💾 Faça uma cópia dos seus registros. ${age('ct-life-backup') === Infinity ? 'Ainda não há backup neste aparelho.' : 'O último foi há mais de um mês.'} As fotos do corpo não entram.</p><div class="lf-row lf-wrap"><button type="button" class="btn btn-sm btn-primary" data-lf="backup">Baixar backup</button><button type="button" class="btn btn-sm btn-ghost" data-backup-later>Depois</button></div></section>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-backup-later]');
  if (!b) return;
  try { localStorage.setItem('ct-backup-later', todayKey()); } catch {}
  b.closest('.backup-due').remove();
});

function renderGoals() {
  const s = settings();
  const field = (k, label, unit, step = 1) => `<label class="lf-goal"><span>${label}</span><span class="lf-row"><input class="input lf-in-num" type="text" inputmode="decimal" data-lf-goal="${k}" value="${s[k] != null ? esc(String(s[k]).replace('.', ',')) : ''}" data-step="${step}"> <small>${unit}</small></span></label>`;
  const enc = encrypted();
  return `${debtsSummary(debtCtx())}${runPlan(runCtx())}${nowVsGoal()}${bodyPhotos()}<section class="card lf-card">
    <h3>👤 Corpo</h3>
    <div class="lf-goals">
      ${field('weightGoal', 'Peso meta', 'kg')}
      ${field('height', 'Altura (para o IMC)', 'cm')}
      ${field('sleepNeed', 'Necessidade de sono (dívida)', 'h')}
    </div>
    <button type="button" class="btn btn-sm btn-ghost" data-lf="tab" data-v="metasp">🎯 Metas diárias, semanais, mensais e anuais →</button>
  </section>
  <section class="card lf-card">
    <h3>${enc ? '🔐 Protegido com senha' : '🔓 Sem senha'}</h3>
    <p class="muted">${enc ? 'Tudo da Vida pessoal é criptografado neste aparelho antes de sincronizar. Quem abrir a Central sem a senha não lê nada.' : 'Os dados da Vida pessoal estão legíveis para quem abrir a Central. Ative a senha para criptografar tudo.'}</p>
    ${enc ? `<div class="lf-row"><button type="button" class="btn btn-sm" data-lf="lock">Bloquear agora</button><button type="button" class="btn btn-sm" data-lf="changepass">Trocar senha</button><button type="button" class="btn btn-sm" data-lf="rmpass">Remover senha</button></div>
      <label class="lf-check"><input type="checkbox" data-lf-session ${(() => { try { return localStorage.getItem('ct-life-session') === '1' ? 'checked' : ''; } catch { return ''; } })()}> Pedir a senha sempre que abrir o app neste aparelho</label>`
      : `<form class="lf-form" data-lf-form="setpass"><input class="input" type="password" name="p1" autocomplete="new-password" placeholder="Nova senha (mín. 6)" minlength="6" required><input class="input" type="password" name="p2" autocomplete="new-password" placeholder="Repita a senha" minlength="6" required><button class="btn btn-primary" type="submit">Ativar senha</button></form>`}
  </section>
  <section class="card lf-card">
    <h3>✨ Comemoração</h3>
    <label class="lf-check"><input type="checkbox" data-lf-toggle="sound" ${s.sound ? 'checked' : ''}> Tocar um som curto ao concluir (1%, metas, rotinas)</label>
    <label class="lf-check"><input type="checkbox" data-lf-toggle="haptic" ${s.haptic !== false ? 'checked' : ''}> Vibrar de leve ao concluir</label>
    <label class="lf-check"><input type="checkbox" data-lf-toggle="hello" ${s.hello !== false ? 'checked' : ''}> Mostrar o “bom dia” com o 1% ao abrir de manhã</label>
  </section>
  <section class="card lf-card">
    <h3>📦 Seus dados</h3>
    ${backupInfo()}
    <div class="lf-row"><button type="button" class="btn btn-sm" data-lf="export">Baixar diário (CSV)</button><button type="button" class="btn btn-sm" data-lf="csvall">Baixar finanças (CSV)</button><button type="button" class="btn btn-sm" data-lf="csvone">Baixar Jornada 1% (CSV)</button><button type="button" class="btn btn-sm" data-lf="backup">Backup completo (JSON)</button><label class="btn btn-sm">Restaurar backup<input type="file" accept="application/json,.json" data-lf-restore hidden></label></div>
    <p class="muted lf-small">O backup sai legível (sem criptografia): guarde num lugar seguro.</p>
  </section>`;
}

// -----------------------------------------------------------------------------
// Relatório do mês / retrospectiva do ano (para imprimir ou salvar em PDF)
// -----------------------------------------------------------------------------
function openReport(kind, ym) {
  const s = settings();
  const t = ym ? `${ym}-31` : todayKey();
  const from = kind === 'year' ? t.slice(0, 4) + '-01-01' : t.slice(0, 7) + '-01';
  const title = kind === 'year' ? `Retrospectiva ${t.slice(0, 4)}` : `Relatório de ${monthLabel(t.slice(0, 7))}`;
  const ds = days().filter((d) => d.date >= from && d.date <= t).sort((a, b) => a.date.localeCompare(b.date));
  const tx = txs().filter((x) => x.date >= from && x.date <= t);
  const inc = tx.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount, 0);
  const out = tx.filter((x) => x.kind !== 'in').reduce((a, x) => a + x.amount, 0);
  const bycat = {}; tx.filter((x) => x.kind !== 'in').forEach((x) => (bycat[x.cat] = (bycat[x.cat] || 0) + x.amount));
  const sl = avg(ds.map((d) => sleepHours(d.sleepStart, d.sleepEnd)));
  const mood = avg(ds.map((d) => d.mood || null));
  const ws = ds.filter((d) => d.weight);
  const wDelta = ws.length >= 2 ? ws[ws.length - 1].weight - ws[0].weight : null;
  const sum = (f) => ds.reduce((a, d) => a + (f(d) || 0), 0);
  const full = ds.filter((d) => dayScore(d, s) >= 1).length;
  const readB = books().filter((b) => b.status === 'lido' && (b.finishedAt || '') >= from);
  const gdone = goals().filter((g) => g.done && (g.doneAt || '') >= from);
  const wins = ds.filter((d) => d.win).slice(-12);
  const lessons = ds.filter((d) => d.lesson).slice(-8);
  const grat = []; ds.forEach((d) => (d.grat || []).filter(Boolean).forEach((g) => grat.push(g)));
  const best = ds.map((d) => ({ d, sc: dayScore(d, s) })).sort((a, b) => b.sc - a.sc)[0];
  const x = xpInfo();
  const row = (k, v) => `<div class="lr-stat"><span>${k}</span><b>${v}</b></div>`;
  const html = `<div class="lr-page">
    <div class="lr-head"><div><small>Vida pessoal</small><h1>${esc(title)}</h1><p>${C.fromDateKey(from).toLocaleDateString('pt-BR')} a ${C.fromDateKey(t).toLocaleDateString('pt-BR')} · ${ds.length} dias registrados · nível ${x.level}</p></div><div class="lr-act"><button type="button" class="btn btn-primary" data-lr="print">Salvar PDF / imprimir</button><button type="button" class="btn" data-lr="close">Fechar</button></div></div>
    <h2>Corpo e mente</h2>
    <div class="lr-grid">${row('Sono médio', hm(sl))}${row('Humor médio', mood ? num(mood) + '/5' : '—')}${row('Água', num(sum((d) => (d.water || 0) * s.cup) / 1000) + ' L')}${row('Meditação', sum((d) => d.medMin) + ' min')}${row('Leitura', sum((d) => d.readPages) + ' páginas')}${row('Movimento', sum((d) => d.exMin) + ' min')}${row('Estudos', hm(sum((d) => d.studyMin) / 60))}${row('Peso', wDelta != null ? `${num(ws[ws.length - 1].weight)} kg (${wDelta > 0 ? '+' : ''}${num(wDelta)})` : ws.length ? num(ws[0].weight) + ' kg' : '—')}${row('Dias 100%', full)}</div>
    ${growReport({ items }, from, t, kind === 'year')}
    <h2>Dinheiro</h2>
    <div class="lr-grid">${row('Entradas', brl(inc))}${row('Saídas', brl(out))}${row('Saldo', brl(inc - out))}${row('Guardado', inc ? Math.round(((inc - out) / inc) * 100) + '%' : '—')}</div>
    ${Object.keys(bycat).length ? `<div class="lr-cats">${Object.entries(bycat).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, v]) => `<div><span>${esc(c)}</span><i style="width:${Math.round((v / out) * 100)}%"></i><b>${brl(v)}</b></div>`).join('')}</div>` : ''}
    ${readB.length || gdone.length ? `<h2>Conquistas</h2><ul>${readB.map((b) => `<li>📚 Terminou <b>${esc(b.title)}</b>${b.rating ? ' ' + '★'.repeat(b.rating) : ''}</li>`).join('')}${gdone.map((g) => `<li>🏆 ${esc(g.title)}</li>`).join('')}</ul>` : ''}
    ${best && best.sc > 0 ? `<p>⭐ Melhor dia: <b>${C.fromDateKey(best.d.date).toLocaleDateString('pt-BR')}</b> (${Math.round(best.sc * 100)}% das metas)</p>` : ''}
    ${wins.length ? `<h2>Vitórias</h2><ul>${wins.map((d) => `<li><b>${C.fromDateKey(d.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</b> ${esc(d.win)}</li>`).join('')}</ul>` : ''}
    ${lessons.length ? `<h2>Aprendizados</h2><ul>${lessons.map((d) => `<li>${esc(d.lesson)}</li>`).join('')}</ul>` : ''}
    ${grat.length ? `<h2>Gratidão</h2><p class="lr-grat">${grat.slice(-15).map((g) => esc(g)).join(' · ')}</p>` : ''}
  </div>`;
  let el = document.getElementById('lfReport');
  if (!el) {
    document.body.insertAdjacentHTML('beforeend', '<div id="lfReport" class="lf-report" role="dialog" aria-label="Relatório"></div>');
    el = document.getElementById('lfReport');
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-lr]'); if (!b) return; if (b.dataset.lr === 'print') window.print(); else { el.hidden = true; document.body.classList.remove('lr-open'); } });
  }
  el.innerHTML = html;
  el.hidden = false;
  document.body.classList.add('lr-open');
}

// -----------------------------------------------------------------------------
// Check-in guiado (manhã e noite)
// -----------------------------------------------------------------------------
const CK = { kind: null, step: 0, date: null, draft: {} };
function ckSteps(kind) {
  return kind === 'manha'
    ? [['sleep', '😴 Como foi a noite?'], ['mood', '🙂 Como você está agora?'], ['weight', '⚖️ Peso de hoje (opcional)'], ['focus', '🎯 Prioridade pessoal de hoje']]
    : [['moodday', '🙂 Como foi o dia?'], ['grat', '🙏 3 coisas boas de hoje'], ['win', '🏆 Vitória e aprendizado']].concat((settings().values || []).length ? [['values', '🧭 Vivi meus valores hoje?']] : []).concat([['intent', '🌙 Amanhã'], ['habits', '✅ Fechando o dia']]);
}
function ckBody() {
  const s = settings();
  const d = Object.assign({}, day(CK.date), CK.draft);
  const steps = ckSteps(CK.kind);
  const [id, title] = steps[CK.step];
  const last = days().filter((x) => x.date < CK.date && x.sleepStart).sort((a, b) => b.date.localeCompare(a.date))[0] || {};
  let body = '';
  if (id === 'sleep') body = `<div class="lf-row lf-times"><label>Dormi <input class="input" type="time" data-ck="sleepStart" value="${esc(d.sleepStart || last.sleepStart || '23:30')}"></label><label>Acordei <input class="input" type="time" data-ck="sleepEnd" value="${esc(d.sleepEnd || last.sleepEnd || '07:30')}"></label></div><span class="lf-label">Qualidade do sono</span>${ckDots('sleepQ', d.sleepQ, ['😫', '😕', '😐', '🙂', '😴'])}`;
  if (id === 'mood' || id === 'moodday') body = `<span class="lf-label">Humor</span>${ckDots('mood', d.mood, MOODS)}<span class="lf-label">Energia</span>${ckDots('energy', d.energy, ENERGY)}${id === 'moodday' ? `<span class="lf-label">O que mais marcou?</span><div class="lf-chips">${TAGS.map((t) => `<button type="button" class="lf-chip" data-ckt="${esc(t)}" aria-pressed="${(d.tags || []).includes(t)}">${esc(t)}</button>`).join('')}</div>` : ''}`;
  if (id === 'weight') { const lw = lastWeight(CK.date); body = `<div class="lf-row"><input class="input lf-in-num lf-big-in" type="text" inputmode="decimal" data-ck="weight" data-num="1" value="${d.weight ? esc(String(d.weight).replace('.', ',')) : ''}" placeholder="${lw ? esc(String(lw.weight).replace('.', ',')) : '0,0'}"> <span>kg</span></div><p class="muted lf-small">${lw ? `Último: ${num(lw.weight)} kg em ${C.fromDateKey(lw.date).toLocaleDateString('pt-BR')}.` : ''} Pode pular se não se pesou.</p>`; }
  if (id === 'focus') { const yi = day(addDays(CK.date, -1)).intent; body = `${yi ? `<p class="muted">Ontem você se propôs: <b>${esc(yi)}</b></p>` : ''}<input class="input" data-ck="focus" value="${esc(d.focus || yi || '')}" placeholder="Ex.: treinar no almoço, ligar para minha mãe, dormir antes da meia-noite" autocorrect="on" spellcheck="true" autocapitalize="sentences"><p class="muted lf-small">Uma coisa só, que faça o dia valer a pena fora do trabalho.</p>`; }
  if (id === 'grat') body = `<p class="muted lf-small lf-prompt-mini">${esc(promptOf(CK.date))}</p>${[0, 1, 2].map((i) => `<input class="input" data-ckg="${i}" value="${esc((d.grat || [])[i] || '')}" placeholder="${i + 1}." autocorrect="on" spellcheck="true" autocapitalize="sentences">`).join('')}`;
  if (id === 'win') body = `<label><span class="lf-label">🏆 Vitória do dia</span><input class="input" data-ck="win" value="${esc(d.win || '')}" autocorrect="on" spellcheck="true" autocapitalize="sentences"></label><label><span class="lf-label">💡 O que aprendi</span><input class="input" data-ck="lesson" value="${esc(d.lesson || '')}" autocorrect="on" spellcheck="true" autocapitalize="sentences"></label><label><span class="lf-label">✍️ Algo mais sobre o dia? (vai para o diário)</span><textarea class="input" rows="3" data-ck="journalAdd" autocorrect="on" spellcheck="true" autocapitalize="sentences"></textarea></label>`;
  if (id === 'values') body = `<p class="muted">${(s.values || []).map(esc).join(' · ')}</p>${ckDots('valuesScore', d.valuesScore, ['1', '2', '3', '4', '5'])}<p class="muted lf-small">1 = longe deles · 5 = fui exatamente quem eu quero ser.</p>`;
  if (id === 'intent') body = `<label><span class="lf-label">Intenção para amanhã</span><input class="input" data-ck="intent" value="${esc(d.intent || '')}" placeholder="O que vai fazer amanhã ser bom?" autocorrect="on" spellcheck="true" autocapitalize="sentences"></label>`;
  if (id === 'habits') {
    const hs = habitsOf(s);
    const waterMl = (d.water || 0) * s.cup;
    body = `<div class="lf-cksum">
      <span>💧 ${num(waterMl / 1000, 2)} L de ${num(s.waterGoal / 1000, 1)} L</span><span>🧘 ${d.medMin || 0} de ${s.medGoal} min</span><span>📖 ${d.readPages || 0} de ${s.readGoal} págs</span><span>🏃 ${d.exMin || 0} de ${s.exGoal} min</span></div>
      ${hs.length ? `<span class="lf-label">Hábitos de hoje</span><div class="lf-habits">${hs.map((h) => `<button type="button" class="lf-habit" data-ckh="${esc(h.id)}" aria-pressed="${!!(d.habits || {})[h.id]}"><span>${esc(h.emoji || '✅')}</span>${esc(h.name)}</button>`).join('')}</div>` : ''}
      <p class="muted lf-small">Esqueceu de anotar algo? Ajuste no Hoje depois.</p>`;
  }
  return `<div class="lf-ckhead"><span class="muted">${CK.kind === 'manha' ? '☀️ Check-in da manhã' : '🌙 Check-in da noite'} · ${CK.step + 1}/${steps.length}</span><div class="lf-ckprog">${steps.map((_, i) => `<i class="${i <= CK.step ? 'on' : ''}"></i>`).join('')}</div></div>
    <h2 class="lf-cktitle">${title}</h2>
    <div class="lf-ckbody">${body}</div>
    <div class="lf-row lf-ckfoot">${CK.step ? '<button type="button" class="btn" data-ckn="back">Voltar</button>' : '<button type="button" class="btn btn-ghost" data-ckn="close">Agora não</button>'}<span style="flex:1"></span>${id === 'weight' ? '<button type="button" class="btn btn-ghost" data-ckn="next">Pular</button>' : ''}<button type="button" class="btn btn-primary" data-ckn="next">${CK.step === steps.length - 1 ? 'Concluir ✓' : 'Próximo'}</button></div>`;
}
const ckDots = (f, val, set) => `<div class="lf-dots lf-dots-lg">${set.map((e, i) => `<button type="button" data-ckd="${f}" data-v="${i + 1}" aria-pressed="${val === i + 1}">${e}</button>`).join('')}</div>`;
function ckCollect(dlg) {
  dlg.querySelectorAll('[data-ck]').forEach((el) => {
    let v = el.value.trim();
    if (el.dataset.num) { v = parseNum(v); if (v != null && (v < 20 || v > 400)) v = null; }
    CK.draft[el.dataset.ck] = v === '' ? null : v;
  });
  const g = dlg.querySelectorAll('[data-ckg]');
  if (g.length) CK.draft.grat = [...g].map((el) => el.value.trim());
}
async function ckFinish() {
  const d = day(CK.date);
  const patch = Object.assign({}, CK.draft);
  if (patch.journalAdd) { patch.journal = (d.journal ? d.journal.trim() + '\n\n' : '') + patch.journalAdd; }
  delete patch.journalAdd;
  if (patch.weight == null) delete patch.weight;
  patch[CK.kind === 'manha' ? 'ckMorning' : 'ckNight'] = true;
  await patchDay(CK.date, patch);
  const sc = Math.round(dayScore(Object.assign({}, d, patch), settings()) * 100);
  H.toast(CK.kind === 'manha' ? '☀️ Check-in feito. Bom dia!' : `🌙 Dia fechado com ${sc}% das metas. Boa noite!`);
}
function openCheckin(kind, date) {
  let dlg = document.getElementById('lfCheck');
  if (!dlg) {
    document.body.insertAdjacentHTML('beforeend', '<dialog id="lfCheck" class="dialog lf-check-dlg" aria-label="Check-in"><div id="lfCheckBody"></div></dialog>');
    dlg = document.getElementById('lfCheck');
    dlg.addEventListener('click', async (e) => {
      const n = e.target.closest('[data-ckn]');
      const dd = e.target.closest('[data-ckd]');
      const tg = e.target.closest('[data-ckt]');
      const hb = e.target.closest('[data-ckh]');
      const cur = Object.assign({}, day(CK.date), CK.draft);
      if (dd) { ckCollect(dlg); const f = dd.dataset.ckd; const v = Number(dd.dataset.v); CK.draft[f] = cur[f] === v ? null : v; return ckRender(); }
      if (tg) { ckCollect(dlg); const t = (cur.tags || []).slice(); const i = t.indexOf(tg.dataset.ckt); if (i >= 0) t.splice(i, 1); else t.push(tg.dataset.ckt); CK.draft.tags = t; return ckRender(); }
      if (hb) { const h = Object.assign({}, cur.habits || {}); if (h[hb.dataset.ckh]) delete h[hb.dataset.ckh]; else h[hb.dataset.ckh] = true; CK.draft.habits = h; return ckRender(); }
      if (!n) return;
      ckCollect(dlg);
      if (n.dataset.ckn === 'close') return dlg.close();
      if (n.dataset.ckn === 'back') { CK.step = Math.max(0, CK.step - 1); return ckRender(); }
      if (CK.step < ckSteps(CK.kind).length - 1) { CK.step++; return ckRender(); }
      dlg.close();
      await ckFinish();
    });
  }
  CK.kind = kind; CK.step = 0; CK.date = date || todayKey(); CK.draft = {};
  ckRender();
  dlg.showModal();
}
function ckRender() {
  const box = document.getElementById('lfCheckBody');
  box.innerHTML = ckBody();
  const first = box.querySelector('input:not([type=time]), textarea');
  if (first && !('ontouchstart' in window)) setTimeout(() => first.focus(), 30);
}

// -----------------------------------------------------------------------------
// Timer de meditação (respiração guiada)
// -----------------------------------------------------------------------------
let timer = null;
function openTimer(min, kind = 'med') {
  let dlg = document.getElementById('lfTimer');
  if (!dlg) {
    document.body.insertAdjacentHTML('beforeend', `<dialog id="lfTimer" class="dialog lf-timer" aria-label="Meditação">
      <div class="lf-breath"><div class="lf-breath-c"></div><span id="lfBreathTxt">Inspire</span></div>
      <div class="lf-timer-t" id="lfTimerT">10:00</div>
      <p class="muted" id="lfTimerSub">Respiração 4-4-4-4: inspire, segure, solte, segure.</p>
      <div class="lf-row lf-center"><button type="button" class="btn" data-lft="pause">Pausar</button><button type="button" class="btn btn-primary" data-lft="done">Concluir</button><button type="button" class="btn btn-ghost" data-lft="cancel">Cancelar</button></div>
    </dialog>`);
    dlg = document.getElementById('lfTimer');
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lft]');
      if (!b) return;
      if (b.dataset.lft === 'pause') {
        if (timer.paused) { timer.end = Date.now() + timer.left; timer.pausedMs += Date.now() - timer.pausedAt; timer.paused = false; b.textContent = 'Pausar'; dlg.classList.remove('is-paused'); }
        else { timer.left = timer.end - Date.now(); timer.pausedAt = Date.now(); timer.paused = true; b.textContent = 'Continuar'; dlg.classList.add('is-paused'); }
      } else finishTimer(b.dataset.lft === 'done');
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finishTimer(false); });
  }
  const mode = kind === 'proc' ? { n: 'Destravar', ph: null, tip: V.procTip || 'Só o primeiro passo.' } : kind === 'study' ? { n: 'Foco', ph: null, tip: `🎓 Foco total por ${min} min${settings().course ? ': ' + settings().course : ''}. Celular longe, uma coisa só.` } : MODES[settings().medMode || 'box'] || MODES.box;
  timer = { pid: V.procId, min, start: Date.now(), end: Date.now() + min * 60000, paused: false, left: 0, date: V.date, mode, pausedMs: 0, kind };
  dlg.querySelector('#lfTimerSub').textContent = mode.tip;
  dlg.classList.toggle('is-study', kind === 'study' || kind === 'proc');
  dlg.classList.toggle('is-free', !mode.ph);
  dlg.classList.remove('is-paused');
  dlg.dataset.phase = '';
  dlg.querySelector('[data-lft="pause"]').textContent = 'Pausar';
  dlg.showModal();
  try { navigator.wakeLock && navigator.wakeLock.request('screen').then((l) => (timer.lock = l)).catch(() => {}); } catch {}
  tick();
}
function tick() {
  if (!timer) return;
  const dlg = document.getElementById('lfTimer');
  const left = timer.paused ? timer.left : timer.end - Date.now();
  const s = Math.max(0, Math.ceil(left / 1000));
  dlg.querySelector('#lfTimerT').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const ph = timer.mode.ph;
  const circle = dlg.querySelector('.lf-breath-c');
  if (!ph) {
    dlg.querySelector('#lfBreathTxt').textContent = timer.paused ? 'Pausado' : timer.kind === 'study' || timer.kind === 'proc' ? 'Foco' : 'Respire';
  } else if (!timer.paused) {
    const cycle = ph.reduce((a, p) => a + p[0], 0);
    let t = (((Date.now() - timer.start - timer.pausedMs) / 1000) % cycle);
    let i = 0;
    while (t >= ph[i][0]) { t -= ph[i][0]; i++; }
    const cur = ph[i];
    if (dlg.dataset.phase !== String(i)) {
      dlg.dataset.phase = i;
      circle.style.transitionDuration = cur[0] + 's';
      circle.style.transform = cur[2] ? 'scale(2)' : 'scale(1)';
    }
    dlg.querySelector('#lfBreathTxt').textContent = `${cur[1]} ${Math.ceil(cur[0] - t)}`;
  } else dlg.querySelector('#lfBreathTxt').textContent = 'Pausado';
  if (!timer.paused && left <= 0) {
    try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 528; g.gain.setValueAtTime(0.0001, a.currentTime); g.gain.exponentialRampToValueAtTime(0.3, a.currentTime + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 2.5); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 2.6); } catch {}
    try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch {}
    return finishTimer(true);
  }
  setTimeout(tick, 250);
}
function finishTimer(save_) {
  if (!timer) return;
  const t = timer;
  timer = null;
  try { t.lock && t.lock.release(); } catch {}
  const dlg = document.getElementById('lfTimer');
  dlg && dlg.open && dlg.close();
  const remaining = t.paused ? t.left : Math.max(0, t.end - Date.now());
  const done = Math.round((t.min * 60000 - remaining) / 60000);
  const mins = save_ ? Math.max(1, Math.min(t.min, done)) : 0;
  if (mins && t.kind === 'proc') {
    const p = procs().find((x) => x.id === t.pid);
    if (p) save(Object.assign({}, p, { mins: (p.mins || 0) + mins, log: (p.log || []).concat({ d: todayKey(), m: mins }).slice(-60) })).then(rerender);
    H.toast(`🚀 ${mins} min de foco. ${p && p.reward ? `Agora: ${p.reward}.` : 'Você começou, que é a parte difícil.'}`);
  } else if (mins) {
    const f = t.kind === 'study' ? 'studyMin' : 'medMin';
    patchDay(t.date, (cur) => ({ [f]: (cur[f] || 0) + mins }));
    H.toast(t.kind === 'study' ? `🎓 ${mins} min de estudo registrados. Faça uma pausa de 5 min.` : `🧘 ${mins} min de meditação registrados.`);
  }
}

// -----------------------------------------------------------------------------
// Eventos
// -----------------------------------------------------------------------------
function rerender() {
  if (!V.el || V.el.closest('[hidden]')) return;
  renderLifeInto(V.el);
}
/** Redesenha sem roubar o foco de quem está digitando. */
let badgeSeen = null;
function checkBadges() {
  try {
    const got = achievements().filter((x) => x[3]).map((x) => x[1]);
    const key = 'ct-life-badges:' + Sync.id;
    if (badgeSeen == null) { badgeSeen = JSON.parse(localStorage.getItem(key) || 'null'); if (!badgeSeen) { badgeSeen = got; localStorage.setItem(key, JSON.stringify(got)); return; } }
    const fresh = got.filter((n) => !badgeSeen.includes(n));
    if (fresh.length) { badgeSeen = got; localStorage.setItem(key, JSON.stringify(got)); H.toast(`🏆 Conquista desbloqueada: ${fresh.join(', ')}!`); }
  } catch {}
}
export function renderLifeInto(el) {
  V.el = el;
  const a = document.activeElement;
  if (a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox') {
    V.pending = true;
    return;
  }
  V.pending = false;
  el.innerHTML = renderLife();
  labelFields(el);
  if (meta() && !locked()) checkBadges();
}

function csvDiary() {
  const s = settings();
  const rows = [['Data', 'Água (L)', 'Dormiu', 'Acordou', 'Sono (h)', 'Qualidade sono', 'Peso', 'Humor', 'Energia', 'Movimento (min)', 'Tipo', 'Meditação (min)', 'Leitura (págs)', 'Café', 'Almoço', 'Lanche', 'Jantar', 'Extra', 'Gratidão', 'Vitória', 'Aprendizado', 'Diário']];
  days().sort((a, b) => a.date.localeCompare(b.date)).forEach((d) => {
    const m = d.meals || {};
    rows.push([d.date, d.water ? num((d.water * s.cup) / 1000, 2) : '', d.sleepStart || '', d.sleepEnd || '', (sleepHours(d.sleepStart, d.sleepEnd) != null ? num(sleepHours(d.sleepStart, d.sleepEnd), 2) : ''), d.sleepQ || '', d.weight || '', d.mood || '', d.energy || '', d.exMin || '', d.exType || '', d.medMin || '', d.readPages || '',
      ...MEALS.map(([k]) => (m[k] ? (m[k].t || '') + (m[k].q ? ` (${({ b: 'bem', m: 'médio', r: 'pesou' })[m[k].q]})` : '') : '')), (d.grat || []).filter(Boolean).join(' | '), d.win || '', d.lesson || '', d.journal || '']);
  });
  downloadCsv(`vida-pessoal-diario-${todayKey()}.csv`, rows);
}
function csvFin(onlyMonth) {
  const rows = [['Data', 'Tipo', 'Categoria', 'Descrição', 'Valor']];
  txs().filter((t) => !onlyMonth || monthOf(t.date) === V.month).sort((a, b) => a.date.localeCompare(b.date))
    .forEach((t) => rows.push([t.date, t.kind === 'in' ? 'Entrada' : 'Saída', t.cat || '', t.desc || '', (t.kind === 'in' ? 1 : -1) * t.amount]));
  downloadCsv(`vida-pessoal-financas-${onlyMonth ? V.month : todayKey()}.csv`, rows);
}

/** Recriptografa (ou abre) todos os itens com uma chave nova (ou sem chave). */
async function rekey(newKey, newMeta) {
  const all = items().filter((x) => x.type !== 'ilegivel');
  const now = new Date().toISOString();
  const ups = [];
  for (const rec of all) {
    const fields = Object.assign({}, rec);
    delete fields.id; delete fields.createdAt; delete fields.updatedAt;
    if (newKey) ups.push({ id: rec.id, type: 'x', createdAt: rec.createdAt || now, updatedAt: now, enc: await seal(fields, newKey) });
    else { const data = Object.assign({}, fields); delete data.type; delete data.date; ups.push({ id: rec.id, type: rec.type, date: rec.date || null, data, createdAt: rec.createdAt || now, updatedAt: now }); }
  }
  PLAIN.clear(); dirty();
  if (newKey) await rememberKey(newKey); else forgetKey();
  await Sync.upsert('life', C.normalizeLife(Object.assign({ id: 'life-meta', type: 'meta', createdAt: now, updatedAt: now }, newMeta)));
  dirty();
  for (const it of ups) { await Sync.upsert('life', C.normalizeLife(it)); dirty(); }
  dirty();
}
async function setPassword(p) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await derive(p, salt);
  await rekey(key, { salt, check: await seal('ok', key) });
}

/** Resumo da Vida na tela inicial (Tarefas). */
export function lifeStrip() {
  try {
    if (!Sync.v4() || !(Sync.serverColls || []).includes('life') || !meta()) return '';
    if (encrypted() && !KEY) { restoreKey(); return ''; }
    const s = settings();
    const t = todayKey();
    const d = day(t);
    const sc = Math.round(dayScore(d, s) * 100);
    const hs = habitsOf(s);
    const hd = hs.filter((h) => (d.habits || {})[h.id]).length;
    setTimeout(() => { try { maybeHello(); } catch {} }, 900);
    return `<section class="card lf-strip">
      ${(() => { const one = todayOne(s, t); if (one.done) return ''; const st = onePct(); const [, steps] = TRACKS[one.t]; const late = new Date().getHours() >= 20; return `<button type="button" class="lf-strip-one" data-lfs="one" title="Seu 1% de hoje">${late ? '🌙 <b>Ainda dá tempo:</b>' : '🌱 <b>1%:</b>'} ${esc(one.custom || steps[st.lv[one.t]])}</button>`; })()}
      <a href="#/vida" class="lf-strip-main"><span class="lf-ring lf-ring-sm" style="--p:${sc}"><span>${sc}%</span></span><span><strong>${(() => { const st = onePct(); return `${plantOf(st.doneDays)[1]} Vida hoje${st.streakN ? ` · ${st.streakN}🔥` : ''}`; })()}</strong><small>${(() => { const r = readiness(s); return r != null ? `⚡ ${r} · ` : ''; })()}💧 ${num(((d.water || 0) * s.cup) / 1000, 2)}/${num(s.waterGoal / 1000, 1)} L · 🧘 ${d.medMin || 0}/${s.medGoal} · 📖 ${d.readPages || 0}/${s.readGoal}${hs.length ? ` · ✅ ${hd}/${hs.length}` : ''}</small></span></a>
      ${(() => { const h = new Date().getHours(); if (h < 15 && !d.ckMorning) return '<button type="button" class="btn btn-sm btn-primary" data-lfs="manha">☀️ Check-in</button>'; if (h >= 19 && !d.ckNight) return '<button type="button" class="btn btn-sm btn-primary" data-lfs="noite">🌙 Fechar o dia</button>'; return ''; })()}
      ${hs.length && hd < hs.length ? `<a href="#/vida" class="btn btn-sm btn-ghost lf-strip-habits">✅ ${hs.length - hd} hábito${hs.length - hd > 1 ? 's' : ''} por fazer</a>` : ''}
      ${d.mood ? '' : `<span class="lf-strip-mood">Como você está? ${MOODS.map((e, i) => `<button type="button" data-lfs="mood" data-v="${i + 1}" aria-label="Humor ${i + 1}">${e}</button>`).join('')}</span>`}
      ${bedLine(s) ? `<span class="lf-strip-bed">${bedLine(s)}</span>` : ''}
      ${(() => { const h = new Date().getHours(); const exp = Math.max(0, Math.min(1, (h - 7) / 14)); const behind = (d.water || 0) * s.cup < s.waterGoal * exp * 0.7 && h >= 10; return `<button type="button" class="btn btn-sm${behind ? ' btn-primary' : ''}" data-lfs="water" title="${behind ? 'Você está atrás na água' : ''}">${behind ? '💧 Beber água' : '+1 💧'}</button>`; })()}
    </section>`;
  } catch { return ''; }
}

export function initLife(helpers) {
  document.addEventListener('click', (e) => {
    const g = e.target.closest?.('[data-grow-shortcut]');
    if (!g) return;
    V.tab = 'crescer';
    openArea(g.dataset.growShortcut);
  }, true);
  H = helpers;
  Sync.onChange(dirty);
  setInterval(() => { try { if (V.el && !V.el.closest('[hidden]') && V.tab === 'hoje' && !locked() && settings().fast) rerender(); } catch {} }, 60000);
  document.addEventListener('focusout', () => {
    if (!V.pending || !V.el) return;
    setTimeout(() => { const a = document.activeElement; if (!(a && V.el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) rerender(); }, 0);
  });
  document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('lf-meas')) V.measOpen = e.target.open; }, true);
  document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('lf-whist')) V.histOpen = e.target.open; }, true);
  document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('lf-dl')) V['dl' + e.target.dataset.k] = e.target.open; }, true);
  document.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.fold; if (k) { try { localStorage.setItem('ct-fold-' + k, e.target.open ? '1' : '0'); } catch {} } }, true);
  document.addEventListener('toggle', (e) => { const k = e.target.dataset && e.target.dataset.prep; if (k) { if (e.target.open) V.prep = k; else if (V.prep === k) V.prep = null; } }, true);
  document.addEventListener('click', async (e) => {
    const sb = e.target.closest('[data-lfs]');
    if (sb && !locked() && (sb.dataset.lfs === 'manha' || sb.dataset.lfs === 'noite')) return openCheckin(sb.dataset.lfs, todayKey());
    if (sb && !locked() && sb.dataset.lfs === 'one') return doOne(todayKey());
    if (sb && !locked() && sb.dataset.lfs === 'mood') { await patchDay(todayKey(), { mood: Number(sb.dataset.v) }); return H.toast('Humor anotado. Obrigado por se ouvir. 🙂'); }
    if (sb && !locked()) {
      const s = settings(); const t = todayKey();
      let n = 0;
      await patchDay(t, (cur) => { n = (cur.water || 0) + 1; return { water: n, waterAt: Date.now() }; });
      H.toast(n * s.cup >= s.waterGoal && (n - 1) * s.cup < s.waterGoal ? '💧 Meta de água batida!' : `💧 ${num((n * s.cup) / 1000, 2)} L hoje`, { label: 'Desfazer', fn: () => patchDay(t, (cur) => ({ water: Math.max(0, (cur.water || 0) - 1) })) });
      return;
    }
    const b = e.target.closest('[data-lf]');
    if (!b || !b.closest('[data-view="life"]')) return;
    const a = b.dataset.lf;
    const v = b.dataset.v;
    if (a === 'tab') { V.tab = v; rerender(); window.scrollTo(0, 0); return; }
    if (a === 'prev' || a === 'next') { V.date = addDays(V.date, a === 'prev' ? -1 : 1); if (V.date > todayKey()) V.date = todayKey(); return rerender(); }
    if (a === 'today') { V.date = todayKey(); return rerender(); }
    if (a === 'goto') { V.date = v; window.scrollTo(0, 0); return rerender(); }
    if (a === 'mprev' || a === 'mnext') { V.month = addMonths(V.month, a === 'mprev' ? -1 : 1); return rerender(); }
    if (a === 'range') { V.range = Number(v); return rerender(); }
    if (a === 'wprev' || a === 'wnext') { V.date = addDays(mondayOf(V.date), a === 'wprev' ? -7 : 7); if (V.date > todayKey()) V.date = todayKey(); return rerender(); }
    if (a === 'gotohoje') { V.date = v; V.tab = 'hoje'; window.scrollTo(0, 0); return rerender(); }
    if (a === 'budgetedit') { V.budgetEdit = !V.budgetEdit; return rerender(); }
    if (a === 'gp') { V.gp = v; return rerender(); }
    if (a === 'rtedit') { V.rtEdit = !V.rtEdit; return rerender(); }
    if (a === 'hedit') { V.hEdit = v || null; return rerender(); }
    if (a === 'eff') { V.eff = v; return rerender(); }
    if (a === 'simple') { const s = settings(); const simple = s.simple !== false; await saveSettings({ simple: !simple }); V.tab = 'hoje'; window.scrollTo(0, 0); return H.toast(simple ? 'Modo completo: todas as ferramentas à vista.' : '✨ Modo simples: só o essencial.'); }
    if (a === 'onedone' || a === 'oneundo' || a === 'oneswap') {
      const s = settings();
      const st = onePct();
      const cur = todayOne(s, V.date);
      if (a === 'oneswap') { const i = TRACK_KEYS.indexOf(cur.t); return patchDay(V.date, { one: { t: TRACK_KEYS[(i + 1) % TRACK_KEYS.length], done: false } }); }
      if (a === 'oneundo') return patchDay(V.date, { one: { t: cur.t, done: false, custom: cur.custom || null } });
      return doOne(V.date);
    }
    if (a === 'onemini') return doOne(V.date, { mini: true });
    if (a === 'oneadj') { const s = settings(); const cur = todayOne(s, V.date); const adj = Object.assign({}, s.pctAdj || {}); adj[cur.t] = (adj[cur.t] || 0) + Number(v); await saveSettings({ pctAdj: adj }); return H.toast(Number(v) < 0 ? 'Desceu um degrau. Pequeno e feito vale mais que grande e adiado.' : 'Subiu um degrau. Bora!'); }
    if (a === 'onecustom') { const s = settings(); const cur = todayOne(s, V.date); const txt = prompt('Qual é o seu 1% de hoje? (uma ação bem pequena)'); if (!txt || !txt.trim()) return; return patchDay(V.date, { one: { t: cur.t, done: false, custom: txt.trim().slice(0, 80) } }); }
    if (a === 'oneweek') { await saveSettings({ pctFocus: v, pctFocusUntil: addDays(todayKey(), 6) }); return H.toast(`🎯 Semana de ${TRACKS[v][0]}: 7 dias de 1% nessa área.`); }
    if (a === 'winq' || a === 'delwin') { const i = Number(v); return patchDay(V.date, (cur) => { const w = Array.isArray(cur.wins) ? cur.wins.slice() : []; if (a === 'winq') { if (!w.includes(v)) w.push(v); } else w.splice(i, 1); return { wins: w.slice(0, 20) }; }); }
    if (a === 'bonus') { await patchDay(V.date, { bonus: v }); H.toast('⭐ Bônus! Você foi além do 1% hoje.'); celebrate(); return; }
    if (a === 'bonusnext') { V.bonusN = (V.bonusN || 0) + 1; return rerender(); }
    if (a === 'avoid') return patchDay(V.date, { avoid: { t: v, ok: null } });
    if (a === 'avoidok') { await patchDay(V.date, (cur) => ({ avoid: Object.assign({}, cur.avoid || {}, { ok: v === '1' }) })); if (v === '1') { H.toast('🚫 Uma coisa a menos. Isso também é 1%.'); celebrate(); } return; }
    if (a === 'shareone' || a === 'sharepartner') {
      const st = onePct(); const pl = plantOf(st.doneDays);
      if (a === 'shareone') return shareText(`${pl[1]} ${st.doneDays} dias melhorando 1% por dia!\n🔥 Sequência: ${st.streakN} dias\n📈 Hoje estou ${Math.round((st.mult - 1) * 100)}% melhor que no dia 1.\nPequeno todo dia, gigante em um ano. #1porcentoaodia`, H.toast, 'Minha evolução 1%');
      const mon = mondayOf(todayKey());
      const wk = Array.from({ length: 7 }, (_, i) => day(addDays(mon, i))).filter((x) => x.date <= todayKey());
      const done = wk.filter((x) => x.one && x.one.done).length;
      const wins = wk.reduce((s2, x) => s2 + (Array.isArray(x.wins) ? x.wins.length : 0), 0);
      return shareText(`🤝 Meu check-in da semana:\n🌱 1% feito em ${done} de ${wk.length} dias\n🏅 ${wins} pequenas vitórias\n🔥 Sequência: ${st.streakN} dias\nMe cobra semana que vem? E você, como foi a sua?`, H.toast, 'Check-in da semana');
    }
    if (a === 'deltrack') { if (!(await H.confirmDialog({ title: 'Remover esta trilha?', message: 'Os dias de 1% feitos nela continuam contando.', confirmLabel: 'Remover' }))) return; const s = settings(); return saveSettings({ myTracks: (s.myTracks || []).filter((t) => t.id !== v), pctFocus: s.pctFocus === v ? null : s.pctFocus }); }
    if (a === 'light') { await patchDay(V.date, { light: v === '1' }); return H.toast(v === '1' ? '🫶 Dia leve: faça o mínimo com carinho. Amanhã a gente sobe de novo.' : 'Dia leve desativado.'); }
    if (a === 'feel') {
      const s = settings(); const cur = todayOne(s, V.date);
      await patchDay(V.date, (c) => ({ one: Object.assign({}, c.one || {}, { feel: v }) }));
      const recent = days().filter((x) => x.one && x.one.done && x.one.t === cur.t && x.one.feel).sort((a2, b2) => b2.date.localeCompare(a2.date)).slice(0, 3).map((x) => x.one.feel);
      const adj = Object.assign({}, s.pctAdj || {});
      if (v === 'facil' && recent.length >= 3 && recent.every((x) => x === 'facil')) { adj[cur.t] = (adj[cur.t] || 0) + 1; await saveSettings({ pctAdj: adj }); return H.toast('😎 Três vezes fácil seguidas: subi um degrau para você.'); }
      if (v === 'dificil' && recent.length >= 2 && recent.slice(0, 2).every((x) => x === 'dificil')) { adj[cur.t] = (adj[cur.t] || 0) - 1; await saveSettings({ pctAdj: adj }); return H.toast('🫶 Duas vezes difícil: desci um degrau. Ajustar não é recuar.'); }
      return H.toast('Anotado. Vou ajustando o nível pelo que você sente.');
    }
    if (a === 'pause') { const n = Number(v); await saveSettings({ pause: n ? { from: todayKey(), to: addDays(todayKey(), n - 1) } : null }); return H.toast(n ? `🏖️ Sequência pausada por ${n} dias. Volte descansado.` : 'Bem-vindo de volta! Bora retomar o 1%.'); }
    if (a === 'mintent') { const id = 'mi-' + monthOf(todayKey()); const cur = items().find((x) => x.id === id) || { id, type: 'mintent', date: monthOf(todayKey()) + '-01' }; const txt = prompt('Sua intenção para este mês, em uma frase:', cur.text || ''); if (txt == null) return; await save(Object.assign({}, cur, { text: txt.trim().slice(0, 120) })); return H.toast('🗓️ Intenção do mês definida. Ela fica no topo do Hoje.'); }
    if (a === 'guideoff') return saveSettings({ guideOff: true });
    if (a === 'cup') { const n = Number(v); const s = settings(); let before = 0; await patchDay(V.date, (cur) => { before = cur.water || 0; const w = before === n ? n - 1 : n; return w > before ? { water: w, waterAt: Date.now() } : { water: w }; }); if (before * s.cup < s.waterGoal && n * s.cup >= s.waterGoal && before !== n) { H.toast('💧 Meta de água batida!'); celebrate(); } return; }
    if (a === 'yesterday') { const yk = addDays(todayKey(), -1); const s = settings(); const cur = todayOne(s, yk); const st = onePct(); await patchDay(yk, { one: { t: cur.t, done: true, lv: st.lv[cur.t], late: true } }); H.toast('↩️ 1% de ontem marcado. Sequência salva!'); celebrate(); return; }
    if (a === 'allhabits') { const s = settings(); await patchDay(V.date, (cur) => { const hb = Object.assign({}, cur.habits || {}); habitsOf(s).forEach((h) => (hb[h.id] = true)); return { habits: hb }; }); H.toast('✅ Todos os hábitos do dia marcados!'); celebrate(); return; }
    if (a === 'csvone') { const rows = [['Data', 'Área', 'Ação', 'Nível', 'Mini', 'Como foi', 'Bônus', 'Evitou']]; days().filter((d) => d.one && d.one.done).sort((x, y) => x.date.localeCompare(y.date)).forEach((d) => { const tr = TRACKS[d.one.t]; rows.push([d.date, tr ? tr[0] : d.one.t, d.one.custom || (tr ? tr[1][Math.min(d.one.lv || 0, tr[1].length - 1)] : ''), (d.one.lv || 0) + 1, d.one.mini ? 'sim' : '', d.one.feel || '', d.bonus || '', d.avoid && d.avoid.ok ? d.avoid.t : '']); }); return downloadCsv(`jornada-1-porcento-${todayKey()}.csv`, rows); }
    if (a === 'tipnext') { V.tipN = (V.tipN || 0) + 1; return rerender(); }
    if (a === 'unplan') { const tk = addDays(todayKey(), 1); return save(Object.assign({}, day(tk), { plan1: null, one: null })); }
    if (a === 'delreward') { const s = settings(); return saveSettings({ rewards: rewardsOf(s).filter((r) => String(r.at) !== String(v)) }); }
    if (a === 'onefocus') { await saveSettings({ pctFocus: v || null, pctFocusUntil: null }); return H.toast(v ? `Foco em ${TRACKS[v][0]}: o 1% de cada dia vem dessa área.` : 'As áreas voltam a alternar todo dia.'); }
    if (a === 'letterread') { const l = items().find((x) => x.id === v); if (l) await save(Object.assign({}, l, { read: true })); return; }
    if (a === 'big3') { const mon = mondayOf(V.date); const w = items().find((x) => x.id === 'w-' + mon) || { id: 'w-' + mon, type: 'week', date: mon }; const b3 = (w.big3 || [{}, {}, {}]).concat([{}, {}, {}]).slice(0, 3).map((x) => Object.assign({}, x)); const i = Number(v); if (!b3[i].t) return H.toast('Escreva o item primeiro.'); b3[i].done = !b3[i].done; await save(Object.assign({}, w, { big3: b3 })); if (b3.every((x) => x.t && x.done)) H.toast('⭐ Os 3 grandes da semana feitos!'); return; }
    if (a === 'roll') { const s = settings(); const bu = Object.assign({}, s.budget || {}); const amt = Number(v); const fr = b.dataset.from, to = b.dataset.to; bu[fr] = Math.max(0, (bu[fr] || 0) - amt); bu[to] = (bu[to] || 0) + amt; await saveSettings({ budget: bu }); return H.toast(`Orçamento ajustado: ${brl(amt)} de ${fr} para ${to}.`); }
    if (a === 'delannual') { const s = settings(); return saveSettings({ annual: annualOf(s).filter((x) => x.id !== v) }); }
    if (a === 'delexp') { if (await H.confirmDialog({ title: 'Apagar este experimento?', message: 'Seus registros continuam guardados.', confirmLabel: 'Apagar' })) await removeItem(v); return; }
    const pp = items().find((x) => x.id === v && x.type === 'person');
    if (a === 'talk' && pp) { await save(Object.assign({}, pp, { last: todayKey(), log: (pp.log || []).concat({ date: todayKey(), note: 'Parabéns 🎂' }).slice(-50) })); return H.toast(`🎉 Registrado: parabéns para ${pp.name}.`); }
    if (a === 'delperson' && pp) { if (await H.confirmDialog({ title: `Remover ${pp.name}?`, message: 'O histórico de contatos também sai.', confirmLabel: 'Remover' })) await removeItem(pp.id); return; }
    if (a === 'rtstep') { const s = settings(); const rt = routinesOf(s); let all = false; await patchDay(V.date, (cur) => { const r = Object.assign({}, cur.rt || {}); if (r[v]) delete r[v]; else r[v] = true; const k = v.startsWith('m') ? 'manha' : 'noite'; const steps = rt[k] || []; all = !!r[v] && steps.length > 0 && steps.every((x) => r[x.id]); return { rt: r }; }); if (all) { H.toast('🌅 Rotina completa!'); celebrate(); } return; }
    if (a === 'rtdel') { const s = settings(); const rt = routinesOf(s); const k = b.dataset.k; return saveSettings({ routines: Object.assign({}, rt, { [k]: (rt[k] || []).filter((x) => x.id !== v) }) }); }
    if (a === 'affnext') { V.aff = (V.aff || 0) + 1; return rerender(); }
    if (a === 'value') { const s = settings(); const vals = (s.values || []).slice(); const i = vals.indexOf(v); if (i >= 0) vals.splice(i, 1); else if (vals.length < 5) vals.push(v); return saveSettings({ values: vals }); }
    const bk2 = items().find((x) => x.id === v && x.type === 'bucket');
    if (a === 'bucketdone' && bk2) { const done = bk2.status !== 'feito'; await save(Object.assign({}, bk2, { status: done ? 'feito' : 'sonho', doneAt: done ? todayKey() : null })); if (done) H.toast(`🌍 Realizado: ${bk2.title}!`); return; }
    if (a === 'bucketplan' && bk2) return save(Object.assign({}, bk2, { status: bk2.status === 'planejando' ? 'sonho' : 'planejando' }));
    if (a === 'delbucket' && bk2) { if (await H.confirmDialog({ title: `Apagar “${bk2.title}”?`, message: 'Não dá para desfazer.', confirmLabel: 'Apagar' })) await removeItem(bk2.id); return; }
    const ch = items().find((x) => x.id === v && x.type === 'chal');
    if (a === 'chalmark' && ch) { const t = todayKey(); const marks = Object.assign({}, ch.marks || {}); if (marks[t]) delete marks[t]; else marks[t] = true; const len = ch.length || 30; const n = Object.keys(marks).filter((k) => k >= ch.start && k <= addDays(ch.start, len - 1)).length; const done = n >= len; await save(Object.assign({}, ch, { marks, done })); if (marks[t]) H.toast(done ? `🏆 Desafio concluído: ${ch.title}!` : `🔥 Dia ${n} de ${len}: ${ch.title}`); return; }
    if (a === 'delchal' && ch) { if (await H.confirmDialog({ title: `Apagar o desafio “${ch.title}”?`, message: 'Não dá para desfazer.', confirmLabel: 'Apagar' })) await removeItem(ch.id); return; }
    if (a === 'pgsug') { const s = settings(); return saveSettings({ pgoals: pgoals(s).concat({ id: 'pg' + uid().slice(0, 8), period: V.gp, metric: b.dataset.m, target: Number(b.dataset.t), label: v }) }); }
    if (a === 'delpg') { if (!(await H.confirmDialog({ title: 'Apagar esta meta?', message: 'O que você registrou continua guardado.', confirmLabel: 'Apagar' }))) return; const s = settings(); return saveSettings({ pgoals: pgoals(s).filter((g) => g.id !== v) }); }
    if (a === 'pgc') {
      const s = settings(); const g = pgoals(s).find((x) => x.id === v); if (!g) return;
      const r = periodRange(g.period); const id = `pgc-${g.id}-${r.start}`;
      const rec = items().find((x) => x.id === id) || { id, type: 'pgc', date: r.start, count: 0 };
      const n = Math.max(0, (rec.count || 0) + Number(b.dataset.n));
      await save(Object.assign({}, rec, { count: n }));
      if (n >= g.target && (rec.count || 0) < g.target) H.toast(`🎯 Meta batida: ${g.label}!`);
      return;
    }
    if (a === 'planedit') { V.planEdit = !V.planEdit; if (!V.planEdit) window.scrollTo(0, 0); return rerender(); }
    if (a === 'budgetavg') {
      const months = [1, 2, 3].map((n) => addMonths(monthOf(todayKey()), -n));
      const sums = {}; txs().filter((t) => t.kind !== 'in' && months.includes(monthOf(t.date))).forEach((t) => (sums[t.cat] = (sums[t.cat] || 0) + t.amount));
      const bu = {}; Object.entries(sums).forEach(([c, v]) => { if (CATS.out.includes(c)) bu[c] = Math.ceil(v / 3 / 10) * 10; });
      if (!Object.keys(bu).length) return H.toast('Ainda não há gastos suficientes nos últimos 3 meses.');
      await saveSettings({ budget: bu });
      return H.toast('Orçamento preenchido com a média dos últimos 3 meses.');
    }
    if (a === 'budget503020') {
      const s = settings();
      const inc = (s.salary && s.salary.amount) || fixedAll(s).filter((x) => x.kind === 'in').reduce((t, x) => t + x.amount, 0);
      if (!inc) return H.toast('Cadastre o salário fixo primeiro.');
      const months = [1, 2, 3].map((n) => addMonths(monthOf(todayKey()), -n));
      const sums = {}; txs().filter((t) => t.kind !== 'in' && months.includes(monthOf(t.date))).forEach((t) => (sums[t.cat] = (sums[t.cat] || 0) + t.amount));
      const fixedBy = {}; fixedAll(s).filter((x) => x.kind !== 'in').forEach((x) => (fixedBy[x.cat] = (fixedBy[x.cat] || 0) + x.amount));
      const dist = (cats, total) => {
        const out = {};
        let left = total;
        cats.forEach((c) => { if (fixedBy[c]) { out[c] = fixedBy[c]; left -= fixedBy[c]; } });
        left = Math.max(0, left);
        const free = cats.filter((c) => !fixedBy[c]);
        const tot = free.reduce((a, c) => a + (sums[c] || 0), 0);
        free.forEach((c) => { const w = tot ? (sums[c] || 0) / tot : 1 / free.length; if (w > 0) out[c] = Math.round((left * w) / 10) * 10; });
        return out;
      };
      const bu = Object.assign({}, dist(NEEDS, inc * 0.5), dist(WANTS, inc * 0.3), { Investimento: Math.round((inc * 0.2) / 10) * 10 });
      Object.keys(bu).forEach((k) => { if (!bu[k]) delete bu[k]; });
      await saveSettings({ budget: bu, saveGoalPct: s.saveGoalPct || 20 });
      return H.toast('Orçamento 50/30/20 sugerido: 50% necessidades, 30% desejos, 20% investir.');
    }
    if (a === 'requick') { const el = document.getElementById('lfQuick'); if (el) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.focus(); } return; }
    if (a === 'duptx') { const t = txs().find((x) => x.id === v); if (!t) return; V.editTx = null; V.month = monthOf(todayKey()); await addTx({ date: todayKey(), amount: t.amount, kind: t.kind, cat: t.cat, desc: (t.desc || '').replace(/ \(\d+\/\d+\)$/, ''), pay: t.pay || null }); rerender(); return H.toast(`Lançado de novo hoje: ${brl(t.amount)}.`); }
    if (a === 'fmood') { V.fm = V.fm === Number(v) ? null : Number(v); return rerender(); }
    if (a === 'ftag') { V.ft = V.ft === v ? null : v; return rerender(); }
    if (a === 'nextprompt') { V.promptN = (V.promptN || 0) + 1; return rerender(); }
    if (a === 'txtdiary') {
      const body = days().filter((x) => x.journal || x.win || x.lesson || (x.grat || []).some(Boolean)).sort((x, y) => x.date.localeCompare(y.date)).map((x) => [C.fromDateKey(x.date).toLocaleDateString('pt-BR'), x.journal, x.win && `Vitória: ${x.win}`, x.lesson && `Aprendi: ${x.lesson}`, (x.grat || []).filter(Boolean).length && `Gratidão: ${x.grat.filter(Boolean).join('; ')}`].filter(Boolean).join('\n')).join('\n\n');
      if (!body) return H.toast('Ainda não há entradas para baixar.');
      const u = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
      const l = document.createElement('a'); l.href = u; l.download = `diario-${todayKey()}.txt`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000);
      return;
    }
    if (a === 'intentok') return patchDay(V.date, (cur) => ({ intentOk: cur.intentOk === v ? null : v }));
    if (a === 'histall') { V.histAll = !V.histAll; return rerender(); }
    if (a === 'samesleep') { const y = day(addDays(V.date, -1)); return patchDay(V.date, { sleepStart: y.sleepStart, sleepEnd: y.sleepEnd }); }
    if (a === 'usefocus') { const t = day(addDays(V.date, -1)).intent; if (t) await patchDay(V.date, { focus: t }); return; }
    if (a === 'copyday') return shareText(day(V.date).journal || '', H.toast, 'Meu diário');
    if (a === 'pastw') { const k = V.el.querySelector('#lfPastK').value, d = V.el.querySelector('#lfPastD').value, w = parseNum(V.el.querySelector('#lfPastW').value); if (!d || d > todayKey()) return H.toast('Escolha uma data até hoje.'); const [lo, hi] = k === 'weight' ? [20, 400] : [1, 300]; if (!w || w < lo || w > hi) return H.toast('Digite um número válido.'); V.pastOpen = true; await patchDay(d, { [k]: Math.round(w * 10) / 10 }); H.toast('✅ Registrado em ' + br(d) + '.'); return rerender(); }
    if (a === 'delw') { if (await H.confirmDialog({ title: `Apagar o peso de ${br(v)}?`, message: 'Os outros registros do dia continuam.', confirmLabel: 'Apagar' })) { await patchDay(v, { weight: null }); rerender(); } return; }
    if (a === 'allw') { V.allW = !V.allW; return rerender(); }
    if (a === 'wrange') { V.wRange = Number(v); return rerender(); }
    if (a === 'csvbody') {
      const l = days().filter((x) => x.weight || x.waist || x.hip || x.arm || x.fat).sort((p, q) => p.date.localeCompare(q.date));
      const c = (n) => (n ? String(n).replace('.', ',') : '');
      const txt = 'Data;Peso (kg);Cintura (cm);Quadril (cm);Braço (cm);Gordura (%)\n' + l.map((x) => [br(x.date), c(x.weight), c(x.waist), c(x.hip), c(x.arm), c(x.fat)].join(';')).join('\n');
      const el = document.createElement('a');
      el.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv' }));
      el.download = `medidas-${todayKey()}.csv`;
      el.click();
      setTimeout(() => URL.revokeObjectURL(el.href), 2000);
      return;
    }
    if (a === 'copyprog') { const ws = weighs(); if (!ws.length) return H.toast('Registre um peso primeiro.'); const f = ws[0], c = ws[ws.length - 1], g = settings().weightGoal; return shareText(`Peso: ${num(c.weight)} kg (${sign(Math.round((c.weight - f.weight) * 10) / 10)} kg desde ${br(f.date)})${g ? ` · meta ${num(g)} kg` : ''}`, H.toast, 'Meu progresso'); }
    if (a === 'delm') { const [k, d] = v.split('|'); if (await H.confirmDialog({ title: `Apagar o registro de ${br(d)}?`, message: 'Os outros registros do dia continuam.', confirmLabel: 'Apagar' })) { await patchDay(d, { [k]: null }); rerender(); } return; }
    if (a === 'qwater') { await patchDay(todayKey(), (cur) => ({ water: Math.max(0, (cur.water || 0) + Number(v)) })); return rerender(); }
    if (a === 'jump') { const t = V.el.querySelector('#' + v); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (a === 'copyfin') { const l = txs().filter((t) => monthOf(t.date) === V.month); const i = total(l.filter((t) => t.kind === 'in')), o = total(outs(l)); return shareText(`${monthLabel(V.month)}: entradas ${brl(i)}, saídas ${brl(o)}, saldo ${brl(i - o)}`, H.toast, 'Resumo do mês'); }
    if (a === 'pickcat') { V.txcat = V.txcat === v ? '' : v; rerender(); const t = V.el.querySelector('#lfTxq'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (a === 'qword') { V.q = V.q === v ? '' : v; return rerender(); }
    if (a === 'copyweek') { const l = days().filter((x) => x.date > addDays(todayKey(), -7) && (x.win || x.lesson)).sort((p, q) => p.date.localeCompare(q.date)); return shareText(l.map((x) => `${dbr(x.date)}${x.win ? ` · vitória: ${x.win}` : ''}${x.lesson ? ` · aprendi: ${x.lesson}` : ''}`).join('\n'), H.toast, 'Minha semana'); }
    if (a === 'copyone') { const l = jDone().filter((d) => monthOf(d.date) === monthOf(todayKey())); return shareText(l.map((d) => `${jdate(d.date)} · ${d.one.custom || trackName(d.one.t)}`).join('\n'), H.toast, 'Meu 1% do mês'); }
    if (a === 'prgo') { const p = procs().find((x) => x.id === v); if (!p) return; V.procId = p.id; V.procTip = `Só isto: ${p.step || p.title}.${p.motive ? ` Por quê: ${p.motive}.` : ''}${p.plan ? ` Se puxar: ${p.plan}.` : ' Celular longe, uma coisa só.'}`; return openTimer(Number(b.dataset.m), 'proc'); }
    if (a === 'prdone') { const p = procs().find((x) => x.id === v); if (!p) return; await save(Object.assign({}, p, { doneAt: todayKey() })); H.toast('🎉 Destravado. Uma coisa a menos na cabeça.'); return rerender(); }
    if (a === 'prdel') { if (await H.confirmDialog({ title: 'Apagar esta anotação?', message: 'Ela sai da lista.', confirmLabel: 'Apagar' })) { await removeItem(v); rerender(); } return; }
    if (a === 'prpick') { const l = procs().filter((x) => !x.doneAt); const p = l[Math.floor(Math.random() * l.length)]; if (!p) return; await save(Object.assign({}, p, { pick: new Date().toISOString() })); H.toast(`🎲 Comece por: ${p.title}`); return rerender(); }
    if (a === 'prstep') { const p = procs().find((x) => x.id === v); if (!p) return; const t = window.prompt('Qual passo ainda menor dá para fazer agora?', p.step || ''); if (t == null) return; await save(Object.assign({}, p, { step: t.trim().slice(0, 120) })); return rerender(); }
    if (a === 'prstuck') { V.stuck = V.stuck === v ? null : v; return rerender(); }
    if (a === 'prpull') { const p = procs().find((x) => x.id === v); if (!p) return; V.stuck = null; await save(Object.assign({}, p, { stuck: (p.stuck || []).concat(b.dataset.k).slice(-30) })); H.toast('Anotado. Agora corte o passo pela metade e tente 2 minutos.'); return rerender(); }
    if (a === 'prwork') { const t = (Sync.tasks || []).find((x) => x.id === v); if (!t) return; await save({ id: 'pr-' + uid(), type: 'proc', title: String(t.title).slice(0, 120), why: 'big', step: '', taskId: t.id }); H.toast('Entrou na lista. Toque em ✏️ para definir o primeiro passo.'); return rerender(); }
    if (a === 'prsug') { const i = V.el.querySelector('#lfPrS'); if (i) i.value = v; return; }
    if (a === 'prfrog') { for (const x of procs().filter((q) => !q.doneAt && (q.id === v || q.frog))) await save(Object.assign({}, x, { frog: x.id === v && x.frog !== todayKey() ? todayKey() : null })); return rerender(); }
    if (a === 'kind') { V.kind = v; return rerender(); }
    if (a === 'csvgrow') {
      const rows = [['Data', 'Área', 'O que fez', 'Minutos']];
      items().filter((x) => x.type === 'grow' && x.date).sort((x, y) => x.date.localeCompare(y.date))
        .forEach((x) => rows.push([x.date, GROW_AREAS.find((g) => g[0] === x.area)?.[1] || x.area, x.what || '', x.min || '']));
      return downloadCsv(`crescimento-${todayKey()}.csv`, rows);
    }
    if (a === 'csv') return csvFin(true);
    if (a === 'csvall') return csvFin(false);
    if (a === 'export') return csvDiary();
    if (a === 'nopass') { const p = Sync.upsert('life', C.normalizeLife({ id: 'life-meta', type: 'meta', updatedAt: new Date().toISOString() })); dirty(); return p.then(dirty); }
    if (a === 'lock') { forgetKey(); return rerender(); }
    if (a === 'rmpass') {
      if (!(await H.confirmDialog({ title: 'Remover a senha?', message: 'Os dados da Vida pessoal voltam a ficar legíveis para quem abrir a Central.', confirmLabel: 'Remover' }))) return;
      await rekey(null, { salt: null, check: null });
      return H.toast('Senha removida.');
    }
    if (a === 'changepass') {
      const p = prompt('Nova senha (mín. 6 caracteres):');
      if (!p) return;
      if (p.length < 6) return H.toast('A senha precisa de pelo menos 6 caracteres.');
      await setPassword(p);
      return H.toast('Senha trocada. Nos outros aparelhos, digite a nova senha.');
    }
    if (locked()) return;
    const d = day(V.date);
    if (a === 'water') { const s = settings(); let before = 0, n = 0; await patchDay(V.date, (cur) => { before = cur.water || 0; n = Math.max(0, before + Number(v)); return n > before ? { water: n, waterAt: Date.now() } : { water: n }; }); if (before * s.cup < s.waterGoal && n * s.cup >= s.waterGoal) { H.toast('💧 Meta de água batida!'); celebrate(); } return; }
    if (a === 'set') { const f = b.dataset.f; const n = Number(v); return patchDay(V.date, (cur) => ({ [f]: cur[f] === n ? null : n })); }
    if (a === 'add') {
      const f = b.dataset.f;
      let before = 0, after = 0;
      await patchDay(V.date, (cur) => { before = cur[f] || 0; after = Math.max(0, before + Number(v)); return { [f]: after }; });
      if (f === 'readPages') {
        const s = settings();
        const cur = books().filter((x) => x.status === 'lendo');
        const bkc = cur.find((x) => x.id === s.currentBook) || cur[0];
        if (bkc) { const read = Math.max(0, (bkc.read || 0) + (after - before)); await save(Object.assign({}, bkc, { read: bkc.pages ? Math.min(bkc.pages, read) : read })); if (bkc.pages && read >= bkc.pages && (bkc.read || 0) < bkc.pages) H.toast(`📖 Você chegou à última página de ${bkc.title}! Toque em Terminei na aba Livros.`); }
      }
      return;
    }
    if (a === 'mealq') return patchDay(V.date, (cur) => { const meals = Object.assign({}, cur.meals || {}); const m = Object.assign({}, meals[b.dataset.k] || {}); m.q = m.q === v ? null : v; meals[b.dataset.k] = m; return { meals }; });
    if (a === 'timer') return openTimer(Number(v) || 10, b.dataset.k || 'med');
    if (a === 'checkin') return openCheckin(v, V.date);
    if (a === 'medmode') return saveSettings({ medMode: v });
    if (a === 'tag') return patchDay(V.date, (cur) => { const tg = (cur.tags || []).slice(); const i = tg.indexOf(v); if (i >= 0) tg.splice(i, 1); else tg.push(v); return { tags: tg }; });
    if (a === 'useprompt') { const ta = document.getElementById('lfJournal'); if (!ta) return; const q = promptOf(addDays(V.date, V.promptN || 0)); if (!ta.value.includes(q)) ta.value = (ta.value ? ta.value.trim() + '\n\n' : '') + q + '\n'; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return; }
    if (a === 'habit') { let hb = {}; await patchDay(V.date, (cur) => { hb = Object.assign({}, cur.habits || {}); if (hb[v]) delete hb[v]; else hb[v] = true; return { habits: hb }; }); if (hb[v]) { const s = settings(); const h = habitsOf(s).find((x) => x.id === v); const n = streak((x) => !!(x.habits || {})[v]); const yd = day(addDays(V.date, -1)); if (h && !(yd.habits || {})[v] && (h.since || V.date) < addDays(V.date, -1)) H.toast(`💪 Voltou! Uma falha é acidente, e você não deixou virar duas.${h.identity ? ` Mais um voto para ser alguém que ${h.identity}.` : ''}`); else if (n >= 3 && h) H.toast(`🔥 ${n} dias seguidos de ${h.name}!`); else if (h && h.identity) H.toast(`🗳️ +1 voto para ser alguém que ${h.identity}.`); } return; }
    if (a === 'habitidea') { const s = settings(); return saveSettings({ habits: (s.habits || []).concat({ id: 'h' + uid().slice(0, 8), name: v, emoji: b.dataset.e, since: todayKey(), kind: /^Sem /.test(v) ? 'break' : 'build' }) }); }
    if (a === 'delhabit') { if (!(await H.confirmDialog({ title: 'Remover este hábito?', message: 'O histórico dos dias marcados fica guardado.', confirmLabel: 'Remover' }))) return; const s = settings(); return saveSettings({ habits: (s.habits || []).map((h) => (h.id === v ? Object.assign({}, h, { archived: true }) : h)) }); }
    const bk = books().find((x) => x.id === v);
    if (a === 'bookstart' && bk) { await save(Object.assign({}, bk, { status: 'lendo', startedAt: todayKey() })); return saveSettings({ currentBook: bk.id }); }
    if (a === 'bookdone' && bk) { await save(Object.assign({}, bk, { status: 'lido', finishedAt: todayKey(), read: bk.pages || bk.read })); H.toast(`🎉 Livro terminado: ${bk.title}. Dê uma nota!`); return; }
    if (a === 'bookrate' && bk) return save(Object.assign({}, bk, { rating: Number(b.dataset.n) }));
    if (a === 'delbook' && bk) { if (await H.confirmDialog({ title: `Apagar “${bk.title}”?`, message: 'Não dá para desfazer.', confirmLabel: 'Apagar' })) await removeItem(bk.id); return; }
    if (a === 'payfixed' || a === 'payall') {
      const s = settings();
      const ym = V.month;
      const already = txs().filter((t) => monthOf(t.date) === ym).map((t) => t.fixedId).filter(Boolean);
      const todo = fixedAll(s).filter((x) => (a === 'payall' || x.id === v) && !already.includes(x.id));
      for (const x of todo) {
        const dim = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
        let date = `${ym}-${String(Math.min(dim, x.day || 1)).padStart(2, '0')}`;
        if (date > todayKey()) date = todayKey();
        await save({ id: 'tx-' + uid(), type: 'tx', date, amount: x.amount, kind: x.kind === 'in' ? 'in' : 'out', cat: x.cat || 'Contas', desc: x.desc, fixedId: x.id });
      }
      if (todo.length) H.toast(todo.length > 1 ? `${todo.length} lançamentos fixos feitos.` : todo[0].salary ? `💼 Salário de ${brl(todo[0].amount)} lançado.` : `${todo[0].desc} lançada.`);
      return;
    }
    if (a === 'delacc') { if (!(await H.confirmDialog({ title: 'Remover esta conta?', message: 'O histórico de saldos fica guardado.', confirmLabel: 'Remover' }))) return; const s = settings(); return saveSettings({ accounts: (s.accounts || []).filter((x) => x.id !== v) }); }
    if (a === 'report') return openReport(v, b.dataset.ym);
    if (a === 'closemonth') { V.month = v; V.tab = 'financas'; try { localStorage.setItem('ct-fin-sec', 'mes'); } catch {} window.scrollTo(0, 0); return rerender(); }
    if (a === 'monthdone') { await saveSettings({ monthClosed: v }); H.toast('Mês fechado ✅'); return rerender(); }
    if (a === 'delfixed') { const s = settings(); return saveSettings({ fixed: (s.fixed || []).filter((x) => x.id !== v) }); }
    if (a === 'shareweek') {
      const box = b.closest('.lf-card');
      const mon = mondayOf(V.date);
      const st = [...document.querySelectorAll('[data-view="life"] .lf-stats .stat')].map((x) => x.querySelector('.stat-label').textContent + ': ' + x.querySelector('.stat-num').textContent.trim()).join('\n');
      const w = items().find((x) => x.id === 'w-' + mon) || {};
      const txt = `Minha semana (${C.fromDateKey(mon).toLocaleDateString('pt-BR')})\n${st}${w.good ? '\n\nFoi bem: ' + w.good : ''}${w.better ? '\nMelhorar: ' + w.better : ''}${w.focus ? '\nFoco: ' + w.focus : ''}`;
      return H.copy(txt, 'Resumo da semana copiado.');
    }
    const gl = goals().find((x) => x.id === v);
    if (a === 'gadd' && gl) {
      const inp = document.querySelector(`[data-lf-gadd="${CSS.escape(v)}"]`);
      const n = parseNum(inp && inp.value);
      if (!n) return H.toast('Digite quanto somar.');
      const cur = Math.round(((gl.current || 0) + n) * 100) / 100;
      const log = (gl.log || []).concat({ date: todayKey(), v: n }).slice(-200);
      const hit = gl.target && cur >= gl.target && (gl.current || 0) < gl.target;
      await save(Object.assign({}, gl, { current: cur, log }));
      if (gl.kind === 'money' && n > 0 && (await H.confirmDialog({ title: 'Lançar nas finanças também?', message: `Registrar ${brl(n)} como saída em Investimento (“${gl.title}”) no mês atual.`, confirmLabel: 'Lançar', danger: false }))) await save({ id: 'tx-' + uid(), type: 'tx', date: todayKey(), amount: Math.abs(n), kind: 'out', cat: 'Investimento', desc: gl.title, goalId: gl.id });
      if (hit) celebrate();
      H.toast(hit ? `🎉 Meta atingida: ${gl.title}!` : `+${gl.kind === 'money' ? brl(n) : num(n)} em ${gl.title}`);
      return;
    }
    if (a === 'gdone' && gl) { await save(Object.assign({}, gl, { done: true, doneAt: todayKey() })); H.toast(`🏆 Objetivo conquistado: ${gl.title}!`); celebrate(); return; }
    if (a === 'delgoal' && gl) { if (await H.confirmDialog({ title: `Apagar “${gl.title}”?`, message: 'Não dá para desfazer.', confirmLabel: 'Apagar' })) await removeItem(gl.id); return; }
    if (a === 'backup') {
      const data = { app: 'central-vida', version: 1, exportedAt: new Date().toISOString(), items: items().filter((x) => x.type !== 'ilegivel') };
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
      const el = document.createElement('a'); el.href = url; el.download = `vida-pessoal-backup-${todayKey()}.json`; document.body.appendChild(el); el.click(); el.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      try { localStorage.setItem('ct-life-backup', todayKey()); } catch {}
      rerender();
      return;
    }
    if (a === 'jar') { V.jar++; return rerender(); }
    if (a === 'shareday') {
      const s = settings();
      const sl = sleepHours(d.sleepStart, d.sleepEnd);
      const hs = habitsOf(s).filter((h) => (d.habits || {})[h.id]);
      const lines = [`Meu dia (${C.fromDateKey(V.date).toLocaleDateString('pt-BR')}): ${Math.round(dayScore(d, s) * 100)}% das metas`, `💧 ${num(((d.water || 0) * s.cup) / 1000, 2)} L`, sl != null ? `😴 ${hm(sl)} de sono` : '', d.medMin ? `🧘 ${d.medMin} min de meditação` : '', d.readPages ? `📖 ${d.readPages} páginas` : '', d.exMin ? `🏃 ${d.exMin} min de ${d.exType || 'movimento'}` : '', hs.length ? `✅ ${hs.map((h) => h.name).join(', ')}` : '', d.win ? `🏆 ${d.win}` : ''].filter(Boolean);
      return H.copy(lines.join('\n'), 'Resumo do dia copiado (sem diário e sem finanças).');
    }
    if (a === 'stamp') {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (v === 'wake') { await patchDay(todayKey(), { sleepEnd: hhmm }); return H.toast(`☀️ Bom dia! Acordou às ${hhmm}.`); }
      const target = now.getHours() >= 12 ? addDays(todayKey(), 1) : todayKey(); // a noite conta no dia em que você acorda
      await save(Object.assign({}, day(target), { sleepStart: hhmm }));
      return H.toast(`🌙 Boa noite! Dormiu às ${hhmm}. Amanhã é só tocar em “Acordei agora”.`);
    }
    if (a === 'edittx') { V.editTx = v || null; return rerender(); }
    if (a === 'editkind') { const t = txs().find((x) => x.id === V.editTx); if (t && t.kind !== (v === 'in' ? 'in' : 'out')) await save(Object.assign({}, t, { kind: v, cat: CATS[v === 'in' ? 'in' : 'out'][0] })); return; }
    if (a === 'custom') { V.custom = !V.custom; return rerender(); }
    if (a === 'togglecard') { const s = settings(); const hd = (s.hideCards || []).slice(); const i = hd.indexOf(v); if (i >= 0) hd.splice(i, 1); else hd.push(v); return saveSettings({ hideCards: hd }); }
    if (a === 'foodtag') return patchDay(V.date, (cur) => { const f = (cur.food || []).slice(); const i = f.indexOf(v); if (i >= 0) f.splice(i, 1); else f.push(v); return { food: f }; });
    if (a === 'faststart') { await saveSettings({ fast: { start: new Date().toISOString(), goal: Number(v) } }); return H.toast(`⏳ Jejum de ${v}h começou agora.`); }
    if (a === 'fastend') { const s = settings(); const f = s.fast; if (!f) return; const h = (Date.now() - new Date(f.start).getTime()) / 3600000; await saveSettings({ fast: null }); await patchDay(todayKey(), { fastH: Math.round(h * 10) / 10 }); return H.toast(h >= (f.goal || 16) ? `🏆 Jejum de ${hm(h)} concluído!` : `Jejum encerrado em ${hm(h)}.`); }
    if (a === 'aiweek') {
      if (!(await H.confirmDialog({ title: 'Enviar a semana para a IA?', message: 'Os números da semana, as vitórias, os aprendizados e a sua revisão vão para o Assistente da Central (o texto livre do diário não vai). A conversa fica salva no Assistente.', confirmLabel: 'Enviar', danger: false }))) return;
      const mon = mondayOf(V.date);
      const st = [...document.querySelectorAll('[data-view="life"] .lf-stats .stat')].map((x) => '- ' + x.querySelector('.stat-label').textContent + ': ' + x.querySelector('.stat-num').textContent.trim()).join('\n');
      const ds = Array.from({ length: 7 }, (_, i) => day(addDays(mon, i)));
      const wins = ds.filter((x) => x.win).map((x) => `- ${dayLabel(x.date)}: ${x.win}`).join('\n');
      const les = ds.filter((x) => x.lesson).map((x) => `- ${dayLabel(x.date)}: ${x.lesson}`).join('\n');
      const tags = {}; ds.forEach((x) => (x.tags || []).forEach((t) => (tags[t] = (tags[t] || 0) + 1)));
      const w = items().find((x) => x.id === 'w-' + mon) || {};
      const s = settings();
      const prompt = `Atue como um coach de desenvolvimento pessoal, direto e prático. Analise minha semana pessoal (não é trabalho) e me diga: 1) o que os números mostram, 2) o padrão mais importante que você enxerga, 3) três ações concretas e pequenas para a próxima semana, 4) uma pergunta para eu refletir. Responda em português, curto.\n\nSemana de ${C.fromDateKey(mon).toLocaleDateString('pt-BR')}\nMetas diárias: água ${s.waterGoal} ml, sono ${s.sleepGoal}h, meditação ${s.medGoal} min, leitura ${s.readGoal} págs, movimento ${s.exGoal} min.\n${st}${Object.keys(tags).length ? '\nO que marcou os dias: ' + Object.entries(tags).map(([t, c]) => `${t} (${c}x)`).join(', ') : ''}${wins ? '\n\nVitórias:\n' + wins : ''}${les ? '\n\nAprendizados:\n' + les : ''}${w.good ? '\n\nO que foi bem: ' + w.good : ''}${w.better ? '\nO que quero melhorar: ' + w.better : ''}${w.focus ? '\nFoco da próxima semana: ' + w.focus : ''}`;
      location.hash = '#/assistente';
      setTimeout(() => askAssistant(prompt), 150);
      return;
    }
    if (a === 'deltx') {
      const t0 = txs().find((x) => x.id === v);
      if (t0 && t0.inst) {
        const grp = txs().filter((x) => x.inst === t0.inst);
        if (!(await H.confirmDialog({ title: `Apagar a compra parcelada inteira?`, message: `${grp.length} parcelas de “${(t0.desc || '').replace(/ \(\d+\/\d+\)$/, '')}” saem de todos os meses.`, confirmLabel: 'Apagar parcelas' }))) return;
        V.editTx = null;
        for (const x of grp) await removeItem(x.id);
        return;
      }
      if (await H.confirmDialog({ title: 'Apagar este lançamento?', message: 'Não dá para desfazer.', confirmLabel: 'Apagar' })) { V.editTx = null; await removeItem(v); }
      return;
    }
    if (a === 'cardedit') { V.cardEdit = !V.cardEdit; return rerender(); }
  });
  document.addEventListener('change', async (e) => {
    const el = e.target;
    if (!el.closest || !el.closest('[data-view="life"]')) return;
    if (el.matches('[data-lf-toggle]')) { const k = el.dataset.lfToggle; await saveSettings({ [k]: el.checked }); if (el.checked && (k === 'sound' || k === 'haptic')) celebrate(); return; }
    if (el.matches('[data-lf-session]')) {
      try { localStorage.setItem('ct-life-session', el.checked ? '1' : '0'); localStorage.removeItem(keyName()); sessionStorage.removeItem(keyName()); } catch {}
      if (KEY) await rememberKey(KEY);
      return H.toast(el.checked ? 'Vou pedir a senha a cada abertura do app.' : 'Este aparelho fica desbloqueado.');
    }
    if (locked()) return;
    if (el.matches('[data-lf-restore]')) {
      const file = el.files && el.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || data.app !== 'central-vida' || !Array.isArray(data.items)) throw new Error();
        const have = new Set(items().map((x) => x.id));
        const novos = data.items.filter((x) => x && x.id && x.type && !have.has(x.id));
        if (!(await H.confirmDialog({ title: `Restaurar ${novos.length} itens?`, message: 'Só entram os itens que não existem aqui. Nada é apagado.', confirmLabel: 'Restaurar', danger: false }))) return;
        for (const it of novos) await save(it);
        H.toast(`${novos.length} itens restaurados.`);
      } catch { H.toast('Arquivo de backup inválido.'); }
      el.value = '';
      return;
    }
    if (el.matches('[data-lf-field]')) {
      const f = el.dataset.lfField;
      let val = el.value;
      if (el.dataset.num) { val = parseNum(val); if (val != null && f === 'weight' && (val < 20 || val > 400)) return H.toast('Peso fora do normal. Confira o número.'); }
      else if (typeof val === 'string') val = val.trim();
      return patchDay(V.date, { [f]: val === '' ? null : val });
    }
    if (el.matches('[data-lf-wheel]')) { const ym = monthOf(todayKey()); const cur = items().find((x) => x.id === 'wh-' + ym) || { id: 'wh-' + ym, type: 'wheel', date: ym + '-01' }; el.blur(); return save(Object.assign({}, cur, { [el.dataset.lfWheel]: Number(el.value) })); }
    if (el.matches('[data-lf-txcat]')) { V.txcat = el.value; el.blur(); return rerender(); }
    if (el.matches('[data-lf-acc]')) { const ym = monthOf(todayKey()); const cur = items().find((x) => x.id === 'nw-' + ym) || { id: 'nw-' + ym, type: 'nw', date: ym + '-01', bal: {} }; const n = parseNum(el.value); return save(Object.assign({}, cur, { bal: Object.assign({}, cur.bal || {}, { [el.dataset.lfAcc]: n || 0 }) })); }
    if (el.matches('[data-lf-big3]')) { const mon = mondayOf(V.date); const w = items().find((x) => x.id === 'w-' + mon) || { id: 'w-' + mon, type: 'week', date: mon }; const b3 = (w.big3 || [{}, {}, {}]).concat([{}, {}, {}]).slice(0, 3).map((x) => Object.assign({}, x)); b3[Number(el.dataset.lfBig3)].t = el.value.trim().slice(0, 80); return save(Object.assign({}, w, { big3: b3 })); }
    if (el.matches('[data-lf-rev]')) { const id = el.dataset.id; const cur = items().find((x) => x.id === id) || { id, type: 'review', date: todayKey() }; return save(Object.assign({}, cur, { [el.dataset.lfRev]: el.value.trim().slice(0, 1500) })); }
    if (el.matches('[data-lf-sal]')) { const s = settings(); const sal = Object.assign({ amount: 0, day: 5 }, s.salary || {}); const n = parseNum(el.value); if (el.dataset.lfSal === 'day') sal.day = Math.max(1, Math.min(31, Math.round(n || 5))); else sal.amount = n > 0 ? Math.round(n * 100) / 100 : 0; return saveSettings({ salary: sal }); }
    if (el.matches('[data-lf-plan]')) { const ym = V.month; const cur = items().find((x) => x.id === 'plan-' + ym) || { id: 'plan-' + ym, type: 'plan', date: ym + '-01' }; return save(Object.assign({}, cur, { [el.dataset.lfPlan]: parseNum(el.value) || 0 })); }
    if (el.matches('[data-lf-budget]')) { const s = settings(); const bu = Object.assign({}, s.budget || {}); const n = parseNum(el.value); if (n > 0) bu[el.dataset.lfBudget] = n; else delete bu[el.dataset.lfBudget]; return saveSettings({ budget: bu }); }
    if (el.matches('[data-lf-week]')) { const mon = mondayOf(V.date); const w = items().find((x) => x.id === 'w-' + mon) || { id: 'w-' + mon, type: 'week', date: mon }; return save(Object.assign({}, w, { [el.dataset.lfWeek]: el.value.trim() })); }
    if (el.matches('[data-lf-current]')) return saveSettings({ currentBook: el.value });
    if (el.matches('[data-lf-meal]')) {
      const date = V.date, val = el.value.trim(), k = el.dataset.lfMeal;
      return patchDay(date, (d) => {
        const meals = Object.assign({}, d.meals || {});
        const prevM = meals[k] || {};
        const now = new Date();
        meals[k] = Object.assign({}, prevM, { t: val }, !prevM.at && val && date === todayKey() ? { at: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` } : {});
        return { meals };
      });
    }
    if (el.matches('[data-lf-grat]')) {
      const val = el.value.trim();
      return patchDay(V.date, (d) => { const g = (d.grat || ['', '', '']).slice(); g[Number(el.dataset.lfGrat)] = val; return { grat: g }; });
    }
    if (el.matches('[data-lf-deadline]')) return saveSettings({ weightDate: el.value || null });
    if (el.matches('[data-lf-quick]')) { const v = el.value.trim() ? parseNum(el.value) : 0; if (v == null || v < 0 || v > 1500) return H.toast('Digite um número válido.'); await patchDay(todayKey(), { [el.dataset.lfQuick]: Math.round(v) || null }); return H.toast('✅ Registrado no dia de hoje.'); }
    if (el.matches('[data-lf-bk]')) { const bk = books().find((b) => b.id === el.dataset.lfBk), n = parseNum(el.value); if (!bk || n == null || n < 0 || n > bk.pages) return H.toast('Digite uma página válida.'); await save(Object.assign({}, bk, { read: Math.round(n) })); return H.toast('📕 Página atualizada.'); }
    if (el.matches('[data-lf-pr]')) { const p = procs().find((x) => x.id === el.dataset.v); if (p) { V.prep = p.id; await save(Object.assign({}, p, { [el.dataset.lfPr]: el.value.trim().slice(0, 120) })); } return; }
    if (el.matches('[data-lf-identity]')) { await saveSettings({ identity: el.value.trim().slice(0, 80) }); el.blur(); return rerender(); }
    if (el.matches('[data-lf-now]')) {
      const k = el.dataset.lfNow;
      const v = parseNum(el.value);
      const [lo, hi] = k === 'weight' ? [20, 400] : [1, 300];
      if (!v || v < lo || v > hi) return H.toast(k === 'weight' ? 'Digite um peso em kg, como 82,5.' : 'Digite um número válido.');
      await patchDay(todayKey(), { [k]: Math.round(v * 10) / 10 });
      return H.toast(k === 'weight' ? '⚖️ Peso de hoje registrado.' : '📏 Medida de hoje registrada.');
    }
    if (el.matches('[data-lf-goal]')) {
      const k = el.dataset.lfGoal;
      if (k === 'book') return saveSettings({ book: el.value.trim() });
      if (k === 'course') return saveSettings({ course: el.value.trim().slice(0, 80) });
      if (k === 'vision' || k === 'why') return saveSettings({ [k]: el.value.trim().slice(0, 1500) });
      if (k === 'saveGoalPct') { const n = parseNum(el.value); return saveSettings({ saveGoalPct: n > 0 && n <= 100 ? n : null }); }
      if (k === 'booksYear') { const n = parseNum(el.value); return n > 0 ? saveSettings({ booksYear: Math.round(n) }) : null; }
      const n = parseNum(el.value);
      if (n == null && !['weightGoal', 'height', 'waistGoal', 'hipGoal', 'armGoal', 'fatGoal'].includes(k)) return;
      if (n != null && n <= 0) return H.toast('Use um número maior que zero.');
      return saveSettings({ [k]: n });
    }
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.matches && el.matches('[data-lf-txq]')) { V.txq = el.value; clearTimeout(V._tq); V._tq = setTimeout(() => { const pos = el.selectionStart; V.pending = false; V.el.innerHTML = renderLife(); labelFields(V.el); const s = document.getElementById('lfTxq'); if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch {} } }, 250); }
    if (el.matches && el.matches('[data-lf-search]')) { V.q = el.value; clearTimeout(V._qt); V._qt = setTimeout(() => { const pos = el.selectionStart; V.pending = false; V.el.innerHTML = renderLife(); labelFields(V.el); const s = document.getElementById('lfSearch'); if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch {} } }, 250); }
    if (el.id === 'lfQuick') { const pv = document.getElementById('lfQuickPv'); const r = el.value.trim() ? parseQuick(el.value) : null; if (pv) pv.textContent = r ? `Entendi: ${r.kind === 'in' ? 'entrada' : 'saída'} de ${brl(r.amount)} · ${r.cat}${r.pay ? ' · ' + payName(r.pay) : ''}${r.inst > 1 ? ` · ${r.inst}x` : ''} · ${r.date === todayKey() ? 'hoje' : C.fromDateKey(r.date).toLocaleDateString('pt-BR')}` : ''; }
    if (el.id === 'lfJournal') { const w = document.getElementById('lfWc'); if (w) w.textContent = wordsTxt(el.value); }
    if (el.matches && el.matches('[data-lf-pplq]')) { const q = el.value.trim().toLowerCase(); V.el.querySelectorAll('.lf-person').forEach((c) => (c.style.display = !q || c.querySelector('b').textContent.toLowerCase().includes(q) ? '' : 'none')); return; }
    // diário salva enquanto escreve (a cada pausa)
    if (el.id === 'lfJournal') { clearTimeout(V._jt); const date = V.date; V._jt = setTimeout(() => patchDay(date, { journal: el.value }), 1200); }
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-lf-form]');
    if (!f) return;
    e.preventDefault();
    const kind = f.dataset.lfForm;
    if (kind === 'proc') { const t = f.t.value.trim(); if (!t) return H.toast('Escreva o que você está adiando.'); const rec = { id: 'pr-' + uid(), type: 'proc', title: t, why: f.w.value, step: f.s.value.trim() }; f.reset(); if (document.activeElement) document.activeElement.blur(); await save(rec); H.toast('Anotado. Agora toque em ▶ 2 min.'); return rerender(); }
    if (kind === 'setpass') {
      const p1 = f.p1.value; const p2 = f.p2.value;
      if (p1.length < 6) return H.toast('A senha precisa de pelo menos 6 caracteres.');
      if (p1 !== p2) return H.toast('As senhas não são iguais.');
      f.querySelector('button[type="submit"]').disabled = true;
      await setPassword(p1);
      H.toast('🔐 Vida pessoal protegida.');
      return rerender();
    }
    if (kind === 'unlock') {
      const m = meta();
      const btn = f.querySelector('button[type="submit"]');
      btn.disabled = true; btn.textContent = 'Abrindo…';
      try {
        try { localStorage.setItem('ct-life-session', f.session.checked ? '1' : '0'); } catch {}
        const key = await derive(f.p.value, m.salt);
        if ((await unseal(m.check, key)) !== 'ok') throw new Error();
        await rememberKey(key);
        rerender();
      } catch {
        btn.disabled = false; btn.textContent = 'Abrir';
        H.toast('Senha incorreta.');
      }
      return;
    }
    if (kind === 'quick') {
      const r = parseQuick(f.q.value);
      if (!r) return H.toast('Não achei o valor. Ex.: “uber 23,50”.');
      const had = new Set(txs().map((t) => t.id));
      await addTx({ date: r.date, amount: Math.round(r.amount * 100) / 100, kind: r.kind, cat: r.cat, desc: r.desc, pay: r.pay }, r.inst);
      const made = txs().filter((t) => !had.has(t.id)).map((t) => t.id);
      V.month = monthOf(r.date);
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      rerender();
      H.toast(r.inst > 1 ? `💳 ${brl(r.amount)} em ${r.inst}x de ${brl(r.amount / r.inst)} (${r.cat}).` : `${r.kind === 'in' ? '➕ Entrada' : '➖ Gasto'} de ${brl(r.amount)} em ${r.cat}${r.pay ? ' · ' + payName(r.pay) : ''}${r.date !== todayKey() ? ` (${C.fromDateKey(r.date).toLocaleDateString('pt-BR')})` : ''}.`, { label: 'Desfazer', fn: async () => { for (const id of made) await removeItem(id); rerender(); } });
      return;
    }
    if (kind === 'edittx') {
      const t = txs().find((x) => x.id === f.dataset.id);
      if (!t) return;
      const amount = parseNum(f.amount.value);
      if (!amount || amount <= 0) return H.toast('Digite um valor.');
      V.editTx = null;
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await save(Object.assign({}, t, f.pay ? { pay: f.pay.value || null } : {}, { amount: Math.round(amount * 100) / 100, cat: f.cat.value, desc: f.desc.value.trim().slice(0, 120), date: /^\d{4}-\d{2}-\d{2}$/.test(f.date.value) ? f.date.value : t.date }));
      rerender();
      return H.toast('Lançamento atualizado.');
    }
    if (kind === 'mytrack') {
      const name = f.name.value.trim(); const steps = f.steps.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 20).map((x) => x.slice(0, 80));
      if (!name || steps.length < 2) return H.toast('Dê um nome e pelo menos 2 degraus (um por linha).');
      const s = settings(); const id = 'my' + uid().slice(0, 6);
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await saveSettings({ myTracks: (s.myTracks || []).concat({ id, name: name.slice(0, 30), emoji: f.emoji.value.trim() || '⭐', steps }), pctFocus: id, pctFocusUntil: addDays(todayKey(), 6) });
      rerender();
      return H.toast(`⭐ Trilha ${name} criada. Seu 1% dos próximos 7 dias vem dela.`);
    }
    if (kind === 'plan1') {
      const tk = addDays(todayKey(), 1);
      const plan = f.plan.value.trim();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await save(Object.assign({}, day(tk), { one: { t: f.t.value, done: false }, plan1: plan ? plan.slice(0, 80) : 'amanhã' }));
      rerender();
      return H.toast('🗓️ 1% de amanhã planejado. De manhã ele estará te esperando.');
    }
    if (kind === 'grat1') {
      const g = f.g.value.trim(); if (!g) return;
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await patchDay(V.date, (cur) => { const gr = (cur.grat || ['', '', '']).concat(['', '', '']).slice(0, 3); const i = gr.findIndex((x) => !x); if (i >= 0) gr[i] = g.slice(0, 100); return { grat: gr }; });
      rerender();
      return H.toast('🙏 Anotado. Seu cérebro aprende a procurar o que é bom.');
    }
    if (kind === 'ritual') {
      const mon = f.dataset.mon;
      const w = items().find((x) => x.id === 'w-' + mon) || { id: 'w-' + mon, type: 'week', date: mon };
      const rate = Number((f.querySelector('[name=rate]:checked') || {}).value) || null;
      if (!rate) return H.toast('Dê uma nota de 1 a 10 para a semana.');
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await save(Object.assign({}, w, { rate, worked: f.worked.value.trim().slice(0, 100), next1: f.next1.value.trim().slice(0, 100), ritualDone: true }));
      rerender();
      return H.toast(rate >= 8 ? '☕ Semana fechada. Que semana!' : '☕ Semana fechada. A próxima começa 1% melhor.');
    }
    if (kind === 'win') {
      const w = f.w.value.trim(); if (!w) return;
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await patchDay(V.date, (cur) => ({ wins: (Array.isArray(cur.wins) ? cur.wins : []).concat(w.slice(0, 80)).slice(0, 20) }));
      rerender();
      return H.toast('🏅 Vitória anotada. Pequenas vitórias somam.');
    }
    if (kind === 'reward') {
      const txt = f.txt.value.trim(); if (!txt) return;
      const s = settings(); const at = Number(f.at.value) || 7;
      await saveSettings({ rewards: rewardsOf(s).filter((r) => r.at !== at).concat({ at, txt: txt.slice(0, 60) }) });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'letter') {
      const text = f.text.value.trim(); if (!text) return;
      const months = Number(f.when.value) || 12;
      await save({ id: 'lt-' + uid(), type: 'letter', text: text.slice(0, 5000), writtenAt: todayKey(), openAt: addMonthsKey(todayKey(), months), read: false });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      rerender();
      return H.toast(`💌 Carta lacrada. Ela chega em ${C.fromDateKey(addMonthsKey(todayKey(), months)).toLocaleDateString('pt-BR')}.`);
    }
    if (kind === 'annual') {
      const amount = parseNum(f.amount.value); if (!(amount > 0)) return H.toast('Digite o valor.');
      const s = settings();
      await saveSettings({ annual: annualOf(s).concat({ id: 'an' + uid().slice(0, 8), desc: f.desc.value.trim().slice(0, 50), amount: Math.round(amount * 100) / 100, month: Number(f.month.value) || 12 }) });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'exp') {
      const title = f.title.value.trim(); if (!title) return;
      await save({ id: 'ex-' + uid(), type: 'exp', title: title.slice(0, 60), metric: f.metric.value, length: Number(f.len.value) || 14, start: todayKey() });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      H.toast('🧪 Experimento começou hoje. Continue registrando normalmente.');
      return rerender();
    }
    if (kind === 'hedit') {
      const s = settings(); const id = f.dataset.id;
      const patch = { identity: f.identity.value.trim().slice(0, 60), stack: f.stack.value.trim().slice(0, 60), mini: f.mini.value.trim().slice(0, 60), kind: f.kind.value };
      V.hEdit = null;
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await saveSettings({ habits: (s.habits || []).map((h) => (h.id === id ? Object.assign({}, h, patch) : h)) });
      return rerender();
    }
    if (kind === 'person') {
      const name = f.name.value.trim(); if (!name) return;
      const bd = /^\d{4}-(\d{2}-\d{2})$/.exec(f.bday.value);
      await save({ id: 'ps-' + uid(), type: 'person', name: name.slice(0, 40), rel: f.rel.value, every: Number(f.every.value) || 0, bday: bd ? bd[1] : null, last: null, log: [] });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'talk') {
      const p = items().find((x) => x.id === f.dataset.id); if (!p) return;
      const note = f.note.value.trim().slice(0, 120);
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await save(Object.assign({}, p, { last: todayKey(), log: (p.log || []).concat({ date: todayKey(), note }).slice(-50) }));
      rerender();
      return H.toast(`💬 Contato com ${p.name} registrado.`);
    }
    if (kind === 'card') {
      const close = Math.round(parseNum(f.close.value) || 0);
      if (close < 1 || close > 31) return H.toast('Dia do fechamento entre 1 e 31.');
      const due = Math.max(1, Math.min(31, Math.round(parseNum(f.due.value) || 10)));
      const limit = parseNum(f.limit.value);
      V.cardEdit = false;
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await saveSettings({ card: { close, due, limit: limit > 0 ? limit : null } });
      return rerender();
    }
    if (kind === 'rtadd') {
      const t = f.t.value.trim(); if (!t) return;
      const s = settings(); const rt = routinesOf(s); const k = f.dataset.k;
      await saveSettings({ routines: Object.assign({}, rt, { [k]: (rt[k] || []).concat({ id: (k === 'manha' ? 'm' : 'n') + uid().slice(0, 6), t: t.slice(0, 60) }) }) });
      f.reset(); return;
    }
    if (kind === 'affadd') {
      const t = f.t.value.trim(); if (!t) return;
      const s = settings();
      await saveSettings({ affirm: (s.affirm || []).concat(t.slice(0, 140)).slice(-50) });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return H.toast('Afirmação adicionada ao sorteio.');
    }
    if (kind === 'bucket') {
      const t = f.title.value.trim(); if (!t) return;
      await save({ id: 'bl-' + uid(), type: 'bucket', title: t.slice(0, 90), cat: f.cat.value, status: 'sonho' });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'chal') {
      const t = f.title.value.trim(); if (!t) return;
      await save({ id: 'ch-' + uid(), type: 'chal', title: t.slice(0, 60), start: todayKey(), length: Number(f.len.value) || 30, marks: {}, done: false });
      f.reset(); if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'pgoal') {
      const metric = f.metric.value;
      const target = parseNum(f.target.value);
      if (!(target > 0)) return H.toast('Defina o alvo (um número).');
      const s = settings();
      const m = METRICS[metric];
      const hb = metric === 'habit' && f.habitId ? habitsOf(s).find((h) => h.id === f.habitId.value) : null;
      if (metric === 'habit' && !hb) return H.toast('Crie um hábito primeiro na aba Hábitos.');
      const label = f.label.value.trim() || (metric === 'habit' ? `${hb.name} ${target}x` : metric === 'spend' ? `Gastar até ${brl(target)}` : metric === 'weight' ? `Chegar a ${num(target)} kg` : m.u === 'R$' ? `${m.n.split(' (')[0]} ${brl(target)}` : `${m.n.split(' (')[0]}: ${num(target)} ${m.u}`);
      await saveSettings({ pgoals: pgoals(s).concat({ id: 'pg' + uid().slice(0, 8), period: V.gp, metric, target, label: label.slice(0, 50), habitId: hb ? hb.id : null }) });
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'onboard') {
      const patch = {};
      ['waterGoal', 'sleepGoal', 'weightGoal', 'height', 'readGoal', 'medGoal'].forEach((k) => { const n = parseNum(f[k].value); if (n > 0) patch[k] = n; });
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await saveSettings(patch);
      rerender();
      return H.toast('Metas salvas. Bora começar pelo copo d’água 💧');
    }
    if (kind === 'acc') {
      const name = f.name.value.trim();
      if (!name) return;
      const s = settings();
      await saveSettings({ accounts: (s.accounts || []).concat({ id: 'ac' + uid().slice(0, 8), name: name.slice(0, 40), debt: f.debt.checked }) });
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'fixed') {
      const amount = parseNum(f.amount.value);
      if (!amount || amount <= 0) return H.toast('Digite o valor da conta.');
      const s = settings();
      const dd = Math.max(1, Math.min(31, Math.round(parseNum(f.day.value) || 1)));
      const isIn = f.kind.value === 'in' || CATS.in.includes(f.cat.value) && !CATS.out.includes(f.cat.value);
      await saveSettings({ fixed: (s.fixed || []).concat({ id: 'fx' + uid().slice(0, 8), desc: f.desc.value.trim().slice(0, 60), amount: Math.round(amount * 100) / 100, day: dd, cat: isIn && !CATS.in.includes(f.cat.value) ? 'Salário' : f.cat.value, kind: isIn ? 'in' : 'out' }) });
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'goal') {
      const title = f.title.value.trim();
      if (!title) return;
      const k = f.kind.value;
      const target = parseNum(f.target.value);
      if (k !== 'check' && !(target > 0)) return H.toast('Defina a meta (um número).');
      await save({ id: 'gl-' + uid(), type: 'goal', title: title.slice(0, 80), area: f.area.value, kind: k, target: k === 'check' ? null : target, current: 0, unit: k === 'num' ? f.unit.value.trim().slice(0, 12) : '', deadline: /^\d{4}-\d{2}-\d{2}$/.test(f.deadline.value) ? f.deadline.value : null, log: [] });
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'habit') {
      const name = f.name.value.trim();
      if (!name) return;
      const s = settings();
      await saveSettings({ habits: (s.habits || []).concat({ id: 'h' + uid().slice(0, 8), name: name.slice(0, 40), emoji: f.emoji.value.trim() || (f.kind.value === 'break' ? '🚫' : '✅'), kind: f.kind.value, since: todayKey() }) });
      V.hEdit = null;
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'booklearn') {
      const bk = books().find((x) => x.id === f.dataset.v);
      if (!bk) return;
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      await save({ ...bk, learn: f.learn.value.trim().slice(0, 600) });
      H.toast('💡 Anotado');
      return rerender();
    }
    if (kind === 'book') {
      const title = f.title.value.trim();
      if (!title) return;
      const pages = parseNum(f.pages.value);
      const st = f.status.value;
      const id = 'bk-' + uid();
      await save({ id, type: 'book', title: title.slice(0, 120), author: f.author.value.trim().slice(0, 80), pages: pages > 0 ? Math.round(pages) : null, read: st === 'lido' && pages ? Math.round(pages) : 0, status: st, startedAt: st === 'lendo' ? todayKey() : null, finishedAt: st === 'lido' ? todayKey() : null });
      if (st === 'lendo') await saveSettings({ currentBook: id });
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      return rerender();
    }
    if (kind === 'tx') {
      const amount = parseNum(f.amount.value);
      if (!amount || amount <= 0) return H.toast('Digite um valor.');
      const date = /^\d{4}-\d{2}-\d{2}$/.test(f.date.value) ? f.date.value : todayKey();
      const pay = f.pay ? f.pay.value || null : null;
      const inst = pay === 'credito' && f.inst ? parseNum(f.inst.value) || 1 : 1;
      await addTx({ date, amount: Math.round(Math.abs(amount) * 100) / 100, kind: V.kind, cat: f.cat.value, desc: f.desc.value.trim().slice(0, 120), pay }, inst);
      V.month = monthOf(date);
      f.reset();
      if (document.activeElement && f.contains(document.activeElement)) document.activeElement.blur();
      rerender();
      H.toast(V.kind === 'in' ? `Entrada de ${brl(amount)} anotada.` : `Gasto de ${brl(amount)} anotado.`);
      return;
    }
  });
}
