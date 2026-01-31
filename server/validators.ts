import { z } from 'zod';

export const chatContextSchema = z.object({
  category: z.string().optional(),
  advice: z.string().optional(),
  historyContext: z.string().optional(),
  pendingPlan: z.union([z.array(z.string()), z.string()]).optional(),
  useStreaming: z.boolean().optional(),
  systemInstruction: z.string().optional()
});

export const chatRequestSchema = z.object({
  userMessage: z.string(),
  history: z.array(z.object({ role: z.string(), content: z.string() })).optional(),
  context: chatContextSchema.optional(),
  clarifyOnly: z.boolean().optional(),
  stream: z.boolean().optional()
});

export const planRequestSchema = z.object({
  history: z.array(z.object({ role: z.string(), content: z.string() })).optional(),
  systemInstruction: z.string().optional()
});

export function validateChatRequest(body: unknown) {
  const parse = chatRequestSchema.safeParse(body);
  if (!parse.success) return { ok: false, error: parse.error.format() };
  return { ok: true, value: parse.data };
}

export function validatePlanRequest(body: unknown) {
  const parse = planRequestSchema.safeParse(body);
  if (!parse.success) return { ok: false, error: parse.error.format() };
  return { ok: true, value: parse.data };
}
