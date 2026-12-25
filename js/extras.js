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
