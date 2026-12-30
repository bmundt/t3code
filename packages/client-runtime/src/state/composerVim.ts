export type ComposerVimMode = "insert" | "normal" | "visual";

export type ComposerVimOperator = "d" | "c";

export type ComposerVimFindKind = "f" | "F" | "t" | "T";

export interface ComposerVimPendingState {
  readonly count: string;
  readonly operator: ComposerVimOperator | null;
  readonly prefix: "g" | ComposerVimFindKind | null;
}

export const INITIAL_COMPOSER_VIM_PENDING: ComposerVimPendingState = {
  count: "",
  operator: null,
  prefix: null,
};

export type ComposerVimAction =
  | { readonly kind: "move"; readonly offset: number; readonly mode?: ComposerVimMode }
  | {
      readonly kind: "select";
      readonly anchor: number;
      readonly head: number;
      readonly mode: "visual";
      readonly linewise: boolean;
    }
  | {
      readonly kind: "yank";
      readonly from: number;
      readonly to: number;
      readonly cursor: number;
      readonly mode: "normal";
    }
  | {
      readonly kind: "delete";
      readonly from: number;
      readonly to: number;
      readonly cursor: number;
      readonly mode?: ComposerVimMode;
    }
  | { readonly kind: "openLine"; readonly at: number; readonly below: boolean }
  | { readonly kind: "mode"; readonly mode: ComposerVimMode }
  | { readonly kind: "undo" }
  | { readonly kind: "redo" }
  | { readonly kind: "submit" }
  | { readonly kind: "pending"; readonly pending: ComposerVimPendingState }
  | { readonly kind: "noop" };

export interface ComposerVimStepResult {
  readonly action: ComposerVimAction;
  readonly pending: ComposerVimPendingState;
}

function clamp(offset: number, length: number): number {
  return Math.max(0, Math.min(offset, length));
}

function isWordChar(ch: string): boolean {
  return /[\p{L}\p{N}_]/u.test(ch);
}

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

function charClass(ch: string, bigWord: boolean): 0 | 1 | 2 {
  if (isWhitespace(ch)) return 0;
  if (bigWord) return 1;
  return isWordChar(ch) ? 1 : 2;
}

function lineBoundsAt(text: string, offset: number): { start: number; end: number } {
  const safe = clamp(offset, text.length);
  const prevNewline = text.lastIndexOf("\n", Math.max(0, safe - 1));
  const start = prevNewline === -1 ? 0 : prevNewline + 1;
  const nextNewline = text.indexOf("\n", safe);
  const end = nextNewline === -1 ? text.length : nextNewline;
  return { start, end };
}

function firstNonWhitespaceInLine(text: string, offset: number): number {
  const { start, end } = lineBoundsAt(text, offset);
  let i = start;
  while (i < end && (text[i] === " " || text[i] === "\t")) i += 1;
  return i;
}

function moveWordForward(text: string, offset: number, bigWord: boolean): number {
  const len = text.length;
  let i = clamp(offset, len);
  if (i >= len) return len;
  const startClass = charClass(text[i]!, bigWord);
  if (startClass !== 0) {
    while (i < len && charClass(text[i]!, bigWord) === startClass) i += 1;
  }
  while (i < len && isWhitespace(text[i]!)) i += 1;
  return i;
}

function moveWordBackward(text: string, offset: number, bigWord: boolean): number {
  let i = clamp(offset, text.length);
  if (i <= 0) return 0;
  i -= 1;
  while (i > 0 && isWhitespace(text[i]!)) i -= 1;
  const targetClass = charClass(text[i]!, bigWord);
  while (i > 0 && charClass(text[i - 1]!, bigWord) === targetClass) i -= 1;
  return i;
}

function moveWordEnd(text: string, offset: number, bigWord: boolean): number {
  const len = text.length;
  let i = clamp(offset, len);
  if (i >= len - 1) return Math.max(0, len - 1);
  i += 1;
  while (i < len && isWhitespace(text[i]!)) i += 1;
  if (i >= len) return Math.max(0, len - 1);
  const targetClass = charClass(text[i]!, bigWord);
  while (i + 1 < len && charClass(text[i + 1]!, bigWord) === targetClass) i += 1;
  return i;
}

function moveVertical(text: string, offset: number, deltaLines: number): number {
  const { start, end } = lineBoundsAt(text, offset);
  const col = offset - start;
  if (deltaLines < 0) {
    let curStart = start;
    for (let step = 0; step < -deltaLines; step += 1) {
      if (curStart === 0) break;
      const prevLine = lineBoundsAt(text, curStart - 1);
      curStart = prevLine.start;
    }
    const target = lineBoundsAt(text, curStart);
    return Math.min(target.start + col, target.end);
  }
  let curEnd = end;
  let curStart = start;
  for (let step = 0; step < deltaLines; step += 1) {
    if (curEnd >= text.length) break;
    const nextLine = lineBoundsAt(text, curEnd + 1);
    curStart = nextLine.start;
    curEnd = nextLine.end;
  }
  return Math.min(curStart + col, curEnd);
}

