# 서비스 아키텍처

## 1. 기술 선택 및 모노레포
TypeScript strict, pnpm workspace, React + Vite + Tailwind CSS, Node.js(지원 중인 LTS) + Socket.IO, PostgreSQL, Docker Compose, Vitest/Playwright. 버전은 개발 시점에 호환되는 안정 버전을 선택하고 lockfile로 고정. 최신 버전을 임의로 추정하지 않는다.
```
aporia/
  AGENTS.md
  docs/                    # 이 명세와 ADR
  apps/web/                # Vite, UI, socket client
  apps/server/             # HTTP, socket, room actor, persistence
  packages/protocol/       # public/private DTO schemas, error codes
  packages/sequence/       # lexer, parser, exact evaluator, complexity
  packages/game-engine/    # deterministic reducer, invariant, projection
  packages/bot/            # bounded search, player-view-only policy
  packages/simulator/      # reproducible headless matches
  tests/e2e/
  docker-compose.yml
  .env.example
  pnpm-workspace.yaml
```
순수 시퀀스 엔진 → 게임 엔진 → 봇/시뮬레이터 → 서버 → 웹. 엔진은 프레임워크·네트워크·DB를 import하지 않는다. 서버에서 허용되는 유일한 상태 변경은 검증된 엔진 명령.

## 2. 주요 모델 (설계 계약, 구현 시 스키마 검증)
Card {id: opaque string, value: integer}
RuleCommit {source, astVersion, vector: decimalString[23], cost, reward, lockedAt}
Seat {id, displayName, kind: human|bot, state: active|ended|eliminated, scoreTicks, hand[], nextIndex, skipUsed, hits, misses, normalReveals, penaltyReveals, exchangeUsed, ruleCommit?}
Match {id, rulesetVersion, phase, revision, seatOrder, turnSeat, deck, discard, seats, pendingPlay?, predictionSubmissions, finalSubmissions, deadline, eventSeq, result?}
Phase = LOBBY | EXCHANGE | RULE_BUILD | TURN_DECIDE | PREDICT_WINDOW | FINAL_DEDUCTION | FINISHED | ABANDONED.
RESOLVE는 원자적 내부 트랜잭션이며 클라이언트가 끼어들 수 없음. nextIndex 1..24, 24는 소진. scoreTicks는 6배 정수. 카드/패/덱/폐기/공개 내역의 물리 카드 합은 항상 200. 생략에는 카드 ID 없음.

엔진 계약: reduce(state, authenticatedCommand, context) → newState + events | DomainError. context는 결정론적 시각과 RNG 또는 명시적 셔플 결과를 제공. 같은 초기 상태+명령+context면 동일 결과. validateInvariant(state) 테스트. 공개 이벤트와 비공개 권한 데이터는 분리.

## 3. 방, 세션, 통신
- 게스트 생성: HTTP POST /api/session → 서명된 무작위 세션 쿠키(HttpOnly, Secure in HTTPS, SameSite=Lax). 이름은 길이 제한/이스케이프. 별개 탭에서 같은 세션이면 동일 좌석, 다른 플레이어는 별개 브라우저 프로필 또는 시크릿 창 사용.
- POST /api/rooms {maxPlayers, timers, botConfig} → roomId, joinCode. 코드 6~8자리 안전한 난수, 충돌 재시도 및 IP/세션 속도 제한. 방 존재 확인/입장은 권한 검증. GET /api/rooms/:code는 허용된 로비 정보만.
- GET /api/matches/:id/replay는 매치 참가자 또는 허가 사용자만; 아직 진행 중에는 공개 정보만, 종료 후 규칙 공개본 반환. 서버 전체 이벤트 원문은 직접 전송하지 않는다.
- 소켓 연결은 쿠키 세션으로 인증. join code는 방 입장 수단이지 좌석 인증이 아님. 플레이어 ID는 세션에서 서버가 결정. 요청 body의 actorId를 신뢰하지 않음.
- 명령 공통 {requestId: uuid, matchId, phaseToken, type, payload}. room 로비 명령은 matchId 대신 roomId. revision은 snapshot 버전이며 동시 예측에서 다른 플레이어가 응답했다고 유효한 자신의 phaseToken을 무효화하지 않음.
- 명령: JOIN_ROOM, LEAVE_ROOM, SET_READY, SET_BOT, START_MATCH, EXCHANGE(cardIds), FINISH_EXCHANGE, PREVIEW_RULE(source), LOCK_RULE(source), PLAY(cardId), SKIP, END_SEQUENCE, PREDICT(value), PASS_PREDICTION, GUESS_RULE(targetId, source), SUBMIT_FINAL_GUESS(targetId, source), PASS_FINAL_GUESS, RESIGN, RESYNC(lastEventSeq).
- PREVIEW_RULE은 비상태 변경 API이며 룰 엔진으로 자신의 패와만 비교. LOCK_RULE은 서버 재검증, 프론트 계산을 신뢰하지 않는다.
- 메시지: ACK {requestId, revision}, REJECT {requestId, code, safeMessage}, STATE_PUBLIC {revision,eventSeq,phaseToken,deadline,publicSeats,turnSeat,…}, STATE_SELF {revision,ownHand,ownRule,ownLegalActions,ownSubmission,…}, MATCH_EVENT(public payload), MATCH_FINISHED(result).
- 공개 snapshot: 이름, 좌석/활성/탈락/종료 상태, 현재 점수와 통계, 패 개수, 교환 개수, 생략 위치·잔량, 공개 항 번호/값/종류, phase/turn/deadline, 제출 완료 여부만. 잠금 완료 여부 공개, 규칙 및 정확 비용 금지. 예측/최종 창의 입력 내용과 선택 종류는 창 닫힐 때까지 상대에게 미발송.
- SELF: 본인의 카드(IDs+values), 규칙, 계산 벡터, 비용, 다음 카드, 현재 가능한 액션, 해당 창 자신의 제출 상태. 다른 사람의 데이터 절대 미포함. 탈락자의 self 권한은 자기 데이터만.
- 공개/개인 DTO는 명시적 허용 목록으로 생성; 전체 상태에서 임의 필드를 제거하는 방식 금지. 에러/로그/trace에도 비밀 미노출. 브라우저에서 CSS로 숨기는 것은 보안 아님.

