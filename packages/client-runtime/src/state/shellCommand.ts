import type { ExecutionEnvironmentPlatformOs } from "@t3tools/contracts/environment";
import { THREAD_SHELL_TERMINAL_ID } from "@t3tools/shared/terminalLabels";

export { THREAD_SHELL_TERMINAL_ID };

export function nextTypedShellModeState(input: {
  readonly wasArmed: boolean;
  readonly prevPrompt: string;
  readonly nextPrompt: string;
  readonly isPaste: boolean;
  readonly fromHistory?: boolean;
}): boolean {
  if (!input.nextPrompt.trimStart().startsWith("!")) return false;
  if (input.wasArmed) return true;
  if (input.isPaste || input.fromHistory) return false;
  return input.prevPrompt.trim().length === 0 && input.nextPrompt.trimStart() === "!";
}

/**
 * Extracts individual runnable commands from a shell code block, skipping blank
 * lines and `#` comment lines while joining trailing-backslash continuations.
 */
export function extractShellCodeBlockCommands(code: string): readonly string[] {
  const lines = code.replace(/\r\n?/g, "\n").split("\n");
  const commands: string[] = [];
  let pending = "";

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (pending.length === 0) {
      if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    }
    if (trimmed.endsWith("\\")) {
      const withoutSlash = trimmed.slice(0, -1).trimEnd();
      pending = pending.length > 0 ? `${pending} ${withoutSlash}` : withoutSlash;
      continue;
    }
    const combined = pending.length > 0 ? `${pending} ${trimmed}`.trim() : trimmed;
    pending = "";
    if (combined.length > 0) commands.push(combined);
  }

  if (pending.length > 0) commands.push(pending);
  return commands;
}

/** Formats a shell command for insertion into the chat composer with a single leading `!`. */
export function formatShellComposerInsertion(command: string): string {
  const cleaned = command.trim().replace(/^!+/, "").trimStart();
  return cleaned.length > 0 ? `!${cleaned}` : "";
}

export const MAX_SHELL_COMMAND_OUTPUT_CHARS = 32_000;
const MAX_COLLECTOR_RAW_CHARS = 512_000;

export type ShellCommandKind = "posix" | "fish" | "powershell";

export function detectShellKind(
  platformOs: ExecutionEnvironmentPlatformOs | null | undefined,
  terminalLabel?: string | null,
): ShellCommandKind {
  const label = terminalLabel?.trim().toLowerCase() ?? "";
  if (/\bfish\b/.test(label)) return "fish";
  if (platformOs === "windows" && !/\b(?:ba|z|da|k|a)?sh\b/.test(label)) {
    return "powershell";
  }
  return "posix";
}

function escapePosixSingleQuotes(value: string): string {
  return value.replaceAll("'", "'\\''");
}

