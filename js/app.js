import { analyzePrimers } from './analysis.js';
import { designPrimers, DEFAULT_DESIGN, pairsToCsv, validateSettings } from './design.js';
import { evaluateEntryPool, summarizePool } from './evaluate.js';
import { POOL_SETTINGS, designRanked } from './rerank.js';
import { runPrimer3, CONDITION_TEXT } from './primer3.js';
import { cleanSequence } from './seq.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f1 = (v) => (v === null || v === undefined || Number.isNaN(v) ? '–' : Number(v).toFixed(1));
const f2 = (v) => (v === null || v === undefined || Number.isNaN(v) ? '–' : Number(v).toFixed(2));

let dataset = [];
let custom = JSON.parse(localStorage.getItem('pcr-custom') || '[]');

/* ---------- 탭 ---------- */
const tabs = ['analysis', 'design', 'evaluation', 'about'];
function showTab(name) {
  for (const t of tabs) {
    $(`tab-${t}`).setAttribute('aria-selected', String(t === name));
    $(`panel-${t}`).hidden = t !== name;
  }
  history.replaceState(null, '', `#${name}`);
}
tabs.forEach((t) => $(`tab-${t}`).addEventListener('click', () => showTab(t)));
$('tab-analysis').parentElement.addEventListener('keydown', (e) => {
  const i = tabs.findIndex((t) => $(`tab-${t}`) === document.activeElement);
  if (i < 0 || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
  const n = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
  $(`tab-${tabs[n]}`).focus();
  showTab(tabs[n]);
});

/* ---------- 공통 렌더러 ---------- */
const msgs = (list, kind) => (list.length ? `<div class="msg ${kind}"><ul>${list.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>` : '');
const flagList = (flags) => `<ul class="flags">${flags.length ? flags.map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join('') : '<li class="ok">권장 기준을 벗어난 항목이 없어요.</li>'}</ul>`;

function mapHtml(len, items, prod) {
  const pct = (x) => ((x - 1) / len) * 100;
  const w = (a, b) => Math.max(((b - a + 1) / len) * 100, 0.8);
  const segs = items.map((it) => `<div class="seg ${it.cls}" style="left:${pct(it.start)}%;width:${w(it.start, it.end)}%" title="${esc(it.label)} ${it.start}–${it.end}"></div>`).join('');
  const bar = prod ? `<div class="prod" style="left:${pct(prod.start)}%;width:${w(prod.start, prod.end)}%"></div>` : '';
  return `<div class="map" role="img" aria-label="타깃 서열 위의 프라이머 위치"><div class="map-bar">${bar}${segs}</div><div class="map-scale"><span>1</span><span>${len.toLocaleString()} nt</span></div><div class="legend"><span class="dotf"></span>Forward (→)<span class="dotr"></span>Reverse (←)</div></div>`;
}

/* ---------- 기능 1 ---------- */
const AN_EX_ID = 'corman-e';
function oneCard(title, p) {
  const s = p.sites[0];
  const site = s ? `${s.start}–${s.end} (${s.exact ? '완전 일치' : `불일치 ${s.mismatches}개`})${p.sites.length > 1 ? ` 외 ${p.sites.length - 1}곳` : ''}` : '찾지 못함';
  return `<div class="card"><h3>${title}</h3><div class="seq" style="margin-bottom:6px">5′-${esc(p.seq)}-3′</div>
  <dl class="kv"><dt>길이</dt><dd>${p.length} nt</dd><dt>GC 함량</dt><dd>${f1(p.gc)} %</dd><dt>Tm</dt><dd>${f1(p.tm)} °C</dd>
  <dt>결합 위치</dt><dd>${site}</dd><dt>헤어핀 Tm</dt><dd>${f1(p.hairpin)} °C</dd><dt>호모다이머 Tm</dt><dd>전체 ${f1(p.selfAny)} °C · 3′ 말단 ${f1(p.selfEnd)} °C</dd></dl>
  ${flagList(p.flags)}</div>`;
}
async function runAnalysis() {
  const btn = $('an-run');
  btn.disabled = true;
  $('an-out').innerHTML = '<div class="card prog">Primer3 로 계산하는 중…</div>';
  try {
    const r = await analyzePrimers({ template: $('an-template').value, forward: $('an-f').value, reverse: $('an-r').value });
    if (r.errors.length) { $('an-out').innerHTML = msgs(r.errors, 'bad'); return; }
    const vtxt = { good: ['문제 없음', 'b-good'], warn: [`확인 필요 ${r.counts.warn}건`, 'b-warn'], bad: ['PCR 산물 예측 불가', 'b-bad'] }[r.verdict];
    const prod = r.products[0];
    const items = [];
    r.forward.sites.forEach((s) => items.push({ ...s, cls: 'f', label: 'Forward' }));
    r.reverse.sites.forEach((s) => items.push({ ...s, cls: 'r', label: 'Reverse' }));
    const size = prod ? `${prod.size} bp` : '–';
    const cross = r.primer3Size ? (r.primer3Size === prod.size ? `<span class="badge b-good">Primer3 계산과 일치</span>` : `<span class="badge b-bad">Primer3 계산(${r.primer3Size} bp)과 달라요</span>`) : '';
    $('an-out').innerHTML = `${msgs(r.warnings, 'warn')}
    <div class="card"><div class="summary"><div><div class="big">${size}</div><div class="hint">예상 PCR 산물 길이 ${cross}</div></div>
      <div><span class="badge ${vtxt[1]}">${vtxt[0]}</span><div class="hint">Tm 차이 ${f1(r.tmDiff)} °C · 헤테로다이머 Tm ${f1(r.hetero.any)} °C(3′ 말단 ${f1(r.hetero.end)} °C)</div></div></div>
      ${prod ? `<p class="hint" style="margin-top:10px">산물 범위: 타깃 서열의 ${prod.start}–${prod.end} (Forward 5′ 끝 → Reverse 5′ 끝)</p>` : ''}
      ${mapHtml(r.templateLength, items, prod)}
      ${flagList([...r.bindFlags, ...r.pairFlags])}
      <p class="hint">구조 경고 기준: Primer3 기본 상한 ${47} °C. 길이·GC·Tm 기준은 일반적인 권장 범위이며, 벗어나도 반드시 실패하는 것은 아니에요.</p></div>
    <div class="cols">${oneCard('Forward Primer', r.forward)}${oneCard('Reverse Primer', r.reverse)}</div>
    <p class="hint">${esc(CONDITION_TEXT)}. 결합 위치와 산물 길이는 이 프로그램이 직접 찾은 값이고, 정확히 일치할 때는 Primer3 의 산물 길이와 교차 확인해요.</p>`;
  } catch (e) {
    $('an-out').innerHTML = msgs([`분석 중 오류가 났어요: ${e.message}`], 'bad');
  } finally { btn.disabled = false; }
}

/* ---------- 기능 2 ---------- */
const DS_FIELDS = [
  ['minSize', '길이 최소(nt)'], ['optSize', '길이 최적(nt)'], ['maxSize', '길이 최대(nt)'], ['numReturn', '후보 개수'],
  ['minGc', 'GC 최소(%)'], ['maxGc', 'GC 최대(%)'], ['maxTmDiff', 'Tm 차이 상한(°C)'], ['productMin', '산물 최소(bp)'],
  ['minTm', 'Tm 최소(°C)'], ['optTm', 'Tm 최적(°C)'], ['maxTm', 'Tm 최대(°C)'], ['productMax', '산물 최대(bp)'],
];
function buildDsFields() {
  $('ds-fields').innerHTML = DS_FIELDS.map(([k, l]) => `<div><label for="ds-${k}">${l}</label><input id="ds-${k}" type="number" step="any" placeholder="${DEFAULT_DESIGN[k]}"></div>`).join('');
}
function readDsSettings() {
  const s = {};
  for (const [k] of DS_FIELDS) {
    const v = $(`ds-${k}`).value.trim();
    s[k] = v === '' ? DEFAULT_DESIGN[k] : Number(v);
  }
  return s;
}
let lastDesign = null;
function pairRowHtml(p, i, sel) {
  return `<tr class="clickable ${i === sel ? 'sel' : ''}" data-i="${i}" tabindex="0"><td class="num"><b>${p.rank}</b></td>
  <td class="seq">${esc(p.forward.seq)}</td><td class="seq">${esc(p.reverse.seq)}</td>
  <td class="num">${p.forward.length}/${p.reverse.length}</td><td class="num">${f1(p.forward.gc)}/${f1(p.reverse.gc)}</td>
  <td class="num">${f1(p.forward.tm)}/${f1(p.reverse.tm)}</td><td class="num">${p.productSize}</td>
  <td class="num">${f2(lastDesign.ranked ? p.score : p.penalty)}</td><td class="num">${f1(Math.max(p.forward.hairpin, p.reverse.hairpin))}</td><td class="num">${f1(p.complAny)}/${f1(p.complEnd)}</td></tr>`;
}
function renderDesign(sel = 0) {
  const d = lastDesign;
  if (!d) return;
  const p = d.pairs[sel];
  const items = [{ start: p.forward.start, end: p.forward.end, cls: 'f', label: 'Forward' }, { start: p.reverse.start, end: p.reverse.end, cls: 'r', label: 'Reverse' }];
  const prod = { start: p.forward.start, end: p.reverse.end };
  $('ds-out').innerHTML = `${msgs(d.warnings, 'warn')}
  <div class="card"><div class="summary"><div><div class="big">${d.pairs.length}쌍</div><div class="hint">${d.ranked ? `Primer3 통과 후보 ${d.poolPairs.toLocaleString()}쌍 중 선호도 점수 상위 (점수가 클수록 논문 프라이머와 비슷한 특성)` : 'Primer3 가 반환한 후보 (순위 = Primer3 쌍 penalty 낮은 순)'}</div></div></div>
  ${mapHtml(d.templateLength, items, prod)}
  <p class="hint">선택한 후보: ${p.rank}위 · 산물 ${p.forward.start}–${p.reverse.end} · 아래 표의 행을 눌러 바꿀 수 있어요.</p>
  <div class="tablewrap"><table><thead><tr><th class="num">순위</th><th>Forward (5′→3′)</th><th>Reverse (5′→3′)</th><th class="num">길이 F/R</th><th class="num">GC% F/R</th><th class="num">Tm °C F/R</th><th class="num">산물 bp</th><th class="num">${d.ranked ? '선호도 점수' : 'Primer3 penalty'}</th><th class="num">헤어핀 Tm 최대</th><th class="num">쌍 다이머 Tm 전체/3′</th></tr></thead>
  <tbody>${d.pairs.map((x, i) => pairRowHtml(x, i, sel)).join('')}</tbody></table></div>
  <div class="actions"><button class="ghost" id="ds-csv" type="button">CSV 내려받기</button></div>
  <p class="hint">penalty 는 Primer3 가 계산한 값으로 낮을수록 설정한 최적 조건에 가까워요(실험 성공 확률이 아니에요). 헤어핀·다이머 Tm 은 Primer3 열역학 정렬 결과(°C)예요. ${esc(CONDITION_TEXT)}. 설정: 길이 ${d.settings.minSize}–${d.settings.maxSize}, GC ${d.settings.minGc}–${d.settings.maxGc}%, Tm ${d.settings.minTm}–${d.settings.maxTm} °C, 산물 ${d.settings.productMin}–${d.settings.productMax} bp, 쌍 Tm 차이 ≤ ${d.settings.maxTmDiff} °C.</p></div>`;
  $('ds-out').querySelectorAll('tr.clickable').forEach((tr) => {
    const go = () => renderDesign(Number(tr.dataset.i));
    tr.addEventListener('click', go);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  $('ds-csv').addEventListener('click', () => {
    const blob = new Blob(['\ufeff' + pairsToCsv(d.pairs)], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'primer_candidates.csv' });
    a.click();
    URL.revokeObjectURL(a.href);
  });
}
async function runDesign() {
  const btn = $('ds-run');
  btn.disabled = true;
  $('ds-out').innerHTML = '<div class="card prog">Primer3 로 설계하는 중…</div>';
  try {
    const ts = $('ds-ts').value.trim();
    const tl = $('ds-tl').value.trim();
    const target = ts && tl ? { start: Number(ts), length: Number(tl) } : null;
    let d;
    if ($('ds-ranked').checked) {
      const t = cleanSequence($('ds-template').value, { allowN: true, label: '타깃 DNA 서열' });
      const st = readDsSettings();
      const errs = t.error ? [t.error] : t.seq.length > 2000 ? ['선호도 점수 정렬은 서열 2,000 nt 이하에서만 쓸 수 있어요. 서열을 줄이거나 옵션을 꺼 주세요.'] : validateSettings(st);
      if (errs.length) { $('ds-out').innerHTML = msgs(errs, 'bad'); return; }
      if (!models) models = await (await fetch('data/model.json')).json();
      const r = await designRanked(t.seq, st, models.final, st.numReturn);
      d = { errors: [], warnings: [...t.warnings, ...(r.truncated ? ['후보가 너무 많아 일부만 사용했어요. 서열을 줄이면 더 정확해요.'] : [])], templateLength: t.seq.length, settings: st, pairs: r.pairs, poolPairs: r.poolPairs, ranked: true, explain: '' };
      if (target) d.warnings.push('선호도 정렬에서는 “반드시 포함할 구간” 설정을 쓰지 않아요.');
    } else d = await designPrimers($('ds-template').value, readDsSettings(), { target });
    if (d.errors.length) { $('ds-out').innerHTML = msgs(d.errors, 'bad'); return; }
    if (!d.pairs.length) {
      $('ds-out').innerHTML = msgs(['조건을 만족하는 프라이머 쌍을 찾지 못했어요. Tm·GC 범위나 산물 길이 범위를 넓혀 보세요.'], 'warn') + `<div class="card"><h3>Primer3 가 제외한 이유</h3><pre class="seq" style="white-space:pre-wrap">${esc(d.explain)}</pre></div>`;
      return;
    }
    lastDesign = d;
    renderDesign(0);
  } catch (e) {
    $('ds-out').innerHTML = msgs([`설계 중 오류가 났어요: ${e.message}`], 'bad');
  } finally { btn.disabled = false; }
}

/* ---------- 기능 3 ---------- */
let models = null;
const allEntries = () => [...dataset, ...custom];
function renderDataTable() {
  const rows = allEntries();
  $('ev-count').textContent = `(${rows.length}개)`;
  $('ev-data').innerHTML = `<thead><tr><th>이름</th><th>Forward (논문)</th><th>Reverse (논문)</th><th>타깃</th><th>출처·근거</th></tr></thead><tbody>${rows.map((e) => `<tr><td>${esc(e.name)}</td><td class="seq">${esc(e.forward)}</td><td class="seq">${esc(e.reverse)}</td><td>${esc(e.targetLabel || '직접 입력')}<br><small>${cleanSequence(e.template, { allowN: true }).seq.length.toLocaleString()} nt</small></td><td>${esc(e.reference)}${e.evidence ? `<br><small>${esc(e.evidence)}</small>` : ''}</td></tr>`).join('')}</tbody>`;
}
const pct = (v) => (v === null || v === undefined ? '–' : v < 10 ? v.toFixed(1) + '%' : v.toFixed(0) + '%');
function methodCard(title, m, n) {
  if (!m) return '';
  const w = (p) => `${m.within[p]}/${m.n}`;
  return `<div class="card"><h3>${title}</h3><div class="stats">
    <div class="stat"><b>${m.top[1]}/${m.n}</b><span>Top-1 (${(100 * m.top[1] / m.n).toFixed(1)}%)</span></div>
    <div class="stat"><b>${m.top[5]}/${m.n}</b><span>Top-5 (${(100 * m.top[5] / m.n).toFixed(1)}%)</span></div>
    <div class="stat"><b>${m.top[10]}/${m.n}</b><span>Top-10 (${(100 * m.top[10] / m.n).toFixed(1)}%)</span></div>
    <div class="stat"><b>${pct(m.medianPct)}</b><span>논문 쌍 순위의 중앙값(전체 후보 중 상위 %, 작을수록 좋음)</span></div></div>
    <p class="hint">전체 후보의 상위 1% 안 ${w(1)} · 5% 안 ${w(5)} · 10% 안 ${w(10)} · 25% 안 ${w(25)} (무작위로 정렬하면 각각 평균 1·5·10·25% 정도)</p></div>`;
}
function renderPoolSummary(sum, title, note) {
  return `<div class="card"><h3>${title}</h3><p>평가에 사용한 논문 프라이머 쌍 <b>${sum.valid}</b>쌍${sum.outOfPool ? ` (후보 풀에 논문 프라이머가 없어 제외 ${sum.outOfPool}쌍)` : ''}. ${note || ''}</p></div>
  <div class="cols">${methodCard('Primer3 기본 순위', sum.primer3)}${methodCard('선호도 점수 순위', sum.learned)}</div>`;
}
const rk = (x) => (x ? `<b>${x.rank.toLocaleString()}</b>위<br><small>상위 ${pct(x.percentile)}</small>` : '–');
function poolTable(results) {
  return `<div class="tablewrap"><table><thead><tr><th>이름</th><th>논문 Forward / Reverse</th><th class="num">후보 쌍 수</th><th>Primer3 기본 순위</th><th>선호도 점수 순위</th></tr></thead><tbody>
  ${results.map((r) => r.status !== 'ok' ? `<tr><td>${esc(r.name)}</td><td class="seq">${esc(r.forward)}<br>${esc(r.reverse)}</td><td colspan="3"><span class="badge b-warn">평가 제외</span> ${r.status === 'outOfPool' ? '논문 프라이머가 Primer3 통과 후보에 없어요(Tm·GC·길이 범위 밖이거나 구조 기준 초과).' : esc(r.message || '')}</td></tr>` : `<tr class="${r.learned && r.learned.rank <= 10 ? 'hit' : ''}"><td>${esc(r.name)}</td><td class="seq">${esc(r.forward)}<br>${esc(r.reverse)}</td><td class="num">${r.poolPairs.toLocaleString()}</td><td>${rk(r.primer3)}</td><td>${rk(r.learned)}</td></tr>`).join('')}</tbody></table></div>`;
}
async function loadBenchmark() {
  try {
    const b = await (await fetch('data/benchmark_results.json')).json();
    $('ev-bench').innerHTML = `${renderPoolSummary(b.summary, `전체 벤치마크 (사전 계산, ${b.summary.total}쌍 중)`, `논문 ${b.numPapers}편에서 자동 수집한 쌍과 직접 확인한 13쌍이에요. 선호도 점수는 <b>평가하는 유전자를 빼고 학습한</b> 점수로만 순위를 매겼어요(5-겹 교차검증). 생성일 ${esc(b.generated)}.`)}
    <details class="card"><summary>항목별 결과 보기</summary>${poolTable(b.results)}</details>
    <div class="msg info">읽는 법: 두 방법 모두 무작위(중앙값 50%)보다 훨씬 위쪽에 두지만, 서열이 완전히 같은 쌍을 Top-10 안에 올리는 경우는 드물어요. 선호도 점수는 상위 5%·10% 안에 드는 쌍을 늘렸지만 Top-1/5/10 에서는 Primer3 기본 순위보다 낫지 않았어요. 서열이 완전히 같은지만 보는 평가예요. 순위가 낮은 쌍이 PCR 에서 실패한다는 뜻이 아니고, 이 수치는 실험 성공률이 아니에요. 논문 프라이머는 사람이 경험과 도구로 고른 것이라 “그 쌍을 얼마나 닮은 후보를 위쪽에 두는가”를 보는 참고 지표예요. 자동 수집한 쌍은 서열이 해당 RefSeq 에 정확히 한 쌍으로 결합하는 것만 확인했고 사람이 논문마다 읽어 확인하지는 않았어요.</div>`;
  } catch { $('ev-bench').innerHTML = ''; }
}
async function runEval() {
  const btn = $('ev-run');
  btn.disabled = true;
  try {
    if (!models) models = await (await fetch('data/model.json')).json();
    const entries = allEntries();
    const results = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      $('ev-prog').textContent = `계산 중 ${i + 1}/${entries.length}: ${e.name}`;
      await new Promise((r) => setTimeout(r, 0));
      const fold = models.foldOf[e.id];
      const model = fold === undefined ? models.final : models.folds[fold];
      const r = await evaluateEntryPool(e, model);
      if (fold === undefined) r.note = '학습에 쓰이지 않은 새 데이터';
      results.push(r);
    }
    const s = summarizePool(results);
    $('ev-out').innerHTML = `${renderPoolSummary(s, '실행 결과', '선호도 점수는 해당 유전자를 학습에서 뺀 모델을 썼어요. 내가 추가한 데이터는 전체 데이터로 학습한 모델을 써요.')}<div class="card">${poolTable(results)}</div>`;
    $('ev-prog').textContent = '';
  } catch (e) {
    $('ev-out').innerHTML = msgs([`평가 중 오류가 났어요: ${e.message}`], 'bad');
  } finally { btn.disabled = false; }
}
function addCustom() {
  const e = { id: `custom-${Date.now()}`, name: $('cu-name').value.trim() || '내 데이터', reference: $('cu-ref').value.trim() || '출처 미기재', template: $('cu-t').value, forward: $('cu-f').value, reverse: $('cu-r').value };
  const checks = [cleanSequence(e.template, { allowN: true, label: '타깃 서열' }), cleanSequence(e.forward, { label: 'Forward' }), cleanSequence(e.reverse, { label: 'Reverse' })];
  const bad = checks.find((c) => c.error);
  if (bad) { $('cu-msg').textContent = bad.error; return; }
  e.template = checks[0].seq; e.forward = checks[1].seq; e.reverse = checks[2].seq;
  custom.push(e);
  localStorage.setItem('pcr-custom', JSON.stringify(custom));
  $('cu-msg').textContent = '추가했어요. 이 브라우저에만 저장돼요.';
  renderDataTable();
}

/* ---------- 정보 탭 ---------- */
async function renderAbout() {
  try {
    const html = await (await fetch('data/about.html')).text();
    $('about').innerHTML = html;
  } catch { $('about').textContent = '설명을 불러오지 못했어요.'; }
}

/* ---------- 시작 ---------- */
async function init() {
  buildDsFields();
  $('ev-cond').textContent = `후보 풀 조건: 길이 ${POOL_SETTINGS.minSize}–${POOL_SETTINGS.maxSize} nt, Tm ${POOL_SETTINGS.minTm}–${POOL_SETTINGS.maxTm} °C, GC ${POOL_SETTINGS.minGc}–${POOL_SETTINGS.maxGc}%, 산물 ${POOL_SETTINGS.productMin}–${POOL_SETTINGS.productMax} bp, 쌍 Tm 차이 ≤ ${POOL_SETTINGS.maxTmDiff} °C. 모든 항목에 같은 조건이에요.`;
  try { dataset = (await (await fetch('data/eval_dataset.json')).json()).entries; } catch { dataset = []; }
  renderDataTable();
  renderAbout();
  loadBenchmark();
  const ex = dataset.find((e) => e.id === AN_EX_ID) || dataset[0];
  const loadEx = (prefix) => {
    if (!ex) return;
    const win = ex.exampleWindow ? ex.template.slice(ex.exampleWindow[0], ex.exampleWindow[1]) : ex.template;
    $(`${prefix}-template`).value = `>${ex.targetLabel}\n${win}`;
    if (prefix === 'an') { $('an-f').value = ex.forward; $('an-r').value = ex.reverse; }
  };
  $('an-example').addEventListener('click', () => loadEx('an'));
  $('ds-example').addEventListener('click', () => loadEx('ds'));
  $('an-run').addEventListener('click', runAnalysis);
  $('ds-run').addEventListener('click', runDesign);
  $('ds-reset').addEventListener('click', () => { buildDsFields(); $('ds-ts').value = ''; $('ds-tl').value = ''; });
  $('ev-run').addEventListener('click', runEval);
  $('cu-add').addEventListener('click', addCustom);
  const h = location.hash.slice(1);
  if (tabs.includes(h)) showTab(h);
  try {
    const t0 = performance.now();
    const { res } = await runPrimer3({ PRIMER_TASK: 'check_primers', SEQUENCE_PRIMER: 'GTAGCTAGCTCCAGTGGCAATTG', PRIMER_PICK_ANYWAY: 1, PRIMER_MIN_SIZE: 1 });
    $('engine').textContent = `Primer3 ${res.PRIMER_LEFT_0_TM ? '엔진 준비 완료' : '응답 이상'} (${Math.round(performance.now() - t0)} ms)`;
    $('engine').classList.add(res.PRIMER_LEFT_0_TM ? 'ok' : 'fail');
  } catch (e) {
    $('engine').textContent = 'Primer3 엔진을 불러오지 못했어요';
    $('engine').classList.add('fail');
  }
}
init();
