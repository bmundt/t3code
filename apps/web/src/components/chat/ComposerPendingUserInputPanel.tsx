import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { markdownFieldsDirection, markdownProseDirection, textDirection } from "~/textDirection";
import { useGT } from "gt-react";
import {
  memo,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { BackgroundThreadContext } from "./backgroundThread";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type PendingUserInput } from "../../session-logic";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { derivePendingUserInputProgress } from "../../pendingUserInput";
import { CheckboxMark } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Kbd } from "../ui/kbd";
import { cn, isMacPlatform } from "~/lib/utils";
import { isEditableFocused } from "~/lib/editableFocus";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { isInSideChatPane } from "~/lib/sideChatPane";
import { ComposerBanner } from "./ComposerBanner";
import ChatMarkdown from "../ChatMarkdown";

interface PendingUserInputPanelProps {
  embedded?: boolean;
  pendingUserInputs: PendingUserInput[];
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled?: boolean;
  respondingRequestIds: RuntimeRequestId[];
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  /** False when the option could not be taken; the panel then neither selects nor advances. */
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onFocusCustomAnswer?: () => void;
  onStepQuestion?: ((delta: 1 | -1) => void) | undefined;
  onSkipQuestion?: (questionId: string) => void;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
}

export const ComposerPendingUserInputPanel = memo(function ComposerPendingUserInputPanel({
  embedded = false,
  pendingUserInputs,
  cwd,
  threadRef,
  disabled = false,
  respondingRequestIds,
  answers,
  questionIndex,
  onToggleOption,
  onFocusCustomAnswer,
  onStepQuestion,
  onSkipQuestion,
  onAdvance,
  onDismiss,
}: PendingUserInputPanelProps) {
  if (pendingUserInputs.length === 0) return null;
  const activePrompt = pendingUserInputs[0];
  if (!activePrompt) return null;

  return (
    <ComposerPendingUserInputCard
      key={activePrompt.requestId}
      embedded={embedded}
      prompt={activePrompt}
      cwd={cwd}
      threadRef={threadRef}
      disabled={disabled}
      isResponding={respondingRequestIds.includes(activePrompt.requestId)}
      answers={answers}
      questionIndex={questionIndex}
      onToggleOption={onToggleOption}
      onFocusCustomAnswer={onFocusCustomAnswer}
      onStepQuestion={onStepQuestion}
      onSkipQuestion={onSkipQuestion}
      onAdvance={onAdvance}
      onDismiss={onDismiss}
    />
  );
});

