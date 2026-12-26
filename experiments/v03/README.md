# 실험 데이터 사전

모두 시드 기반 가상 대전이며 실서비스 로그가 아니다. Node 24, Python 3 표준 라이브러리와 설치된 워크스페이스 패키지를 사용한다. 저장소 루트에서 실행한다. 원본 재집계는 `python3 scripts/measure.py` 한 줄로 가능하다.

```sh
export OUT=$(mktemp -d)
OUT="$OUT" node scripts/series.mjs default
gzip -cn "$OUT/default.json" >experiments/v03/reproduction.json.gz
bash scripts/run-lab.sh screen
bash scripts/run-lab.sh matrix
bash scripts/run-lab.sh controls
bash scripts/run-lab.sh validate D-cap12
bash scripts/run-lab.sh validate D
node scripts/audit-design.mjs >experiments/v03/design.json
bash scripts/run-lab.sh matched
node scripts/probes.mjs >experiments/v03/probes.json
python3 scripts/measure.py "$OUT"
```

- reproduction.json.gz는 v0.2 기본 조건 원본 504건이다. matches.jsonl.gz는 v0.3 관찰값으로 줄마다 한 매치다. condition + i로 식별한다. 병렬 실행 수는 JOBS로 지정한다. 실행 시간은 부하에 따라 달라진다.
- seed, n, first는 시드·인원·첫 선공이다. roles와 difficulties는 좌석 순이다. w는 우승 좌석 배열이다. h는 세트별 [선공, 공동 1위 배열, 지급점 배열(1/12), 유지 수 배열, 마지막 라운드]다.
- designs는 등록 순서대로 [좌석, 유형, 전체 동치 벡터, 비용, 가능 공개, 필요 생략, 예상 점수, 노출 지표, 첫 8항 고유 값 수, 유지 가치, 중복 제거 후보 수, 분기 후보 수]다. 노출은 차분 다양성으로 만든 휴리스틱이며 검증된 확률이 아니다.
- forecasts는 [좌석, 확신도, 제출, 정답], finals는 [좌석, 공개 수, 확신도, 제출, 후보 내 정답, 최상위 가설 정답, 대상 유형]이다. 미제출의 정답 여부는 성공률에서 제외한다. 평가기는 결정 후에만 실제 목표 벡터를 본다. bots에는 전달하지 않는다.
- ends는 종료 원인 목록이다. work는 좌석별 [누적 후보 슬롯, 실제 방문 수, 정책 실행 ms, 행동 수]다. ms는 매치 전체 결정 누적 시간이다. metrics의 stolen과 positive는 1/6점 단위다. penalty는 매치 전체 무득점 공개 수다.
- probes.json은 별도 추론 검사, 예산별 500개 동일 손패의 A/B/C/D 등록 가능 여부, 첫 패의 전체 후보 평가 trace, 분기 수를 포함한다. 검증용 합성식은 실제 매치에서 제출한 식이 아니다.
