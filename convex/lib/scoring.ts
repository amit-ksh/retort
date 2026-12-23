import type { Doc } from "../_generated/dataModel";

// The same rules as trainer/scoring.py, so a score means the same thing on both
// sides. Scores run from 0 to 1.
export type Compare = NonNullable<Doc<"runs">["job"]>["compare"];

const plain = (text: string) => text.split(/\s+/).filter(Boolean).join(" ").toLowerCase();
const sentence = (text: string) => plain(text.trim().split(/(?<=[.!?])\s|\n/)[0]).replace(/[.!?]+$/, "");

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
// Key order does not matter inside a value either.
const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v) => (isObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

function fields(answer: string, approved: string) {
  const got = parse(answer);
  const want = parse(approved);
  if (got === undefined || want === undefined) return 0;
  if (!isObject(got) || !isObject(want)) return Number(stable(got) === stable(want));
  // Invented fields count against it as much as missing ones.
  const keys = [...new Set([...Object.keys(got), ...Object.keys(want)])];
  if (keys.length === 0) return 1;
  return keys.filter((k) => k in got && k in want && stable(got[k]) === stable(want[k])).length / keys.length;
}

export function scoreAnswer(compare: Compare, answer: string, approved: string): number {
  if (compare === "json") return fields(answer, approved);
  const read = compare === "whole" ? plain : sentence;
  return Number(read(answer) === read(approved));
}

export const mean = (scores: number[]) => scores.reduce((a, b) => a + b, 0) / scores.length;
