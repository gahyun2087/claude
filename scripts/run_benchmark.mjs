// 3단계: 교차검증 모델로 전체 벤치마크를 계산해 data/benchmark_results.json, data/model.json 저장
// 실행: node scripts/run_benchmark.mjs   (먼저 make_features.mjs, train.py)
import { readFileSync, writeFileSync } from 'node:fs';
import { evaluateEntryPool, summarizePool } from '../js/evaluate.js';

const ds = JSON.parse(readFileSync(new URL('../data/benchmark_dataset.json', import.meta.url))).entries;
const tpl = JSON.parse(readFileSync(new URL('../data/templates.json', import.meta.url)));
const models = JSON.parse(readFileSync('/tmp/models.json'));
const results = [];
for (const e of ds) {
  const pool = JSON.parse(readFileSync(`/tmp/pools/${e.id}.json`));
  const fold = models.foldOf[e.id];
  const model = fold === undefined ? models.final : models.folds[fold];
  const r = await evaluateEntryPool({ ...e, template: tpl[e.acc] }, model, { pool });
  results.push({ ...r, source: e.source, fold: fold ?? null });
}
const summary = summarizePool(results);
const papers = new Set(ds.map((e) => (e.source === 'auto' ? e.reference.split(',')[1].trim() : e.reference)));
const slim = results.map(({ id, name, gene, forward, reverse, reference, status, poolPairs, primer3, learned, source }) => ({ id, name, gene, forward, reverse, reference, status, poolPairs, primer3, learned, source }));
const sub = (src) => summarizePool(results.filter((r) => r.source === src));
writeFileSync(new URL('../data/benchmark_results.json', import.meta.url), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), numPapers: papers.size, summary, manualOnly: sub('manual'), autoOnly: sub('auto'), results: slim }));
writeFileSync(new URL('../data/model.json', import.meta.url), JSON.stringify({ final: models.final, folds: models.folds, foldOf: models.foldOf }));
console.log(JSON.stringify({ summary, manual: sub('manual'), auto: sub('auto') }, null, 1));
