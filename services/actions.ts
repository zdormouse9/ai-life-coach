import { v4 as uuidv4 } from 'uuid';

export type ActionStatus = 'pending' | 'completed';

export interface ActionItem {
  actionId: string;
  text: string;
  category?: string;
  createdAt: string; // ISO
  lastFollowUpAt?: string; // ISO
  status: ActionStatus;
  sourceSessionId?: string;
  completedAt?: string;
}

const STORAGE_KEY = 'lumina_actions';

function loadActionItems(): ActionItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as ActionItem[];
  } catch (e) {
    console.error('Failed to load action items', e);
    return [];
  }
}

function saveActionItems(items: ActionItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch (e) {
    console.error('Failed to save action items', e);
  }
}

function addActionItem(item: Omit<ActionItem, 'actionId' | 'createdAt'> & { createdAt?: string }) {
  const existing = loadActionItems();
  const action: ActionItem = {
    actionId: uuidv4(),
    text: item.text,
    category: item.category,
    createdAt: item.createdAt || new Date().toISOString(),
    lastFollowUpAt: item.lastFollowUpAt,
    status: item.status,
    sourceSessionId: item.sourceSessionId,
    completedAt: item.completedAt
  };
  existing.push(action);
  saveActionItems(existing);
  return action;
}

function updateActionItem(actionId: string, patch: Partial<ActionItem>) {
  const items = loadActionItems();
  const idx = items.findIndex(a => a.actionId === actionId);
  if (idx === -1) return null;
  items[idx] = { ...items[idx], ...patch };
  saveActionItems(items);
  return items[idx];
}

function markCompleted(actionId: string) {
  return updateActionItem(actionId, { status: 'completed', completedAt: new Date().toISOString() });
}

function touchFollowUp(actionId: string) {
  return updateActionItem(actionId, { lastFollowUpAt: new Date().toISOString() });
}

function getMostRecentPending(): ActionItem | null {
  const items = loadActionItems().filter(i => i.status === 'pending');
  if (items.length === 0) return null;
  // Choose the pending item with oldest lastFollowUpAt (or newest createdAt if never followed up)
  items.sort((a, b) => {
    const aKey = a.lastFollowUpAt || a.createdAt;
    const bKey = b.lastFollowUpAt || b.createdAt;
    return new Date(aKey).getTime() - new Date(bKey).getTime();
  });
  return items[0];
}

function createSmallFollowUp(original: ActionItem, smallText: string) {
  const small = addActionItem({
    text: smallText,
    category: original.category,
    status: 'pending',
    sourceSessionId: original.sourceSessionId || `followup-${Date.now()}`
  });
  return small;
}

export {
  loadActionItems,
  saveActionItems,
  addActionItem,
  updateActionItem,
  markCompleted,
  touchFollowUp,
  getMostRecentPending,
  createSmallFollowUp
};
