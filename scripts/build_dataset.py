import json,re,urllib.request,time
def get(u):
    for i in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'x'}),timeout=60).read().decode()
        except Exception: time.sleep(2)
    raise SystemExit('fetch fail '+u)
def rc(s): return s[::-1].translate(str.maketrans('ACGT','TGCA'))
def fetch(acc,a=None,b=None):
    u=f'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=nuccore&id={acc}&rettype=fasta'+(f'&seq_start={a}&seq_stop={b}' if a else '')
    return ''.join(get(u).split('\n')[1:]).upper()
C='Corman 등, Euro Surveill 2020;25(3):2000045, doi:10.2807/1560-7917.ES.2020.25.3.2000045 (PMID 31992387, PMC6988269)'
E=[
('corman-e','SARS-CoV-2 E 유전자 (Corman)','NC_045512.2',(25745,26972),'ACAGGTACGTTAATAGTTAATAGCGT','ATATTGCAGCAGTACGCACACA',C,'논문 표에 E_Sarbeco_F/R 로 수록된 진단용 실시간 RT-PCR 프라이머'),
('corman-n','SARS-CoV-2 N 유전자 (Corman)','NC_045512.2',(28274,29533),'CACATTGGCACCCGCAATC','GAGGAACGAGAAGAGGCTTG',C,'논문 표에 N_Sarbeco_F/R 로 수록된 진단용 실시간 RT-PCR 프라이머'),
('h-tnf','사람 TNF','NM_000594.4',None,'CTCAGCCTCTTCTCCTTCCTGAT','TCGAGAAGATGATCTGACTGCCT','PMC8667148, PMID 34917196 계열 확인 필요','Table 1 "qPCR primers for mRNAs (Homo sapiens) used in the study"'),
]
E=[e for e in E]
more=[
('h-il6','사람 IL6','NM_000600.5','CACTCACCTCTTCAGAACGAAT','GCTGCTTTCACACATGTTACTC','PMC9816864','본문 Methods 의 qRT-PCR 프라이머 목록(Homo sapiens IL-6)'),
('h-tp53','사람 TP53','NM_000546.6','GTTCCGAGAGCTGAATGAGG','TCTGAGTCAGGCCCTTCTGT','PMC9383036','Table 1 "The primers used for qPCR" (P53)'),
('h-vegfa-1','사람 VEGFA (1)','NM_001025366.3','ATCGAGTACATCTTCAAGCCAT','GTGAGGTTTGATCCGCATAATC','PMC9740273','Table 1 "The primer sequences of qRT-PCR" (VEGFA)'),
('h-vegfa-2','사람 VEGFA (2)','NM_001025366.3','AGGGCAGAATCATCACGAAGT','AGGGTCTCGATTGGATGGCA','PMC8228595','부록 프라이머 표(VEGFA, 논문 표기 NM_001025370, 산물 75 bp)와 qPCR 실험 방법'),
('h-b2m','사람 B2M','NM_004048.4','AGATGAGTATGCCTGCCGTG','GCGGCATCTTCAAACCTCCA','PMC7531117','Table 1 "Primers for real-time PCR" (β2M 기준 유전자)'),
('h-actb','사람 ACTB','NM_001101.5','CTCTTCCAGCCTTCCTTCCT','AGCACTGTGTTGGCGTACAG','PMC13567212','프라이머 표(ACTB, Homo sapiens, 116 bp, 논문 표기 NM_001101.3)와 qPCR 실험 방법'),
('h-gapdh','사람 GAPDH','NM_002046.7','TGTTCGACAGTCAGCCGCAT','CGCCCAATACGACCAAATCCGT','PMC13593628','프라이머 표(GAPDH, Homo sapiens)와 RT-qPCR 실험 방법'),
('m-il6','생쥐 Il6','NM_031168.2','ACAAGTCGGAGGCTTAATTACACAT','AATCAGAATTGCCATTGCACAA','PMC8542925','프라이머 표(Il6)와 SYBR Green 실시간 PCR 실험 방법'),
('m-tnf-1','생쥐 Tnf (1)','NM_013693.3','TGCCTATGTCTCAGCCTCTT','GAGGCCATTTGGGAACTTCT','PMC9576074','RT-qPCR 프라이머 표(Tnf, NM_013693.3, 117 bp)'),
('m-tnf-2','생쥐 Tnf (2)','NM_013693.3','CCACCACGCTCTTCTGTCTA','AGGGTCTGGGCCATAGAACT','PMC8875753','Methods 의 프라이머 목록(Tnfa-F/R)과 qPCR 실험 방법'),
]
# 논문 메타 (Europe PMC)
def meta(pm):
    j=json.loads(get(f'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=PMCID:{pm}&format=json&resultType=lite'))['resultList']['result'][0]
    return f"{j.get('authorString','').split(',')[0]} 등, {j['journalTitle'] if 'journalTitle' in j else ''} {j.get('pubYear','')}, PMID {j['id']}, {pm}" + (f", doi:{j['doi']}" if j.get('doi') else '')
entries=[]
for id_,name,acc,rng,f,r,ref,ev in E[:2]:
    t=fetch(acc,*rng); entries.append(dict(id=id_,name=name,targetLabel=f'{acc}:{rng[0]}-{rng[1]}',template=t,forward=f,reverse=r,reference=ref,evidence=ev))
for id_,name,acc,f,r,pm,ev in more+[('h-tnf','사람 TNF','NM_000594.4','CTCAGCCTCTTCTCCTTCCTGAT','TCGAGAAGATGATCTGACTGCCT','PMC8667148','Table 1 "qPCR primers for mRNAs (Homo sapiens) used in the study" (TNF-α)')]:
    t=fetch(acc); entries.append(dict(id=id_,name=name,targetLabel=acc,template=t,forward=f,reverse=r,reference=meta(pm),evidence=ev))
order=['corman-e','corman-n','h-tnf','h-il6','h-tp53','h-vegfa-1','h-vegfa-2','h-b2m','h-actb','h-gapdh','m-il6','m-tnf-1','m-tnf-2']
entries.sort(key=lambda e:order.index(e['id']))
for e in entries:
    t=e['template']; i=t.find(e['forward']); j=t.find(rc(e['reverse']))
    assert i>=0 and j>i and t.count(e['forward'])==1 and t.count(rc(e['reverse']))==1,e['id']
    e['ampliconStart']=i+1; e['ampliconEnd']=j+len(e['reverse']); e['ampliconSize']=e['ampliconEnd']-i
    e['exampleWindow']=[max(0,i-80),min(len(t),j+len(e['reverse'])+80)]
    print(e['id'],len(t),e['ampliconSize'],e['reference'][:90])
json.dump(dict(note='모든 항목: 논문 본문/표의 프라이머 서열이 RefSeq 서열에서 정확히 한 쌍으로 결합함을 스크립트로 확인함.',entries=entries),open('data/eval_dataset.json','w'),ensure_ascii=False,indent=1)
