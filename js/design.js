// 기능 2: 새 프라이머 후보 설계. 후보 생성과 점수는 모두 Primer3 가 계산한다.

import { cleanSequence } from './seq.js';
import { runPrimer3, parsePairs, explainText } from './primer3.js';

export const DEFAULT_DESIGN = {
  minSize: 18, optSize: 20, maxSize: 27,
  minGc: 40, maxGc: 60,
  minTm: 57, optTm: 60, maxTm: 63,
  maxTmDiff: 3,
  productMin: 100, productMax: 300,
  numReturn: 10,
};

export function validateSettings(s) {
  const e = [];
  const pairs = [
    ['프라이머 길이', s.minSize, s.optSize, s.maxSize],
    ['Tm', s.minTm, s.optTm, s.maxTm],
  ];
  for (const [name, lo, opt, hi] of pairs) {
    if (![lo, opt, hi].every(Number.isFinite)) e.push(`${name} 값을 모두 숫자로 입력해 주세요.`);
    else if (!(lo <= opt && opt <= hi)) e.push(`${name}은(는) 최소 ≤ 최적 ≤ 최대 순서여야 해요.`);
  }
  if (!(s.minSize >= 10 && s.maxSize <= 36)) e.push('프라이머 길이는 10–36 nt 사이로 설정해 주세요(Primer3 한계 36 nt).');
  if (!(s.minGc >= 0 && s.maxGc <= 100 && s.minGc <= s.maxGc)) e.push('GC% 범위가 올바르지 않아요.');
  if (!(s.productMin > 0 && s.productMin <= s.productMax)) e.push('PCR 산물 길이 범위가 올바르지 않아요.');
  if (!(Number.isInteger(s.numReturn) && s.numReturn >= 1 && s.numReturn <= 1000)) e.push('후보 개수는 1–1000 사이 정수로 입력해 주세요.');
  if (!(s.maxTmDiff >= 0)) e.push('Tm 차이 상한이 올바르지 않아요.');
  return e;
}

export async function designPrimers(templateRaw, settings, { target } = {}) {
  const s = { ...DEFAULT_DESIGN, ...settings };
  const t = cleanSequence(templateRaw, { allowN: true, label: '타깃 DNA 서열' });
  const errors = [];
  if (t.error) errors.push(t.error);
  else if (t.seq.length < s.productMin) errors.push(`타깃 서열(${t.seq.length} nt)이 최소 산물 길이(${s.productMin} bp)보다 짧아요.`);
  errors.push(...validateSettings(s));
  if (target) {
    if (!(target.start >= 1 && target.length >= 1 && target.start + target.length - 1 <= t.seq.length)) errors.push('반드시 포함할 구간이 서열 범위를 벗어났어요.');
  }
  if (errors.length) return { errors };

  const { res, stderr } = await runPrimer3({
    PRIMER_TASK: 'generic',
    SEQUENCE_TEMPLATE: t.seq,
    SEQUENCE_TARGET: target ? `${target.start - 1},${target.length}` : undefined,
    PRIMER_PICK_LEFT_PRIMER: 1,
    PRIMER_PICK_RIGHT_PRIMER: 1,
    PRIMER_PICK_INTERNAL_OLIGO: 0,
    PRIMER_EXPLAIN_FLAG: 1,
    PRIMER_NUM_RETURN: s.numReturn,
    PRIMER_MIN_SIZE: s.minSize, PRIMER_OPT_SIZE: s.optSize, PRIMER_MAX_SIZE: s.maxSize,
    PRIMER_MIN_GC: s.minGc, PRIMER_MAX_GC: s.maxGc,
    PRIMER_MIN_TM: s.minTm, PRIMER_OPT_TM: s.optTm, PRIMER_MAX_TM: s.maxTm,
    PRIMER_PAIR_MAX_DIFF_TM: s.maxTmDiff,
    PRIMER_PRODUCT_SIZE_RANGE: `${s.productMin}-${s.productMax}`,
  });
  return {
    errors: [],
    warnings: [...t.warnings, ...stderr],
    templateLength: t.seq.length,
    settings: s,
    pairs: parsePairs(res),
    explain: explainText(res),
  };
}

export function pairsToCsv(pairs) {
  const head = ['순위', 'Forward', 'Reverse', 'F 위치', 'R 위치', 'F 길이', 'R 길이', 'F Tm', 'R Tm', 'F GC%', 'R GC%', '산물 bp', 'Primer3 쌍 penalty', 'F penalty', 'R penalty', 'F 헤어핀 Tm', 'R 헤어핀 Tm', '쌍 다이머 Tm(전체)', '쌍 다이머 Tm(3′)'];
  const rows = pairs.map((p) => [p.rank, p.forward.seq, p.reverse.seq, `${p.forward.start}-${p.forward.end}`, `${p.reverse.start}-${p.reverse.end}`, p.forward.length, p.reverse.length, p.forward.tm, p.reverse.tm, p.forward.gc, p.reverse.gc, p.productSize, p.penalty, p.forward.penalty, p.reverse.penalty, p.forward.hairpin, p.reverse.hairpin, p.complAny, p.complEnd]);
  return [head, ...rows].map((r) => r.join(',')).join('\n');
}
