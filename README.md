# APORIA — 온라인 수열 전략 카드게임
**제품·개발 명세 v0.1.0 | 2026-12-26 | 개발 착수용**

> 자신의 패에서 규칙을 창조하라. 상대의 규칙을 밝혀라.

## 1. 제품 정의
APORIA(아포리아)는 비공개 숫자 카드로 결정론적 수열을 설계해 순차적으로 공개하고, 상대의 다음 항 및 규칙을 추론하는 2~4인 불완전정보 전략 게임이다. 수학적 창의성, 확률적 의사결정, 심리전, 정보 노출과 점수 관리가 핵심이다. 교육용 퀴즈가 아니라 독립적인 경쟁 전략 게임을 지향한다.

### 핵심 원칙
- 수열의 규칙은 플레이어가 직접 만들며, 시작 전 확정한 뒤 수정할 수 없다.
- 더 많은 카드를 쓰는 것과 규칙을 숨기는 것 사이에 갈등이 존재한다.
- 낮은 복잡도는 높은 득점, 높은 복잡도는 정보 은폐에 유리하도록 설계한다.
- 추론 성공의 보상과 실패의 위험이 승패에 실질적인 영향을 준다.
- 서버가 완전한 게임 상태를 보유하며 공개 가능한 정보만 전달한다.

## 2. MVP 범위
**필수(P0):** 2~4인 방 코드 친선전, 사람과 봇 혼합 좌석, 1인 봇전(나머지 좌석 봇), 게스트 세션, 준비/교환/규칙 편집 및 확정, 턴·예측·생략·종료·추론, 최종 결과, 재접속, 기본 리플레이, 한국어 UI, Docker 실행 가능.
**후속(P1):** 영문 UI, 계정 및 영구 전적, 튜토리얼 확장, 봇 성격 선택, 관전(지연 공개), 고급 리플레이/분석.
**범위 밖(P2):** 랭크 매칭, 시즌, 상점/결제, 모바일 네이티브 앱, 커뮤니티 채팅, 5인 이상. MVP는 반응형 웹이다. 실물 카드 제작이나 기존 게임 디자인 복제는 범위 밖이다.

### 사용자 여정
홈 → 방 생성/입장/봇전 → 로비/좌석 준비 → 비공개 카드 지급 → 교환 → 수열 작성 및 잠금 → 턴 반복 → 최종 추론 또는 즉시 종료 → 결과 공개 → 재대전.
방 주인은 인원(2~4), 봇 난이도, 기본 타이머를 선택한다. 매치 시작 이후 인원·게임 설정 변경은 금지한다.

## 3. 시작 설정
| 요소 | v0.1 기본값 |
|---|---|
| 숫자 및 덱 | 공용 0~99 각 2장, 총 200장 |
| 초기 패 | 20장, 비공개, 고유 카드 ID 보유 |
| 교환 | 최대 2회, 회당 0~5장, 비용 없음 |
| 수열 | 최초 23개 항 계산 및 고정 |
| 복잡도 | 최대 12, 카드당 1~5점 |
| 생략 | 3회, 순서대로 -2/-4/-6점 |
| 예측 성공 | 공개 카드의 정상 득점 유지 후 카드당 보상의 2배 탈취 |
| 예측 실패 | 다음 항 무득점 강제 공개; 불가 시 생략 또는 종료 |
| 규칙 추론 | 첫 23항 값이 정확히 같을 때 정답 |
| 인원 | 2~4, 사람/봇 혼합 |
| 점수 | 음수 허용, 다인전 분할을 위해 내부 1/6점 정수 단위 |
| 선공 | 매치마다 무작위 |

## 4. 명세 파일 읽는 순서
1. [게임 규칙](docs/GAME_RULES.md) — 상태 전이 및 모든 주요 예외
2. [수열 DSL](docs/SEQUENCE_DSL.md) — 문법, 복잡도 비용, 정확한 평가
3. [봇 설계](docs/BOT_DESIGN.md) — 탐색, 공개정보만 이용, 난이도
4. [아키텍처](docs/ARCHITECTURE.md) — 모듈, 네트워크 계약, 저장/보안
5. [UI 설계](docs/UI_DESIGN.md) — 화면, 상호작용, 접근성
6. [테스트](docs/TEST_SPEC.md) — 검수 사례 및 시뮬레이션 지표
7. [로드맵](docs/ROADMAP.md) — 구현 순서, 미확정 사항, 검수
8. [Codex 지침](AGENTS.md) — 모든 구현에 적용

