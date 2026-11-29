# 2단계: 논문 프라이머 선호도 점수 학습 (표준화 + L2 로지스틱 회귀, 유전자 단위 교차검증)
# 실행: uv run --with scikit-learn --with numpy python scripts/train.py
import json, sys
import numpy as np
from sklearn.linear_model import LogisticRegression

import os
rows = [r for r in json.load(open('/tmp/feat.json')) if r['pos']]
hard = json.load(open('/tmp/hard.json')) if os.path.exists('/tmp/hard.json') else {}
for r in rows: r['neg'] = r['neg'] + hard.get(r['id'], [])
groups = sorted({r['group'] for r in rows})
rng = np.random.RandomState(7)
rng.shuffle(groups)
K = 5
fold_of = {g: i % K for i, g in enumerate(groups)}

def fit(rs):
    X = np.array([v for r in rs for v in [r['pos']] + r['neg']])
    y = np.array([l for r in rs for l in [1] + [0] * len(r['neg'])])
    # 양성 1개당 음성 수백 개: 표본 가중치로 균형
    w = np.where(y == 1, 20.0, 1.0)
    mean, std = X.mean(0), X.std(0) + 1e-9
    clf = LogisticRegression(C=0.05, max_iter=2000)
    clf.fit((X - mean) / std, y, sample_weight=w)
    return dict(mean=mean.tolist(), std=std.tolist(), w=clf.coef_[0].tolist(), b=float(clf.intercept_[0]))

out = {'folds': {}, 'foldOf': {}}
for k in range(K):
    out['folds'][k] = fit([r for r in rows if fold_of[r['group']] != k])
for r in rows: out['foldOf'][r['id']] = fold_of[r['group']]
out['final'] = fit(rows)
json.dump(out, open('/tmp/models.json', 'w'))
print('항목', len(rows), '유전자', len(groups))
