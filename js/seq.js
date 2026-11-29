// 서열 처리 유틸리티 (DOM 의존 없음: 브라우저와 Node 테스트에서 공통 사용)

const COMP = { A: 'T', C: 'G', G: 'C', T: 'A', N: 'N' };

export function reverseComplement(seq) {
  let out = '';
  for (let i = seq.length - 1; i >= 0; i--) out += COMP[seq[i]] ?? 'N';
  return out;
}

/**
 * 입력 문자열을 정리한다. FASTA 머리글(>)·공백·숫자를 제거하고 대문자로 바꾼다.
 * allowN=true 이면 템플릿에서 N 을 허용한다. 프라이머는 A/C/G/T 만 허용한다.
 */
export function cleanSequence(raw, { allowN = false, label = '서열' } = {}) {
  const warnings = [];
  const lines = String(raw ?? '').split(/\r?\n/);
  const body = lines.filter((l) => !l.trim().startsWith('>')).join('');
  const seq = body.replace(/[\s\d]/g, '').toUpperCase();
  if (!seq) return { seq: '', error: `${label}을(를) 입력해 주세요.`, warnings };
  const allowed = allowN ? /^[ACGTN]+$/ : /^[ACGT]+$/;
  if (!allowed.test(seq)) {
    const bad = [...new Set(seq.replace(allowN ? /[ACGTN]/g : /[ACGT]/g, ''))].join(', ');
    let hint = '';
    if (bad.includes('U')) hint = ' RNA 서열(U)은 DNA 서열(T)로 바꿔서 입력해 주세요.';
    else if (/[RYKMSWBDHV]/.test(bad)) hint = ' 변이염기(R, Y 등)는 지원하지 않아요. A, C, G, T 중 하나로 정해 주세요.';
    return { seq, error: `${label}에 사용할 수 없는 문자가 있어요: ${bad}.${hint}`, warnings };
  }
  if (allowN && /N/.test(seq)) {
    const n = (seq.match(/N/g) || []).length;
    warnings.push(`${label}에 N 이 ${n}개 있어요. Primer3 는 N 이 포함된 구간에서 프라이머를 만들지 않아요.`);
  }
  return { seq, error: null, warnings };
}

/** 길이가 같은 두 서열의 불일치 개수와 마지막(3') 5개 염기 내 불일치 여부 */
function mismatches(a, b) {
  let n = 0;
  let end3 = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      n++;
      if (i >= a.length - 5) end3 = true;
    }
  }
  return { n, end3 };
}

/**
 * 프라이머가 템플릿(위쪽 가닥)에서 결합하는 자리를 찾는다.
 * strand 'plus'  : 프라이머와 동일한 서열이 위쪽 가닥에 있음 (정방향 프라이머 방식)
 * strand 'minus' : 프라이머의 역상보 서열이 위쪽 가닥에 있음 (역방향 프라이머 방식)
 * 반환 좌표는 1-based, 위쪽 가닥 기준 [start, end].
 * 정확히 일치하는 자리가 없으면 불일치 maxMismatch 개 이하의 근사 자리를 찾는다.
 */
export function findSites(template, primer, strand, maxMismatch = 3) {
  const query = strand === 'plus' ? primer : reverseComplement(primer);
  const sites = [];
  let from = 0;
  for (;;) {
    const i = template.indexOf(query, from);
    if (i < 0) break;
    sites.push({ start: i + 1, end: i + query.length, mismatches: 0, exact: true, strand });
    from = i + 1;
  }
  if (sites.length) return sites;
  if (query.length > template.length) return sites;
  for (let i = 0; i + query.length <= template.length; i++) {
    const win = template.slice(i, i + query.length);
    // 프라이머 3' 말단이 위치하는 쪽 기준으로 판정
    const m = mismatches(strand === 'plus' ? win : reverseComplement(win), primer);
    if (m.n <= maxMismatch) {
      sites.push({ start: i + 1, end: i + query.length, mismatches: m.n, exact: false, end3Mismatch: m.end3, strand });
    }
  }
  return sites;
}

/** 정방향 자리와 역방향 자리의 모든 조합 중 올바른 방향(정방향이 상류)의 산물 목록 */
export function findProducts(fSites, rSites) {
  const out = [];
  for (const f of fSites) {
    for (const r of rSites) {
      if (f.start < r.start && f.end < r.end) {
        out.push({ start: f.start, end: r.end, size: r.end - f.start + 1, f, r });
      }
    }
  }
  return out.sort((a, b) => a.size - b.size);
}
