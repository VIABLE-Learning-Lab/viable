// What the docs show of the policy check is what its kept replies and judgments give: the figures, and the report's numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const run = (file, ...args) => execFileSync(process.execPath, [fileURLToPath(new URL(file, import.meta.url)), ...args], { encoding: 'utf8', maxBuffer: 64e6 });

test('the figures are what the kept runs give', () => {
  assert.match(run('../scripts/build-evidence-figures.mjs', '--check'), /^Up to date/);
});

test('the report holds the share each tutor of experiment 2 did as required, for both reply models', () => {
  const report = JSON.parse(run('../evals/policy-fidelity/run.mjs', 'report', '--set', fileURLToPath(new URL('../evals/policy-fidelity/conversations-2.json', import.meta.url)), '--split', 'held_out', '--json', '--out', fileURLToPath(new URL('../evals/policy-fidelity/runs-2/', import.meta.url))).trim().split('\n').pop());
  const page = readFileSync(new URL('../evals/policy-fidelity/README.md', import.meta.url), 'utf8');
  assert.equal(report.unjudged, 0);
  for (const [model, { by }] of Object.entries(report.models)) for (const [tutor, value] of Object.entries(by)) {
    for (const shown of [`${(100 * value.exact).toFixed(1)}%`, `${(100 * value.by_act.example.exact).toFixed(1)}%`]) assert.ok(page.includes(shown), `${model}, ${tutor}: ${shown} isn't in the report`);
  }
});

test('the report holds the share each tutor of experiment 1 did as required, for every model', () => {
  const report = JSON.parse(run('../evals/policy-fidelity/run.mjs', 'report', '--split', 'held_out', '--json').trim().split('\n').pop());
  const page = readFileSync(new URL('../evals/policy-fidelity/README.md', import.meta.url), 'utf8');
  assert.equal(report.unjudged, 0);
  for (const [model, { by }] of Object.entries(report.models)) for (const [tutor, value] of Object.entries(by)) {
    const shown = `${(100 * value.exact).toFixed(1)}%`;
    assert.ok(page.includes(shown), `${model}, ${tutor}: ${shown} isn't in the report`);
  }
});

test('the report on help and holding shows each table as the kept conversations give it', () => {
  const page = readFileSync(new URL('../evals/help-and-hold/README.md', import.meta.url), 'utf8');
  for (const line of run('../evals/help-and-hold/report.mjs').split('\n').filter((line) => /^(\||- )/.test(line))) assert.ok(page.includes(line.replace(/^- /, '')), `this line isn't in the report: ${line}`);
});
