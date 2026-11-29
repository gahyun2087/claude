// 학습 보조: 현재 모델이 높게 보는 오답 쌍(어려운 음성)을 풀에서 뽑아 /tmp/hard.json 에 누적한다.
// 실행: node scripts/hard_negatives.mjs   (train.py 결과 /tmp/models.json 사용)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { rankPairs, makeScorer, fullVec, POOL_SETTINGS as S } from '../js/rerank.js';

const ds = JSON.parse(readFileSync(new URL('../data/benchmark_dataset.json', import.meta.url))).entries;
const models = JSON.parse(readFileSync('/tmp/models.json'));
const hard = existsSync('/tmp/hard.json') ? JSON.parse(readFileSync('/tmp/hard.json')) : {};
const m = makeScorer(models.final);
for (const e of ds) {
  if (models.foldOf[e.id] === undefined) continue;
  const pool = JSON.parse(readFileSync(`/tmp/pools/${e.id}.json`));
  const r = rankPairs(pool, S, { l: { oligo: m.oligoScore, pair: m.pairScore } }, { topK: 40 });
  const neg = r.l.top.filter((t) => !(t.forward.seq === e.forward && t.reverse.seq === e.reverse)).slice(0, 30).map((t) => fullVec(t.forward, t.reverse, t.size));
  hard[e.id] = [...(hard[e.id] || []), ...neg];
}
writeFileSync('/tmp/hard.json', JSON.stringify(hard));
console.log('hard negatives for', Object.keys(hard).length, 'entries');
