import {
  DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER,
  normalizeAssistantSelectionActionOrder,
  type AssistantSelectionActionId,
} from "@t3tools/client-runtime/state/assistant-selection-actions";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

export const ASSISTANT_SELECTION_ACTION_ORDER_STORAGE_KEY =
  "t3code:custom-frontend:assistant-selection-action-order";

export const ASSISTANT_COPY_ON_SELECT_STORAGE_KEY =
  "t3code:custom-frontend:assistant-copy-on-select";

const AssistantSelectionActionOrderSchema = Schema.Array(Schema.String);

export function useAssistantCopyOnSelect(): [
  boolean,
  (value: boolean | ((current: boolean) => boolean)) => void,
] {
  return useLocalStorage(ASSISTANT_COPY_ON_SELECT_STORAGE_KEY, false, Schema.Boolean);
}

export function useAssistantSelectionActionOrder(): [
  readonly AssistantSelectionActionId[],
  (
    next:
      | readonly AssistantSelectionActionId[]
      | ((current: readonly AssistantSelectionActionId[]) => readonly AssistantSelectionActionId[]),
  ) => void,
] {
  const [rawOrder, setRawOrder] = useLocalStorage(
    ASSISTANT_SELECTION_ACTION_ORDER_STORAGE_KEY,
    DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER as readonly string[],
    AssistantSelectionActionOrderSchema,
  );
  const order = normalizeAssistantSelectionActionOrder(rawOrder);
  const setOrder = (
    next:
      | readonly AssistantSelectionActionId[]
      | ((current: readonly AssistantSelectionActionId[]) => readonly AssistantSelectionActionId[]),
  ) => {
    setRawOrder((current) => {
      const normalizedCurrent = normalizeAssistantSelectionActionOrder(current);
      const resolved = typeof next === "function" ? next(normalizedCurrent) : next;
      return normalizeAssistantSelectionActionOrder(resolved);
    });
  };
  return [order, setOrder];
}