## 4. 동시성·타이머·복구
매치당 단일 actor/직렬 큐, 원자적 단계 처리와 트랜잭션. 서버 수신 순서 명령 처리, 만료 이벤트 동일 큐. 서버 권위 시간에서 기한 경계 명확히 처리(수신 시각 >= deadline이면 만료; 기한 전 큐에 접수된 명령은 먼저 처리). phaseToken은 단계마다 새로 발급. requestId를 매치/세션 범위에서 중복 제거(동일 요청 ACK 재사용, 다른 payload 동일 ID는 충돌 오류). 한 창 제출 1회. 잠금 후 변경 금지. 오래된 토큰에는 STALE_PHASE.
각 상태 변경 이후 공개/개인 snapshot + seq 이벤트를 송신. 재접속 때 현재 전체 권한 스냅샷을 우선 반환하고 오래된 이벤트를 다시 적용하지 않는다. 클라이언트는 증가하는 revision만 적용, seq 불연속이면 RESYNC. 상태 영속화 후 송신. 시간 만료, 재시작 후 저장된 deadline 기준으로 복구한다.
운영 MVP는 서버 1인스턴스. 수평 확장 시 분산 actor 소유권, pub/sub, 동시성 계약의 추가 설계가 필요. MVP에서 미완성 수평 확장이라고 주장하지 않는다.

## 5. 데이터 저장
Postgres tables: guest_sessions(id, expires_at, credential_hash), rooms(id, code_unique, owner, config, status), matches(id, room_id, ruleset_version, phase, revision, private_snapshot, deadline, result, timestamps), match_seats(match_id, seat_id, session_id nullable, kind, display_name), match_events(match_id, seq, public_payload, restricted_payload, timestamp), command_receipts(match_id, seat_id, request_id, digest, ack).
서버 전용 비공개 snapshot 및 restricted 이벤트 접근 권한 분리, DB 외부 노출 금지, secret 제외 로그, TLS 운영, 정기 정리(기본 게스트 30일/종료 기록 30일/중단 24시간; 운영 전 정책 검토). migration과 초기 schema 제공. 종료 후 공개 리플레이는 허용된 이벤트, 규칙/벡터, 결정 결과만. 사용자 전체 초기 패/교환 세부는 공개하지 않는다. 사용자 닉네임은 HTML이 아닌 텍스트.
실서비스는 https reverse proxy, rate limit, CSP, Origin 검사, body limit, 의존성 잠금 및 감사, 권한 분리. 수식 AST는 서버에서 생성하고 worker 격리/시간 한도. 방 코드 추측, 이벤트 재생, 잘못된 좌석/카드 ID, 다중 연결 악용 테스트.

## 6. 로컬 실행 목표
```sh
cp .env.example .env
docker compose up --build
# 기본 localhost:3000
# 개발/검증
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm lint
pnpm test:e2e
pnpm simulate -- --matches 1000 --seed 20261226
```
위 명령 및 포트는 구현 목표(현재 제공 파일은 실행 앱이 아님). .env.example에 DB URL, 공개 origin, 쿠키 비밀값 등 필수 설정의 샘플만 제공. 실제 비밀/자격증명 커밋 금지. 컨테이너 healthcheck, 마이그레이션, 정상 종료 포함.

## v0.2
CONFIRMED 서버에서 매치 생성 시 버전별 설정을 복사·검증한다. 버전 생략은 단판이다. series에 순번, 턴 큐, 유지 요청, 재배분 순열과 이력을 저장한다. 공개 이력은 허용 필드만 복사한다. 세트 점수 단위는 1/6, 누적은 공동 순위를 위해 1/12점이다. KEEP, END_TURN, FORFEIT_SET도 토큰과 서버 유효성 검사를 거친다. 실험 파라미터는 서버·시뮬레이터 전용이다.
