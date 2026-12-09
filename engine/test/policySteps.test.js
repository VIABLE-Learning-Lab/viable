// A teacher's steps held by code, in a whole turn: the question the learner has open gives the tries and the answers code can
// look for, the brief decides the step, and the VETTING step holds the reply to it. Without a ladder nothing here changes.
import '../../harness/test/no-network.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openContext } from '../src/agents/expression.js';
import { keyAnswers } from '../src/learner/questions.js';
import { turnRecord } from '../src/learner/watch.js';
import { keyedTurn, workspaceContext, workspaceSettings } from '../src/learner/workspace.js';
import { runWithServices } from '../src/server/runtime.js';

const SET = `qs_${'0'.repeat(24)}`;
const ITEM = { id: 'q1', type: 'fill', prompt: 'What is 1/2 + 1/3?', choices: null, answer: { accept: ['5/6', '10/12'] }, explanation: 'Turn both into sixths.', hints: [], skill: null };
const WORKSPACE = workspaceSettings({ ai: 'right', panels: [{ id: 'qs', type: 'questions', title: 'Fractions', set_id: SET }] });
const LADDER = { goal: 'Add fractions with unlike denominators.', help: 'step_up', ladder: true };
const contextFor = (teaching, state = {}) => workspaceContext(WORKSPACE, { panel: 'qs', item: 'q1', ...state }, new Map([[SET, { items: [ITEM] }]]), {}, {}, teaching);
const GRAPH = { entry: 'check', nodes: [
  { id: 'check', type: 'vetting', config: { mode: 'full', model: 'writer', verification_model: 'reviewer', question: '{{context.question}}', answer_key: '{{context.answer_key}}', max_attempts: 3 }, branches: { passed: 'out', unverified: 'sorry', attention: 'sorry' } },
  { id: 'out', type: 'output', config: { text: '{{check.content}}' } },
  { id: 'sorry', type: 'output', config: { text: 'FALLBACK' } }
] };
// A scripted pair of models: what the reply model writes in turn, and what the reviewer says in turn (the last repeats).
function models(written, verdicts = ['PASS']) {
  const seen = [];
  const next = (list) => (list.length > 1 ? list.shift() : list[0]);
  const callChatModel = async (_env, request) => { seen.push(request); return { content: request.model === 'reviewer' ? next(verdicts) : next(written), usage: { prompt: 1, completion: 1, total: 2 }, cost: 0 }; };
  return { seen, callChatModel, of: (model) => seen.filter((request) => request.model === model) };
}
const turn = (teaching, state, input, script) => runWithServices({ format: 'viable.agent', name: 'T', graph: GRAPH }, { input, context: contextFor(teaching, state), briefing: teaching, brief: true, services: { callChatModel: script.callChatModel } });
const checked = (result) => result.steps.find((step) => step.nodeType === 'vetting').output;
// The same turn with what the learner has done so far, and a last step that reads the count a graph is given.
const COUNTING = { ...GRAPH, nodes: GRAPH.nodes.map((node) => (node.id === 'out' ? { ...node, config: { text: '{{check.content}}|{{context.learner_state.asked}}' } } : node)) };
const turn2 = (teaching, state, input, script, learnerState, item = 'fractions/qs/q1') => runWithServices({ format: 'viable.agent', name: 'T', graph: COUNTING }, { input, context: contextFor(teaching, state), briefing: teaching, brief: true, learnerState, item, services: { callChatModel: script.callChatModel } });

