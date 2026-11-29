import { analyzePrimers } from './analysis.js';
import { designPrimers, DEFAULT_DESIGN, pairsToCsv } from './design.js';
import { evaluateAll, summarize, EVAL_DESIGN, KS, NEAR_TOL } from './evaluate.js';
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
  <td class="num">${f2(p.penalty)}</td><td class="num">${f1(Math.max(p.forward.hairpin, p.reverse.hairpin))}</td><td class="num">${f1(p.complAny)}/${f1(p.complEnd)}</td></tr>`;
}
function renderDesign(sel = 0) {
  const d = lastDesign;
  if (!d) return;
  const p = d.pairs[sel];
  const items = [{ start: p.forward.start, end: p.forward.end, cls: 'f', label: 'Forward' }, { start: p.reverse.start, end: p.reverse.end, cls: 'r', label: 'Reverse' }];
  const prod = { start: p.forward.start, end: p.reverse.end };
  $('ds-out').innerHTML = `${msgs(d.warnings, 'warn')}
  <div class="card"><div class="summary"><div><div class="big">${d.pairs.length}쌍</div><div class="hint">Primer3 가 반환한 후보 (순위 = Primer3 쌍 penalty 낮은 순)</div></div></div>
  ${mapHtml(d.templateLength, items, prod)}
  <p class="hint">선택한 후보: ${p.rank}위 · 산물 ${p.forward.start}–${p.reverse.end} · 아래 표의 행을 눌러 바꿀 수 있어요.</p>
  <div class="tablewrap"><table><thead><tr><th class="num">순위</th><th>Forward (5′→3′)</th><th>Reverse (5′→3′)</th><th class="num">길이 F/R</th><th class="num">GC% F/R</th><th class="num">Tm °C F/R</th><th class="num">산물 bp</th><th class="num">Primer3 penalty</th><th class="num">헤어핀 Tm 최대</th><th class="num">쌍 다이머 Tm 전체/3′</th></tr></thead>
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
    const d = await designPrimers($('ds-template').value, readDsSettings(), { target });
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
const allEntries = () => [...dataset, ...custom];
function renderDataTable() {
  const rows = allEntries();
  $('ev-count').textContent = `(${rows.length}개)`;
  $('ev-data').innerHTML = `<thead><tr><th>이름</th><th>Forward (논문)</th><th>Reverse (논문)</th><th>타깃</th><th>출처·근거</th></tr></thead><tbody>${rows.map((e) => `<tr><td>${esc(e.name)}</td><td class="seq">${esc(e.forward)}</td><td class="seq">${esc(e.reverse)}</td><td>${esc(e.targetLabel || '직접 입력')}<br><small>${cleanSequence(e.template, { allowN: true }).seq.length.toLocaleString()} nt</small></td><td>${esc(e.reference)}${e.evidence ? `<br><small>${esc(e.evidence)}</small>` : ''}</td></tr>`).join('')}</tbody>`;
}
function rankCell(r) { return r === null ? '<span class="badge b-bad">50위 안에 없음</span>' : `<span class="badge ${r <= 10 ? 'b-good' : 'b-warn'}">${r}위</span>`; }
async function runEval() {
  const btn = $('ev-run');
  btn.disabled = true;
  const scope = $('ev-scope').value;
  const flank = Math.max(0, Number($('ev-flank').value) || 0);
  try {
    const entries = allEntries();
    const results = await evaluateAll(entries, { scope, flank }, (i, n, e) => { $('ev-prog').textContent = e ? `계산 중 ${i + 1}/${n}: ${e.name}` : ''; });
    const s = summarize(results);
    const stat = (k) => { const x = s.rates[k]; return `<div class="stat"><b>${x.rate === null ? '–' : (x.rate * 100).toFixed(1) + '%'}</b><span>Top-${k} Inclusion Rate (${x.hit}/${x.n}쌍)</span></div>`; };
    $('ev-out').innerHTML = `<div class="card"><h3>평가 요약</h3>
    <div class="stats"><div class="stat"><b>${s.valid}</b><span>평가에 사용한 프라이머 쌍${s.excluded ? ` (제외 ${s.excluded})` : ''}</span></div>${KS.map(stat).join('')}</div>
    <p class="hint">조건: ${scope === 'full' ? '논문 타깃 서열 전체' : `증폭 구간 ± ${flank} nt`}로 설계 · 후보 ${EVAL_DESIGN.numReturn}쌍 · 길이 ${EVAL_DESIGN.minSize}–${EVAL_DESIGN.maxSize} nt, Tm ${EVAL_DESIGN.minTm}–${EVAL_DESIGN.maxTm} °C, GC ${EVAL_DESIGN.minGc}–${EVAL_DESIGN.maxGc}%, 산물 ${EVAL_DESIGN.productMin}–${EVAL_DESIGN.productMax} bp, 쌍 Tm 차이 ≤ ${EVAL_DESIGN.maxTmDiff} °C (모든 항목에 동일). 50위 안에 없는 경우는 Top-k 미포함으로 계산해요. 보조 지표는 Forward 5′ 끝과 Reverse 5′ 끝이 각각 실제 위치의 ±${NEAR_TOL} nt 안인 후보의 순위로, 서열이 완전히 같지는 않아도 같은 자리를 겨냥했는지 보려는 참고용이에요(Top-k 비율에는 쓰지 않아요): 10위 안 ${s.near.top10}/${s.valid}쌍, 50위 안 ${s.near.top50}/${s.valid}쌍.</p>
    <div class="tablewrap"><table><thead><tr><th>이름</th><th>실제 Forward / Reverse</th><th class="num">실제 산물</th><th>쌍 일치 순위</th><th>Forward 단독</th><th>Reverse 단독</th><th>보조: 위치 근접 <small>(±${NEAR_TOL} nt)</small></th><th>Primer3 1위 후보</th></tr></thead><tbody>
    ${results.map((r) => r.status !== 'ok' ? `<tr><td>${esc(r.name)}</td><td colspan="7"><span class="badge b-bad">평가 제외</span> ${esc(r.message)}</td></tr>` : `<tr class="${r.pairRank && r.pairRank <= 10 ? 'hit' : ''}"><td>${esc(r.name)}<br><small>설계 서열 ${r.designLength.toLocaleString()} nt · 후보 ${r.numCandidates}쌍</small></td><td class="seq">${esc(r.forward)}<br>${esc(r.reverse)}</td><td class="num">${r.actualSize} bp</td><td>${rankCell(r.pairRank)}</td><td>${rankCell(r.forwardRank)}</td><td>${rankCell(r.reverseRank)}</td><td>${rankCell(r.nearRank)}</td><td class="seq">${r.top1 ? `${esc(r.top1.f)}<br>${esc(r.top1.r)}<br>${r.top1.size} bp` : '–'}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="msg info" style="margin-top:12px">이 평가는 <b>서열이 완전히 같은지</b>만 봐요. 일치하지 않는 후보가 PCR 에서 실패한다는 뜻은 아니고, 이 수치를 실제 PCR 성공률이나 실험적 검증 결과로 해석하면 안 돼요. 항목 수가 적어 비율의 불확실성도 커요.</div></div>`;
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
  $('ev-cond').textContent = `고정 설계 조건: 길이 ${EVAL_DESIGN.minSize}–${EVAL_DESIGN.maxSize} nt, Tm ${EVAL_DESIGN.minTm}–${EVAL_DESIGN.maxTm} °C, GC ${EVAL_DESIGN.minGc}–${EVAL_DESIGN.maxGc}%, 산물 ${EVAL_DESIGN.productMin}–${EVAL_DESIGN.productMax} bp, 후보 ${EVAL_DESIGN.numReturn}쌍. 모든 항목에 같은 조건을 써요.`;
  try { dataset = (await (await fetch('data/eval_dataset.json')).json()).entries; } catch { dataset = []; }
  renderDataTable();
  renderAbout();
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
