#!/usr/bin/env bash
# Exercise a real backup without placing private game data in the working tree.
set -euo pipefail
cd "$(dirname "$0")/.."
source_db=$(docker compose "$@" ps -q db)
if [[ -z "$source_db" ]]; then
  echo '먼저 검수 대상 Compose DB를 실행하세요.' >&2
  exit 1
fi
db_image=$(docker inspect --format '{{.Image}}' "$source_db")
target=$(docker run -d --network none --tmpfs /var/lib/postgresql/data --tmpfs /tmp \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=aporia -e POSTGRES_DB=aporia "$db_image")
trap 'docker rm -fv "$target" >/dev/null' EXIT
for ((attempt=0; attempt<60; attempt++)); do
  # TCP becomes available only after the image has completed DB initialization.
  if docker exec "$target" pg_isready -h 127.0.0.1 -U aporia -d aporia >/dev/null; then break; fi
  sleep 1
done
docker exec "$target" pg_isready -h 127.0.0.1 -U aporia -d aporia >/dev/null
docker exec "$source_db" pg_dump -U aporia -d aporia --format=custom |
  docker exec -i "$target" sh -ec 'umask 077; cat > /tmp/game.dump'
docker exec "$target" pg_restore -U aporia -d aporia --exit-on-error --single-transaction /tmp/game.dump
# Compare the same snapshot even if live players moved while restoration ran.
# COPY escapes embedded newlines. Keep the table and columns with every data row.
docker exec -i "$target" sh -eu <<'VERIFY'
set -o pipefail
row_digest() {
  awk '/^COPY / {header=$0; print header; next} $0=="\\." {header=""; next} header!="" {print header "\t" $0}' |
    LC_ALL=C sort | sha256sum
}
expected=$(pg_restore --data-only -f - /tmp/game.dump | row_digest)
actual=$(pg_dump -U aporia -d aporia --data-only | row_digest)
test "$actual" = "$expected" || { echo '백업과 복원 데이터가 다릅니다.' >&2; exit 1; }
psql -X -U aporia -d aporia -v ON_ERROR_STOP=1 -P pager=off -c '
 SELECT (SELECT count(*) FROM guest_sessions) AS guests,
        (SELECT count(*) FROM rooms) AS rooms,
        (SELECT count(*) FROM matches) AS matches,
        (SELECT count(*) FROM match_seats) AS seats,
        (SELECT count(*) FROM match_events) AS events,
        (SELECT count(*) FROM command_receipts) AS receipts;'
echo '복원 성공 · 모든 테이블의 백업·복원 행 일치'
VERIFY
