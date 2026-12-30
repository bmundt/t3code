import { AuthTerminalOperateScope, AuthTerminalReadScope } from "@t3tools/contracts/auth";
import type {
  ExecutionEnvironmentPlatformOs,
  ScopedThreadRef,
} from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  buildShellCommandInput,
  createShellCommandOutputCollector,
  detectShellKind,
  formatShellCommandAgentMessage,
  THREAD_SHELL_TERMINAL_ID,
} from "@t3tools/client-runtime/state/shell-command";
import {
  INITIAL_TERMINAL_OUTPUT_CURSOR,
  readTerminalOutputUpdate,
  type TerminalOutputCursor,
} from "@t3tools/client-runtime/state/terminal";
import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { create } from "zustand";

import { useStableCallback } from "../../hooks/useStableCallback";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { useAtomCommand } from "../../state/use-atom-command";
import { useTerminalUiStateStore } from "../../terminalUiStateStore";
import { isLegacyPlainWriteAbort, terminalInputWriter } from "../terminal/terminalInputWriter";

export interface RunningShellCommand {
  readonly command: string;
  readonly terminalId: string;
  readonly startedAt: number;
  readonly cancel: () => void;
}

interface RunningShellCommandStoreState {
  readonly byThreadKey: Record<string, RunningShellCommand>;
  readonly setRunning: (threadKey: string, entry: RunningShellCommand | null) => void;
}

export const useRunningShellCommandStore = create<RunningShellCommandStoreState>()((set) => ({
  byThreadKey: {},
  setRunning: (threadKey, entry) =>
    set((state) => {
      if (entry === null) {
        if (state.byThreadKey[threadKey] === undefined) return state;
        const { [threadKey]: _removed, ...rest } = state.byThreadKey;
        return { byThreadKey: rest };
      }
      return {
        byThreadKey: {
          ...state.byThreadKey,
          [threadKey]: entry,
        },
      };
    }),
}));

export type ThreadShellCommandResult =
  | {
      readonly status: "completed";
      readonly messageText: string;
      readonly exitCode: number | null;
    }
  | { readonly status: "cancelled" }
  | { readonly status: "error"; readonly error: unknown };

interface ObserveAndRunShellCommandInput {
  readonly threadRef: ScopedThreadRef;
  readonly command: string;
  readonly token: string;
  readonly shellKind: ReturnType<typeof detectShellKind>;
  readonly writeInput: (data: string) => Promise<boolean>;
  readonly onRegisterCancel: (cancel: () => void) => void;
}

function observeAndRunShellCommand(
  input: ObserveAndRunShellCommandInput,
): Promise<ThreadShellCommandResult> {
  return new Promise((resolve) => {
    const collector = createShellCommandOutputCollector(input.token);
    const observeAtom = terminalEnvironment.observe({
      environmentId: input.threadRef.environmentId,
      input: {
        threadId: input.threadRef.threadId,
        terminalId: THREAD_SHELL_TERMINAL_ID,
      },
    });

    let cursor: TerminalOutputCursor = INITIAL_TERMINAL_OUTPUT_CURSOR;
    let commandWritten = false;
    let settled = false;
    let unsubscribe: (() => void) | null = null;

    const finish = (result: ThreadShellCommandResult) => {
      if (settled) return;
      settled = true;
      unsubscribe?.();
      unsubscribe = null;
      resolve(result);
    };

    const cancel = () => {
      if (settled) return;
      // Send Ctrl+C so the running subprocess stops inside the shared terminal.
      void input.writeInput("\u0003");
      finish({ status: "cancelled" });
    };
    input.onRegisterCancel(cancel);

    const handleUpdate = (
      result: AsyncResult.AsyncResult<
        import("@t3tools/client-runtime/state/terminal").TerminalBufferState,
        unknown
      >,
    ) => {
      if (settled) return;
      if (AsyncResult.isFailure(result)) {
        finish({ status: "error", error: Cause.squash(result.cause) });
        return;
      }
      if (!AsyncResult.isSuccess(result)) return;

      const buffer = result.value;
      if (!commandWritten) {
        if (buffer.version === 0) return;
        if (buffer.status === "error") {
          finish({ status: "error", error: new Error(buffer.error ?? "Terminal error") });
          return;
        }
        if (buffer.status !== "running" && buffer.status !== "starting") return;

        // Advance cursor past existing terminal history before issuing the command.
        cursor = readTerminalOutputUpdate(buffer.output, cursor).cursor;
        commandWritten = true;
        const wrappedInput = buildShellCommandInput({
          command: input.command,
          token: input.token,
          shellKind: input.shellKind,
        });
        void input.writeInput(wrappedInput).then((written) => {
          if (!written && !settled) {
            finish({
              status: "error",
              error: new Error("Failed to write command to thread terminal."),
            });
          }
        });
        return;
      }

      const update = readTerminalOutputUpdate(buffer.output, cursor);
      cursor = update.cursor;
      if (update.type !== "none") {
        const next = collector.push(update.data);
        if (next.status === "completed") {
          finish({
            status: "completed",
            exitCode: next.exitCode,
            messageText: formatShellCommandAgentMessage({
              command: input.command,
              output: next.rawOutput,
              exitCode: next.exitCode,
            }),
          });
          return;
        }
      }

      if (buffer.status === "exited" || buffer.status === "closed" || buffer.status === "error") {
        if (buffer.status === "error" && !collector.hasStarted()) {
          finish({ status: "error", error: new Error(buffer.error ?? "Terminal error") });
          return;
        }
        finish({
          status: "completed",
          exitCode: null,
          messageText: formatShellCommandAgentMessage({
            command: input.command,
            output: collector.readPartialOutput(),
            exitCode: null,
            exited: true,
          }),
        });
      }
    };

    unsubscribe = appAtomRegistry.subscribe(observeAtom, handleUpdate, { immediate: true });
    if (settled) {
      unsubscribe();
      unsubscribe = null;
    }
  });
}

