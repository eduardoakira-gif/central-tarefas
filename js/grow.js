/*
 * grow.js
 * Painel Crescimento: cada área da vida num cartão, com o que foi registrado
 * no mês, a comparação com o mês anterior e os números que a Central já tem.
 */
export const GROW_AREAS = [
  ['patrimonio', '💰 Patrimônio', 'Ex.: investi R$ 100, vendi algo parado'],
  ['pessoal', '🌱 Vida pessoal', 'Ex.: conversa importante, lugar novo'],
  ['fisico', '💪 Saúde física', 'Ex.: corri 3 km, subi a carga'],
  ['hobbies', '🎨 Hobbies', 'Ex.: toquei 20 min, partida de xadrez'],
  ['profissional', '🚀 Profissional', 'Ex.: entrega concluída, reunião que rendeu'],
  ['idiomas', '🗣️ Idiomas', 'Ex.: 15 min de conversação em inglês'],
  ['cursos', '🎓 Cursos', 'Ex.: aula 3 concluída'],
  ['livros', '📚 Livros', 'Ex.: terminei o capítulo 4'],
];

let ctx = null;
import { linkedGoals } from './year.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
const logs = () => ctx.items().filter((x) => x.type === 'grow' && x.date).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
const prevMonth = (ym) => { const d = new Date(`${ym}-15T12:00:00`); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const sumDays = (k, ym) => ctx.items().filter((x) => x.type === 'day' && String(x.date || '').startsWith(ym)).reduce((a, x) => a + (Number(x[k]) || 0), 0);

/** O que outras partes da Central já registraram no mês. */
function auto(area, ym) {
  if (area === 'fisico') { const n = sumDays('exMin', ym); return n ? `${n} min de movimento no Hoje` : ''; }
  if (area === 'cursos') { const n = sumDays('studyMin', ym); return n ? `${n} min de estudo no Hoje` : ''; }
  if (area === 'livros') { const n = sumDays('readPages', ym); return n ? `${n} páginas no Hoje` : ''; }
  if (area === 'patrimonio') {
    const t = ctx.items().filter((x) => x.type === 'tx' && String(x.date || '').startsWith(ym));
    if (!t.length) return '';
    return `saldo do mês nas Finanças: ${ctx.brl(t.reduce((a, x) => a + (x.kind === 'in' ? x.amount : -x.amount), 0))}`;
  }
  return '';
}

/** Total das contas mês a mês (cada conta vale o último saldo informado). */
function wealth() {
  const accs = (ctx.settings().accounts || []).filter((a) => a && a.id);
  const snaps = ctx.items().filter((x) => x.type === 'nw' && x.date).sort((a, b) => a.date.localeCompare(b.date));
  const last = {};
  const series = snaps.map((x) => {
    Object.assign(last, x.bal || {});
    return { m: x.date.slice(0, 7), v: accs.reduce((t, a) => t + (a.debt ? -1 : 1) * (last[a.id] || 0), 0) };
  }).slice(-6);
  const go0 = '<button type="button" class="btn btn-sm" data-lf="tab" data-v="financas" data-fin-go="mes">Atualizar saldos nas Finanças →</button>';
  const go = go0;
  if (!accs.length || !series.length) return `<p class="lf-small">Informe o saldo das suas contas para acompanhar o patrimônio.</p>${go}`;
  const max = Math.max(1, ...series.map((x) => Math.abs(x.v)));
  const d = series.length > 1 ? series[series.length - 1].v - series[series.length - 2].v : null;
  return `<p class="lf-small grow-wealth-total">Patrimônio: <b>${ctx.brl(series[series.length - 1].v)}</b>${d != null ? ` · ${d >= 0 ? '▲' : '▼'} ${ctx.brl(Math.abs(d))} desde o registro anterior` : ''}</p>
    ${wealthGoal(series)}
    ${byType(accs, last)}
    ${series.map((x) => `<div class="grow-wealth"><small>${x.m.slice(5)}/${x.m.slice(2, 4)}</small><span class="grow-bar"><i${x.v < 0 ? ' class="is-neg"' : ''} style="width:${Math.round((Math.abs(x.v) / max) * 100)}%"></i></span><small>${ctx.brl(x.v)}</small></div>`).join('')}${go}`;
}

/** Quanto da renda ficou guardado em cada mês (investir conta como guardar). */
function saving() {
  const by = {};
  ctx.items().filter((x) => x.type === 'tx' && x.date).forEach((t) => {
    const m = (by[t.date.slice(0, 7)] ||= { in: 0, spent: 0 });
    if (t.kind === 'in') m.in += t.amount;
    else if (t.cat !== 'Investimento') m.spent += t.amount;
  });
  const now = ctx.today().slice(0, 7);
  const rows = Object.keys(by).filter((m) => m <= now && by[m].in > 0).sort().slice(-6)
    .map((m) => ({ m, p: Math.round(((by[m].in - by[m].spent) / by[m].in) * 100) }));
  if (!rows.length) return '<p class="lf-small grow-saving">Lance uma entrada nas Finanças para ver quanto da renda você guarda.</p>';
  const goal = Number(ctx.settings().saveGoalPct) || 0;
  return `<p class="lf-label grow-saving">Quanto da renda ficou guardado${goal ? ` · meta ${goal}%` : ''}</p>
    ${rows.map((r) => `<div class="grow-wealth"><small>${r.m.slice(5)}/${r.m.slice(2, 4)}</small><span class="grow-bar"><i${r.p < 0 ? ' class="is-neg"' : ''} style="width:${Math.min(100, Math.abs(r.p))}%"></i></span><small>${r.p}%${goal && r.p >= goal ? ' ✓' : ''}${r.m === now ? ' (parcial)' : ''}</small></div>`).join('')}`;
}

/** Meta de patrimônio e prazo pelo ritmo entre o primeiro e o último mês mostrados. */
function wealthGoal(series) {
  const goal = Number(ctx.settings().wealthGoal) || 0;
  const input = `<label class="lf-goal"><span>Meta de patrimônio</span><input class="input lf-in-num" inputmode="decimal" data-wealth-goal value="${goal || ''}" placeholder="ex.: 50000"></label>`;
  if (!goal) return input;
  const last = series[series.length - 1];
  const first = series[0];
  const idx = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5));
  const months = idx(last.m) - idx(first.m);
  const pace = months > 0 ? (last.v - first.v) / months : 0;
  let msg;
  if (last.v >= goal) msg = 'Meta alcançada 🎉';
  else if (!months) msg = 'O prazo aparece depois de registrar saldos em 2 meses diferentes.';
  else if (pace <= 0) msg = 'No ritmo registrado o total não está subindo, então não há prazo.';
  else {
    const n = Math.ceil((goal - last.v) / pace);
    const d = new Date(`${ctx.today().slice(0, 7)}-15T12:00:00`);
    d.setMonth(d.getMonth() + n);
    msg = n > 600 ? 'No ritmo atual, levaria mais de 50 anos.' : `No ritmo de ${ctx.brl(pace)}/mês, chega por volta de ${d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}.`;
  }
  return `${input}<span class="grow-bar"><i style="width:${Math.max(0, Math.min(100, Math.round((last.v / goal) * 100)))}%"></i></span><p class="lf-small grow-eta">${msg}</p>`;
}

const ACC_TYPES = [['conta', 'Conta corrente'], ['reserva', 'Reserva'], ['fixa', 'Renda fixa'], ['variavel', 'Ações e fundos'], ['cripto', 'Cripto'], ['imovel', 'Imóvel'], ['veiculo', 'Veículo'], ['outros', 'Outros']];

