import {
  DndContext,
  type DragEndEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER,
  isDefaultAssistantSelectionActionOrder,
  moveAssistantSelectionAction,
  type AssistantSelectionActionId,
} from "@t3tools/client-runtime/state/assistant-selection-actions";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  GripVerticalIcon,
  MessagesSquareIcon,
  QuoteIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import {
  useAssistantCopyOnSelect,
  useAssistantSelectionActionOrder,
} from "~/hooks/useAssistantSelectionActionOrder";
import { useComposerVimMode } from "~/hooks/useComposerVimMode";
import { useShellModeRequireTypedBang } from "~/hooks/useShellModePreference";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting, useSettingsSubsection } from "./settingsSearch";

export function CustomFrontendSettingsPanel() {
  const subsection = useSettingsSubsection();
  return (
    <SettingsPageContainer>
      <SettingsSection {...subsection("custom-frontend")}>
        <ComposerVimModeRow />
        <ShellModeRequireTypedBangRow />
        <AssistantCopyOnSelectRow />
        <SelectionMenuOrderRow />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function ComposerVimModeRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [vimMode, setVimMode] = useComposerVimMode();

  return (
    <SettingsRow
      {...searchableSetting("composer-vim-mode")}
      devicePreference
      description={gt`Use Vim Normal and Insert modes in the chat composer. Press Esc to enter Normal mode for home-row navigation (h/j/k/l, w/b/e, 0/^/$, gg/G, d/c/x/u), and i/a/I/A/o/O to return to Insert mode.`}
      control={
        <Switch
          checked={vimMode}
          onCheckedChange={(checked) => setVimMode(Boolean(checked))}
          aria-label={gt`Vim mode for composer`}
        />
      }
    />
  );
}

function AssistantCopyOnSelectRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [copyOnSelect, setCopyOnSelect] = useAssistantCopyOnSelect();

  return (
    <SettingsRow
      {...searchableSetting("assistant-copy-on-select")}
      devicePreference
      description={gt`Automatically copy selected text in assistant responses to your clipboard instead of showing a Copy button.`}
      control={
        <Switch
          checked={copyOnSelect}
          onCheckedChange={(checked) => setCopyOnSelect(Boolean(checked))}
          aria-label={gt`Copy on select`}
        />
      }
    />
  );
}

function ShellModeRequireTypedBangRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [requireTypedBang, setRequireTypedBang] = useShellModeRequireTypedBang();

  return (
    <SettingsRow
      {...searchableSetting("shell-mode-require-typed-bang")}
      devicePreference
      description={gt`Only enter shell mode when you type "!" into an empty composer, so pasting text that starts with "!" stays a normal message (OpenCode style).`}
      control={
        <Switch
          checked={requireTypedBang}
          onCheckedChange={(checked) => setRequireTypedBang(Boolean(checked))}
          aria-label={gt`Require typed ! for shell mode`}
        />
      }
    />
  );
}

const ACTION_ICONS: Readonly<
  Record<AssistantSelectionActionId, ComponentType<{ className?: string }>>
> = {
  cite: QuoteIcon,
  askInSideChat: MessagesSquareIcon,
  copy: CopyIcon,
};

function useSelectionActionLabel() {
  const gt = useGT();
  return (id: AssistantSelectionActionId): string => {
    switch (id) {
      case "cite":
        return gt({ context: "verb, button that quotes the selected text" })`Cite`;
      case "askInSideChat":
        return gt`Ask in side chat`;
      case "copy":
        return gt`Copy`;
    }
  };
}

function SelectionMenuOrderRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [order, setOrder] = useAssistantSelectionActionOrder();
  const labelFor = useSelectionActionLabel();
  const isDefault = isDefaultAssistantSelectionActionOrder(order);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const move = (id: AssistantSelectionActionId, steps: number) =>
    setOrder((current) => moveAssistantSelectionAction(current, id, steps));

  const handleDragEnd = (event: DragEndEvent) => {
    if (event.over === null || event.active.id === event.over.id) return;
    const activeId = String(event.active.id) as AssistantSelectionActionId;
    const overId = String(event.over.id) as AssistantSelectionActionId;
    const from = order.indexOf(activeId);
    const to = order.indexOf(overId);
    if (from !== -1 && to !== -1) move(activeId, to - from);
  };

  return (
    <SettingsRow
      {...searchableSetting("selection-menu-order")}
      devicePreference
      description={gt`Drag or use the arrows to reorder the buttons shown when selecting text in an assistant response.`}
      control={
        isDefault ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset selection menu button order`}
            onClick={() => setOrder(DEFAULT_ASSISTANT_SELECTION_ACTION_ORDER)}
          />
        )
      }
    >
      <div className="mt-2 flex flex-col gap-3">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToVerticalAxis, restrictToParentElement]}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={[...order]} strategy={verticalListSortingStrategy}>
            <ol
              aria-label={gt`Selection menu button order`}
              className="divide-y divide-border/60 rounded-lg border border-border/60"
            >
              {order.map((id, index) => (
                <SelectionActionOrderItem
                  key={id}
                  id={id}
                  label={labelFor(id)}
                  position={index + 1}
                  count={order.length}
                  onMove={(steps) => move(id, steps)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        <div
          aria-label={gt`Selection menu preview`}
          className="inline-flex w-fit flex-wrap items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-sm"
        >
          {order.map((id) => {
            const Icon = ACTION_ICONS[id];
            return (
              <span
                key={id}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-foreground/85"
              >
                <Icon className="size-3.5 shrink-0" />
                {labelFor(id)}
              </span>
            );
          })}
        </div>
      </div>
    </SettingsRow>
  );
}

function SelectionActionOrderItem(props: {
  readonly id: AssistantSelectionActionId;
  readonly label: string;
  readonly position: number;
  readonly count: number;
  readonly onMove: (steps: number) => void;
}) {
  const gt = useGT();
  const Icon = ACTION_ICONS[props.id];
  const { label } = props;
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.id });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "grid grid-cols-[1rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 py-1.5 ps-3 pe-1.5",
        isDragging && "relative z-10 rounded-lg bg-background shadow-md",
      )}
    >
      <span className="text-xs tabular-nums text-muted-foreground">{props.position}</span>
      <span className="flex min-w-0 items-center gap-2 text-sm leading-5">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{label}</span>
      </span>
      <span
        ref={setActivatorNodeRef}
        {...listeners}
        aria-hidden
        className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/70 hover:text-foreground active:cursor-grabbing"
      >
        <GripVerticalIcon className="size-3.5" />
      </span>
      <span className="flex items-center gap-0.5">
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          disabled={props.position === 1}
          aria-label={gt`Move ${{ name: label }} up`}
          onClick={() => props.onMove(-1)}
        >
          <ArrowUpIcon />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          disabled={props.position === props.count}
          aria-label={gt`Move ${{ name: label }} down`}
          onClick={() => props.onMove(1)}
        >
          <ArrowDownIcon />
        </Button>
      </span>
    </li>
  );
}
