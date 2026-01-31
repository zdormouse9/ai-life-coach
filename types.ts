
export enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system'
}

export interface ChatMessage {
  role: MessageRole;
  content: string;
  timestamp: string;
}

export interface ChatHistory {
  id: string;
  title: string;
  messages: ChatMessage[];
  category: string;
  date: string;
  actionPlan?: string[]; // New: Array of concrete steps decided in the session
}

export interface ConflictRecord {
  category: string;
  keywords: string[];
  description: string;
  advice_strategy: string;
}

export interface SimilarityResult {
  chat: ChatHistory;
  score: number;
}
