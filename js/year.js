// Metas de 2027: sugestões para a pessoa avaliar. Só o que ela aceita é salvo.
let ctx = null;
const YEAR = 2027;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const mine = () => (Array.isArray(ctx.settings().goals2027) ? ctx.settings().goals2027 : []);
const no = () => (Array.isArray(ctx.settings().goals2027No) ? ctx.settings().goals2027No : []);
const bar = (p) => `<div class="lf-bar is-green"><i style="width:${Math.min(100, Math.max(0, Math.round(p)))}%"></i></div>`;

function suggestions() {
  const s = ctx.settings();
  const debts = Array.isArray(s.debts) ? s.debts : [];
  const owe = debts.reduce((t, d) => t + d.total, 0);
  return [
    ['debts', '💸', owe ? `Quitar ${ctx.brl(owe)} em dívidas` : 'Quitar todas as dívidas'],
    ['limit', '💳', s.limitGoal ? `Chegar a ${ctx.brl(s.limitGoal)} de limite` : 'Aumentar o limite do cartão'],
    ['reserve', '🏦', 'Começar uma reserva de emergência (1 mês de gastos), depois das dívidas caras'],
    ['budget', '🧾', 'Anotar os gastos e revisar o mês todo dia 1'],
    ['run', '🏃', 'Completar o desafio de corrida'],
    ['train', '💪', 'Treinar 3 vezes por semana'],
    ['sleep', '😴', 'Dormir 7 horas ou mais na maioria das noites'],
    ['books', '📚', 'Ler 12 livros (1 por mês)'],
    ['course', '🎓', 'Concluir um curso que ajude na carreira'],
    ['people', '❤️', 'Reservar um tempo por semana para quem é importante'],
  ];
}

/** Progresso calculado quando dá; senão, o que a pessoa marcar. */
function progress(g, s = ctx.settings()) {
  if (g.key === 'debts') {
    const d = Array.isArray(s.debts) ? s.debts : [];
    const total = d.reduce((t, x) => t + x.total, 0);
    if (total) return (d.reduce((t, x) => t + (x.pays || []).reduce((a, p) => a + p.v, 0), 0) / total) * 100;
  }
  if (g.key === 'limit' && s.limitGoal) return ((Array.isArray(s.cards) ? s.cards : []).reduce((t, c) => t + c.limit, 0) / s.limitGoal) * 100;
  if (g.key === 'reserve' && s.reserve?.goal) return ((s.reserve.deps || []).reduce((t, d) => t + d.v, 0) / s.reserve.goal) * 100;
  return null;
}

const AREAS = [['dinheiro', '💰 Dinheiro'], ['corpo', '💪 Corpo'], ['mente', '🧠 Mente'], ['carreira', '🚀 Carreira'], ['relacoes', '❤️ Relações'], ['outras', '🎯 Outras']];
const SUG_AREA = { debts: 'dinheiro', limit: 'dinheiro', reserve: 'dinheiro', budget: 'dinheiro', run: 'corpo', train: 'corpo', sleep: 'corpo', books: 'mente', course: 'carreira', people: 'relacoes' };
const areaOf = (g) => g.area || SUG_AREA[g.key] || '';
const areaOpts = () => AREAS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');

/** Área do Crescer de cada meta: a escolhida pela pessoa ou a da sugestão. */
const GROW_OF = { debts: 'patrimonio', limit: 'patrimonio', reserve: 'patrimonio', budget: 'patrimonio', run: 'fisico', train: 'fisico', sleep: 'fisico', books: 'livros', course: 'cursos', people: 'pessoal' };
const GROW_OPTS = [['patrimonio', '💰 Patrimônio'], ['pessoal', '🌱 Vida pessoal'], ['fisico', '💪 Saúde física'], ['hobbies', '🎨 Hobbies'], ['profissional', '🚀 Profissional'], ['idiomas', '🗣️ Idiomas'], ['cursos', '🎓 Cursos'], ['livros', '📚 Livros']];
const growOf = (g) => (g.grow === undefined ? GROW_OF[g.key] || '' : g.grow);
const growSelect = (g) => `<select class="input year-area" data-y-grow="${g.key}" aria-label="Área do Crescer desta meta"><option value="">Fora do Crescer</option>${GROW_OPTS.map(([k, n]) => `<option value="${k}"${growOf(g) === k ? ' selected' : ''}>No Crescer: ${n}</option>`).join('')}</select>`;

