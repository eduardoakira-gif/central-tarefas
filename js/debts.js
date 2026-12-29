// Dívidas e limite de crédito. Os valores ficam nos dados da pessoa (settings), nunca no código.
let ctx = null;

const list = (k) => (Array.isArray(ctx.settings()[k]) ? ctx.settings()[k] : []);
const uid = () => Math.random().toString(36).slice(2, 10);
const money = (v) => {
  let s = String(v || '').replace(/[^\d,.]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const paid = (d) => (d.pays || []).reduce((t, p) => t + p.v, 0);
const left = (d) => Math.max(0, Math.round((d.total - paid(d)) * 100) / 100);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const bar = (p) => `<div class="lf-bar is-green"><i style="width:${Math.min(100, Math.max(0, Math.round(p)))}%"></i></div>`;
const monthName = (n) => { const [y, m] = ctx.today().split('-').map(Number); return new Date(y, m - 1 + n, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); };

/** "divida; Nome; 5000", "cartao; Banco; 6000", "meta; 20000" — uma por linha. */
function parse(text) {
  const out = { debts: [], cards: [], goal: 0 };
  for (const line of String(text).split('\n')) {
    const [kind, a, b] = line.split(';').map((x) => (x || '').trim());
    const k = kind.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
    if (k === 'divida' && a && money(b)) out.debts.push({ name: a.slice(0, 30), total: money(b) });
    else if (k === 'cartao' && a && money(b)) out.cards.push({ name: a.slice(0, 30), limit: money(b) });
    else if (k === 'meta' && money(a)) out.goal = money(a);
  }
  return out;
}

/** As quitadas ficam recolhidas no fim, para a lista mostrar só o que falta. */
function debtRows(debts) {
  const row = (d) => `<div class="debt-item"><div class="debt-head"><b>${esc(d.name)}${d.rate ? ` <small class="muted">${String(d.rate).replace('.', ',')}% ao mês</small>` : ''}</b><span>${left(d) ? `falta ${ctx.brl(left(d))}` : '✅ quitada'}</span></div>${bar((paid(d) / d.total) * 100)}
      ${left(d) ? `<form class="lf-row" data-debt-pay="${d.id}"><input class="input lf-in-num" name="v" inputmode="decimal" placeholder="valor pago" autocomplete="off"><button class="btn btn-sm" type="submit">Paguei</button></form>` : ''}
      <div class="debt-links">${(d.pays || []).length ? `<button type="button" data-debt-undo="${d.id}">Desfazer último</button>` : ''}<button type="button" data-debt-del="debts:${d.id}">Remover</button></div>
      <details class="debt-fix"><summary>Atualizar valor (juros ou acordo)</summary><form class="lf-row" data-debt-fix="${d.id}"><input class="input lf-in-num" name="v" inputmode="decimal" placeholder="falta hoje" required autocomplete="off"><button class="btn btn-sm" type="submit">Salvar</button></form></details>
      <label class="lf-goal debt-rate"><span>Juros ao mês (%)</span><input class="input lf-in-num" inputmode="decimal" data-debt-rate="${d.id}" value="${d.rate ? String(d.rate).replace('.', ',') : ''}" placeholder="?"></label></div>`;
  const open = debts.filter((d) => left(d) > 0);
  const done = debts.filter((d) => !left(d));
  return `${open.map(row).join('')}${done.length ? `<details class="debt-done"><summary>✅ ${done.length} quitada${done.length > 1 ? 's' : ''}</summary>${done.map(row).join('')}</details>` : ''}`;
}

/** Meses até zerar pagando um valor fixo por mês, na ordem dada, com juros mensais. 0 = não zera. */
export function simulate(debts, month) {
  const open = debts.map((d) => ({ v: left(d), r: (d.rate || 0) / 100 })).filter((d) => d.v > 0);
  let interest = 0;
  for (let n = 1; n <= 600 && month > 0; n++) {
    let cash = month;
    for (const d of open) { const j = d.v * d.r; d.v += j; interest += j; }
    for (const d of open) { const p = Math.min(cash, d.v); d.v -= p; cash -= p; }
    if (open.every((d) => d.v < 0.005)) return { n, interest: Math.round(interest * 100) / 100 };
  }
  return { n: 0, interest: 0 };
}

function forecast(debts, month, owe) {
  if (!owe) return '';
  if (!month) return `<p class="muted lf-small">Para zerar em 12 meses: ${ctx.brl(owe / 12)} por mês. Em 24: ${ctx.brl(owe / 24)}. Sem contar juros.</p>`;
  const rated = debts.some((d) => left(d) && d.rate);
  const base = simulate(debts, month);
  if (!base.n) return '<p class="lf-small lf-warn">⚠️ Com esse valor por mês a dívida não zera: os juros crescem mais rápido. Vale renegociar ou pagar mais.</p>';
  const extra = ctx.settings().debtExtra || 0;
  const more = extra ? simulate(debts, month + extra) : null;
  const when = (x) => `<b>${x.n} ${x.n > 1 ? 'meses' : 'mês'}</b> (${monthName(x.n - 1)})`;
  return `<p class="lf-small debt-forecast">Você zera em ${when(base)}${rated ? `, pagando cerca de ${ctx.brl(base.interest)} de juros` : ', sem contar juros'}.</p>
    <label class="lf-goal"><span>E se eu pagar a mais por mês?</span><input class="input lf-in-num" inputmode="decimal" data-debt-extra value="${extra ? String(extra).replace('.', ',') : ''}" placeholder="ex.: 200"></label>
    ${more?.n ? `<p class="lf-small debt-extra-result">Com ${ctx.brl(extra)} a mais: ${when(more)}${base.n > more.n ? `, ${base.n - more.n} ${base.n - more.n > 1 ? 'meses' : 'mês'} antes` : ''}${rated && base.interest > more.interest ? ` e ${ctx.brl(base.interest - more.interest)} a menos de juros` : ''}.</p>` : ''}`;
}

function debtsCard() {
  const aval = ctx.settings().debtOrder === 'aval';
  const debts = list('debts').slice().sort((a, b) => (aval ? (b.rate || 0) - (a.rate || 0) || left(a) - left(b) : left(a) - left(b)));
  const total = debts.reduce((t, d) => t + d.total, 0);
  const owe = debts.reduce((t, d) => t + left(d), 0);
  const month = ctx.settings().debtMonth || 0;
  const next = debts.find((d) => left(d) > 0);
  const ym = ctx.today().slice(0, 7);
  const thisMonth = debts.reduce((t, d) => t + (d.pays || []).filter((p) => p.d.startsWith(ym)).reduce((a, p) => a + p.v, 0), 0);
  return `<section class="card lf-card debt-card">
    <h3>💸 Quitar dívidas</h3>
    ${debts.length ? `<p class="lf-small">Falta <b>${ctx.brl(owe)}</b> de ${ctx.brl(total)} · <b>${Math.round(((total - owe) / total) * 100)}%</b> quitado</p>${bar(((total - owe) / total) * 100)}
    ${debtRows(debts)}
    <p class="lf-small debt-month">Este mês você pagou <b>${ctx.brl(thisMonth)}</b>${month ? ` de ${ctx.brl(month)}${thisMonth >= month ? ' ✅' : ` · faltam ${ctx.brl(month - thisMonth)}`}` : ''}</p>${month ? bar((thisMonth / month) * 100) : ''}
    <label class="lf-goal"><span>Dia em que costumo pagar</span><input class="input lf-in-num" inputmode="numeric" data-debt-day value="${ctx.settings().debtDay || ''}" placeholder="ex.: 5"></label>
    <label class="lf-goal"><span>Quanto consigo pagar por mês</span><input class="input lf-in-num" inputmode="decimal" data-debt-month value="${month ? String(month).replace('.', ',') : ''}" placeholder="0"></label>
    ${forecast(debts, month, owe)}
    <label class="lf-small debt-astx"><input type="checkbox" data-debt-astx${ctx.settings().debtAsTx ? ' checked' : ''}> Lançar cada pagamento também nos gastos do mês</label>
    ${next ? `<div class="lf-row lf-wrap">${[['snow', 'Bola de neve'], ['aval', 'Maiores juros']].map(([v, n]) => `<button type="button" class="btn btn-sm ${(aval ? 'aval' : 'snow') === v ? '' : 'btn-ghost'}" data-debt-order="${v}" aria-pressed="${(aval ? 'aval' : 'snow') === v}">${n}</button>`).join('')}</div>
    <p class="muted lf-small">Comece por <b>${esc(next.name)}</b>: ${aval ? 'é a de maiores juros; costuma sair mais barato no total.' : 'é a menor; quitar rápido ajuda a manter o ritmo.'}${aval && debts.some((d) => left(d) && !d.rate) ? ' Preencha os juros de todas para a ordem ficar certa.' : ''}</p>` : ''}` : '<p class="muted lf-small">Nenhuma dívida cadastrada.</p>'}
    <form class="lf-row lf-wrap" data-debt-add="debts"><input class="input" name="name" placeholder="Para quem devo" required autocomplete="off"><input class="input lf-in-num" name="v" inputmode="decimal" placeholder="valor" required><button class="btn btn-sm" type="submit">+ Dívida</button></form>
  </section>`;
}

/** Mudanças de limite ao longo do tempo, com o quanto subiu no total. */
function limitHistory() {
  const log = list('limitLog');
  if (!log.length) return '';
  const day = (d) => d.split('-').reverse().join('/');
  const net = Math.round(log.reduce((t, x) => t + x.to - x.from, 0) * 100) / 100;
  return `<details class="limit-log"><summary>📈 Histórico de limite${net > 0 ? ` · +${ctx.brl(net)} desde ${day(log[0].d)}` : ''}</summary>${log.slice(-8).reverse().map((x) => `<p class="lf-small">${day(x.d)} · <b>${esc(x.name)}</b>: ${ctx.brl(x.from)} → ${ctx.brl(x.to)}</p>`).join('')}<div class="debt-links"><button type="button" data-limit-undo>Apagar o último registro</button></div></details>`;
}
document.addEventListener('click', (e) => {
  if (ctx && e.target.closest?.('[data-limit-undo]')) save({ limitLog: list('limitLog').slice(0, -1) });
});

function limitCard() {
  const cards = list('cards');
  const sum = cards.reduce((t, c) => t + c.limit, 0);
  const goal = ctx.settings().limitGoal || 0;
  return `<section class="card lf-card limit-card">
    <h3>💳 Meta de limite</h3>
    ${goal ? `<p class="lf-small"><b>${ctx.brl(sum)}</b> de ${ctx.brl(goal)}${sum >= goal ? ' · ✅ meta batida' : ` · faltam ${ctx.brl(goal - sum)}`}</p>${bar((sum / goal) * 100)}` : `<p class="lf-small">Limite somado: <b>${ctx.brl(sum)}</b></p>`}
    ${cards.map((c) => `<div class="debt-head debt-item"><b>${esc(c.name)}</b><span><input class="input lf-in-num" inputmode="decimal" data-card-limit="${c.id}" value="${String(c.limit).replace('.', ',')}" aria-label="Limite ${esc(c.name)}"><button type="button" class="icon-btn" data-debt-del="cards:${c.id}" aria-label="Remover cartão">×</button></span></div>`).join('')}
    <form class="lf-row lf-wrap" data-debt-add="cards"><input class="input" name="name" placeholder="Banco do cartão" required autocomplete="off"><input class="input lf-in-num" name="v" inputmode="decimal" placeholder="limite" required><button class="btn btn-sm" type="submit">+ Cartão</button></form>
    <label class="lf-goal"><span>Meta de limite total</span><input class="input lf-in-num" inputmode="decimal" data-limit-goal value="${goal ? String(goal).replace('.', ',') : ''}" placeholder="0"></label>
    ${limitHistory()}
    <p class="muted lf-small">Costuma ajudar no aumento: pagar a fatura inteira e em dia, não usar o limite todo e manter a renda atualizada no banco. A decisão é do banco.</p>
  </section>`;
}

export function debtsSection(c) {
  ctx = c;
  const empty = !list('debts').length && !list('cards').length;
  return `${debtsCard()}${limitCard()}<details class="card lf-card debt-import"${empty ? ' open' : ''}><summary>📋 Colar lista pronta</summary>
    <form data-debt-import><textarea class="input" name="t" rows="6" placeholder="divida; Nome; 1000&#10;cartao; Banco; 500&#10;meta; 5000"></textarea><button class="btn btn-sm btn-primary" type="submit">Cadastrar tudo</button></form></details>`;
}

/** Lembrete no Hoje: do dia escolhido em diante, enquanto o mês não estiver pago. */
export function debtToday(c) {
  ctx = c;
  const s = ctx.settings();
  const debts = list('debts');
  const t = ctx.today();
  if (!s.debtDay || !s.debtMonth || Number(t.slice(8)) < s.debtDay) return '';
  const owe = debts.reduce((a, d) => a + left(d), 0);
  const thisMonth = debts.reduce((a, d) => a + (d.pays || []).filter((p) => p.d.startsWith(t.slice(0, 7))).reduce((x, p) => x + p.v, 0), 0);
  const rest = Math.min(owe, s.debtMonth - thisMonth);
  if (rest <= 0) return '';
  return `<button type="button" class="card lf-insight lf-ppl debt-today" data-lf="tab" data-v="financas" data-fin-go="dividas">💸 Falta pagar <b>${ctx.brl(rest)}</b> das dívidas este mês →</button>`;
}

/** Dívidas no planejamento de um mês (AAAA-MM): previsto e já pago. null = sem dívidas. */
export function debtsForMonth(c, ym) {
  ctx = c;
  const debts = list('debts');
  const owe = debts.reduce((t, d) => t + left(d), 0);
  const paid = debts.reduce((t, d) => t + (d.pays || []).filter((p) => p.d.startsWith(ym)).reduce((x, p) => x + p.v, 0), 0);
  const now = ctx.today().slice(0, 7);
  if (!paid && (!owe || ym < now)) return null;
  const month = ctx.settings().debtMonth || 0;
  const plan = ym < now ? paid : Math.max(paid, Math.min(month, owe + paid));
  return { plan, paid, unset: !month && ym >= now && owe > 0 };
}

/** Reserva de emergência por depósitos, para quem não acompanha saldo em Patrimônio. */
export function reserveCard(c, hasRunway) {
  ctx = c;
  const r = ctx.settings().reserve || {};
  const deps = r.deps || [];
  if (hasRunway && !r.goal && !deps.length) return '';
  const saved = Math.round(deps.reduce((t, d) => t + d.v, 0) * 100) / 100;
  const body = `<p class="muted lf-small">Dinheiro separado só para imprevistos. Comece com 1 mês de gastos; o ideal é de 3 a 6.</p>
    ${r.goal ? `<p class="lf-small reserve-status"><b>${ctx.brl(saved)}</b> de ${ctx.brl(r.goal)}${saved >= r.goal ? ' · meta batida 🎉' : ` · faltam ${ctx.brl(r.goal - saved)}`}</p>${bar((saved / r.goal) * 100)}` : saved ? `<p class="lf-small reserve-status">Guardado: <b>${ctx.brl(saved)}</b></p>` : ''}
    <label class="lf-goal"><span>Minha meta</span><input class="input lf-in-num" inputmode="decimal" data-reserve-goal value="${r.goal ? String(r.goal).replace('.', ',') : ''}" placeholder="ex.: 3000"></label>
    <form class="lf-row" data-reserve-add><input class="input lf-in-num" name="v" inputmode="decimal" placeholder="valor guardado" autocomplete="off"><button class="btn btn-sm" type="submit">Guardei</button></form>
    ${deps.length ? '<div class="debt-links"><button type="button" data-reserve-undo>Desfazer o último</button></div>' : ''}`;
  return r.goal || saved
    ? `<section class="card lf-card reserve-card"><h3>🛟 Reserva de emergência</h3>${body}</section>`
    : `<details class="card lf-card reserve-card"><summary>🛟 Começar uma reserva de emergência</summary>${body}</details>`;
}

document.addEventListener('submit', (e) => {
  if (!ctx || !e.target.matches?.('[data-reserve-add]')) return;
  e.preventDefault();
  const v = money(e.target.elements.v.value);
  if (!v) return;
  const r = ctx.settings().reserve || {};
  const had = (r.deps || []).reduce((t, d) => t + d.v, 0);
  if (r.goal && had < r.goal && had + v >= r.goal) { ctx.toast('🎉 Reserva completa! Você conseguiu.'); ctx.celebrate?.(); }
  else ctx.toast(`🛟 ${ctx.brl(v)} guardados`);
  save({ reserve: { ...r, deps: (r.deps || []).concat({ d: ctx.today(), v }) } });
});
document.addEventListener('change', (e) => {
  if (!ctx || !e.target.matches?.('[data-reserve-goal]')) return;
  save({ reserve: { ...(ctx.settings().reserve || {}), goal: money(e.target.value) } });
});
document.addEventListener('click', (e) => {
  if (!ctx || !e.target.closest?.('[data-reserve-undo]')) return;
  const r = ctx.settings().reserve || {};
  save({ reserve: { ...r, deps: (r.deps || []).slice(0, -1) } });
});

/** Resumo para a aba Metas. */
export function debtsSummary(c) {
  ctx = c;
  const debts = list('debts');
  const goal = ctx.settings().limitGoal || 0;
  if (!debts.length && !goal) return `<button type="button" class="card lf-cta" data-lf="tab" data-v="financas" data-fin-go="dividas">💸 Cadastrar dívidas e meta de limite →</button>`;
  const owe = debts.reduce((t, d) => t + left(d), 0);
  const sum = list('cards').reduce((t, x) => t + x.limit, 0);
  return `<button type="button" class="card lf-cta debt-summary" data-lf="tab" data-v="financas" data-fin-go="dividas">${debts.length ? `💸 Dívidas: falta ${ctx.brl(owe)}` : ''}${debts.length && goal ? '<br>' : ''}${goal ? `💳 Limite: ${ctx.brl(sum)} de ${ctx.brl(goal)}` : ''} →</button>`;
}

async function save(patch) {
  await ctx.saveSettings(patch);
  document.activeElement?.blur();
  ctx.rerender();
}

document.addEventListener('submit', (e) => {
  const f = e.target;
  if (!ctx || !f.matches?.('[data-debt-pay],[data-debt-add],[data-debt-import],[data-debt-fix]')) return;
  e.preventDefault();
  if (f.dataset.debtPay) {
    const v = money(f.elements.v.value);
    if (!v) return;
    const debt = list('debts').find((d) => d.id === f.dataset.debtPay);
    if (!debt || !left(debt)) return;
    const pay = { d: ctx.today(), v: Math.min(v, left(debt)) };
    if (pay.v >= left(debt)) { ctx.toast(`🎉 ${debt.name} quitada!`); ctx.celebrate?.(); }
    else ctx.toast(`💪 ${ctx.brl(pay.v)} a menos`);
    if (ctx.settings().debtAsTx) {
      pay.tx = `tx-debt-${uid()}`;
      ctx.addTx({ id: pay.tx, type: 'tx', date: pay.d, kind: 'out', amount: pay.v, cat: 'Contas', desc: `Dívida: ${debt.name}`, debtId: debt.id });
    }
    return void save({ debts: list('debts').map((d) => (d.id === debt.id ? { ...d, pays: (d.pays || []).concat(pay) } : d)) });
  }
  if (f.dataset.debtFix) {
    const v = money(f.elements.v.value);
    if (!v) return;
    ctx.toast('Valor atualizado');
    return void save({ debts: list('debts').map((d) => (d.id === f.dataset.debtFix ? { ...d, total: Math.round((paid(d) + v) * 100) / 100 } : d)) });
  }
  if (f.dataset.debtAdd) {
    const k = f.dataset.debtAdd;
    const name = f.elements.name.value.trim().slice(0, 30);
    const v = money(f.elements.v.value);
    if (!name || !v) return;
    return void save({ [k]: list(k).concat({ id: uid(), name, [k === 'debts' ? 'total' : 'limit']: v }) });
  }
  const p = parse(f.elements.t.value);
  if (!p.debts.length && !p.cards.length && !p.goal) return void ctx.toast('Nada reconhecido. Use: divida; Nome; 1000');
  const merge = (k, items) => list(k).concat(items.filter((n) => !list(k).some((o) => o.name.toLowerCase() === n.name.toLowerCase())).map((n) => ({ id: uid(), ...n })));
  ctx.toast('Cadastrado ✅');
  save({ debts: merge('debts', p.debts), cards: merge('cards', p.cards), ...(p.goal ? { limitGoal: p.goal } : {}) });
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (!ctx || !t.matches?.('[data-debt-month],[data-debt-day],[data-debt-rate],[data-debt-extra],[data-debt-astx],[data-limit-goal],[data-card-limit]')) return;
  if (t.hasAttribute('data-debt-month')) return void save({ debtMonth: money(t.value) });
  if (t.hasAttribute('data-debt-rate')) return void save({ debts: list('debts').map((d) => (d.id === t.dataset.debtRate ? { ...d, rate: Math.min(100, money(t.value)) } : d)) });
  if (t.hasAttribute('data-debt-astx')) return void save({ debtAsTx: t.checked });
  if (t.hasAttribute('data-debt-extra')) return void save({ debtExtra: money(t.value) });
  if (t.hasAttribute('data-debt-day')) return void save({ debtDay: Math.min(28, Math.max(0, parseInt(t.value, 10) || 0)) });
  if (t.hasAttribute('data-limit-goal')) return void save({ limitGoal: money(t.value) });
  const card = list('cards').find((c) => c.id === t.dataset.cardLimit);
  const to = money(t.value);
  if (!card || card.limit === to) return;
  const goal = ctx.settings().limitGoal || 0;
  const before = list('cards').reduce((s, c) => s + c.limit, 0);
  if (goal && before < goal && before - card.limit + to >= goal) { ctx.toast('🎉 Meta de limite batida!'); ctx.celebrate?.(); }
  else if (to > card.limit) ctx.toast(`🎉 ${ctx.brl(to - card.limit)} a mais de limite`);
  save({ cards: list('cards').map((c) => (c.id === card.id ? { ...c, limit: to } : c)), limitLog: list('limitLog').concat({ d: ctx.today(), name: card.name, from: card.limit, to }).slice(-50) });
});

document.addEventListener('click', async (e) => {
  if (!ctx || !e.target.closest) return;
  const o = e.target.closest('[data-debt-order]');
  if (o) return save({ debtOrder: o.dataset.debtOrder });
  const u = e.target.closest('[data-debt-undo]');
  if (u) {
    const last = (list('debts').find((d) => d.id === u.dataset.debtUndo)?.pays || []).slice(-1)[0];
    if (last?.tx) await ctx.delTx(last.tx);
    return save({ debts: list('debts').map((d) => (d.id === u.dataset.debtUndo ? { ...d, pays: (d.pays || []).slice(0, -1) } : d)) });
  }
  const x = e.target.closest('[data-debt-del]');
  if (!x) return;
  const [k, id] = x.dataset.debtDel.split(':');
  const it = list(k).find((i) => i.id === id);
  if (it && (await ctx.confirm({ title: `Remover ${it.name}?`, message: 'Sai da lista junto com o que foi registrado nele.', confirmLabel: 'Remover' }))) await save({ [k]: list(k).filter((i) => i.id !== id) });
});