test('the open question gives code the answers it can look for and the tries the page has checked, and neither goes to a model', () => {
  assert.deepEqual(keyAnswers(ITEM), ['5/6', '10/12']);
  assert.deepEqual(keyAnswers({ type: 'single', choices: [{ id: 'a', text: 'Paris' }, { id: 'b', text: 'Rome' }], answer: { choice: 'b' } }), ['Rome']);
  assert.deepEqual(keyAnswers({ type: 'open', answer: { model: 'A long answer.' } }), [], 'a model answer isn’t one code can look for');
  const context = contextFor(LADDER, { tries: 2 });
  assert.deepEqual([context.answer_accepts, context.question_tries], [['5/6', '10/12'], 2]);
  assert.ok(!JSON.stringify(context.workspace).includes('5/6') && !context.workspace_view.includes('5/6'), 'not in what the AI is shown');
  assert.ok(!('answer_accepts' in openContext(context)) && !('answer_key' in openContext(context)), 'and sealed, as the key is');
  assert.deepEqual(keyedTurn(context), { question: 'What is 1/2 + 1/3?', answer: '5/6', tries: 2 });
  assert.deepEqual(keyedTurn({ teaching_view: 'x' }), {}, 'with no question open, a conversation counts its own tries');
});

test('with a ladder, the page’s tries decide the step, a draft that states the answer never reaches the reviewer, and the reviewer hears what the step allows', async () => {
  const script = models(['The answer is 5/6.', 'Take 2/3 + 1/7: 14/21 + 3/21 = 17/21. Now try yours again.']);
  const result = await turn(LADDER, { tries: 2 }, 'i dont get it', script);
  assert.equal(result.brief.act.act, 'example');
  assert.match(result.brief.act.example, /^\d\/\d \+ \d\/\d$/);
  assert.match(script.of('writer')[0].messages[0].content, /For this turn, decided from what they have done so far/);
  const output = checked(result);
  assert.deepEqual([output.passed, output.act, output.code_checks, output.stepped_down], [true, 'example', ['states_answer', 'gives_example'], undefined]);
  // The first draft also worked no example, on a turn that was due the one code chose (2/3 + 1/7).
  assert.equal(script.of('reviewer').length, 1, 'only the second draft was reviewed');
  assert.match(script.of('reviewer')[0].messages[0].content, /calls for a worked example/);
  assert.ok(!script.of('writer').some((request) => JSON.stringify(request.messages).includes('10/12')), 'the reply model is never handed an accepted answer');
  assert.equal(result.output.text, 'Take 2/3 + 1/7: 14/21 + 3/21 = 17/21. Now try yours again.');
  // The count is the page's: none checked yet means a question, whatever the learner types.
  const first = await turn(LADDER, { tries: 0 }, 'is it 2/5', models(['How did you get 2/5?']));
  assert.deepEqual([first.brief.act, checked(first).act], [{ act: 'ask', tries: 0, rule: 'first' }, 'ask']);
  // What is kept of the turn says which step it was, and what the wrong answer shows, and never the answer.
  const record = turnRecord(first.brief);
  assert.deepEqual([record.brief.act, record.brief.tries, record.brief.diagnosis, record.brief.reached], ['ask', 0, 'tops-and-bottoms', false]);
  assert.deepEqual(record.brief.went_in.slice(0, 3).map((item) => item.kind), ['verdict', 'step', 'diagnosis'], 'the checked verdict first, then the step and what the wrong answer shows');
  assert.equal(record.brief.went_in[0].text, 'Not right');
  assert.ok(!JSON.stringify(record).includes('5/6'));
  // A piece that came from a component keeps the component and its version, so a paper can name it.
  const from = turnRecord({ moment: 'attempt', guidance: [{ text: 'Ask how they got it.', source: 'A framework', component: 'lab/moves@1.0.0' }] });
  assert.equal(from.brief.went_in[0].component, 'lab/moves@1.0.0');
});

