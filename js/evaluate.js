// 기능 3: 논문 프라이머 기반 평가. 정답 프라이머는 설계 단계에 입력하지 않고, 설계가 끝난 뒤 서열 일치만 비교한다.

import { cleanSequence, findSites, findProducts } from './seq.js';
import { designPrimers, DEFAULT_DESIGN } from './design.js';
import { buildPool, rankPairs, baselineScorer, makeScorer, POOL_SETTINGS } from './rerank.js';

// 모든 평가 항목에 똑같이 적용하는 고정 설계 조건 (정답을 보고 항목별로 바꾸지 않는다)
export const EVAL_DESIGN = {
  ...DEFAULT_DESIGN,
  minSize: 18, optSize: 20, maxSize: 27,
  minGc: 20, maxGc: 80, // Primer3 기본 GC 범위
  minTm: 57, optTm: 60, maxTm: 63,
  maxTmDiff: 5,
  productMin: 70, productMax: 500,
  numReturn: 50,
};

export const KS = [1, 5, 10];
// 보조 지표: 실제 프라이머의 5′ 끝 위치와 ±NEAR_TOL nt 이내인 후보 (서열 완전 일치 기준과 별도로 표시)
export const NEAR_TOL = 5;

/** 평가 항목 하나 처리. scope: 'full' = 입력 서열 전체, 'window' = 산물 구간 ± flank */
export async function evaluateEntry(entry, { scope = 'full', flank = 150, design = EVAL_DESIGN } = {}) {
  const base = { id: entry.id, name: entry.name, forward: entry.forward, reverse: entry.reverse, reference: entry.reference };
  const t = cleanSequence(entry.template, { allowN: true, label: '타깃 서열' });
  const f = cleanSequence(entry.forward, { label: 'Forward' });
  const r = cleanSequence(entry.reverse, { label: 'Reverse' });
  const err = t.error || f.error || r.error;
  if (err) return { ...base, status: 'invalid', message: err };

  const fs = findSites(t.seq, f.seq, 'plus', 0);
  const rs = findSites(t.seq, r.seq, 'minus', 0);
  const prods = findProducts(fs, rs);
  if (fs.length !== 1 || rs.length !== 1 || prods.length !== 1) {
    return { ...base, status: 'invalid', message: `실제 프라이머가 타깃 서열에서 정확히 한 쌍으로 결합하지 않아요(Forward ${fs.length}곳, Reverse ${rs.length}곳).` };
  }
  const prod = prods[0];

  let tmpl = t.seq;
  let offset = 0;
  if (scope === 'window') {
    offset = Math.max(0, prod.start - 1 - flank);
    tmpl = t.seq.slice(offset, Math.min(t.seq.length, prod.end + flank));
  }
  const res = await designPrimers(tmpl, design);
  if (res.errors.length) return { ...base, status: 'error', message: res.errors.join(' ') };

  const cands = res.pairs;
  const pairIdx = cands.findIndex((p) => p.forward.seq === f.seq && p.reverse.seq === r.seq);
  const fIdx = cands.findIndex((p) => p.forward.seq === f.seq);
  const rIdx = cands.findIndex((p) => p.reverse.seq === r.seq);
  const aF = fs[0].start - offset;
  const aR = rs[0].end - offset;
  const nIdx = cands.findIndex((p) => Math.abs(p.forward.start - aF) <= NEAR_TOL && Math.abs(p.reverse.end - aR) <= NEAR_TOL);
  return {
    ...base,
    status: 'ok',
    nearRank: nIdx >= 0 ? nIdx + 1 : null,
    templateLength: t.seq.length,
    designLength: tmpl.length,
    actualSize: prod.size,
    actualPos: { f: [fs[0].start, fs[0].end], r: [rs[0].start, rs[0].end] },
    numCandidates: cands.length,
    pairRank: pairIdx >= 0 ? pairIdx + 1 : null,
    forwardRank: fIdx >= 0 ? fIdx + 1 : null,
    reverseRank: rIdx >= 0 ? rIdx + 1 : null,
    top1: cands[0] ? { f: cands[0].forward.seq, r: cands[0].reverse.seq, size: cands[0].productSize } : null,
    // 정답 위치를 템플릿 좌표로 비교하기 위한 보조 정보
    offset,
  };
}

