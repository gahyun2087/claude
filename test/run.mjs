// Node 로 실행하는 자동 테스트: node test/run.mjs
import { readFileSync } from 'node:fs';
import { reverseComplement, cleanSequence, findSites, findProducts } from '../js/seq.js';
import { analyzePrimers } from '../js/analysis.js';
import { designPrimers } from '../js/design.js';
import { evaluateAll, summarize, windowFor, evaluateEntryPool, summarizePool } from '../js/evaluate.js';
import { buildPool, rankPairs, baselineScorer, makeScorer, POOL_SETTINGS } from '../js/rerank.js';

const data = JSON.parse(readFileSync(new URL('../data/eval_dataset.json', import.meta.url))).entries;
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${name} ${c ? '' : extra}`); };

// 1. 서열 처리
ok(reverseComplement('AACGT') === 'ACGTT', '역상보');
ok(cleanSequence('>x\nacgt 12\nNN', { allowN: true }).seq === 'ACGTNN', 'FASTA/숫자/공백 정리');
ok(!!cleanSequence('ACGU').error && /RNA/.test(cleanSequence('ACGU').error), 'U 포함 거부');
ok(!!cleanSequence('ACGR').error, '변이염기 거부');
ok(!!cleanSequence('').error, '빈 입력 거부');
ok(!!cleanSequence('ACGN').error, '프라이머의 N 거부');
{
  const t = 'GGGGACGTACGTAAAAAAAAAAAAAAAAAAAAGGATCCTTTTTTTT';
  const f = findSites(t, 'ACGTACGT', 'plus');
  const r = findSites(t, reverseComplement('GGATCC'), 'minus');
  ok(f.length === 1 && f[0].start === 5 && f[0].end === 12, '정방향 위치(1-based)');
  ok(r.length === 1 && r[0].start === 33 && r[0].end === 38, '역방향 위치');
  ok(findProducts(f, r)[0]?.size === 34, '산물 길이');
  ok(findProducts(findSites(t, 'GGATCC', 'plus'), findSites(t, 'ACGTACGT', 'minus')).length === 0, '순서가 뒤바뀌면 산물 없음');
}

// 2. 기능 1: 논문 프라이머 13쌍을 분석해 산물 길이가 논문 RefSeq 위치 계산과 일치하는지 확인
for (const e of data) {
  const a = await analyzePrimers({ template: e.template, forward: e.forward, reverse: e.reverse });
  ok(!a.errors.length && a.products.length === 1 && a.products[0].size === e.ampliconSize && a.primer3Size === e.ampliconSize,
    `분석 ${e.id}: 산물 ${a.products?.[0]?.size} = Primer3 ${a.primer3Size} = 기대 ${e.ampliconSize}`);
}
{
  const e = data[0];
  const sw = await analyzePrimers({ template: e.template, forward: e.reverse, reverse: e.forward });
  ok(sw.products.length === 0 && sw.verdict === 'bad', '정방향/역방향 바뀐 입력은 산물 없음으로 판정');
  const bad = await analyzePrimers({ template: e.template, forward: 'ACGTX', reverse: e.reverse });
  ok(bad.errors.length > 0, '잘못된 프라이머 입력 거부');
  const mm = await analyzePrimers({ template: e.template, forward: e.forward.slice(0, -2) + 'AA', reverse: e.reverse });
  ok(mm.forward.sites[0] && !mm.forward.sites[0].exact, '불일치 프라이머는 근사 자리로 표시');
}

// 3. 기능 2
{
  const e = data[3];
  const d = await designPrimers(e.template, { numReturn: 10 });
  ok(!d.errors.length && d.pairs.length === 10, '설계 10쌍 반환');
  const sorted = d.pairs.every((p, i) => i === 0 || d.pairs[i - 1].penalty <= p.penalty);
  ok(sorted, '순위가 Primer3 penalty 오름차순');
  const geo = d.pairs.every((p) => e.template.slice(p.forward.start - 1, p.forward.end) === p.forward.seq && reverseComplement(e.template.slice(p.reverse.start - 1, p.reverse.end)) === p.reverse.seq && p.reverse.end - p.forward.start + 1 === p.productSize);
  ok(geo, '후보 서열·위치·산물 길이가 템플릿과 일치');
  const cond = d.pairs.every((p) => p.productSize >= 100 && p.productSize <= 300 && p.forward.length >= 18 && p.forward.length <= 27 && p.forward.tm >= 57 && p.forward.tm <= 63 && p.reverse.tm >= 57 && p.reverse.tm <= 63);
  ok(cond, '설정한 길이·Tm·산물 범위 준수');
  const tg = await designPrimers(e.template, { numReturn: 5, productMin: 100, productMax: 400 }, { target: { start: 500, length: 20 } });
  ok(tg.pairs.every((p) => p.forward.end < 500 && p.reverse.start > 519), '필수 포함 구간을 감싸는 후보만 반환');
  ok((await designPrimers('ACGTXX', {})).errors.length > 0, '잘못된 서열 거부');
  ok((await designPrimers(e.template, { minTm: 65, optTm: 60 })).errors.length > 0, '모순된 설정 거부');
  const none = await designPrimers('ACGT'.repeat(30), { numReturn: 3 });
  ok(!none.errors.length && none.pairs.length === 0 && none.explain.length > 0, '후보 없음 처리와 제외 사유');
}

// 4. 기능 3
for (const scope of ['full', 'window']) {
  const res = await evaluateAll(data, { scope, flank: 150 });
  const s = summarize(res);
  console.log(`\n[평가 ${scope}] 사용 ${s.valid}/${s.total}`);
  for (const r of res) console.log(`  ${r.id.padEnd(10)} 쌍 ${String(r.pairRank ?? '>50').padStart(4)}  F ${String(r.forwardRank ?? '>50').padStart(4)}  R ${String(r.reverseRank ?? '>50').padStart(4)}`);
  console.log('  보조(±5nt 근접) Top-10 ' + s.near.top10 + '/' + s.valid + ', 50위 안 ' + s.near.top50 + '/' + s.valid);
  console.log('  ' + [1, 5, 10].map((k) => `Top-${k} ${s.rates[k].hit}/${s.rates[k].n} = ${(s.rates[k].rate * 100).toFixed(1)}%`).join(' | '));
  ok(s.valid === data.length, `평가(${scope}) 항목 모두 유효`);
}
// 5. 후보 풀 방식 평가
{
  const e = data[3];
  const w = windowFor(e.template, e);
  ok(w.seq.includes(e.forward) && w.left >= 50 && w.left <= 300 && w.right >= 50 && w.right <= 300, '인근 서열 창이 정답을 포함하고 앞뒤 50–300 nt');
  const pool = await buildPool(w.seq);
  const rk = rankPairs(pool, POOL_SETTINGS, { base: baselineScorer }, { topK: 10 });
  const d = await designPrimers(w.seq, { ...POOL_SETTINGS, numReturn: 10 });
  ok(d.pairs.every((p, i) => p.forward.seq === rk.base.top[i].forward.seq && p.reverse.seq === rk.base.top[i].reverse.seq), 'Primer3 기본 순위 재현: 풀 방식 상위 10쌍이 Primer3 쌍 설계 결과와 같음');
  const model = JSON.parse(readFileSync(new URL('../data/model.json', import.meta.url))).final;
  const ev = await evaluateEntryPool(e, model);
  ok(ev.status === 'ok' && ev.primer3.rank >= 1 && ev.learned.rank >= 1 && ev.learned.percentile <= 100, '풀 평가가 순위와 백분위를 반환');
  const sum = summarizePool([ev]);
  ok(sum.valid === 1 && sum.primer3.n === 1, '풀 평가 요약');
}
const bench = JSON.parse(readFileSync(new URL('../data/benchmark_results.json', import.meta.url)));
ok(bench.summary.valid > 100 && bench.summary.valid + bench.summary.outOfPool === bench.summary.total, '벤치마크 결과 파일의 건수 일치');
const bogus = await evaluateAll([{ ...data[0], forward: 'ACGTACGTACGTACGTACGT' }], {});
ok(bogus[0].status === 'invalid', '타깃에 없는 실제 프라이머는 평가에서 제외');
console.log(`\n${pass} 통과, ${fail} 실패`);
process.exit(fail ? 1 : 0);
