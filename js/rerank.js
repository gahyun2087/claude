// 논문 프라이머 선호도 재순위. Primer3(pick_primer_list)가 평가한 올리고 후보를 쌍으로 묶고,
// (a) Primer3 기본 순위(= 두 올리고 penalty 합, Primer3 쌍 penalty 와 같은 순서) 와
// (b) 논문 프라이머 데이터로 학습한 점수 로 각각 순위를 매긴다. 학습은 scripts/train.py.

import { runPrimer3 } from './primer3.js';

export const POOL_SETTINGS = {
  minSize: 18, optSize: 20, maxSize: 27,
  minGc: 20, maxGc: 80,
  minTm: 55, optTm: 60, maxTm: 65,
  productMin: 70, productMax: 500,
  maxTmDiff: 5,
  maxList: 5000,
};

const num = (v) => (v === undefined || v === '' ? 0 : Number(v));

function longestRun(s) {
  let best = 1, cur = 1;
  for (let i = 1; i < s.length; i++) { cur = s[i] === s[i - 1] ? cur + 1 : 1; if (cur > best) best = cur; }
  return best;
}

function parseList(res, side) {
  const n = Number(res[`PRIMER_${side}_NUM_RETURNED`] ?? 0);
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = `PRIMER_${side}_${i}`;
    const [pos, len] = res[p].split(',').map(Number);
    const seq = res[`${p}_SEQUENCE`];
    // LEFT: 5′ 끝 = 시작, RIGHT: pos 가 5′ 끝(오른쪽 끝)
    const start = side === 'LEFT' ? pos + 1 : pos - len + 2;
    const end = side === 'LEFT' ? pos + len : pos + 1;
    out.push({
      seq, start, end, length: len,
      tm: num(res[`${p}_TM`]), gc: num(res[`${p}_GC_PERCENT`]), penalty: num(res[`${p}_PENALTY`]),
      hairpin: num(res[`${p}_HAIRPIN_TH`]), selfAny: num(res[`${p}_SELF_ANY_TH`]), selfEnd: num(res[`${p}_SELF_END_TH`]),
      endStab: num(res[`${p}_END_STABILITY`]),
      gc3: [...seq.slice(-5)].filter((c) => c === 'G' || c === 'C').length,
      lastGC: seq.at(-1) === 'G' || seq.at(-1) === 'C' ? 1 : 0,
      run: longestRun(seq),
    });
  }
  return out;
}

export async function buildPool(template, s = POOL_SETTINGS) {
  const { res } = await runPrimer3({
    PRIMER_TASK: 'pick_primer_list',
    SEQUENCE_TEMPLATE: template,
    PRIMER_PICK_LEFT_PRIMER: 1, PRIMER_PICK_RIGHT_PRIMER: 1, PRIMER_PICK_INTERNAL_OLIGO: 0,
    PRIMER_NUM_RETURN: s.maxList,
    PRIMER_MIN_SIZE: s.minSize, PRIMER_OPT_SIZE: s.optSize, PRIMER_MAX_SIZE: s.maxSize,
    PRIMER_MIN_GC: s.minGc, PRIMER_MAX_GC: s.maxGc,
    PRIMER_MIN_TM: s.minTm, PRIMER_OPT_TM: s.optTm, PRIMER_MAX_TM: s.maxTm,
  });
  const lefts = parseList(res, 'LEFT');
  const rights = parseList(res, 'RIGHT');
  return { lefts, rights, truncated: lefts.length >= s.maxList || rights.length >= s.maxList };
}

// ----- 특징과 점수 -----
export const OLIGO_FEATURES = ['len', 'len2', 'tm', 'tm2', 'gc', 'gc2', 'gc3', 'lastGC', 'hairpin', 'selfAny', 'selfEnd', 'endStab', 'penalty', 'run'];
export const PAIR_FEATURES = ['size', 'size2', 'dTm'];

export function oligoVec(o) {
  return [o.length, (o.length - 20) ** 2, o.tm, (o.tm - 60) ** 2, o.gc, (o.gc - 50) ** 2, o.gc3, o.lastGC, o.hairpin, o.selfAny, o.selfEnd, o.endStab, o.penalty, o.run];
}
export function pairVec(f, r, size) {
  const s = size / 100;
  return [s, s * s, Math.abs(f.tm - r.tm)];
}
/** 쌍 특징 = 두 올리고 특징의 합 + 쌍 특징 (F/R 가 같은 가중치를 공유) */
export function fullVec(f, r, size) {
  const a = oligoVec(f), b = oligoVec(r);
  return [...a.map((x, i) => x + b[i]), ...pairVec(f, r, size)];
}

