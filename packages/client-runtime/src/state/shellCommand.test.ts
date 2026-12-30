import { describe, expect, it } from "vite-plus/test";
import {
  buildShellCommandInput,
  cleanTerminalCommandOutput,
  createShellCommandOutputCollector,
  detectShellKind,
  extractShellCodeBlockCommands,
  formatShellComposerInsertion,
  formatShellCommandAgentMessage,
  nextTypedShellModeState,
  truncateShellCommandOutput,
} from "./shellCommand.ts";

describe("detectShellKind", () => {
  it("detects fish, powershell, and posix shells", () => {
    expect(detectShellKind("linux", "zsh")).toBe("posix");
    expect(detectShellKind("darwin", "fish")).toBe("fish");
    expect(detectShellKind("windows", "pwsh")).toBe("powershell");
    expect(detectShellKind("windows", "bash")).toBe("posix");
    expect(detectShellKind("windows", null)).toBe("powershell");
  });
});

describe("buildShellCommandInput", () => {
  it("wraps single-line and multiline posix commands without echoing raw ESC markers", () => {
    const single = buildShellCommandInput({
      command: "echo 'hi' # comment",
      token: "tok1",
      shellKind: "posix",
    });
    expect(single).not.toContain("\u001b]777;t3s;tok1\u0007");
    expect(single).toContain("eval 'echo '\\''hi'\\'' # comment'");
    expect(single.endsWith("\r")).toBe(true);

    const multi = buildShellCommandInput({
      command: "echo one\necho two",
      token: "tok2",
      shellKind: "posix",
    });
    expect(multi).not.toContain("\n");
    expect(multi).toContain("printf '%s\\n%s' 'echo one' 'echo two'");
  });

  it("wraps fish and powershell commands", () => {
    const fish = buildShellCommandInput({
      command: "echo 'a'",
      token: "tok3",
      shellKind: "fish",
    });
    expect(fish).toContain("set __t3_ec $status");
    expect(fish).not.toContain("\u001b");

    const ps = buildShellCommandInput({
      command: "Get-ChildItem",
      token: "tok4",
      shellKind: "powershell",
    });
    expect(ps).toContain("Invoke-Expression 'Get-ChildItem'");
    expect(ps).not.toContain("\u001b");
  });
});

describe("createShellCommandOutputCollector", () => {
  it("ignores echoed input and extracts output split across arbitrary chunks", () => {
    const collector = createShellCommandOutputCollector("abc123");
    const echoed = buildShellCommandInput({
      command: "ls",
      token: "abc123",
      shellKind: "posix",
    });
    expect(collector.push(`user@host$ ${echoed}\n`)).toEqual({ status: "waiting" });

    // Split the start marker across two chunks.
    expect(collector.push("\u001b]777;t3s;ab")).toEqual({ status: "waiting" });
    expect(collector.push("c123\u0007file1.ts\r\n")).toEqual({ status: "running" });

    // Split the end marker across two chunks.
    expect(collector.push("file2.ts\r\n\u001b]777;t3e;abc")).toEqual({ status: "running" });
    expect(collector.push("123;0\u0007user@host$ ")).toEqual({
      status: "completed",
      rawOutput: "file1.ts\r\nfile2.ts\r\n",
      exitCode: 0,
    });
  });

  it("captures non-zero exit codes", () => {
    const collector = createShellCommandOutputCollector("err9");
    expect(
      collector.push("\u001b]777;t3s;err9\u0007boom\r\n\u001b]777;t3e;err9;127\u0007"),
    ).toEqual({
      status: "completed",
      rawOutput: "boom\r\n",
      exitCode: 127,
    });
  });
});

describe("cleanTerminalCommandOutput", () => {
  it("strips ANSI escape sequences and resolves carriage-return overwrites", () => {
    const raw =
      "\u001b[32mPASS\u001b[0m src/a.test.ts\r\n" +
      "Downloading 10%\rDownloading 100%\r\n" +
      "\u001b]0;title\u0007Done\r\n";
    expect(cleanTerminalCommandOutput(raw)).toBe("PASS src/a.test.ts\nDownloading 100%\nDone");
  });
});