function findCharInLine(
  text: string,
  offset: number,
  kind: ComposerVimFindKind,
  target: string,
  count: number,
): number | null {
  const { start, end } = lineBoundsAt(text, offset);
  const forward = kind === "f" || kind === "t";
  let found = -1;
  let remaining = count;
  if (forward) {
    for (let i = offset + 1; i < end; i += 1) {
      if (text[i] === target) {
        remaining -= 1;
        if (remaining === 0) {
          found = i;
          break;
        }
      }
    }
    if (found === -1) return null;
    return kind === "t" ? Math.max(offset, found - 1) : found;
  }
  for (let i = offset - 1; i >= start; i -= 1) {
    if (text[i] === target) {
      remaining -= 1;
      if (remaining === 0) {
        found = i;
        break;
      }
    }
  }
  if (found === -1) return null;
  return kind === "T" ? Math.min(offset, found + 1) : found;
}

function repeatMotion(
  text: string,
  startOffset: number,
  count: number,
  step: (pos: number) => number,
): number {
  let pos = startOffset;
  for (let i = 0; i < count; i += 1) {
    const next = step(pos);
    if (next === pos) break;
    pos = next;
  }
  return pos;
}

function lineDeleteRange(
  text: string,
  offset: number,
  count: number,
  keepLineForChange: boolean,
): { from: number; to: number; cursor: number } {
  const first = lineBoundsAt(text, offset);
  let lastEnd = first.end;
  for (let i = 1; i < count && lastEnd < text.length; i += 1) {
    lastEnd = lineBoundsAt(text, lastEnd + 1).end;
  }
  if (keepLineForChange) {
    return { from: first.start, to: lastEnd, cursor: first.start };
  }
  if (lastEnd < text.length && text[lastEnd] === "\n") {
    return { from: first.start, to: lastEnd + 1, cursor: first.start };
  }
  if (first.start > 0 && text[first.start - 1] === "\n") {
    const newCursor = lineBoundsAt(text, first.start - 1).start;
    return { from: first.start - 1, to: lastEnd, cursor: newCursor };
  }
  return { from: first.start, to: lastEnd, cursor: first.start };
}

