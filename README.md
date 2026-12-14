# PCR Primer Design & Evaluation Tool

브라우저에서 실행되는 정적 웹 도구입니다. 서버나 설치 없이 Primer3 2.6.1(WebAssembly)로 프라이머를 분석·설계하고, 논문에 실제로 쓰인 프라이머를 기준으로 설계 결과를 평가합니다.

- 실행 주소(GitHub Pages): https://gahyun2087.github.io/claude/
- 라이선스: GPL-2.0 (Primer3 WASM 포함)

## 1. 이론 배경

### PCR과 프라이머
PCR(중합효소 연쇄반응)은 세 단계를 반복해 특정 구간을 지수적으로 증폭합니다. ① Denaturation(변성, 약 95 °C): 이중가닥이 단일가닥으로 풀립니다. ② Annealing(결합, 보통 55–65 °C): 프라이머가 주형의 상보 서열에 붙습니다. ③ Elongation/Extension(신장, 약 72 °C): DNA 중합효소가 프라이머 3′ 끝에서부터 새 가닥을 합성합니다. 이 사이클을 보통 25–40회 반복합니다.

### 좋은 프라이머를 가르는 특성
| 특성 | 의미 | 일반적 기준 |
|---|---|---|
| 길이 | 특이성과 결합 효율의 균형 | 18–25 nt |
| Tm | 이중가닥의 절반이 풀리는 온도. 결합 온도를 정하는 기준 | 57–63 °C, 쌍의 Tm 차이 ≤ 3–5 °C |
| GC 함량 | 높을수록 결합이 강함 | 40–60% |
| 3′ 말단 | 중합효소가 연장을 시작하는 곳. 안정성이 너무 높으면 비특이 증폭 | 3′ 끝 5 nt 중 GC 3개 이하 |
| 헤어핀 | 프라이머 내부 상보 서열이 접힘 | 구조의 Tm 이 결합 온도보다 충분히 낮을 것 |
| 자기/쌍 다이머 | 프라이머끼리 결합해 산물 대신 다이머가 증폭됨 | 특히 3′ 끝 상보를 피할 것 |
| 산물 길이 | qPCR 은 짧게, 일반 PCR 은 길게 | qPCR 70–200 bp |

### Tm 계산
Primer3 는 최근접 이웃(nearest-neighbor) 열역학 모델(SantaLucia 1998)과 염 농도 보정으로 Tm 을 계산합니다. 단순한 GC 개수 공식보다 서열 순서와 이온 조건을 반영하므로 더 정확합니다. 헤어핀·다이머도 열역학 정렬(thermodynamic alignment)로 구조의 Tm 을 계산합니다.

### Primer3 의 순위: penalty
Primer3 는 각 프라이머가 최적값(예: 길이 20 nt, Tm 60 °C, GC 50%)에서 벗어난 정도를 가중해 합산한 penalty 를 만들고, 쌍 penalty(두 프라이머 penalty 의 합 + 산물 크기·Tm 차이 등)가 낮은 순으로 후보를 정렬합니다. 이 순위는 열역학 기준을 지켰는지를 보는 것이며, 실제 PCR 성공률을 직접 예측하지는 않습니다.

## 2. 기능

### Primer Analysis (분석)
정방향·역방향 프라이머와 타깃 서열을 넣으면 다음을 계산합니다.
- 길이, GC%, Tm, 헤어핀·자기 다이머·쌍 다이머(Primer3 `check_primers`)
- 타깃 위에서 결합 위치와 산물 길이(`js/seq.js` 가 직접 계산하고 Primer3 값과 교차 확인)
- 방향이 뒤바뀐 경우, 결합하지 않는 경우, 잘못된 입력은 경고로 표시

### Primer Design (설계)
타깃 서열에서 프라이머 쌍 후보를 설계합니다.
- 길이, Tm, GC, 산물 크기, 쌍 Tm 차이(기본 3 °C 이하), 반드시 포함할 구간을 조건으로 지정
- 기본 순위는 Primer3 쌍 penalty 순. 표로 비교하고 CSV 로 저장
- 선택 옵션 "선호도 점수로 정렬": Primer3 가 통과시킨 모든 쌍을 논문 프라이머 데이터로 학습한 점수로 다시 정렬 (서열 2,000 nt 이하)