/** A meta de limite acompanha o valor atual definido em Finanças, mesmo depois de aceita. */
const textOf = (g, s = ctx.settings()) => (g.key === 'limit' && s.limitGoal ? `Chegar a ${Number(s.limitGoal).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} de limite` : g.text);

/** Metas de 2027 ligadas a uma área do Crescer, com o percentual atual. */
export function linkedGoals(s, area) {
  return (Array.isArray(s.goals2027) ? s.goals2027 : []).filter((g) => growOf(g) === area)
    .map((g) => ({ icon: g.icon, text: textOf(g, s), pct: Math.min(100, Math.round(progress(g, s) ?? g.pct)) }));
}

/** Metas separadas por área, com quantas já foram concluídas em cada uma. */
function byArea(list, card) {
  return AREAS.map(([k, n]) => {
    const l = list.filter((g) => (areaOf(g) || 'outras') === k);
    if (!l.length) return '';
    const ok = l.filter((g) => (progress(g) ?? g.pct) >= 100).length;
    return `<p class="lf-label year-group">${n} <small>${ok}/${l.length}</small></p>${l.map(card).join('')}`;
  }).join('');
}

/** Um próximo passo pequeno por meta; "Feito" limpa o campo para o seguinte. */
function stepBlock(g) {
  if (g.next) return `<div class="year-step"><span>👣 <small class="muted">Próximo passo</small> ${esc(g.next)}</span><button type="button" class="btn btn-sm" data-y="did:${g.key}">Feito</button></div>`;
  return `<details class="year-step-new"><summary>${g.steps ? `👣 ${g.steps} passo${g.steps > 1 ? 's' : ''} dado${g.steps > 1 ? 's' : ''} · definir o próximo` : '👣 Definir o próximo passo'}</summary><form class="lf-row" data-y-step="${g.key}"><input class="input" name="t" placeholder="algo que dá para fazer esta semana" maxlength="90" required autocomplete="off" autocapitalize="sentences"><button class="btn btn-sm" type="submit">Salvar</button></form></details>`;
}

/** Plano se-então (intenção de implementação): decidir antes o que fazer quando o obstáculo aparecer. */
function ifBlock(g) {
  if (g.if && g.then) return `<p class="lf-small year-if">🧭 <b>Se</b> ${esc(g.if)}, <b>então</b> ${esc(g.then)} <button type="button" class="icon-btn" data-y="noif:${g.key}" aria-label="Apagar plano">×</button></p>`;
  return `<details class="year-step-new year-if-new"><summary>🧭 Plano para o dia difícil</summary><form class="year-if-form" data-y-if="${g.key}"><input class="input" name="i" placeholder="Se… (ex.: chegar cansado)" maxlength="80" required autocomplete="off"><input class="input" name="t" placeholder="então vou… (ex.: fazer só 10 minutos)" maxlength="80" required autocomplete="off"><button class="btn btn-sm" type="submit">Salvar plano</button></form></details>`;
}

/** Depois de 3 metas escolhidas, as sugestões ficam recolhidas para não poluir. */
function sugBlock(n, open) {
  if (!open.length) return '';
  const rows = open.map(([k, i, t]) => `<div class="year-sug"><span>${i} ${esc(t)}</span><button type="button" class="btn btn-sm" data-y="add:${k}">Quero</button><button type="button" class="icon-btn" data-y="no:${k}" aria-label="Dispensar">×</button></div>`).join('');
  return n >= 3 ? `<details class="year-more"><summary>Ver ${open.length} sugestões</summary>${rows}</details>` : `<p class="lf-label">Sugestões para você avaliar</p>${rows}`;
}

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthName = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });

