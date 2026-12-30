import { describe, expect, it } from "vite-plus/test";
import {
  INITIAL_COMPOSER_VIM_PENDING,
  stepComposerVimNormalKey,
  stepComposerVimVisualKey,
  type ComposerVimPendingState,
} from "./composerVim.ts";

function runKeys(text: string, offset: number, keys: readonly string[]) {
  let pending: ComposerVimPendingState = INITIAL_COMPOSER_VIM_PENDING;
  let last = stepComposerVimNormalKey({ text, offset, key: keys[0]!, pending });
  pending = last.pending;
  for (let i = 1; i < keys.length; i += 1) {
    last = stepComposerVimNormalKey({ text, offset, key: keys[i]!, pending });
    pending = last.pending;
  }
  return last;
}

describe("stepComposerVimNormalKey", () => {
  it("supports basic home-row motions and line boundaries", () => {
    const text = "  hello world\nsecond line";
    expect(runKeys(text, 5, ["h"]).action).toEqual({ kind: "move", offset: 4 });
    expect(runKeys(text, 5, ["2", "l"]).action).toEqual({ kind: "move", offset: 7 });
    expect(runKeys(text, 5, ["0"]).action).toEqual({ kind: "move", offset: 0 });
    expect(runKeys(text, 5, ["^"]).action).toEqual({ kind: "move", offset: 2 });
    expect(runKeys(text, 5, ["$"]).action).toEqual({ kind: "move", offset: 13 });
    expect(runKeys(text, 5, ["j"]).action).toEqual({ kind: "move", offset: 19 });
    expect(runKeys(text, 19, ["k"]).action).toEqual({ kind: "move", offset: 5 });
    expect(runKeys(text, 19, ["g", "g"]).action).toEqual({ kind: "move", offset: 0 });
    expect(runKeys(text, 2, ["G"]).action).toEqual({ kind: "move", offset: text.length });
  });

  it("supports word motions (w, b, e)", () => {
    const text = "alpha beta gamma";
    expect(runKeys(text, 0, ["w"]).action).toEqual({ kind: "move", offset: 6 });
    expect(runKeys(text, 0, ["2", "w"]).action).toEqual({ kind: "move", offset: 11 });
    expect(runKeys(text, 11, ["b"]).action).toEqual({ kind: "move", offset: 6 });
    expect(runKeys(text, 0, ["e"]).action).toEqual({ kind: "move", offset: 4 });
  });

  it("supports delete and change operators with motions and line commands", () => {
    const text = "one two three\nfour";
    expect(runKeys(text, 0, ["d", "w"]).action).toEqual({
      kind: "delete",
      from: 0,
      to: 4,
      cursor: 0,
    });
    expect(runKeys(text, 4, ["c", "$"]).action).toEqual({
      kind: "delete",
      from: 4,
      to: 13,
      cursor: 4,
      mode: "insert",
    });
    expect(runKeys(text, 2, ["d", "d"]).action).toEqual({
      kind: "delete",
      from: 0,
      to: 14,
      cursor: 0,
    });
    expect(runKeys(text, 4, ["D"]).action).toEqual({
      kind: "delete",
      from: 4,
      to: 13,
      cursor: 4,
    });
    expect(runKeys(text, 4, ["C"]).action).toEqual({
      kind: "delete",
      from: 4,
      to: 13,
      cursor: 4,
      mode: "insert",
    });
  });

  it("supports find-char motions (f/t) and mode transitions", () => {
    const text = "git push -u origin main";
    expect(runKeys(text, 0, ["f", "o"]).action).toEqual({ kind: "move", offset: 12 });
    expect(runKeys(text, 0, ["t", "o"]).action).toEqual({ kind: "move", offset: 11 });
    expect(runKeys(text, 0, ["a"]).action).toEqual({ kind: "move", offset: 1, mode: "insert" });
    expect(runKeys(text, 0, ["A"]).action).toEqual({
      kind: "move",
      offset: text.length,
      mode: "insert",
    });
    expect(runKeys(text, 5, ["i"]).action).toEqual({ kind: "mode", mode: "insert" });
    expect(runKeys(text, 5, ["Enter"]).action).toEqual({ kind: "submit" });
  });

  it("supports visual selection (v/V), motion extension, delete, change, and yank", () => {
    const text = "hello world\nsecond line";
    expect(runKeys(text, 0, ["v"]).action).toEqual({
      kind: "select",
      anchor: 0,
      head: 1,
      mode: "visual",
      linewise: false,
    });
    expect(
      stepComposerVimVisualKey({
        text,
        anchor: 0,
        head: 1,
        linewise: false,
        key: "w",
        pending: INITIAL_COMPOSER_VIM_PENDING,
      }).action,
    ).toEqual({
      kind: "select",
      anchor: 0,
      head: 6,
      mode: "visual",
      linewise: false,
    });
    expect(
      stepComposerVimVisualKey({
        text,
        anchor: 0,
        head: 5,
        linewise: false,
        key: "d",
        pending: INITIAL_COMPOSER_VIM_PENDING,
      }).action,
    ).toEqual({
      kind: "delete",
      from: 0,
      to: 5,
      cursor: 0,
      mode: "normal",
    });
    expect(
      stepComposerVimVisualKey({
        text,
        anchor: 0,
        head: 5,
        linewise: false,
        key: "c",
        pending: INITIAL_COMPOSER_VIM_PENDING,
      }).action,
    ).toEqual({
      kind: "delete",
      from: 0,
      to: 5,
      cursor: 0,
      mode: "insert",
    });
    expect(
      stepComposerVimVisualKey({
        text,
        anchor: 0,
        head: 5,
        linewise: false,
        key: "y",
        pending: INITIAL_COMPOSER_VIM_PENDING,
      }).action,
    ).toEqual({
      kind: "yank",
      from: 0,
      to: 5,
      cursor: 0,
      mode: "normal",
    });
  });
});
