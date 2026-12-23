const NAME = "retort-browser";
let known: string | undefined;

/**
 * A secret this browser keeps. The public sample has no accounts, so it is what
 * ties a visitor's own Hedra key to them. The server ignores it once you sign in.
 */
export function browserSecret(): string | undefined {
  if (known || typeof window === "undefined") return known;
  try {
    known = localStorage.getItem(NAME) ?? undefined;
  } catch {
    // Storage is switched off. The secret then lasts until the page is closed.
  }
  if (!known || !/^[0-9a-f]{64}$/.test(known)) {
    known = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    try {
      localStorage.setItem(NAME, known);
    } catch {}
  }
  return known;
}
