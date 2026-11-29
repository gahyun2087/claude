# 개발 확인용(사용자는 필요 없음): WASM 결과와 primer3-py(네이티브 Primer3 2.6.x) 결과를 비교한다.
# 실행: node test/dump_wasm.mjs > /tmp/wasm.json && uv run --with primer3-py python test/compare_primer3py.py /tmp/wasm.json
import json, sys
import primer3
wasm = json.load(open(sys.argv[1]))
data = {e['id']: e for e in json.load(open('data/eval_dataset.json'))['entries']}
bad = 0
for k, rows in wasm.items():
    r = primer3.bindings.design_primers(
        {'SEQUENCE_ID': k, 'SEQUENCE_TEMPLATE': data[k]['template']},
        {'PRIMER_TASK': 'generic', 'PRIMER_PICK_LEFT_PRIMER': 1, 'PRIMER_PICK_RIGHT_PRIMER': 1, 'PRIMER_PICK_INTERNAL_OLIGO': 0,
         'PRIMER_NUM_RETURN': 10, 'PRIMER_MIN_SIZE': 18, 'PRIMER_OPT_SIZE': 20, 'PRIMER_MAX_SIZE': 27,
         'PRIMER_MIN_GC': 40, 'PRIMER_MAX_GC': 60, 'PRIMER_MIN_TM': 57, 'PRIMER_OPT_TM': 60, 'PRIMER_MAX_TM': 63,
         'PRIMER_PAIR_MAX_DIFF_TM': 3, 'PRIMER_PRODUCT_SIZE_RANGE': [[100, 300]],
         'PRIMER_THERMODYNAMIC_OLIGO_ALIGNMENT': 1, 'PRIMER_TM_FORMULA': 1, 'PRIMER_SALT_CORRECTION_FORMULA': 1,
         'PRIMER_SALT_MONOVALENT': 50.0, 'PRIMER_SALT_DIVALENT': 1.5, 'PRIMER_DNTP_CONC': 0.6, 'PRIMER_DNA_CONC': 50.0})
    n = r['PRIMER_PAIR_NUM_RETURNED']
    py = [(r[f'PRIMER_LEFT_{i}_SEQUENCE'], r[f'PRIMER_RIGHT_{i}_SEQUENCE'], r[f'PRIMER_LEFT_{i}_TM'], r[f'PRIMER_RIGHT_{i}_TM'], r[f'PRIMER_PAIR_{i}_PENALTY'], r[f'PRIMER_PAIR_{i}_PRODUCT_SIZE'], r[f'PRIMER_LEFT_{i}_HAIRPIN_TH'], r[f'PRIMER_PAIR_{i}_COMPL_ANY_TH']) for i in range(n)]
    same = len(py) == len(rows) and all(a[0] == b[0] and a[1] == b[1] and a[5] == b[5] and all(abs(x - y) < 0.01 for x, y in zip(a[2:5] + a[6:], b[2:5] + b[6:])) for a, b in zip(py, rows))
    print(k, '일치' if same else '불일치', len(rows), '쌍')
    bad += not same
sys.exit(bad)
