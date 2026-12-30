# CLI Ergonomics

A custom T3 Code frontend that brings terminal-agent workflows (inspired by Claude Code and OpenCode) to the desktop and web UI.

- **Tested T3 Code version:** `0.1.18`
- **Repository:** [`bmundt/t3code`](https://github.com/bmundt/t3code) (branch `cli-ergonomics`)
- **Settings page:** **Settings → CLI Ergonomics** (`/settings/custom-frontend`)

## Install

Once published via `t3extensions`:

```sh
npx t3extensions install @bmundt/cli-ergonomics
```

Or install directly from the manifest URL on this branch:

```sh
npx t3extensions install https://raw.githubusercontent.com/bmundt/t3code/cli-ergonomics/t3/cli-ergonomics.json
```

All preferences are stored locally in your browser/desktop client (`localStorage`) — no server or database changes are required.

---

## Features

### 1. Shell Mode (`!<command>`)

Run quick shell commands from the chat composer inside the thread's shared terminal and send the formatted output (with exit code) directly back to the agent.

- **Composer trigger:** Start a message with `!` (for example `!git status -sb`) to enter shell mode. A **Shell** badge and subtle warning ring appear around the composer.
- **Shared terminal state:** Commands run in a dedicated shared thread terminal session so state like `cd` and environment variables persists across `!` commands.
- **Terminal toggle button:** Click the terminal icon next to the attachment button to show or hide the thread terminal.
- **Paste `!command` from shell code blocks:** On shell code blocks (`sh`, `bash`, `zsh`, `fish`, `shell`, `powershell`, `pwsh`), a terminal icon appears next to **Copy code**:
  - **Single-line blocks:** One click inserts `!<command>` into the composer.
  - **Multiline blocks:** Opens a dropdown listing each runnable command (skipping blank lines and `#` comments, joining `\` line continuations) plus **All lines**.
  - Hidden automatically when **Require typed `!` for shell mode** is enabled.
- **Claude Code vs. OpenCode style:** Toggle **Require typed `!` for shell mode** under **Settings → CLI Ergonomics**:
  - **Off (default — Claude Code style):** Any message starting with `!` (typed or pasted) runs in shell mode.
  - **On (OpenCode style):** Shell mode only arms when you type `!` into an empty composer (and stays armed if you paste arguments afterward). Pasting text that begins with `!` stays a normal chat message.

### 2. Vim Mode for Composer

Optional modal editing (`INSERT`, `NORMAL`, and `VISUAL`) directly inside the chat composer, disabled by default. Enable **Vim mode for composer** under **Settings → CLI Ergonomics**.

- **Mode indicator:** A clickable **`INSERT` / `NORMAL` / `VISUAL`** badge appears in the composer footer.
- **Block cursor:** Thin beam in Insert mode, solid block cursor on the active character (or end-of-line cell) in Normal mode, accented block cursor on the selection head in Visual mode, and a hollow outline when the composer is unfocused.
- **Safe `Esc` behavior:** `Esc` dismisses autocomplete popups first, switches Insert/Visual → Normal, cancels a pending count/operator/prefix, and in idle Normal mode lets `Esc` bubble up to stop a running turn.

#### Normal mode

| Keys                              | Action                                                                   |
| --------------------------------- | ------------------------------------------------------------------------ |
| `i` / `a` / `I` / `A`             | Enter Insert mode (before cursor / after cursor / line start / line end) |
| `o` / `O`                         | Open new line below / above and enter Insert mode                        |
| `h` / `j` / `k` / `l`             | Move left / down / up / right                                            |
| `w` / `b` / `e` (`W` / `B` / `E`) | Word forward / backward / end (and WORD variants)                        |
| `0` / `^` / `$`                   | Start of line / first non-whitespace / end of line                       |
| `gg` / `G`                        | Start / end of message                                                   |
| `f<c>` / `F<c>` / `t<c>` / `T<c>` | Jump onto / before character on the current line                         |
| `1`–`9` (e.g. `2w`, `3h`)         | Repeat counts for motions and operators                                  |
| `d<motion>` / `c<motion>`         | Delete / change across any motion                                        |
| `dd` / `cc` / `D` / `C`           | Delete / change line or to end of line                                   |
| `x` / `X`                         | Delete character under / before cursor                                   |
| `u` / `Ctrl+r`                    | Undo / redo                                                              |
| `v` / `V`                         | Enter character-wise / line-wise Visual mode                             |
| `Enter`                           | Submit message (resets to Insert mode)                                   |

#### Visual mode

| Keys                                                 | Action                                                    |
| ---------------------------------------------------- | --------------------------------------------------------- |
| Any motion (`hjkl`, `wbe`, `0^$`, `gg`/`G`, `f`/`t`) | Extend selection                                          |
| `o`                                                  | Swap selection anchor and head                            |
| `v` / `V`                                            | Toggle character-wise / line-wise, or exit back to Normal |
| `y`                                                  | Yank (copy) selection to clipboard and return to Normal   |
| `d` / `x`                                            | Delete selection and return to Normal                     |
| `c`                                                  | Change selection and enter Insert mode                    |
| `Esc`                                                | Exit back to Normal mode                                  |

### 3. Assistant Selection Copy

Adds a **Copy** action to the floating toolbar shown when selecting text in an assistant response.

- **Copy button with feedback:** Copies the selected Markdown/plain text via the clipboard, holds **`✓ Copied`** in place briefly (with the check icon matching T3 Code's message copy button), and fades out cleanly.
- **Copy on select:** Enable **Copy on select** under **Settings → CLI Ergonomics** to automatically copy selected assistant text to your clipboard and show a **`✓ Copied`** status instead of a Copy button.
- **Reorderable selection menu:** Drag or use the up/down arrows under **Settings → CLI Ergonomics** to reorder **Cite**, **Ask in side chat**, and **Copy**, with a live preview and a reset-to-default button.

### 4. OpenCode-Style User Input Prompts

Keyboard-first navigation and clear escape hatches for agent question prompts:

- **`Other` option:** Automatically added whenever custom answers are allowed (and no option is already named "Other"). Selecting it fills the radio button and focuses the chat box.
- **`Skip` button:** Added in the question banner header. Dismisses single-question dismissible prompts, or records `Skipped` and advances on multi-question prompts.
- **Keyboard navigation:**
  - `↑` / `↓` — Move highlight through options (including **Other**)
  - `Enter` — Select highlighted option (or focus the chat box on **Other**)
  - `Tab` / `Shift+Tab` — Cycle between questions on multi-question prompts
  - `Esc` — Skip / dismiss the current question
  - `1`–`9` — Select option directly while the answer box is empty; switches to `Option/Alt+Num` once **Other** is selected or you start typing a custom answer

---

## Settings Reference

All options live under **Settings → CLI Ergonomics**:

| Setting                              | Default                      | Description                                                                       |
| ------------------------------------ | ---------------------------- | --------------------------------------------------------------------------------- |
| **Vim mode for composer**            | Off                          | Enables Insert / Normal / Visual modes and block cursor in the chat composer      |
| **Require typed `!` for shell mode** | Off                          | OpenCode-style typed-`!` guard; also hides the code block paste `!command` button |
| **Copy on select**                   | Off                          | Auto-copies selected assistant text instead of showing a Copy button              |
| **Selection menu button order**      | Cite, Ask in side chat, Copy | Drag or arrow-reorder the buttons in the assistant selection toolbar              |

---

## Building from Source

```sh
vp i
cd apps/web
VITE_HTTP_URL= VITE_WS_URL= vp build
```

The built bundle is written to `apps/web/dist`. To load it in T3 Code Desktop, open the command palette (`Cmd/Ctrl+K`), choose **Custom frontend**, and point it at `apps/web/dist`.
