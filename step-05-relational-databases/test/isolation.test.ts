// Each user sees only their own notes, and only admins can list members.
// These are the step's most important tests: a leak here fails the step.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { ORG_CLAIM } from "../src/auth-config";
import { callTool, idFrom, makeUser, mintToken, rpc, text, type TestUser } from "./helpers";

type ResourceReply = { result?: { resources?: { uri: string }[]; contents?: { text: string }[] }; error?: { message: string } };

describe("one user can't reach another user's notes", () => {
  let alice: TestUser;
  let bob: TestUser;
  let aliceNoteId: string;

  beforeAll(async () => {
    alice = await makeUser("Alice");
    bob = await makeUser("Bob");
    const created = await callTool(alice, "create_note", { title: "Alice's secret", body: "Only Alice may read this." });
    aliceNoteId = idFrom(created);
    expect(aliceNoteId).not.toBe("");
  });

  it("stores the note under Alice's company and user", async () => {
    const stored = await env.NOTES.get(`org:${alice.orgId}:user:${alice.userId}:note:${aliceNoteId}`);
    expect(stored).not.toBeNull();
  });

  it("Bob can't read Alice's note, even with its exact ID", async () => {
    const reply = await callTool(bob, "get_note", { id: aliceNoteId });
    expect(reply.result?.isError).toBe(true);
    expect(text(reply)).not.toContain("Only Alice");
  });

  it("Bob's list doesn't show Alice's note", async () => {
    const reply = await callTool(bob, "list_notes", {});
    expect(text(reply)).not.toContain(aliceNoteId);
  });

  it("Bob can't delete Alice's note, and it survives", async () => {
    const reply = await callTool(bob, "delete_note", { id: aliceNoteId });
    expect(reply.result?.isError).toBe(true);
    const still = await callTool(alice, "get_note", { id: aliceNoteId });
    expect(text(still)).toContain("Only Alice may read this.");
  });

  it("Bob can't read or list it as a resource either", async () => {
    const read = (await rpc(bob, "resources/read", { uri: `note://${aliceNoteId}` }, `note://${aliceNoteId}`)) as ResourceReply;
    expect(read.error).toBeDefined();
    expect(JSON.stringify(read)).not.toContain("Only Alice");
    const listed = (await rpc(bob, "resources/list", {})) as ResourceReply;
    expect(listed.result?.resources?.some((r) => r.uri === `note://${aliceNoteId}`)).toBe(false);
  });

  it("Alice still sees her own note", async () => {
    const reply = await callTool(alice, "list_notes", {});
    expect(text(reply)).toContain(aliceNoteId);
  });
});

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
