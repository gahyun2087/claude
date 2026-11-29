# 자동 수집한 논문 프라이머 + 직접 확인한 13쌍을 하나의 벤치마크로 합친다.
# 입력: /tmp/ev/mined*.json (scripts/mine_papers.py 결과), data/eval_dataset.json. 출력: data/benchmark_dataset.json, data/templates.json
import json, glob, urllib.request, time
def get(u):
    for i in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'x'}),timeout=60).read().decode()
        except Exception: time.sleep(2)
    raise SystemExit('fetch fail')
manual = json.load(open('data/eval_dataset.json'))['entries']
tpl, entries, seen = {}, [], set()
for m in manual:
    tpl[m['targetLabel']] = m['template']
    entries.append(dict(id=m['id'], name=m['name'], gene=('SARS2-E' if m['id']=='corman-e' else 'SARS2-N' if m['id']=='corman-n' else m['name'].split(' (')[0].split()[-1]), acc=m['targetLabel'], forward=m['forward'], reverse=m['reverse'], reference=m['reference'], source='manual'))
    seen.add((m['forward'], m['reverse']))
mined = []
for f in sorted(glob.glob('/tmp/ev/mined3.json') + glob.glob('/tmp/ev/mined3_part.json')):
    mined += json.load(open(f))
# 같은 (정방향, 역방향) 쌍은 한 번만, 한 논문의 같은 유전자는 최대 2쌍
per = {}
n = 0
for m in mined:
    key = (m['forward'], m['reverse'])
    if key in seen: continue
    k2 = (m['pmcid'], m['gene'])
    if per.get(k2, 0) >= 2: continue
    seen.add(key); per[k2] = per.get(k2, 0) + 1; n += 1
    entries.append(dict(id=f"{m['gene']}-{m['pmcid']}-{n}", name=f"{m['species'].split()[0][0]}. {m['gene']}", gene=m['gene'], acc=m['acc'], forward=m['forward'], reverse=m['reverse'],
                        reference=f"PMID {m['pmid']}, {m['pmcid']} ({m['year']})", source='auto'))
for acc in sorted({e['acc'] for e in entries if e['acc'] not in tpl}):
    fa = get(f'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=nuccore&rettype=fasta&id={acc}')
    tpl[acc] = ''.join(fa.split('\n')[1:]).upper(); time.sleep(0.4)
json.dump(dict(entries=entries), open('data/benchmark_dataset.json', 'w'), ensure_ascii=False)
json.dump(tpl, open('data/templates.json', 'w'))
print(len(entries), 'entries,', len({e['gene'].upper() for e in entries}), 'genes,', len({e['reference'].split(',')[1] if e['source']=='auto' else e['reference'] for e in entries}), 'papers')
