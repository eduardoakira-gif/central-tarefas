/*
 * extras.js
 * Leituras rápidas acrescentadas às telas da Central, calculadas das tarefas.
 * Cada tela ganha no máximo um cartão recolhível, no fim, para não poluir.
 */
import { Sync } from './sync.js';
import { esc, shareText } from './ui.js';

const C = window.Core;
const today = () => C.toDateKey(new Date());
const daysAgo = (v) => Math.floor((C.fromDateKey(today()) - C.fromDateKey(String(v).length > 10 ? C.toDateKey(new Date(v)) : v)) / 86400000);
const br = (k) => C.fromDateKey(k).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const all = () => Sync.tasks.filter((t) => !t.deletedAt);
const open = () => all().filter((t) => t.status !== 'done');
const done = () => all().filter((t) => t.status === 'done' && t.completedAt);
const areaName = (id) => { const a = ((Sync.central || {}).areas || []).find((x) => x.id === id); return a ? a.name : 'Sem área'; };
const link = (t, extra) => `<a class="x-row" href="#/tarefa/${esc(t.id)}"><span>${esc(t.title)}</span><small>${esc(extra)}</small></a>`;
const group = (title, html) => (html ? `<div class="x-group"><h3>${title}</h3>${html}</div>` : '');
const FEATS = {}; // tela -> lista de funções que devolvem HTML
const add = (view, fn) => (FEATS[view] = FEATS[view] || []).push(fn);
const TITLES = { tasks: '🔎 O que merece atenção', team: '👥 De quem você depende', agenda: '📌 Leitura da semana', report: '📊 Mais leituras', history: '📚 Seu ritmo de entregas' };

