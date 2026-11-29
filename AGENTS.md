## 이 앱
PCR 프라이머 분석·설계·평가 정적 웹 도구(GitHub Pages 용, 서버 없음). 한국어 화면.
- Primer Analysis: Primer3 check_primers 로 Tm/GC/헤어핀/다이머, 결합 위치·산물 길이는 js/seq.js 가 계산하고 Primer3 산물 길이와 교차 확인.
- Primer Design: Primer3 generic 설계, 순위는 Primer3 쌍 penalty 순. Tm 차이 상한 기본 3 °C.
- Primer Evaluation(재작성): data/benchmark_dataset.json 294쌍(수동 13 + 자동수집 281)으로 후보 풀 전체에서 논문 쌍의 순위·백분위 계산. Primer3 기본 순위 vs 학습 점수(교차검증). 결과: Primer3 Top-10 5/191, 중앙값 상위 4.4%; 학습 점수 Top-10 0/191, 중앙값 2.4%. 재학습 반복 금지(평가에 맞춘 튜닝). scripts/ 에 수집·학습·벤치마크 스크립트.
- (이전) data/eval_dataset.json 의 논문 프라이머 13쌍(실제 논문 본문에서 확인, RefSeq 로 위치 검증)을 설계 단계에 숨기고 서열 완전 일치 순위로 Top-1/5/10 계산. ±5 nt 근접 순위는 보조 지표일 뿐 비율 계산에 쓰지 않음.
- 평가 결과가 낮아도그대로 보고한다. 실제 PCR 성공률로 과장하지 말 것. 정답을 보고 설계 조건을 바꾸지 말 것.
- 사용자 결정: HTML/CSS/JS 만, 설치 불필요, Primer3 WASM 은 vendor/ 에 포함.
- 테스트: node test/run.mjs (42개), WASM 대 primer3-py 비교는 test/compare_primer3py.py.
