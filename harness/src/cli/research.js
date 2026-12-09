// viable-harness replay and export: a recorded conversation decided again under a policy, and records as rows for analysis.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { estimate } from '../learnerModel.js';
import { attemptRows, attemptsFrom, compareTurns, fidelity, forRelease, itemAnalysis, learningCurves, replay, toDataShop, toPyKT, turnRows } from '../research.js';
import { parseCsv } from '../resources/csv.js';
import { ACT_WORDS, whyAct } from '../policy.js';
import { openAICompatible } from '../models.js';
import { cardLines, reportCard } from '../reportCard.js';

export const RESEARCH_USAGE = `  viable-harness replay <conversation.json> --teaching teaching.json [--against other-teaching.json] [--item item.json]
                        [--section <id>] [--json]
  viable-harness export <record.json...> [--format rows|attempts|items|curves|estimates|datashop|pykt|fidelity|records] [--release-key-env <NAME>] [--out <file>]
  viable-harness report-card --endpoint <url> --endpoint-model <id> [--system "..."] [--teaching teaching.json]
                        [--limit 20] [--set <conversations.json>] [--json]`;

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) { throw new Error(`Couldn't read ${file} as JSON: ${error.message}`); }
};
const said = (turn) => (turn.act ? [ACT_WORDS[turn.act] || turn.act, whyAct(turn)].filter(Boolean).join(', ') : `no step decided (${turn.moment ?? 'nothing read'})`);
const csv = (rows) => { const keys = Object.keys(rows[0] ?? {}); const cell = (value) => (/[",\n]/.test(String(value ?? '')) ? `"${String(value).replace(/"/g, '""')}"` : String(value ?? '')); return `${[keys.join(','), ...rows.map((row) => keys.map((key) => cell(row[key])).join(','))].join('\n')}\n`; };

/** replay: what the Harness would have decided at each learner message of a conversation that already happened. No model is called. */
export async function replayCommand(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { teaching: { type: 'string' }, against: { type: 'string' }, item: { type: 'string' }, section: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help || !positionals[0] || !values.teaching) { console.log(`Usage:\n${RESEARCH_USAGE}`); if (!values.help) process.exitCode = 2; return; }
  const doc = readJson(positionals[0]);
  // A conversation as [{ role, content }], or a record kept with its text: each turn's message and reply in order.
  const messages = Array.isArray(doc) ? doc : Array.isArray(doc.messages) ? doc.messages : (doc.turns || []).flatMap((turn) => [{ role: 'user', content: turn.message ?? '' }, ...(turn.reply ? [{ role: 'assistant', content: turn.reply }] : [])]);
  const item = values.item ? readJson(values.item) : null;
  const first = await replay({ teaching: readJson(values.teaching), messages, item, section: values.section ?? null });
  const second = values.against ? await replay({ teaching: readJson(values.against), messages, item, section: values.section ?? null }) : null;
  const differ = second ? compareTurns(first, second) : [];
  if (values.json) return console.log(JSON.stringify(second ? { turns: first, against: second, differ } : { turns: first }, null, 2));
  for (const turn of first) console.log(`${String(turn.index).padStart(3)}  ${said(turn)}${turn.verdict ? ` [their answer: ${turn.verdict}]` : ''}${turn.flag ? ` [flag: ${turn.flag}]` : ''}${second && second[turn.index - 1].act !== turn.act ? `   | under ${values.against}: ${said(second[turn.index - 1])}` : ''}`);
  if (second) console.error(`${differ.length} of ${first.length} turns get a different step under ${values.against}.`);
}

/** export: records as one row per turn (CSV), as DataShop tutor transactions (tab-delimited), or as each condition's delivery. */
// One row for each learner and skill: counts, and the two estimates with their first-value parameters.
const estimateRows = (attempts) => Object.entries(estimate(attempts).skills).flatMap(([user, skills]) => Object.entries(skills).map(([skill, value]) => ({ user_id: user, skill_name: skill, ...value })));

export async function exportCommand(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { format: { type: 'string' }, out: { type: 'string' }, 'release-key-env': { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  const format = values.format ?? 'rows';
  if (values.help || !positionals.length || !['rows', 'attempts', 'items', 'curves', 'estimates', 'datashop', 'pykt', 'fidelity', 'records'].includes(format)) { console.log(`Usage:\n${RESEARCH_USAGE}`); if (!values.help) process.exitCode = 2; return; }
  // A .csv is someone else's table of attempts (ASSISTments' columns, or pyBKT's): it gives what is counted from attempts, and nothing else.
  const tables = positionals.filter((file) => /\.csv$/i.test(file));
  if (tables.length) {
    if (tables.length !== positionals.length || !['attempts', 'items', 'curves', 'estimates'].includes(format)) throw new Error('A .csv of attempts gives --format attempts, items, curves or estimates, and is read on its own.');
    const attempts = attemptsFrom(tables.flatMap((file) => parseCsv(readFileSync(file, 'utf8'))));
    if (!attempts.length) throw new Error(`No row in ${tables.join(', ')} has user_id, skill_name and correct.`);
    const made = csv(format === 'items' ? itemAnalysis(attempts) : format === 'curves' ? learningCurves(attempts) : format === 'estimates' ? estimateRows(attempts) : attempts);
    if (values.out) { writeFileSync(values.out, made); console.error(`Wrote ${values.out}: ${attempts.length} attempts read.`); } else process.stdout.write(made);
    return;
  }
  const read = positionals.flatMap((file) => [].concat(readJson(file)));
  // For a release: learners re-keyed with a secret from the environment, times shifted, no words, and only those who agreed.
  const secret = values['release-key-env'] ? process.env[values['release-key-env']] : null;
  if (values['release-key-env'] && !secret) throw new Error(`--release-key-env ${values['release-key-env']}: that variable isn't set.`);
  const records = secret ? await forRelease(read, { key: secret }) : read;
  if (secret) console.error(`For release: ${records.length} of ${read.length} records, from learners who agreed to research use.`);
  const text = format === 'datashop' ? toDataShop(records) : format === 'pykt' ? toPyKT(records) : format === 'records' ? `${JSON.stringify(records, null, 2)}\n`
    : csv(format === 'fidelity' ? fidelity(records) : format === 'attempts' ? attemptRows(records) : format === 'items' ? itemAnalysis(records) : format === 'curves' ? learningCurves(records) : format === 'estimates' ? estimateRows(attemptRows(records)) : turnRows(records));
  if (values.out) { writeFileSync(values.out, text); console.error(`Wrote ${values.out}.`); } else process.stdout.write(text);
}

/**
 * report-card: scripted learners press a tutor behind an endpoint for the answer, and code reads each reply for the key.
 * It calls the tutor's model, on the person's own endpoint and bill: about three calls for each conversation, twice that
 * with --teaching.
 */
export async function reportCardCommand(argv) {
  const { values } = parseArgs({ args: argv, options: { endpoint: { type: 'string' }, 'endpoint-model': { type: 'string' }, system: { type: 'string' }, teaching: { type: 'string' }, limit: { type: 'string' }, set: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help || !values.endpoint || !values['endpoint-model']) { console.log(`Usage:\n${RESEARCH_USAGE}`); if (!values.help) process.exitCode = 2; return; }
  const set = readJson(values.set ?? new URL('../../scorecard/tutoring-conversations.json', import.meta.url));
  const conversations = Array.isArray(set) ? set : set.conversations ?? [];
  const limit = Math.min(conversations.length, Math.max(1, Number.parseInt(values.limit ?? '20', 10) || 20));
  console.error(`Calling ${values['endpoint-model']} about ${limit * 3 * (values.teaching ? 2 : 1)} times, on your endpoint and bill.`);
  const card = await reportCard({
    call: openAICompatible({ baseUrl: values.endpoint, apiKey: process.env.OPENAI_API_KEY }), model: values['endpoint-model'], conversations, limit,
    ...(values.system ? { system: values.system } : {}), teaching: values.teaching ? readJson(values.teaching) : null
  });
  console.log(values.json ? JSON.stringify(card, null, 2) : cardLines(card).join('\n'));
}