add('tasks', () => {
  const l = open().filter((t) => t.status === 'waiting' && t.waitingSince && daysAgo(t.waitingSince) >= 3).sort((a, b) => a.waitingSince.localeCompare(b.waitingSince)).slice(0, 3);
  return group('⏳ Esperando há mais tempo', l.map((t) => link(t, `${t.waitingFor ? t.waitingFor + ' · ' : ''}${daysAgo(t.waitingSince)} dias`)).join(''));
});
add('tasks', () => {
  const l = open().filter((t) => !t.dueDate);
  return group(`🗓️ Sem prazo (${l.length})`, l.slice(0, 3).map((t) => link(t, areaName(t.area))).join(''));
});
add('tasks', () => {
  const l = open().filter((t) => t.status !== 'waiting' && daysAgo(t.updatedAt) >= 14).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).slice(0, 3);
  return group('🕸️ Sem mexer há 2 semanas ou mais', l.map((t) => link(t, `${daysAgo(t.updatedAt)} dias`)).join(''));
});
add('team', () => {
  const m = {};
  open().filter((t) => t.status === 'waiting' && t.waitingFor).forEach((t) => (m[t.waitingFor] = m[t.waitingFor] || []).push(t));
  return Object.entries(m).sort((a, b) => b[1].length - a[1].length).map(([who, l]) => group(`${esc(who)} (${l.length})`, l.map((t) => link(t, t.waitingSince ? `${daysAgo(t.waitingSince)} dias` : 'aguardando')).join(''))).join('');
});
const next7 = () => { const end = C.fromDateKey(today()); end.setDate(end.getDate() + 6); const e = C.toDateKey(end); return open().filter((t) => t.dueDate && t.dueDate >= today() && t.dueDate <= e); };
add('agenda', () => {
  const l = next7();
  const by = {};
  l.forEach((t) => (by[t.dueDate] = (by[t.dueDate] || 0) + 1));
  const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  const slot = {};
  l.filter((t) => t.dueTime).forEach((t) => (slot[t.dueDate + ' ' + t.dueTime] = slot[t.dueDate + ' ' + t.dueTime] || []).push(t));
  const clash = Object.entries(slot).filter(([, x]) => x.length > 1);
  return group('Dia mais carregado', top && top[1] > 1 ? `<p>${br(top[0])}: <b>${top[1]} prazos</b>. Vale adiantar algum.</p>` : '') +
    group('⚠️ Mesmo horário', clash.map(([k, x]) => x.map((t) => link(t, `${br(k.slice(0, 10))} ${k.slice(11)}`)).join('')).join(''));
});
function summaryText() {
  const d = done().filter((t) => daysAgo(t.completedAt) < 7);
  const late = open().filter((t) => t.dueDate && t.dueDate < today());
  return [`Resumo até ${br(today())}`, '', `Concluídas em 7 dias (${d.length}):`, ...d.map((t) => `• ${t.title}`), '', `Atrasadas (${late.length}):`, ...late.map((t) => `• ${t.title} (${br(t.dueDate)})`)].join('\n');
}
add('report', () => group('Para mandar a alguém', '<button type="button" class="btn btn-sm" data-x="summary">📋 Copiar resumo dos últimos 7 dias</button>'));
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-x="summary"]')) return;
  shareText(summaryText(), (m) => { const b = e.target.closest('button'); b.textContent = m; }, 'Resumo da semana');
});
add('report', () => {
  const m = {};
  open().filter((t) => t.dueDate && t.dueDate < today()).forEach((t) => (m[t.area] = (m[t.area] || 0) + 1));
  return group('Onde estão os atrasos', Object.entries(m).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<div class="x-row"><span>${esc(areaName(a))}</span><small>${n}</small></div>`).join(''));
});
add('report', () => {
  const l = open();
  if (l.length < 3) return '';
  const ages = l.map((t) => daysAgo(t.createdAt));
  const oldest = l[ages.indexOf(Math.max(...ages))];
  return group('Idade do que está aberto', `<p>Em média <b>${Math.round(ages.reduce((a, b) => a + b, 0) / ages.length)} dias</b>. A mais antiga:</p>${link(oldest, `${Math.max(...ages)} dias`)}`);
});
add('history', () => {
  const m = {};
  done().forEach((t) => { const k = C.toDateKey(new Date(t.completedAt)).slice(0, 7); m[k] = (m[k] || 0) + 1; });
  return group('Concluídas por mês', Object.entries(m).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6).map(([k, n]) => `<div class="x-row"><span>${k.slice(5)}/${k.slice(0, 4)}</span><small>${n}</small></div>`).join(''));
});
add('history', () => {
  const l = done();
  if (l.length < 10) return '';
  const c = [0, 0, 0, 0, 0, 0, 0];
  l.forEach((t) => c[new Date(t.completedAt).getDay()]++);
  const i = c.indexOf(Math.max(...c));
  return group('Seu dia de entrega', `<p>Você conclui mais ${i === 0 || i === 6 ? 'no' : 'na'} <b>${['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][i]}</b> (${c[i]} de ${l.length}).</p>`);
});
const view = (v) => document.querySelector(`section.view[data-view="${v}"]`);
function index(v, sel = 'h2') {
  const sec = view(v);
  if (!sec) return;
  const hs = [...sec.querySelectorAll(sel)].filter((h) => h.offsetParent && !h.closest('.x-box, dialog'));
  let nav = sec.querySelector('.x-index');
  if (hs.length < 4) { if (nav) nav.remove(); return; }
  const sig = hs.map((h) => h.textContent).join('|');
  if (nav && nav.dataset.sig === sig) return;
  if (!nav) { nav = document.createElement('nav'); nav.className = 'x-index'; nav.setAttribute('aria-label', 'Ir para'); const head = sec.querySelector('.page-head'); if (head) head.after(nav); else sec.prepend(nav); }
  nav.dataset.sig = sig;
  nav.textContent = '';
  hs.forEach((h) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = h.firstChild && h.firstChild.textContent.trim() || h.textContent.trim(); b.addEventListener('click', () => { h.style.scrollMarginTop = '70px'; h.scrollIntoView({ behavior: 'smooth' }); }); nav.append(b); });
}
add('brand', () => { index('brand'); return ''; });
add('settings', () => { index('settings'); return ''; });
add('refs', () => { index('refs', 'h3'); return ''; });
const up = document.createElement('button');
up.type = 'button'; up.className = 'x-up'; up.hidden = true; up.textContent = '↑'; up.setAttribute('aria-label', 'Voltar ao topo');
up.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
document.body.append(up);
window.addEventListener('scroll', () => { up.hidden = window.scrollY < 1200; }, { passive: true });
function guideSearch() {
  const body = document.getElementById('guideBody');
  if (!body || !body.childElementCount || document.getElementById('xGuideQ')) return;
  const i = document.createElement('input');
  i.id = 'xGuideQ'; i.type = 'search'; i.className = 'input'; i.placeholder = 'Buscar nas novidades'; i.setAttribute('aria-label', 'Buscar nas novidades');
  i.addEventListener('input', () => {
    const q = i.value.trim().toLowerCase();
    body.querySelectorAll('.cl-item').forEach((d) => (d.hidden = !!q && !d.textContent.toLowerCase().includes(q)));
    const old = body.querySelector('details.x-fold');
    if (old) old.open = !!q;
  });
  body.before(i);
}
add('guide', () => { guideSearch(); return ''; });
add('tasks', () => {
  const t = C.fromDateKey(today()); t.setDate(t.getDate() + 1); const k = C.toDateKey(t);
  const l = open().filter((x) => x.dueDate === k);
  return group(`🌅 Vence amanhã (${l.length})`, l.slice(0, 5).map((x) => link(x, x.dueTime || areaName(x.area))).join(''));
});
add('tasks', () => {
  const l = open().filter((t) => (t.priority === 'urgent' || t.priority === 'high') && !t.dueDate);
  return group(`🚩 Importantes sem data (${l.length})`, l.slice(0, 5).map((t) => link(t, areaName(t.area))).join(''));
});
add('tasks', () => {
  const l = open().map((t) => ({ t, n: (t.checklist || []).length, d: (t.checklist || []).filter((c) => c.done).length })).filter((x) => x.n && x.d && x.n - x.d <= 2 && x.d < x.n).sort((a, b) => (a.n - a.d) - (b.n - b.d)).slice(0, 4);
  return group('🏁 Quase prontas', l.map((x) => link(x.t, `falta${x.n - x.d > 1 ? 'm' : ''} ${x.n - x.d} de ${x.n}`)).join(''));
});
add('tasks', () => {
  const l = open().filter((t) => t.estimate && t.estimate <= 15 && t.status !== 'waiting').slice(0, 5);
  return group('⚡ Rápidas (até 15 min)', l.map((t) => link(t, `${t.estimate} min`)).join(''));
});
add('tasks', () => {
  const l = open().filter((t) => t.dueDate === today() && t.estimate);
  const m = l.reduce((a, t) => a + t.estimate, 0);
  return m ? group('⏱️ Tempo previsto para hoje', `<p><b>${m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} min`}</b> em ${l.length} tarefa${l.length > 1 ? 's' : ''} com estimativa.</p>`) : '';
});
add('report', () => {
  const w = (a, b) => done().filter((t) => daysAgo(t.completedAt) >= a && daysAgo(t.completedAt) < b).length;
  const now = w(0, 7), prev = w(7, 14);
  return now || prev ? group('Entregas da semana', `<p><b>${now}</b> concluída${now === 1 ? '' : 's'} nos últimos 7 dias · <b>${prev}</b> nos 7 anteriores.</p>`) : '';
});
add('report', () => {
  const w = done().filter((t) => daysAgo(t.completedAt) < 30 && t.dueDate);
  if (w.length < 3) return '';
  const ok = w.filter((t) => C.toDateKey(new Date(t.completedAt)) <= t.dueDate).length;
  return group('Entregas no prazo (30 dias)', `<p><b>${Math.round((ok / w.length) * 100)}%</b>: ${ok} de ${w.length} com prazo.</p>`);
});
add('report', () => {
  const m = {};
  open().forEach((t) => (t.tags || []).forEach((g) => (m[g] = (m[g] || 0) + 1)));
  return group('Abertas por etiqueta', Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([g, n]) => `<div class="x-row"><span>#${esc(g)}</span><small>${n}</small></div>`).join(''));
});
add('team', () => {
  const w = open().filter((t) => t.status === 'waiting' && t.waitingFor && t.waitingSince && daysAgo(t.waitingSince) >= 3);
  return w.length ? group('Para cobrar', '<button type="button" class="btn btn-sm" data-x="chase">📋 Copiar lista de cobranças</button>') : '';
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-x="chase"]');
  if (!b) return;
  const l = open().filter((t) => t.status === 'waiting' && t.waitingFor && t.waitingSince && daysAgo(t.waitingSince) >= 3).sort((a, b) => a.waitingSince.localeCompare(b.waitingSince));
  shareText(['Pendências que estou aguardando:', ...l.map((t) => `• ${t.waitingFor}: ${t.title} (há ${daysAgo(t.waitingSince)} dias)`)].join('\n'), (m) => { b.textContent = m; }, 'Cobranças');
});
add('history', () => {
  const l = done().filter((t) => daysAgo(t.completedAt) < 30);
  const m = {};
  l.forEach((t) => (m[t.area] = (m[t.area] || 0) + 1));
  return group('Áreas que mais entregaram (30 dias)', Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([a, n]) => `<div class="x-row"><span>${esc(areaName(a))}</span><small>${n}</small></div>`).join(''));
});
// FIM DAS FERRAMENTAS

const isOpen = (v) => { try { return localStorage.getItem('ct-x-' + v) === '1'; } catch { return false; } };
function paint() {
  for (const view of Object.keys(FEATS)) {
    const sec = document.querySelector(`section.view[data-view="${view}"]`);
    if (!sec || sec.hidden) continue;
    let box = sec.querySelector(':scope > .x-box');
    const html = FEATS[view].map((f) => { try { return f() || ''; } catch { return ''; } }).join('');
    if (!html) { if (box) box.remove(); continue; }
    if (!box) {
      box = document.createElement('details');
      box.className = 'card x-box';
      box.open = isOpen(view);
      box.addEventListener('toggle', () => { try { localStorage.setItem('ct-x-' + view, box.open ? '1' : '0'); } catch {} });
      sec.appendChild(box);
    }
    const full = `<summary>${TITLES[view] || 'Mais'}</summary>${html}`;
    if (box.dataset.sig !== full) { box.dataset.sig = full; box.innerHTML = full; }
  }
}

let timer = null;
const later = () => { clearTimeout(timer); timer = setTimeout(paint, 80); };

export function initExtras() {
  Sync.onChange(later);
  window.addEventListener('hashchange', later);
  later();
  setTimeout(paint, 1500);
}
