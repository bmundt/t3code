export const ASSISTANT_SELECTION_ACTION_IDS = ["cite", "askInSideChat", "copy"] as const;

export type AssistantSelectionActionId = (typeof ASSISTANT_SELECTION_ACTION_IDS)[number];

export const DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER: readonly AssistantSelectionActionId[] =
  ASSISTANT_SELECTION_ACTION_IDS;

const VALID_ACTION_IDS = new Set<string>(ASSISTANT_SELECTION_ACTION_IDS);

function isAssistantSelectionActionId(value: string): value is AssistantSelectionActionId {
  return VALID_ACTION_IDS.has(value);
}

/** Deduplicates, drops unknown ids, and appends any missing default actions. */
export function normalizeAssistantSelectionActionOrder(
  order: ReadonlyArray<string>,
): readonly AssistantSelectionActionId[] {
  const seen = new Set<AssistantSelectionActionId>();
  const normalized: AssistantSelectionActionId[] = [];
  for (const id of order) {
    if (!isAssistantSelectionActionId(id) || seen.has(id)) continue;
    seen.add(id);
    normalized.push(id);
  }
  for (const id of DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER) {
    if (!seen.has(id)) normalized.push(id);
  }
  return normalized;
}

export function moveAssistantSelectionAction(
  order: ReadonlyArray<AssistantSelectionActionId>,
  id: AssistantSelectionActionId,
  steps: number,
): readonly AssistantSelectionActionId[] {
  const normalized = normalizeAssistantSelectionActionOrder(order);
  const from = normalized.indexOf(id);
  const to = Math.max(0, Math.min(normalized.length - 1, from + steps));
  if (from === -1 || from === to) return normalized;
  const next = [...normalized];
  const [item] = next.splice(from, 1);
  if (!item) return normalized;
  next.splice(to, 0, item);
  return next;
}

export function isDefaultAssistantSelectionActionOrder(
  order: ReadonlyArray<AssistantSelectionActionId>,
): boolean {
  const normalized = normalizeAssistantSelectionActionOrder(order);
  return DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER.every((id, index) => normalized[index] === id);
}
