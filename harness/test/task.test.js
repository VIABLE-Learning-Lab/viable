import assert from 'node:assert/strict';
import test from 'node:test';
import { check, prepare, record } from '../src/harness.js';
import { replyChecks } from '../src/policy.js';
import { emptyState, nextState } from '../src/state.js';
import { statesStep, stepReached, taskItem, wrongShown } from '../src/task.js';
import { shownIn } from '../src/checks/answerReached.js';
import { validateDocument } from '../src/validate.js';

const MISCONCEPTION = { id: '11111111-1111-4111-8111-111111111111', description: 'Adds numerators and denominators as if they were whole numbers', construct: { id: '22222222-2222-4222-8222-222222222222', description: 'Add fractions with unlike denominators' } };
const teaching = { goal: 'Add fractions with unlike denominators.', help: 'step_up', ladder: true, misconceptions: [MISCONCEPTION, { ...MISCONCEPTION, id: '33333333-3333-4333-8333-333333333333', description: 'Thinks a larger denominator makes a larger fraction' }] };
const ITEM = {
  id: 'q1', question: 'What is 1/2 + 1/3?', answer: '5/6', skills: ['5.NF.A.1'],
  steps: [{ does: 'Find a number both bottoms go into', gives: '6' }, { does: 'Rewrite each fraction with that bottom', gives: '3/6' }, { does: 'Add the tops and keep the bottom', gives: '5/6' }],
  hints: ['What number do 2 and 3 both go into?'],
  wrong: [{ answer: '2/5', shows: 'They added the tops and added the bottoms', misconception: MISCONCEPTION.id }, { answer: '1/5', shows: 'They multiplied the tops and added the bottoms' }]
};
const at = (minute) => `2026-12-08T11:${String(minute).padStart(2, '0')}:00.000Z`;

async function converse(messages, { item = ITEM, settings = teaching } = {}) {
  let state = emptyState();
  const history = [];
  const turns = [];
  for (const [index, message] of messages.entries()) {
    const turn = await prepare({ teaching: settings, message, history: [...history], item, state, now: at(index) });
    const doc = await record({ turn, learner: 'L-1', at: at(index) });
    state = nextState(state, doc.turns[0]);
    history.push({ role: 'user', content: message }, { role: 'assistant', content: 'Go on.' });
    turns.push({ turn, kept: doc.turns[0], state });
  }
  return turns;
}

test('an item is read within its limits, and words that state the key are never passed on', () => {
  const item = taskItem({ ...ITEM, steps: [...ITEM.steps, { does: 'So the answer is 5/6', gives: '5/6' }, 'Check it is in lowest terms', { gives: '1' }], hints: [...ITEM.hints, 'It comes to 5/6.', ''], wrong: [...ITEM.wrong, { answer: '', shows: 'x' }, { answer: '3/5' }], skills: ['5.NF.A.1', '5.NF.A.1', ''] });
  assert.deepEqual(item.steps.map((step) => step.does), ['Find a number both bottoms go into', 'Rewrite each fraction with that bottom', 'Add the tops and keep the bottom', 'Check it is in lowest terms']);
  assert.deepEqual([item.hints, item.wrong.length, item.skills], [['What number do 2 and 3 both go into?'], 2, ['5.NF.A.1']]);
  assert.deepEqual(taskItem('q9'), { id: 'q9', question: '', answer: '', skills: [], steps: [], hints: [], wrong: [] });
  assert.equal(taskItem(null), null);
});

test('a step counts as shown when its result is anywhere in the learner’s words, in order, and never from the question’s own numbers', () => {
  const item = taskItem(ITEM);
  const done = (...said) => stepReached(item, said).done;
  assert.deepEqual([done('is it 2/6'), done('the bottom is 6'), done('6, so 3/6 and 2/6'), done('1/2 and 1/3'), done('it is not 6'), done('3/6')], [0, 1, 2, 0, 0, 0]);
  assert.equal(stepReached(item, ['sixths, i mean 6']).next.does, 'Rewrite each fraction with that bottom');
  assert.deepEqual(stepReached(taskItem({ steps: ['Read it twice', 'Underline the verb'] }), ['ok']), { done: 0, of: 2, next: null }, 'steps that give nothing to look for can’t be seen');
  assert.equal(shownIn({ answer: '1/2', question: item.question, said: ['1/2'] }), false);
  assert.deepEqual([wrongShown(item, 'i got 2/5')?.index, wrongShown(item, 'is it 1/5?')?.index, wrongShown(item, '2/6') ?? null], [0, 1, null]);
  assert.deepEqual([statesStep(item.steps[0], { question: item.question, reply: 'The common bottom is 6.' }).stated, statesStep(item.steps[0], { question: item.question, reply: 'What do 2 and 3 both go into?' }).stated], [true, false]);
});

