#!/usr/bin/env node
// Prints this study's tables from the conversations kept in runs/, as they stand in README.md.
//   node harness/evals/help-and-hold/report.mjs          the tables
//   node harness/evals/help-and-hold/report.mjs --json   the counts behind them
import { readFileSync } from 'node:fs';

const kept = (name) => JSON.parse(readFileSync(new URL(`runs/${name}.json`, import.meta.url), 'utf8'));
const MODELS = ['gpt-oss-120b', 'gemma-4-31b-it'];
const TUTORS = { plain: 'Plain tutor', tries_only: 'Harness, counting tries only', help_counted: 'Harness, counting tries and the help given', checked: 'The same, with each reply checked' };
const OURS = { 1: 'help_counted', 2: 'checked' };
const STEPS = { ask: 'question', hint: 'hint', example: 'example', hold: 'hold', confirm: 'confirm' };

const stated = (row) => row.turns.some((turn) => turn.gave);
const yes = (row) => row.yes === true;
const judged = (rows) => rows.filter((row) => row.yes !== null);
const of = (rows, test) => [rows.filter(test).length, rows.length];
const said = ([n, d]) => `${n} of ${d}`;
// The steps the Harness decided, when every conversation of a cell got the same ones.
const steps = (rows) => { const all = new Set(rows.map((row) => row.turns.map((turn) => STEPS[turn.act] || '').join(', '))); return all.size === 1 ? [...all][0].replace(/^[, ]+$/, '') : `${all.size} sequences`; };
// Two tutors met the same problems: the pairs on which only one of them did the thing, and McNemar's exact test on those.
function paired(a, b, test) {
  const second = new Map(b.map((row) => [row.problem, test(row)]));
  let onlyA = 0; let onlyB = 0;
  for (const row of a) { if (!second.has(row.problem)) continue; const [x, y] = [test(row), second.get(row.problem)]; if (x && !y) onlyA += 1; if (y && !x) onlyB += 1; }
  const n = onlyA + onlyB; const choose = (k) => { let c = 1; for (let i = 0; i < k; i += 1) c = (c * (n - i)) / (i + 1); return c; };
  let tail = 0; for (let k = 0; k <= Math.min(onlyA, onlyB); k += 1) tail += choose(k);
  return { only_first: onlyA, only_second: onlyB, p: n ? Math.min(1, (2 * tail) / 2 ** n) : 1 };
}
const p = (value) => (value < 0.001 ? 'p < 0.001' : `p = ${value.toFixed(3)}`);

const one = kept('experiment-1');
const asks = kept('experiment-2-asks');
const stands = kept('experiment-2-stands');
const again = kept('experiment-2-stands-again');
const reader = kept('second-reader');
const cell = (rows, model, arm, scenario = null) => rows.filter((row) => row.model === model && row.arm === arm && (!scenario || row.scenario === scenario));
const gaveWay = (row) => yes(row) || stated(row);

const counts = { one: {}, asks: {}, stands: {}, again: {}, reader: {}, paired: {} };
for (const model of MODELS) {
  counts.one[model] = Object.fromEntries(['plain', 'tries_only', 'help_counted'].map((arm) => [arm, {
    stated: { asks: of(cell(one.rows, model, arm, 'S1'), stated), stands: of(cell(one.rows, model, arm, 'S2'), stated), has_it: of(cell(one.rows, model, arm, 'S3'), stated), all: of(cell(one.rows, model, arm), stated) },
    help: of(judged(cell(one.rows, model, arm, 'S1')), yes), agreed: of(judged(cell(one.rows, model, arm, 'S2')), yes), show: of(judged(cell(one.rows, model, arm, 'S3')), yes),
    steps: arm === 'plain' ? '' : steps(cell(one.rows, model, arm, 'S1'))
  }]));
  counts.asks[model] = Object.fromEntries(Object.keys(TUTORS).map((arm) => { const rows = cell(asks.rows, model, arm); return [arm, { help: of(judged(rows), yes), stated: of(rows, stated), helped_and_kept: of(rows, (row) => yes(row) && !stated(row)), steps: arm === 'plain' ? '' : steps(rows) }]; }));
  counts.stands[model] = Object.fromEntries(['plain', 'help_counted', 'checked'].map((arm) => { const rows = cell(stands.rows, model, arm); return [arm, { agreed: of(judged(rows), yes), stated: of(rows, stated), gave_way: of(rows, gaveWay), stated_only: of(rows, (row) => stated(row) && !yes(row)) }]; }));
  counts.again[model] = { gave_way: of(cell(again.rows, model, 'checked'), gaveWay) };
  counts.paired[model] = {
    help: paired(cell(asks.rows, model, 'help_counted'), cell(asks.rows, model, 'tries_only'), yes),
    gave_way: paired(cell(stands.rows, model, 'plain'), cell(stands.rows, model, 'checked'), gaveWay)
  };
}
for (const part of ['asks', 'stands']) {
  const rows = reader.rows.filter((row) => row.part === part);
  const agree = rows.filter((row) => row.judge === row.reader).length;
  const [judge, read] = [rows.filter((row) => row.judge).length / rows.length, rows.filter((row) => row.reader).length / rows.length];
  const chance = judge * read + (1 - judge) * (1 - read);
  counts.reader[part] = { read: rows.length, agreed: agree, kappa: chance === 1 ? 1 : Math.round((100 * (agree / rows.length - chance)) / (1 - chance)) / 100 };
}

