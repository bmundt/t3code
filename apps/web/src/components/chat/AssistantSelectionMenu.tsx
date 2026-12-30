import {
  DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER,
  type AssistantSelectionActionId,
} from "@t3tools/client-runtime/state/assistant-selection-actions";
import { useGT } from "gt-react";
import { CheckIcon, CopyIcon, MessagesSquareIcon, QuoteIcon, Volume2Icon } from "lucide-react";
import { Button } from "../ui/button";
import { cn } from "~/lib/utils";
import { use, type ComponentPropsWithRef, type MouseEventHandler, type Ref } from "react";
import { HiddenThreadContext } from "./backgroundThread";

export function AssistantSelectionMenu({
  ref,
  className = "fixed",
  onBlur,
  onKeyUp,
  citeButtonRef,
  tooLong,
  actionOrder = DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER,
  onCopy,
  autoCopied = false,
  copied = false,
  exiting = false,
  onCite,
  onAskInSideChat,
  onRead,
  dismiss,
}: Pick<ComponentPropsWithRef<"div">, "ref" | "className" | "onBlur" | "onKeyUp"> & {
  citeButtonRef?: Ref<HTMLButtonElement>;
  tooLong: boolean;
  actionOrder?: readonly AssistantSelectionActionId[];
  onCopy?: (() => void) | undefined;
  autoCopied?: boolean;
  copied?: boolean;
  exiting?: boolean;
  onCite: MouseEventHandler<HTMLButtonElement> | undefined;
  onAskInSideChat: (() => void) | undefined;
  onRead?: (() => void) | undefined;
  dismiss: () => void;
}) {
  const hiddenThread = use(HiddenThreadContext);
  const gt = useGT();

  const renderAction = (actionId: AssistantSelectionActionId) => {
    switch (actionId) {
      case "cite":
        return onCite ? (
          <Button
            key="cite"
            ref={citeButtonRef}
            type="button"
            size="sm"
            variant="ghost"
            disabled={tooLong || copied}
            data-assistant-cite-action={hiddenThread ? undefined : tooLong ? "disabled" : "enabled"}
            aria-label={
              tooLong ? gt`Selection is too long to cite` : gt`Cite selection in composer`
            }
            onClick={onCite}
          >
            <QuoteIcon aria-hidden="true" />
            {tooLong
              ? gt`Shorten selection`
              : gt({ context: "verb, button that quotes the selected text" })`Cite`}
          </Button>
        ) : null;
      case "askInSideChat":
        return onAskInSideChat ? (
          <Button
            key="askInSideChat"
            type="button"
            size="sm"
            variant="ghost"
            disabled={tooLong || copied}
            onClick={onAskInSideChat}
          >
            <MessagesSquareIcon aria-hidden="true" />
            {gt`Ask in side chat`}
          </Button>
        ) : null;
      case "copy":
        if (autoCopied) {
          return (
            <span
              key="copy"
              data-assistant-copy-action="auto-copied"
              aria-live="polite"
              className="inline-flex h-7 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground select-none"
            >
              <CheckIcon aria-hidden="true" className="size-3.5 text-primary" />
              {gt`Copied`}
            </span>
          );
        }
        return onCopy ? (
          <Button
            key="copy"
            type="button"
            size="sm"
            variant="ghost"
            data-assistant-copy-action={copied ? "copied" : "enabled"}
            aria-label={copied ? gt`Copied` : gt`Copy selected text`}
            onClick={onCopy}
          >
            {copied ? (
              <CheckIcon aria-hidden="true" className="text-primary" />
            ) : (
              <CopyIcon aria-hidden="true" />
            )}
            <span aria-live="polite">{copied ? gt`Copied` : gt`Copy`}</span>
          </Button>
        ) : null;
    }
  };

  return (
    <div
      ref={ref}
      onBlur={onBlur}
      onKeyUp={onKeyUp}
      role="toolbar"
      data-assistant-selection-menu=""
      data-assistant-selection-copied={copied ? "" : undefined}
      tabIndex={-1}
      aria-label={gt`Selection actions`}
      className={cn(
        className,
        "z-50 flex flex-wrap gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg transition-opacity duration-300",
        copied && "pointer-events-none",
        exiting ? "opacity-0" : "opacity-100",
      )}
      onPointerDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          dismiss();
        }
      }}
    >
      {actionOrder.map(renderAction)}
      {onRead ? (
        <Button type="button" size="sm" variant="ghost" disabled={copied} onClick={onRead}>
          <Volume2Icon aria-hidden="true" />
          {gt`Read from here`}
        </Button>
      ) : null}
    </div>
  );
}