## 5. 출처와 결정 상태
- 확정: 이름 APORIA, 숫자 범위/초기 패/교환, 엄격한 수열+유료 제한 생략, 복잡도 상한+득점 보정, 무득점 예측 실패, 자발적 종료, 최초 23항 동치, 기존 점수 탈취, 봇전 및 다인전.
- 이전 논의의 제안값을 채택한 시험 설정: 비용 12 및 세부 비용표, 2배 탈취, 3회 생략/2·4·6점, 종료 후 숫자 예측 금지, 최종 추론과 동점 기준.
- 이번 명세에서 구현을 위해 정한 임시 결정: 공용 덱/교환 폐기 더미, 2~4인 상한, 다인전 탈락·분할 점수·동시 선언 처리, 타이머, DSL 세부 문법/비용 계산, 규칙의 첫 23항 정수 및 범위 조건, 게스트 서비스 구조. 사용자가 아직 별도로 승인하지 않은 밸런스 가설이며 변경 가능하다.
- 이전 가상실험 180경기는 제한된 공통 후보군과 항상 같은 선공 배치로 수행되었다. 복잡도/예측 정책도 단순화되었으므로 승률을 실제 균형의 증거로 쓰지 않는다. 구현 후 독립 후보군·교차 선공으로 다시 측정한다.
- 이름의 선행 상표·서비스명·도메인 중복은 검토하지 않았다. 공개 출시 전에 별도 확인한다.

## 6. 완료 정의
한 사람은 봇 1~3명과 끝까지 플레이할 수 있고, 다른 브라우저의 친구 1~3명과 방 코드로 같은 매치를 플레이할 수 있다. 게임 규칙 테스트 및 비공개 정보 누출 테스트를 포함한 검증이 통과하며, 문서화된 Docker 명령으로 로컬 재현 가능해야 한다. 명세는 구현이 완료되었다는 의미가 아니다.

## 7. 현재 실행 가능한 개발 명령

Node.js 24와 pnpm 10.34.7을 사용한다. 현재 작업공간에는 수열 DSL, 게임 엔진, 봇, 시뮬레이터, 서버·로비와 한국어 웹 UI가 있다.

```sh
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check`는 ESLint, 엄격한 TypeScript 검사, Vitest를 순서대로 실행한다. 패키지 하나의 사례를 확인하려면 `pnpm test packages/sequence` 또는 `pnpm test packages/game-engine`을 사용한다.

- `@aporia/sequence`의 parseRule, evaluate, preview, commit, hypothesis로 등록식과 가설을 검증한다. Node 전용 `@aporia/sequence/worker`는 기한을 둔 비공개 미리보기와 가설 평가를 제공한다.
- `@aporia/game-engine`의 createMatch는 주입받은 덱·선공·시각으로 시작한다. 운영용 `@aporia/game-engine/deal`은 안전한 난수로 덱과 선공을 정한다. reduce는 인증된 명령과 서버 접수 시각으로 다음 상태 및 공개 이벤트를 반환한다. 참가자에게 전달할 데이터는 playerView로 만든다.
- 테이블 재설계와 릴리스 후보 검증 결과는 [릴리스 후보 검수 기록](docs/RELEASE_CANDIDATE.md)에 있다. 구현 과정에서 채택한 경계 판정은 [ADR-0001](docs/adr/0001-ruleset.md)에 기록했다.

### 봇 경기 시뮬레이션

```sh
pnpm --silent simulate --matches 102 --seed 20261226 > matches.json
pnpm --silent simulate --matches 6 --seats 4 --difficulty Hard --format csv > seats.csv
```

좌석 수를 생략하면 2·3·4인전을 순환한다. 경기마다 지정한 시작 시드를 1씩 증가시키고 덱·선공·좌석별 봇의 난수를 분리한다. 난이도를 생략하면 Easy·Normal·Hard를 섞는다. JSON은 경기별 결과, CSV는 좌석별 결과이며 점수 6틱이 1점이다.

봇은 자신의 플레이어 화면과 시드, 탐색 예산을 받는다. 손패의 중복값과 남은 생략 비용을 고려해 수열을 고르고, 공개된 항 번호·값과 정상 공개 보상으로 상대 후보를 좁힌다. 후보군 밖의 규칙에도 확률을 남긴다. 교환할 때는 상위 세 후보가 쓸 카드를 우선 보존한다.

