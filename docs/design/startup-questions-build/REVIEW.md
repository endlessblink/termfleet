# Isolated startup component comparison

This is component evidence only. It does not establish integrated app behavior,
phone notification rendering, prompt delivery, or live operation. The notification
with Approve / Not now is not implemented by these components.

Generate with `node termcontrol/test/startup-questions-preview.mjs` from this worktree.
The optional first argument identifies the approved design directory. Both sides
use the installed local Rubik Hebrew and Latin files at weights 300, 400 and 500;
external browser requests are blocked. Sample counts are fixtures matching the
approved mockups, not observations from live data.

The reference crops contain the question-card portion of card A and the off/on
setting portion of setting B. The component renders the same fixture content.
Each reference PNG and corresponding component PNG is byte-identical after the
setting's missing 10 px trailing spacing was corrected. Exact hashes are in
`evidence.json`.

A disposable visual reviewer inspected all four comparison images, and then
reinspected the two setting comparisons after the spacing correction. Findings:
no visible differences in geometry, typography, colors, buttons or card interiors;
Hebrew and mixed provider names are readable; no clipping. The final comparison
hashes are:

- card-phone-comparison.png: d8354b22a54681930a44d3e398ca7b5fc262a64ff33e8086ce847b874d35a905
- card-desktop-comparison.png: 2db755a4f20e5b5b0071ea537d69b28b1d1ae9e84ad18a6eff766a0c1bc4f9d1
- setting-phone-comparison.png: bf365d03773b1be6765e0cbad7230daf86070d8a85cebe2f2642dc0609892b4b
- setting-desktop-comparison.png: 6210b8e7bbf538156a84fb3ca182d493c607c39b9a2d8c859b9c97f5d425430a

The separate headless interaction check is
`node --test termcontrol/test/startup-questions-ui.test.mjs`. It covers default off,
saved project scope preservation across disabling, explicit correction when the
current project differs, pending-action locking, failed saves/answers, deferred
questions, successful answers, safe text rendering, cleanup and overflow at
320 / 390 / 1440 px. A conditional scope-mismatch notice is exercised by that
test; it is not part of the static approved-state screenshots.