export function summarize(results) {
  const valid = results.filter((r) => r.status === 'ok');
  const out = { total: results.length, valid: valid.length, excluded: results.length - valid.length, rates: {} };
  for (const k of KS) {
    const hit = valid.filter((r) => r.pairRank !== null && r.pairRank <= k).length;
    out.rates[k] = { hit, n: valid.length, rate: valid.length ? hit / valid.length : null };
  }
  out.near = { top10: valid.filter((r) => r.nearRank !== null && r.nearRank <= 10).length, top50: valid.filter((r) => r.nearRank !== null).length };
  out.anyRank = valid.filter((r) => r.pairRank !== null).length;
  out.forwardTop10 = valid.filter((r) => r.forwardRank !== null && r.forwardRank <= 10).length;
  out.reverseTop10 = valid.filter((r) => r.reverseRank !== null && r.reverseRank <= 10).length;
  return out;
}

export async function evaluateAll(entries, opts = {}, onProgress = () => {}) {
  const results = [];
  for (let i = 0; i < entries.length; i++) {
    onProgress(i, entries.length, entries[i]);
    await new Promise((r) => setTimeout(r, 0));
    results.push(await evaluateEntry(entries[i], opts));
  }
  onProgress(entries.length, entries.length, null);
  return results;
}

function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 증폭 구간 앞뒤로 항목마다 다른(이름에서 정해지는) 50–300 nt 를 붙인 "인근 서열". 정답 위치가 창의 정중앙이 되지 않게 한다. */
export function windowFor(full, entry, minFlank = 50, maxFlank = 300) {
  const f = full.indexOf(entry.forward);
  const rcR = [...entry.reverse].reverse().map((c) => ({ A: 'T', C: 'G', G: 'C', T: 'A' }[c])).join('');
  const r = full.indexOf(rcR);
  const h = hash32(entry.id);
  const left = minFlank + (h % (maxFlank - minFlank + 1));
  const right = minFlank + (Math.imul(h, 2654435761) >>> 0) % (maxFlank - minFlank + 1);
  const start = Math.max(0, f - left);
  const end = Math.min(full.length, r + entry.reverse.length + right);
  return { seq: full.slice(start, end), offset: start, left, right };
}

/**
 * 후보 풀 방식 평가: Primer3 가 통과시킨 모든 올리고로 만든 모든 쌍 중에서,
 * 논문 쌍이 Primer3 기본 순위와 학습 점수 순위에서 각각 몇 번째인지 계산한다.
 */
export async function evaluateEntryPool(entry, model, { fullTemplate = null, pool: cached = null } = {}) {
  const base = { id: entry.id, name: entry.name, gene: entry.gene, forward: entry.forward, reverse: entry.reverse, reference: entry.reference };
  const full = cleanSequence(fullTemplate ?? entry.template, { allowN: true }).seq;
  const w = windowFor(full, entry);
  const pool = cached ?? (await buildPool(w.seq));
  const scorers = { base: baselineScorer };
  if (model) { const m = makeScorer(model); scorers.learned = { oligo: m.oligoScore, pair: m.pairScore }; }
  const r = rankPairs(pool, POOL_SETTINGS, scorers, { topK: 10, trueF: entry.forward, trueR: entry.reverse });
  if (!r.trueInPool) return { ...base, status: 'outOfPool', poolPairs: r.total, windowLength: w.seq.length };
  const mk = (x) => {
    const rank = x.rank + Math.floor(x.ties / 2);
    return { rank, percentile: (100 * rank) / r.total };
  };
  const out = { ...base, status: 'ok', poolPairs: r.total, windowLength: w.seq.length, primer3: mk(r.base) };
  if (r.learned) out.learned = mk(r.learned);
  return out;
}

export function summarizePool(results) {
  const ok = results.filter((r) => r.status === 'ok');
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; };
  const one = (key) => {
    const rs = ok.filter((r) => r[key]);
    if (!rs.length) return null;
    const o = { n: rs.length, medianPct: med(rs.map((r) => r[key].percentile)), top: {}, within: {} };
    for (const k of KS) o.top[k] = rs.filter((r) => r[key].rank <= k).length;
    for (const p of [1, 5, 10, 25]) o.within[p] = rs.filter((r) => r[key].percentile <= p).length;
    return o;
  };
  return { total: results.length, valid: ok.length, outOfPool: results.length - ok.length, primer3: one('primer3'), learned: one('learned') };
}
