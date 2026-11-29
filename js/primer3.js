// Primer3 (WebAssembly) 호출 래퍼: Boulder-IO 입력 생성과 출력 파싱

import { design as runWasm } from '../vendor/primer3/primer3.js';

// Primer3 열역학 정렬을 켜고 염 조건을 명시한다 (Primer3 2.6.1 기본값과 같음)
export const THERMO_DEFAULTS = {
  PRIMER_THERMODYNAMIC_OLIGO_ALIGNMENT: 1,
  PRIMER_THERMODYNAMIC_TEMPLATE_ALIGNMENT: 0,
  PRIMER_THERMODYNAMIC_PARAMETERS_PATH: 'primer3_config/',
  PRIMER_TM_FORMULA: 1, // SantaLucia 1998
  PRIMER_SALT_CORRECTION_FORMULA: 1, // SantaLucia 1998
  PRIMER_SALT_MONOVALENT: 50.0, // mM
  PRIMER_SALT_DIVALENT: 1.5, // mM
  PRIMER_DNTP_CONC: 0.6, // mM
  PRIMER_DNA_CONC: 50.0, // nM
};

export const CONDITION_TEXT =
  'Primer3 2.6.1 · 열역학 정렬(SantaLucia 1998 최근접 이웃법) · Na⁺ 50 mM, Mg²⁺ 1.5 mM, dNTP 0.6 mM, 프라이머 50 nM';

export function toBoulder(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('\n') + '\n=\n';
}

export function parseBoulder(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

export async function runPrimer3(params) {
  const errs = [];
  const raw = await runWasm(toBoulder({ ...THERMO_DEFAULTS, ...params }), { onStderr: (l) => errs.push(l) });
  const res = parseBoulder(raw);
  if (res.PRIMER_ERROR) throw new Error(`Primer3 오류: ${res.PRIMER_ERROR}`);
  if (res.SEQUENCE_ERROR) throw new Error(`Primer3 오류: ${res.SEQUENCE_ERROR}`);
  return { res, raw, stderr: errs };
}

const num = (v) => (v === undefined || v === '' ? null : Number(v));

/** i 번째 프라이머(left/right)의 값을 정리 */
function oligo(res, side, i) {
  const p = `PRIMER_${side}_${i}`;
  const pos = (res[p] ?? '').split(',').map(Number);
  const len = pos[1];
  // LEFT: [시작(0-based), 길이], RIGHT: [5' 끝(0-based), 길이]
  const start = side === 'LEFT' ? pos[0] + 1 : pos[0] - len + 2;
  const end = side === 'LEFT' ? pos[0] + len : pos[0] + 1;
  return {
    seq: res[`${p}_SEQUENCE`],
    start,
    end,
    length: len,
    tm: num(res[`${p}_TM`]),
    gc: num(res[`${p}_GC_PERCENT`]),
    penalty: num(res[`${p}_PENALTY`]),
    selfAny: num(res[`${p}_SELF_ANY_TH`]),
    selfEnd: num(res[`${p}_SELF_END_TH`]),
    hairpin: num(res[`${p}_HAIRPIN_TH`]),
    endStability: num(res[`${p}_END_STABILITY`]),
    problems: res[`${p}_PROBLEMS`] || '',
  };
}

export function parsePairs(res) {
  const n = Number(res.PRIMER_PAIR_NUM_RETURNED ?? 0);
  const pairs = [];
  for (let i = 0; i < n; i++) {
    pairs.push({
      index: i,
      rank: i + 1,
      penalty: num(res[`PRIMER_PAIR_${i}_PENALTY`]),
      productSize: num(res[`PRIMER_PAIR_${i}_PRODUCT_SIZE`]),
      productTm: num(res[`PRIMER_PAIR_${i}_PRODUCT_TM`]),
      complAny: num(res[`PRIMER_PAIR_${i}_COMPL_ANY_TH`]),
      complEnd: num(res[`PRIMER_PAIR_${i}_COMPL_END_TH`]),
      forward: oligo(res, 'LEFT', i),
      reverse: oligo(res, 'RIGHT', i),
    });
  }
  return pairs;
}

export function explainText(res) {
  return ['PRIMER_LEFT_EXPLAIN', 'PRIMER_RIGHT_EXPLAIN', 'PRIMER_PAIR_EXPLAIN']
    .filter((k) => res[k])
    .map((k) => `${k.replace('PRIMER_', '').replace('_EXPLAIN', '')}: ${res[k]}`)
    .join('\n');
}