export interface RunThreadShellCommandInput {
  readonly threadRef: ScopedThreadRef;
  readonly command: string;
  readonly projectWorkspaceRoot: string;
  readonly worktreePath: string | null;
  readonly cwd: string | null;
  readonly platformOs: ExecutionEnvironmentPlatformOs | null | undefined;
  readonly terminalLabel?: string | null;
}

export function useThreadShellCommand(activeThreadRef: ScopedThreadRef | null) {
  const openTerminalCommand = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const writeTerminalCommand = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const storeEnsureTerminal = useTerminalUiStateStore((state) => state.ensureTerminal);
  const setRunning = useRunningShellCommandStore((state) => state.setRunning);

  const activeThreadKey = activeThreadRef ? scopedThreadKey(activeThreadRef) : null;
  const runningShellCommand = useRunningShellCommandStore((state) =>
    activeThreadKey ? (state.byThreadKey[activeThreadKey] ?? null) : null,
  );

  const runShellCommand = async (
    input: RunThreadShellCommandInput,
  ): Promise<ThreadShellCommandResult> => {
    const { threadRef, command, projectWorkspaceRoot, worktreePath, platformOs } = input;
    const threadKey = scopedThreadKey(threadRef);
    const canOperate = readEnvironmentScope(threadRef.environmentId, AuthTerminalOperateScope);
    const canRead = readEnvironmentScope(threadRef.environmentId, AuthTerminalReadScope);
    if (!canOperate || !canRead) {
      return {
        status: "error",
        error: new Error("Terminal access is required to run shell commands."),
      };
    }

    if (useRunningShellCommandStore.getState().byThreadKey[threadKey] !== undefined) {
      return {
        status: "error",
        error: new Error("A shell command is already running in this thread."),
      };
    }

    let cancelledBeforeStart = false;
    let cancelRunner: () => void = () => {
      cancelledBeforeStart = true;
    };
    const startedAt = Date.now();
    setRunning(threadKey, {
      command,
      terminalId: THREAD_SHELL_TERMINAL_ID,
      startedAt,
      cancel: () => cancelRunner(),
    });

    // Register the shared thread terminal without popping open the drawer if it is closed.
    storeEnsureTerminal(threadRef, THREAD_SHELL_TERMINAL_ID, { open: false, active: true });

    const targetCwd =
      input.cwd ??
      projectScriptCwd({
        project: { cwd: projectWorkspaceRoot },
        worktreePath,
      });
    const env = projectScriptRuntimeEnv({
      project: { cwd: projectWorkspaceRoot },
      worktreePath,
    });

    const openResult = await openTerminalCommand({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        terminalId: THREAD_SHELL_TERMINAL_ID,
        cwd: targetCwd,
        ...(worktreePath !== null ? { worktreePath } : {}),
        env,
      },
    });
    if (cancelledBeforeStart) {
      setRunning(threadKey, null);
      return { status: "cancelled" };
    }
    if (openResult._tag === "Failure") {
      setRunning(threadKey, null);
      if (isAtomCommandInterrupted(openResult)) return { status: "cancelled" };
      return { status: "error", error: squashAtomCommandFailure(openResult) };
    }

    const shellKind = detectShellKind(platformOs, openResult.value.label || input.terminalLabel);
    const token = randomUUID().replaceAll("-", "").slice(0, 12);

    const writeInputForThread = async (data: string) => {
      if (!readEnvironmentScope(threadRef.environmentId, AuthTerminalOperateScope)) return false;
      const results: Array<Awaited<ReturnType<typeof writeTerminalCommand>>> = [];
      await terminalInputWriter(
        JSON.stringify([threadRef.environmentId, threadRef.threadId, THREAD_SHELL_TERMINAL_ID]),
      )(data, async (chunk, framing) => {
        const writeResult = await writeTerminalCommand({
          environmentId: threadRef.environmentId,
          input: {
            threadId: threadRef.threadId,
            terminalId: THREAD_SHELL_TERMINAL_ID,
            data: chunk,
            ...framing,
          },
        });
        if (framing?.plainWrite === "abort" && isLegacyPlainWriteAbort(writeResult)) return true;
        const phase = framing?.plainWrite ?? framing?.bracketedPaste;
        if (phase === undefined || phase === "end" || writeResult._tag === "Failure") {
          results.push(writeResult);
        }
        return writeResult._tag === "Success";
      });
      const first = results[0];
      return first !== undefined && first._tag === "Success";
    };

    const result = await observeAndRunShellCommand({
      threadRef,
      command,
      token,
      shellKind,
      writeInput: writeInputForThread,
      onRegisterCancel: (cancel) => {
        cancelRunner = cancel;
      },
    });

    setRunning(threadKey, null);
    return result;
  };

  return {
    runningShellCommand,
    runShellCommand: useStableCallback(runShellCommand),
  };
}
