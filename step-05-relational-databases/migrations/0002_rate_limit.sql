-- Rate-limit counters for Better Auth, kept in D1 so every copy of the
-- Worker shares them (generated with `npx auth generate --config auth.cli.ts`).
create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
