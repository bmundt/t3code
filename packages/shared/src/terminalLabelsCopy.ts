import type { TerminalSummary } from "@t3tools/contracts/terminal";
import { mSource, msg } from "gt-i18n";
import type { M } from "gt-i18n";

import {
  getTerminalLabel as getServerTerminalLabel,
  terminalNumber,
  THREAD_SHELL_TERMINAL_ID,
} from "./terminalLabels.ts";

/** @public */
export function getTerminalLabel(terminalId: string, resolve: M = mSource): string {
  if (terminalId === THREAD_SHELL_TERMINAL_ID) {
    return resolve(msg("Shell"));
  }
  const numericSuffix = terminalNumber(terminalId);
  return numericSuffix ? resolve(msg`Terminal ${{ number: numericSuffix }}`) : terminalId;
}

/**
 * The server sends the running process name, or its English idle default, which is shown translated.
 * @public
 */
export function resolveTerminalSessionLabel(
  terminalId: string,
  summary: Pick<TerminalSummary, "label" | "hasRunningSubprocess"> | null | undefined,
  resolve: M = mSource,
): string {
  const trimmed = summary?.label.trim();
  const isIdleDefault =
    !summary?.hasRunningSubprocess && trimmed === getServerTerminalLabel(terminalId);
  return trimmed && !isIdleDefault ? trimmed : getTerminalLabel(terminalId, resolve);
}
