# PCR Primer Design & Evaluation Tool

브라우저에서 실행되는 정적 웹 도구입니다. 서버·설치 없이 Primer3 2.6.1(WebAssembly)로 프라이머를 분석·설계하고, 논문 프라이머로 설계 결과를 평가합니다.

- **Primer Analysis**: 기존 프라이머의 길이·GC%·Tm·결합 위치·산물 길이·헤어핀/다이머
- **Primer Design**: 조건을 정해 Primer3 로 후보 설계, 표로 비교, CSV 저장
- **Primer Evaluation**: 논문 프라이머 13쌍을 정답으로 Top-1/5/10 Inclusion Rate 계산

## 구조
- `index.html`, `css/`, `js/` — 화면과 로직 (`js/seq.js` 서열, `analysis.js`, `design.js`, `evaluate.js`, `primer3.js`)
- `vendor/primer3/` — Primer3 WASM ([pieetie/primer3-wasm](https://github.com/pieetie/primer3-wasm), GPL-2.0)
- `data/eval_dataset.json` — 평가 데이터(논문 출처, RefSeq 서열), `scripts/build_dataset.py` 로 생성
- `test/run.mjs` — 자동 테스트 (`node test/run.mjs`)

로컬 실행: `python3 -m http.server 5173` 후 http://localhost:5173 (file:// 로는 WASM 이 열리지 않음).
GitHub Pages: 저장소 루트를 그대로 게시하면 됩니다.

방법·한계·검증 현황은 앱의 “방법·검증 현황” 탭을 보세요. 라이선스: GPL-2.0.