/** model = { mean:[…], std:[…], w:[…], b } (표준화 후 선형 점수) */
export function makeScorer(model) {
  const nO = OLIGO_FEATURES.length;
  const z = (x, i) => (x - model.mean[i]) / model.std[i];
  // 올리고 합은 평균/표준편차를 합계 기준으로 학습했으므로, 올리고별 점수는 절반 몫씩 나눠 계산한다
  const oligoScore = (o) => {
    const v = oligoVec(o);
    let s = 0;
    for (let i = 0; i < nO; i++) s += model.w[i] * (z(v[i] * 2, i) / 2);
    return s;
  };
  const pairScore = (f, r, size) => {
    const pv = pairVec(f, r, size);
    let s = 0;
    for (let i = 0; i < pv.length; i++) s += model.w[nO + i] * z(pv[i], nO + i);
    return s;
  };
  return { oligoScore, pairScore };
}

/**
 * 모든 유효한 쌍을 훑어 순위를 계산한다.
 * score 함수는 값이 클수록 좋은 쌍. topK 후보와, 정답 쌍(trueF/trueR 서열)보다 점수가 높은 쌍의 수를 돌려준다.
 */
export function rankPairs(pool, s, scorers, { topK = 10, trueF = null, trueR = null } = {}) {
  const { lefts, rights } = pool;
  const names = Object.keys(scorers);
  const state = {};
  for (const n of names) state[n] = { top: [], worst: -Infinity, better: 0, ties: 0, trueScore: null };
  const lScore = {}, rScore = {};
  for (const n of names) {
    lScore[n] = lefts.map((o) => scorers[n].oligo(o));
    rScore[n] = rights.map((o) => scorers[n].oligo(o));
  }
  const tf = trueF === null ? -1 : lefts.findIndex((o) => o.seq === trueF);
  const tr = trueR === null ? -1 : rights.findIndex((o) => o.seq === trueR);
  const trueSize = tf >= 0 && tr >= 0 ? rights[tr].end - lefts[tf].start + 1 : 0;
  const trueValid = tf >= 0 && tr >= 0 && lefts[tf].end < rights[tr].start && trueSize >= s.productMin && trueSize <= s.productMax && Math.abs(lefts[tf].tm - rights[tr].tm) <= s.maxTmDiff;
  if (trueValid) for (const n of names) state[n].trueScore = lScore[n][tf] + rScore[n][tr] + scorers[n].pair(lefts[tf], rights[tr], trueSize);

  let total = 0;
  for (let i = 0; i < lefts.length; i++) {
    const f = lefts[i];
    for (let j = 0; j < rights.length; j++) {
      const r = rights[j];
      if (r.start <= f.end) continue;
      const size = r.end - f.start + 1;
      if (size < s.productMin || size > s.productMax) continue;
      if (Math.abs(f.tm - r.tm) > s.maxTmDiff) continue;
      total++;
      for (const n of names) {
        const sc = lScore[n][i] + rScore[n][j] + scorers[n].pair(f, r, size);
        const st = state[n];
        if (st.trueScore !== null && !(i === tf && j === tr)) {
          if (sc > st.trueScore) st.better++;
          else if (sc === st.trueScore) st.ties++;
        }
        if (topK && (st.top.length < topK || sc > st.worst)) {
          st.top.push({ i, j, size, score: sc });
          if (st.top.length > topK * 4) { st.top.sort((a, b) => b.score - a.score); st.top.length = topK; st.worst = st.top[topK - 1].score; }
        }
      }
    }
  }
  const out = { total, trueInPool: trueValid };
  for (const n of names) {
    const st = state[n];
    st.top.sort((a, b) => b.score - a.score);
    out[n] = {
      top: st.top.slice(0, topK).map((t) => ({ forward: lefts[t.i], reverse: rights[t.j], size: t.size, score: t.score })),
      rank: trueValid ? st.better + 1 : null, // 동점은 낙관적으로 계산하지 않고 ties 를 따로 반환
      ties: st.ties,
    };
  }
  return out;
}

// Primer3 기본 순위와 같은 점수: 두 올리고 penalty 합이 작을수록 좋음
export const baselineScorer = { oligo: (o) => -o.penalty, pair: () => 0 };

/** 설계 화면용: 사용자의 조건으로 풀을 만들고 학습 점수로 상위 쌍을 반환 (parsePairs 와 같은 모양) */
export async function designRanked(template, s, model, numReturn = 10) {
  const set = { ...POOL_SETTINGS, ...s, maxList: POOL_SETTINGS.maxList };
  const pool = await buildPool(template, set);
  const m = makeScorer(model);
  const r = rankPairs(pool, set, { learned: { oligo: m.oligoScore, pair: m.pairScore } }, { topK: numReturn });
  const shape = (o) => ({ seq: o.seq, start: o.start, end: o.end, length: o.length, tm: o.tm, gc: o.gc, penalty: o.penalty, selfAny: o.selfAny, selfEnd: o.selfEnd, hairpin: o.hairpin, endStability: o.endStab, problems: '' });
  return {
    poolPairs: r.total,
    truncated: pool.truncated,
    pairs: r.learned.top.map((t, i) => ({ index: i, rank: i + 1, penalty: t.forward.penalty + t.reverse.penalty, score: t.score, productSize: t.size, productTm: null, complAny: null, complEnd: null, forward: shape(t.forward), reverse: shape(t.reverse) })),
  };
}