시뮬레이터의 기본 탐색 예산은 결정당 후보 240회다. `--budget`으로 변경할 수 있으며 실제 탐색량은 난이도별 상한(Easy 600, Normal 4,000, Hard 20,000) 이내다. 시간에 따른 결과 편차를 피하도록 CLI는 후보 수를 기준으로 실행한다. 서버 연결용 `@aporia/bot/worker`는 교환·작성 3초, 다른 결정 1초가 지나면 해당 단계에서 가능한 대체 행동을 반환한다. 호출자는 함께 반환된 단계 토큰으로 엔진에 제출한다.

### 서버와 로비 실행

Node.js 24, pnpm 10.34.7, Docker Compose를 사용한다. 최초 1회 빈 개발 환경에서 아래와 같이 로컬 설정을 만든다. 생성된 비밀값은 재시작할 때도 같은 파일을 사용한다.

```sh
cp -n .env.example .env
node --input-type=module -e 'import {appendFileSync,readFileSync} from "node:fs"; import {randomBytes} from "node:crypto"; for(const k of ["POSTGRES_PASSWORD","COOKIE_SECRET"]) if(!readFileSync(".env","utf8").split("\n").some(l=>l.startsWith(k+"="))) appendFileSync(".env",k+"="+randomBytes(32).toString("hex")+"\n");'
docker compose up --build -d --wait
```

기본 주소는 `http://localhost:3000`이다. `GET /health`에서 DB 연결을 확인할 수 있다. 서버는 시작할 때 초기 스키마를 적용하고 저장된 경기를 복구한다. 외부 PostgreSQL을 사용하려면 `DATABASE_URL`을 지정한다. 운영 HTTPS 주소는 `PUBLIC_ORIGIN`으로 지정한다. 로컬 검수 후에는 `docker compose down`으로 앱과 DB를 중지한다. 경기 데이터는 볼륨에 남는다. 소스에서 서버를 직접 실행할 때는 Compose 앱을 중지한 뒤 `docker compose up -d --wait db`, `pnpm install --frozen-lockfile`, `pnpm web:build`, `pnpm server` 순서로 실행한다.

