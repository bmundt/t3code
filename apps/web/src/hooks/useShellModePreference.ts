import * as Schema from "effect/Schema";
import { create } from "zustand";
import { readLocalStorageValue, useLocalStorage } from "./useLocalStorage";

export const SHELL_MODE_REQUIRE_TYPED_BANG_STORAGE_KEY =
  "t3code:custom-frontend:shell-mode-require-typed-bang";

export function useShellModeRequireTypedBang(): [
  boolean,
  (value: boolean | ((current: boolean) => boolean)) => void,
] {
  return useLocalStorage(SHELL_MODE_REQUIRE_TYPED_BANG_STORAGE_KEY, false, Schema.Boolean);
}

export function readShellModeRequireTypedBang(): boolean {
  return readLocalStorageValue(SHELL_MODE_REQUIRE_TYPED_BANG_STORAGE_KEY, false, Schema.Boolean);
}

interface TypedShellModeStoreState {
  readonly armedByDraftKey: Record<string, boolean>;
  readonly setArmed: (draftKey: string, armed: boolean) => void;
}

export const useTypedShellModeStore = create<TypedShellModeStoreState>()((set) => ({
  armedByDraftKey: {},
  setArmed: (draftKey, armed) =>
    set((state) => {
      const current = state.armedByDraftKey[draftKey] === true;
      if (current === armed) return state;
      if (!armed) {
        const { [draftKey]: _removed, ...rest } = state.armedByDraftKey;
        return { armedByDraftKey: rest };
      }
      return {
        armedByDraftKey: {
          ...state.armedByDraftKey,
          [draftKey]: true,
        },
      };
    }),
}));