function escapeFishSingleQuotes(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

function escapePowerShellSingleQuotes(value: string): string {
  return value.replaceAll("'", "''");
}

function buildPosixEvalExpression(command: string): string {
  const normalized = command.replace(/\r\n?/g, "\n");
  if (!normalized.includes("\n")) {
    return `eval '${escapePosixSingleQuotes(normalized)}'`;
  }
  const lines = normalized.split("\n");
  const format = lines.map(() => "%s").join("\\n");
  const args = lines.map((line) => `'${escapePosixSingleQuotes(line)}'`).join(" ");
  return `eval "$(printf '${format}' ${args})"`;
}

function buildFishEvalExpression(command: string): string {
  const normalized = command.replace(/\r\n?/g, "\n");
  if (!normalized.includes("\n")) {
    return `eval '${escapeFishSingleQuotes(normalized)}'`;
  }
  const args = normalized
    .split("\n")
    .map((line) => `'${escapeFishSingleQuotes(line)}'`)
    .join(" ");
  return `eval (string join \\n ${args})`;
}

/**
 * Wraps a command with OSC 777 start/end markers so the echoed input line never matches
 * the executed markers and terminal emulators ignore the markers cleanly.
 */
export function buildShellCommandInput(input: {
  readonly command: string;
  readonly token: string;
  readonly shellKind: ShellCommandKind;
}): string {
  const { command, token, shellKind } = input;
  if (shellKind === "powershell") {
    const escaped = escapePowerShellSingleQuotes(command.replace(/\r\n?/g, "\n"));
    // oxlint-disable-next-line t3code/no-untranslated-copy -- PowerShell wrapper sent to PTY
    return ` [Console]::Write("$([char]27)]777;t3s;${token}$([char]7)"); $global:LASTEXITCODE = 0; Invoke-Expression '${escaped}'; $__t3_ec = if ($LASTEXITCODE) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }; [Console]::Write("$([char]27)]777;t3e;${token};$__t3_ec$([char]7)")\r`;
  }
  if (shellKind === "fish") {
    return ` printf '\\033]777;t3s;%s\\007' '${token}'; ${buildFishEvalExpression(command)}; set __t3_ec $status; printf '\\033]777;t3e;%s;%d\\007' '${token}' $__t3_ec\r`;
  }
  return ` printf '\\033]777;t3s;%s\\007' '${token}'; ${buildPosixEvalExpression(command)}; __t3_ec=$?; printf '\\033]777;t3e;%s;%d\\007' '${token}' "$__t3_ec"\r`;
}

export type ShellCommandCollectorUpdate =
  | { readonly status: "waiting" }
  | { readonly status: "running" }
  | {
      readonly status: "completed";
      readonly rawOutput: string;
      readonly exitCode: number;
    };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Incrementally extracts command output framed by OSC 777 markers across arbitrary chunk boundaries.
 */
export function createShellCommandOutputCollector(token: string) {
  const startMarker = `\u001b]777;t3s;${token}\u0007`;
  const endPattern = new RegExp(`\\u001b\\]777;t3e;${escapeRegExp(token)};(-?\\d+)\\u0007`);
  let started = false;
  let preStartTail = "";
  let captured = "";

  const push = (chunk: string): ShellCommandCollectorUpdate => {
    if (chunk.length === 0) {
      return started ? { status: "running" } : { status: "waiting" };
    }
    if (!started) {
      const combined = preStartTail + chunk;
      const startIndex = combined.indexOf(startMarker);
      if (startIndex < 0) {
        // Keep enough tail to detect a start marker split across two chunks.
        preStartTail = combined.slice(-(startMarker.length - 1));
        return { status: "waiting" };
      }
      started = true;
      preStartTail = "";
      captured = combined.slice(startIndex + startMarker.length);
    } else {
      captured += chunk;
    }

    const endMatch = endPattern.exec(captured);
    if (endMatch) {
      const rawOutput = captured.slice(0, endMatch.index);
      const exitCode = Number.parseInt(endMatch[1] ?? "0", 10);
      return {
        status: "completed",
        rawOutput,
        exitCode: Number.isNaN(exitCode) ? 0 : exitCode,
      };
    }

    if (captured.length > MAX_COLLECTOR_RAW_CHARS) {
      const headBudget = Math.floor(MAX_COLLECTOR_RAW_CHARS * 0.35);
      const tailBudget = MAX_COLLECTOR_RAW_CHARS - headBudget;
      captured =
        captured.slice(0, headBudget) +
        "\n... (output truncated in terminal buffer) ...\n" +
        captured.slice(-tailBudget);
    }

    return { status: "running" };
  };

  return {
    push,
    readPartialOutput: () => captured,
    hasStarted: () => started,
  };
}

// Strips CSI, OSC, DCS/SOS/PM/APC, and 2-byte ESC sequences.
const ANSI_ESCAPE_PATTERN =
  /\u001b(?:\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[PX^_][\s\S]*?(?:\u0007|\u001b\\)|\[[0-?]*[ -/]*[@-~]|[()#%+-./][0-9A-Za-z]|[@-Z\\-_])/g;

const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Converts raw PTY bytes from a command into clean plain text suitable for an agent prompt. */
export function cleanTerminalCommandOutput(raw: string): string {
  const withoutAnsi = raw.replace(ANSI_ESCAPE_PATTERN, "");
  const normalizedLines = withoutAnsi
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      if (!line.includes("\r")) return line;
      const segments = line.split("\r");
      for (let index = segments.length - 1; index >= 0; index -= 1) {
        const segment = segments[index];
        if (segment && segment.length > 0) return segment;
      }
      return "";
    });
  return normalizedLines
    .join("\n")
    .replace(CONTROL_CHAR_PATTERN, "")
    .replace(/^\n+|\n+$/g, "");
}

export function truncateShellCommandOutput(
  text: string,
  maxChars = MAX_SHELL_COMMAND_OUTPUT_CHARS,
): { readonly text: string; readonly truncated: boolean } {
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  const headChars = Math.floor(maxChars * 0.4);
  const tailChars = Math.max(0, maxChars - headChars);
  const omitted = text.length - headChars - tailChars;
  return {
    // oxlint-disable-next-line t3code/no-untranslated-copy -- prompt sent to the agent
    text: `${text.slice(0, headChars)}\n... (truncated ${omitted} characters) ...\n${text.slice(-tailChars)}`,
    truncated: true,
  };
}

function codeFenceForContent(content: string, minLength = 3): string {
  let longest = minLength - 1;
  for (const match of content.matchAll(/`+/g)) {
    if (match[0].length > longest) longest = match[0].length;
  }
  return "`".repeat(longest + 1);
}

function formatInlineCommand(command: string): string {
  const trimmed = command.trim();
  if (trimmed.includes("\n")) {
    const fence = codeFenceForContent(trimmed);
    return `\n${fence}sh\n${trimmed}\n${fence}`;
  }
  const inline = `!${trimmed}`;
  const ticks = codeFenceForContent(inline, 1);
  return inline.startsWith("`") || inline.endsWith("`")
    ? `${ticks} ${inline} ${ticks}`
    : `${ticks}${inline}${ticks}`;
}

export function formatShellCommandAgentMessage(input: {
  readonly command: string;
  readonly output: string;
  readonly exitCode: number | null;
  readonly exited?: boolean;
}): string {
  const cleaned = cleanTerminalCommandOutput(input.output);
  const { text } = truncateShellCommandOutput(cleaned);
  const commandLabel = formatInlineCommand(input.command);
  const statusDetail =
    input.exited === true
      ? "terminal exited before completing"
      : `exit code ${input.exitCode ?? 0}`;

  if (text.length === 0) {
    return input.exited === true
      ? // oxlint-disable-next-line t3code/no-untranslated-copy -- prompt sent to the agent
        `Ran ${commandLabel} (${statusDetail}).`
      : // oxlint-disable-next-line t3code/no-untranslated-copy -- prompt sent to the agent
        `Ran ${commandLabel} (${statusDetail}, no output).`;
  }

  const fence = codeFenceForContent(text);
  // oxlint-disable-next-line t3code/no-untranslated-copy -- prompt sent to the agent
  return `Ran ${commandLabel} (${statusDetail}):\n\n${fence}\n${text}\n${fence}`;
}