### Primer Evaluation (평가)
논문 프라이머를 설계 단계에 알려 주지 않고, 그 구간 앞뒤 50–300 nt 만 넣었을 때 논문 쌍이 후보 중 몇 번째로 제안되는지 계산합니다.
- 후보 풀: Primer3 가 통과시킨 올리고(길이 18–27 nt, Tm 55–65 °C, GC 20–80%)로 만든 모든 쌍(산물 70–500 bp, Tm 차이 ≤ 5 °C). 보통 수십만 쌍
- 비교 대상: (a) Primer3 기본 순위, (b) 논문 프라이머로 학습한 선호도 점수 (유전자 단위 5-겹 교차검증, 평가 유전자는 학습에서 제외)
- 지표: Top-1/5/10 일치 수, 논문 쌍의 전체 후보 중 백분위(중앙값), 상위 1·5·10·25% 안에 든 수. 무작위 정렬이면 중앙값이 50%
- 사전 계산한 294쌍 벤치마크 결과를 바로 보여 주고, 직접 확인한 13쌍은 화면에서 다시 실행 가능. 내 데이터도 추가 가능

## 3. 평가 결과 (유효 191쌍)
| 지표 | Primer3 기본 | 선호도 점수 |
|---|---|---|
| Top-10 안 | 5 | 0 |
| 논문 쌍 순위 중앙값(상위 %) | 4.4% | 2.4% |
| 상위 5% 안 | 103 | 121 |
| 상위 25% 안 | 151 | 169 |

### 해석과 한계
- 두 방법 모두 논문 쌍을 무작위보다 훨씬 위쪽에 두지만, 서열이 완전히 같은 쌍을 Top-10 에 올리는 경우는 드뭅니다. 후보가 수십만 쌍이기 때문입니다.
- 선호도 점수는 상위 5%·10% 안의 수를 늘렸으나 Top-1/5/10 에서는 Primer3 기본 순위보다 낫지 않았습니다.
- 이 수치는 실험 성공률이 아닙니다. 논문 프라이머와 서열이 다르다고 PCR 이 실패한다는 뜻도 아닙니다.
- 294쌍 중 13쌍은 논문 본문에서 직접 확인했고, 281쌍은 Europe PMC 오픈액세스 논문에서 자동 수집해 RefSeq 에 한 쌍으로 결합하는지만 확인했습니다. 논문 프라이머가 후보 풀 조건을 통과하지 못한 103쌍은 평가에서 제외했습니다.
- 평가 결과에 맞춰 학습을 반복 조정하지 않았습니다(평가에 맞춘 튜닝 방지).

## 4. 구조
- `index.html`, `css/` — 화면
- `js/seq.js` 서열 처리, `analysis.js` 분석, `design.js` 설계, `rerank.js` 후보 풀·선호도 점수, `evaluate.js` 평가, `primer3.js` WASM 호출, `app.js` 화면 연결
- `vendor/primer3/` — Primer3 WASM ([pieetie/primer3-wasm](https://github.com/pieetie/primer3-wasm), GPL-2.0)
- `data/` — `benchmark_dataset.json`(294쌍), `templates.json`(RefSeq 서열), `benchmark_results.json`(사전 계산 결과), `model.json`(교차검증 모델), `eval_dataset.json`(직접 확인 13쌍), `about.html`(방법·검증 설명)
- `scripts/` — 데이터 수집(`mine_papers.py`, `build_benchmark.py`, `build_dataset.py`), 학습(`make_features.mjs`, `train.py`), 벤치마크(`run_benchmark.mjs`)
- `test/run.mjs` — 자동 테스트 42개, `test/compare_primer3py.py` — WASM 과 primer3-py 결과 비교

## 5. 실행과 테스트
- 로컬 실행: `python3 -m http.server 5173` 후 http://localhost:5173 (file:// 로는 WASM 이 열리지 않음)
- 테스트: `node test/run.mjs`
- GitHub Pages: 저장소 루트를 그대로 게시
- 벤치마크 재생성 순서: `mine_papers.py` → `build_benchmark.py` → `make_features.mjs` → `train.py` → `run_benchmark.mjs`