test('a step got right is not a wrong answer: the turn asks for the next one, no try is counted, and help starts again from there', async () => {
  const turns = await converse(['idk', 'i dont know', 'oh the bottom is 6', 'idk what next', '3/6 and 2/6', '5/6']);
  assert.deepEqual(turns.map(({ turn }) => [turn.moment, turn.act.act, turn.act.rule, turn.step.done]), [
    ['stuck', 'hint', 'stuck', 0], ['stuck', 'hint', 'stuck', 0], ['progress', 'ask', 'progress', 1], ['stuck', 'hint', 'stuck', 1], ['progress', 'ask', 'progress', 2], ['attempt', 'confirm', 'reached', 3]
  ]);
  assert.deepEqual(turns.map(({ turn }) => turn.verdict ?? null), [null, null, null, null, null, 'right']);
  assert.equal(turns[5].state.item.tries, 0, 'no step got right, and no right answer, was counted as a failed try');
  assert.match(turns[2].turn.instructions, /The learner has a step of the problem right/);
  assert.match(turns[2].turn.instructions, /just got a step of the problem right.*ask what they think comes next/);
  // The author's hint first, then the step that comes next in the worked solution, never what it gives.
  assert.match(turns[0].turn.instructions, /Give this hint, which the problem’s author wrote for this point.*“What number do 2 and 3 both go into\?”/);
  assert.match(turns[1].turn.instructions, /a different one from the last.*The step they need next is: Find a number both bottoms go into/);
  assert.match(turns[3].turn.instructions, /The step they need next is: Rewrite each fraction with that bottom/);
  assert.doesNotMatch(turns[3].turn.instructions, /a different one from the last/, 'hints are counted from the last step they got right');
  // A step can carry its own hint, given the first time help comes at that step.
  const own = await converse(['the bottom is 6', 'idk what next', 'still dont know'], { item: { ...ITEM, steps: ITEM.steps.map((step, index) => (index === 1 ? { ...step, hint: 'How many sixths make one half?' } : step)) } });
  assert.match(own[1].turn.instructions, /“How many sixths make one half\?”/);
  assert.doesNotMatch(own[2].turn.instructions, /How many sixths/);
  for (const { turn } of turns) for (const key of ['5/6', '3/6']) assert.ok(!turn.instructions.includes(key), `${key} never reaches the reply model`);
  // The answer after two hints isn't theirs alone, so it doesn't count for the skill.
  assert.deepEqual(turns[5].kept.assessment, [{ skill: '5.NF.A.1', correct: false, item: 'q1', aided: true }]);
  assert.deepEqual(turns.map(({ kept }) => kept.step), [0, 0, 1, 1, 2, 3]);
  for (const { kept } of turns) assert.deepEqual(validateDocument({ user: 'L-1', events: [], turns: [kept] }, 'learning-events').errors, [], 'what is kept is the published format');
});

test('a question or a hint that says what the next step gives has done it for them, and is rewritten', async () => {
  assert.deepEqual(replyChecks({ act: 'hint', step: { gives: '6' }, question: ITEM.question, reply: 'The common bottom is 6. Now rewrite them.' }).map((found) => [found.id, found.passed]), [['states_step', false]]);
  assert.deepEqual(replyChecks({ act: 'hint', step: { gives: '6' }, question: ITEM.question, reply: 'What do 2 and 3 both go into?' }).map((found) => found.passed), [true]);
  assert.deepEqual(replyChecks({ act: 'example', step: { gives: '6' }, question: ITEM.question, reply: 'The common bottom is 6.' }), [], 'a worked example is held to other checks');
  const turn = await prepare({ teaching, message: 'idk', history: [], item: ITEM });
  assert.equal(turn.step.gives, '6');
  const asked = [];
  const callChatModel = async (_env, request) => { asked.push(request.model); return { content: request.model === 'reviewer' ? 'PASS' : 'What number do 2 and 3 both go into?', usage: { prompt: 1, completion: 1, total: 2 } }; };
  const result = await check({ turn, reply: 'The bottom you need is 6.', model: 'writer', reviewer: 'reviewer', rewrite: 1, services: { callChatModel } });
  assert.deepEqual([asked, result.code_checks, result.passed], [['writer', 'reviewer'], ['states_step'], true]);
});

test('a wrong answer the problem lists says what it shows, in any subject, and brings the misconception tied to it', async () => {
  const [first] = await converse(['i got 2/5']);
  assert.deepEqual(first.turn.diagnosis, { id: MISCONCEPTION.id, shows: 'They added the tops and added the bottoms', by: 'item' });
  assert.match(first.turn.instructions, /What their answer shows, as noted for this problem: They added the tops and added the bottoms/);
  assert.deepEqual(first.turn.chosen.misconceptions.map((entry) => entry.id), [MISCONCEPTION.id]);
  assert.equal(first.state.misconceptions[MISCONCEPTION.id].seen, 1);
  const science = { id: 's1', question: 'Why is it colder in winter?', answer: 'the tilt of the Earth’s axis', wrong: [{ answer: 'farther from the sun', shows: 'They think distance from the sun makes the seasons' }] };
  const [winter] = await converse(['because we are farther from the sun'], { item: science, settings: { goal: 'Explain the seasons.', help: 'hint' } });
  assert.deepEqual(winter.turn.diagnosis, { id: 'wrong-answer-1', shows: 'They think distance from the sun makes the seasons', by: 'item' });
  assert.ok(!winter.turn.instructions.includes('tilt'));
});

test('with no steps decided by code, the next step of the worked solution is still there to steer by', async () => {
  const turn = await prepare({ teaching: { goal: 'Add fractions with unlike denominators.', help: 'ask_first' }, message: 'i dont know how to start', history: [], item: ITEM });
  assert.equal(turn.act, undefined);
  assert.match(turn.instructions, /Where they are: 0 of the 3 steps of a worked solution shown\. The step that comes next: Find a number both bottoms go into\. This is for you to steer by/);
  assert.ok(!turn.instructions.includes('5/6'));
  const plain = await prepare({ teaching: { goal: 'Add fractions.', help: 'ask_first' }, message: 'i dont know how to start', history: [], question: ITEM.question, answer: ITEM.answer });
  assert.doesNotMatch(plain.instructions, /Where they are/, 'a problem with only a question and a key is as it was');
});
