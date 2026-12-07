/**
 * Compares one Step A result with an eval case's expected answer.
 * Pure: no AI, no database. Rules are described in eval-cases.ts.
 */
import type { EvalCase, ExpectedEntry } from "./eval-cases";

export type ActualEntry = {
  type: string;
  amount: number | null;
  item: string | null;
  counterparty: string | null;
};

export type ActualResult = { needs_clarification: boolean; entries: ActualEntry[] };

export type CaseResult = { pass: boolean; differences: string[] };

/** Lowercase, trimmed, single spaces: "  Sharma  Ji " → "sharma ji". */
const norm = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

const describe = (e: { type: string; amount: number | null; item?: string | null; counterparty?: string | null }) =>
  [e.type, e.item, e.amount ?? "?", e.counterparty ? `(${e.counterparty})` : null].filter((x) => x !== null && x !== undefined && x !== "").join(" ");

/** Differences in item and counterparty, only where the expected entry gives them. */
function fieldDifferences(expected: ExpectedEntry, actual: ActualEntry): string[] {
  const out: string[] = [];
  if (expected.item !== undefined && norm(expected.item) !== norm(actual.item)) {
    out.push(`${expected.type} ${expected.amount}: item expected "${expected.item}", got ${actual.item ? `"${actual.item}"` : "none"}`);
  }
  if (expected.counterparty !== undefined && norm(expected.counterparty) !== norm(actual.counterparty)) {
    out.push(
      `${expected.type} ${expected.amount}: counterparty expected "${expected.counterparty}", got ${
        actual.counterparty ? `"${actual.counterparty}"` : "none"
      }`,
    );
  }
  return out;
}

export function compareCase(expected: EvalCase, actual: ActualResult): CaseResult {
  const differences: string[] = [];

  if (expected.needs_clarification !== actual.needs_clarification) {
    differences.push(
      `needs_clarification expected ${expected.needs_clarification}, got ${actual.needs_clarification}`,
    );
  }

  if (expected.entries) {
    const unused = actual.entries.map((_, i) => i);
    for (const exp of expected.entries) {
      // Same type and amount; prefer one whose item and counterparty also match.
      const candidates = unused.filter(
        (i) => actual.entries[i].type === exp.type && actual.entries[i].amount === exp.amount,
      );
      if (candidates.length === 0) {
        differences.push(`missing: ${describe(exp)}`);
        continue;
      }
      const best = candidates.find((i) => fieldDifferences(exp, actual.entries[i]).length === 0) ?? candidates[0];
      differences.push(...fieldDifferences(exp, actual.entries[best]));
      unused.splice(unused.indexOf(best), 1);
    }
    for (const i of unused) differences.push(`extra: ${describe(actual.entries[i])}`);
  }

  return { pass: differences.length === 0, differences };
}
