import { z } from "zod";
import { callPartner, PartnerError } from "./partners";

// Hedra rents both things Retort needs: large open-weight models by the token,
// and GPUs by the hour. https://www.hedra.com/docs/llms.txt

const API = "https://api.hedra.com/v3";
const MINUTE = 60_000;

type Call = { body?: object; timeout?: number; method?: string; denied?: string };

async function hedra(key: string, path: string, { body, timeout, method = body ? "POST" : "GET", denied }: Call = {}) {
  const response = await callPartner(
    "Hedra",
    `${API}${path}`,
    {
      method,
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    },
    {
      timeout,
      explain: (status) =>
        status === 404 ? "Hedra does not have that, or it is not switched on for this account." : status === 403 ? denied : undefined,
    },
  );
  return await response.json();
}

/** What the account has left, in dollars. Free to ask, so it is also how a new key is tested. */
export async function balance(key: string) {
  const denied = "Hedra knows this key, but it may not read the account's balance. Create one with more permissions.";
  const read = z.object({ balance: z.number(), currency: z.string() }).safeParse(await hedra(key, "/balance", { denied }));
  return read.success && read.data.currency.toUpperCase() === "USD" ? read.data.balance : null;
}

const completion = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullish() }), finish_reason: z.string().nullish() }))
    .min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
});
export type Message = { role: string; content: string };

export function readCompletion(body: unknown) {
  const parsed = completion.safeParse(body);
  if (!parsed.success) throw new PartnerError("The model's reply could not be read.");
  const { choices, usage } = parsed.data;
  const text = choices[0].message.content?.trim() ?? "";
  if (!text) {
    throw new PartnerError(
      choices[0].finish_reason === "length" ? "The model ran out of room before it answered." : "The model sent an empty answer.",
    );
  }
  return { text, tokensIn: usage?.prompt_tokens ?? 0, tokensOut: usage?.completion_tokens ?? 0 };
}

export async function chat(
  key: string,
  request: { model: string; messages: Message[]; max_tokens: number; temperature?: number },
  timeout = 100_000,
) {
  // Every chat model on Hedra thinks before it answers, and is billed for it.
  return readCompletion(await hedra(key, "/chat/completions", { body: { ...request, reasoning_effort: "low" }, timeout }));
}

const modelList = z.object({
  data: z.array(z.object({ id: z.string(), modality: z.string().nullish(), price_description: z.string().nullish() })),
});

/** The language models on offer, with what a million tokens costs. */
export async function chatModels(key: string) {
  const { data } = modelList.parse(await hedra(key, "/models?modality=text"));
  return data.flatMap((m) => {
    const dollars = (kind: string) => Number(m.price_description?.match(new RegExp(`\\$([\\d.]+) per 1M ${kind} tokens`))?.[1]);
    const [input, output] = [dollars("input"), dollars("output")];
    return m.modality === "text" && input >= 0 && output >= 0 ? [{ id: m.id, input, output }] : [];
  });
}

const gpuList = z.object({
  data: z.array(
    z.object({
      gpu_model: z.string(),
      gpu_memory_gb: z.number(),
      usd_per_gpu_hour: z.number().nullish(),
      available: z.boolean().nullish(),
      internet: z.boolean().nullish(),
      vendor: z.string().nullish(),
    }),
  ),
});

/** GPUs that this account can rent and that the gateway can reach. */
export async function gpus(key: string) {
  const { data } = gpuList.parse(await hedra(key, "/sandboxes/gpus"));
  return data
    .flatMap((g) =>
      typeof g.usd_per_gpu_hour === "number" && g.internet !== false && g.vendor !== "amd"
        ? [{ model: g.gpu_model, memoryGb: g.gpu_memory_gb, usdPerHour: g.usd_per_gpu_hour, free: g.available ?? null }]
        : [],
    )
    .sort((a, b) => a.usdPerHour - b.usdPerHour);
}

const sandbox = z.object({
  id: z.string(),
  status: z.enum(["creating", "active", "stopping", "ended", "failed"]),
  end_message: z.string().nullish(),
  url: z.string().nullish(),
  internet_url: z.string().nullish(),
  instances: z.array(z.object({ ready_at: z.string().nullish() })).nullish(),
  billing: z.object({ usd_per_hour: z.number(), charged_usd: z.number().nullish() }),
});

export const createSandbox = async (key: string, body: object) =>
  sandbox.parse(await hedra(key, "/sandboxes", { body, timeout: MINUTE }));
export const getSandbox = async (key: string, id: string) =>
  sandbox.parse(await hedra(key, `/sandboxes/${encodeURIComponent(id)}`));
export const stopSandbox = async (key: string, id: string) =>
  sandbox.parse(await hedra(key, `/sandboxes/${encodeURIComponent(id)}/stop`, { timeout: MINUTE, method: "POST" }));
