// 1단계: 벤치마크 항목마다 Primer3 후보 풀을 만들어 /tmp/pools 에 저장하고, 학습용 특징을 /tmp/feat.json 으로 출력
// 실행: node scripts/make_features.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { buildPool, fullVec, POOL_SETTINGS as S } from '../js/rerank.js';
import { windowFor } from '../js/evaluate.js';
import { reverseComplement } from '../js/seq.js';

const ds = JSON.parse(readFileSync(new URL('../data/benchmark_dataset.json', import.meta.url)));
const tpl = JSON.parse(readFileSync(new URL('../data/templates.json', import.meta.url)));
mkdirSync('/tmp/pools', { recursive: true });
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const rows = [];
for (const e of ds.entries) {
  const file = `/tmp/pools/${e.id}.json`;
  const full = tpl[e.acc];
  const w = windowFor(full, e);
  let pool;
  if (existsSync(file)) pool = JSON.parse(readFileSync(file));
  else { pool = await buildPool(w.seq); writeFileSync(file, JSON.stringify(pool)); }
  const tf = pool.lefts.findIndex((o) => o.seq === e.forward);
  const tr = pool.rights.findIndex((o) => o.seq === e.reverse);
  const row = { id: e.id, group: e.gene.toUpperCase(), pos: null, neg: [] };
  const ok = (f, r) => r.start > f.end && r.end - f.start + 1 >= S.productMin && r.end - f.start + 1 <= S.productMax && Math.abs(f.tm - r.tm) <= S.maxTmDiff;
  if (tf >= 0 && tr >= 0 && ok(pool.lefts[tf], pool.rights[tr])) {
    const f = pool.lefts[tf], r = pool.rights[tr];
    row.pos = fullVec(f, r, r.end - f.start + 1);
    let tries = 0;
    while (row.neg.length < 400 && tries++ < 20000) {
      const a = pool.lefts[Math.floor(rnd() * pool.lefts.length)], b = pool.rights[Math.floor(rnd() * pool.rights.length)];
      if (ok(a, b) && !(a === f && b === r)) row.neg.push(fullVec(a, b, b.end - a.start + 1));
    }
    // 어려운 음성: Primer3 penalty 합이 낮은 상위 쌍 일부
    const cand = [];
    for (let k = 0; k < 40; k++) {
      let best = null;
      for (let t = 0; t < 400; t++) {
        const a = pool.lefts[Math.floor(rnd() * pool.lefts.length)], b = pool.rights[Math.floor(rnd() * pool.rights.length)];
        if (ok(a, b) && (!best || a.penalty + b.penalty < best.s)) best = { a, b, s: a.penalty + b.penalty };
      }
      if (best) cand.push(best);
    }
    for (const c of cand) row.neg.push(fullVec(c.a, c.b, c.b.end - c.a.start + 1));
  }
  rows.push(row);
  console.log(e.id, pool.lefts.length, pool.rights.length, row.pos ? 'in' : 'out');
}
writeFileSync('/tmp/feat.json', JSON.stringify(rows));