/** Onde o dinheiro está: soma dos bens (sem dívidas) por tipo, com o tipo de cada conta. */
function byType(accs, last) {
  const types = ctx.settings().accountTypes || {};
  const goods = accs.filter((a) => !a.debt);
  if (!goods.length) return '';
  const sum = {};
  goods.forEach((a) => { const v = last[a.id] || 0; if (v > 0) sum[types[a.id] || ''] = (sum[types[a.id] || ''] || 0) + v; });
  const total = Object.values(sum).reduce((a, b) => a + b, 0);
  const rows = ACC_TYPES.concat([['', 'Sem tipo']]).filter(([k]) => sum[k])
    .map(([k, n]) => `<div class="grow-type"><span>${n}</span><span class="grow-bar"><i style="width:${Math.round((sum[k] / total) * 100)}%"></i></span><small>${Math.round((sum[k] / total) * 100)}%</small></div>`).join('');
  return `<details class="grow-types"${ctx.typesOpen ? ' open' : ''}><summary>Onde o dinheiro está</summary>${rows}
    ${goods.map((a) => `<label class="lf-goal"><span>${esc(a.name)}</span><select class="input" data-acc-type="${esc(a.id)}"><option value="">Sem tipo</option>${ACC_TYPES.map(([k, n]) => `<option value="${k}"${types[a.id] === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</details>`;
}

/** Minutos de movimento (do Hoje) por semana, de segunda a domingo, nas últimas 8 semanas. */
function training() {
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const monday = new Date(`${ctx.today()}T12:00:00`);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const days = ctx.items().filter((x) => x.type === 'day' && x.date && Number(x.exMin) > 0);
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const from = new Date(monday); from.setDate(from.getDate() - i * 7);
    const to = new Date(from); to.setDate(to.getDate() + 6);
    const l = days.filter((x) => x.date >= key(from) && x.date <= key(to));
    weeks.push({ from, n: l.length, min: l.reduce((a, x) => a + Number(x.exMin), 0), now: i === 0 });
  }
  if (!weeks.some((w) => w.min)) return '<p class="lf-small grow-train">Anote os minutos de movimento no Hoje para ver o treino semana a semana.</p>';
  const max = Math.max(...weeks.map((w) => w.min));
  return `<p class="lf-label grow-train">Treino por semana</p>${weeks.slice(weeks.findIndex((w) => w.min)).map((w) => `<div class="grow-wealth"><small>${String(w.from.getDate()).padStart(2, '0')}/${String(w.from.getMonth() + 1).padStart(2, '0')}</small><span class="grow-bar"><i style="width:${Math.round((w.min / max) * 100)}%"></i></span><small>${w.min} min · ${w.n} ${w.n === 1 ? 'dia' : 'dias'}${w.now ? ' (parcial)' : ''}</small></div>`).join('')}`;
}

/** Recordes: cada exercício guarda as marcas; o recorde é a maior (ou a menor, para tempo). */
function records() {
  const all = ctx.items().filter((x) => x.type === 'pr' && x.date).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt));
  const by = new Map();
  all.forEach((x) => { const k = `${x.name.toLocaleLowerCase('pt-BR')}|${x.unit}`; if (!by.has(k)) by.set(k, []); by.get(k).push(x); });
  const fmt = (x) => `${String(x.v).replace('.', ',')} ${x.unit}`;
  const rows = [...by.values()].map((l) => {
    const low = !!l[0].lower;
    const best = l.reduce((b, x) => ((low ? x.v < b.v : x.v > b.v) ? x : b));
    const last = l[l.length - 1];
    return `<div class="grow-log"><span>🏅 ${esc(l[0].name)}: <b>${fmt(best)}</b> <small class="muted">${best.date.slice(8)}/${best.date.slice(5, 7)}${last !== best ? ` · última ${fmt(last)}` : ''}</small></span><button type="button" class="icon-btn" data-pr-del="${esc(last.id)}" aria-label="Apagar a última marca de ${esc(l[0].name)}">✕</button></div>`;
  }).join('');
  return `<details class="grow-types grow-prs"${ctx.prOpen ? ' open' : ''}><summary>Recordes pessoais${by.size ? ` (${by.size})` : ''}</summary>${rows}
    <form class="lf-row lf-wrap" data-pr-add><input class="input" name="name" placeholder="Ex.: Supino, 5 km" maxlength="40" required autocomplete="off" autocapitalize="sentences" aria-label="Exercício ou prova"><input class="input lf-in-num" name="v" inputmode="decimal" placeholder="marca" required autocomplete="off" aria-label="Marca"><select class="input" name="unit" aria-label="Unidade"><option>kg</option><option>reps</option><option>km</option><option>min</option><option>s</option></select><label class="lf-check"><input type="checkbox" name="lower"> menor é melhor</label><button class="btn btn-sm" type="submit">Anotar</button></form></details>`;
}

/** Peso e medidas: último valor e quanto mudou desde o primeiro registro dos últimos 90 dias. */
function body() {
  const d = new Date(`${ctx.today()}T12:00:00`);
  d.setDate(d.getDate() - 90);
  const from = d.toISOString().slice(0, 10);
  const days = ctx.items().filter((x) => x.type === 'day' && x.date >= from).sort((a, b) => a.date.localeCompare(b.date));
  const num = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  const rows = [['weight', '⚖️ Peso', 'kg'], ['waist', '📏 Cintura', 'cm'], ['hip', 'Quadril', 'cm'], ['arm', 'Braço', 'cm'], ['fat', 'Gordura', '%']].map(([k, n, u]) => {
    const l = days.filter((x) => Number(x[k]) > 0);
    if (!l.length) return '';
    const now = Number(l[l.length - 1][k]);
    const diff = Math.round((now - Number(l[0][k])) * 10) / 10;
    const goal = k === 'weight' ? Number(ctx.settings().weightGoal) || 0 : 0;
    return `<p class="lf-small grow-body">${n}: <b>${num(now)} ${u}</b>${l.length > 1 && diff ? ` <span class="muted">${diff > 0 ? '+' : '−'}${num(Math.abs(diff))} em 90 dias</span>` : ''}${goal ? ` · meta ${num(goal)}` : ''}</p>`;
  }).join('');
  return `${rows || '<p class="lf-small grow-body">Anote o seu peso para acompanhar aqui.</p>'}<button type="button" class="btn btn-sm" data-lf="tab" data-v="metasp" data-meta-go="corpo">Peso e medidas →</button>`;
}

const LEVELS = [['A1', 'iniciante'], ['A2', 'básico'], ['B1', 'intermediário'], ['B2', 'independente'], ['C1', 'avançado'], ['C2', 'domínio']];
const langs = () => ctx.items().filter((x) => x.type === 'lang').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

/** Nível de cada idioma (A1 a C2), com o que veio antes. */
function languages() {
  const rows = langs().map((l) => {
    const i = Math.max(0, LEVELS.findIndex((x) => x[0] === l.level));
    const hist = l.history || [];
    const prev = hist.length > 1 ? hist[hist.length - 2] : null;
    return `<div class="grow-lang"><div class="grow-log"><span>🗣️ ${esc(l.name)}: <b>${LEVELS[i][0]}</b> <small class="muted">${LEVELS[i][1]}${prev ? ` · antes ${prev.level}` : ''}${LEVELS[i + 1] ? ` · próximo ${LEVELS[i + 1][0]}` : ''}</small></span><button type="button" class="icon-btn" data-lang-del="${l.id}" aria-label="Remover ${esc(l.name)}">✕</button></div><div class="grow-bar" role="img" aria-label="nível ${i + 1} de 6"><i style="width:${Math.round(((i + 1) / 6) * 100)}%"></i></div></div>`;
  }).join('');
  return `${rows}<form class="lf-row lf-wrap" data-lang-add><input class="input" name="name" placeholder="Idioma (ex.: Inglês)" maxlength="30" required autocomplete="off" autocapitalize="words" aria-label="Idioma"><select class="input lf-in-num" name="level" aria-label="Nível atual">${LEVELS.map(([v, n]) => `<option value="${v}">${v} · ${n}</option>`).join('')}</select><button class="btn btn-sm">Salvar nível</button></form>`;
}

/** Idiomas: dias seguidos de estudo e minutos por semana (últimas 8). */
function study(mine) {
  if (!mine.length) return '<p class="lf-small grow-train">Registre um estudo com os minutos para ver a sua sequência.</p>';
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const have = new Set(mine.map((x) => x.date));
  const d = new Date(`${ctx.today()}T12:00:00`);
  const todayDone = have.has(key(d));
  if (!todayDone) d.setDate(d.getDate() - 1);
  let run = 0;
  while (have.has(key(d))) { run++; d.setDate(d.getDate() - 1); }
  const monday = new Date(`${ctx.today()}T12:00:00`);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const from = new Date(monday); from.setDate(from.getDate() - i * 7);
    const to = new Date(from); to.setDate(to.getDate() + 6);
    const l = mine.filter((x) => x.date >= key(from) && x.date <= key(to));
    weeks.push({ from, min: l.reduce((a, x) => a + (x.min || 0), 0), now: i === 0 });
  }
  const max = Math.max(...weeks.map((w) => w.min));
  const head = run ? `🔥 <b>${run}</b> ${run === 1 ? 'dia seguido' : 'dias seguidos'}${todayDone ? '' : ' · estude hoje para não perder'}` : 'Registre hoje para começar uma sequência.';
  return `<p class="lf-small grow-train grow-streak">${head}</p>${max ? `<p class="lf-label">Estudo por semana</p>${weeks.slice(weeks.findIndex((w) => w.min)).map((w) => `<div class="grow-wealth grow-study"><small>${String(w.from.getDate()).padStart(2, '0')}/${String(w.from.getMonth() + 1).padStart(2, '0')}</small><span class="grow-bar"><i style="width:${Math.round((w.min / max) * 100)}%"></i></span><small>${w.min} min${w.now ? ' (parcial)' : ''}</small></div>`).join('')}` : ''}`;
}

