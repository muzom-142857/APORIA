import { postgres, Store } from "./store.ts";
import { createServerApp } from "./server.ts";

const { COOKIE_SECRET, PUBLIC_ORIGIN, POSTGRES_PASSWORD } = process.env;
const DATABASE_URL =
  process.env.DATABASE_URL ??
  (POSTGRES_PASSWORD
    ? `postgresql://aporia:${encodeURIComponent(POSTGRES_PASSWORD)}@${process.env.APORIA_DB_HOST ?? "127.0.0.1"}:${process.env.APORIA_DB_PORT ?? 5432}/aporia`
    : undefined);
if (!DATABASE_URL || !COOKIE_SECRET || !PUBLIC_ORIGIN)
  throw new Error("DATABASE_URL, COOKIE_SECRET, PUBLIC_ORIGIN 설정이 필요합니다.");
const store = new Store(postgres(DATABASE_URL));
const app = await createServerApp(store, { origin: PUBLIC_ORIGIN, secret: COOKIE_SECRET });
const port = await app.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? "127.0.0.1");
console.log(`APORIA 서버 시작 · 포트 ${port}`);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await app.close();
  await store.db.close();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
