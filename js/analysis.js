// 기능 1: 기존 프라이머 분석. Tm·GC%·구조(헤어핀/다이머)는 Primer3 check_primers 결과를 사용한다.

import { cleanSequence, findSites, findProducts } from './seq.js';
import { runPrimer3 } from './primer3.js';

// Primer3 기본 상한값(PRIMER_MAX_SELF_ANY_TH 등 = 47 °C)을 구조 경고 기준으로 사용
export const STRUCT_LIMIT = 47;
export const GUIDE = { lenMin: 18, lenMax: 25, gcMin: 40, gcMax: 60, tmMin: 57, tmMax: 63, tmDiffMax: 5 };

function singleFlags(p) {
  const f = [];
  if (p.length < GUIDE.lenMin || p.length > GUIDE.lenMax) f.push({ level: 'warn', text: `길이 ${p.length} nt: 일반 권장 범위(${GUIDE.lenMin}–${GUIDE.lenMax} nt) 밖이에요.` });
  if (p.gc < GUIDE.gcMin || p.gc > GUIDE.gcMax) f.push({ level: 'warn', text: `GC ${p.gc.toFixed(1)}%: 일반 권장 범위(${GUIDE.gcMin}–${GUIDE.gcMax}%) 밖이에요.` });
  if (p.tm < GUIDE.tmMin || p.tm > GUIDE.tmMax) f.push({ level: 'warn', text: `Tm ${p.tm.toFixed(1)} °C: Primer3 기본 범위(${GUIDE.tmMin}–${GUIDE.tmMax} °C) 밖이에요.` });
  if (p.hairpin > STRUCT_LIMIT) f.push({ level: 'warn', text: `헤어핀 Tm ${p.hairpin.toFixed(1)} °C가 ${STRUCT_LIMIT} °C보다 높아요.` });
  if (p.selfAny > STRUCT_LIMIT) f.push({ level: 'warn', text: `호모다이머(전체) Tm ${p.selfAny.toFixed(1)} °C가 ${STRUCT_LIMIT} °C보다 높아요.` });
  if (p.selfEnd > STRUCT_LIMIT) f.push({ level: 'warn', text: `호모다이머(3′ 말단) Tm ${p.selfEnd.toFixed(1)} °C가 ${STRUCT_LIMIT} °C보다 높아요.` });
  const gcEnd = [...p.seq.slice(-5)].filter((c) => c === 'G' || c === 'C').length;
  if (gcEnd > 3) f.push({ level: 'info', text: `3′ 말단 5개 염기 중 G/C 가 ${gcEnd}개예요(3개 이하 권장, 비특이 결합 가능성).` });
  if (/(.)\1{3,}/.test(p.seq)) f.push({ level: 'info', text: '같은 염기가 4개 이상 연속돼요.' });
  return f;
}

async function checkOne(seq, side) {
  const key = side === 'F' ? 'SEQUENCE_PRIMER' : 'SEQUENCE_PRIMER_REVCOMP';
  const { res } = await runPrimer3({
    PRIMER_TASK: 'check_primers',
    [key]: seq,
    PRIMER_PICK_ANYWAY: 1,
    PRIMER_MIN_SIZE: 1,
    PRIMER_MAX_SIZE: 36,
  });
  const p = side === 'F' ? 'PRIMER_LEFT_0' : 'PRIMER_RIGHT_0';
  const n = (k) => Number(res[`${p}_${k}`]);
  return { seq, length: seq.length, tm: n('TM'), gc: n('GC_PERCENT'), hairpin: n('HAIRPIN_TH'), selfAny: n('SELF_ANY_TH'), selfEnd: n('SELF_END_TH'), endStability: n('END_STABILITY') };
}

