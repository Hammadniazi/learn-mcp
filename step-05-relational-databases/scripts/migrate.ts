// npm run db:migrate                          -> the database in .dev.vars (the dev branch)
// npm run db:migrate -- .dev.vars.step-05     -> the database in that file
import path from "node:path";
import { applyMigrations } from "./apply-migrations.ts";
import { connect, root } from "./connect.ts";

const client = await connect(process.argv[2]);
try {
  const applied = await applyMigrations(client, path.join(root, "db/migrations"));
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Nothing to apply. The database is up to date.");
} finally {
  await client.end();
}
