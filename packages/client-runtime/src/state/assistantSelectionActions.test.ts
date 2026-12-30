import { describe, expect, it } from "vite-plus/test";
import {
  DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER,
  isDefaultAssistantSelectionActionOrder,
  moveAssistantSelectionAction,
  normalizeAssistantSelectionActionOrder,
} from "./assistantSelectionActions.ts";

describe("assistantSelectionActions", () => {
  it("normalizes unknown, duplicate, and missing action ids", () => {
    expect(normalizeAssistantSelectionActionOrder(["copy", "unknown", "copy"])).toEqual([
      "copy",
      "cite",
      "askInSideChat",
    ]);
    expect(normalizeAssistantSelectionActionOrder([])).toEqual(
      DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER,
    );
  });

  it("moves actions up and down within bounds", () => {
    expect(
      moveAssistantSelectionAction(DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER, "copy", -2),
    ).toEqual(["copy", "cite", "askInSideChat"]);
    expect(
      moveAssistantSelectionAction(DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER, "cite", -1),
    ).toEqual(DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER);
    expect(
      moveAssistantSelectionAction(DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER, "cite", 1),
    ).toEqual(["askInSideChat", "cite", "copy"]);
  });

  it("detects whether an order matches the default", () => {
    expect(isDefaultAssistantSelectionActionOrder(DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER)).toBe(
      true,
    );
    expect(isDefaultAssistantSelectionActionOrder(["copy", "cite", "askInSideChat"])).toBe(false);
  });
});