export async function analyzePrimers({ template, forward, reverse }) {
  const errors = [];
  const t = cleanSequence(template, { allowN: true, label: '타깃 DNA 서열' });
  const f = cleanSequence(forward, { label: '정방향(Forward) 프라이머' });
  const r = cleanSequence(reverse, { label: '역방향(Reverse) 프라이머' });
  for (const x of [t, f, r]) if (x.error) errors.push(x.error);
  for (const [x, name] of [[f, '정방향 프라이머'], [r, '역방향 프라이머']]) {
    if (!x.error && (x.seq.length < 10 || x.seq.length > 36)) errors.push(`${name}는 10–36 nt 길이만 분석할 수 있어요(현재 ${x.seq.length} nt).`);
  }
  if (errors.length) return { errors };

  const [fa, ra] = await Promise.all([checkOne(f.seq, 'F'), checkOne(r.seq, 'R')]);
  const fSites = findSites(t.seq, f.seq, 'plus');
  const rSites = findSites(t.seq, r.seq, 'minus');
  const products = findProducts(fSites, rSites);

  // 두 프라이머 사이의 구조(Primer3 check_primers, 정방향·역방향 동시 입력)
  const pairRun = await runPrimer3({
    PRIMER_TASK: 'check_primers',
    SEQUENCE_PRIMER: f.seq,
    SEQUENCE_PRIMER_REVCOMP: r.seq,
    PRIMER_PICK_ANYWAY: 1,
    PRIMER_MIN_SIZE: 1,
    PRIMER_MAX_SIZE: 36,
  });
  const hetero = { any: Number(pairRun.res.PRIMER_PAIR_0_COMPL_ANY_TH), end: Number(pairRun.res.PRIMER_PAIR_0_COMPL_END_TH) };

  // 교차 검증: 두 프라이머가 정확히 일치할 때 템플릿을 함께 주고 Primer3 의 산물 길이를 받아 비교
  let primer3Size = null;
  const exactF = fSites.filter((s) => s.exact);
  const exactR = rSites.filter((s) => s.exact);
  if (exactF.length === 1 && exactR.length === 1 && products.length === 1 && !t.error) {
    try {
      const chk = await runPrimer3({
        PRIMER_TASK: 'check_primers',
        SEQUENCE_TEMPLATE: t.seq,
        SEQUENCE_PRIMER: f.seq,
        SEQUENCE_PRIMER_REVCOMP: r.seq,
        PRIMER_PICK_ANYWAY: 1,
        PRIMER_MIN_SIZE: 1,
        PRIMER_MAX_SIZE: 36,
      });
      primer3Size = Number(chk.res.PRIMER_PAIR_0_PRODUCT_SIZE);
    } catch {
      primer3Size = null;
    }
  }

  const tmDiff = Math.abs(fa.tm - ra.tm);
  const pairFlags = [];
  if (tmDiff > GUIDE.tmDiffMax) pairFlags.push({ level: 'warn', text: `두 프라이머의 Tm 차이가 ${tmDiff.toFixed(1)} °C로 ${GUIDE.tmDiffMax} °C보다 커요.` });
  if (hetero.any > STRUCT_LIMIT) pairFlags.push({ level: 'warn', text: `헤테로다이머(전체) Tm ${hetero.any.toFixed(1)} °C가 ${STRUCT_LIMIT} °C보다 높아요.` });
  if (hetero.end > STRUCT_LIMIT) pairFlags.push({ level: 'warn', text: `헤테로다이머(3′ 말단) Tm ${hetero.end.toFixed(1)} °C가 ${STRUCT_LIMIT} °C보다 높아요.` });

  const bindFlags = [];
  const bindNote = (sites, name) => {
    if (!sites.length) bindFlags.push({ level: 'bad', text: `${name}가 타깃 서열에서 결합 자리를 찾지 못했어요(불일치 3개 이하 기준).` });
    else if (!sites[0].exact) bindFlags.push({ level: 'warn', text: `${name}는 정확히 일치하는 자리가 없고, 불일치 ${sites[0].mismatches}개인 근사 자리만 있어요${sites[0].end3Mismatch ? '(3′ 말단 5개 염기 안에 불일치 포함)' : ''}.` });
    else if (sites.length > 1) bindFlags.push({ level: 'warn', text: `${name}가 타깃 서열에서 ${sites.length}곳에 결합해요.` });
  };
  bindNote(fSites, '정방향 프라이머');
  bindNote(rSites, '역방향 프라이머');
  if (fSites.length && rSites.length && !products.length) bindFlags.push({ level: 'bad', text: '두 프라이머가 서로 마주 보는 방향으로 결합하지 않아 PCR 산물이 만들어지지 않아요. 정방향/역방향이 바뀌었는지 확인해 보세요.' });
  if (products.length > 1) bindFlags.push({ level: 'warn', text: `가능한 산물이 ${products.length}개예요(${products.map((p) => p.size + ' bp').join(', ')}).` });

  const fFlags = singleFlags(fa);
  const rFlags = singleFlags(ra);
  const all = [...bindFlags, ...fFlags, ...rFlags, ...pairFlags];
  const nBad = all.filter((x) => x.level === 'bad').length;
  const nWarn = all.filter((x) => x.level === 'warn').length;
  const verdict = nBad ? 'bad' : nWarn ? 'warn' : 'good';

  return {
    errors: [],
    warnings: t.warnings,
    templateLength: t.seq.length,
    forward: { ...fa, sites: fSites, flags: fFlags },
    reverse: { ...ra, sites: rSites, flags: rFlags },
    hetero,
    tmDiff,
    products,
    primer3Size,
    bindFlags,
    pairFlags,
    verdict,
    counts: { bad: nBad, warn: nWarn },
  };
}