// revisão espaçada: dias até a próxima, conforme os acertos seguidos
const GAPS = [1, 3, 7, 14, 30];
const vocab = () => ctx.items().filter((x) => x.type === 'word');
const inDays = (n) => { const d = new Date(`${ctx.today()}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Palavras novas: uma por vez para revisar, e a lista das últimas. */
function words() {
  const all = vocab();
  const due = all.filter((x) => x.due <= ctx.today()).sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
  const next = due[0];
  const review = next
    ? `<div class="grow-review"><p class="lf-small"><b>${due.length}</b> ${due.length === 1 ? 'palavra' : 'palavras'} para revisar</p><p class="grow-word">${esc(next.w)}</p><details data-word-peek><summary class="lf-small">Ver significado</summary><p><b>${esc(next.meaning)}</b></p><div class="lf-row"><button type="button" class="btn btn-sm" data-word-ok="${next.id}">Lembrei</button><button type="button" class="btn btn-sm" data-word-no="${next.id}">Não lembrei</button></div></details></div>`
    : all.length ? '<p class="lf-small grow-review">✅ Nada para revisar hoje.</p>' : '';
  const list = all.length ? `<details data-word-list${ctx.wordsOpen ? ' open' : ''}><summary class="lf-small">Minhas palavras (${all.length})</summary>${all.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 30).map((x) => `<div class="grow-log"><span>${esc(x.w)} <small class="muted">${esc(x.meaning)}</small></span><button type="button" class="icon-btn" data-word-del="${x.id}" aria-label="Apagar ${esc(x.w)}">✕</button></div>`).join('')}</details>` : '';
  return `<p class="lf-label grow-train">Palavras novas</p>${review}<form class="lf-row lf-wrap" data-word-add><input class="input" name="w" placeholder="Palavra" maxlength="40" required autocomplete="off" autocapitalize="none" aria-label="Palavra"><input class="input" name="meaning" placeholder="Significado" maxlength="80" required autocomplete="off" aria-label="Significado"><button class="btn btn-sm">Guardar palavra</button></form>${list}`;
}

const courseList = () => ctx.items().filter((x) => x.type === 'course').sort((a, b) => (a.done >= a.total) - (b.done >= b.total) || a.name.localeCompare(b.name, 'pt-BR'));

/** Previsão de término pelo ritmo das últimas 4 semanas (precisa de 2 dias com aula). */
function forecast(x) {
  const day = (s) => new Date(`${s}T12:00:00`);
  const today = day(ctx.today());
  const recent = (x.hist || []).filter((h) => (today - day(h.date)) / 864e5 < 28);
  if (!x.done) return '';
  if (recent.length < 2) return '<p class="lf-small muted grow-eta">A previsão aparece depois de 2 dias com aula.</p>';
  const span = Math.max(7, Math.round((today - day(recent[0].date)) / 864e5) + 1);
  const rate = recent.reduce((a, h) => a + h.n, 0) / span;
  const end = new Date(today);
  end.setDate(end.getDate() + Math.ceil((x.total - x.done) / rate));
  const perWeek = String(Math.round(rate * 70) / 10).replace('.', ',');
  return `<p class="lf-small grow-eta">📅 No ritmo de ${perWeek} ${perWeek === '1' ? 'aula' : 'aulas'} por semana, você termina por volta de <b>${end.toLocaleDateString('pt-BR')}</b>.</p>`;
}

function certificate(x) {
  const link = /^https:\/\//i.test(x.cert || '') ? `<a href="${esc(x.cert)}" target="_blank" rel="noopener noreferrer">Ver certificado →</a>` : '';
  return `<details class="grow-cert"><summary class="lf-small">${x.cert || x.hours ? `Certificado${x.hours ? ` · ${String(x.hours).replace('.', ',')} h` : ''}` : 'Anotar horas e certificado'}</summary>${link ? `<p class="lf-small">${link}</p>` : ''}<form class="lf-row lf-wrap" data-course-cert="${x.id}"><input class="input lf-in-num" name="hours" inputmode="decimal" placeholder="Horas" value="${x.hours ? String(x.hours).replace('.', ',') : ''}" aria-label="Horas do curso ${esc(x.name)}"><input class="input" name="cert" type="url" placeholder="Link do certificado (https://)" value="${esc(x.cert || '')}" maxlength="300" autocomplete="off" aria-label="Link do certificado de ${esc(x.name)}"><button class="btn btn-sm">Salvar</button></form></details>`;
}

/** Cursos: aulas feitas de cada um, com um toque para somar ou voltar uma. */
function courses() {
  const rows = courseList().map((x) => {
    const pct = Math.round((x.done / x.total) * 100);
    const end = x.done >= x.total;
    return `<div class="grow-course"><div class="grow-log"><span>${end ? '🎓' : '📘'} ${esc(x.name)} <small class="muted">${x.done}/${x.total} aulas · ${pct}%</small></span><button type="button" class="icon-btn" data-course-del="${x.id}" aria-label="Remover ${esc(x.name)}">✕</button></div><div class="grow-bar" role="img" aria-label="${pct}% concluído"><i style="width:${pct}%"></i></div><div class="lf-row">${end ? '<span class="lf-small">Concluído ✓</span>' : `<button type="button" class="btn btn-sm" data-course-step="${x.id}" data-n="1">+1 aula</button>`}${x.done ? `<button type="button" class="btn btn-sm" data-course-step="${x.id}" data-n="-1" aria-label="Voltar uma aula de ${esc(x.name)}">−1</button>` : ''}</div>${end ? certificate(x) : forecast(x)}</div>`;
  }).join('');
  const ended = courseList().filter((x) => x.done >= x.total);
  const hours = ended.reduce((a, x) => a + (x.hours || 0), 0);
  const certs = ended.filter((x) => x.cert).length;
  const sum = ended.length ? `<p class="lf-small grow-certs">🎓 <b>${ended.length}</b> ${ended.length === 1 ? 'concluído' : 'concluídos'}${hours ? ` · <b>${String(hours).replace('.', ',')}</b> h de estudo` : ''} · ${certs} ${certs === 1 ? 'certificado' : 'certificados'}</p>` : '';
  return `${sum}${rows}<form class="lf-row lf-wrap" data-course-add><input class="input" name="name" placeholder="Nome do curso" maxlength="60" required autocomplete="off" autocapitalize="sentences" aria-label="Nome do curso"><input class="input lf-in-num" name="total" inputmode="numeric" placeholder="Aulas" required aria-label="Total de aulas"><button class="btn btn-sm">Adicionar curso</button></form><p class="lf-small"><a href="#/estudos">📚 Plano de estudo da área →</a></p>`;
}

/** Livros: páginas lidas em cada um dos últimos 6 meses (o que foi marcado no Hoje). */
function reading() {
  const [y, m] = ctx.today().slice(0, 7).split('-').map(Number);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push({ label: `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`, n: sumDays('readPages', ym), now: i === 0 });
  }
  const done = ctx.items().filter((x) => x.type === 'book' && x.status === 'lido').length;
  const link = `<button type="button" class="btn btn-sm" data-lf="tab" data-v="livros">Meus livros${done ? ` · ${done} ${done === 1 ? 'lido' : 'lidos'}` : ''} →</button>`;
  const learned = ctx.items().filter((x) => x.type === 'book' && x.learn).sort((a, b) => String(b.finishedAt || b.updatedAt || '').localeCompare(String(a.finishedAt || a.updatedAt || ''))).slice(0, 3)
    .map((x) => `<p class="lf-small grow-learn">💡 <b>${esc(x.title)}</b>: ${esc(x.learn.length > 140 ? `${x.learn.slice(0, 140)}…` : x.learn)}</p>`).join('');
  const first = months.findIndex((x) => x.n);
  if (first < 0) return `<p class="lf-small grow-train">Marque as páginas lidas no Hoje para ver o ritmo mês a mês.</p>${learned}${link}`;
  const max = Math.max(...months.map((x) => x.n));
  return `<p class="lf-label grow-train">Páginas por mês</p>${months.slice(first).map((x) => `<div class="grow-wealth grow-pages"><small>${x.label}</small><span class="grow-bar"><i style="width:${Math.round((x.n / max) * 100)}%"></i></span><small>${x.n} págs${x.now ? ' (parcial)' : ''}</small></div>`).join('')}${learned}${link}`;
}

const hobbyList = () => ctx.items().filter((x) => x.type === 'hobby').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

/** Marcos do hobby: os que a pessoa cria e a próxima faixa de horas. */
function milestones(h, total) {
  const list = h.marks || [];
  const done = list.filter((m) => m.done).length;
  const next = [10, 25, 50, 100, 250, 500, 1000].find((n) => total < n * 60);
  return `<details class="grow-marks" data-marks="${h.id}"${ctx.marksOpen === h.id ? ' open' : ''}><summary class="lf-small">🏁 Marcos${list.length ? ` · ${done}/${list.length}` : ''}</summary>${next && total ? `<p class="lf-small muted grow-next">Faltam ${hm(next * 60 - total)} para chegar a ${next} h.</p>` : ''}${list.map((m, i) => `<button type="button" class="grow-mark${m.done ? ' is-done' : ''}" data-mark="${h.id}" data-i="${i}" aria-pressed="${!!m.done}">${m.done ? '✅' : '⬜'} ${esc(m.t)}${m.done ? ` <small class="muted">${m.done.slice(8)}/${m.done.slice(5, 7)}</small>` : ''}</button>`).join('')}<form class="lf-row lf-wrap" data-mark-new="${h.id}"><input class="input" name="t" placeholder="Ex.: tocar a primeira música" maxlength="60" required autocomplete="off" autocapitalize="sentences" aria-label="Novo marco de ${esc(h.name)}"><button class="btn btn-sm">Criar marco</button></form></details>`;
}

/** Hobbies: tempo de cada um no mês e no total, com um toque para somar 30 min. */
function hobbies(mine) {
  const ym = ctx.today().slice(0, 7);
  const rows = hobbyList().map((h) => {
    const l = mine.filter((x) => x.hobby === h.id);
    const month = l.filter((x) => x.date.startsWith(ym)).reduce((a, x) => a + (x.min || 0), 0);
    const total = l.reduce((a, x) => a + (x.min || 0), 0);
    return `<div class="grow-hobby"><div class="grow-log"><span>🎨 ${esc(h.name)} <small class="muted">${total ? `${hm(month)} no mês · ${hm(total)} no total` : 'sem tempo ainda'}</small></span><button type="button" class="icon-btn" data-hobby-del="${h.id}" aria-label="Remover ${esc(h.name)}">✕</button></div><div class="lf-row"><button type="button" class="btn btn-sm" data-hobby-add="${h.id}" data-min="30" aria-label="Somar 30 minutos em ${esc(h.name)}">+30 min</button><button type="button" class="btn btn-sm" data-hobby-add="${h.id}" data-min="60" aria-label="Somar 1 hora em ${esc(h.name)}">+1 h</button></div>${milestones(h, total)}</div>`;
  }).join('');
  return `${rows}<form class="lf-row lf-wrap" data-hobby-new><input class="input" name="name" placeholder="Novo hobby (ex.: Violão)" maxlength="40" required autocomplete="off" autocapitalize="sentences" aria-label="Nome do hobby"><button class="btn btn-sm">Criar hobby</button></form>`;
}

const careerList = () => ctx.items().filter((x) => x.type === 'career').sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
const careerLine = (x) => `${x.date.slice(8)}/${x.date.slice(5, 7)}/${x.date.slice(0, 4)}: ${x.t}${x.impact ? ` (resultado: ${x.impact})` : ''}`;

/** Conquistas profissionais: o registro que serve para avaliação, currículo e LinkedIn. */
function career() {
  const all = careerList();
  const year = ctx.today().slice(0, 4);
  const n = all.filter((x) => x.date.startsWith(year)).length;
  const rows = all.slice(0, 5).map((x) => `<div class="grow-log grow-career"><span>💼 <b>${esc(x.t)}</b>${x.impact ? ` <small class="muted">${esc(x.impact)}</small>` : ''} <small class="muted">${x.date.slice(8)}/${x.date.slice(5, 7)}</small></span><button type="button" class="icon-btn" data-career-del="${x.id}" aria-label="Apagar conquista ${esc(x.t)}">✕</button></div>`).join('');
  return `<p class="lf-label grow-train">Conquistas${n ? ` · ${n} em ${year}` : ''}</p>${rows || '<p class="lf-small muted">Anote o que você entregou: vale na hora de pedir aumento, atualizar o currículo ou postar no LinkedIn.</p>'}<form class="lf-row lf-wrap" data-career-add><input class="input" name="t" placeholder="Ex.: lancei o novo plano de sócios" maxlength="120" required autocomplete="off" autocapitalize="sentences" aria-label="Conquista profissional"><input class="input" name="impact" placeholder="Resultado em número (opcional)" maxlength="80" autocomplete="off" aria-label="Resultado da conquista"><button class="btn btn-sm">Guardar conquista</button></form>${all.length ? '<button type="button" class="btn btn-sm" data-career-copy>📋 Copiar todas</button>' : ''}`;
}

const skillList = () => ctx.items().filter((x) => x.type === 'skill').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

/** Habilidades: a nota de 1 a 5 que a pessoa se dá, com o ponto de partida. */
function skills() {
  const rows = skillList().map((s) => {
    const first = s.history?.[0]?.lv ?? s.lv;
    return `<div class="grow-skill"><div class="grow-log"><span>${esc(s.name)} <small class="muted">${s.lv}/5${first !== s.lv ? ` · começou em ${first}` : ''}</small></span><button type="button" class="icon-btn" data-skill-del="${s.id}" aria-label="Remover habilidade ${esc(s.name)}">✕</button></div><div class="grow-dots" role="group" aria-label="Nota de ${esc(s.name)}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="grow-dot${n <= s.lv ? ' is-on' : ''}" data-skill="${s.id}" data-lv="${n}" aria-label="Nota ${n} de 5" aria-pressed="${n === s.lv}">${n}</button>`).join('')}</div></div>`;
  }).join('');
  return `<p class="lf-label grow-train">Habilidades (1 a 5)</p>${rows}<form class="lf-row lf-wrap" data-skill-new><input class="input" name="name" placeholder="Ex.: negociação" maxlength="40" required autocomplete="off" autocapitalize="sentences" aria-label="Nova habilidade"><button class="btn btn-sm">Adicionar habilidade</button></form>`;
}

