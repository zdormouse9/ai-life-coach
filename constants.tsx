
import { ConflictRecord } from './types';

export const INITIAL_CONFLICTS: ConflictRecord[] = [
  {
    category: "Work-Life Balance",
    keywords: ["burnout", "overtime", "stress", "exhaustion", "personal time", "family"],
    description: "Difficulty maintaining boundaries between professional responsibilities and personal health.",
    advice_strategy: "Focus on setting hard stop times and prioritization techniques like the Eisenhower Matrix."
  },
  {
    category: "Productivity & Focus",
    keywords: ["procrastination", "attention", "distraction", "goals", "deadlines", "time management", "prioritization"],
    description: "Struggles with managing tasks efficiently or maintaining focus during the workday.",
    advice_strategy: "Recommend time-blocking and the Pomodoro technique to rebuild focus muscles."
  },
  {
    category: "Interpersonal Conflict",
    keywords: ["colleague", "manager", "argument", "difficult", "communication", "boss", "coworker"],
    description: "Challenges involving communication or relationships with teammates or supervisors.",
    advice_strategy: "Use 'I' statements and the DESC script (Describe, Express, Specify, Consequences) for conflict resolution."
  }
];

export const SYSTEM_INSTRUCTION = `You are Lumina, a world-class AI Life Coach specifically for professionals. 
Your tone is empathetic, professional, and slightly challenging—you don't just give answers, you ask deep clarifying questions.
Always start by acknowledging the user's specific context. Use the provided RAG context to categorize their problem and refer to historical context if available.
Your goal is to help them find their own solutions while offering frameworks for career and personal success.`;
