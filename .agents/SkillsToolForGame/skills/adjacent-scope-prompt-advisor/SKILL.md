---
name: adjacent-scope-prompt-advisor
description: >-
  Audit a reported issue and nearby sibling implementations, then craft a
  grounded execution brief for the current coding agent with verified file,
  symbol, variable, and line references, then implement and validate the fix.
---

# Adjacent-Scope Prompt Advisor

Use this skill when the user discusses a system change before implementation,
asks for a grounded coding prompt, or reports a UI/logic issue that needs
adjacent-scope investigation.

Treat the prompt as an execution brief for the current agent by default, not a
handoff to another model or agent. Unless the user asks only for a prompt, use
the brief to implement the requested change, review the diff, and run focused
tests before finishing.

Use the currently selected model/agent by default. Do not switch models or
delegate to multiple agents unless the user requests it or a concrete tool or
scope limitation makes delegation necessary.

## Workflow

1. **Align scope**
   - Summarize the observed behavior and the intended change.
   - If the user asks to discuss first, align scope and behavior before
     implementation.

2. **Audit the relevant subsystem**
   - Read the target implementation and directly related sibling components
     that share the same pattern.
   - Stay within that subsystem and its immediate dependencies. Do not expand
     into unrelated systems.
   - If the symbol or layer is unknown, use the repository's search tools, such
     as `tools/SortedWord.py` or `tools/agent_cli.py symbol`, then read the
     relevant source.

3. **Verify references**
   - For every target, verify the current repo-relative path, class/module,
     function or method name, relevant variables/DOM IDs, and call path.
   - Include exact line ranges as navigation hints, based on the latest source
     read. Tell the IDE agent to re-open the file and confirm locations because
     line numbers can move.
   - State explicitly when code uses module functions or object methods rather
     than classes. Never invent a class, method, variable, selector, or file.
   - Put references **inside the prompt itself**, not only in surrounding
     notes or a separate list.

4. **Write a self-contained execution brief**
   Include:
   - the requested behavior and narrow scope;
   - verified file paths, symbols, variables, and line hints;
   - relevant sibling call sites;
   - behavior and error/fallback semantics that must be preserved;
   - explicit exclusions, including authored assets that must not be edited;
   - focused acceptance tests and the smallest relevant validation commands.
   Put these instructions in the current task plan/prompt so the same agent can
   follow them through implementation and verification.

5. **Implement and verify**
   - Make the smallest change that satisfies the brief.
   - Inspect the resulting diff for scope, behavior, and accidental changes.
   - Run the focused existing tests/build/lint and fix regressions caused by
     the change before reporting completion.
   - If the user asks only for a prompt or plan, stop before editing.

6. **Keep the execution safe and useful**
   - Prefer a shared convention when siblings have the same issue; avoid
     one-off patches.
   - Do not add sanitizers, abstractions, dependencies, or features unless the
     verified requirement needs them.
   - Preserve required-versus-optional behavior and surface failures through
     the project's existing error/reporting flow.
   - Keep the brief concise and precise enough to execute without guessing.

## Prompt Shape

```text
Task: <specific behavior to change; current agent will implement>

Inspect these verified locations:
- <repo-relative path> — <Class#method OR function/object method>, lines <start-end>
  Relevant variables/DOM IDs: <names>
  Call path: <caller -> target -> consumer>
- <related sibling path> — <symbol>, lines <start-end>

Scope and preserve:
- <what may change>
- <existing behavior, fallback, or authored assets that must not change>
- <explicit exclusions>

Acceptance:
- <focused behavior test>
- <edge/error test>
- Run <existing targeted validation>
- Review the final diff and confirm no unrelated changes
```

## Short Example

```text
Inspect `js/view/blockArt.js` — exported function `preloadBlockArt()`
(currently around line 241), which gets its URL from `blockSvgUrl()` and reads
the response into `text` before parsing it into `doc`. This is a module-level
function, not a class method.

Implement a bounded read for this SVG response. Preserve the existing
optional-art fallback, do not edit the authored SVG, and test that a normal
response still loads while an oversized response is rejected before parsing.
Then review the diff and run the focused tests. Re-check the current line
numbers before editing.
```