/** Nos 7 primeiros dias do mês (a partir de fevereiro de 2027), se ainda não revisou. */
export function reviewDue(c) {
  ctx = c;
  const ym = thisMonth();
  return mine().length > 0 && ym >= `${YEAR}-02` && new Date().getDate() <= 7 && ctx.settings().goalsReview !== ym;
}

/** Revisão mensal: olhar cada meta, anotar o que muda e guardar o histórico. */
function reviewBlock(goals) {
  if (!goals.length) return '';
  const due = reviewDue(ctx);
  const notes = ctx.settings().goalsNotes || {};
  const past = Object.keys(notes).sort().reverse().slice(0, 6);
  const rows = goals.map((g) => `<p class="lf-small year-rev-row"><span>${g.icon} ${esc(textOf(g))}</span><b>${Math.min(100, Math.round(progress(g) ?? g.pct))}%</b></p>`).join('');
  return `<details class="year-review"${due ? ' open' : ''}><summary>🔍 ${due ? `Hora da revisão de ${monthName(thisMonth())}` : 'Revisão do mês'}</summary>${rows}
    <form class="year-if-form" data-y-review><textarea class="input" name="n" rows="3" maxlength="300" placeholder="O que funcionou? O que você vai mudar?" required>${esc(notes[thisMonth()] || '')}</textarea><button class="btn btn-sm btn-primary" type="submit">Salvar revisão</button></form>
    ${past.map((m) => `<p class="lf-small muted"><b>${monthName(m)} de ${m.slice(0, 4)}:</b> ${esc(notes[m])}</p>`).join('')}</details>`;
}

export function yearCard(c) {
  ctx = c;
  const goals = mine();
  const open = suggestions().filter(([k]) => !goals.some((g) => g.key === k) && !no().includes(k));
  const done = goals.filter((g) => (progress(g) ?? g.pct) >= 100).length;
  return `<section class="card lf-card year-card">
    <h3>🌟 Minhas metas de ${YEAR}</h3>
    ${goals.length ? `<p class="lf-small"><b>${done} de ${goals.length}</b> concluídas</p>` : ''}
    ${byArea(goals.slice().sort((a, b) => Number((progress(a) ?? a.pct) >= 100) - Number((progress(b) ?? b.pct) >= 100)), (g) => { const auto = progress(g); const p = Math.min(100, Math.round(auto ?? g.pct)); return `<div class="debt-item"><div class="debt-head"><b>${g.icon} ${esc(textOf(g))}</b><span>${p}%</span></div>${bar(p)}
      ${p < 100 ? stepBlock(g) + ifBlock(g) : ''}
      <div class="debt-links">${auto == null ? `<button type="button" data-y="up:${g.key}">${p >= 100 ? 'Zerar' : '+10%'}</button>` : '<span class="muted lf-small">atualiza sozinha</span>'}${areaOf(g) ? '' : `<select class="input year-area" data-y-area="${g.key}" aria-label="Área desta meta"><option value="">Escolher área</option>${areaOpts()}</select>`}<button type="button" data-y="del:${g.key}">Remover</button></div>${growSelect(g)}</div>`; })}
    ${reviewBlock(goals)}
    ${sugBlock(goals.length, open)}
    <form class="lf-row" data-y-form><input class="input" name="t" placeholder="Outra meta para ${YEAR}" maxlength="90" required autocomplete="off" autocapitalize="sentences"><select class="input year-area" name="a" aria-label="Área da nova meta"><option value="">Área</option>${areaOpts()}</select><button class="btn btn-sm" type="submit">+ Meta</button></form>
    ${no().length ? '<div class="debt-links"><button type="button" data-y="back:">Trazer as dispensadas de volta</button></div>' : ''}
  </section>`;
}

