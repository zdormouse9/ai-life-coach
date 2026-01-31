import type { ChatRequest, PlanRequest } from './types';

declare global {
  namespace Express {
    // Augment Request to provide a typed `body` when using the proxy endpoints.
    interface Request {
      body: ChatRequest | PlanRequest | any;
    }
  }
}

export {};
