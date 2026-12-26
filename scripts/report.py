"""Generate measured balance tables from scripts/series.mjs JSON files."""
import json, sys
from collections import Counter
from pathlib import Path
from statistics import mean


def ci(values):
    n = len(values)
    if not n:
        return "—"
    p = mean(values)
    z = 1.96
    c = p + z*z/(2*n)
    w = z*(p*(1-p)/n+z*z/(4*n*n))**0.5
    d = 1+z*z/n
    return f"{100*p:.1f} [{100*(c-w)/d:.1f}–{100*(c+w)/d:.1f}] n={n}"


def win(row, i):
    group = row["winners"] if "winners" in row else row["ranking"][0]
    return (i in group)/len(group)


def table(header, rows):
    print("\n|"+header+"|")
    print("|---"*(1+header.count("|"))+"|")
    for row in rows:
        print("|"+"|".join(str(v) for v in row)+"|")


main, seats, sets, design = [], [], [], []
for path in sorted(Path(sys.argv[1]).glob("*.json")):
    key = path.stem
    rows = json.loads(path.read_text())
    assert len(rows) == 504
    history = [h for r in rows for h in r.get("history", [])]
    total = lambda k: sum(r["metrics"][k] for r in rows)
    guesses = sum(r["guesses"] for r in rows)
    correct = total("correct")
    early = {"round8":8,"round10":10}.get(key,6)
    comeback = [not any(h["points"][i]==max(h["points"]) for i in r["winners"])
                for r in rows if (h:=r.get("history",[None])[0])]
    main.append([key, ci([win(r,r["first"]) for r in rows if r["seats"]==2]),
                 round(sum(h["round"] for h in history)/504,2) if history else "—",
                 round(total("reveals")/504,2), round(total("skips")/504,2),
                 round(100*total("hits")/total("predictions"),1),
                 round(100*total("stolen")/total("positive"),1),
                 round(100*mean(r["guesses"]>0 for r in rows),1),
                 ci([1]*correct+[0]*(guesses-correct)),
                 round(100*mean(comeback),1) if history else "—",
                 round(100*mean(h["round"]<early for h in history),1) if history else "—",
                 round(mean(r["botMs"] for r in rows),1)])
    if history:
        kinds = Counter(t for h in history for t in h["types"])
        costs = [c for h in history for c in h["costs"]]
        design.append([key,len(costs)-kinds["none"],len(costs),round(mean(costs),3),
                       *(kinds[t] for t in ["constant","formula","recurrence","branch"])])
    for n in (2,3,4):
        group = [r for r in rows if r["seats"]==n]
        assert len(group)==168
        seats.append([key,n,ci([win(r,r["first"]) for r in group]),
                      *(ci([win(r,i) for r in group]) if i<n else "—" for i in range(4)),
                      *(ci([win(r,p["id"]) for r in group for p in r["players"] if p["difficulty"]==d])
                        for d in ["Easy","Normal","Hard"])])
        for j in range(len(group[0].get("history",[]))):
            items = [r["history"][j] for r in group]
            sets.append([key,n,j+1,ci([win(h,h["first"]) for h in items]),
                         round(mean(sum(h["kept"])/n for h in items),2),
                         round(mean(sum(h["scores"])/(6*n) for h in items),2),
                         round(mean(h["round"] for h in items),2)])
table("조건|2인 첫 선공 매치 승률|라운드|공개|생략|예측%|탈취%|추론 참여%|추론 성공%|역전%|조기%|봇 ms",main)
table("조건|등록|기회|평균 비용|상수|일반식|점화식|분기",design)
table("조건|인원|첫 선공|좌석1|좌석2|좌석3|좌석4|Easy|Normal|Hard",seats)
table("조건|인원|세트|세트 선공 승률|인당 유지|인당 점수|라운드",sets)
