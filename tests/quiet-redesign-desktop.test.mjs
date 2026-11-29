import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const stylesSrc = fs.readFileSync(
  new URL("../src/components/magicCanvasStyles.ts", import.meta.url),
  "utf8",
);
const globalCssSrc = fs.readFileSync(
  new URL("../src/styles/global.css", import.meta.url),
  "utf8",
);
const headerActionsSrc = fs.readFileSync(
  new URL("../src/components/CanvasNodeHeaderActions.tsx", import.meta.url),
  "utf8",
);

test("S2.45: map terminal cards use one quiet 38px identity row with hover-only actions", () => {
  const termHeader = stylesSrc.slice(
    stylesSrc.indexOf("terminalNodeHeader:"),
    stylesSrc.indexOf("agentNodeHeader:"),
  );
  assert.match(termHeader, /gridTemplateRows:\s*"38px auto"/);
  assert.match(termHeader, /minHeight:\s*66/);

  const agentHeader = stylesSrc.slice(
    stylesSrc.indexOf("agentNodeHeader:"),
    stylesSrc.indexOf("agentHeaderMetaRow:"),
  );
  assert.match(agentHeader, /gridTemplateRows:\s*"38px auto"/);
  assert.match(agentHeader, /minHeight:\s*66/);

  // Actions sit in column 2, invisible at rest and revealed on card hover/focus.
  assert.match(globalCssSrc, /\.map-card-actions\s*\{[\s\S]*?opacity:\s*0;/);
  assert.match(
    globalCssSrc,
    /section\[data-node-id\]:hover \.map-card-actions,[\s\S]*?\.map-card-actions:focus-within\s*\{[\s\S]*?opacity:\s*1;/,
  );
});

test("S2.49: map terminal card actions use icon-only controls with aria-labels", () => {
  assert.match(headerActionsSrc, /className="map-card-actions"/);
  // Core card actions expose accessible icon labels rather than verbose text buttons.
  assert.match(headerActionsSrc, /"Bind MASTER_PLAN task"/);
  assert.match(headerActionsSrc, /aria-label="Open full terminal"/);
  assert.match(headerActionsSrc, /aria-label="Copy last reply"/);
  assert.match(headerActionsSrc, /<ListTodo\s+size=\{13\}/);
  const actionsBlock = stylesSrc.slice(
    stylesSrc.indexOf("agentHeaderActions:"),
    stylesSrc.indexOf("nodeTitle:"),
  );
  assert.match(actionsBlock, /height:\s*26/);
  assert.match(actionsBlock, /flexWrap:\s*"nowrap"/);
});
