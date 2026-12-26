"""Pack raw match observations and regenerate the v0.3 appendices (stdlib)."""
import gzip, json, random, sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

root = Path("experiments/v03")
archive = root / "matches.jsonl.gz"
if len(sys.argv)>1:
    with gzip.open(archive,"wt",compresslevel=6) as out:
        for path in sorted(Path(sys.argv[1]).glob("*_*.json")):
            for r in json.loads(path.read_text()):
                print(json.dumps(dict(condition=path.stem.split("_")[0],**r),separators=(",",":")),file=out)
groups=defaultdict(list)
with gzip.open(archive,"rt") as data:
    for line in data:
        r=json.loads(line)
        groups[r["condition"]].append(r)
        assert not r.get('failed') and len(r['ends'])==len(r['designs'])==len(r['finals'])
        assert r["metrics"]["correct"]==sum(x[3] and x[5] for x in r["finals"])
        assert r["metrics"]["hits"]==sum(x[2] and x[3] for x in r["forecasts"])
print(sum(map(len,groups.values())),len(groups))

def table(header, rows):
    return "\n|"+header+"|\n"+"|---"*(1+header.count("|"))+"|\n"+"".join("|"+"|".join(map(str,row))+"|\n" for row in rows)

def pct(values):
    a=list(values)
    return round(100*mean(a),2) if a else "—"

def win(w,i):
    return (i in w)/len(w)

def boot(a):
    rng=random.Random(73)
    means=sorted(sum(rng.choices(a,k=len(a)))/len(a) for _ in range(2000))
    return f"{pct(a)} [{100*means[49]:.2f}, {100*means[1949]:.2f}]"

def clusters(rows,fn):
    v=defaultdict(list)
    for r in rows:v[r['seed']].append(fn(r))
    return [mean(x) for x in v.values()]

def stats(f):
    return [len(f),pct(x[3] for x in f),pct(not x[3] for x in f),pct(x[5] for x in f if x[3]),pct(x[3] and x[5] for x in f),pct(x[4] for x in f)]

styles="Greedy Deceptive Aggressive Conservative Inference Adaptive Resource".split()
levels=["Easy","Normal","Hard"]
kinds="constant arithmetic geometric quadratic polynomial modular alternating periodic nonlinear branch digits compound".split()
causes="voluntary missing skips penalty limit round other".split()
summary=[]; choices=[]; stops=[]; seats=[]; breakdown=[]; calibration=[]; first=[]; search=[]
for name,rows in sorted(groups.items()):
    designs=[x for r in rows for x in r['designs']]
    fc=[x for r in rows for x in r['forecasts']]
    finals=[x for r in rows for x in r['finals']]
    ends=Counter(x for r in rows for x in r['ends'])
    freq=Counter(x[1] for x in designs)
    def avg(fn):return round(mean(map(fn,rows)),2)
    def total(k):return sum(r['metrics'][k] for r in rows)
    summary.append([name,len(rows),len(designs),len({d[2] for d in designs}),round(mean(d[3] for d in designs),3),
                    avg(lambda r:r['metrics']['reveals']-r['penalty']),avg(lambda r:r['penalty']),
                    pct(x[2] for x in fc),pct(x[3] for x in fc if x[2]),*stats(finals),
                    round(100*total('stolen')/total('positive'),2)])
    choices.append([name,*[round(freq[k]*100/len(designs),2) for k in kinds]])
    stops.append([name,*[ends[c] for c in causes],pct(h[4]<(8 if name=="eight" else 6) for r in rows for h in r["h"]),
                  pct(not any(r["h"][0][2][i]==max(r["h"][0][2]) for i in r["w"]) for r in rows),
                  avg(lambda r:sum(w[3] for w in r["work"])/r["n"]),avg(lambda r:r["ms"])])
    for n in [2,3,4]:
        sub=[r for r in rows if r["n"]==n]
        if not sub:continue
        def rates(key,labels):
            return [pct(win(r["w"],i) for r in sub for i,v in enumerate(r[key]) if v==label) for label in labels]
        seats.append([name,n,len(sub),*[pct(win(r["w"],i) for r in sub) if i<n else "—" for i in range(4)],*rates("roles",styles),*rates("difficulties",levels)])
        a=clusters(sub,lambda r:win(r["w"],r["first"]))
        first.append([name,n,len(a),boot(a),*[pct(win(r["h"][i][1],r["h"][i][0]) for r in sub) if i<len(sub[0]["h"]) else "—" for i in range(4)]])
    for level in levels:
        w=[x for r in rows for i,x in enumerate(r['work']) if r['difficulties'][i]==level]
        if w:search.append([name,level,len(w),*[round(mean(x[i] for x in w),2) for i in range(3)]])
    if name in ('A','B','C','D') or 'final' in name:
        for i in kinds+list(range(11)):
            f=[x for x in finals if (x[6] if isinstance(i,str) else x[1])==i]
            if f:breakdown.append([name,i,*stats(f)])
        for j in range(5):
            v=[x for x in fc if x[2] and int(x[1]*5)==j]
            if v:calibration.append([name,j*20,len(v),pct(x[1] for x in v),pct(x[3] for x in v)])
