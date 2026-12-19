// The three read-only sales tools. The company always comes from the verified
// caller. No tool takes a company ID, and no tool takes SQL.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { compareDesigns, COMPARISON_NAMES, COMPARISONS } from "./compare-designs";
import { readDb } from "./db";
import type { Caller } from "./identity";
import { askQuestion, QUESTION_NAMES, QUESTIONS, type Row } from "./questions";
import { describeSchema } from "./schema-description";
import { toolError } from "./tool-error";

// Reads only, same answer for the same input, touches nothing outside this
// server: hosts may run these without asking the user.
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

// We log the details for us. The model gets a short message with no
// internals in it.
function databaseUnavailable(tool: string, err: unknown) {
  console.error(`${tool}: Neon failed:`, err instanceof Error ? err.message : "unknown error");
  return toolError("The sales database didn't answer. Nothing was changed. Try the same call again in a moment.");
}

const asLine = (row: Row) =>
  "- " + Object.entries(row).map(([name, value]) => `${name}: ${typeof value === "number" ? value.toLocaleString("en-US") : value}`).join(", ");

const day = (what: string) => z.iso.date("Use a date like 2026-11-30.").optional().describe(what);

const questionInput = z
  .object({
    question: z
      .enum(QUESTION_NAMES)
      .describe("Which question to answer. " + QUESTION_NAMES.map((name) => `${name}: ${QUESTIONS[name].meaning}.`).join(" ")),
    from: day("First day to include, like 2026-11-01. Leave it out to start from the first sale."),
    to: day("Last day to include, like 2026-11-30. Leave it out to go up to the newest sale."),
    limit: z
      .number()
      .int("limit must be a whole number.")
      .min(1, "limit must be at least 1.")
      .max(50, "limit can be at most 50. Use a shorter period to see other rows.")
      .default(12)
      .describe("The most rows to return. 1 to 50, default 12."),
  })
  .refine((input) => !input.from || !input.to || input.from <= input.to, {
    message: "from must not be later than to. Swap the two dates.",
    path: ["from"],
  });

export function registerSalesTools(server: McpServer, caller: Caller): void {
  server.registerTool(
    "answer_business_question",
    {
      title: "Answer a sales question",
      description:
        "Answer a question about your company's sales, such as who bought the most last month, the best-selling products, revenue by month, city or category, or which customers stopped ordering. " +
        "Pick the closest of ten named questions, and set from and to for a period such as last month. Amounts are in Pakistani rupees (PKR). " +
        "If none of the ten fits, say so rather than guessing. To explain how the data is organised, use describe_schema.",
      inputSchema: questionInput,
      outputSchema: z.object({
        question: z.enum(QUESTION_NAMES),
        meaning: z.string(),
        from: z.string().optional(),
        to: z.string().optional(),
        currency: z.literal("PKR"),
        rows: z.array(z.record(z.string(), z.union([z.string(), z.number()]))),
        more: z.boolean().describe("True when more rows exist than limit allowed."),
      }),
      annotations: READ_ONLY,
    },
    async ({ question, from, to, limit }) => {
      try {
        const { rows, more } = await readDb((db) => askQuestion(db, caller.orgId, { question, from, to, limit }));
        const { meaning } = QUESTIONS[question];
        const period = from || to ? ` (${from ?? "first sale"} to ${to ?? "newest sale"})` : "";
        const text =
          rows.length === 0
            ? `${meaning}${period}: nothing found. Try a longer period. If that finds nothing either, your company has no matching sales data.`
            : `${meaning}${period}. Amounts in PKR.\n${rows.map(asLine).join("\n")}` +
              (more ? `\nOnly the first ${limit} rows are shown. Raise limit (up to 50) to see more.` : "");
        return { content: [{ type: "text", text }], structuredContent: { question, meaning, from, to, currency: "PKR" as const, rows, more } };
      } catch (err) {
        return databaseUnavailable("answer_business_question", err);
      }
    },
  );

  server.registerTool(
    "describe_schema",
    {
      title: "Describe the sales database",
      description:
        "Show how the sales database is organised: its tables, columns, primary keys, foreign keys and rules, and how many rows your company has in each. " +
        "Use it to explain the design or how tables connect. It returns no sales figures; for those, use answer_business_question.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        tables: z.array(
          z.object({
            table: z.string(),
            purpose: z.string(),
            rows: z.number().describe("Rows that belong to your company."),
            columns: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
            primaryKey: z.string(),
            foreignKeys: z.array(z.string()),
            otherRules: z.array(z.string()),
          }),
        ),
      }),
      annotations: READ_ONLY,
    },
    async () => {
      try {
        const tables = await readDb((db) => describeSchema(db, caller.orgId));
        const text = tables
          .map((t) =>
            [
              `${t.table} (${t.rows} rows): ${t.purpose}`,
              `  columns: ${t.columns.map((c) => `${c.name} ${c.type}`).join(", ")}`,
              `  ${t.primaryKey}`,
              ...t.foreignKeys.map((key) => `  ${key}`),
            ].join("\n"),
          )
          .join("\n");
        return {
          content: [{ type: "text", text: `${text}\norg_id is the company that owns a row. It is in every key, so a row can't point at another company's row.` }],
          structuredContent: { tables },
        };
      } catch (err) {
        return databaseUnavailable("describe_schema", err);
      }
    },
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare the old spreadsheet with the database",
      description:
        "Ask the old sales spreadsheet and the new normalized tables the same question, and show where their answers differ and why. " +
        "Use it when someone asks why the spreadsheet was wrong, why a customer has two cities, or why normalization matters. " +
        "For ordinary sales questions, use answer_business_question, which has the correct figures.",
      inputSchema: z.object({
        question: z
          .enum(COMPARISON_NAMES)
          .describe("What to compare. " + COMPARISON_NAMES.map((name) => `${name}: ${COMPARISONS[name].meaning}.`).join(" ")),
      }),
      outputSchema: z.object({
        question: z.enum(COMPARISON_NAMES),
        differences: z.array(
          z.object({
            label: z.string(),
            flat: z.union([z.string(), z.number(), z.null()]).describe("The spreadsheet's answer."),
            normalized: z.union([z.string(), z.number(), z.null()]).describe("The normalized tables' answer."),
          }),
        ),
        sameCount: z.number().describe("How many answers were the same in both."),
        anomalies: z.array(
          z.object({ kind: z.enum(["update", "insert", "delete", "several_values_in_one_cell"]), finding: z.string() }),
        ),
      }),
      annotations: READ_ONLY,
    },
    async ({ question }) => {
      try {
        const result = await readDb((db) => compareDesigns(db, caller.orgId, question));
        if (result.differences.length + result.sameCount === 0) {
          return toolError("Your company has no sales data to compare yet. Ask your admin to load it.");
        }
        const text = [
          `${COMPARISONS[question].meaning}: ${result.sameCount} answers are the same, ${result.differences.length} differ.`,
          ...result.differences.map((d) => `- ${d.label}: spreadsheet ${d.flat ?? "nothing"}, database ${d.normalized ?? "nothing"}`),
          "Problems in the spreadsheet's design:",
          ...result.anomalies.map((a) => `- ${a.kind}: ${a.finding}`),
        ].join("\n");
        return { content: [{ type: "text", text }], structuredContent: { question, ...result } };
      } catch (err) {
        return databaseUnavailable("compare_designs", err);
      }
    },
  );
}
