export type Gate = { name: string; rented: number; owned: number; minimum: number };

export const gatePasses = (g: Gate) => g.owned >= g.minimum;

// A run with no evaluation has not passed anything.
export const runPasses = (gates: Gate[]) => gates.length > 0 && gates.every(gatePasses);
