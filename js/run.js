// Desafio de corrida de janeiro/2027: um valor por dia, marcado no registro do próprio dia.
const PLAN = [3, 5, 2, 6, 1, 4, 7, 2, 8, 3, 5, 1, 6, 4, 3, 9, 2, 7, 1, 5, 4, 3, 10, 2, 6, 1, 8, 4, 3, 12, 1];
const MONTH = '2027-01';
let ctx = null;

const key = (i) => `${MONTH}-${String(i + 1).padStart(2, '0')}`;
const km = (v) => `${String(Math.round(v * 10) / 10).replace('.', ',')} km`;
const target = (i) => (ctx.settings().runHalf ? PLAN[i] / 2 : PLAN[i]);
const ran = (i) => ctx.day(key(i)).run || 0;

function totals() {
  let done = 0, sum = 0, goal = 0;
  PLAN.forEach((_, i) => { goal += target(i); if (ran(i)) { done++; sum += ran(i); } });
  return { done, sum, goal };
}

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
  return `<section class="card lf-card run-today"><h3>🏃 Hoje: ${km(target(i))}</h3>
    <p class="muted lf-small">Dia ${i + 1} de 31 · ${km(x.sum)} de ${km(x.goal)}</p>
    <button type="button" class="btn ${ran(i) ? '' : 'btn-primary'}" data-run="${i}">${ran(i) ? '✅ Feito! Toque para desfazer' : 'Marcar como feito'}</button></section>`;
}

/** Plano completo, em Metas. */
export function runPlan(c) {
  ctx = c;
  const t = ctx.today();
  if (t > '2027-02-28') return '';
  const x = totals();
  const half = !!ctx.settings().runHalf;
  return `<section class="card lf-card run-card">
    <h3>🏃 Desafio de corrida: janeiro 2027</h3>
    <p class="lf-small"><b>${x.done} de 31</b> dias · <b>${km(x.sum)}</b> de ${km(x.goal)}</p>
    <div class="lf-bar is-green"><i style="width:${Math.min(100, Math.round((x.sum / x.goal) * 100))}%"></i></div>
    <div class="lf-row lf-wrap">${[['0', 'Completo'], ['1', 'Leve (metade)']].map(([v, n]) => `<button type="button" class="btn btn-sm ${(half ? '1' : '0') === v ? '' : 'btn-ghost'}" data-run-half="${v}" aria-pressed="${(half ? '1' : '0') === v}">${n}</button>`).join('')}</div>
    <div class="run-grid">${PLAN.map((_, i) => `<button type="button" class="run-day${ran(i) ? ' is-done' : ''}${key(i) === t ? ' is-today' : ''}" data-run="${i}"${key(i) > t ? ' disabled' : ''} aria-label="${i + 1} de janeiro, ${km(target(i))}${ran(i) ? ', feito' : ''}"><small>${i + 1}</small><b>${String(target(i)).replace('.', ',')}</b></button>`).join('')}</div>
    <p class="muted lf-small">Valores em km. Toque no dia para marcar. Caminhar um trecho conta.</p>
    <p class="muted lf-small">⚠️ O plano não tem dia de descanso. Se você não corre com frequência, comece no Leve e pare se sentir dor.</p>
  </section>`;
}

document.addEventListener('click', async (e) => {
  if (!ctx || !e.target.closest) return;
  const h = e.target.closest('[data-run-half]');
  if (h) { await ctx.saveSettings({ runHalf: h.dataset.runHalf === '1' }); return ctx.rerender(); }
  const b = e.target.closest('[data-run]');
  if (!b) return;
  const i = Number(b.dataset.run);
  if (key(i) > ctx.today()) return;
  const was = ran(i);
  await ctx.patchDay(key(i), { run: was ? null : target(i) });
  if (!was) ctx.toast(`🏃 ${km(target(i))} no dia ${i + 1}. Mais um!`);
  ctx.rerender();
});