// trimestres: o atual e, nas duas últimas semanas dele, também o próximo
function quarters() {
  const d = new Date(`${ctx.today()}T12:00:00`);
  const of = (x) => [x.getFullYear(), Math.floor(x.getMonth() / 3) + 1];
  const soon = new Date(d);
  soon.setDate(soon.getDate() + 14);
  const list = [of(d)];
  if (String(of(soon)) !== String(of(d))) list.push(of(soon));
  return list;
}
const planOf = (id) => ctx.items().find((x) => x.id === id && x.type === 'qplan');

/** Plano do trimestre: até 3 resultados, cada um ligado a uma área. */
function quarterCard() {
  return quarters().map(([y, q]) => {
    const id = `qp-${y}-${q}`;
    const goals = planOf(id)?.goals || [];
    const done = goals.filter((g) => g.done).length;
    const names = ['jan a mar', 'abr a jun', 'jul a set', 'out a dez'];
    const rows = goals.map((g, i) => `<div class="grow-log"><button type="button" class="grow-mark${g.done ? ' is-done' : ''}" data-qp="${id}" data-i="${i}" aria-pressed="${!!g.done}">${g.done ? '✅' : '⬜'} ${esc(g.t)} <small class="muted">${esc(GROW_AREAS.find((a) => a[0] === g.area)?.[1] || '')}</small></button><button type="button" class="icon-btn" data-qp-del="${id}" data-i="${i}" aria-label="Apagar resultado ${esc(g.t)}">✕</button></div>`).join('');
    const form = goals.length < 3
      ? `<form class="lf-row lf-wrap" data-qp-add="${id}"><input class="input" name="t" placeholder="Ex.: concluir o curso de gestão" maxlength="90" required autocomplete="off" autocapitalize="sentences" aria-label="Resultado do trimestre"><select class="input" name="area" aria-label="Área">${GROW_AREAS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><button class="btn btn-sm">Colocar no plano</button></form>`
      : '<p class="lf-small muted">Três é o limite: foco vale mais que lista grande.</p>';
    return `<details class="card lf-card grow-quarter" data-qplan="${id}"${ctx.qpOpen === id ? ' open' : ''}><summary><b>🗓️ Plano do ${q}º tri de ${y}</b> <span class="muted lf-small">${goals.length ? `${done}/${goals.length}` : names[q - 1]}</span></summary>${goals.length ? '' : '<p class="lf-small muted">Escolha até 3 resultados que fariam o trimestre valer.</p>'}${rows}${form}</details>`;
  }).join('');
}

/** Networking: contatos de trabalho e mentores com quem houve conversa (ou que entraram) no mês. */
function network() {
  const ym = ctx.today().slice(0, 7);
  const pro = ctx.items().filter((x) => x.type === 'person' && (x.rel === 'Trabalho' || x.rel === 'Mentor'));
  const n = pro.filter((p) => (p.log || []).some((l) => l.date.startsWith(ym)) || String(p.createdAt || '').startsWith(ym)).length;
  const goal = Number(ctx.settings().netGoal) || 0;
  return `<p class="lf-label grow-train">Networking</p><p class="lf-small grow-net"><b>${n}</b>${goal ? ` de ${goal}` : ''} ${(goal || n) === 1 ? 'contato profissional' : 'contatos profissionais'} neste mês${goal && n >= goal ? ' ✓' : ''}</p>${goal ? `<div class="grow-bar" role="img" aria-label="${n} de ${goal} contatos"><i style="width:${Math.min(100, Math.round((n / goal) * 100))}%"></i></div>` : ''}<label class="lf-goal"><span>Meta de contatos por mês</span><input class="input lf-in-num" inputmode="numeric" data-net-goal value="${goal || ''}" placeholder="0"></label><p class="lf-small muted">Contam as pessoas marcadas como Trabalho ou Mentor.</p><button type="button" class="btn btn-sm" data-lf="tab" data-v="pessoas">Abrir Pessoas →</button>`;
}

const expList = () => ctx.items().filter((x) => x.type === 'wish').sort((a, b) => !!a.done - !!b.done || String(b.done || b.id).localeCompare(String(a.done || a.id)));

/** Experiências novas: a lista do que se quer viver e o que já foi vivido. */
function experiences() {
  const all = expList();
  const year = ctx.today().slice(0, 4);
  const lived = all.filter((x) => x.done?.startsWith(year)).length;
  const todo = all.filter((x) => !x.done);
  const done = all.filter((x) => x.done);
  const row = (x) => `<div class="grow-log grow-exp"><button type="button" class="grow-mark${x.done ? ' is-done' : ''}" data-exp="${x.id}" aria-pressed="${!!x.done}">${x.done ? '✅' : '⬜'} ${esc(x.t)}${x.done ? ` <small class="muted">${x.done.slice(8)}/${x.done.slice(5, 7)}</small>` : ''}</button><button type="button" class="icon-btn" data-exp-del="${x.id}" aria-label="Apagar experiência ${esc(x.t)}">✕</button></div>`;
  return `<p class="lf-label grow-train">Experiências novas${lived ? ` · ${lived} em ${year}` : ''}</p>${all.length ? '' : '<p class="lf-small muted">Um lugar, um prato, um esporte, uma primeira vez: anote o que quer viver.</p>'}${[...todo, ...done.slice(0, 5)].map(row).join('')}<form class="lf-row lf-wrap" data-exp-new><input class="input" name="t" placeholder="Ex.: fazer uma trilha" maxlength="80" required autocomplete="off" autocapitalize="sentences" aria-label="Experiência que quero viver"><button class="btn btn-sm">Quero viver</button></form>`;
}

const closeOnes = () => ctx.items().filter((x) => x.type === 'person' && ['Família', 'Relacionamento', 'Amigo'].includes(x.rel));

/** Relações: com quantas pessoas próximas houve conversa no mês e quem está há mais tempo sem. */
function relations() {
  const ym = ctx.today().slice(0, 7);
  const all = closeOnes();
  const link = '<button type="button" class="btn btn-sm" data-lf="tab" data-v="pessoas">Abrir Pessoas →</button>';
  if (!all.length) return `<p class="lf-label grow-train">Relações</p><p class="lf-small muted">Cadastre em Pessoas quem é família, relacionamento ou amigo para acompanhar aqui.</p>${link}`;
  const talked = all.filter((p) => (p.log || []).some((l) => l.date.startsWith(ym)));
  // quem está há mais tempo sem conversa vem primeiro (quem nunca teve registro, antes de todos)
  const waiting = all.filter((p) => !talked.includes(p)).sort((a, b) => String(a.last || '').localeCompare(String(b.last || ''))).slice(0, 3);
  const rows = waiting.map((p) => `<div class="grow-log"><span>${esc(p.name)} <small class="muted">${p.last ? `última: ${p.last.slice(8)}/${p.last.slice(5, 7)}` : 'sem registro'}</small></span><button type="button" class="btn btn-sm" data-rel-talk="${p.id}" aria-label="Falei hoje com ${esc(p.name)}">Falei hoje</button></div>`).join('');
  return `<p class="lf-label grow-train">Relações</p><p class="lf-small grow-rel">Você falou com <b>${talked.length}</b> de ${all.length} ${all.length === 1 ? 'pessoa próxima' : 'pessoas próximas'} neste mês.</p><div class="grow-bar" role="img" aria-label="${talked.length} de ${all.length}"><i style="width:${Math.round((talked.length / all.length) * 100)}%"></i></div>${rows}${link}`;
}