async function save(patch) {
  await ctx.saveSettings(patch);
  document.activeElement?.blur();
  ctx.rerender();
}

document.addEventListener('submit', (e) => {
  if (!ctx || !e.target.matches?.('[data-y-form],[data-y-step],[data-y-if],[data-y-review]')) return;
  e.preventDefault();
  if (e.target.matches('[data-y-review]')) {
    const n = e.target.elements.n.value.trim().slice(0, 300);
    if (!n) return;
    const ym = thisMonth();
    return void save({ goalsReview: ym, goalsNotes: { ...(ctx.settings().goalsNotes || {}), [ym]: n } }).then(() => ctx.toast?.('🔍 Revisão salva'));
  }
  const plan = e.target.dataset.yIf;
  if (plan) {
    const { i, t } = e.target.elements;
    const cond = i.value.trim().replace(/^se\s+/i, '').slice(0, 80);
    const act = t.value.trim().replace(/^ent[aã]o\s+/i, '').slice(0, 80);
    return void (cond && act && save({ goals2027: mine().map((g) => (g.key === plan ? { ...g, if: cond, then: act } : g)) }));
  }
  const key = e.target.dataset.yStep;
  if (key) {
    const next = e.target.elements.t.value.trim().slice(0, 90);
    return void (next && save({ goals2027: mine().map((g) => (g.key === key ? { ...g, next } : g)) }));
  }
  const text = e.target.elements.t.value.trim().slice(0, 90);
  if (text) save({ goals2027: mine().concat({ key: `my${Date.now().toString(36)}`, icon: '🎯', text, pct: 0, area: e.target.elements.a.value }) });
});

document.addEventListener('change', (e) => {
  const gk = ctx && e.target.dataset?.yGrow;
  if (gk) return void save({ goals2027: mine().map((g) => (g.key === gk ? { ...g, grow: e.target.value } : g)) });
  const key = ctx && e.target.dataset?.yArea;
  if (key && e.target.value) save({ goals2027: mine().map((g) => (g.key === key ? { ...g, area: e.target.value } : g)) });
});

document.addEventListener('click', async (e) => {
  const b = ctx && e.target.closest && e.target.closest('[data-y]');
  if (!b) return;
  const [a, k] = b.dataset.y.split(':');
  if (a === 'back') return save({ goals2027No: [] });
  if (a === 'no') return save({ goals2027No: no().concat(k) });
  if (a === 'add') {
    const sug = suggestions().find((x) => x[0] === k);
    return sug && save({ goals2027: mine().concat({ key: k, icon: sug[1], text: sug[2], pct: 0 }) });
  }
  if (a === 'did') {
    await save({ goals2027: mine().map((g) => (g.key === k ? { ...g, next: '', steps: (g.steps || 0) + 1 } : g)) });
    return ctx.toast?.('👣 Passo dado. Qual é o próximo?');
  }
  if (a === 'noif') return save({ goals2027: mine().map((g) => (g.key === k ? { ...g, if: '', then: '' } : g)) });
  if (a === 'up') {
    const g = mine().find((x) => x.key === k);
    if (g && g.pct < 100 && g.pct + 10 >= 100) { ctx.toast?.(`🎉 Meta de ${YEAR} concluída: ${textOf(g)}`); ctx.celebrate?.(); }
  }
  if (a === 'up') return save({ goals2027: mine().map((g) => (g.key === k ? { ...g, pct: g.pct >= 100 ? 0 : g.pct + 10 } : g)) });
  if (await ctx.confirm({ title: 'Remover esta meta?', message: 'O progresso dela sai da lista.', confirmLabel: 'Remover' })) await save({ goals2027: mine().filter((g) => g.key !== k) });
});
