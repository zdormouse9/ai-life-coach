
import { ChatHistory, ConflictRecord, SimilarityResult } from '../types';
import { INITIAL_CONFLICTS } from '../constants';

/**
 * Simple TF-IDF inspired string similarity. 
 * For a truly local production app, we would use a local embedding model,
 * but for this demonstration, we use a robust word-vector overlap approach.
 */
export const calculateSimilarity = (text1: string, text2: string): number => {
  const getTokens = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(x => x.length > 2);
  const tokens1 = new Set(getTokens(text1));
  const tokens2 = new Set(getTokens(text2));
  
  const intersection = new Set([...tokens1].filter(x => tokens2.has(x)));
  const union = new Set([...tokens1, ...tokens2]);
  
  if (union.size === 0) return 0;
  return intersection.size / union.size;
};

export const categorizeQuestion = (question: string, conflicts: ConflictRecord[]): ConflictRecord | null => {
  let bestMatch: ConflictRecord | null = null;
  let highestScore = -1;

  for (const conflict of conflicts) {
    let score = 0;
    // Check keywords
    conflict.keywords.forEach(kw => {
      if (question.toLowerCase().includes(kw.toLowerCase())) score += 2;
    });
    // Check description similarity
    const descSim = calculateSimilarity(question, conflict.description);
    score += descSim * 5;

    if (score > highestScore && score > 0.5) {
      highestScore = score;
      bestMatch = conflict;
    }
  }

  return bestMatch;
};

export const findHistoricalContext = (question: string, history: ChatHistory[]): SimilarityResult | null => {
  // Filter and sort history by date descending
  const sortedHistory = [...history].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  for (const session of sortedHistory) {
    // Combine all user messages in the session to check similarity
    const sessionText = session.messages
      .filter(m => m.role === 'user')
      .map(m => m.content)
      .join(' ');
    
    const score = calculateSimilarity(question, sessionText);
    if (score > 0.5) {
      return { chat: session, score };
    }
  }

  return null;
};