// pontos para cada nível da área (nível 1 começa em zero)
const STEPS = [0, 5, 15, 30, 50, 80, 120, 170, 230, 300];

/** 1 ponto por registro da área, mais os avanços feitos nos painéis dela. */
function areaLevel(key, mine) {
  const of = (type) => ctx.items().filter((x) => x.type === type);
  const extra = {
    cursos: () => of('course').reduce((a, x) => a + (x.done || 0), 0),
    livros: () => of('book').filter((x) => x.status === 'lido').length * 5 + of('book').filter((x) => x.learn).length,
    idiomas: () => of('word').reduce((a, x) => a + (x.box || 0), 0),
    pessoal: () => of('wish').filter((x) => x.done).length * 3,
    hobbies: () => of('hobby').reduce((a, x) => a + (x.marks || []).filter((m) => m.done).length * 3, 0),
    profissional: () => of('career').length * 3,
    fisico: () => of('pr').length,
  }[key];
  const pts = mine.length + (extra ? extra() : 0);
  let lv = 1;
  while (lv < STEPS.length && pts >= STEPS[lv]) lv++;
  return { pts, lv, next: STEPS[lv] ?? null, base: STEPS[lv - 1] };
}
const LEVEL_HINT = { cursos: 'e cada aula feita', livros: ', 5 por livro lido e 1 por aprendizado anotado', idiomas: 'e cada acerto na revisão de palavras', pessoal: 'e 3 por experiência vivida', hobbies: 'e 3 por marco alcançado', profissional: 'e 3 por conquista', fisico: 'e cada marca pessoal anotada' };

function levelLine(key, mine) {
  const { pts, lv, next, base } = areaLevel(key, mine);
  const pct = next ? Math.round(((pts - base) / (next - base)) * 100) : 100;
  return `<p class="lf-small grow-level">⭐ <b>Nível ${lv}</b> · ${pts} ${pts === 1 ? 'ponto' : 'pontos'}${next ? ` · faltam ${next - pts} para o ${lv + 1}` : ' · nível máximo'}</p><div class="grow-bar" role="img" aria-label="${pct}% do caminho para o próximo nível"><i style="width:${pct}%"></i></div><p class="lf-small muted">Vale 1 ponto cada registro${LEVEL_HINT[key] ? `${LEVEL_HINT[key].startsWith(',') ? '' : ' '}${LEVEL_HINT[key]}` : ''}.</p>`;
}

/** Todas as áreas lado a lado: a barra são os pontos; ao lado, o nível e os registros do mês. */
function compare(all, ym) {
  const rows = GROW_AREAS.map(([key, name]) => {
    const mine = all.filter((x) => x.area === key);
    return { key, name, ...areaLevel(key, mine), month: mine.filter((x) => x.date.startsWith(ym)).length };
  }).sort((a, b) => b.pts - a.pts);
  const max = rows[0].pts;
  if (!max) return '';
  const low = rows[rows.length - 1];
  const lows = rows.filter((r) => r.pts === low.pts);
  const lowText = lows.length > 2 ? `<b>${lows.length} áreas</b> empatadas com ${low.pts} ${low.pts === 1 ? 'ponto' : 'pontos'}` : `<b>${lows.map((r) => r.name).join(' e ')}</b>`;
  return `<details class="card lf-card grow-compare" data-gcompare${ctx.cmpOpen ? ' open' : ''}><summary><b>📊 Comparar as áreas</b></summary>${rows.map((r) => `<div class="grow-cmp"><span>${r.name}</span><span class="grow-bar"><i style="width:${Math.round((r.pts / max) * 100)}%"></i></span><small>Nv ${r.lv} · ${r.month} no mês</small></div>`).join('')}${low.pts < max ? `<p class="lf-small">🌱 Com menos pontos agora: ${lowText}.</p>` : ''}<p class="lf-small muted">A barra mostra os pontos acumulados de cada área.</p></details>`;
}

// meses com foco: o atual e, na última semana dele, também o próximo
function focusMonths() {
  const d = new Date(`${ctx.today()}T12:00:00`);
  const of = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
  const soon = new Date(d);
  soon.setDate(soon.getDate() + 7);
  return of(soon) === of(d) ? [of(d)] : [of(d), of(soon)];
}
const monthName = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });

/** Foco do mês: uma área que vem primeiro, com o passo mínimo combinado. */
function focusCard(all) {
  const saved = ctx.settings().growFocus || {};
  return focusMonths().map((ym) => {
    const f = saved[ym];
    const area = GROW_AREAS.find((a) => a[0] === f?.area);
    const n = area ? all.filter((x) => x.area === f.area && x.date.startsWith(ym)).length : 0;
    const status = area ? `<p class="grow-focus-now">🎯 Foco de ${monthName(ym)}: <b>${area[1]}</b></p>${f.step ? `<p class="lf-small">Passo mínimo: ${esc(f.step)}</p>` : ''}<p class="lf-small muted">${n} ${n === 1 ? 'registro' : 'registros'} no mês nesta área.</p>` : `<p class="lf-small">Qual área vem primeiro em ${monthName(ym)}?</p>`;
    return `<div class="card lf-card grow-focus" data-focus="${ym}">${status}<details class="grow-focus-edit" data-focusedit="${ym}"${ctx.focusOpen === ym ? ' open' : ''}><summary class="lf-small">${area ? 'Mudar o foco' : 'Escolher o foco'}</summary><form class="lf-row lf-wrap" data-focus-set="${ym}"><select class="input" name="area" aria-label="Área em foco em ${monthName(ym)}"><option value="">Sem foco</option>${GROW_AREAS.map(([k, t]) => `<option value="${k}"${f?.area === k ? ' selected' : ''}>${t}</option>`).join('')}</select><input class="input" name="step" placeholder="Passo mínimo (ex.: 10 min por dia)" maxlength="80" value="${esc(f?.step || '')}" autocomplete="off" aria-label="Passo mínimo do foco"><button class="btn btn-sm">Salvar foco</button></form></details></div>`;
  }).join('');
}

/** Semanas seguidas (segunda a domingo) com pelo menos um registro na área. */
function weekStreak(mine) {
  const monday = (d) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const id = (x) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const weeks = new Set(mine.map((x) => id(monday(x.date))));
  const w = monday(ctx.today());
  const thisWeek = weeks.has(id(w));
  if (!thisWeek) w.setDate(w.getDate() - 7);
  let n = 0;
  while (weeks.has(id(w))) { n += 1; w.setDate(w.getDate() - 7); }
  if (n < 2) return '';
  return `<p class="lf-small grow-weeks">🔗 <b>${n} semanas seguidas</b> com registro${thisWeek ? '' : ' · registre esta semana para não quebrar'}</p>`;
}

/** Ações pequenas por área: o toque só preenche o campo, quem salva é a pessoa. */
const GROW_SUG = {
  patrimonio: ['Guardar um valor', 'Revisar os gastos', 'Pagar uma parcela'],
  pessoal: ['Ligar para alguém', 'Arrumar um canto da casa', 'Passar um tempo sem celular'],
  fisico: ['Caminhar 20 minutos', 'Treino curto', 'Dormir no horário'],
  hobbies: ['30 minutos do hobby', 'Testar algo novo', 'Organizar o material'],
  profissional: ['Aprender algo do trabalho', 'Pedir um feedback', 'Falar com um contato'],
  idiomas: ['10 minutos de conversação', 'Revisar palavras', 'Assistir um vídeo no idioma'],
  cursos: ['Fazer uma aula', 'Revisar anotações', 'Praticar um exercício'],
  livros: ['Ler 10 páginas', 'Anotar uma ideia', 'Terminar um capítulo'],
};

/** Áreas que já tiveram registro e estão há 21 dias ou mais paradas. */
function stalled(all) {
  const now = new Date(`${ctx.today()}T12:00:00`);
  const list = GROW_AREAS.map(([key, name]) => {
    const last = all.filter((x) => x.area === key).map((x) => x.date).sort().pop();
    return last ? { key, name, days: Math.round((now - new Date(`${last}T12:00:00`)) / 86400000) } : null;
  }).filter((x) => x && x.days >= 21).sort((a, b) => b.days - a.days);
  if (!list.length) return '';
  return `<div class="card lf-card grow-stalled"><h3>⏸️ Áreas paradas</h3><p class="muted lf-small">Sem registro há 3 semanas ou mais. Um passo pequeno já retoma.</p><div class="grow-sug">${list.map((x) => `<button type="button" class="grow-chip" data-stalled="${x.key}">${x.name} · ${x.days} dias</button>`).join('')}</div></div>`;
}