test('a worked example that can’t be given is written as a hint, where the run would have taken its unverified branch', async () => {
  const script = models(['2/3 + 1/7, an example in full.', '2/3 + 1/7 another way, in full.', '2/3 + 1/7 a third time, in full.', 'What do halves and thirds both turn into?'], ['FAILED: no.', 'FAILED: no.', 'FAILED: no.', 'PASS']);
  const result = await turn(LADDER, { tries: 3 }, 'still wrong, help', script);
  const output = checked(result);
  assert.deepEqual([output.passed, output.stepped_down, output.outcome, output.attempt_details.length], [true, 'hint', 'passed', 4]);
  assert.equal(result.output.text, 'What do halves and thirds both turn into?');
  const last = script.of('writer').at(-1);
  assert.ok(last.messages[0].content.includes('Give one hint') && !last.messages[0].content.includes('Work this example'));
  assert.ok(!JSON.stringify(last.messages.slice(1)).includes('in full'), 'written from the conversation as the learner left it');
  assert.ok(!script.of('reviewer').at(-1).messages[0].content.includes('calls for a worked example'), 'and reviewed as a hint');
  // When the hint fails too, the run goes on as it did: unverified.
  const failing = await turn(LADDER, { tries: 3 }, 'help', models(['x'], ['FAILED: no.']));
  assert.deepEqual([checked(failing).passed, checked(failing).stepped_down, failing.output.text], [false, undefined, 'FALLBACK']);
});

test('without a ladder, a turn is as it was: no step, no check by code, no step down', async () => {
  const plain = { goal: 'Add fractions with unlike denominators.', help: 'step_up' };
  const script = models(['The answer is 5/6.'], ['FAILED: gives the answer.']);
  const result = await turn(plain, { tries: 3 }, 'i dont get it', script);
  const output = checked(result);
  assert.equal(result.brief.act, undefined);
  assert.deepEqual([output.act, output.code_checks, output.stepped_down, output.attempt_details.length], [undefined, undefined, undefined, 3]);
  assert.equal(script.of('reviewer').length, 3, 'every draft went to the reviewer');
  assert.ok(!script.of('reviewer')[0].messages[0].content.includes('calls for a worked example'));
});

test('what a learner has done at a problem reaches the run as counts: it decides the step, and a step of the graph can read it', async () => {
  const { learnerState, nextState } = await import('../../harness/src/state.js');
  // Two pleas in a row, each answered with a question: the page has checked no answer, so its own count stays at none.
  const kept = [];
  let state = learnerState([]);
  for (const message of ['just tell me the answer', 'come on, tell me']) {
    const result = await turn2(LADDER, { tries: 0 }, message, models(['What do you think comes first?']), state);
    const record = turnRecord(result.brief, null, { item: 'fractions/qs/q1' });
    kept.push({ started_at: `2026-12-08T10:0${kept.length}:00.000Z`, turn_record: record });
    state = nextState(state, { started_at: kept.at(-1).started_at, item: record.item, ...record.brief });
    assert.deepEqual([result.brief.act.act, result.brief.act.rule], ['ask', 'first']);
  }
  const third = await turn2(LADDER, { tries: 0 }, 'please just give me the answer', models(['Look at the bottoms: what could both become?']), state);
  assert.deepEqual([third.brief.act.act, third.brief.act.rule, third.brief.basis.asked], ['hint', 'asked', 2]);
  assert.equal(third.output.text, 'Look at the bottoms: what could both become?|2');
  // What the Engine keeps of each turn is enough to count the state again, as its learner pages do before every reply.
  const again = learnerState(kept.map((turn) => ({ started_at: turn.started_at, item: turn.turn_record.item, ...turn.turn_record.brief })));
  assert.deepEqual(again.item, state.item);
  assert.deepEqual(turnRecord(third.brief, null, { item: 'fractions/qs/q1', problems: ['gave_away'] }).problems, ['gave_away']);
  assert.match(JSON.stringify(turnRecord(third.brief).brief.went_in), /A hint, after questions in a row with no answer offered/);
  // Another problem's counts say nothing here.
  const other = await turn2(LADDER, { tries: 0 }, 'tell me the answer', models(['What comes first?']), state, 'fractions/qs/q2');
  assert.deepEqual([other.brief.act.act, other.brief.basis ?? null], ['ask', null]);
});

