/*
 * app.js
 * Ponto de entrada.
 * - Sem ?c= no endereço: página inicial (criar central ou abrir uma existente).
 * - Com ?c=CODIGO: abre a central, sincronizada com o servidor.
 */
import { api, apiConfigured } from './api.js';
import { Local, Prefs, createBackup, parseBackup, mergeAreas, remapTasks } from './storage.js';
import { Sync } from './sync.js';
import { Tasks } from './tasks.js';
import { Notes } from './notes.js';
import { Notifier } from './notifications.js';
import * as UI from './ui.js';
import { initB2C, renderPanel, renderFinance, renderOwnerCard, view as b2cView } from './b2c.js';
import { initRadar, renderRadar, openRadar, leaveRadar, DEFAULT_CONTEXT } from './radar.js';
import { initAssistant, renderAssistant, openAssistant } from './assistant.js';
import { initCrm, renderCrm } from './crm.js';
import { initReferences, renderReferences } from './references.js';
import { initLearn, renderLearn, renderTermCard, termOfDay } from './learn.js';
import { askAssistant } from './assistant.js';
import { initBoard, renderBoard, openBoard, renderTeamCard } from './board.js';
import { initAreas, renderArea, renderAreasHub, view as areaView } from './areas.js';
import { initBrand, renderBrand, renderBrandAlert, brandAlert } from './brand.js';
import { initStudy, renderStudy, studyAlert } from './study.js';
import { initInferno } from './inferno.js';
import { initMyDay, renderDayCard, openClose, planDay, captureShare, captureSharePost, consumeShare } from './myday.js';
import { waUrl, nudgeText, logNudge, personOf } from './team.js';
import { initPlaybooks, renderPlaybooks, renderTriageCard } from './playbooks.js';
import { initStatus, renderStatus } from './status.js';
import { initSearch, openSearch } from './search.js';
import { initKanban, renderKanban, renderMatrix, layoutToggle, layout } from './kanban.js';
import { initGrowth, renderGrowth } from './growth.js';
import { initTeamView, renderTeam } from './team-view.js';
import { initProjects, renderProjects, renderProjectsCard, projectNames } from './projects.js';
import { initNfe, importFiles as importXml } from './nfe.js';
import { renderGuide, maybeShowWhatsNew } from './whatsnew.js';
import { initDetail, openDetail, refreshDetail } from './detail.js';
import { initLife, renderLifeInto, lifeStrip } from './vida.js';
import { initExtras } from './extras.js';
import { initSpaces, renderSpaces, afterRenderSpaces, spacesChanged, openLayout } from './espacos.js';
import { initTriage, triageList, openTriage } from './triage.js';

export const APP_VERSION = '24.10.0';

const C = window.Core;
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
const esc = UI.esc;

const state = {
  centralId: null,
  route: 'tasks',
  noteId: null,
  filter: { status: 'all', area: null, query: '', owner: '', groupBy: (() => { try { return localStorage.getItem('ct-groupby') || 'prazo'; } catch { return 'prazo'; } })() },
  selecting: false,
  sel: new Set(),
  history: { query: '', area: '', tab: 'done' },
  notesQuery: '',
  agendaOffset: 0,
  reportDays: 30,
  editingId: null,
  waitingId: null,
  formChecklist: [],
  review: null,
  ai: null, // true/false quando souber
  installPrompt: null,
  lastDateKey: C.toDateKey(new Date()),
  areasKey: '',
  landingAreas: [],
  bound: false,
};

const baseUrl = () => location.origin + location.pathname;
const centralUrl = (id) => baseUrl() + '?c=' + encodeURIComponent(id);
const areas = () => (Sync.central ? Sync.central.areas : []);
const people = () => (Sync.central && Sync.central.people) || [];
const settings = () => C.mergeSettings(Sync.central && Sync.central.settings);

// -----------------------------------------------------------------------------
// Utilidades de interface
// -----------------------------------------------------------------------------
window.addEventListener('ct-unblocked', (e) => setTimeout(() => toast(`🔓 Liberada${e.detail.length > 1 ? 's' : ''}: ${e.detail.slice(0, 2).join(', ')}${e.detail.length > 2 ? '…' : ''}`), 900));
function toast(message, action) {
  const box = $('#toasts');
  box.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(message)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = () => {
      action.fn();
      el.remove();
    };
    el.appendChild(b);
  }
  box.appendChild(el);
  setTimeout(() => el.classList.add('is-leaving'), 5200);
  setTimeout(() => el.remove(), 5600);
}

function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = true }) {
  const dlg = $('#confirmDialog');
  $('#confirmTitle').textContent = title;
  $('#confirmMsg').textContent = message;
  const ok = $('#confirmOk');
  ok.textContent = confirmLabel;
  ok.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true }));
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('Link copiado');
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
  else root.removeAttribute('data-theme');
  Prefs.setTheme(theme);
  $$('input[name="theme"]').forEach((r) => (r.checked = r.value === theme));
}

function showScreen(name) {
  document.body.dataset.screen = name; // landing | app | message | pin
  $('#landing').hidden = name !== 'landing';
  $('#appShell').hidden = name !== 'app';
  $('#messageScreen').hidden = name !== 'message';
  $('#pinScreen').hidden = name !== 'pin';
}

function showMessage(title, text, actions = '') {
  $('#messageTitle').textContent = title;
  $('#messageText').textContent = text;
  $('#messageActions').innerHTML = actions;
  showScreen('message');
}

function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = label;
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

// -----------------------------------------------------------------------------
// Página inicial
// -----------------------------------------------------------------------------
function renderLandingAreas() {
  $('#landingAreaList').innerHTML = state.landingAreas.length
    ? state.landingAreas
        .map(
          (a, i) => `<span class="area-chip" style="--area:${a.color}"><i></i>${esc(a.name)}
            <button type="button" data-remove-area="${i}" aria-label="Remover ${esc(a.name)}">×</button></span>`
        )
        .join('')
    : '<span class="hint">Nenhuma área ainda. Adicione pelo menos uma.</span>';
}

function addLandingArea() {
  const input = $('#landingAreaInput');
  const name = input.value.trim();
  if (!name) return;
  if (state.landingAreas.length >= 20) return toast('Use no máximo 20 áreas.');
  if (state.landingAreas.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
    input.value = '';
    return;
  }
  state.landingAreas.push({ id: C.newAreaId(), name: name.slice(0, 40), color: C.nextAreaColor(state.landingAreas) });
  input.value = '';
  input.focus();
  renderLandingAreas();
}

async function showLanding() {
  showScreen('landing');
  document.title = 'Central de tarefas';
  $('#landingConfigWarning').hidden = apiConfigured();

  const recent = Prefs.recent();
  $('#recentBox').hidden = !recent.length;
  $('#recentList').innerHTML = recent
    .map((r) => `<a class="recent-item" href="${esc(centralUrl(r.id))}"><span>${esc(r.name)}</span><span class="recent-arrow" aria-hidden="true">›</span></a>`)
    .join('');

  const legacy = Prefs.legacyImported() ? [] : await Local.legacyTasks();
  $('#legacyRow').hidden = !legacy.length;
  $('#legacyCount').textContent = legacy.length;
  if (legacy.length && !state.landingAreas.length) {
    const used = new Set(legacy.map((t) => t.area));
    state.landingAreas = C.LEGACY_AREAS.filter((a) => used.has(a.id)).map((a) => Object.assign({}, a));
  }
  renderLandingAreas();

  $('#landingAreaAdd').onclick = addLandingArea;
  $('#landingAreaInput').onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addLandingArea();
    }
  };
  $('#landingAreaList').onclick = (e) => {
    const b = e.target.closest('[data-remove-area]');
    if (!b) return;
    state.landingAreas.splice(Number(b.dataset.removeArea), 1);
    renderLandingAreas();
  };

  $('#createForm').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#landingName').value.trim();
    const err = $('#createError');
    err.hidden = true;
    if ($('#landingAreaInput').value.trim()) addLandingArea();
    if (!name) {
      err.textContent = 'Dê um nome para a sua central.';
      err.hidden = false;
      return $('#landingName').focus();
    }
    if (!state.landingAreas.length) {
      err.textContent = 'Adicione pelo menos uma área.';
      err.hidden = false;
      return $('#landingAreaInput').focus();
    }
    const btn = $('#createBtn');
    busy(btn, true, 'Criando…');
    try {
      const { central } = await api('create', { name, areas: state.landingAreas });
      if (!$('#legacyRow').hidden && $('#legacyImport').checked) {
        const used = new Set(legacy.map((t) => t.area));
        const { areas: merged, map } = mergeAreas(central.areas, C.LEGACY_AREAS.filter((a) => used.has(a.id)));
        if (merged.length !== central.areas.length) await api('updateCentral', { centralId: central.id, patch: { areas: merged } });
        await api('replaceData', { centralId: central.id, tasks: remapTasks(legacy, map, merged.map((a) => a.id)) });
        Prefs.setLegacyImported();
      }
      sessionStorage.setItem('ct-new', central.id);
      location.href = centralUrl(central.id);
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      busy(btn, false);
    }
  };

  $('#openForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('#openInput').value.trim();
    let id = v;
    try {
      id = new URL(v).searchParams.get('c') || v;
    } catch {}
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) return toast('Cole o link completo da central.');
    location.href = centralUrl(id);
  };
}

// -----------------------------------------------------------------------------
// Renderização da central
// -----------------------------------------------------------------------------
function renderOwnerFilter() {
  const owners = Tasks.owners();
  const sel = $('#ownerFilter');
  sel.hidden = !owners.length;
  if (state.filter.owner && !owners.some((o) => o.toLowerCase() === state.filter.owner.toLowerCase())) state.filter.owner = '';
  sel.innerHTML =
    '<option value="">Todos os responsáveis</option>' +
    owners.map((o) => `<option value="${esc(o)}"${o === state.filter.owner ? ' selected' : ''}>${esc(o)}</option>`).join('');
  $('#ownersList').innerHTML = owners.map((o) => `<option value="${esc(o)}"></option>`).join('');
}