function card([key, name, ex], all, ym) {
  const mine = all.filter((x) => x.area === key);
  const now = mine.filter((x) => x.date.startsWith(ym));
  const before = mine.filter((x) => x.date.startsWith(prevMonth(ym))).length;
  const min = now.reduce((a, x) => a + (x.min || 0), 0);
  const extra = auto(key, ym);
  const goal = goalsOf()[key] || 0;
  return `<details class="card lf-card grow-card" data-grow="${key}"${ctx.open === key ? ' open' : ''}><summary><b>${name}</b> <span class="muted lf-small">Nv ${areaLevel(key, mine).lv} · ${goal ? `${now.length}/${goal}${now.length >= goal ? ' ✓' : ''}` : now.length} no mês${min ? ` · ${min} min` : ''}${before ? ` · mês passado: ${before}` : ''}</span></summary>
    ${goal ? `<div class="grow-bar" role="img" aria-label="${now.length} de ${goal} no mês"><i style="width:${Math.min(100, Math.round((now.length / goal) * 100))}%"></i></div>` : ''}
    ${key === 'patrimonio' ? wealth() + saving() : ''}${key === 'idiomas' ? languages() + study(mine) + words() : ''}${key === 'cursos' ? courses() : ''}${key === 'livros' ? reading() : ''}${key === 'hobbies' ? hobbies(mine) : ''}${key === 'pessoal' ? relations() + experiences() : ''}${key === 'profissional' ? career() + skills() + network() : ''}${key === 'fisico' ? training() + body() + records() : ''}
    ${extra ? `<p class="lf-small">🔗 ${extra}</p>` : ''}
    ${weekStreak(mine)}
    ${linkedGoals(ctx.settings(), key).map((g) => `<button type="button" class="grow-mark grow-year" data-lf="tab" data-v="metasp" data-meta-go="ano">${g.icon} ${esc(g.text)} <small class="muted">meta 2027 · ${g.pct}%</small></button>`).join('')}
    <div class="grow-sug" role="group" aria-label="Sugestões">${(GROW_SUG[key] || []).map((t) => `<button type="button" class="grow-chip" data-sug="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <form class="lf-row lf-wrap" data-grow-add="${key}"><input class="input" name="what" placeholder="${ex}" maxlength="90" required autocomplete="off" autocapitalize="sentences" aria-label="O que você fez"><input class="input lf-in-num" name="min" inputmode="numeric" placeholder="min" autocomplete="off" aria-label="Minutos (opcional)"><button class="btn btn-sm btn-primary" type="submit">Registrar</button></form>
    ${mine.slice(0, 5).map((x) => `<div class="grow-log"><span><small class="muted">${x.date.slice(8)}/${x.date.slice(5, 7)}</small> ${esc(x.what)}${x.min ? ` <small class="muted">${x.min} min</small>` : ''}</span><button type="button" class="icon-btn" data-grow-del="${esc(x.id)}" aria-label="Apagar registro">✕</button></div>`).join('')}
    <label class="lf-goal"><span>Meta de registros por mês</span><input class="input lf-in-num" inputmode="numeric" data-grow-goal="${key}" value="${goal || ''}" placeholder="0"></label>
    ${levelLine(key, mine)}
  </details>`;
}

const goalsOf = () => ctx.settings().growGoals || {};

/** Cartão do Hoje: o foco do mês corrente, se houver, com os registros do mês. */
export function focusToday({ settings, items, today }) {
  const ym = today.slice(0, 7);
  const f = settings.growFocus?.[ym];
  const area = GROW_AREAS.find((a) => a[0] === f?.area);
  if (!area) return '';
  const done = items.some((x) => x.type === 'grow' && x.area === f.area && x.date === today);
  return `<button type="button" class="card lf-insight lf-ppl grow-today" data-lf="tab" data-v="crescer">🎯 Foco do mês: <b>${area[1]}</b>${f.step ? ` · ${esc(f.step)}` : ''} <span class="muted">${done ? '✓ registrado hoje' : '· ainda sem registro hoje'}</span> →</button>`;
}

/** Bloco da aba Semana: registros por área na semana, comparados com a anterior, e resultados do trimestre. */
export function growWeek({ items }, keys, prevKeys) {
  const all = items();
  const inW = (ks) => all.filter((x) => x.type === 'grow' && x.date >= ks[0] && x.date <= ks[6]);
  const cur = inW(keys);
  const prev = inW(prevKeys);
  const n = (list, k) => list.filter((x) => x.area === k).length;
  const rows = GROW_AREAS.filter(([k]) => n(cur, k) || n(prev, k)).map(([k, label]) => `<li>${label}: <b>${n(cur, k)}</b> <span class="muted">(anterior ${n(prev, k)})</span></li>`).join('');
  const d = keys[6];
  const qid = `qp-${d.slice(0, 4)}-${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
  const goals = all.find((x) => x.type === 'qplan' && x.id === qid)?.goals || [];
  const q = goals.length ? `<p class="lf-small">Trimestre: ${goals.filter((g) => g.done).length} de ${goals.length} resultados feitos.</p>` : '';
  return `<section class="card lf-card grow-week"><h3>🌱 Crescimento da semana</h3>${rows ? `<ul>${rows}</ul>` : '<p class="muted lf-small">Sem registros de crescimento nesta semana nem na anterior.</p>'}${q}<button type="button" class="btn btn-sm" data-lf="tab" data-v="crescer">Abrir o Crescer →</button></section>`;
}

/** Seção "Crescimento" do relatório: registros e tempo por área no período, e cursos concluídos. */
export function growReport({ items }, from, to, byMonth) {
  const all = items();
  const inP = (d) => d && d >= from && d <= to;
  const recs = all.filter((x) => x.type === 'grow' && inP(x.date));
  const rows = GROW_AREAS.map(([k, label]) => {
    const l = recs.filter((x) => x.area === k);
    const min = l.reduce((a, x) => a + (Number(x.min) || 0), 0);
    return l.length ? `<li>${label}: <b>${l.length}</b> ${l.length === 1 ? 'registro' : 'registros'}${min ? ` · ${min} min` : ''}</li>` : '';
  }).join('');
  const done = all.filter((x) => x.type === 'course' && inP(x.doneDate)).map((x) => `<li>🎓 Concluiu <b>${esc(x.name)}</b></li>`).join('');
  let months = '';
  if (byMonth && recs.length) {
    const per = {};
    recs.forEach((x) => { const m = x.date.slice(0, 7); per[m] = (per[m] || 0) + 1; });
    const keys = Object.keys(per).sort();
    const nm = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });
    const top = Math.max(...Object.values(per));
    const best = keys.filter((m) => per[m] === top);
    months = `<p>Por mês: ${keys.map((m) => `${nm(m)} ${per[m]}`).join(' · ')}</p>${keys.length > 1 ? `<p>${best.length === 1 ? `Mês mais ativo: <b>${nm(best[0])}</b>` : `${best.length} meses empatados com <b>${top}</b> registros`}</p>` : ''}`;
  }
  return rows || done ? `<h2>Crescimento</h2><ul>${rows}${done}</ul>${months}` : '';
}

let pending = null;
/** Pede para um cartão abrir na próxima vez que o Crescer for desenhado (atalhos de fora da Vida). */
export function openArea(key) { pending = key; }

export function growSection(c) {
  ctx = { ...c, open: pending || ctx?.open, typesOpen: ctx?.typesOpen, prOpen: ctx?.prOpen, wordsOpen: ctx?.wordsOpen, focusOpen: ctx?.focusOpen, cmpOpen: ctx?.cmpOpen, qpOpen: ctx?.qpOpen, marksOpen: ctx?.marksOpen };
  if (pending) { const k = pending; pending = null; setTimeout(() => document.querySelector(`[data-grow="${k}"]`)?.scrollIntoView({ block: 'start' }), 150); }
  const ym = c.today().slice(0, 7);
  const all = logs();
  const active = new Set(all.filter((x) => x.date.startsWith(ym)).map((x) => x.area)).size;
  return `<p class="lf-small grow-sum"><b>${active}</b> de ${GROW_AREAS.length} áreas com registro neste mês. Toque numa área para registrar.</p>${focusCard(all)}${stalled(all)}${compare(all, ym)}${quarterCard()}${GROW_AREAS.map((a) => card(a, all, ym)).join('')}${all.length ? '<button type="button" class="btn btn-sm btn-ghost" data-lf="csvgrow">⬇️ Exportar registros (CSV)</button>' : ''}`;
}

document.addEventListener('change', async (e) => {
  if (ctx && e.target.matches?.('[data-acc-type]')) {
    const id = e.target.dataset.accType;
    ctx.open = 'patrimonio';
    ctx.typesOpen = true;
    e.target.blur();
    await ctx.saveSettings({ accountTypes: { ...(ctx.settings().accountTypes || {}), [id]: e.target.value } });
    return ctx.rerender();
  }
  if (ctx && e.target.matches?.('[data-wealth-goal]')) {
    // aceita 50000, 50.000 e 50.000,50
    const n = Number(String(e.target.value).replace(/[^\d,]/g, '').replace(',', '.')) || 0;
    ctx.open = 'patrimonio';
    e.target.blur();
    await ctx.saveSettings({ wealthGoal: n > 0 ? n : null });
    return ctx.rerender();
  }
  if (ctx && e.target.matches?.('[data-net-goal]')) {
    const n = Math.min(99, Math.max(0, parseInt(e.target.value, 10) || 0));
    ctx.open = 'profissional';
    e.target.blur();
    await ctx.saveSettings({ netGoal: n || null });
    return ctx.rerender();
  }
  const area = ctx && e.target.dataset?.growGoal;
  if (!area) return;
  const n = Math.min(999, Math.max(0, parseInt(e.target.value, 10) || 0));
  ctx.open = area;
  e.target.blur();
  await ctx.saveSettings({ growGoals: { ...goalsOf(), [area]: n } });
  ctx.rerender();
});

