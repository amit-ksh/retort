// Runs before anything is written, so raw identifiers never reach the database.
// Pattern matching catches structured identifiers only. Names and free-form
// addresses need a model-based pass, which docs/SCOPE.md lists as later work.

function passesLuhn(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

const RULES: { label: string; pattern: RegExp; accept?: (m: string) => boolean }[] = [
  { label: "email", pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { label: "card", pattern: /\b\d(?:[ -]?\d){12,18}\b/g, accept: passesLuhn },
  { label: "ssn", pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
  { label: "phone", pattern: /(?:\+\d{1,3}[ .-]?)?(?:\(\d{3}\)|\b\d{3})[ .-]\d{3}[ .-]\d{4}\b/g },
];

export function redact(text: string): { text: string; count: number } {
  let count = 0;
  let out = text;
  for (const { label, pattern, accept } of RULES) {
    out = out.replace(pattern, (match) => {
      if (accept && !accept(match)) return match;
      count++;
      return `[${label}]`;
    });
  }
  return { text: out, count };
}