실행 중인 Compose DB의 백업을 임시 PostgreSQL에 복원해 확인하려면 `bash scripts/verify-restore.sh`를 실행한다. [복원 검증 결과와 사용자 플레이테스트 항목](docs/RELEASE_CANDIDATE.md#백업-복원-검증)

**클라이언트 연결 순서**

1. `POST /api/session`에 JSON `{"name":"플레이어"}`를 보내고 응답의 HttpOnly 쿠키를 유지한다. 같은 쿠키로 다시 호출하면 기존 좌석을 사용할 수 있다.
2. `POST /api/rooms`에 `{"maxPlayers":3,"botConfig":["Normal"]}`을 보낸다. 응답은 `roomId`, `joinCode`, 로비 좌석을 포함한다. 초대받은 게스트는 `GET /api/rooms/:code`로 방을 확인한다.
3. 같은 Origin과 쿠키로 Socket.IO 기본 경로에 `transports: ["websocket"]`으로 연결한다. `COMMAND`에 `{requestId, roomId, type, payload}`를 보낸다. 입장은 `JOIN_ROOM`과 `{joinCode}`, 준비는 `SET_READY`와 `{ready:true}`, 방장 시작은 `START_MATCH`와 빈 객체를 사용한다. 방장은 봇 배치·해제와 방장 이전을 할 수 있고, 참가자는 빈 좌석으로 이동할 수 있다.
4. 경기 명령은 `{requestId, matchId, phaseToken, type, payload}`를 사용한다. `requestId`는 새 UUID이며 재시도 시 같은 본문과 ID를 보낸다. `STATE_PUBLIC`과 본인 전용 `STATE_SELF`는 같은 경기 ID와 revision으로 짝지어 적용한다. `MATCH_EVENT`는 seq로 중복을 제거한다. 명령 응답은 `ACK` 또는 한국어 오류 메시지가 있는 `REJECT`다. 전체 입력 형식은 [프로토콜 패키지](packages/protocol/src/index.ts)에 있다.
5. 재접속하면 현재 권한의 스냅샷을 받는다. 이벤트 번호가 건너뛰면 `RESYNC`와 `{lastEventSeq}`를 보낸다. 참가자는 `GET /api/matches/:id/replay`로 공개 리플레이를 읽을 수 있다. 경기가 끝나면 방장이 `RETURN_LOBBY`로 돌아가 새 경기 ID로 재대결할 수 있다.

`pnpm check`는 독립된 Socket.IO 클라이언트와 PGlite에서 통합 테스트까지 실행한다. 전용 테스트 PostgreSQL의 연결 문자열을 `TEST_DATABASE_URL`로 지정하면 동일 테스트가 실제 pg 드라이버를 사용한다. 테스트가 방과 경기 데이터를 쓰므로 테스트 전용 DB를 사용한다. [서버 운영 결정](docs/adr/0002-room-server.md)

### 브라우저 친선전

서버를 실행한 뒤 `http://localhost:3000`을 연다. **방 만들기**에서 이름과 인원, 봇 좌석, 제한 시간을 설정하고 초대 코드를 친구에게 전달한다. 친구는 **코드로 입장**을 선택한다. 모두 준비하면 방장이 경기를 시작할 수 있다. 한 컴퓨터에서 여러 사람이 시험할 때는 별도 브라우저 프로필을 사용한다. 같은 프로필의 탭들은 같은 좌석을 공유한다. **봇과 연습**은 남은 좌석을 선택한 난이도의 봇으로 채운다.

테이블에서 좌석을 누르면 해당 플레이어의 공개 수열을 볼 수 있다. 내 패는 가로로 펼쳐 보며 카드를 고른다. 별도 규칙 작성 패널에서 일반항이나 점화식을 입력하면 자신의 패를 기준으로 23항과 예상 점수를 확인할 수 있다. 공개할 카드·예측·추론을 확정하면 서버가 결과를 판정한다. 경기가 끝나면 공개 규칙과 리플레이를 열 수 있다. 방장은 재대전 로비에서 새 경기를 시작할 수 있다.

브라우저 검증은 빌드된 웹 앱과 실제 방 서버를 실행한다. 기본값은 테스트 전용 PGlite이며, `TEST_DATABASE_URL`을 지정하면 테스트용 PostgreSQL을 사용한다.

```sh
pnpm web:build
pnpm exec playwright install chromium
pnpm test:e2e
```

브라우저 테스트는 독립된 게스트 컨텍스트에서 2·3·4인 친선전과 사람 1명 + 봇 1명·3명 경기를 진행한다. 한국어 폰트와 화면 자산은 같은 서버에서 제공한다. 로컬 네트워크나 외부 주소에서 사용할 때는 모든 참가자가 같은 서버 주소를 열고 `PUBLIC_ORIGIN`을 그 주소와 일치시킨다. 외부 연결을 받을 때는 `HOST`도 해당 인터페이스에 맞게 설정한다. 다중 기기 운영은 HTTPS를 사용한다.

브라우저 라이브러리를 호스트에 설치하기 어려운 Linux 환경은 웹 빌드 후 `sh scripts/test-web-container.sh`로 고정 버전 Chromium 컨테이너에서 같은 검사를 실행할 수 있다. 화면 캡처는 `test-results/`에 저장된다.

### 인터넷에 배포하기

실시간 경기 서버와 PostgreSQL을 한 대의 Linux 서버에서 운영하는 절차는 [HTTPS 배포 안내](docs/DEPLOYMENT.md)에 있다.

## v0.2 세트전
방 생성 시 세트전 또는 기존 단판을 선택한다. [변경 이력](CHANGELOG.md) · [시뮬레이션 재현 명령과 결과](docs/BALANCE_REPORT_V02.md)

## v0.3 실험
[감사와 실측 결과](docs/BALANCE_REPORT_V03.md) · [실험 재현 및 데이터](experiments/v03/README.md) · [사람 플레이테스트](docs/PLAYTEST_PROTOCOL.md)

방 만들기 또는 봇과 연습 → 경기 방식 → **실험 세트전 · v0.3**을 선택한다. 기본 선택은 v0.2다. v0.3은 정상 공개당 4점이며 예측 적중자는 총 8점을 나눈다. [상세 규칙](docs/GAME_RULES.md)

## Language / 언어

APORIA supports English and Korean. Use the language button at the top of the page or in a dialog to switch at any time. Your choice stays in this browser. You can play together in different languages.

처음에는 한국어 브라우저에서 한국어로, 그 외에는 영어로 표시합니다. 화면 상단이나 대화상자에서 언어를 변경하면 이 브라우저에 저장됩니다. [현지화 구조](docs/UI_DESIGN.md)

## 공개 빠른 대전

한국어·영어 게스트가 같은 대기열에서 1대1로 만날 수 있습니다. [매칭 정책, 지표 및 로컬 검증](docs/MATCHMAKING.md)