const ComposerPendingUserInputCard = memo(function ComposerPendingUserInputCard({
  embedded,
  prompt,
  cwd,
  threadRef,
  disabled,
  isResponding,
  answers,
  questionIndex,
  onToggleOption,
  onFocusCustomAnswer,
  onStepQuestion,
  onSkipQuestion,
  onAdvance,
  onDismiss,
}: {
  embedded: boolean;
  prompt: PendingUserInput;
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  isResponding: boolean;
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onFocusCustomAnswer?: (() => void) | undefined;
  onStepQuestion?: ((delta: 1 | -1) => void) | undefined;
  onSkipQuestion?: ((questionId: string) => void) | undefined;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
}) {
  const gt = useGT();
  // Message-mode requests remain answerable after their provider turn ends.
  const canRespond = prompt.responseCapability !== "not_resumable";
  const responseDisabled = disabled || isResponding || !canRespond;
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const questionTextId = useId();
  const advance = useStableCallback(onAdvance);
  const [optimisticSingleSelect, setOptimisticSingleSelect] = useState<{
    questionId: string;
    optionValue: string;
  } | null>(null);
  const [highlighted, setHighlighted] = useState<{
    questionId: string;
    index: number;
  } | null>(null);
  const [otherSelectedQuestionId, setOtherSelectedQuestionId] = useState<string | null>(null);
  const [collapsedQuestionId, setCollapsedQuestionId] = useState<string | null>(null);
  // Keep question identity stable for its shortcut listener.
  const progress = derivePendingUserInputProgress(prompt.questions, answers, questionIndex);
  const activeQuestion = progress.activeQuestion;
  const customAnswerActive =
    progress.customAnswer.trim().length > 0 ||
    (activeQuestion !== null && otherSelectedQuestionId === activeQuestion.id);
  // Read before later hooks to preserve the question's compiler cache.
  const draftSelectedOptions = activeQuestion?.options.map(
    (option) =>
      !customAnswerActive && progress.selectedOptionValues.includes(option.value ?? option.label),
  );
  const isCollapsed = collapsedQuestionId !== null && collapsedQuestionId === activeQuestion?.id;

  if (
    optimisticSingleSelect &&
    activeQuestion &&
    !activeQuestion.multiSelect &&
    (optimisticSingleSelect.questionId !== activeQuestion.id ||
      (!customAnswerActive &&
        progress.selectedOptionValues.includes(optimisticSingleSelect.optionValue)))
  ) {
    setOptimisticSingleSelect(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the auto-advance timer when the question changes, input is disabled, or the panel unmounts
  useEffect(() => {
    const clearAutoAdvance = () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
    if (disabled || activeQuestion?.id === undefined) clearAutoAdvance();
    return clearAutoAdvance;
  }, [activeQuestion?.id, disabled]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- typing replaces the picked option, so it stops that option's auto-advance timer
  useEffect(() => {
    if (progress.customAnswer.length === 0 || autoAdvanceTimerRef.current === null) return;
    window.clearTimeout(autoAdvanceTimerRef.current);
    autoAdvanceTimerRef.current = null;
  }, [progress.customAnswer]);

  // The panel's own window: a thread pop-out has its own keys and focus.
  const ownerDocument = useOwnerWindow().document;

  const handleOptionSelection = (questionId: string, optionValue: string) => {
    if (disabled || isResponding) return;
    setOtherSelectedQuestionId(null);
    if (activeQuestion?.multiSelect) {
      onToggleOption(questionId, optionValue);
      return;
    }
    if (!onToggleOption(questionId, optionValue)) return;
    setOptimisticSingleSelect({ questionId, optionValue });
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      const hadFocus = optionsRef.current?.contains(ownerDocument.activeElement) ?? false;
      flushSync(advance);
      // The next question's options replace the focused one, so focus would fall to <body>.
      const options = optionsRef.current;
      if (!hadFocus || !options || options.contains(ownerDocument.activeElement)) return;
      (
        options.querySelector<HTMLElement>('[aria-pressed="true"]') ??
        options.querySelector<HTMLElement>("button")
      )?.focus();
    }, 200);
  };

  const selectOptionFromShortcut = useEffectEvent(handleOptionSelection);
  const selectOtherFromShortcut = useEffectEvent(() => {
    if (disabled || isResponding || !activeQuestion) return;
    setOtherSelectedQuestionId(activeQuestion.id);
    onFocusCustomAnswer?.();
  });
  const handleSkip = () => {
    if (disabled || isResponding || !activeQuestion) return;
    if (prompt.dismissible && prompt.questions.length === 1) {
      onDismiss(prompt.requestId);
    } else if (activeQuestion.allowCustomAnswer !== false && onSkipQuestion) {
      onSkipQuestion(activeQuestion.id);
    } else if (prompt.dismissible) {
      onDismiss(prompt.requestId);
    }
  };
  const skipFromShortcut = useEffectEvent(handleSkip);
  const stepQuestionFromShortcut = useEffectEvent((delta: 1 | -1) => {
    if (disabled || isResponding) return;
    onStepQuestion?.(delta);
  });
  const backgroundThread = use(BackgroundThreadContext);
  const showOtherOption =
    activeQuestion !== null &&
    activeQuestion.allowCustomAnswer !== false &&
    onFocusCustomAnswer !== undefined &&
    !activeQuestion.options.some((option) => {
      const normalized = option.label.trim().toLowerCase();
      return normalized === "other" || normalized === "type your own answer";
    });
  const totalSelectableOptions = activeQuestion
    ? activeQuestion.options.length + (showOtherOption ? 1 : 0)
    : 0;
  const activeHighlightedIndex =
    activeQuestion === null || totalSelectableOptions === 0
      ? -1
      : customAnswerActive && showOtherOption
        ? activeQuestion.options.length
        : highlighted?.questionId === activeQuestion.id
          ? Math.max(0, Math.min(highlighted.index, totalSelectableOptions - 1))
          : 0;
  const shortcutOptionCount =
    activeQuestion && !responseDisabled && !isCollapsed && !backgroundThread
      ? Math.min(totalSelectableOptions, 9)
      : 0;
  const canKeyboardNavigate =
    activeQuestion !== null &&
    !responseDisabled &&
    !isCollapsed &&
    !backgroundThread &&
    totalSelectableOptions > 0;
  const customAnswerEmpty = progress.customAnswer.length === 0;
  const canSkip =
    !responseDisabled &&
    activeQuestion !== null &&
    (prompt.dismissible ||
      (activeQuestion.allowCustomAnswer !== false && onSkipQuestion !== undefined));
  const answerBoxFocused = useSyncExternalStore(
    (onChange) => subscribeToDocumentFocus(ownerDocument, onChange),
    () => isComposerEditorElement(ownerDocument.activeElement),
  );
  const shortcutBadgePrefix =
    shortcutOptionCount > 0 && answerBoxFocused && customAnswerActive
      ? isMacPlatform(navigator.platform)
        ? "⌥"
        : "Alt+"
      : "";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a document keydown listener for digit shortcuts and OpenCode-style arrow/enter/esc navigation while a question is answerable
  useEffect(() => {
    if (!activeQuestion || !canKeyboardNavigate) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target;
      if (isInSideChatPane(target)) return;
      if (
        target instanceof HTMLElement &&
        target.closest(
          '[role="dialog"], [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]',
        )
      ) {
        return;
      }
      const inComposerEditor = isComposerEditorElement(target);
      const canUseNavKeys =
        (!inComposerEditor && !isEditableFocused(target)) ||
        (inComposerEditor && customAnswerEmpty);

      if (canUseNavKeys && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === "ArrowDown" ? 1 : -1;
          setHighlighted((current) => {
            const base =
              current?.questionId === activeQuestion.id ? current.index : activeHighlightedIndex;
            const next = (base + delta + totalSelectableOptions) % totalSelectableOptions;
            return { questionId: activeQuestion.id, index: next };
          });
          return;
        }
        if (event.key === "Enter" && activeHighlightedIndex >= 0) {
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          if (showOtherOption && activeHighlightedIndex === activeQuestion.options.length) {
            selectOtherFromShortcut();
            return;
          }
          const option = activeQuestion.options[activeHighlightedIndex];
          if (option) {
            selectOptionFromShortcut(activeQuestion.id, option.value ?? option.label);
          }
          return;
        }
        if (event.key === "Escape" && canSkip) {
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          skipFromShortcut();
          return;
        }
      }

      if (
        canUseNavKeys &&
        event.key === "Tab" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        prompt.questions.length > 1 &&
        onStepQuestion !== undefined
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        stepQuestionFromShortcut(event.shiftKey ? -1 : 1);
        return;
      }

      if (shortcutOptionCount === 0) return;
      // Before Other is selected (with an empty answer box), bare digits select options directly.
      // Once typing in Other, require Alt/Option+digit so digits type into the answer.
      let digit: number;
      if (inComposerEditor && customAnswerActive) {
        digit = answerBoxShortcutDigit(event);
      } else {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (!inComposerEditor && isEditableFocused(target)) return;
        digit = Number.parseInt(event.key, 10);
      }
      if (Number.isNaN(digit) || digit < 1 || digit > 9) return;
      const optionIndex = digit - 1;
      if (showOtherOption && optionIndex === activeQuestion.options.length) {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        setHighlighted({ questionId: activeQuestion.id, index: optionIndex });
        selectOtherFromShortcut();
        return;
      }
      if (optionIndex >= activeQuestion.options.length) return;
      const option = activeQuestion.options[optionIndex];
      if (!option) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      setHighlighted({ questionId: activeQuestion.id, index: optionIndex });
      selectOptionFromShortcut(activeQuestion.id, option.value ?? option.label);
    };
    ownerDocument.addEventListener("keydown", handler, true);
    return () => ownerDocument.removeEventListener("keydown", handler, true);
  }, [
    activeQuestion,
    activeHighlightedIndex,
    canKeyboardNavigate,
    canSkip,
    customAnswerActive,
    customAnswerEmpty,
    onStepQuestion,
    prompt.questions.length,
    shortcutOptionCount,
    showOtherOption,
    totalSelectableOptions,
    ownerDocument,
  ]);

  if (!activeQuestion) {
    return null;
  }

  const promptDirection = markdownFieldsDirection(
    prompt.questions.flatMap((question) => [
      question.header,
      question.question,
      ...question.options.flatMap((option) => [option.label, option.description ?? ""]),
    ]),
  );
  const questionTextAlign = promptDirection === "rtl" ? "text-right" : "text-left";

  return (
    <Collapsible
      dir={promptDirection}
      open={!isCollapsed}
      data-pending-user-input-options={shortcutOptionCount > 0 ? shortcutOptionCount : undefined}
      onOpenChange={(open) => {
        setCollapsedQuestionId(open ? null : activeQuestion.id);
      }}
    >
      <CollapsibleTrigger
        render={<ComposerBanner.Row render={<button type="button" />} />}
        title={
          isCollapsed
            ? gt`Show the question and its options`
            : gt`Hide the question and its options`
        }
        data-pending-user-input-toggle={isCollapsed ? "collapsed" : "expanded"}
        className="px-4 py-1.5"
      >
        <ComposerBanner.Content>
          <span
            className={cn(
              "min-w-0 text-muted-foreground",
              isCollapsed ? "max-w-1/2 truncate" : "wrap-anywhere",
            )}
            dir={textDirection(activeQuestion.header)}
          >
            {activeQuestion.header}
          </span>
          {isCollapsed ? (
            <>
              <ComposerBanner.Separator />
              <span
                className={cn("min-w-0 flex-1 truncate text-secondary-label", questionTextAlign)}
                dir={markdownProseDirection(activeQuestion.question)}
              >
                {activeQuestion.question}
              </span>
            </>
          ) : null}
        </ComposerBanner.Content>
        <ComposerBanner.Actions className="gap-0">
          {canSkip ? (
            <span
              role="button"
              tabIndex={0}
              data-pending-user-input-skip=""
              aria-label={gt`Skip question`}
              className="me-1 inline-flex h-5 cursor-pointer items-center rounded px-1.5 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/40 focus-visible:outline-none"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                handleSkip();
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                handleSkip();
              }}
            >
              {gt`Skip`}
            </span>
          ) : null}
          {prompt.questions.length > 1 ? (
            <ComposerBanner.Count>
              {questionIndex + 1}/{prompt.questions.length}
            </ComposerBanner.Count>
          ) : null}
          <ComposerBanner.ToggleIcon expanded={!isCollapsed} />
          {prompt.dismissible ? (
            <ComposerBanner.Dismiss
              render={<span role="button" tabIndex={0} />}
              aria-label={gt`Dismiss question without answering`}
              title={gt`Dismiss question without answering`}
              disabled={isResponding}
              data-pending-user-input-dismiss
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onDismiss(prompt.requestId);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                onDismiss(prompt.requestId);
              }}
            />
          ) : null}
        </ComposerBanner.Actions>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        {/* A new question starts at the top, not at the previous question's scroll offset. */}
        <ComposerBanner.ScrollGroup key={activeQuestion.id}>
          {/* The options get their room first. A longer question shrinks to this height, at most half of the group, and scrolls; `basis-[content]` keeps a shorter one at its own. */}
          <div className="flex h-[min(5rem,20dvh)] shrink-999 basis-[content] flex-col">
            <ComposerBanner.Scroll className="flex flex-col">
              <ComposerBanner.Body
                id={questionTextId}
                className="ps-6 pe-4 wrap-anywhere sm:ps-5.5"
              >
                <ChatMarkdown
                  text={activeQuestion.question}
                  cwd={cwd}
                  threadRef={threadRef}
                  lineBreaks
                  className={cn("pt-0.5 text-foreground/85", questionTextAlign)}
                />
              </ComposerBanner.Body>
            </ComposerBanner.Scroll>
          </div>
          <ComposerBanner.Scroll className="flex flex-col">
            <ComposerBanner.Body className="ps-6 pe-4 pb-1 wrap-anywhere sm:ps-5.5">
              {/* Rows span the header row's width so the radios align with the question text and the shortcut column sits under the dismiss button. */}
              <div
                ref={optionsRef}
                role="group"
                aria-labelledby={questionTextId}
                className="-ms-2 mt-1.5 sm:-ms-1.5"
              >
                {activeQuestion.options.map((option, index) => {
                  const optionValue = option.value ?? option.label;
                  const isOptimisticallySelected =
                    optimisticSingleSelect?.questionId === activeQuestion.id &&
                    optimisticSingleSelect.optionValue === optionValue;
                  const isSelected =
                    isOptimisticallySelected || draftSelectedOptions?.[index] === true;
                  const isHighlighted = activeHighlightedIndex === index;
                  const className = cn(
                    questionTextAlign,
                    "group flex w-full items-start gap-2.5 rounded-md bg-transparent py-1.5 ps-2 sm:ps-1.5 outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25",
                    isSelected
                      ? "text-foreground"
                      : isHighlighted
                        ? "bg-muted/35 text-primary"
                        : "text-foreground/70 hover:bg-muted/30",
                    (disabled || isResponding) && "opacity-50 cursor-not-allowed",
                    !disabled && !isResponding && "cursor-pointer",
                  );
                  // The h-5 slots match the label's line box, so the indicator and shortcut stay on its first line.
                  const content = (
                    <>
                      <span className="pointer-events-none flex h-5 shrink-0 items-center">
                        {activeQuestion.multiSelect ? (
                          <CheckboxMark checked={isSelected} />
                        ) : (
                          <OptionRadio checked={isSelected} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <span className="text-sm font-medium" dir={textDirection(option.label)}>
                          {option.label}
                        </span>
                        {option.description && option.description !== option.label ? (
                          <span
                            className="text-secondary-label text-2xs"
                            dir={textDirection(option.description)}
                          >
                            {option.description}
                          </span>
                        ) : null}
                      </div>
                      {/* Not `shortcutOptionCount`: it also drops to 0 while responding or under Settings, which would rewrap the rows. */}
                      {index < 9 && !embedded ? (
                        <span className="flex h-5 min-w-7 shrink-0 items-center justify-end sm:min-w-6">
                          <Kbd>{`${shortcutBadgePrefix}${index + 1}`}</Kbd>
                        </span>
                      ) : null}
                    </>
                  );
                  // The preview sits outside the button: it can hold links, and a click on a single-select option advances.
                  return (
                    <div key={`${activeQuestion.id}:${optionValue}`}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        disabled={disabled || isResponding}
                        onMouseEnter={() =>
                          setHighlighted({ questionId: activeQuestion.id, index })
                        }
                        onClick={() => {
                          setHighlighted({ questionId: activeQuestion.id, index });
                          handleOptionSelection(activeQuestion.id, optionValue);
                        }}
                        className={className}
                      >
                        {content}
                      </button>
                      {option.preview ? (
                        <ChatMarkdown
                          text={option.preview}
                          cwd={cwd}
                          threadRef={threadRef}
                          lineBreaks
                          className="ps-9 pe-2 pb-1.5 text-xs text-foreground/70 sm:ps-8"
                        />
                      ) : null}
                    </div>
                  );
                })}
                {showOtherOption ? (
                  <div>
                    <button
                      type="button"
                      data-pending-user-input-other=""
                      aria-pressed={customAnswerActive}
                      disabled={disabled || isResponding}
                      onMouseEnter={() =>
                        setHighlighted({
                          questionId: activeQuestion.id,
                          index: activeQuestion.options.length,
                        })
                      }
                      onClick={() => {
                        if (disabled || isResponding) return;
                        setHighlighted({
                          questionId: activeQuestion.id,
                          index: activeQuestion.options.length,
                        });
                        setOtherSelectedQuestionId(activeQuestion.id);
                        onFocusCustomAnswer?.();
                      }}
                      className={cn(
                        questionTextAlign,
                        "group flex w-full items-start gap-2.5 rounded-md bg-transparent py-1.5 ps-2 sm:ps-1.5 outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25",
                        customAnswerActive
                          ? "text-foreground"
                          : activeHighlightedIndex === activeQuestion.options.length
                            ? "bg-muted/35 text-primary"
                            : "text-foreground/70 hover:bg-muted/30",
                        (disabled || isResponding) && "opacity-50 cursor-not-allowed",
                        !disabled && !isResponding && "cursor-pointer",
                      )}
                    >
                      <span className="pointer-events-none flex h-5 shrink-0 items-center">
                        {activeQuestion.multiSelect ? (
                          <CheckboxMark checked={customAnswerActive} />
                        ) : (
                          <OptionRadio checked={customAnswerActive} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <span className="text-sm font-medium">{gt`Other`}</span>
                      </div>
                      {activeQuestion.options.length < 9 && !embedded ? (
                        <span className="flex h-5 min-w-7 shrink-0 items-center justify-end sm:min-w-6">
                          <Kbd>{`${shortcutBadgePrefix}${activeQuestion.options.length + 1}`}</Kbd>
                        </span>
                      ) : null}
                    </button>
                  </div>
                ) : null}
              </div>
              {!embedded && canKeyboardNavigate ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground select-none">
                  <span className="inline-flex items-center gap-1">
                    <span className="font-mono text-foreground/80">↑↓</span>
                    <span>{gt`select`}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="font-mono text-foreground/80">enter</span>
                    <span>{gt`submit`}</span>
                  </span>
                  {prompt.questions.length > 1 && onStepQuestion !== undefined ? (
                    <span className="inline-flex items-center gap-1">
                      <span className="font-mono text-foreground/80">tab</span>
                      <span>{gt`next`}</span>
                    </span>
                  ) : null}
                  {canSkip ? (
                    <span className="inline-flex items-center gap-1">
                      <span className="font-mono text-foreground/80">esc</span>
                      <span>{gt`dismiss`}</span>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </ComposerBanner.Body>
          </ComposerBanner.Scroll>
        </ComposerBanner.ScrollGroup>
      </CollapsiblePanel>
    </Collapsible>
  );
});

// Drawn with ui/radio-group's look instead of using its Radio: Radio only checks inside a
// RadioGroup, whose arrow keys select options and would trip the single-select auto-advance.
function OptionRadio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-foreground/55 bg-background not-dark:bg-clip-padding sm:size-4 dark:bg-input/32",
        checked ? "shadow-none" : "shadow-xs/5",
      )}
    >
      {checked ? (
        <span className="-inset-px absolute flex items-center justify-center rounded-full bg-primary before:size-2 before:rounded-full before:bg-primary-foreground sm:before:size-1.5 forced-colors:bg-[Highlight]" />
      ) : null}
    </span>
  );
}

