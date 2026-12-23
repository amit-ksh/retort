import { ConvexError } from "convex/values";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const count = (n: number) => n.toLocaleString("en-US");

export const percent = (n: number, digits = 0) => `${(n * 100).toFixed(digits)}%`;

export const share = (owned: number, rented: number) =>
  owned + rented === 0 ? 0 : owned / (owned + rented);

export const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

export const timeLabel = (at: number) =>
  new Date(at).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

export function errorText(error: unknown): string {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return "That did not work. Check your connection and try again.";
}

export function download(filename: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
