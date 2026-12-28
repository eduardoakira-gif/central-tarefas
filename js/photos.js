// Fotos mensais do corpo (frente e lado). Ficam SÓ neste aparelho (IndexedDB), nunca vão ao servidor.
let cache = null, loading = false, ctx = null;
const ui = { a: null, b: null, month: null };

const db = () => new Promise((ok, fail) => {
  const r = indexedDB.open('ct-body-photos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'm' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
async function op(mode, fn) {
  const d = await db();
  return new Promise((ok, fail) => {
    const tx = d.transaction('p', mode);
    const req = fn(tx.objectStore('p'));
    tx.oncomplete = () => { d.close(); ok(req && req.result); };
    tx.onerror = tx.onabort = () => { d.close(); fail(tx.error); };
  });
}
async function load() {
  loading = true;
  try { cache = (await op('readonly', (s) => s.getAll())).sort((x, y) => x.m.localeCompare(y.m)); } catch { cache = []; }
  loading = false;
  ctx.rerender();
}

/** Reduz a foto (respeitando a rotação da câmera) para ocupar pouco espaço. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

const thisMonth = () => ctx.today().slice(0, 7);
const label = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
const VIEWS = [['front', 'Frente'], ['side', 'Lado']];

export function photoCard(c) {
  ctx = c;
  if (!cache) { if (!loading) load(); return ''; }
  const month = ui.month || thisMonth();
  const cur = cache.find((x) => x.m === month) || {};
  const slot = ([k, n]) => `<div class="ph-slot">${cur[k] ? `<img src="${cur[k]}" alt="${n} em ${label(month)}">` : '<div class="ph-empty">📷</div>'}<label class="btn btn-sm">${cur[k] ? 'Trocar' : 'Enviar'} ${n.toLowerCase()}<input type="file" accept="image/*" data-ph="${k}" hidden></label></div>`;
  const has = cache.find((x) => x.m === thisMonth());
  let compare = '';
  if (cache.length >= 2) {
    const a = cache.find((x) => x.m === ui.a) || cache[0];
    const b = cache.find((x) => x.m === ui.b) || cache[cache.length - 1];
    const pick = (key, sel) => `<select class="input" data-ph-pick="${key}" aria-label="${key === 'a' ? 'Antes' : 'Depois'}">${cache.map((x) => `<option value="${x.m}"${x.m === sel.m ? ' selected' : ''}>${label(x.m)}</option>`).join('')}</select>`;
    const wa = ctx.weightOf(a.m), wb = ctx.weightOf(b.m);
    compare = `<h4 class="lf-sec">Comparar</h4><div class="ph-grid">${pick('a', a)}${pick('b', b)}</div>
      ${wa && wb ? `<p class="lf-small">⚖️ ${String(wa).replace('.', ',')} kg → <b>${String(wb).replace('.', ',')} kg</b></p>` : ''}
      ${VIEWS.map(([k, n]) => (a[k] || b[k] ? `<p class="lf-small"><b>${n}</b></p><div class="ph-grid">${[a, b].map((x) => (x[k] ? `<img src="${x[k]}" alt="${n} em ${label(x.m)}">` : '<div class="ph-empty">sem foto</div>')).join('')}</div>` : '')).join('')}`;
  }
  return `<section class="card lf-card ph-card">
    <h3>📸 Fotos do corpo, mês a mês</h3>
    <p class="muted lf-small">Para comparar bem: mesma luz, mesma distância, mesma pose e, se der, o mesmo horário.</p>
    ${!has || !has.front || !has.side ? `<p class="lf-small">📅 Faltam as fotos de <b>${label(thisMonth())}</b>.</p>` : `<p class="lf-small">✅ Fotos deste mês em dia.</p>`}
    <label class="lf-small">Mês das fotos <input class="input" type="month" data-ph-month value="${month}" max="${thisMonth()}"></label>
    <div class="ph-grid">${VIEWS.map(slot).join('')}</div>
    ${compare}
    ${cur.m ? `<div class="lf-row lf-wrap"><button type="button" class="btn btn-sm btn-ghost" data-ph-act="save">⬇️ Salvar cópia</button><button type="button" class="btn btn-sm btn-ghost" data-ph-act="del">🗑️ Apagar ${label(month)}</button></div>` : ''}
    <p class="muted lf-small">🔒 Ficam só neste aparelho e navegador, sem ir para o servidor. Se limpar os dados do navegador ou trocar de celular, elas somem: guarde as originais na galeria.</p>
  </section>`;
}

/** Lembrete no Hoje: só para quem já começou a registrar fotos e ainda não fez as do mês. */
export function photoDue(c) {
  ctx = c;
  if (!cache) { if (!loading) load(); return ''; }
  if (!cache.length) return '';
  const cur = cache.find((x) => x.m === thisMonth());
  if (cur?.front && cur?.side) return '';
  return `<button type="button" class="card lf-insight lf-ppl photo-due" data-lf="tab" data-v="metasp" data-meta-go="corpo" data-ph-go>📸 Faltam as fotos do corpo de <b>${label(thisMonth())}</b> →</button>`;
}
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-ph-go]')) setTimeout(() => document.querySelector('.ph-card')?.scrollIntoView({ block: 'start' }), 300);
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (!el.matches || !ctx) return;
  if (el.matches('[data-ph-month]')) { ui.month = el.value && el.value <= thisMonth() ? el.value : null; el.blur(); return ctx.rerender(); }
  if (el.matches('[data-ph-pick]')) { ui[el.dataset.phPick] = el.value; el.blur(); return ctx.rerender(); }
  if (!el.matches('[data-ph]') || !el.files[0]) return;
  const m = ui.month || thisMonth();
  try {
    const data = await shrink(el.files[0]);
    const rec = Object.assign({ m }, cache.find((x) => x.m === m), { [el.dataset.ph]: data });
    await op('readwrite', (s) => s.put(rec));
    ctx.toast('📸 Foto salva neste aparelho.');
    await load();
  } catch { ctx.toast('Não consegui ler essa foto. Tente outra, em JPG ou PNG.'); }
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-ph-act]');
  if (!b || !ctx) return;
  const m = ui.month || thisMonth();
  const cur = cache.find((x) => x.m === m);
  if (!cur) return;
  if (b.dataset.phAct === 'save') {
    for (const [k, n] of VIEWS) {
      if (!cur[k]) continue;
      const a = document.createElement('a');
      a.href = cur[k];
      a.download = `corpo-${m}-${n.toLowerCase()}.jpg`;
      a.click();
    }
    return;
  }
  if (await ctx.confirm({ title: `Apagar as fotos de ${label(m)}?`, message: 'Elas só existem neste aparelho e não dá para recuperar.', confirmLabel: 'Apagar' })) {
    await op('readwrite', (s) => s.delete(m));
    await load();
  }
});
