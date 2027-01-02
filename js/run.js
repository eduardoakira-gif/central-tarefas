// Desafio de corrida de 04/01 a 02/02/2027: um valor por dia, marcado no registro do próprio dia.
// 0 é descanso.
const PLAN = [3, 0, 3, 0, 4, 0, 5, 3, 0, 4, 0, 4, 0, 6, 4, 0, 4, 0, 5, 0, 6, 4, 0, 5, 0, 5, 0, 7, 0, 3];
const START = '2027-01-04';
let ctx = null;

const key = (i) => {
  const d = new Date(`${START}T12:00:00`);
  d.setDate(d.getDate() + i);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dom = (i) => Number(key(i).slice(8));
const br = (i) => `${key(i).slice(8)}/${key(i).slice(5, 7)}`;
const index = (t) => Math.round((new Date(`${t}T12:00:00`) - new Date(`${START}T12:00:00`)) / 864e5);
const km = (v) => `${String(Math.round(v * 10) / 10).replace('.', ',')} km`;
const mode = () => ctx.settings().runMode || (ctx.settings().runHalf ? 'leve' : 'cheio');
// "leve": metade de tudo.
const target = (i) => (mode() === 'leve' ? PLAN[i] / 2 : PLAN[i]);
const ran = (i) => ctx.day(key(i)).run || 0;

function totals() {
  let done = 0, sum = 0, goal = 0, days = 0;
  PLAN.forEach((_, i) => { goal += target(i); if (target(i)) days++; if (ran(i)) { done++; sum += ran(i); } });
  return { done, sum, goal, days };
}

/** Totais para o placar de progresso. */
export function runTotals(c) { ctx = c; return totals(); }

/** Cartão do dia, no Hoje: aparece de 25/12 até o fim do desafio. */
export function runToday(c) {
  ctx = c;
  const t = ctx.today();
  if (t < '2026-12-25' || t > key(PLAN.length - 1)) return '';
  if (t < key(0)) {
    const n = Math.round((new Date(`${key(0)}T12:00:00`) - new Date(`${t}T12:00:00`)) / 864e5);
    return `<button type="button" class="card lf-insight lf-ppl" data-lf="tab" data-v="metasp" data-meta-go="corrida">🏃 Desafio de corrida começa em <b>${n} dia${n > 1 ? 's' : ''}</b>. Toque para ver o plano.</button>`;
  }
  const i = index(t);
  const x = totals();
  if (!target(i) && !ran(i)) return `<section class="card lf-card run-today"><h3>😌 Hoje é descanso</h3><p class="muted lf-small">Dia ${i + 1} de ${PLAN.length} · ${km(x.sum)} de ${km(x.goal)}</p></section>`;
  return `<section class="card lf-card run-today"><h3>🏃 Hoje: ${km(target(i))}</h3>
    <p class="muted lf-small">Dia ${i + 1} de ${PLAN.length} · ${km(x.sum)} de ${km(x.goal)}</p>
    <button type="button" class="btn ${ran(i) ? '' : 'btn-primary'}" data-run="${i}">${ran(i) ? '✅ Feito! Toque para desfazer' : 'Marcar como feito'}</button></section>`;
}

/** Semanas de segunda a domingo (04/01/2027 é segunda). */
function weeks(t) {
  return [[1, 7], [8, 14], [15, 21], [22, 28], [29, 30]].map(([a, b]) => {
    let goal = 0, sum = 0;
    for (let i = a - 1; i < b; i++) { goal += target(i); sum += ran(i); }
    const now = t >= key(a - 1) && t <= key(b - 1);
    return `<div class="run-week${now ? ' is-now' : ''}"><span>${br(a - 1)} a ${br(b - 1)}${now ? ' · esta semana' : ''}</span><b>${km(sum)} de ${km(goal)}${goal && sum >= goal ? ' ✅' : ''}</b></div>`;
  }).join('');
}

/** Plano completo, em Metas. */
export function runPlan(c) {
  ctx = c;
  const t = ctx.today();
  if (t > '2027-03-05') return '';
  const x = totals();
  const m = mode() === 'leve' ? 'leve' : 'cheio';
  return `<section class="card lf-card run-card">
    <h3>🏃 Desafio de corrida: ${br(0)} a ${br(PLAN.length - 1)}</h3>
    <p class="lf-small"><b>${x.done} de ${x.days}</b> dias de corrida · <b>${km(x.sum)}</b> de ${km(x.goal)}</p>
    <div class="lf-bar is-green"><i style="width:${Math.min(100, Math.round((x.sum / x.goal) * 100))}%"></i></div>
    <div class="lf-row lf-wrap">${[['cheio', 'Completo'], ['leve', 'Metade']].map(([v, n]) => `<button type="button" class="btn btn-sm ${m === v ? '' : 'btn-ghost'}" data-run-mode="${v}" aria-pressed="${m === v}">${n}</button>`).join('')}</div>
    <div class="run-grid">${PLAN.map((_, i) => `<button type="button" class="run-day${ran(i) ? ' is-done' : ''}${key(i) === t ? ' is-today' : ''}" data-run="${i}"${key(i) > t || (!target(i) && !ran(i)) ? ' disabled' : ''} aria-label="${br(i)}, ${km(target(i))}${ran(i) ? ', feito' : ''}"><small>${dom(i)}</small><b>${target(i) || !ran(i) ? (target(i) ? String(target(i)).replace('.', ',') : '😌') : String(ran(i)).replace('.', ',')}</b></button>`).join('')}</div>
    <details class="run-weeks"${t >= key(0) ? ' open' : ''}><summary>Resumo por semana</summary>${weeks(t)}</details>
    <p class="muted lf-small">Valores em km. Toque no dia para marcar. Caminhar um trecho conta.</p>
    <p class="muted lf-small">⚠️ Se você não corre com frequência, pode usar Metade. Pare se sentir dor.</p>
  </section>`;
}

document.addEventListener('click', async (e) => {
  if (!ctx || !e.target.closest) return;
  const h = e.target.closest('[data-run-mode]');
  if (h) { await ctx.saveSettings({ runMode: h.dataset.runMode }); return ctx.rerender(); }
  const b = e.target.closest('[data-run]');
  if (!b) return;
  const i = Number(b.dataset.run);
  if (key(i) > ctx.today()) return;
  const was = ran(i);
  if (!was && !target(i)) return;
  await ctx.patchDay(key(i), { run: was ? null : target(i) });
  if (!was) ctx.toast(`🏃 ${km(target(i))} em ${br(i)}. Mais um!`);
  ctx.rerender();
});
