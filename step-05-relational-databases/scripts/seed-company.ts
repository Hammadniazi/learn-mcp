// npm run db:seed -- <company id>                       -> the database in .dev.vars
// npm run db:seed -- <company id> .dev.vars.step-05     -> the database in that file
//
// The company ID is the organization's ID in D1. It isn't a secret.
import { connect } from "./connect.ts";
import { seedCompany } from "./seed-data.ts";

const [orgId, envFile] = process.argv.slice(2);
if (!orgId) throw new Error("Say which company to fill: npm run db:seed -- <company id>");

const client = await connect(envFile);
try {
  const seeded = await seedCompany(client, orgId);
  console.log(seeded ? `Copied the demo sales into ${orgId}.` : `${orgId} already has sales data. Nothing was changed.`);
} finally {
  await client.end();
}