function isComposerEditorElement(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !isInSideChatPane(target) &&
    target.closest('[data-testid="composer-editor"]') !== null
  );
}

function subscribeToDocumentFocus(doc: Document, onChange: () => void) {
  doc.addEventListener("focusin", onChange);
  doc.addEventListener("focusout", onChange);
  return () => {
    doc.removeEventListener("focusin", onChange);
    doc.removeEventListener("focusout", onChange);
  };
}

// Option+digit, plus Control+digit on macOS; the digit comes from event.code. Numpad is excluded
// (Alt+numpad enters character codes on Windows). On macOS, Option+digit that types printable
// ASCII (UK `#`, German `[`) keeps typing; AZERTY Alt+Digit1 reports `&` off macOS and still picks.
function answerBoxShortcutDigit(event: globalThis.KeyboardEvent): number {
  if (event.metaKey || event.shiftKey) return Number.NaN;
  const isMac = isMacPlatform(navigator.platform);
  const optionDigit = event.altKey && !event.ctrlKey;
  const controlDigit = event.ctrlKey && !event.altKey && isMac;
  if (!optionDigit && !controlDigit) return Number.NaN;
  if (optionDigit && isMac && /^[!-/:-~]$/.test(event.key)) return Number.NaN;
  const match = /^Digit([1-9])$/.exec(event.code);
  return match ? Number(match[1]) : Number.NaN;
}