report="# 실측 부록 · 모든 비율은 %\n"
report+=table("조건|매치|등록|고유 벡터|비용|정상|벌칙|예측 제출|적중/제출|추론 기회|제출|포기|정답/제출|정답/기회|후보 포함|탈취",summary)
report+=table("조건|"+"|".join(kinds),choices)
report+=table("조건|"+"|".join(causes)+"|조기%|역전%|인당 행동|매치 ms",stops)
report+=table("조건|인원|매치|좌1|좌2|좌3|좌4|"+"|".join(styles+levels),seats)
report+=table("조건|인원|시드|첫 선공 매치 승률 [95%]|1세트 선공|2세트|3세트|4세트",first)
report+=table("조건|난이도|출전|슬롯|방문|ms",search)
report+=table("조건|유형 또는 공개 수|기회|제출|포기|정답/제출|정답/기회|후보 포함",breakdown)
report+=table("조건|확신 구간 하한|제출|평균 확신|실제 적중",calibration)
probes=json.loads((root/"probes.json").read_text())
report+=table("예산|손패|A 가능|B 가능|C 가능|D 가능",[[b,500,*[pct(x['valid'][i] for x in probes['hands'] if x['budget']==b) for i in range(4)]] for b in [600,4000,20000]])
probe=[]
for group in sorted({x["group"] for x in probes["tests"]}):
    for count in [2,4,6,8]:
        t=[x for x in probes["tests"] if x["group"]==group and x["count"]==count]
        probe.append([group,count,len(t),pct(x["covered"] for x in t),pct(x["submitted"] for x in t),pct(x["correct"] for x in t if x["submitted"])])
report+=table("검증 자료|공개 수|기회|후보 포함|제출|정답/제출",probe)
Path("docs/V03_TABLES.md").write_text(report)
matrix="# 전략 교차 대전 · EXPERIMENTAL\n\n행 전략의 승률(%)과 시드 단위 95% 부트스트랩 구간이다. 각 조합은 54개 패를 좌석 교환하여 108매치씩 진행했다. 공동 승리는 균분했다. v0.2 득점표 A에서 비교했다. 두 표의 초기 패는 공유한다.\n"
for key in ["balanced","matrix"]:
    matrix+="\n## "+("동일 난이도 대전" if key=="balanced" else "서로 다른 난이도 대전")+"\n"
    cells=[]
    for s in styles:
        row=[s]
        for t in styles:
            if s==t:row.append("—");continue
            sub=[r for r in groups[key] if set(r["roles"])=={s,t}]
            assert len(sub)==108
            row.append(boot(clusters(sub,lambda r:win(r["w"],r["roles"].index(s)))))
        cells.append(row)
    matrix+=table("전략|"+"|".join(styles),cells)
Path("docs/STRATEGY_MATRIX.md").write_text(matrix)
comparison=[]
for n in (2,3,4):
    for policy in ["D","D-cap12"]:
        a={r["i"]:r for r in groups[f"A-matched{n}"]}
        b=groups[f"{policy}-matched{n}"]
        assert len(a)==len(b)==510
        for r in b:
            assert all(a[r["i"]][k]==r[k] for k in ("roles","difficulties","seed","first"))
        def diff(fn):
            return boot(clusters(b,lambda r:fn(r)-fn(a[r["i"]])))
        comparison.append([n,policy,diff(lambda r:r['metrics']['reveals']/100),
                           diff(lambda r:mean(x[1]=='arithmetic' for x in r["designs"])),
                           diff(lambda r:mean(x[3] for x in r["finals"]))])
with Path("docs/V03_TABLES.md").open("a") as out:
    out.write("\n## 동일 시드 대응 차이 · A 대비 95% 구간\n")
    out.write(table("인원|득점표|공개 장수 차|등차 선택 %p|추론 제출 %p",comparison))
with Path("docs/STRATEGY_MATRIX.md").open("a") as out:
    out.write("\n동일 난이도에서 Aggressive는 여섯 상대 모두에게 표본 승률이 50%를 넘었다. Inference 상대 50.93%와 Adaptive 상대 55.56%의 구간은 50%를 포함한다. 모든 상대에 대한 우위는 입증되지 않았다. 난이도를 섞으면 탐색량 효과도 포함되므로 첫 표를 우선한다. 다중 비교 보정 전의 탐색 결과다.\n")
