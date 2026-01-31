export interface ChatRequestContext {
  category?: string;
  advice?: string;
  historyContext?: string;
  pendingPlan?: string[] | string;
  useStreaming?: boolean;
  systemInstruction?: string | undefined;
}

export interface ChatRequest {
  userMessage: string;
  history?: Array<{ role: string; content: string }>;
  context?: ChatRequestContext;
  clarifyOnly?: boolean;
  stream?: boolean;
}

export interface ChatResponse {
  text: string;
  streamed?: boolean;
}

export interface PlanRequest {
  history?: Array<{ role: string; content: string }>;
  systemInstruction?: string;
}

export interface PlanResponse {
  actions: string[];
}
