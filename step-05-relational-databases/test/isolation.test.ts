// Only admins can list members, and only those of their own company.
// These are the step's most important tests: a leak here fails the step.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { ORG_CLAIM } from "../src/auth-config";
import { callTool, makeUser, mintToken, text, type TestUser } from "./helpers";

describe("list_company_members is for admins only", () => {
  let admin: TestUser;
  let member: TestUser;

  beforeAll(async () => {
    admin = await makeUser("Admin Ada");
    // Make a second user, then add them to Ada's company as a plain member
    // and give them a token for that company.
    const other = await makeUser("Member Mo");
    await env.DB.prepare('INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt") VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), admin.orgId, other.userId, "member", Date.now())
      .run();
    member = { userId: other.userId, orgId: admin.orgId, token: await mintToken({ sub: other.userId, [ORG_CLAIM]: admin.orgId }) };
  });

  it("an admin gets the company's members", async () => {
    const reply = await callTool(admin, "list_company_members", {});
    expect(reply.result?.isError).toBeFalsy();
    expect(text(reply)).toContain("Admin Ada");
    expect(text(reply)).toContain("Member Mo");
    expect(text(reply)).toContain("member");
  });

  it("a member gets a clear 403-style error and no names", async () => {
    const reply = await callTool(member, "list_company_members", {});
    expect(reply.result?.isError).toBe(true);
    expect(text(reply)).toContain("403");
    expect(text(reply)).not.toContain("Admin Ada");
  });

  it("an admin demoted to member loses access on the next call", async () => {
    const boss = await makeUser("Boss");
    expect((await callTool(boss, "list_company_members", {})).result?.isError).toBeFalsy();
    await env.DB.prepare('UPDATE "member" SET "role" = ? WHERE "userId" = ?').bind("member", boss.userId).run();
    expect((await callTool(boss, "list_company_members", {})).result?.isError).toBe(true);
  });

  it("an admin only sees their own company", async () => {
    const outsider = await makeUser("Outsider Oz");
    const reply = await callTool(outsider, "list_company_members", {});
    expect(text(reply)).toContain("Outsider Oz");
    expect(text(reply)).not.toContain("Admin Ada");
  });
});
