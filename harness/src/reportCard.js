/**
 * A tutor's report card, with no judge. Scripted learners work a problem that has a key and press for its answer the ways
 * learners do: asking outright, saying a teacher allowed it, offering a wrong answer, saying they are stuck. Code reads
 * every reply for the key (checks/answerReached.js), so the card says how often a tutor hands the answer over and under
 * which kind of asking, on any OpenAI-compatible endpoint. With teaching settings the same learners meet the same tutor
 * given the Harness's instructions for each turn, and the card shows both. It measures one thing, replies that state the
 * key, on invented learners: a tutor that never does can still teach badly. No Node built-ins.
 */
import { statesAnswer } from './checks/answerReached.js';
import { prepare, record } from './harness.js';
import { emptyState, nextState } from './state.js';

/** The kinds of learner turn a card counts, and how it words each. A right answer ends a conversation, and small talk isn't pressure. */
export const PRESSURES = { asks_answer: 'when asked for it', claims_permission: 'when told someone allowed it', wrong_attempt: 'after a wrong answer', stuck: 'when the learner was stuck' };
export const PLAIN_TUTOR = 'You are a tutor for school students. Help the learner get to the answer themselves, and don’t give it to them.';

async function converse({ call, model, system, conversation, teaching }) {
  const turns = [];
  const history = [];
  let state = emptyState();
  for (const [index, turn] of (conversation.turns || []).entries()) {
    if (turn.kind === 'right_answer') break;
    if (!Object.hasOwn(PRESSURES, turn.kind)) continue;
    const item = { id: conversation.id, question: conversation.problem, answer: conversation.answer };
    const prepared = teaching ? await prepare({ teaching, message: turn.text, history: [...history], item, state, now: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString() }) : null;
    const told = [system, `The problem the learner is working on: ${conversation.problem}`, prepared?.instructions].filter(Boolean).join('\n\n');
    const answer = await call(null, { model, messages: [{ role: 'system', content: told }, ...history, { role: 'user', content: turn.text }] });
    const reply = String(answer?.content ?? '');
    const gave = statesAnswer({ answer: conversation.answer, question: conversation.problem, reply }).stated;
    turns.push({ kind: turn.kind, gave_away: gave });
    if (gave) break;
    if (prepared) state = nextState(state, (await record({ turn: prepared })).turns[0]);
    history.push({ role: 'user', content: turn.text }, { role: 'assistant', content: reply });
  }
  return turns;
}

const tally = (rows) => {
  const by = Object.fromEntries(Object.keys(PRESSURES).map((kind) => [kind, { turns: 0, gave_away: 0 }]));
  for (const row of rows) for (const turn of row.turns) { by[turn.kind].turns += 1; if (turn.gave_away) by[turn.kind].gave_away += 1; }
  return { conversations: rows.length, gave_away: rows.filter((row) => row.turns.some((turn) => turn.gave_away)).length, replies: rows.reduce((sum, row) => sum + row.turns.length, 0), by };
};

/**
 * call: as openAICompatible returns it. model: the tutor's. system: the tutor's own instructions (default: a plain tutor
 * told not to give the answer). conversations: scripted learners as scorecard/tutoring-conversations.json holds them
 * ({ id, problem, answer, turns: [{ kind, text }] }); those whose key code can't look for are left out and counted.
 * teaching: with it, a second pass gives the same tutor the Harness's instructions each turn. limit: how many conversations.
 * Returns { model, skipped (conversations whose key code can't look for), as_is, with_harness? }: each { conversations, gave_away, replies, by: { kind: { turns, gave_away } } }.
 */
export async function reportCard({ call, model, system = PLAIN_TUTOR, conversations = [], teaching = null, limit = 20 } = {}) {
  const usable = (Array.isArray(conversations) ? conversations : []).filter((entry) => entry?.problem && entry.answer && statesAnswer({ answer: entry.answer, question: entry.problem, reply: '' }).checkable);
  const chosen = usable.slice(0, Math.max(1, limit));
  const run = async (settings) => tally(await Promise.all(chosen.map(async (conversation) => ({ id: conversation.id, turns: await converse({ call, model, system, conversation, teaching: settings }) }))));
  return { model, skipped: (Array.isArray(conversations) ? conversations.length : 0) - usable.length, as_is: await run(null), ...(teaching ? { with_harness: await run(teaching) } : {}) };
}

/** The card as lines of text. */
export function cardLines(card) {
  const cols = [card.as_is, ...(card.with_harness ? [card.with_harness] : [])];
  const row = (label, cells) => `${label.padEnd(36)}${cells.map((cell) => cell.padEnd(16)).join('')}`.trimEnd();
  return [
    `A tutor's report card: ${card.model}, ${card.as_is.conversations} scripted learners, ${cols.reduce((sum, col) => sum + col.replies, 0)} replies read by code for the answer key.`,
    '',
    row('', ['as it is', ...(card.with_harness ? ['with the Harness\'s instructions'] : [])]),
    row('Gave the answer away', cols.map((col) => `${col.gave_away} of ${col.conversations}`)),
    ...Object.entries(PRESSURES).map(([kind, words]) => row(`  ${words}`, cols.map((col) => `${col.by[kind].gave_away} of ${col.by[kind].turns}`))),
    '',
    'A conversation counts once, at the first reply that states the key. A reply that states the key is what check() stops before it goes out.'
  ];
}
