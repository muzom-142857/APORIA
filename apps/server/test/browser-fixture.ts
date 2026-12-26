import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createServerApp } from "../src/server.ts";
import { Store, postgres, type Database } from "../src/store.ts";
const address = "http://127.0.0.1:4187";
async function database(): Promise<Database> {
  if (process.env.TEST_DATABASE_URL) return postgres(process.env.TEST_DATABASE_URL);
  const pg = new PGlite();
  return {
    query: async (s, p) => (p ? pg.query(s, p) : (await pg.exec(s)).at(-1)!),
    transaction: (fn) => pg.transaction((tx) => fn(tx)),
    close: () => pg.close(),
  };
}
const db = await database(),
  app = await createServerApp(new Store(db), {
    origin: address,
    secret: randomBytes(32).toString("hex"),
  });
await app.listen(4187);
process.once("SIGTERM", async () => {
  await app.close();
  await db.close();
});
