# CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

## 5. Before Committing

**Every change, however small: run `npm audit` before it's committed.**

- Run it in `gym-web/`. The repo root has no `package.json` or lockfile, so `npm audit` fails there.
- Do it after the change's own tests pass, and before handing the change over to be committed.
- Report what it finds. If `npm audit fix` can't fix an issue (its dry run changes nothing), say why and propose a fix.

## 6. Check the Styling

**Any change people can see: look at it rendered before handing it over. Passing tests are not looking.**

- "People can see" includes behaviour: when the keyboard comes up, focus, scrolling, jumps, motion. "Nothing looks different" is not a reason to skip this or §7.
- Urgency ("asap", "quick fix") is not a reason to skip this or §7 either.
- Phone bugs (keyboard, sheets, jumps) get tried in the iOS Simulator, not only reasoned about.

- Screenshot every state you added (opened, error, empty, signed in with Apple or Google) in dark mode, at desktop width and at 375px (a phone).
- Match the sections beside it: the same gaps, button sizes and alignment. A small edit inside a row gets a normal-size button, not the full-width button of a page's main form.
- Headless Chrome won't go narrower than 500px: for the phone shot, load the page inside a 375px-wide iframe.
- Delete any preview page you made for the screenshots.

## 7. Mock-up Before Committing

**Every change people can see gets a mock-up before it's committed.**

- Make it as a Design canvas artifact (claude.ai) and give the user the link.
- Show every state the change adds or alters (e.g. before and after a button is tapped), and make the buttons and toggles work in it, so the user can try the flow.
- Make visuals look better: a finished screen with realistic content, not a wireframe. Get there with the app's own components, colours and spacing; only the proposed change should look new.
- The user looks at it before the change is handed over to be committed.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
