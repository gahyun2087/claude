from concurrent.futures import ThreadPoolExecutor
import re,json,urllib.request,urllib.parse,time
def get(u,n=4):
    for i in range(n):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'x'}),timeout=60).read().decode('utf8','ignore')
        except Exception: time.sleep(1.5)
    return ''
def rc(s): return s[::-1].translate(str.maketrans('ACGT','TGCA'))
H='GAPDH ACTB B2M TNF IL6 IL1B CXCL8 TP53 VEGFA BCL2 BAX CASP3 MYC EGFR STAT3 AKT1 MMP9 MMP2 CDH1 VIM COL1A1 TGFB1 NFKB1 HIF1A PTGS2 IL10 IFNG CCL2 SOD2 NFE2L2 HMOX1 PPARG SIRT1 CDKN1A CCND1 MTOR HPRT1 RPLP0 ACTA2 FN1 SNAI1 CTNNB1 PTEN KRAS BRCA1 IL4 IL17A FOXP3 TLR4 NOS2 ICAM1 SOX2 NANOG POU5F1 ALB CYP3A4 SLC2A1 LDHA'.split()
M='Gapdh Actb Tnf Il6 Il1b Nos2 Ccl2 Il10 Tgfb1 Col1a1 Acta2 Mmp9 Ifng Cxcl1 Sod2 Hmox1 Nfe2l2 Ppargc1a Bax Bcl2 Casp3 Vegfa Hif1a Sirt1 Il4 Il17a Foxp3 Tlr4 Nfkb1 Myc Trp53 Fn1 Cdh1 Vim Ptgs2 Icam1 Pparg Srebf1 Fasn Ucp1'.split()
genes=[(g,'Homo sapiens') for g in H]+[(g,'Mus musculus') for g in M]
def txs(g,sp):
    q=f'{g}[Gene Name] AND "{sp}"[Organism] AND refseq[filter] AND biomol_mrna[prop]'
    r=get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=nuccore&retmax=8&retmode=json&term='+urllib.parse.quote(q))
    try: ids=json.loads(r)['esearchresult']['idlist']
    except Exception: return {}
    time.sleep(0.4)
    fa=get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=nuccore&rettype=fasta&id='+','.join(ids))
    out={}
    for blk in fa.split('>')[1:]:
        h,_,s=blk.partition('\n'); acc=h.split()[0]
        if acc.startswith('NM_'): out[acc]=''.join(s.split()).upper()
    time.sleep(0.4); return out
T={}
for g,sp in genes:
    T[(g,sp)]=txs(g,sp); print(g,len(T[(g,sp)]),flush=True)
def paper(a):
    g,sp,it=a; pm=it.get('pmcid')
    if not pm: return []
    x=get(f'https://www.ebi.ac.uk/europepmc/webservices/rest/{pm}/fullTextXML')
    t=re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',x)).upper()
    res=[]
    for m in re.finditer(r'(?<![ACGT])[ACGT]{18,30}(?![ACGT])',t):
        f=m.group(0)
        for acc,seq in T[(g,sp)].items():
            i=seq.find(f)
            if i<0 or seq.count(f)!=1: continue
            for m2 in re.finditer(r'(?<![ACGT])[ACGT]{18,30}(?![ACGT])',t[m.end():m.end()+120]):
                r_=m2.group(0); j=seq.find(rc(r_))
                if j>i+len(f)+20 and 50<=j+len(r_)-i<=500 and seq.count(rc(r_))==1:
                    res.append(dict(gene=g,species=sp,acc=acc,pmcid=pm,pmid=it['id'],year=it.get('pubYear'),forward=f,reverse=r_))
    return res
jobs=[]
def search(a):
    g,sp,pg=a
    q=f'"{g}" AND "primer" AND ("qPCR" OR "RT-PCR" OR "real-time PCR") AND "{sp}" AND OPEN_ACCESS:y AND SRC:MED AND PUB_YEAR:[2012 TO 2022]'
    r=get('https://www.ebi.ac.uk/europepmc/webservices/rest/search?query='+urllib.parse.quote(q)+f'&format=json&pageSize=25&page={pg}&resultType=lite')
    try: items=json.loads(r)['resultList']['result']
    except Exception: items=[]
    return [(g,sp,it) for it in items]
jobs=[]
with ThreadPoolExecutor(16) as ex:
    for res in ex.map(search,[(g,sp,1) for g,sp in genes if T[(g,sp)]]): jobs+=res
print('jobs',len(jobs),flush=True)
out=[]
with ThreadPoolExecutor(48) as ex:
    for k,r in enumerate(ex.map(paper,jobs)):
        out+=r
        if k%100==0: print(k,len(out),flush=True); json.dump(out,open('mined3.json','w'))
json.dump(out,open('mined3.json','w')); print('done',len(out),flush=True)
