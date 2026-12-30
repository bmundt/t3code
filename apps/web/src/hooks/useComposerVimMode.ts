import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

export const COMPOSER_VIM_MODE_STORAGE_KEY = "t3code:custom-frontend:composer-vim-mode";

export function useComposerVimMode(): [
  boolean,
  (value: boolean | ((current: boolean) => boolean)) => void,
] {
  return useLocalStorage(COMPOSER_VIM_MODE_STORAGE_KEY, false, Schema.Boolean);
}
