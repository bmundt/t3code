import { SquareTerminalIcon } from "lucide-react";
import { mSource, msg, useGT } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";
import { preloadThreadTerminalDrawer } from "../PersistentThreadTerminals";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { Toggle } from "../ui/toggle";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

export const SHELL_COMMAND_BANNER_ID = "running-shell-command";

function singleLinePreview(command: string): string {
  const firstLine = command.split(/\r?\n/, 1)[0]?.trim() ?? "";
  return command.includes("\n") ? `${firstLine} …` : firstLine;
}

/** Shown above the composer while a `!command` runs in the thread's shared terminal. */
export function shellCommandBannerItem(
  input: {
    readonly command: string;
    readonly terminalOpen: boolean;
    readonly onToggleTerminal: () => void;
    readonly onCancel: () => void;
  },
  resolve: MessageResolver = mSource,
): ComposerBannerStackItem {
  const preview = singleLinePreview(input.command);
  return {
    id: SHELL_COMMAND_BANNER_ID,
    variant: "info",
    icon: <Spinner size="xs" aria-hidden="true" />,
    title: (
      <span className="flex min-w-0 items-center gap-1.5" aria-live="polite">
        <span className="shrink-0">{resolve(msg("Running"))}</span>
        <code dir="ltr" className="truncate font-mono text-xs text-foreground">
          !{preview}
        </code>
      </span>
    ),
    actions: (
      <div className="flex shrink-0 items-center gap-1">
        <Button
          size="xs"
          variant="ghost"
          onPointerDown={(event) => event.preventDefault()}
          onClick={input.onToggleTerminal}
        >
          {input.terminalOpen ? resolve(msg("Hide terminal")) : resolve(msg("Show terminal"))}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onPointerDown={(event) => event.preventDefault()}
          onClick={input.onCancel}
        >
          {resolve(msg("Cancel"))}
        </Button>
      </div>
    ),
  };
}

/** Bottom-of-chat toggle next to the attachment button for showing or hiding the thread terminal. */
export function ComposerTerminalToggleButton(props: {
  readonly terminalOpen: boolean;
  readonly terminalAvailable: boolean;
  readonly terminalShortcutLabel?: string | undefined;
  readonly shellCommandRunning: boolean;
  readonly onToggleTerminal: () => void;
}) {
  const gt = useGT();
  const baseLabel = props.terminalOpen ? gt`Hide terminal` : gt`Show terminal`;
  const tooltipLabel = props.terminalAvailable
    ? props.terminalShortcutLabel
      ? props.terminalOpen
        ? gt`Hide terminal (${{ shortcut: props.terminalShortcutLabel }})`
        : gt`Show terminal (${{ shortcut: props.terminalShortcutLabel }})`
      : baseLabel
    : gt`Terminal is unavailable`;

  return (
    <SharedTooltipTrigger
      render={
        <Toggle
          type="button"
          variant="ghost"
          size="sm"
          pressed={props.terminalOpen}
          disabled={!props.terminalAvailable}
          onPointerDown={(event) => event.preventDefault()}
          onPointerEnter={props.terminalAvailable ? preloadThreadTerminalDrawer : undefined}
          onFocus={props.terminalAvailable ? preloadThreadTerminalDrawer : undefined}
          onPressedChange={props.onToggleTerminal}
          aria-label={baseLabel}
          data-composer-terminal-toggle="true"
        />
      }
      label={tooltipLabel}
    >
      <span className="relative inline-flex items-center justify-center">
        <SquareTerminalIcon aria-hidden="true" />
        {props.shellCommandRunning && !props.terminalOpen ? (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-primary"
          />
        ) : null}
      </span>
    </SharedTooltipTrigger>
  );
}