function applyOperatorRange(
  operator: ComposerVimOperator,
  from: number,
  to: number,
  textLength: number,
): ComposerVimStepResult {
  const start = clamp(Math.min(from, to), textLength);
  const end = clamp(Math.max(from, to), textLength);
  if (start === end) {
    return {
      action: operator === "c" ? { kind: "mode", mode: "insert" } : { kind: "noop" },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }
  return {
    action: {
      kind: "delete",
      from: start,
      to: end,
      cursor: start,
      ...(operator === "c" ? { mode: "insert" as const } : {}),
    },
    pending: INITIAL_COMPOSER_VIM_PENDING,
  };
}

function visualSelectionRange(
  text: string,
  anchor: number,
  head: number,
  linewise: boolean,
): { from: number; to: number } {
  const safeAnchor = clamp(anchor, text.length);
  const safeHead = clamp(head, text.length);
  const start = Math.min(safeAnchor, safeHead);
  const end = Math.max(safeAnchor, safeHead);
  if (linewise) {
    const startLine = lineBoundsAt(text, start);
    const endLine = lineBoundsAt(text, end);
    const to =
      endLine.end < text.length && text[endLine.end] === "\n" ? endLine.end + 1 : endLine.end;
    return { from: startLine.start, to };
  }
  return { from: start, to: end };
}

/**
 * Pure Vim Visual-mode key handler operating on flat text with an anchor and moving head.
 */
export function stepComposerVimVisualKey(input: {
  readonly text: string;
  readonly anchor: number;
  readonly head: number;
  readonly linewise: boolean;
  readonly key: string;
  readonly pending: ComposerVimPendingState;
}): ComposerVimStepResult {
  const { text, linewise, key, pending } = input;
  const anchor = clamp(input.anchor, text.length);
  const head = clamp(input.head, text.length);

  if (key === "v" && !linewise) {
    return {
      action: { kind: "move", offset: head, mode: "normal" },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }
  if (key === "V" && linewise) {
    return {
      action: { kind: "move", offset: head, mode: "normal" },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }
  if (key === "v" && linewise) {
    return {
      action: { kind: "select", anchor, head, mode: "visual", linewise: false },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }
  if (key === "V" && !linewise) {
    const range = visualSelectionRange(text, anchor, head, true);
    return {
      action: {
        kind: "select",
        anchor: range.from,
        head: range.to,
        mode: "visual",
        linewise: true,
      },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }
  if (key === "o") {
    return {
      action: { kind: "select", anchor: head, head: anchor, mode: "visual", linewise },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }

  if (key === "d" || key === "x" || key === "c" || key === "y") {
    const { from, to } = visualSelectionRange(text, anchor, head, linewise);
    if (key === "y") {
      return {
        action: { kind: "yank", from, to, cursor: from, mode: "normal" },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    }
    return {
      action: {
        kind: "delete",
        from,
        to,
        cursor: from,
        mode: key === "c" ? "insert" : "normal",
      },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }

  // Reuse Normal-mode motion & pending-count/find logic to move the head
  const normalStep = stepComposerVimNormalKey({
    text,
    offset: head,
    key,
    pending: { ...pending, operator: null },
  });
  if (normalStep.action.kind === "pending") {
    return normalStep;
  }
  if (normalStep.action.kind === "move") {
    const nextHead = normalStep.action.offset;
    if (linewise) {
      const range = visualSelectionRange(text, anchor, nextHead, true);
      return {
        action: {
          kind: "select",
          anchor: nextHead >= anchor ? range.from : range.to,
          head: nextHead >= anchor ? range.to : range.from,
          mode: "visual",
          linewise: true,
        },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    }
    return {
      action: { kind: "select", anchor, head: nextHead, mode: "visual", linewise: false },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }
  return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
}

/**
 * Pure Vim Normal-mode key handler operating on flat text and a cursor offset.
 * Returns the action to apply to the editor plus the next pending state.
 */
export function stepComposerVimNormalKey(input: {
  readonly text: string;
  readonly offset: number;
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly pending: ComposerVimPendingState;
}): ComposerVimStepResult {
  const { text, key, ctrlKey = false, pending } = input;
  const offset = clamp(input.offset, text.length);
  const count = pending.count.length > 0 ? Math.max(1, Number.parseInt(pending.count, 10)) : 1;

  if (ctrlKey) {
    if (key === "r" || key === "R") {
      return { action: { kind: "redo" }, pending: INITIAL_COMPOSER_VIM_PENDING };
    }
    return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
  }

  // Handle pending character-find (f/F/t/T)
  if (
    pending.prefix === "f" ||
    pending.prefix === "F" ||
    pending.prefix === "t" ||
    pending.prefix === "T"
  ) {
    if (key.length !== 1) {
      return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
    }
    const target = findCharInLine(text, offset, pending.prefix, key, count);
    if (target === null) {
      return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
    }
    if (pending.operator) {
      const forward = pending.prefix === "f" || pending.prefix === "t";
      return applyOperatorRange(
        pending.operator,
        forward ? offset : target,
        forward ? target + 1 : offset,
        text.length,
      );
    }
    return {
      action: { kind: "move", offset: target },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }

  // Handle pending `g` prefix (`gg`)
  if (pending.prefix === "g") {
    if (key === "g") {
      if (pending.operator) {
        const lineEnd = lineBoundsAt(text, offset).end;
        return applyOperatorRange(
          pending.operator,
          0,
          Math.min(text.length, lineEnd + 1),
          text.length,
        );
      }
      return {
        action: { kind: "move", offset: 0 },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    }
    return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
  }

  // Numeric count accumulation (1-9 always start/extend count; 0 extends an existing count)
  if (/^[1-9]$/.test(key) || (key === "0" && pending.count.length > 0)) {
    const nextPending: ComposerVimPendingState = {
      ...pending,
      count: `${pending.count}${key}`.slice(0, 4),
    };
    return { action: { kind: "pending", pending: nextPending }, pending: nextPending };
  }

  // Start `f`/`F`/`t`/`T` or `g` prefix
  if (key === "f" || key === "F" || key === "t" || key === "T" || key === "g") {
    const nextPending: ComposerVimPendingState = { ...pending, prefix: key };
    return { action: { kind: "pending", pending: nextPending }, pending: nextPending };
  }

  // Operators (`d`, `c`) — doubled (`dd`, `cc`) acts on lines
  if (key === "d" || key === "c") {
    if (pending.operator === key) {
      const range = lineDeleteRange(text, offset, count, key === "c");
      return {
        action: {
          kind: "delete",
          from: range.from,
          to: range.to,
          cursor: range.cursor,
          ...(key === "c" ? { mode: "insert" as const } : {}),
        },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    }
    if (pending.operator === null) {
      const nextPending: ComposerVimPendingState = { ...pending, operator: key };
      return { action: { kind: "pending", pending: nextPending }, pending: nextPending };
    }
    return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
  }

  // Motions (work both standalone and with an active operator `d`/`c`)
  const resolveMotion = (): { target: number; inclusive?: boolean } | null => {
    switch (key) {
      case "h": {
        const { start } = lineBoundsAt(text, offset);
        return { target: Math.max(start, offset - count) };
      }
      case "l": {
        const { end } = lineBoundsAt(text, offset);
        return { target: Math.min(end, offset + count) };
      }
      case "j":
        return { target: moveVertical(text, offset, count) };
      case "k":
        return { target: moveVertical(text, offset, -count) };
      case "0":
        return { target: lineBoundsAt(text, offset).start };
      case "^":
        return { target: firstNonWhitespaceInLine(text, offset) };
      case "$":
        return { target: lineBoundsAt(text, offset).end };
      case "G":
        return { target: text.length };
      case "w":
        return {
          target: repeatMotion(text, offset, count, (pos) => moveWordForward(text, pos, false)),
        };
      case "W":
        return {
          target: repeatMotion(text, offset, count, (pos) => moveWordForward(text, pos, true)),
        };
      case "b":
        return {
          target: repeatMotion(text, offset, count, (pos) => moveWordBackward(text, pos, false)),
        };
      case "B":
        return {
          target: repeatMotion(text, offset, count, (pos) => moveWordBackward(text, pos, true)),
        };
      case "e":
        return {
          target: repeatMotion(text, offset, count, (pos) => moveWordEnd(text, pos, false)),
          inclusive: true,
        };
      case "E":
        return {
          target: repeatMotion(text, offset, count, (pos) => moveWordEnd(text, pos, true)),
          inclusive: true,
        };
      default:
        return null;
    }
  };

  const motion = resolveMotion();
  if (motion !== null) {
    if (pending.operator) {
      const from = Math.min(offset, motion.target);
      const to =
        motion.inclusive && motion.target >= offset
          ? Math.min(text.length, motion.target + 1)
          : Math.max(offset, motion.target);
      return applyOperatorRange(pending.operator, from, to, text.length);
    }
    return {
      action: { kind: "move", offset: motion.target },
      pending: INITIAL_COMPOSER_VIM_PENDING,
    };
  }

  // If an operator was pending and the key wasn't a valid motion, cancel it
  if (pending.operator !== null) {
    return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
  }

  // Standalone Normal-mode commands
  switch (key) {
    case "i":
      return { action: { kind: "mode", mode: "insert" }, pending: INITIAL_COMPOSER_VIM_PENDING };
    case "v":
      return {
        action: {
          kind: "select",
          anchor: offset,
          head: Math.min(text.length, offset + 1),
          mode: "visual",
          linewise: false,
        },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    case "V": {
      const range = visualSelectionRange(text, offset, offset, true);
      return {
        action: {
          kind: "select",
          anchor: range.from,
          head: range.to,
          mode: "visual",
          linewise: true,
        },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    }
    case "a": {
      const { end } = lineBoundsAt(text, offset);
      return {
        action: { kind: "move", offset: Math.min(end, offset + 1), mode: "insert" },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    }
    case "I":
      return {
        action: {
          kind: "move",
          offset: firstNonWhitespaceInLine(text, offset),
          mode: "insert",
        },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    case "A":
      return {
        action: { kind: "move", offset: lineBoundsAt(text, offset).end, mode: "insert" },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    case "o":
      return {
        action: { kind: "openLine", at: lineBoundsAt(text, offset).end, below: true },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    case "O":
      return {
        action: { kind: "openLine", at: lineBoundsAt(text, offset).start, below: false },
        pending: INITIAL_COMPOSER_VIM_PENDING,
      };
    case "x": {
      const { end } = lineBoundsAt(text, offset);
      const to = Math.min(end, offset + count);
      return applyOperatorRange("d", offset, to, text.length);
    }
    case "X": {
      const { start } = lineBoundsAt(text, offset);
      const from = Math.max(start, offset - count);
      return applyOperatorRange("d", from, offset, text.length);
    }
    case "D": {
      const { end } = lineBoundsAt(text, offset);
      return applyOperatorRange("d", offset, end, text.length);
    }
    case "C": {
      const { end } = lineBoundsAt(text, offset);
      return applyOperatorRange("c", offset, end, text.length);
    }
    case "u":
      return { action: { kind: "undo" }, pending: INITIAL_COMPOSER_VIM_PENDING };
    case "Enter":
      return { action: { kind: "submit" }, pending: INITIAL_COMPOSER_VIM_PENDING };
    default:
      return { action: { kind: "noop" }, pending: INITIAL_COMPOSER_VIM_PENDING };
  }
}