describe("truncateShellCommandOutput", () => {
  it("truncates oversized output keeping head and tail", () => {
    const input = `${"A".repeat(200)}${"B".repeat(200)}`;
    const result = truncateShellCommandOutput(input, 100);
    expect(result.truncated).toBe(true);
    expect(result.text.startsWith("A".repeat(40))).toBe(true);
    expect(result.text.endsWith("B".repeat(60))).toBe(true);
    expect(result.text).toContain("truncated 300 characters");
  });
});

describe("formatShellCommandAgentMessage", () => {
  it("formats output with safe dynamic code fences", () => {
    const formatted = formatShellCommandAgentMessage({
      command: "cat README.md",
      output: "```ts\nconst x = 1;\n```\n",
      exitCode: 0,
    });
    expect(formatted).toContain("Ran `!cat README.md` (exit code 0):");
    expect(formatted).toContain("````\n```ts\nconst x = 1;\n```\n````");
  });

  it("formats empty output and exited shell cleanly", () => {
    expect(formatShellCommandAgentMessage({ command: "cd src", output: "", exitCode: 0 })).toBe(
      "Ran `!cd src` (exit code 0, no output).",
    );
    expect(
      formatShellCommandAgentMessage({
        command: "exit",
        output: "",
        exitCode: null,
        exited: true,
      }),
    ).toBe("Ran `!exit` (terminal exited before completing).");
  });
});

describe("nextTypedShellModeState", () => {
  it("arms when typing ! into an empty composer and stays armed across edits or pastes", () => {
    expect(
      nextTypedShellModeState({
        wasArmed: false,
        prevPrompt: "",
        nextPrompt: "!",
        isPaste: false,
      }),
    ).toBe(true);
    expect(
      nextTypedShellModeState({
        wasArmed: true,
        prevPrompt: "!",
        nextPrompt: "!git status",
        isPaste: true,
      }),
    ).toBe(true);
  });

  it("does not arm when pasting text starting with ! or prepending ! to existing text", () => {
    expect(
      nextTypedShellModeState({
        wasArmed: false,
        prevPrompt: "",
        nextPrompt: "!ls",
        isPaste: true,
      }),
    ).toBe(false);
    expect(
      nextTypedShellModeState({
        wasArmed: false,
        prevPrompt: "",
        nextPrompt: "!",
        isPaste: true,
      }),
    ).toBe(false);
    expect(
      nextTypedShellModeState({
        wasArmed: false,
        prevPrompt: "hello",
        nextPrompt: "!hello",
        isPaste: false,
      }),
    ).toBe(false);
  });

  it("disarms when the leading ! is removed", () => {
    expect(
      nextTypedShellModeState({
        wasArmed: true,
        prevPrompt: "!ls",
        nextPrompt: "ls",
        isPaste: false,
      }),
    ).toBe(false);
  });
});

describe("extractShellCodeBlockCommands", () => {
  it("extracts runnable lines while skipping blanks and comments", () => {
    expect(
      extractShellCodeBlockCommands(
        "# push and clean up\ngit push -u origin cli-ergonomics\n\ngit push origin --delete shell-command\n",
      ),
    ).toEqual(["git push -u origin cli-ergonomics", "git push origin --delete shell-command"]);
  });

  it("joins trailing backslash line continuations", () => {
    expect(extractShellCodeBlockCommands('git commit \\\n  -m "hello"\nls\n')).toEqual([
      'git commit -m "hello"',
      "ls",
    ]);
  });
});

describe("formatShellComposerInsertion", () => {
  it("prefixes a single leading ! without doubling", () => {
    expect(formatShellComposerInsertion("git status")).toBe("!git status");
    expect(formatShellComposerInsertion("!git status")).toBe("!git status");
    expect(formatShellComposerInsertion("   ")).toBe("");
  });
});
