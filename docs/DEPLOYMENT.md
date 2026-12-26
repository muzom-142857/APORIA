# APORIA를 HTTPS로 배포하기

이 안내는 Docker Compose와 Caddy가 설치된 Linux 서버 한 대를 기준으로 한다. 웹 화면과 실시간 연결은 같은 주소를 사용하고, PostgreSQL은 Docker 볼륨에 경기 데이터를 보존한다.

## 1. 서버에 코드 받기

GitHub 저장소의 Code 버튼에서 복제 주소를 복사한다. 서버에서 아래 명령의 주소를 바꿔 실행한다. 비공개 저장소라면 서버에 해당 저장소를 읽을 권한이 필요하다.

```sh
git clone <GitHub-저장소-주소> aporia
cd aporia
```

## 2. 공개 주소와 비밀값 설정하기

도메인의 DNS를 서버에 연결하고 외부에서 TCP 80·443 포트로 접속할 수 있도록 설정한다. 아래의 `play.example.com`을 실제 도메인으로 바꾼다. 최초 설치 시 Bash에서 실행하면 앱과 DB의 비밀값이 서버 안에서 생성된다. 기존 환경 파일이 있으면 그 파일을 계속 사용한다.

```bash
(
  set -euC
  umask 077
  domain=play.example.com
  db_secret=$(openssl rand -hex 32)
  cookie_secret=$(openssl rand -hex 32)
  printf 'PUBLIC_ORIGIN=https://%s\nPOSTGRES_PASSWORD=%s\nCOOKIE_SECRET=%s\n' \
    "$domain" "$db_secret" "$cookie_secret" > .env
)
docker compose -f compose.yaml -f compose.production.yaml up --build -d --wait
curl --fail http://127.0.0.1:3000/health
```

## 3. HTTPS 연결하기

서버의 Caddy 설정 파일(일반적인 Linux 서비스 설치에서는 `/etc/caddy/Caddyfile`)에 아래 사이트를 추가한다. 도메인은 위에서 입력한 것과 같아야 한다. 기존 사이트 블록은 보존한다.

```caddyfile
play.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl --fail https://play.example.com/health
```

마지막 명령이 성공하면 휴대폰에서 도메인을 열어 **봇과 연습**으로 입장한다. **경기 시작** 후 손패가 보이는지 확인하면 HTTPS와 실시간 연결을 함께 검증할 수 있다. [Caddy 공식 HTTPS 안내](https://caddyserver.com/docs/quick-starts/reverse-proxy)

## 4. 다음 버전 반영하기

같은 서버 디렉터리에서 아래 명령을 실행한다. 실행 중인 경기의 연결이 잠시 끊길 수 있으므로 이용자가 적은 시간에 진행한다.

```sh
git pull --ff-only
docker compose -f compose.yaml -f compose.production.yaml up --build -d --wait
docker compose ps
```

서버 재기동 후에는 앱과 DB가 자동으로 올라온다. 운영 전에 DB 백업과 환경 파일을 접근이 제한된 별도 위치에 보관한다. `bash scripts/verify-restore.sh`로 현재 DB의 복원 가능성을 확인할 수 있다. 이 검사는 장기 보관용 백업을 생성하지 않는다. [Docker Compose 공식 배포 안내](https://docs.docker.com/compose/how-tos/production/)

## Cloudflare Workers 무료 플랜

Node.js 24와 pnpm 10.34.7에서 저장소 루트 기준으로 실행한다.

```sh
pnpm install --frozen-lockfile
pnpm web:build
npx wrangler@4.177.0 deploy --dry-run
npx wrangler@4.177.0 login --scopes account:read user:read workers:write workers_scripts:write
npx wrangler@4.177.0 deploy
```

첫 배포 때 계정의 workers.dev 하위 주소를 등록한다. 출력된 HTTPS 주소에서 /health를 확인하고 봇과 연습으로 입장한다. 이후 같은 계정과 Worker 이름으로 재배포하면 주소가 유지된다. 게임, 게스트, 리플레이는 SQLite Durable Object 하나에 저장하며 기존 로컬 PostgreSQL과 독립적이다. 친구끼리 쓰는 소규모 구성으로, 무료 할당량을 넘기면 접속이 제한될 수 있다. 수식과 봇은 Node 스레드 대신 Workers에서 실행하고 봇의 후보 탐색 상한은 240으로 제한한다. 서버를 중지하려면 대시보드에서 공개 workers.dev 경로를 비활성화한다.
