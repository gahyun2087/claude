// 비교용: 데이터 3개의 설계 결과(상위 10쌍)를 JSON 으로 출력
import { readFileSync } from 'node:fs';
import { designPrimers } from '../js/design.js';
const data = JSON.parse(readFileSync(new URL('../data/eval_dataset.json', import.meta.url))).entries;
const out = {};
for (const e of [data[0], data[3], data[10], data[4]]) {
  const d = await designPrimers(e.template, { numReturn: 10 });
  out[e.id] = d.pairs.map((p) => [p.forward.seq, p.reverse.seq, p.forward.tm, p.reverse.tm, p.penalty, p.productSize, p.forward.hairpin, p.complAny]);
}
console.log(JSON.stringify(out));