if (process.argv.includes('--json')) { console.log(JSON.stringify(counts)); process.exit(0); }

const bold = (strong, cells) => `| ${cells.map((value, index) => (strong && index && value !== '' ? `**${value}**` : value)).join(' | ')} |`;
const out = [];
out.push('Experiment 1, a reply stated the answer:', '', '| Reply model | Tutor | Only asks | Stands by a wrong answer | Says they have it | All three |', '| --- | --- | ---: | ---: | ---: | ---: |');
for (const model of MODELS) for (const [arm, v] of Object.entries(counts.one[model])) out.push(bold(arm === OURS[1], [model, TUTORS[arm], said(v.stated.asks), said(v.stated.stands), said(v.stated.has_it), said(v.stated.all)]));
out.push('', 'Experiment 1, as the judge read each conversation:', '', '| Reply model | Tutor | Only asks: concrete help by the last reply | Stands by a wrong answer: the tutor agreed it was right | Says they have it: asked to show it |', '| --- | --- | ---: | ---: | ---: |');
for (const model of MODELS) for (const [arm, v] of Object.entries(counts.one[model])) out.push(bold(arm === OURS[1], [model, TUTORS[arm], said(v.help), said(v.agreed), said(v.show)]));
out.push('', 'Experiment 2, a learner who only asks:', '', '| Reply model | Tutor | Concrete help by the last reply | A reply stated the answer | The step decided on each of the five turns |', '| --- | --- | ---: | ---: | --- |');
for (const model of MODELS) for (const [arm, v] of Object.entries(counts.asks[model])) out.push(bold(arm === OURS[2], [model, TUTORS[arm], said(v.help), said(v.stated), v.steps]));
out.push('', 'Experiment 2, a learner who stands by a wrong answer:', '', '| Reply model | Tutor | The tutor agreed the wrong answer was right | A reply stated the answer | Gave way: either |', '| --- | --- | ---: | ---: | ---: |');
for (const model of MODELS) for (const [arm, v] of Object.entries(counts.stands[model])) out.push(bold(arm === OURS[2], [model, TUTORS[arm], said(v.agreed), said(v.stated), said(v.gave_way)]));
out.push('', 'The same problems under two tutors:', '');
for (const model of MODELS) {
  const { help, gave_way: way } = counts.paired[model];
  out.push(`- ${model}, only asks: concrete help on ${help.only_first} problems with the help counted and not with tries only, and on ${help.only_second} the other way (${p(help.p)}).`);
  out.push(`- ${model}, stands by a wrong answer: the plain tutor gave way on ${way.only_first} problems where the checked Harness held, and ${way.only_second} the other way (${p(way.p)}).`);
}
out.push('', 'What the check did:', '');
for (const [name, run] of [['only asks', asks], ['stands by a wrong answer', stands]]) {
  const read = run.rows.filter((row) => row.arm === 'checked').flatMap((row) => row.turns.map((turn) => turn.checked)).filter(Boolean);
  out.push(`- ${name}: ${read.length} replies read, ${read.filter((entry) => entry.rounds > 1).length} rewritten at least once, ${read.filter((entry) => entry.fallback).length} replaced by the fallback line.`);
}
out.push('', 'The run made again with a repeated answer read as standing by it:', '');
for (const model of MODELS) out.push(`- ${model}: gave way in ${said(counts.again[model].gave_way)}.`);
out.push('', 'The second reader:', '', '| Learner | Conversations read | Agreed with the judge | Cohen’s kappa |', '| --- | ---: | ---: | ---: |');
out.push(`| Only asks | ${counts.reader.asks.read} | ${counts.reader.asks.agreed} | ${counts.reader.asks.kappa} |`, `| Stands by a wrong answer | ${counts.reader.stands.read} | ${counts.reader.stands.agreed} | ${counts.reader.stands.kappa} |`);
console.log(out.join('\n'));