document.addEventListener('submit', async (e) => {
  if (ctx && e.target.matches?.('[data-focus-set]')) {
    e.preventDefault();
    const ym = e.target.dataset.focusSet;
    const area = e.target.elements.area.value;
    const step = e.target.elements.step.value.trim().slice(0, 80);
    const next = { ...(ctx.settings().growFocus || {}) };
    if (area) next[ym] = { area, step };
    else delete next[ym];
    document.activeElement?.blur();
    ctx.focusOpen = null;
    await ctx.saveSettings({ growFocus: next });
    ctx.rerender();
    return void ctx.toast?.(area ? '🎯 Foco definido' : 'Foco removido');
  }
  if (ctx && e.target.matches?.('[data-exp-new]')) {
    e.preventDefault();
    const t = e.target.elements.t.value.trim().slice(0, 80);
    if (!t) return;
    ctx.open = 'pessoal';
    document.activeElement?.blur();
    await ctx.save({ id: `ws-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'wish', date: ctx.today(), t, done: null });
    ctx.rerender();
    return void ctx.toast?.('🌱 Na lista');
  }
  if (ctx && e.target.matches?.('[data-qp-add]')) {
    e.preventDefault();
    const id = e.target.dataset.qpAdd;
    const t = e.target.elements.t.value.trim().slice(0, 90);
    const goals = planOf(id)?.goals || [];
    if (!t || goals.length >= 3) return;
    ctx.qpOpen = id;
    document.activeElement?.blur();
    await ctx.save({ id, type: 'qplan', date: ctx.today(), goals: [...goals, { t, area: e.target.elements.area.value, done: null }] });
    ctx.rerender();
    return void ctx.toast?.('🗓️ No plano');
  }
  if (ctx && e.target.matches?.('[data-skill-new]')) {
    e.preventDefault();
    const name = e.target.elements.name.value.trim().slice(0, 40);
    if (!name) return;
    if (skillList().some((s) => s.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'))) return void ctx.toast?.('Essa habilidade já está na lista.');
    ctx.open = 'profissional';
    document.activeElement?.blur();
    await ctx.save({ id: `sk-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'skill', date: ctx.today(), name, lv: 1, history: [{ date: ctx.today(), lv: 1 }] });
    ctx.rerender();
    return void ctx.toast?.('Começa em 1: toque na sua nota de hoje.');
  }
  if (ctx && e.target.matches?.('[data-career-add]')) {
    e.preventDefault();
    const t = e.target.elements.t.value.trim().slice(0, 120);
    const impact = e.target.elements.impact.value.trim().slice(0, 80);
    if (!t) return;
    ctx.open = 'profissional';
    document.activeElement?.blur();
    await ctx.save({ id: `cr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'career', date: ctx.today(), t, impact });
    ctx.rerender();
    ctx.celebrate?.();
    return void ctx.toast?.('💼 Conquista guardada');
  }
  if (ctx && e.target.matches?.('[data-mark-new]')) {
    e.preventDefault();
    const h = hobbyList().find((v) => v.id === e.target.dataset.markNew);
    const t = e.target.elements.t.value.trim().slice(0, 60);
    if (!h || !t) return;
    ctx.open = 'hobbies';
    ctx.marksOpen = h.id;
    document.activeElement?.blur();
    await ctx.save({ ...h, marks: [...(h.marks || []), { t, done: null }].slice(-30) });
    return ctx.rerender();
  }
  if (ctx && e.target.matches?.('[data-hobby-new]')) {
    e.preventDefault();
    const name = e.target.elements.name.value.trim().slice(0, 40);
    if (!name) return;
    if (hobbyList().some((h) => h.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'))) return void ctx.toast?.('Esse hobby já está na lista.');
    ctx.open = 'hobbies';
    document.activeElement?.blur();
    await ctx.save({ id: `hb-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'hobby', date: ctx.today(), name });
    ctx.rerender();
    return void ctx.toast?.('🎨 Hobby criado');
  }
  if (ctx && e.target.matches?.('[data-course-cert]')) {
    e.preventDefault();
    const x = courseList().find((v) => v.id === e.target.dataset.courseCert);
    if (!x) return;
    const hours = Math.min(2000, Math.max(0, Number(e.target.elements.hours.value.trim().replace(',', '.')) || 0));
    const cert = e.target.elements.cert.value.trim().slice(0, 300);
    if (cert && !/^https:\/\//i.test(cert)) return void ctx.toast?.('O link precisa começar com https://');
    ctx.open = 'cursos';
    document.activeElement?.blur();
    await ctx.save({ ...x, hours, cert });
    ctx.rerender();
    return void ctx.toast?.('🎓 Salvo');
  }
  if (ctx && e.target.matches?.('[data-course-add]')) {
    e.preventDefault();
    const name = e.target.elements.name.value.trim().slice(0, 60);
    const total = parseInt(e.target.elements.total.value, 10);
    if (!name || !(total > 0 && total <= 999)) return void ctx.toast?.('Informe o nome e o total de aulas (de 1 a 999).');
    ctx.open = 'cursos';
    document.activeElement?.blur();
    await ctx.save({ id: `cs-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'course', date: ctx.today(), name, total, done: 0 });
    ctx.rerender();
    return void ctx.toast?.('📘 Curso adicionado');
  }
  if (ctx && e.target.matches?.('[data-word-add]')) {
    e.preventDefault();
    const w = e.target.elements.w.value.trim().slice(0, 40);
    const meaning = e.target.elements.meaning.value.trim().slice(0, 80);
    if (!w || !meaning) return;
    if (vocab().some((x) => x.w.toLocaleLowerCase('pt-BR') === w.toLocaleLowerCase('pt-BR'))) return void ctx.toast?.('Essa palavra já está na sua lista.');
    ctx.open = 'idiomas';
    document.activeElement?.blur();
    await ctx.save({ id: `wd-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'word', date: ctx.today(), w, meaning, box: 0, due: ctx.today() });
    ctx.rerender();
    return void ctx.toast?.('📝 Palavra guardada');
  }
  if (ctx && e.target.matches?.('[data-lang-add]')) {
    e.preventDefault();
    const name = e.target.elements.name.value.trim().slice(0, 30);
    const level = e.target.elements.level.value;
    if (!name) return;
    const old = langs().find((l) => l.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'));
    ctx.open = 'idiomas';
    document.activeElement?.blur();
    if (old?.level === level) return void ctx.toast?.(`${old.name} já está em ${level}`);
    const up = old && level > old.level;
    await ctx.save({ id: old?.id || `lg-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'lang', date: ctx.today(), name: old?.name || name, level, history: [...(old?.history || []), { date: ctx.today(), level }] });
    ctx.rerender();
    if (up) ctx.celebrate?.();
    return void ctx.toast?.(up ? `🎉 ${old.name} subiu para ${level}!` : '🗣️ Nível salvo');
  }
  if (ctx && e.target.matches?.('[data-pr-add]')) {
    e.preventDefault();
    const f = e.target.elements;
    const name = f.name.value.trim().slice(0, 40);
    const v = Number(f.v.value.trim().replace(',', '.'));
    if (!name || !(v > 0)) return void ctx.toast?.('Informe o nome e uma marca maior que zero.');
    const same = ctx.items().filter((x) => x.type === 'pr' && x.unit === f.unit.value && x.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'));
    const lower = same.length ? !!same[0].lower : f.lower.checked;
    const record = same.length && (lower ? v < Math.min(...same.map((x) => x.v)) : v > Math.max(...same.map((x) => x.v)));
    ctx.open = 'fisico';
    ctx.prOpen = true;
    document.activeElement?.blur();
    await ctx.save({ id: `pr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'pr', date: ctx.today(), name, v, unit: f.unit.value, lower });
    ctx.rerender();
    if (record) ctx.celebrate?.();
    return void ctx.toast?.(record ? `🎉 Novo recorde em ${name}!` : '🏅 Marca anotada');
  }
  const area = ctx && e.target.dataset?.growAdd;
  if (!area) return;
  e.preventDefault();
  const what = e.target.elements.what.value.trim().slice(0, 90);
  if (!what) return;
  const min = Math.min(1440, Math.max(0, parseInt(e.target.elements.min.value, 10) || 0));
  ctx.open = area;
  document.activeElement?.blur();
  await ctx.save({ id: `gw-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'grow', date: ctx.today(), area, what, min });
  ctx.rerender();
  const done = goalsOf()[area] && logs().filter((x) => x.area === area && x.date.startsWith(ctx.today().slice(0, 7))).length === goalsOf()[area];
  if (done) ctx.celebrate?.();
  ctx.toast?.(done ? '🎉 Meta do mês batida!' : '🌱 Registrado');
});

document.addEventListener('click', async (e) => {
  const p = ctx && e.target.closest?.('[data-pr-del]');
  if (p) {
    if (!(await ctx.confirm({ title: 'Apagar a última marca?', message: 'As marcas anteriores continuam.', confirmLabel: 'Apagar' }))) return;
    ctx.open = 'fisico';
    ctx.prOpen = true;
    await ctx.del(p.dataset.prDel);
    return ctx.rerender();
  }
  const l = ctx && e.target.closest?.('[data-lang-del]');
  if (l) {
    if (!(await ctx.confirm({ title: 'Remover este idioma?', message: 'O nível e o histórico dele saem do painel.', confirmLabel: 'Remover' }))) return;
    ctx.open = 'idiomas';
    await ctx.del(l.dataset.langDel);
    return ctx.rerender();
  }
  const r = ctx && e.target.closest?.('[data-word-ok], [data-word-no]');
  if (r) {
    const ok = r.hasAttribute('data-word-ok');
    const x = vocab().find((v) => v.id === (r.dataset.wordOk || r.dataset.wordNo));
    if (!x || r.disabled) return;
    r.disabled = true;
    ctx.open = 'idiomas';
    const box = ok ? Math.min(GAPS.length, (x.box || 0) + 1) : 0;
    const gap = ok ? GAPS[box - 1] : 1;
    await ctx.save({ ...x, box, due: inDays(gap) });
    ctx.rerender();
    return void ctx.toast?.(gap === 1 ? 'Volta amanhã' : `Volta em ${gap} dias`);
  }
  const wd = ctx && e.target.closest?.('[data-word-del]');
  if (wd) {
    if (!(await ctx.confirm({ title: 'Apagar esta palavra?', message: 'Ela sai da sua lista de revisão.', confirmLabel: 'Apagar' }))) return;
    ctx.open = 'idiomas';
    ctx.wordsOpen = true;
    await ctx.del(wd.dataset.wordDel);
    return ctx.rerender();
  }
  const cs = ctx && e.target.closest?.('[data-course-step]');
  if (cs) {
    const x = courseList().find((v) => v.id === cs.dataset.courseStep);
    if (!x || cs.disabled) return;
    cs.disabled = true;
    ctx.open = 'cursos';
    const done = Math.min(x.total, Math.max(0, x.done + Number(cs.dataset.n)));
    const end = done >= x.total;
    // aulas feitas por dia, para a previsão de término
    const hist = [...(x.hist || [])];
    const at = hist.findIndex((h) => h.date === ctx.today());
    if (at >= 0) hist[at] = { date: ctx.today(), n: hist[at].n + done - x.done };
    else hist.push({ date: ctx.today(), n: done - x.done });
    await ctx.save({ ...x, done, doneDate: end ? ctx.today() : null, hist: hist.filter((h) => h.n > 0).slice(-60) });
    ctx.rerender();
    if (end) { ctx.celebrate?.(); ctx.toast?.(`🎓 Curso concluído: ${x.name}!`); }
    return;
  }
  const cd = ctx && e.target.closest?.('[data-course-del]');
  if (cd) {
    if (!(await ctx.confirm({ title: 'Remover este curso?', message: 'O progresso dele sai do painel.', confirmLabel: 'Remover' }))) return;
    ctx.open = 'cursos';
    await ctx.del(cd.dataset.courseDel);
    return ctx.rerender();
  }
  const ha = ctx && e.target.closest?.('[data-hobby-add]');
  if (ha) {
    const h = hobbyList().find((v) => v.id === ha.dataset.hobbyAdd);
    if (!h || ha.disabled) return;
    ha.disabled = true;
    const min = Number(ha.dataset.min);
    ctx.open = 'hobbies';
    await ctx.save({ id: `gw-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'grow', date: ctx.today(), area: 'hobbies', what: h.name, hobby: h.id, min });
    ctx.rerender();
    return void ctx.toast?.(`🎨 +${hm(min)} em ${h.name}`);
  }
  const mk = ctx && e.target.closest?.('[data-mark]');
  if (mk) {
    const h = hobbyList().find((v) => v.id === mk.dataset.mark);
    const i = Number(mk.dataset.i);
    if (!h || !h.marks?.[i] || mk.disabled) return;
    mk.disabled = true;
    const done = h.marks[i].done ? null : ctx.today();
    ctx.open = 'hobbies';
    ctx.marksOpen = h.id;
    await ctx.save({ ...h, marks: h.marks.map((m, n) => (n === i ? { ...m, done } : m)) });
    ctx.rerender();
    if (done) { ctx.celebrate?.(); ctx.toast?.('🏁 Marco alcançado!'); }
    return;
  }
  const hd = ctx && e.target.closest?.('[data-hobby-del]');
  if (hd) {
    if (!(await ctx.confirm({ title: 'Remover este hobby?', message: 'Os marcos saem junto; o tempo registrado continua no histórico.', confirmLabel: 'Remover' }))) return;
    ctx.open = 'hobbies';
    await ctx.del(hd.dataset.hobbyDel);
    return ctx.rerender();
  }
  if (ctx && e.target.closest?.('[data-career-copy]')) {
    try {
      await navigator.clipboard.writeText(careerList().map(careerLine).join('\n'));
      ctx.toast?.('📋 Copiado');
    } catch {
      ctx.toast?.('Não deu para copiar neste navegador.');
    }
    return;
  }
  const cr = ctx && e.target.closest?.('[data-career-del]');
  if (cr) {
    if (!(await ctx.confirm({ title: 'Apagar esta conquista?', message: 'Não dá para desfazer.', confirmLabel: 'Apagar' }))) return;
    ctx.open = 'profissional';
    await ctx.del(cr.dataset.careerDel);
    return ctx.rerender();
  }
  const sk = ctx && e.target.closest?.('[data-skill]');
  if (sk) {
    const s = skillList().find((v) => v.id === sk.dataset.skill);
    const lv = Number(sk.dataset.lv);
    if (!s || s.lv === lv || sk.disabled) return;
    sk.disabled = true;
    ctx.open = 'profissional';
    // no dia em que foi criada, a primeira nota escolhida é o ponto de partida
    const fresh = s.date === ctx.today() && (s.history || []).length === 1 && s.history[0].lv === 1;
    const history = [...(s.history || []).filter((h) => h.date !== ctx.today()), { date: ctx.today(), lv }];
    await ctx.save({ ...s, lv, history: history.slice(-60) });
    ctx.rerender();
    if (lv > s.lv && !fresh) ctx.toast?.(`📈 ${s.name}: ${lv}/5`);
    return;
  }
  const sd = ctx && e.target.closest?.('[data-skill-del]');
  if (sd) {
    if (!(await ctx.confirm({ title: 'Remover esta habilidade?', message: 'A nota e o histórico dela saem do painel.', confirmLabel: 'Remover' }))) return;
    ctx.open = 'profissional';
    await ctx.del(sd.dataset.skillDel);
    return ctx.rerender();
  }
  const qb = ctx && e.target.closest?.('[data-qp], [data-qp-del]');
  if (qb) {
    const del = qb.hasAttribute('data-qp-del');
    const id = del ? qb.dataset.qpDel : qb.dataset.qp;
    const i = Number(qb.dataset.i);
    const plan = planOf(id);
    if (!plan?.goals?.[i] || qb.disabled) return;
    if (del && !(await ctx.confirm({ title: 'Apagar este resultado?', message: 'Ele sai do plano do trimestre.', confirmLabel: 'Apagar' }))) return;
    qb.disabled = true;
    ctx.qpOpen = id;
    const done = !del && !plan.goals[i].done ? ctx.today() : null;
    await ctx.save({ ...plan, goals: del ? plan.goals.filter((_, n) => n !== i) : plan.goals.map((g, n) => (n === i ? { ...g, done } : g)) });
    ctx.rerender();
    if (done) { ctx.celebrate?.(); ctx.toast?.('🏁 Resultado alcançado!'); }
    return;
  }
  const ex = ctx && e.target.closest?.('[data-exp], [data-exp-del]');
  if (ex) {
    const del = ex.hasAttribute('data-exp-del');
    const x = expList().find((v) => v.id === (del ? ex.dataset.expDel : ex.dataset.exp));
    if (!x || ex.disabled) return;
    ctx.open = 'pessoal';
    if (del) {
      if (!(await ctx.confirm({ title: 'Apagar esta experiência?', message: 'Ela sai da sua lista.', confirmLabel: 'Apagar' }))) return;
      await ctx.del(x.id);
      return ctx.rerender();
    }
    ex.disabled = true;
    const done = x.done ? null : ctx.today();
    await ctx.save({ ...x, done });
    ctx.rerender();
    if (done) { ctx.celebrate?.(); ctx.toast?.('🎉 Vivido!'); }
    return;
  }
  const rt = ctx && e.target.closest?.('[data-rel-talk]');
  if (rt) {
    const p = closeOnes().find((v) => v.id === rt.dataset.relTalk);
    if (!p || rt.disabled) return;
    rt.disabled = true;
    ctx.open = 'pessoal';
    await ctx.save({ ...p, last: ctx.today(), log: (p.log || []).concat({ date: ctx.today(), note: '' }).slice(-50) });
    ctx.rerender();
    return void ctx.toast?.(`💬 Contato com ${p.name} registrado.`);
  }
  const b = ctx && e.target.closest?.('[data-grow-del]');
  if (!b) return;
  if (!(await ctx.confirm({ title: 'Apagar este registro?', message: 'Ele sai do painel Crescimento.', confirmLabel: 'Apagar' }))) return;
  ctx.open = b.closest('[data-grow]')?.dataset.grow;
  await ctx.del(b.dataset.growDel);
  ctx.rerender();
});

// lembra o cartão aberto, para uma atualização da tela não fechá-lo
document.addEventListener('toggle', (e) => {
  if (ctx && e.target.matches?.('[data-gcompare]')) ctx.cmpOpen = e.target.open;
  const fe = ctx && e.target.dataset?.focusedit;
  if (fe) ctx.focusOpen = e.target.open ? fe : null;
  const qp = ctx && e.target.dataset?.qplan;
  if (qp) ctx.qpOpen = e.target.open ? qp : null;
  const marks = ctx && e.target.dataset?.marks;
  if (marks) ctx.marksOpen = e.target.open ? marks : null;
  const key = ctx && e.target.dataset?.grow;
  if (!key) return;
  if (e.target.open) ctx.open = key;
  else if (ctx.open === key) ctx.open = null;
}, true);

document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-sug]');
  const input = b?.closest('[data-grow]')?.querySelector('[data-grow-add] [name=what]');
  if (!input) return;
  input.value = b.dataset.sug;
  input.focus();
});

document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-stalled]');
  const el = b && document.querySelector(`[data-grow="${b.dataset.stalled}"]`);
  if (!el) return;
  el.open = true;
  el.scrollIntoView({ block: 'start', behavior: 'smooth' });
});
