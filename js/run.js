// Desafio de corrida de janeiro/2027: um valor por dia, marcado no registro do próprio dia.
const PLAN = [3, 5, 2, 6, 1, 4, 7, 2, 8, 3, 5, 1, 6, 4, 3, 9, 2, 7, 1, 5, 4, 3, 10, 2, 6, 1, 8, 4, 3, 12, 1];
const MONTH = '2027-01';
let ctx = null;

const key = (i) => `${MONTH}-${String(i + 1).padStart(2, '0')}`;
const km = (v) => `${String(Math.round(v * 10) / 10).replace('.', ',')} km`;
const mode = () => ctx.settings().runMode || (ctx.settings().runHalf ? 'leve' : 'cheio');
// "descanso": os dias de 1 ou 2 km viram folga. "leve": metade de tudo.
const target = (i) => (mode() === 'leve' ? PLAN[i] / 2 : mode() === 'folga' && PLAN[i] <= 2 ? 0 : PLAN[i]);
const ran = (i) => ctx.day(key(i)).run || 0;

function totals() {
  let done = 0, sum = 0, goal = 0, days = 0;
  PLAN.forEach((_, i) => { goal += target(i); if (target(i)) days++; if (ran(i)) { done++; sum += ran(i); } });
  return { done, sum, goal, days };
}

/** Totais para o placar de progresso. */
export function runTotals(c) { ctx = c; return totals(); }

/** Cartão do dia, no Hoje: aparece de 25/12 a 31/01. */
export function runToday(c) {
  ctx = c;
  const t = ctx.today();
  if (t < '2026-12-25' || t > '2027-01-31') return '';
  if (t < key(0)) {
    const n = Math.round((new Date(`${key(0)}T12:00:00`) - new Date(`${t}T12:00:00`)) / 864e5);
    return `<button type="button" class="card lf-insight lf-ppl" data-lf="tab" data-v="metasp" data-meta-go="corrida">🏃 Desafio de corrida começa em <b>${n} dia${n > 1 ? 's' : ''}</b>. Toque para ver o plano.</button>`;
  }
  const i = Number(t.slice(8)) - 1;
  const x = totals();
  if (!target(i) && !ran(i)) return `<section class="card lf-card run-today"><h3>😌 Hoje é descanso</h3><p class="muted lf-small">Dia ${i + 1} de 31 · ${km(x.sum)} de ${km(x.goal)}</p></section>`;
  return `<section class="card lf-card run-today"><h3>🏃 Hoje: ${km(target(i))}</h3>
    <p class="muted lf-small">Dia ${i + 1} de 31 · ${km(x.sum)} de ${km(x.goal)}</p>
    <button type="button" class="btn ${ran(i) ? '' : 'btn-primary'}" data-run="${i}">${ran(i) ? '✅ Feito! Toque para desfazer' : 'Marcar como feito'}</button></section>`;
}

/** Semanas de segunda a domingo (janeiro de 2027 começa numa sexta). */
function weeks(t) {
  return [[1, 3], [4, 10], [11, 17], [18, 24], [25, 31]].map(([a, b]) => {
    let goal = 0, sum = 0;
    for (let i = a - 1; i < b; i++) { goal += target(i); sum += ran(i); }
    const now = t >= key(a - 1) && t <= key(b - 1);
    return `<div class="run-week${now ? ' is-now' : ''}"><span>${a} a ${b}${now ? ' · esta semana' : ''}</span><b>${km(sum)} de ${km(goal)}${goal && sum >= goal ? ' ✅' : ''}</b></div>`;
  }).join('');
}

/** Plano completo, em Metas. */
export function runPlan(c) {
  ctx = c;
  const t = ctx.today();
  if (t > '2027-02-28') return '';
  const x = totals();
  const m = mode();
  return `<section class="card lf-card run-card">
    <h3>🏃 Desafio de corrida: janeiro 2027</h3>
    <p class="lf-small"><b>${x.done} de ${x.days}</b> dias de corrida · <b>${km(x.sum)}</b> de ${km(x.goal)}</p>
    <div class="lf-bar is-green"><i style="width:${Math.min(100, Math.round((x.sum / x.goal) * 100))}%"></i></div>
    <div class="lf-row lf-wrap">${[['cheio', 'Completo'], ['folga', 'Com descanso'], ['leve', 'Metade']].map(([v, n]) => `<button type="button" class="btn btn-sm ${m === v ? '' : 'btn-ghost'}" data-run-mode="${v}" aria-pressed="${m === v}">${n}</button>`).join('')}</div>
    <div class="run-grid">${PLAN.map((_, i) => `<button type="button" class="run-day${ran(i) ? ' is-done' : ''}${key(i) === t ? ' is-today' : ''}" data-run="${i}"${key(i) > t || (!target(i) && !ran(i)) ? ' disabled' : ''} aria-label="${i + 1} de janeiro, ${km(target(i))}${ran(i) ? ', feito' : ''}"><small>${i + 1}</small><b>${target(i) || !ran(i) ? (target(i) ? String(target(i)).replace('.', ',') : '😌') : String(ran(i)).replace('.', ',')}</b></button>`).join('')}</div>
    <details class="run-weeks"${t >= key(0) ? ' open' : ''}><summary>Resumo por semana</summary>${weeks(t)}</details>
    <p class="muted lf-small">Valores em km. Toque no dia para marcar. Caminhar um trecho conta.</p>
    <p class="muted lf-small">⚠️ O plano original não tem folga. Se você não corre com frequência, use Com descanso ou Metade, e pare se sentir dor.</p>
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
  if (!was) ctx.toast(`🏃 ${km(target(i))} no dia ${i + 1}. Mais um!`);
  ctx.rerender();
});