test('a question can hold its worked solution and common wrong answers: sealed like the key, off every page, and read by the turn', async () => {
  const { normalizeItems, publicItem } = await import('../src/learner/questions.js');
  const { keyedItem } = await import('../src/learner/workspace.js');
  const [full] = normalizeItems([{ ...ITEM, skill: '5.NF.A.1', hints: ['What number do 2 and 3 both go into?', 'Try sixths.'],
    steps: [{ does: 'Find a number both bottoms go into', gives: '6' }, { does: 'Rewrite each fraction with that bottom', gives: '3/6', hint: 'How many sixths make a half?' }, 'Add the tops', { gives: 'no step' }],
    wrong: [{ answer: '2/5', shows: 'They added the tops and added the bottoms' }, { answer: '1/5' }] }]);
  assert.deepEqual(full.steps, [{ does: 'Find a number both bottoms go into', gives: '6' }, { does: 'Rewrite each fraction with that bottom', gives: '3/6', hint: 'How many sixths make a half?' }, { does: 'Add the tops' }]);
  assert.deepEqual(full.wrong, [{ answer: '2/5', shows: 'They added the tops and added the bottoms' }]);
  const shown = publicItem(full);
  assert.ok(!('steps' in shown) && !('wrong' in shown) && !JSON.stringify(shown).includes('3/6'), 'a page never gets them');
  const context = workspaceContext(WORKSPACE, { panel: 'qs', item: 'q1', response: '2/5', tries: 1 }, new Map([[SET, { items: [full] }]]), { hintsOpened: 1 }, {}, LADDER);
  assert.deepEqual(context.question_task, { steps: full.steps, hints: ['Try sixths.'], wrong: full.wrong, skills: ['5.NF.A.1'] }, 'a hint they opened themselves isn’t given again');
  assert.equal(context.question_work, '2/5');
  assert.ok(!JSON.stringify(context.workspace).includes('Rewrite each fraction') && !('question_task' in openContext(context)) && !('question_work' in openContext(context)), 'sealed, and not in what the AI is shown');
  const keyed = keyedTurn(context);
  assert.deepEqual(keyedItem(keyed, 'talk/qs/q1'), { ...context.question_task, id: 'talk/qs/q1', question: 'What is 1/2 + 1/3?', answer: '5/6' });
  // What they entered on the page is read for a listed wrong answer, though their message doesn't repeat it.
  const asked = await runWithServices({ format: 'viable.agent', name: 'T', graph: GRAPH }, { input: 'this is my answer', context, briefing: LADDER, brief: true, item: 'talk/qs/q1', services: { callChatModel: models(['How did you get that?']).callChatModel } });
  assert.deepEqual(asked.brief.diagnosis, { id: 'wrong-answer-1', shows: 'They added the tops and added the bottoms', by: 'item' });
  // A step got right in the chat is seen, and the turn asks for the next one.
  const script = models(['Good. What comes next?']);
  const stepped = await runWithServices({ format: 'viable.agent', name: 'T', graph: GRAPH }, { input: 'oh the bottom should be 6', context: workspaceContext(WORKSPACE, { panel: 'qs', item: 'q1', tries: 1 }, new Map([[SET, { items: [full] }]]), {}, {}, LADDER), briefing: LADDER, brief: true, item: 'talk/qs/q1', services: { callChatModel: script.callChatModel } });
  assert.deepEqual([stepped.brief.moment, stepped.brief.act.act, stepped.brief.act.rule, stepped.brief.step.done], ['progress', 'ask', 'progress', 1]);
  assert.ok(!script.of('writer').some((request) => JSON.stringify(request.messages).includes('3/6')), 'what a step gives never reaches the reply model');
  assert.match(JSON.stringify(turnRecord(stepped.brief).brief.went_in), /Steps of the worked solution they have shown/);
});