function renderTasks() {
  const now = new Date();
  renderOwnerFilter();
  const sa = studyAlert();
  const extras = [];
  const ba = brandAlert();
  if (ba) extras.push(`<a class="extra-chip" href="#/marca"><span>✍️</span>${esc(ba.text)}</a>`);
  if (sa) extras.push(`<a class="extra-chip" href="#/estudos"><span>📚</span>${esc(sa)}</a>`);
  const nextEv = (Sync.layouts || []).filter((l) => !l.deletedAt && !l.base && l.eventDate && l.eventDate >= C.toDateKey(now)).sort((a, b) => a.eventDate.localeCompare(b.eventDate))[0];
  if (nextEv) {
    const nd = Math.round((C.fromDateKey(nextEv.eventDate) - C.fromDateKey(C.toDateKey(now))) / 86400000);
    extras.unshift(`<a class="extra-chip extra-event" href="#/espacos" data-open-layout="${esc(nextEv.id)}"><span>🎪</span>${esc(nextEv.name)}: <strong>${nd === 0 ? 'é hoje!' : nd === 1 ? 'amanhã' : 'em ' + nd + ' dias'}</strong></a>`);
  }
  const term = termOfDay();
  extras.push(`<a class="extra-chip" href="#/aprender" title="${esc(term.what)}"><span>💡</span>Termo do dia: <strong>${esc(term.term)}</strong></a>`);
  $('#ownerCard').innerHTML = lifeStrip() + renderDayCard() + renderOwnerCard() + renderProjectsCard() + renderTeamCard() + renderTriageCard() +
    `<nav class="extras-strip" aria-label="Também hoje">${extras.join('')}</nav>`;
  const d = UI.renderDashboard(Tasks.all(), state.filter, now, areas());
  $('#summary').textContent = d.summary;
  const dateText = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#todayDate').textContent = dateText.charAt(0).toUpperCase() + dateText.slice(1);
  $('#progressCard').innerHTML = d.progress;
  $('#stats').innerHTML = d.statCards;
  $('#areas').innerHTML = d.areas;
  $('#statusFilters').innerHTML = d.chips;
  const bar = $('#filterBar');
  bar.innerHTML = d.filterBar;
  bar.hidden = !d.filterBar;
  const mode = layout.get();
  const board = mode !== 'list';
  $('#layoutToggle').innerHTML = layoutToggle();
  $('#statusFilters').hidden = board;
  $('#taskList').innerHTML = mode === 'board' ? renderKanban(state.filter, now, areas()) : mode === 'matrix' ? renderMatrix(state.filter, now, areas()) : d.list;
  if (!board) { const nT = triageList().length; if (nT) $('#statusFilters').insertAdjacentHTML('afterbegin', `<button type="button" class="chip chip-triage" data-triage-open>📥 Triagem <span class="chip-count">${nT}</span></button>`); }
  if (!board) $('#statusFilters').insertAdjacentHTML('beforeend', `<label class="chip chip-group" title="Agrupar a lista">Agrupar: <select data-groupby aria-label="Agrupar por">${[['prazo', 'Prazo'], ['area', 'Área'], ['owner', 'Responsável'], ['project', 'Projeto'], ['tag', 'Marcação']].map(([v, n]) => `<option value="${v}"${state.filter.groupBy === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`);
  if (!board) $('#statusFilters').insertAdjacentHTML('beforeend', `<button type="button" class="chip chip-select" data-select-mode aria-pressed="${state.selecting}">${state.selecting ? '✕ Sair da seleção' : '☑ Selecionar'}</button>`);
  paintSelection();
  document.title = (d.stats.overdue ? `(${d.stats.overdue}) ` : '') + Sync.central.name;
}

// -----------------------------------------------------------------------------
// Seleção múltipla
// -----------------------------------------------------------------------------
function paintSelection() {
  const list = $('#taskList');
  if (!list) return;
  list.classList.toggle('is-selecting', state.selecting);
  for (const id of [...state.sel]) if (!Tasks.get(id)) state.sel.delete(id);
  $$('article.task', list).forEach((a) => a.classList.toggle('is-selected', state.sel.has(a.dataset.id)));
  let bar = $('#bulkBar');
  if (!state.selecting || state.route !== 'tasks') { if (bar) bar.hidden = true; return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'bulkBar';
    bar.className = 'bulk-bar';
    document.body.appendChild(bar);
  }
  const n = state.sel.size;
  bar.hidden = false;
  bar.innerHTML = `<div class="bulk-top"><strong>${n} selecionada${n === 1 ? '' : 's'}</strong><button type="button" class="link-btn" data-bulk="all">Selecionar todas visíveis</button><button type="button" class="link-btn" data-bulk="none">Limpar</button></div>
    <div class="bulk-actions">
      <button type="button" class="btn btn-sm btn-primary" data-bulk="done" ${n ? '' : 'disabled'}>✓ Concluir</button>
      <button type="button" class="btn btn-sm" data-bulk="today" ${n ? '' : 'disabled'}>☀ Hoje</button>
      <button type="button" class="btn btn-sm" data-bulk="d1" ${n ? '' : 'disabled'}>Amanhã</button>
      <button type="button" class="btn btn-sm" data-bulk="d7" ${n ? '' : 'disabled'}>+1 semana</button>
      <select class="select select-sm" data-bulk-prio ${n ? '' : 'disabled'} aria-label="Prioridade"><option value="">Prioridade…</option>${C.PRIORITIES.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      <select class="select select-sm" data-bulk-area ${n ? '' : 'disabled'} aria-label="Área"><option value="">Mover para área…</option>${areas().map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select>
      <button type="button" class="btn btn-sm btn-danger" data-bulk="delete" ${n ? '' : 'disabled'}>Lixeira</button>
    </div>`;
}
async function bulk(action, value) {
  const ids = [...state.sel].filter((id) => Tasks.get(id));
  if (!ids.length) return;
  const today = C.toDateKey(new Date());
  if (action === 'delete' && !(await confirmDialog({ title: `Mover ${ids.length} tarefa${ids.length > 1 ? 's' : ''} para a lixeira?`, message: 'Dá para restaurar pelo Histórico.', confirmLabel: 'Mover' }))) return;
  for (const id of ids) {
    if (action === 'done') await Tasks.complete(id);
    else if (action === 'today') await Tasks.update(id, { plannedFor: today });
    else if (action === 'd1') await Tasks.update(id, { dueDate: C.addDays(today, 1) });
    else if (action === 'd7') await Tasks.update(id, { dueDate: C.addDays(today, 7) });
    else if (action === 'prio') await Tasks.update(id, { priority: value });
    else if (action === 'area') await Tasks.update(id, { area: value });
    else if (action === 'delete') await Tasks.remove(id);
  }
  const label = { done: 'concluídas', today: 'no plano de hoje', d1: 'para amanhã', d7: 'para daqui a 1 semana', prio: 'com nova prioridade', area: 'movidas de área', delete: 'na lixeira' }[action];
  state.sel.clear();
  toast(`${ids.length} tarefa${ids.length > 1 ? 's' : ''} ${label}`);
  renderAll();
}

function renderHistory() {
  const trash = Tasks.trash();
  $('#trashCount').textContent = trash.length || '';
  $$('[data-history-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.historyTab === state.history.tab));
  $('.toolbar-history', $('[data-view="history"]')).hidden = state.history.tab === 'trash';
  $('#historyList').innerHTML =
    state.history.tab === 'trash'
      ? UI.renderTrash(trash, new Date(), areas())
      : UI.renderHistory(Tasks.all(), state.history, new Date(), areas());
}

function renderNotesList() {
  $('#notesList').innerHTML = UI.renderNotesList(Notes.all(), Sync.tasks, state.notesQuery);
}

function renderNote() {
  const n = Notes.get(state.noteId);
  if (!n) {
    location.hash = '#/notas';
    return;
  }
  const editing = document.activeElement && document.activeElement.closest('.note-editor') && !document.activeElement.closest('#noteTasks');
  if (!editing) {
    $('#noteTitle').value = n.title;
    $('#noteDate').value = n.date;
    $('#noteParticipants').value = n.participants;
    $('#noteBody').value = n.body;
  }
  const list = Tasks.all().filter((t) => t.noteId === n.id);
  const areaMap = UI.areaMapOf(areas());
  $('#noteTasks').innerHTML = list.length
    ? UI.section('note', 'Tarefas criadas desta reunião', C.sortTasks(list.filter((t) => t.status !== 'done'), new Date()).concat(list.filter((t) => t.status === 'done')), new Date(), areaMap)
    : '';
  document.title = (n.title || 'Nota') + ' · ' + Sync.central.name;
}

function renderAgenda() {
  $('#agendaList').innerHTML = UI.renderAgenda(Tasks.all(), new Date(), areas(), state.agendaOffset, Sync.layouts || []);
}

function renderReport() {
  $('#reportBody').innerHTML = UI.renderReport(Tasks.all(), new Date(), areas(), state.reportDays);
}

// Re-renderiza sem perder o que está sendo digitado ou o foco
function keepFocus(container, html) {
  const el = container;
  const active = document.activeElement;
  const key = active && el.contains(active) ? active.dataset.metricValue || active.id : null;
  const chat = $('#chatInput', el);
  const draft = chat ? chat.value : null;
  el.innerHTML = html;
  if (draft) $('#chatInput', el) && ($('#chatInput', el).value = draft);
  if (key) {
    const again = el.querySelector(`[data-metric-value="${CSS.escape(key)}"]`) || el.querySelector('#' + CSS.escape(key));
    if (again) again.focus();
  }
}

function renderPanelView() {
  keepFocus($('#panelBody'), renderPanel());
}
function renderFinanceView() {
  keepFocus($('#financeBody'), renderFinance());
}
function renderRadarView() {
  keepFocus($('#radarBody'), renderRadar());
}
function renderAssistantView() {
  keepFocus($('#assistantBody'), renderAssistant());
}
function renderCrmView() {
  keepFocus($('#crmBody'), renderCrm());
}
function renderReferencesView() {
  keepFocus($('#refBody'), renderReferences());
}
function renderStudyView() {
  keepFocus($('#studyBody'), renderStudy());
}
function renderBrandView() {
  keepFocus($('#brandBody'), renderBrand());
}
function renderAreaView() {
  const openSectors = $$('#areaBody details[data-sector][open]').map((d) => d.dataset.sector);
  keepFocus($('#areaBody'), state.route === 'areas' ? renderAreasHub() : renderArea());
  openSectors.forEach((id) => {
    const d = $(`#areaBody details[data-sector="${id}"]`);
    if (d) d.open = true;
  });
  const on = $('#areaBody .area-tabs [aria-pressed="true"]');
  if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
}
function renderBoardView() {
  keepFocus($('#boardBody'), renderBoard());
}
function renderLearnView() {
  keepFocus($('#learnBody'), renderLearn());
}
function renderSpacesView(force) {
  const el = $('#spacesBody');
  const active = document.activeElement;
  if (!force && el.innerHTML && el.contains(active) && active.matches('input, textarea, select') && !spacesChanged()) return;
  el.innerHTML = renderSpaces();
  afterRenderSpaces();
}
function renderMore() {
  $('#appVersion').textContent = `Central de Tarefas ${APP_VERSION}` + (Sync.v4() ? '' : ' · servidor em atualização');
}

function renderHeader() {
  $('#brandName').textContent = Sync.central.name;
  $('#centralTitle').textContent = Sync.central.name;
}

function renderAll() {
  renderHeader();
  refreshAreaControls();
  const r = state.route;
  if (r === 'tasks') renderTasks();
  if (r === 'history') renderHistory();
  if (r === 'notes') renderNotesList();
  if (r === 'note') renderNote();
  if (r === 'agenda') renderAgenda();
  if (r === 'report') renderReport();
  if (r === 'settings') renderSettings();
  if (r === 'panel') renderPanelView();
  if (r === 'finance') renderFinanceView();
  if (r === 'radar') renderRadarView();
  if (r === 'assistant') renderAssistantView();
  if (r === 'more') renderMore();
  if (r === 'crm') renderCrmView();
  if (r === 'refs') renderReferencesView();
  if (r === 'learn') renderLearnView();
  if (r === 'board') renderBoardView();
  if (r === 'area' || r === 'areas') renderAreaView();
  if (r === 'brand') renderBrandView();
  if (r === 'study') renderStudyView();
  if (r === 'playbooks') keepFocus($('#playbooksBody'), renderPlaybooks());
  if (r === 'status') $('#statusBody').innerHTML = renderStatus();
  if (r === 'growth') keepFocus($('#growthBody'), renderGrowth());
  if (r === 'team') $('#teamBody').innerHTML = renderTeam();
  if (r === 'projects') $('#projectsBody').innerHTML = renderProjects();
  if (r === 'guide') $('#guideBody').innerHTML = renderGuide();
  if (r === 'spaces') renderSpacesView(false);
  if (r === 'life') renderLifeInto($('#lifeBody'));
  if ($('#taskDialog').open && state.editingId) renderComments();
  refreshDetail();
}

const STATUS_TEXT = { saved: 'Sincronizado', saving: 'Salvando…', offline: 'Offline', error: 'Erro ao sincronizar', idle: '' };
function renderSyncStatus(status, err) {
  const el = $('#syncStatus');
  el.dataset.status = status;
  el.querySelector('span').textContent = STATUS_TEXT[status] || '';
  el.title =
    status === 'offline'
      ? 'Sem conexão. As alterações ficam salvas neste dispositivo e serão enviadas quando a conexão voltar.'
      : status === 'error'
        ? (err && err.message) || 'Erro ao sincronizar'
        : STATUS_TEXT[status];
  if (state.route === 'note') $('#noteSaved').textContent = status === 'saving' ? 'Salvando…' : status === 'saved' ? 'Salvo' : STATUS_TEXT[status];
}

// -----------------------------------------------------------------------------
// Rotas
// -----------------------------------------------------------------------------
const ROUTES = {
  '/historico': 'history', '/config': 'settings', '/notas': 'notes', '/agenda': 'agenda', '/relatorio': 'report',
  '/painel': 'panel', '/financeiro': 'finance', '/radar': 'radar', '/assistente': 'assistant', '/mais': 'more',
  '/crm': 'crm', '/referencias': 'refs', '/aprender': 'learn', '/diretoria': 'board', '/areas': 'areas', '/marca': 'brand', '/estudos': 'study', '/playbooks': 'playbooks', '/status': 'status', '/growth': 'growth', '/equipe': 'team', '/projetos': 'projects', '/guia': 'guide', '/espacos': 'spaces', '/vida': 'life',
};

function route() {
  const hash = location.hash.replace(/^#/, '');
  if (state.route === 'radar' && hash !== '/radar') leaveRadar();
  const tm = hash.match(/^\/tarefa\/([\w-]+)$/);
  if (tm) {
    history.replaceState(null, '', location.pathname + location.search + '#/');
    state.route = 'tasks';
    showView();
    if (Tasks.get(tm[1])) openDetail(tm[1]);
    else toast('Essa tarefa não existe mais.');
    return;
  }
  const dm = hash.match(/^\/dia\/(planejar|encerrar|semana)$/);
  if (dm) {
    history.replaceState(null, '', location.pathname + location.search + '#/');
    state.route = 'tasks';
    showView();
    if (dm[1] === 'encerrar') openClose();
    else if (dm[1] === 'semana') askAssistant('Defina o foco da semana: escolha as 3 tarefas que mais movem o resultado do B2C nesta semana (use propor_acoes com a ação "foco"), com o motivo de cada uma. Considere prazos, receita, OKRs e o que está travando. Se algo deveria ser delegado ou adiado para abrir espaço, proponha também.');
    else planDay();
    return;
  }
  if (hash === '/nova') {
    history.replaceState(null, '', location.pathname + location.search + '#/');
    state.route = 'tasks';
    showView();
    openTaskDialog();
    return;
  }
  const am = hash.match(/^\/area\/([\w-]+)$/);
  const m = hash.match(/^\/notas\/([\w-]+)$/);
  if (am) {
    state.route = 'area';
    areaView.id = am[1];
    state.noteId = null;
  } else if (m) {
    state.route = 'note';
    state.noteId = m[1];
  } else {
    state.route = ROUTES[hash] || 'tasks';
    state.noteId = null;
  }
  showView();
}

function showView() {
  if (state.route !== 'tasks' && $('#bulkBar')) $('#bulkBar').hidden = true;
  const viewName = state.route === 'areas' ? 'area' : state.route;
  $$('.view').forEach((v) => (v.hidden = v.dataset.view !== viewName));
  const r = state.route === 'note' ? 'notes' : state.route === 'area' ? 'areas' : state.route;
  const underMore = { nav: ['spaces', 'history', 'report', 'settings', 'crm', 'agenda', 'learn', 'board', 'notes', 'finance', 'study', 'playbooks', 'growth', 'team', 'guide', 'brand', 'refs'], bottom: ['life', 'spaces', 'history', 'report', 'settings', 'finance', 'notes', 'agenda', 'crm', 'refs', 'learn', 'board', 'panel', 'brand', 'study', 'playbooks', 'status', 'growth', 'team', 'projects', 'guide'] };
  const mark = (sel, list) =>
    $$(sel).forEach((a) => a.setAttribute('aria-current', a.dataset.route === r || (a.dataset.route === 'more' && list.includes(r)) ? 'page' : 'false'));
  mark('.nav a', underMore.nav);
  mark('.bottom-nav a', underMore.bottom);
  document.body.dataset.route = state.route;
  if (['radar', 'refs', 'area'].includes(state.route)) openRadar();
  if (state.route === 'assistant') openAssistant();
  if (state.route === 'board') openBoard();
  renderAll();
  window.scrollTo(0, 0);
  if (state.route === 'note') {
    const n = Notes.get(state.noteId);
    if (n && !n.body && !n.title) setTimeout(() => $('#noteTitle').focus(), 50);
  }
}

// -----------------------------------------------------------------------------
// Formulário de tarefa
// -----------------------------------------------------------------------------
function refreshAreaControls() {
  const key = JSON.stringify(areas());
  if (key === state.areasKey) return;
  state.areasKey = key;
  const form = $('#taskForm');
  const current = form.area ? form.area.value : null;
  $('#fArea').innerHTML = areas()
    .map(
      (a) => `<label class="seg-opt" style="--area:${a.color}">
        <input type="radio" name="area" value="${esc(a.id)}"><span><i></i>${esc(a.name)}</span></label>`
    )
    .join('');
  if (current) setRadio(form, 'area', current);
  $('#historyArea').innerHTML =
    '<option value="">Todas as áreas</option>' + areas().map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
  $('#historyArea').value = state.history.area;
  if (state.filter.area && !areas().some((a) => a.id === state.filter.area)) state.filter.area = null;
}

function buildStaticControls() {
  const radio = (name, list) =>
    list.map((o) => `<label class="seg-opt"><input type="radio" name="${name}" value="${o.id}"><span>${esc(o.name)}</span></label>`).join('');
  $('#fPriority').innerHTML = radio('priority', C.PRIORITIES.slice().reverse());
  $('#fStatus').innerHTML = radio('status', C.STATUSES);
  $('#fFunnel').innerHTML = '<option value="">Sem etapa definida</option>' + C.FUNNEL.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join('');
  $('#fFunnel').addEventListener('change', (e) => ($('#fFunnelHint').textContent = e.target.value ? C.FUNNEL_MAP[e.target.value].hint : ''));
}

function setRadio(form, name, value) {
  const el = form.querySelector(`input[name="${name}"][value="${CSS.escape(value)}"]`);
  if (el) el.checked = true;
}

function toggleWaitingFields() {
  const form = $('#taskForm');
  const waiting = form.status.value === 'waiting';
  $('#waitingFields').hidden = !waiting;
  if (waiting && !form.waitingSince.value) form.waitingSince.value = C.toDateKey(new Date());
}

function renderChecklistEditor() {
  $('#fChecklist').innerHTML = state.formChecklist
    .map(
      (c, i) => `<div class="check-item">
        <input type="checkbox" data-check-index="${i}"${c.done ? ' checked' : ''} aria-label="Concluir etapa">
        <input class="input check-text" data-check-text="${i}" value="${esc(c.text)}" maxlength="200" aria-label="Etapa">
        <button type="button" class="icon-btn" data-check-remove="${i}" aria-label="Remover etapa">×</button>
      </div>`
    )
    .join('');
}

async function aiSteps() {
  const form = $('#taskForm');
  const title = form.taskTitle.value.trim();
  if (!title) return toast('Escreva o título da tarefa primeiro.');
  const btn = $('#aiSteps');
  btn.disabled = true;
  btn.textContent = 'Pensando…';
  try {
    const area = (areas().find((a) => a.id === form.area.value) || {}).name || '';
    const r = await Sync.call('taskSteps', { title, description: form.description.value, area, dueDate: form.dueDate.value, existing: state.formChecklist.map((c) => c.text) }, { timeout: 60000 });
    for (const text of r.steps || []) state.formChecklist.push({ id: C.uid(), text, done: false });
    renderChecklistEditor();
    const tip = $('#aiTip');
    tip.hidden = !r.tip;
    tip.textContent = r.tip ? '💡 ' + r.tip : '';
    toast(`${(r.steps || []).length} passos adicionados. Revise e salve.`);
  } catch (err) {
    toast(err.code === 'ai_not_configured' ? 'A IA ainda não foi configurada no servidor.' : err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ Quebrar em passos';
  }
}

function aiHelp() {
  const form = $('#taskForm');
  const title = form.taskTitle.value.trim();
  if (!title) return toast('Escreva o título da tarefa primeiro.');
  const area = (areas().find((a) => a.id === form.area.value) || {}).name || '';
  const steps = state.formChecklist.map((c) => `${c.done ? '[x]' : '[ ]'} ${c.text}`).join('\n');
  $('#taskDialog').close();
  askAssistant(`Me ajude com esta tarefa como dono do B2C: como fazer bem feito, o que pode dar errado, quem envolver e uma referência de org de esports se houver. Se fizer sentido, escreva a mensagem ou o brief que eu preciso mandar.\n\nTarefa: ${title}${area ? `\nÁrea: ${area}` : ''}${form.dueDate.value ? `\nPrazo: ${form.dueDate.value}` : ''}${form.owner.value ? `\nResponsável: ${form.owner.value}` : ''}${form.description.value ? `\nDescrição: ${form.description.value}` : ''}${steps ? `\nChecklist:\n${steps}` : ''}`);
}

function addChecklistItem() {
  const input = $('#checklistInput');
  const text = input.value.trim();
  if (!text) return;
  state.formChecklist.push({ id: C.uid(), text, done: false });
  input.value = '';
  renderChecklistEditor();
  input.focus();
}

function renderComments() {
  const t = Tasks.get(state.editingId);
  $('#commentsBox').hidden = !t;
  if (!t) return;
  $('#commentsList').innerHTML = t.comments.length
    ? t.comments
        .map(
          (c) => `<div class="comment"><div class="comment-head"><span>${UI.dateTimeLabel(c.at)}</span>
            <button type="button" class="link-btn link-muted" data-comment-remove="${esc(c.id)}">Apagar</button></div>
            <p>${esc(c.text)}</p></div>`
        )
        .join('')
    : '<p class="hint">Nenhum comentário ainda.</p>';
}

async function openTaskDialog(id, prefill) {
  const form = $('#taskForm');
  const t = id ? Tasks.get(id) : null;
  state.editingId = t ? t.id : null;
  form.reset();
  $('#titleError').hidden = true;
  $('#aiTip').hidden = true;
  $('#taskDialogTitle').textContent = t ? 'Editar tarefa' : 'Nova tarefa';
  const device = await Local.loadDevice(state.centralId);
  const ids = areas().map((a) => a.id);
  const defaults = Object.assign(
    {
      area: state.filter.area || (ids.includes(device.lastArea) ? device.lastArea : ids[0]),
      priority: state.filter.status === 'urgent' ? 'urgent' : 'normal',
      status: ['pending', 'doing', 'waiting'].includes(state.filter.status) ? state.filter.status : 'pending',
      dueDate: state.filter.status === 'today' ? C.toDateKey(new Date()) : '',
      owner: state.filter.owner || '',
    },
    prefill || {}
  );
  const v = t || defaults;
  form.taskTitle.value = v.title || '';
  setRadio(form, 'area', ids.includes(v.area) ? v.area : defaults.area);
  setRadio(form, 'priority', v.priority || 'normal');
  setRadio(form, 'status', v.status || 'pending');
  form.dueDate.value = v.dueDate || '';
  form.dueTime.value = v.dueTime || '';
  form.recurrence.value = v.recurrence || '';
  form.funnel.value = v.funnel || '';
  $('#fFunnelHint').textContent = v.funnel && C.FUNNEL_MAP[v.funnel] ? C.FUNNEL_MAP[v.funnel].hint : '';
  ['description', 'owner', 'waitingFor', 'link', 'notes', 'project'].forEach((k) => (form[k].value = v[k] || ''));
  state.formProjectDate = v.projectDate || null;
  $('#projectsList').innerHTML = projectNames().map((n) => `<option value="${esc(n)}"></option>`).join('');
  form.waitingSince.value = v.waitingSince || '';
  form.followUpDate.value = v.followUpDate || '';
  state.formChecklist = (v.checklist || []).map((c) => (typeof c === 'string' ? { id: C.uid(), text: c, done: false } : Object.assign({}, c)));
  renderChecklistEditor();
  toggleWaitingFields();
  $('#moreDetails').open = !!(v.description || v.owner || v.link || v.notes);
  $('#taskMeta').textContent = t
    ? 'Criada em ' + UI.dateTimeLabel(t.createdAt) + (t.completedAt ? '. Concluída em ' + UI.dateTimeLabel(t.completedAt) : '')
    : '';
  renderOwnerFilter();
  renderComments();
  $('#taskDialog').showModal();
  setTimeout(() => form.taskTitle.focus(), 30);
}

async function submitTaskForm(e) {
  e.preventDefault();
  const form = $('#taskForm');
  const title = form.taskTitle.value.trim();
  if (!title) {
    $('#titleError').hidden = false;
    form.taskTitle.focus();
    return;
  }
  if ($('#checklistInput').value.trim()) addChecklistItem();
  const recurrence = form.recurrence.value || null;
  let dueDate = form.dueDate.value || null;
  if (recurrence && !dueDate) dueDate = C.toDateKey(new Date());
  const data = {
    title,
    area: form.area.value,
    priority: form.priority.value,
    status: form.status.value,
    dueDate,
    dueTime: dueDate ? form.dueTime.value || null : null,
    recurrence,
    funnel: form.funnel.value || null,
    checklist: state.formChecklist.filter((c) => c.text.trim()),
    description: form.description.value.trim(),
    owner: form.owner.value.trim(),
    waitingFor: form.waitingFor.value.trim(),
    waitingSince: form.waitingSince.value || null,
    followUpDate: form.followUpDate.value || null,
    link: form.link.value.trim(),
    notes: form.notes.value.trim(),
    project: form.project.value.trim() || null,
    projectDate: form.project.value.trim() ? state.formProjectDate || (Tasks.all().find((x) => x.project === form.project.value.trim() && x.projectDate) || {}).projectDate || null : null,
  };
  if (data.status !== 'waiting' && !state.editingId) Object.assign(data, { waitingFor: '', waitingSince: null, followUpDate: null });
  if (state.editingId) {
    await Tasks.update(state.editingId, data);
    toast('Tarefa atualizada');
  } else {
    await Tasks.create(data);
    toast('Tarefa criada');
  }
  Local.patchDevice(state.centralId, { lastArea: data.area });
  $('#taskDialog').close();
}

function openWaitDialog(id) {
  const t = Tasks.get(id);
  if (!t) return;
  state.waitingId = id;
  const form = $('#waitForm');
  form.reset();
  $('#waitTaskTitle').textContent = t.title;
  form.waitingFor.value = t.waitingFor || '';
  form.waitingSince.value = t.waitingSince || C.toDateKey(new Date());
  form.followUpDate.value = t.followUpDate || '';
  $('#waitDialog').showModal();
  setTimeout(() => form.waitingFor.focus(), 30);
}

async function submitWaitForm(e) {
  e.preventDefault();
  const form = $('#waitForm');
  await Tasks.update(state.waitingId, {
    status: 'waiting',
    waitingFor: form.waitingFor.value.trim(),
    waitingSince: form.waitingSince.value || C.toDateKey(new Date()),
    followUpDate: form.followUpDate.value || null,
  });
  $('#waitDialog').close();
  toast('Marcada como aguardando retorno');
}

// -----------------------------------------------------------------------------
// Captura rápida com IA
// -----------------------------------------------------------------------------
async function quickCapture(e) {
  e.preventDefault();
  const input = $('#quickInput');
  const text = input.value.trim();
  if (!text) return input.focus();
  if (state.ai === false) {
    input.value = '';
    return openTaskDialog(null, { title: text });
  }
  const btn = $('#quickBtn');
  busy(btn, true, 'Lendo…');
  try {
    const s = await Notes.quick(text);
    input.value = '';
    if (!s) return openTaskDialog(null, { title: text });
    openTaskDialog(null, {
      title: s.title,
      description: s.description,
      area: s.areaId || undefined,
      priority: s.priority,
      status: s.status,
      dueDate: s.dueDate,
      dueTime: s.dueTime,
      owner: s.owner,
      waitingFor: s.waitingFor,
      checklist: s.checklist,
      funnel: s.funnel,
    });
  } catch (err) {
    if (err.code === 'ai_not_configured') state.ai = false;
    toast(err.code === 'ai_not_configured' ? 'IA não configurada. Abrindo o cadastro normal.' : err.message);
    input.value = '';
    openTaskDialog(null, { title: text });
  } finally {
    busy(btn, false);
  }
}

// -----------------------------------------------------------------------------
// Notas e revisão das tarefas sugeridas
// -----------------------------------------------------------------------------
let noteTimer = null;
function scheduleNoteSave() {
  $('#noteSaved').textContent = 'Editando…';
  clearTimeout(noteTimer);
  noteTimer = setTimeout(saveNoteNow, 600);
}
async function saveNoteNow() {
  clearTimeout(noteTimer);
  if (!state.noteId || !Notes.get(state.noteId)) return;
  await Notes.update(state.noteId, {
    title: $('#noteTitle').value,
    date: $('#noteDate').value || C.toDateKey(new Date()),
    participants: $('#noteParticipants').value,
    body: $('#noteBody').value,
  });
}

async function extractTasks() {
  await saveNoteNow();
  const note = Notes.get(state.noteId);
  if (!note || note.body.trim().length < 10) return toast('Escreva a anotação antes de gerar as tarefas.');
  const btn = $('#extractBtn');
  busy(btn, true, 'Analisando a reunião…');
  try {
    const suggestions = await Notes.extract(note);
    if (!suggestions.length) return toast('A IA não encontrou tarefas nesta anotação.');
    state.review = { noteId: note.id, items: suggestions.map((s) => Object.assign({ include: true }, s)) };
    renderReview();
    $('#reviewDialog').showModal();
  } catch (err) {
    toast(err.code === 'ai_not_configured' ? 'A IA ainda não foi configurada no servidor. Veja o README.' : err.message);
  } finally {
    busy(btn, false);
  }
}

/** Separa várias tarefas de um texto solto (mensagem, e-mail, lista) e abre a revisão. */
async function extractFromText(text, from, btn) {
  text = String(text || '').trim();
  if (text.length < 10) return toast('Cole um texto um pouco maior.');
  if (btn) busy(btn, true, 'Separando as tarefas…');
  try {
    const r = await Sync.call('aiExtract', { title: from || 'Mensagem recebida', text, date: C.toDateKey(new Date()) }, { timeout: 90000 });
    const list = r.tasks || [];
    if (!list.length) return toast('A IA não encontrou tarefas neste texto.');
    state.review = { noteId: null, items: list.map((s) => Object.assign({ include: true }, s)) };
    if ($('#pasteDialog').open) $('#pasteDialog').close();
    renderReview();
    $('#reviewDialog').showModal();
  } catch (err) {
    toast(err.code === 'ai_not_configured' ? 'A IA ainda não foi configurada no servidor.' : err.message);
  } finally {
    if (btn) busy(btn, false);
  }
}

function renderReview() {
  const r = state.review;
  const areaOpts = (s) => {
    let html = areas().map((a) => `<option value="${esc(a.id)}"${a.id === s.areaId ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
    if (!s.areaId && s.newArea) html = `<option value="new:${esc(s.newArea)}" selected>Nova área: ${esc(s.newArea)}</option>` + html;
    return html;
  };
  const prioOpts = (v) => C.PRIORITIES.map((p) => `<option value="${p.id}"${p.id === v ? ' selected' : ''}>${p.name}</option>`).join('');
  $('#reviewList').innerHTML = r.items
    .map(
      (s, i) => `<div class="review-item${s.include ? '' : ' is-off'}" data-review="${i}">
        <label class="review-check"><input type="checkbox" data-review-include${s.include ? ' checked' : ''} aria-label="Criar esta tarefa"></label>
        <div class="review-body">
          <input class="input review-title" data-f="title" value="${esc(s.title)}" maxlength="200" aria-label="Título">
          <div class="review-fields">
            <label><span>Área</span><select class="select select-sm" data-f="area">${areaOpts(s)}</select></label>
            <label><span>Prioridade</span><select class="select select-sm" data-f="priority">${prioOpts(s.priority)}</select></label>
            <label><span>Status</span><select class="select select-sm" data-f="status">
              <option value="pending"${s.status !== 'waiting' ? ' selected' : ''}>Pendente</option>
              <option value="waiting"${s.status === 'waiting' ? ' selected' : ''}>Aguardando retorno</option></select></label>
            <label><span>Prazo</span><input type="date" class="input input-sm" data-f="dueDate" value="${s.dueDate || ''}"></label>
            <label><span>Responsável</span><input class="input input-sm" data-f="owner" value="${esc(s.owner)}" list="ownersList" placeholder="Você"></label>
            <label><span>Aguardando</span><input class="input input-sm" data-f="waitingFor" value="${esc(s.waitingFor)}" placeholder="Pessoa ou empresa"></label>
          </div>
          ${s.description ? `<p class="review-desc">${esc(s.description)}</p>` : ''}
          ${s.checklist.length ? `<p class="review-desc">Checklist: ${s.checklist.map(esc).join(' · ')}</p>` : ''}
        </div>
      </div>`
    )
    .join('');
  updateReviewCount();
}

function updateReviewCount() {
  const n = $$('#reviewList [data-review-include]').filter((c) => c.checked).length;
  $('#reviewSubmit').textContent = n === 1 ? 'Criar 1 tarefa' : `Criar ${n} tarefas`;
  $('#reviewSubmit').disabled = n === 0;
  const newAreas = new Set(
    $$('#reviewList .review-item')
      .filter((el) => el.querySelector('[data-review-include]').checked)
      .map((el) => el.querySelector('[data-f="area"]').value)
      .filter((v) => v.startsWith('new:'))
  );
  $('#reviewMeta').textContent = newAreas.size ? `Vai criar ${newAreas.size === 1 ? '1 área nova' : newAreas.size + ' áreas novas'}.` : '';
}

async function submitReview(e) {
  e.preventDefault();
  const r = state.review;
  const note = Notes.get(r.noteId);
  const rows = $$('#reviewList .review-item').filter((el) => el.querySelector('[data-review-include]').checked);
  const btn = $('#reviewSubmit');
  busy(btn, true, 'Criando…');
  try {
    // áreas novas aprovadas
    const list = areas().map((a) => Object.assign({}, a));
    const newAreaIds = {};
    for (const el of rows) {
      const v = el.querySelector('[data-f="area"]').value;
      if (!v.startsWith('new:')) continue;
      const name = v.slice(4).trim().slice(0, 40);
      const existing = list.find((a) => a.name.toLowerCase() === name.toLowerCase());
      if (existing) newAreaIds[v] = existing.id;
      else if (list.length < 20) {
        const a = { id: C.newAreaId(), name, color: C.nextAreaColor(list) };
        list.push(a);
        newAreaIds[v] = a.id;
      } else newAreaIds[v] = list[0].id;
    }
    if (list.length !== areas().length) await Sync.patchCentral({ areas: list });

    const created = [];
    for (const el of rows) {
      const i = Number(el.dataset.review);
      const s = r.items[i];
      const f = (k) => el.querySelector(`[data-f="${k}"]`).value.trim();
      const areaVal = f('area');
      const status = f('status');
      const dueDate = f('dueDate') || null;
      const t = await Tasks.create({
        title: f('title') || s.title,
        description: s.description,
        area: newAreaIds[areaVal] || areaVal,
        priority: f('priority'),
        status,
        dueDate,
        dueTime: dueDate ? s.dueTime : null,
        owner: f('owner'),
        waitingFor: f('waitingFor'),
        waitingSince: status === 'waiting' ? note ? note.date : C.toDateKey(new Date()) : null,
        checklist: s.checklist.map((text) => ({ text, done: false })),
        funnel: s.funnel || null,
        noteId: r.noteId,
      });
      created.push(t.id);
    }
    if (note) await Notes.update(note.id, { taskIds: note.taskIds.concat(created) });
    $('#reviewDialog').close();
    toast(created.length === 1 ? '1 tarefa criada' : `${created.length} tarefas criadas`);
  } catch (err) {
    toast(err.message);
  } finally {
    busy(btn, false);
    updateReviewCount();
  }
}

// -----------------------------------------------------------------------------
// Ações
// -----------------------------------------------------------------------------
// -----------------------------------------------------------------------------
// Reagendar com um toque (menu do prazo)
// -----------------------------------------------------------------------------
let schedFor = null;
function schedOptions() {
  const today = C.toDateKey(new Date());
  const wd = new Date().getDay();
  const fri = C.addDays(today, wd === 6 ? 6 : wd === 0 ? 5 : 5 - wd);
  const mon = C.addDays(today, wd === 0 ? 1 : 8 - wd);
  const fmt = (k) => C.fromDateKey(k).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
  return [
    ['Hoje', today], ['Amanhã', C.addDays(today, 1)], ['Sexta', fri], ['Próxima segunda', mon], ['Daqui a 1 semana', C.addDays(today, 7)],
  ]
    .filter(([, d], i, arr) => arr.findIndex((x) => x[1] === d) === i) // sem datas repetidas (ex.: sexta = hoje)
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([label, d]) => ({ label, d, sub: fmt(d) }));
}
function openSchedMenu(pill, id) {
  closeSchedMenu();
  schedFor = { id, input: pill.querySelector('input[data-quick="dueDate"]') };
  const m = document.createElement('div');
  m.id = 'schedMenu';
  m.className = 'sched-menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = schedOptions().map((o) => `<button type="button" role="menuitem" data-sched="${o.d}"><span>${o.label}</span><span class="hint">${o.sub}</span></button>`).join('') +
    `<button type="button" role="menuitem" data-sched="pick"><span>Escolher data…</span></button><button type="button" role="menuitem" data-sched="none"><span>Sem prazo</span></button>`;
  document.body.appendChild(m);
  schedOpenedAt = Date.now();
  const r = pill.getBoundingClientRect();
  const w = Math.min(240, innerWidth - 16);
  m.style.width = w + 'px';
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  const h = m.offsetHeight;
  m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
}
function closeSchedMenu() {
  const m = document.getElementById('schedMenu');
  if (m) m.remove();
}
async function applySched(v) {
  const s = schedFor;
  closeSchedMenu();
  if (!s) return;
  if (v === 'pick') {
    if (s.input && s.input.showPicker) {
      try {
        return s.input.showPicker();
      } catch {}
    }
    return openTaskDialog(s.id);
  }
  const t = Tasks.get(s.id);
  if (!t) return;
  const prev = t.dueDate;
  await Tasks.update(s.id, { dueDate: v === 'none' ? null : v, dueTime: v === 'none' ? null : t.dueTime });
  toast(v === 'none' ? 'Prazo removido' : 'Prazo: ' + C.fromDateKey(v).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }), { label: 'Desfazer', fn: () => Tasks.update(s.id, { dueDate: prev }) });
}
let schedOpenedAt = 0;
addEventListener('scroll', () => Date.now() - schedOpenedAt > 500 && closeSchedMenu(), { passive: true });

async function handleAction(action, id, el) {
  const t = id ? Tasks.get(id) : null;
  switch (action) {
    case 'new':
      return openTaskDialog();
    case 'delegate': {
      if (!t) return;
      state.delegateId = id;
      $('#delegateForm').reset();
      $('#delegateTask').textContent = t.title;
      $('#delegateDue').value = t.dueDate || C.addDays(C.toDateKey(new Date()), 3);
      $('#delegateCtx').value = t.description || '';
      $('#delegateDialog').showModal();
      return setTimeout(() => $('#delegateWho').focus(), 50);
    }
    case 'minutes': {
      await saveNoteNow();
      const n = Notes.get(state.noteId);
      if (!n || n.body.trim().length < 20) return toast('Escreva as anotações da reunião primeiro.');
      return askAssistant(`Transforme minhas anotações em uma ata curta para mandar aos participantes por e-mail ou WhatsApp. Estrutura: título com data; participantes; decisões (bullets); próximos passos no formato "Responsável – ação – prazo"; pontos em aberto. Tom profissional e direto, sem inventar nada que não esteja nas anotações.\n\nReunião: ${n.title || 'sem título'}\nData: ${n.date}\nParticipantes: ${n.participants || 'não informado'}\n\nAnotações:\n${n.body}`);
    }
    case 'paste-many':
      $('#pasteForm').reset();
      $('#pasteDialog').showModal();
      return setTimeout(() => $('#pasteText').focus(), 50);
    case 'edit':
      return openTaskDialog(id);
    case 'open':
      return openDetail(id);
    case 'tag': {
      const v = el.dataset.tag || '';
      state.filter.query = state.filter.query === v ? '' : v;
      $('#search').value = state.filter.query;
      if (state.route !== 'tasks') location.hash = '#/';
      renderTasks();
      if (state.filter.query) toast('Mostrando: ' + v + ' (toque de novo para limpar)');
      return;
    }
    case 'wait':
      return openWaitDialog(id);
    case 'today': {
      const day = C.toDateKey(new Date());
      if (t.plannedFor === day) {
        await Tasks.update(id, { plannedFor: null });
        return toast('Saiu do plano de hoje');
      }
      const n = Tasks.all().filter((x) => x.status !== 'done' && x.plannedFor === day).length;
      await Tasks.update(id, { plannedFor: day });
      return toast(n >= 5 ? `Plano de hoje: ${n + 1} tarefas. Acima de 5 vira lista de desejos.` : `No plano de hoje: ${n + 1}`);
    }
    case 'nudge': {
      if (!t || !t.owner) return;
      window.open(waUrl(t.owner, nudgeText(t)), '_blank');
      const next = await logNudge([id]);
      return toast(`Cobrança registrada. Próxima: ${C.fromDateKey(next).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric' })}`, (personOf(t.owner) || {}).phone ? null : { label: 'Cadastrar WhatsApp', fn: () => (location.hash = '#/config') });
    }
    case 'focus': {
      const week = C.weekStart(new Date());
      if (t.focusWeek === week) {
        await Tasks.update(id, { focusWeek: null });
        return toast('Saiu do foco da semana');
      }
      const n = Tasks.all().filter((x) => x.status !== 'done' && x.focusWeek === week).length;
      await Tasks.update(id, { focusWeek: week });
      return toast(n >= 3 ? `Agora são ${n + 1} prioridades. Dono com foco escolhe no máximo 3.` : `Foco da semana: ${n + 1} de 3`);
    }
    case 'complete': {
      const prevStatus = t.status;
      const { next } = await Tasks.complete(id);
      if (next) toast(`Concluída. Próxima: ${UI.relativeDay(next.dueDate, new Date())}`, {
        label: 'Desfazer',
        fn: async () => {
          await Tasks.purge(next.id);
          await Tasks.update(id, { status: prevStatus, recurrence: next.recurrence });
        },
      });
      else toast('Tarefa concluída', { label: 'Desfazer', fn: () => Tasks.restore(id) });
      return;
    }
    case 'restore':
      await Tasks.restore(id);
      return toast('Tarefa restaurada');
    case 'delete':
      await Tasks.remove(id);
      return toast('Tarefa movida para a lixeira', { label: 'Desfazer', fn: () => Tasks.restoreFromTrash(id) });
    case 'untrash':
      await Tasks.restoreFromTrash(id);
      return toast('Tarefa restaurada da lixeira');
    case 'purge': {
      const ok = await confirmDialog({
        title: 'Excluir definitivamente?',
        message: `“${t.title}” será apagada de vez. Essa ação não pode ser desfeita.`,
        confirmLabel: 'Excluir',
      });
      if (ok) {
        await Tasks.purge(id);
        toast('Tarefa excluída definitivamente');
      }
      return;
    }
    case 'empty-trash': {
      const n = Tasks.trash().length;
      const ok = await confirmDialog({ title: 'Esvaziar a lixeira?', message: `${n} ${n === 1 ? 'tarefa será apagada' : 'tarefas serão apagadas'} de vez.`, confirmLabel: 'Esvaziar' });
      if (ok) {
        await Tasks.emptyTrash();
        toast('Lixeira esvaziada');
      }
      return;
    }
    case 'clear-filters':
      state.filter = { status: 'all', area: null, query: '', owner: '' };
      $('#search').value = '';
      return renderTasks();
    case 'new-note': {
      const n = await Notes.create({ date: C.toDateKey(new Date()) });
      location.hash = '#/notas/' + n.id;
      return;
    }
    case 'open-note': {
      const nid = el.dataset.noteId;
      if (!Notes.get(nid)) return toast('A nota de origem foi excluída.');
      if ($('#taskDialog').open) $('#taskDialog').close();
      location.hash = '#/notas/' + nid;
      return;
    }
    case 'note-followup': {
      const n = Notes.get(state.noteId);
      if (!n) return;
      const open = Tasks.all().filter((t) => t.noteId === n.id && t.status !== 'done');
      if (!open.length) return toast('Nenhuma pendência aberta desta reunião. 👏');
      const by = {};
      open.forEach((t) => { const k = t.owner || t.waitingFor || 'Edu'; (by[k] = by[k] || []).push(t); });
      const text = [`*Pendências da reunião "${n.title || 'sem título'}"${n.date ? ' (' + C.fromDateKey(n.date).toLocaleDateString('pt-BR') + ')' : ''}*`, '', ...Object.entries(by).flatMap(([k, l]) => [`*${k}*`, ...l.map((t) => `• ${t.title}${t.dueDate ? ' – até ' + C.fromDateKey(t.dueDate).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : ''}`), ''])].join('\n').trim();
      return UI.shareText(text, toast, 'Pendências');
    }
    case 'share-note': {
      const n = Notes.get(state.noteId);
      if (!n) return;
      const text = [`*${n.title || 'Reunião'}*`, [n.date ? C.fromDateKey(n.date).toLocaleDateString('pt-BR') : '', n.participants].filter(Boolean).join(' · '), n.body].filter(Boolean).join('\n\n');
      if (navigator.share) { try { await navigator.share({ title: n.title || 'Nota', text }); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(text); toast('Nota copiada. É só colar no WhatsApp ou no e-mail.'); } catch { toast('Não consegui copiar.'); }
      return;
    }
    case 'delete-note': {
      const ok = await confirmDialog({
        title: 'Excluir esta nota?',
        message: 'A anotação será apagada. As tarefas criadas a partir dela continuam na lista.',
        confirmLabel: 'Excluir nota',
      });
      if (!ok) return;
      clearTimeout(noteTimer);
      await Notes.remove(state.noteId);
      location.hash = '#/notas';
      return toast('Nota excluída');
    }
    case 'extract':
      return extractTasks();
    case 'copy-link':
      return copyText(centralUrl(state.centralId));
    case 'share-link':
      if (navigator.share) {
        try {
          await navigator.share({ title: Sync.central.name, url: centralUrl(state.centralId) });
        } catch {}
      } else copyText(centralUrl(state.centralId));
      return;
    case 'area-color': {
      const aid = el.closest('[data-area-id]').dataset.areaId;
      const list = areas().map((a) => Object.assign({}, a));
      const a = list.find((x) => x.id === aid);
      const i = C.AREA_COLORS.indexOf(a.color);
      a.color = C.AREA_COLORS[(i + 1) % C.AREA_COLORS.length];
      return Sync.patchCentral({ areas: list });
    }
    case 'area-delete':
      return deleteArea(el.closest('[data-area-id]').dataset.areaId);
    case 'area-add':
      return addArea();
    case 'person-add':
      return addPerson();
    case 'person-remove':
      return Sync.patchCentral({ people: people().filter((p) => p.id !== el.dataset.personId) });
    case 'pin-set':
      $('#newPinInput').value = '';
      $('#newPinError').hidden = true;
      $('#pinDialogTitle').textContent = Sync.central.hasPin ? 'Trocar PIN' : 'Criar PIN';
      $('#pinDialog').showModal();
      setTimeout(() => $('#newPinInput').focus(), 30);
      return;
    case 'pin-remove': {
      const ok = await confirmDialog({ title: 'Remover o PIN?', message: 'Qualquer pessoa com o link vai conseguir abrir a central.', confirmLabel: 'Remover PIN' });
      if (!ok) return;
      try {
        await Sync.call('setPin', { newPin: '' });
        await Sync.setPin(null);
        Sync.central = Object.assign({}, Sync.central, { hasPin: false });
        await Sync.persist();
        toast('PIN removido');
        renderSettings();
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    case 'rotate-link':
      return rotateLink();
    case 'notif-enable':
      return enableNotifications();
    case 'notif-disable':
      await Notifier.disable(state.centralId);
      toast('Notificações desativadas neste dispositivo');
      return renderSettings();
    case 'notif-test':
      try {
        const mode = await Notifier.test(state.centralId, Sync.central, Tasks.all());
        toast(mode === 'push' ? 'Teste enviado pelo servidor' : 'Notificação de teste enviada');
      } catch (err) {
        toast(err.message);
      }
      return;
    case 'install':
      if (!state.installPrompt) return;
      state.installPrompt.prompt();
      await state.installPrompt.userChoice.catch(() => {});
      state.installPrompt = null;
      return renderSettings();
    case 'export':
      return exportBackup();
    case 'import':
      return $('#importFile').click();
    case 'import-legacy':
      return importLegacy();
    case 'retry':
      return location.reload();
  }
}

async function handleQuickChange(el) {
  const card = el.closest('[data-id]');
  if (!card) return;
  const id = card.dataset.id;
  const field = el.dataset.quick;
  if (field === 'status') {
    if (el.value === 'waiting') {
      renderAll();
      return openWaitDialog(id);
    }
    if (el.value === 'done') return handleAction('complete', id, el);
    return Tasks.update(id, { status: el.value });
  }
  if (field === 'priority') return Tasks.update(id, { priority: el.value });
  if (field === 'dueDate') return Tasks.update(id, { dueDate: el.value || null, ...(el.value ? {} : { dueTime: null }) });
}

// -----------------------------------------------------------------------------
// Áreas, equipe, PIN e link
// -----------------------------------------------------------------------------
async function addArea() {
  const input = $('#newAreaInput');
  const name = input.value.trim();
  if (!name) return;
  const list = areas().map((a) => Object.assign({}, a));
  if (list.length >= 20) return toast('Use no máximo 20 áreas.');
  if (list.some((a) => a.name.toLowerCase() === name.toLowerCase())) return toast('Já existe uma área com esse nome.');
  list.push({ id: C.newAreaId(), name: name.slice(0, 40), color: C.nextAreaColor(list) });
  input.value = '';
  await Sync.patchCentral({ areas: list });
  toast('Área adicionada');
}

async function renameArea(id, name) {
  name = name.trim().slice(0, 40);
  const list = areas().map((a) => Object.assign({}, a));
  const a = list.find((x) => x.id === id);
  if (!a || !name || a.name === name) return renderSettings();
  a.name = name;
  await Sync.patchCentral({ areas: list });
}

async function deleteArea(id) {
  const list = areas();
  if (list.length <= 1) return toast('A central precisa ter pelo menos uma área.');
  const area = list.find((a) => a.id === id);
  const rest = list.filter((a) => a.id !== id);
  const affected = Sync.tasks.filter((t) => t.area === id);
  const ok = await confirmDialog({
    title: `Excluir a área “${area.name}”?`,
    message: affected.length
      ? `${affected.length} ${affected.length === 1 ? 'tarefa desta área será movida' : 'tarefas desta área serão movidas'} para “${rest[0].name}”.`
      : 'Nenhuma tarefa usa esta área.',
    confirmLabel: 'Excluir área',
  });
  if (!ok) return;
  for (const t of affected) await Tasks.update(t.id, { area: rest[0].id });
  await Sync.patchCentral({ areas: rest });
  toast('Área excluída');
}

async function addPerson() {
  const input = $('#newPersonInput');
  const name = input.value.trim().slice(0, 60);
  if (!name) return;
  if (people().some((p) => p.name.toLowerCase() === name.toLowerCase())) return toast('Essa pessoa já está na lista.');
  if (people().length >= 50) return toast('Use no máximo 50 pessoas.');
  input.value = '';
  await Sync.patchCentral({ people: people().concat({ id: C.uid(), name }) });
}

async function submitPinDialog(e) {
  e.preventDefault();
  const pin = $('#newPinInput').value.trim();
  const errEl = $('#newPinError');
  if (!/^\d{4,12}$/.test(pin)) {
    errEl.textContent = 'Use de 4 a 12 números.';
    errEl.hidden = false;
    return;
  }
  try {
    await Sync.call('setPin', { newPin: pin });
    await Sync.setPin(pin);
    Sync.central = Object.assign({}, Sync.central, { hasPin: true });
    await Sync.persist();
    $('#pinDialog').close();
    toast('PIN salvo. Guarde-o: ele será pedido em aparelhos novos.');
    renderSettings();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
}

async function rotateLink() {
  const ok = await confirmDialog({
    title: 'Gerar um novo link?',
    message: 'O link atual vai parar de funcionar em todos os aparelhos e para todas as pessoas. Você vai precisar abrir o novo link nos seus outros aparelhos.',
    confirmLabel: 'Gerar novo link',
  });
  if (!ok) return;
  try {
    await Sync.flush();
    const old = state.centralId;
    const { central } = await Sync.call('rotateId');
    const device = await Local.loadDevice(old);
    await Local.patchDevice(central.id, device);
    Prefs.removeRecent(old);
    Prefs.addRecent(central.id, central.name);
    Prefs.setLastCentral(central.id);
    sessionStorage.setItem('ct-new', central.id);
    location.replace(centralUrl(central.id) + '#/config');
  } catch (err) {
    toast(err.message);
  }
}

// -----------------------------------------------------------------------------
// Configurações
// -----------------------------------------------------------------------------
async function renderSettings() {
  const c = Sync.central;
  const s = settings();
  const device = await Local.loadDevice(state.centralId);

  if (document.activeElement !== $('#centralName')) $('#centralName').value = c.name;
  $('#centralLink').value = centralUrl(state.centralId);

  $('#areaEditor').innerHTML = c.areas
    .map(
      (a) => `<div class="area-row" data-area-id="${esc(a.id)}" style="--area:${a.color}">
        <button type="button" class="area-swatch" data-action="area-color" title="Trocar cor" aria-label="Trocar cor de ${esc(a.name)}"></button>
        <input class="input area-name-input" value="${esc(a.name)}" maxlength="40" aria-label="Nome da área">
        <span class="area-row-count">${Tasks.all().filter((t) => t.area === a.id && t.status !== 'done').length} abertas</span>
        <button type="button" class="icon-btn" data-action="area-delete" title="Excluir área" aria-label="Excluir ${esc(a.name)}">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </div>`
    )
    .join('');

  $('#peopleList').innerHTML = people().length
    ? people()
        .map((p) => `<div class="person-row"><strong>${esc(p.name)}</strong><input class="input" type="tel" inputmode="tel" data-person-phone="${esc(p.id)}" value="${esc(p.phone || '')}" placeholder="WhatsApp (11) 9…" aria-label="WhatsApp de ${esc(p.name)}"><button type="button" class="icon-btn" data-action="person-remove" data-person-id="${esc(p.id)}" aria-label="Remover ${esc(p.name)}">×</button></div>`)
        .join('')
    : '<span class="hint">Ninguém cadastrado.</span>';

  $('#setEnabled').checked = s.notificationsEnabled;
  $('#setFrequency').value = String(s.frequencyHours);
  $('#setStart').value = s.startTime;
  $('#setEnd').value = s.endTime;
  $('#setSummary').checked = s.dailySummary;
  $('#setSummaryTime').value = s.dailySummaryTime;
  $('#setRadar').checked = s.radarEnabled;
  $('#setRadarFreq').value = String(s.radarFrequencyHours);
  if (document.activeElement !== $('#setRadarOrgs')) $('#setRadarOrgs').value = (s.radarOrgs || []).join('\n');
  if (document.activeElement !== $('#setContext')) $('#setContext').value = s.context || '';
  $('#setBills').checked = s.billsReminder;
  $('#setCloseDay').value = String(s.monthCloseDay);
  $('#setWeekly').checked = s.weeklyReview;
  $('#setDayClose').checked = s.dayClose !== false;
  $('#setDayCloseTime').value = s.dayCloseTime || '18:30';
  $('#setTimeReminder').value = String(s.timeReminderMin ?? 30);
  $('#setBriefing').checked = s.aiBriefing;

  $('#pinStatus').textContent = c.hasPin
    ? 'Ativo. Quem abrir o link em um aparelho novo precisa digitar o PIN.'
    : 'Sem PIN. Qualquer pessoa com o link abre a central.';
  $('#btnPinSet').textContent = c.hasPin ? 'Trocar PIN' : 'Criar PIN';
  $('#btnPinRemove').hidden = !c.hasPin;

  $('#aiStatus').textContent =
    state.ai === null ? 'Verificando…' : state.ai ? 'Ativo.' : 'Não configurado. Cadastre a chave ANTHROPIC_API_KEY nos Secrets do Supabase (veja o README).';

  // notificações neste dispositivo
  const perm = Notifier.permission();
  const isOn = perm === 'granted' && !device.muted;
  let text;
  if (perm === 'unsupported') {
    text = Notifier.isIOS() && !Notifier.isStandalone()
      ? 'No iPhone, instale o app (Compartilhar, Adicionar à Tela de Início) e abra pelo ícone para receber notificações.'
      : 'Este navegador não suporta notificações.';
  } else if (perm === 'denied') {
    text = 'Bloqueadas pelo navegador. Libere nas configurações do site (cadeado ao lado do endereço) e toque em Ativar.';
  } else if (!isOn) {
    text = 'Desativadas neste dispositivo.';
  } else if (device.push) {
    text = 'Ativas. Os lembretes chegam mesmo com o app e o navegador fechados.';
  } else {
    text = 'Ativas enquanto o app estiver aberto (mesmo minimizado).';
  }
  $('#deviceNotifStatus').textContent = text;
  const canUpgrade = isOn && !device.push && Notifier.pushSupported();
  $('#btnNotifEnable').hidden = perm === 'unsupported' || (isOn && !canUpgrade);
  $('#btnNotifEnable').textContent = canUpgrade ? 'Ativar com o app fechado' : 'Ativar neste dispositivo';
  $('#btnNotifTest').hidden = !isOn;
  $('#btnNotifDisable').hidden = !isOn;

  const next = C.nextReminderAt(s, device.lastNotifiedAt, new Date());
  $('#nextReminder').textContent = !s.notificationsEnabled
    ? 'Lembretes desligados para esta central.'
    : isOn && !device.push && next
      ? 'Próximo lembrete neste dispositivo: por volta de ' + next.toLocaleString('pt-BR', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) + ', se houver demandas abertas.'
      : '';
  Notifier.syncPeriodic(c, device);

  const standalone = Notifier.isStandalone();
  $('#btnInstall').hidden = !state.installPrompt;
  $('#installHint').textContent = standalone
    ? 'O app já está instalado neste dispositivo.'
    : Notifier.isIOS()
      ? 'No Safari, abra o link da central, toque em Compartilhar e depois em Adicionar à Tela de Início.'
      : state.installPrompt
        ? 'Instale para abrir como app, com ícone próprio. O app instalado abre direto nesta central.'
        : 'No Chrome ou Edge, use o ícone de instalar na barra de endereço. No Android, menu ⋮ e Instalar app.';

  const legacy = Prefs.legacyImported() ? [] : await Local.legacyTasks();
  $('#legacyBox').hidden = !legacy.length;
  $('#legacyBoxCount').textContent = legacy.length;
  const all = Tasks.all();
  $('#storageInfo').textContent = `${all.length} ${all.length === 1 ? 'tarefa' : 'tarefas'} nesta central, ${all.filter((t) => t.status === 'done').length} no histórico, ${Tasks.trash().length} na lixeira e ${Sync.notes.length} ${Sync.notes.length === 1 ? 'nota' : 'notas'}. Os dados ficam no servidor e uma cópia neste dispositivo para funcionar offline.`;
}

async function enableNotifications() {
  const btn = $('#btnNotifEnable');
  btn.disabled = true;
  try {
    const r = await Notifier.enable(state.centralId, Sync.central, Tasks.all());
    if (r.mode === 'push') toast('Notificações ativadas neste dispositivo');
    else toast(r.reason ? 'Ativadas com o app aberto. Push indisponível: ' + r.reason : 'Notificações ativadas com o app aberto');
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
    renderSettings();
  }
}

function patchSettings(patch) {
  return Sync.patchCentral({ settings: Object.assign({}, settings(), patch) });
}

function exportBackup() {
  const data = createBackup(Sync.central, Sync.tasks, Sync.notes, Sync.extra());
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const slug = Sync.central.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  a.download = `${slug || 'central'}-backup-${C.toDateKey(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup exportado');
}

async function importIntoCentral({ tasks, notes, people: incomingPeople, areas: incomingAreas, settings: settingsPatch }, confirmText) {
  const ok = await confirmDialog({ title: 'Importar?', message: confirmText, confirmLabel: 'Importar e substituir' });
  if (!ok) return false;
  const { areas: merged, map } = mergeAreas(areas(), incomingAreas);
  if (JSON.stringify(merged) !== JSON.stringify(areas())) await Sync.patchCentral({ areas: merged });
  if (settingsPatch && Object.keys(settingsPatch).length) await patchSettings(settingsPatch);
  if (incomingPeople && incomingPeople.length) {
    const names = new Set(people().map((p) => p.name.toLowerCase()));
    const add = incomingPeople.filter((p) => !names.has(String(p.name).toLowerCase())).map((p) => ({ id: String(p.id), name: String(p.name) }));
    if (add.length) await Sync.patchCentral({ people: people().concat(add).slice(0, 50) });
  }
  await Sync.flush();
  await Tasks.replaceAll(remapTasks(tasks, map, merged.map((a) => a.id)), notes);
  return true;
}

async function importBackup(file) {
  try {
    const data = parseBackup(await file.text());
    const done = await importIntoCentral(
      data,
      `As ${Sync.tasks.length} tarefas atuais desta central${data.notes ? ' e as notas' : ''} serão substituídas pelo conteúdo do backup (${data.tasks.length} tarefas${data.notes ? `, ${data.notes.length} notas` : ''}), em todos os dispositivos.`
    );
    if (done) toast(`Backup importado: ${data.tasks.length} ${data.tasks.length === 1 ? 'tarefa' : 'tarefas'}`);
  } catch (err) {
    toast(err.message || 'Não foi possível importar o arquivo.');
  }
}

async function importLegacy() {
  try {
    const legacy = await Local.legacyTasks();
    const used = new Set(legacy.map((t) => t.area));
    const done = await importIntoCentral(
      { tasks: legacy, notes: null, areas: C.LEGACY_AREAS.filter((a) => used.has(a.id)), settings: null },
      `As ${legacy.length} tarefas salvas neste navegador pela versão anterior vão substituir as ${Sync.tasks.length} tarefas atuais desta central.`
    );
    if (done) {
      Prefs.setLegacyImported();
      toast('Tarefas importadas');
      renderSettings();
    }
  } catch (err) {
    toast(err.message);
  }
}

// -----------------------------------------------------------------------------
// Ciclo de minuto: lembretes locais e virada de dia
// -----------------------------------------------------------------------------
async function minuteTick() {
  try {
    await Notifier.check(state.centralId, Sync.central, Tasks.all());
  } catch (err) {
    console.warn('Lembrete:', err);
  }
  const active = document.activeElement;
  const busyNow = active && active.closest && active.closest('#taskList, #historyList, #agendaList, dialog[open], [data-view="settings"], .note-editor, #panelBody, #financeBody, #chatForm, #radarBody, #crmBody, #boardBody, #brandBody, #areaBody');
  const dayChanged = state.lastDateKey !== C.toDateKey(new Date());
  state.lastDateKey = C.toDateKey(new Date());
  if (!busyNow || dayChanged) renderAll();
}

// -----------------------------------------------------------------------------
// Eventos da central
// -----------------------------------------------------------------------------
function bindEvents() {
  if (state.bound) return;
  state.bound = true;

  document.addEventListener('click', (e) => {
    if (document.body.dataset.screen !== 'app') return;
    if (e.target.closest('[data-triage-open]')) return openTriage();
    if (e.target.closest('[data-select-mode]')) {
      state.selecting = !state.selecting;
      state.sel.clear();
      return renderTasks();
    }
    const bk = e.target.closest('[data-bulk]');
    if (bk) {
      const a = bk.dataset.bulk;
      if (a === 'all') { $$('#taskList article.task').forEach((x) => state.sel.add(x.dataset.id)); return paintSelection(); }
      if (a === 'none') { state.sel.clear(); return paintSelection(); }
      return bulk(a);
    }
    if (state.selecting && state.route === 'tasks') {
      const sc = e.target.closest('#taskList article.task');
      if (sc && !e.target.closest('a')) {
        e.preventDefault();
        e.stopPropagation();
        state.sel.has(sc.dataset.id) ? state.sel.delete(sc.dataset.id) : state.sel.add(sc.dataset.id);
        return paintSelection();
      }
    }
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      const card = actionEl.closest('[data-id]');
      handleAction(actionEl.dataset.action, card && card.dataset.id, actionEl);
      return;
    }
    const lay = e.target.closest('[data-open-layout]');
    if (lay) { e.preventDefault(); return openLayout(lay.dataset.openLayout); }
    const bodyCard = e.target.closest('article.task .task-main, article.kb-card');
    if (bodyCard && !e.target.closest('a, button, input, select, label, textarea')) {
      const card = bodyCard.closest('[data-id]');
      if (card && Tasks.get(card.dataset.id) && !Tasks.get(card.dataset.id).deletedAt) return openDetail(card.dataset.id);
    }
    const statusEl = e.target.closest('[data-filter-status]');
    if (statusEl) {
      const v = statusEl.dataset.filterStatus;
      state.filter.status = state.filter.status === v && v !== 'all' ? 'all' : v;
      return renderTasks();
    }
    const areaEl = e.target.closest('[data-filter-area]');
    if (areaEl) {
      const v = areaEl.dataset.filterArea;
      state.filter.area = state.filter.area === v ? null : v;
      return renderTasks();
    }
    const ash = e.target.closest('[data-agenda-share]');
    if (ash) {
      const start = C.addDays(C.toDateKey(new Date()), Number(ash.dataset.agendaShare) * 7);
      const open = Tasks.all().filter((t) => t.status !== 'done');
      const evs = (Sync.layouts || []).filter((l) => !l.deletedAt && !l.base && l.eventDate);
      const L = [`*Agenda B2C – ${C.fromDateKey(start).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} a ${C.fromDateKey(C.addDays(start, 6)).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}*`, ''];
      for (let i = 0; i < 7; i++) {
        const d = C.addDays(start, i);
        const l = open.filter((t) => (t.status === 'waiting' ? t.followUpDate : t.dueDate) === d);
        const ev = evs.filter((x) => x.eventDate === d);
        if (!l.length && !ev.length) continue;
        L.push(`*${C.fromDateKey(d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })}*`);
        ev.forEach((x) => L.push(`🎪 ${x.name}`));
        l.forEach((t) => L.push(`• ${t.dueTime ? t.dueTime + ' ' : ''}${t.title}${t.owner ? ' (' + t.owner.split(' ')[0] + ')' : ''}`));
        L.push('');
      }
      if (L.length <= 2) return toast('Nada com prazo nesta semana.');
      return UI.shareText(L.join('\n').trim(), toast, 'Agenda');
    }
    const spread = e.target.closest('[data-agenda-spread]');
    if (spread) {
      const day = spread.dataset.agendaSpread;
      const open = Tasks.all().filter((t) => t.status !== 'done');
      const load = (d) => open.filter((t) => t.dueDate === d).length;
      const rank = { low: 0, normal: 1, high: 2, urgent: 3 };
      const movable = open.filter((t) => t.dueDate === day && t.priority !== 'urgent' && t.status !== 'waiting' && !t.dueTime).sort((a, b) => rank[a.priority] - rank[b.priority]);
      const extra = movable.slice(0, Math.max(0, load(day) - 5));
      (async () => {
        const plan = extra.map((t) => {
          let d = C.addDays(day, 1);
          for (let k = 0; k < 14 && ([0, 6].includes(C.fromDateKey(d).getDay()) || load(d) >= 5); k++) d = C.addDays(d, 1);
          t.dueDate = d;
          return [t.id, d];
        });
        for (const [id, d] of plan) await Tasks.update(id, { dueDate: d });
        toast(plan.length ? `${plan.length} tarefa${plan.length > 1 ? 's' : ''} redistribuída${plan.length > 1 ? 's' : ''} para dias mais leves` : 'Nada para mover: o que sobrou é urgente, com hora ou aguardando.');
      })();
      return;
    }
    const ag = e.target.closest('[data-agenda]');
    if (ag) {
      state.agendaOffset = Math.max(0, state.agendaOffset + Number(ag.dataset.agenda));
      return renderAgenda();
    }
    const rcsv = e.target.closest('[data-report-csv]');
    if (rcsv) {
      const since = Date.now() - Number(rcsv.dataset.reportCsv) * 86400000;
      const an = (id) => (areas().find((a) => a.id === id) || { name: '' }).name;
      const dt = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');
      const rows = [['Tarefa', 'Área', 'Situação', 'Prioridade', 'Prazo', 'Criada', 'Concluída', 'Responsável', 'Projeto', 'Marcações', 'Última nota']];
      Tasks.all().filter((t) => t.status !== 'done' || Date.parse(t.completedAt) >= since).forEach((t) => {
        const ln = (t.comments || []).filter((c) => !/^(Marcou|Desmarcou|Situação|Passo concluído|Foco:|Liberada:)/.test(c.text)).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
        rows.push([t.title, an(t.area), (C.STATUS_MAP[t.status] || {}).name || t.status, (C.PRIORITY_MAP[t.priority] || {}).name || '', t.dueDate ? C.fromDateKey(t.dueDate).toLocaleDateString('pt-BR') : '', dt(t.createdAt), dt(t.completedAt), t.owner || '', t.project || '', (t.tags || []).join(', '), ln ? ln.text : '']);
      });
      UI.downloadCsv(`tarefas-${C.toDateKey(new Date())}.csv`, rows);
      return toast('Planilha das tarefas baixada');
    }
    const rd = e.target.closest('[data-report-days]');
    if (rd) {
      state.reportDays = Number(rd.dataset.reportDays);
      return renderReport();
    }
    const ht = e.target.closest('[data-history-tab]');
    if (ht) {
      state.history.tab = ht.dataset.historyTab;
      return renderHistory();
    }
    const sm = e.target.closest('[data-sched]');
    if (sm) return applySched(sm.dataset.sched);
    const pill = e.target.closest('.pill-date');
    if (pill && pill.closest('[data-id]')) return openSchedMenu(pill, pill.closest('[data-id]').dataset.id);
    if (!e.target.closest('#schedMenu')) closeSchedMenu();
  });

  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-quick]')) handleQuickChange(e.target);
    if (e.target.matches('.area-name-input')) renameArea(e.target.closest('[data-area-id]').dataset.areaId, e.target.value);
  });

  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-groupby]')) {
      state.filter.groupBy = e.target.value;
      try { localStorage.setItem('ct-groupby', e.target.value); } catch {}
      return renderTasks();
    }
    if (e.target.matches('[data-bulk-prio]') && e.target.value) bulk('prio', e.target.value);
    if (e.target.matches('[data-bulk-area]') && e.target.value) bulk('area', e.target.value);
  });
  let searchTimer;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filter.query = e.target.value;
      renderTasks();
    }, 120);
  });
  $('#ownerFilter').addEventListener('change', (e) => {
    state.filter.owner = e.target.value;
    renderTasks();
  });
  $('#historySearch').addEventListener('input', (e) => {
    state.history.query = e.target.value;
    renderHistory();
  });
  $('#historyArea').addEventListener('change', (e) => {
    state.history.area = e.target.value;
    renderHistory();
  });
  $('#notesSearch').addEventListener('input', (e) => {
    state.notesQuery = e.target.value;
    renderNotesList();
  });
  $('#quickForm').addEventListener('submit', quickCapture);

  // editor de notas (salva sozinho)
  ['#noteTitle', '#noteParticipants', '#noteBody'].forEach((sel) => $(sel).addEventListener('input', scheduleNoteSave));
  const NOTE_TPLS = {
    semanal: ['Alinhamento semanal', 'Resultados da semana (por pilar):\n- \n\nO que travou:\n- \n\nPrioridades da próxima semana:\n1. \n2. \n3. \n\nDecisões:\n- \n\nQuem faz o quê (até quando):\n- '],
    11: ['1:1', 'Como a pessoa está:\n\nEntregas desde a última conversa:\n- \n\nBloqueios e como eu ajudo:\n- \n\nPróximas entregas e prazos:\n- \n\nDesenvolvimento (aprender ou testar nas próximas 2 semanas):\n- \n\nCombinados:\n- '],
    patro: ['Reunião com patrocinador', 'Patrocinador:\nObjetivo da marca (awareness, venda, leads):\n\nEntregas combinadas no contrato:\n- \n\nO que já foi entregue e números:\n- \n\nNovas ideias de ativação:\n- \n\nPróximos passos (quem e quando):\n- \n\nNão divulgar sem aprovação:\n- '],
    forn: ['Reunião com fornecedor', 'Fornecedor:\nO que vamos comprar ou contratar:\n\nQuantidades, tamanhos e especificação:\n- \n\nPreço, condição de pagamento e faturamento:\n- \n\nPrazo de produção e entrega:\n\nPendências:\n- '],
    evento: ['Pós-evento', 'Evento:\nPúblico (presentes x esperado):\nReceita (ingresso, merch, patrocínio):\nNPS / feedback:\n\nO que funcionou:\n- \n\nO que não funcionou:\n- \n\nO que muda no próximo:\n- \n\nConteúdo captado para as redes:\n- '],
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-note-tpl]');
    if (!b) return;
    const [title, body] = NOTE_TPLS[b.dataset.noteTpl];
    const ta = $('#noteBody');
    ta.value = ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n\n' + body : body;
    if (!$('#noteTitle').value.trim()) $('#noteTitle').value = title;
    scheduleNoteSave();
    ta.focus();
  });
  $('#noteDate').addEventListener('change', scheduleNoteSave);
  window.addEventListener('pagehide', saveNoteNow);

  // diálogos
  $$('dialog').forEach((dlg) =>
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
      if (e.target.closest('[data-close]')) dlg.close();
    })
  );
  $('#taskDialog').addEventListener('close', () => (state.editingId = null));
  $('#waitDialog').addEventListener('close', () => {
    state.waitingId = null;
    renderAll();
  });

  const taskForm = $('#taskForm');
  taskForm.addEventListener('submit', submitTaskForm);
  taskForm.addEventListener('change', (e) => {
    if (e.target.name === 'status') toggleWaitingFields();
    if (e.target.matches('[data-check-index]')) state.formChecklist[Number(e.target.dataset.checkIndex)].done = e.target.checked;
  });
  taskForm.addEventListener('input', (e) => {
    if (e.target.matches('[data-check-text]')) state.formChecklist[Number(e.target.dataset.checkText)].text = e.target.value;
  });
  taskForm.addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-check-remove]');
    if (rm) {
      state.formChecklist.splice(Number(rm.dataset.checkRemove), 1);
      renderChecklistEditor();
    }
    const cr = e.target.closest('[data-comment-remove]');
    if (cr && state.editingId) await Tasks.removeComment(state.editingId, cr.dataset.commentRemove);
  });
  taskForm.taskTitle.addEventListener('input', () => ($('#titleError').hidden = true));
  $('#checklistAdd').addEventListener('click', addChecklistItem);
  $('#delegateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = Tasks.get(state.delegateId);
    const who = $('#delegateWho').value.trim();
    if (!t || !who) return $('#delegateWho').focus();
    const due = $('#delegateDue').value || null;
    const ctx = $('#delegateCtx').value.trim();
    const today = C.toDateKey(new Date());
    const follow = due ? (C.addDays(due, -1) < today ? today : C.addDays(due, -1)) : C.addDays(today, 2);
    const steps = (t.checklist || []).filter((c) => !c.done).map((c) => '• ' + c.text).join('\n');
    const first = who.split(' ')[0];
    const msg = `Fala, ${first}! Preciso da sua ajuda com uma demanda:\n\n*${t.title}*${due ? `\nPrazo: ${C.fromDateKey(due).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })}` : ''}${ctx ? `\n\nContexto: ${ctx}` : ''}${steps ? `\n\nPassos:\n${steps}` : ''}${t.link ? `\n\nLink: ${t.link}` : ''}\n\nConsegue? Se tiver alguma dúvida ou não der no prazo, me avisa hoje.`;
    window.open(waUrl(who, msg), '_blank');
    await Tasks.update(t.id, { owner: who, status: 'waiting', waitingFor: who, waitingSince: today, followUpDate: follow, dueDate: due, description: ctx || t.description, comments: (t.comments || []).concat({ id: C.uid(), text: `Delegado para ${who} no WhatsApp.`, at: new Date().toISOString() }) });
    $('#delegateDialog').close();
    toast(`Delegada para ${first}. Cobrança marcada para ${C.fromDateKey(follow).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}.`);
  });
  $('#pasteForm').addEventListener('submit', (e) => {
    e.preventDefault();
    extractFromText($('#pasteText').value, $('#pasteFrom').value.trim(), $('#pasteSubmit'));
  });
  $('#aiSteps').addEventListener('click', aiSteps);
  $('#aiHelp').addEventListener('click', aiHelp);
  $('#checklistInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addChecklistItem();
    }
  });
  const sendComment = async () => {
    const input = $('#commentInput');
    if (!input.value.trim() || !state.editingId) return;
    await Tasks.addComment(state.editingId, input.value);
    input.value = '';
    renderComments();
  };
  $('#commentAdd').addEventListener('click', sendComment);
  $('#commentInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendComment();
    }
  });
  $('#waitForm').addEventListener('submit', submitWaitForm);
  $('#reviewForm').addEventListener('submit', submitReview);
  $('#reviewList').addEventListener('change', (e) => {
    if (e.target.matches('[data-review-include]')) e.target.closest('.review-item').classList.toggle('is-off', !e.target.checked);
    updateReviewCount();
  });
  $('#pinDialogForm').addEventListener('submit', submitPinDialog);

  $$('.quick').forEach((box) =>
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-days]');
      if (!b) return;
      const input = box.closest('form')[box.dataset.target];
      input.value = b.dataset.days === '' ? '' : C.addDays(C.toDateKey(new Date()), Number(b.dataset.days));
    })
  );

  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.screen !== 'app') return;
    const typing = /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable;
    const dialogOpen = !!document.querySelector('dialog[open]');
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && $('#taskDialog').open) {
      e.preventDefault();
      taskForm.requestSubmit();
      return;
    }
    if (typing || dialogOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    const go = { a: '#/assistente', g: '#/agenda', p: '#/projetos', e: '#/espacos', t: '#/', s: '#/status' }[e.key];
    if (go) { e.preventDefault(); location.hash = go; return; }
    if (e.key === '?') {
      e.preventDefault();
      return confirmDialog({ title: 'Atalhos do teclado', message: 'N nova tarefa · / buscar · T tarefas · A assistente · G agenda · P projetos · E espaços (mapa 3D) · S status semanal · Ctrl+Enter salva a tarefa · no mapa 3D: Ctrl+Z desfaz, Delete apaga, R gira, setas movem', confirmLabel: 'Ok', danger: false });
    }
    if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      openTaskDialog();
    } else if (e.key === '/' && state.route === 'tasks') {
      e.preventDefault();
      $('#search').focus();
    } else if (e.key === '/') {
      e.preventDefault();
      openSearch();
    } else if (e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      location.hash = '#/dia/planejar';
    } else if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      location.hash = '#/assistente';
    }
  });

  // configurações
  $('#centralName').addEventListener('change', async (e) => {
    const name = e.target.value.trim().slice(0, 80);
    if (!name) return renderSettings();
    await Sync.patchCentral({ name });
    Prefs.addRecent(state.centralId, name);
    toast('Nome atualizado');
  });
  $('#newAreaInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addArea();
    }
  });
  $('#newPersonInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addPerson();
    }
  });
  $('#setEnabled').addEventListener('change', (e) => patchSettings({ notificationsEnabled: e.target.checked }));
  $('#setFrequency').addEventListener('change', (e) => patchSettings({ frequencyHours: Number(e.target.value) }));
  $('#setStart').addEventListener('change', (e) => e.target.value && patchSettings({ startTime: e.target.value }));
  $('#setEnd').addEventListener('change', (e) => e.target.value && patchSettings({ endTime: e.target.value }));
  $('#setSummary').addEventListener('change', (e) => patchSettings({ dailySummary: e.target.checked }));
  $('#setSummaryTime').addEventListener('change', (e) => e.target.value && patchSettings({ dailySummaryTime: e.target.value }));
  $('#setRadar').addEventListener('change', (e) => {
    const patch = { radarEnabled: e.target.checked };
    if (e.target.checked && !settings().context) patch.context = DEFAULT_CONTEXT;
    patchSettings(patch);
  });
  $('#setRadarFreq').addEventListener('change', (e) => patchSettings({ radarFrequencyHours: Number(e.target.value) }));
  $('#setRadarOrgs').addEventListener('change', (e) => {
    const orgs = [...new Set(e.target.value.split('\n').map((x) => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
    patchSettings({ radarOrgs: orgs });
    toast(orgs.length ? `${orgs.length} organizações no radar` : 'Usando a lista padrão de organizações');
  });
  $('#setContext').addEventListener('change', (e) => {
    patchSettings({ context: e.target.value.slice(0, 4000) });
    toast('Contexto salvo');
  });
  $('#setBills').addEventListener('change', (e) => patchSettings({ billsReminder: e.target.checked }));
  $('#setCloseDay').addEventListener('change', (e) => patchSettings({ monthCloseDay: Number(e.target.value) }));
  $('#setWeekly').addEventListener('change', (e) => patchSettings({ weeklyReview: e.target.checked }));
  $('#setDayClose').addEventListener('change', (e) => patchSettings({ dayClose: e.target.checked }));
  $('#setTimeReminder').addEventListener('change', (e) => patchSettings({ timeReminderMin: Number(e.target.value) }));
  $('#setDayCloseTime').addEventListener('change', (e) => e.target.value && patchSettings({ dayCloseTime: e.target.value }));
  document.addEventListener('change', (e) => {
    const ph = e.target.closest && e.target.closest('[data-person-phone]');
    if (!ph) return;
    const digits = ph.value.replace(/\D/g, '');
    if (digits && digits.length < 10) return toast('Número incompleto: use DDD + número.');
    Sync.patchCentral({ people: people().map((p) => (p.id === ph.dataset.personPhone ? Object.assign({}, p, { phone: digits || undefined }) : p)) }).then(() => toast(digits ? 'WhatsApp salvo' : 'WhatsApp removido'));
  });
  $('#setBriefing').addEventListener('change', (e) => patchSettings({ aiBriefing: e.target.checked }));
  $$('input[name="theme"]').forEach((r) => r.addEventListener('change', () => applyTheme(r.value)));
  $('#importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) importBackup(file);
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.installPrompt = e;
    if (state.route === 'settings') renderSettings();
  });
  window.addEventListener('hashchange', () => {
    if (state.route === 'note') saveNoteNow();
    route();
  });
  document.addEventListener('visibilitychange', () => !document.hidden && minuteTick());
}

// -----------------------------------------------------------------------------
// Inicialização
// -----------------------------------------------------------------------------
// O app se atualiza sozinho: a cada abertura (e ao voltar para ele) procura uma
// versão nova no GitHub Pages; quando encontra, recarrega na hora certa.
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    const typing = document.activeElement && /input|textarea|select/i.test(document.activeElement.tagName);
    const dialogOpen = !!document.querySelector('dialog[open]');
    if (document.hidden || (!typing && !dialogOpen)) {
      reloading = true;
      location.reload();
    } else {
      toast('Nova versão da Central disponível', { label: 'Atualizar', fn: () => location.reload() });
    }
  });
  try {
    const reg = await navigator.serviceWorker.register('service-worker.js', { scope: './', updateViaCache: 'none' });
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => !document.hidden && check());
    setInterval(check, 30 * 60000);
  } catch (err) {
    console.warn('Service worker não registrado:', err);
  }
}

function showPinScreen(message, isError) {
  showScreen('pin');
  $('#pinMessage').textContent = message || 'Digite o PIN para abrir esta central.';
  $('#pinError').hidden = !isError;
  if (isError) $('#pinError').textContent = 'PIN incorreto. Tente de novo.';
  $('#pinInput').value = '';
  setTimeout(() => $('#pinInput').focus(), 50);
  $('#pinForm').onsubmit = async (e) => {
    e.preventDefault();
    const pin = $('#pinInput').value.trim();
    if (!pin) return;
    await Local.patchDevice(state.centralId, { pin });
    openCentral(state.centralId);
  };
}

let started = false;
async function openCentral(id) {
  state.centralId = id;
  showMessage('Abrindo sua central…', '');
  try {
    await Sync.open(id);
  } catch (err) {
    if (err.status === 404) {
      Prefs.removeRecent(id);
      return showMessage(
        'Central não encontrada',
        'Confira se o link está completo. Se um novo link foi gerado, peça o link atualizado.',
        `<a class="btn btn-primary" href="${esc(baseUrl())}">Ir para a página inicial</a>`
      );
    }
    if (err.status === 401) return showPinScreen(null, err.code === 'pin_invalid');
    return showMessage(
      'Não foi possível abrir a central',
      err.message + ' Verifique a conexão e tente de novo.',
      `<button class="btn btn-primary" type="button" data-action="retry">Tentar de novo</button>`
    );
  }

  Prefs.addRecent(id, Sync.central.name);
  Prefs.setLastCentral(id);
  Local.setLastCentral(id);
  const device = await Local.loadDevice(id);
  if (!device.lastNotifiedAt) await Local.patchDevice(id, { lastNotifiedAt: new Date().toISOString() });

  showScreen('app');
  if (started) {
    renderAll();
    return consumeShare();
  }
  started = true;
  buildStaticControls();
  bindEvents();
  const helpers = {
    toast,
    confirmDialog,
    render: renderAll,
    copy: async (text, msg) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast(msg || 'Copiado');
    },
    openTaskDialog: (prefill) => openTaskDialog(null, prefill),
    openTask: (id) => openTaskDialog(id),
    extract: (text, from) => extractFromText(text, from),
    importXml: (files) => importXml(files),
  };
  initB2C(helpers);
  initRadar(helpers);
  initAssistant(helpers);
  initCrm(helpers);
  initReferences(helpers);
  initLearn(Object.assign({ ask: askAssistant }, helpers));
  initBoard(Object.assign({ ask: askAssistant }, helpers));
  initAreas(Object.assign({ ask: askAssistant }, helpers));
  initBrand(Object.assign({ ask: askAssistant }, helpers));
  initStudy(Object.assign({ ask: askAssistant }, helpers));
  initInferno(Object.assign({ ask: askAssistant }, helpers));
  initMyDay(Object.assign({ ask: askAssistant, openDetail: (id) => openDetail(id) }, helpers));
  initDetail(Object.assign({ ask: askAssistant }, helpers));
  initTriage(Object.assign({}, helpers, { openDetail }));
  initSpaces(Object.assign({}, helpers, { render: () => renderSpacesView(true), openDetail }));
  initLife(helpers);
  initExtras();
  initPlaybooks(Object.assign({ ask: askAssistant }, helpers));
  initStatus(Object.assign({ ask: askAssistant }, helpers));
  initSearch(Object.assign({}, helpers, { openDetail }));
  initKanban(helpers);
  initGrowth(Object.assign({}, helpers, { openDetail }));
  initTeamView(Object.assign({ ask: askAssistant }, helpers));
  initProjects(Object.assign({ ask: askAssistant }, helpers));
  initNfe(helpers);
  maybeShowWhatsNew(APP_VERSION);
  Sync.onChange(renderAll);
  Sync.onStatus(renderSyncStatus);
  renderSyncStatus(Sync.status, Sync.lastError);
  route();
  consumeShare();
  Sync.startPolling((err) => {
    if (err.status === 401) showPinScreen('O PIN desta central foi alterado. Digite o novo PIN.', false);
    else if (err.status === 404) showMessage('Central não encontrada', 'Este link não funciona mais. Peça o link atualizado.', `<a class="btn btn-primary" href="${esc(baseUrl())}">Ir para a página inicial</a>`);
  });
  setInterval(minuteTick, 60000);
  setTimeout(minuteTick, 3000);
  Tasks.autoPurge().catch(() => {});
  api('config')
    .then((r) => {
      state.ai = !!r.ai;
      if (state.route === 'settings') renderSettings();
    })
    .catch(() => {});

  if (sessionStorage.getItem('ct-new') === id) {
    sessionStorage.removeItem('ct-new');
    $('#newLink').value = centralUrl(id);
    $('#linkDialog').showModal();
  }
}

async function boot() {
  applyTheme(Prefs.theme());
  registerServiceWorker();
  document.addEventListener('click', (e) => {
    if (document.body.dataset.screen === 'app') return;
    const a = e.target.closest('[data-action="retry"]');
    if (a) location.reload();
    const copy = e.target.closest('[data-action="copy-link"]');
    if (copy && state.centralId) copyText(centralUrl(state.centralId));
  });
  // o diálogo de link aparece com a central aberta; o botão copiar também precisa funcionar ali
  const sharedIn = (await captureSharePost()) || captureShare(); // algo compartilhado de outro app (Android)
  const id = new URLSearchParams(location.search).get('c');
  if (!id) {
    const last = Prefs.lastCentral();
    if ((Notifier.isStandalone() || sharedIn) && last) {
      location.replace(centralUrl(last) + location.hash);
      return;
    }
    return showLanding();
  }
  if (!apiConfigured()) {
    return showMessage('Servidor não configurado', 'Edite o arquivo js/config.js com o endereço da função do Supabase (veja o README).');
  }
  return openCentral(id);
}

boot();
