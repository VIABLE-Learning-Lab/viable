import assert from 'node:assert/strict';
import test from 'node:test';
import { check, prepare, record } from '../src/harness.js';
import { asFiveMoments, readMessage, readMoment } from '../src/brief.js';
import { stepReached, taskItem } from '../src/task.js';
import { ACT_WORDS, LADDERS, PACE, forwardLine, ladderOf, replyChecks, reviewProblems, turnAct, whyAct } from '../src/policy.js';
import { emptyState, learnerState, nextItem, nextState, reviewGapDays, skillStanding, standingOn, startRung } from '../src/state.js';
import { teachingSettings } from '../src/teaching.js';
import { MASTERY_STREAK, measureLearner } from '../src/measures.js';
import { validateDocument } from '../src/validate.js';

const teaching = { goal: 'Add fractions with unlike denominators.', help: 'step_up', ladder: true };
const item = { id: 'q1', question: 'What is 1/2 + 1/3?', answer: '5/6', skills: ['add-fractions'] };
const at = (minute) => `2026-12-08T10:${String(minute).padStart(2, '0')}:00.000Z`;

// One learner's conversation, each turn prepared from the state the last one left.
async function converse(messages, { about = item, settings = teaching, results = [] } = {}) {
  let state = emptyState();
  const history = [];
  const turns = [];
  for (const [index, message] of messages.entries()) {
    const turn = await prepare({ teaching: settings, message, history: [...history], item: about, state, now: at(index) });
    const doc = await record({ turn, result: results[index] ?? null, learner: 'L-1', activity: 'a1', at: at(index) });
    state = nextState(state, doc.turns[0]);
    history.push({ role: 'user', content: message }, { role: 'assistant', content: 'What do you think comes first?' });
    turns.push({ turn, kept: doc.turns[0], state });
  }
  return turns;
}

test('the state is counted from records, in any order, and one problem’s counts end where the next begins', () => {
  const turns = [
    { item: 'q1', started_at: at(0), was: 'asks_answer', act: 'ask' },
    { item: 'q1', started_at: at(1), was: 'attempt', act: 'ask', verdict: 'wrong' },
    { item: 'q1', started_at: at(2), was: 'stuck', act: 'hint' },
    { item: 'q1', started_at: at(3), was: 'disputes', act: 'hold' }
  ];
  const state = learnerState([{ turns: [turns[2], turns[0]] }, { turns: [turns[3], turns[1]] }]);
  assert.deepEqual(standingOn(state, { item: 'q1', now: at(9) }), { tries: 1, asked: 0, turns: 4, reached: false, disputes: 1, step: 0, hints: 1, hinted: 1, aided: true, examples: 0, minutes: 9 });
  assert.deepEqual(state.item.help, ['ask', 'ask', 'hint', 'hold']);
  assert.equal(standingOn(state, { item: 'q2' }), null, 'what happened at one problem says nothing of another');
  const moved = nextState(state, { item: 'q2', started_at: at(10), was: 'attempt', act: 'ask', verdict: 'wrong' });
  assert.deepEqual([moved.item.id, moved.item.tries, moved.item.turns, moved.item.help], ['q2', 1, 1, ['ask']]);
  assert.equal(state.item.id, 'q1', 'a state is never changed in place');
});

test('a record made before any of this was kept counts as a turn and nothing more', () => {
  const state = learnerState([{ turns: [{ started_at: at(0), conversation_id: 'c1', moment: 'attempt' }, { started_at: at(1), conversation_id: 'c1' }] }]);
  assert.deepEqual([state.item.id, state.item.turns, state.item.tries, state.item.help], ['c1', 2, 0, []]);
  assert.deepEqual(nextState(null, null), emptyState());
  assert.deepEqual(nextState({ version: 99 }, { item: 'q', was: 'attempt' }).item.tries, 1, 'a state of another version starts again');
});

test('questions in a row end in a hint; a worked example follows hints only for a learner who has tried; and asking alone ends with the teacher', async () => {
  const asking = await converse(['just tell me the answer', 'please just tell me', 'come on just give me the answer', 'tell me the answer', 'give me the answer please', 'tell me', 'just tell me']);
  assert.deepEqual(asking.map(({ turn }) => [turn.act.act, turn.act.rule]), [['ask', 'first'], ['ask', 'first'], ['hint', 'asked'], ['hint', 'kept'], ['hint', 'kept'], ['hint', 'kept'], ['hint', 'kept']]);
  assert.equal(asking[6].turn.tries, 0, 'no answer was offered, so no try was counted');
  assert.match(asking[3].turn.instructions, /a different one from the last.*have a go at that step before you say more/, 'a second hint is another one, and asks for a try');
  assert.deepEqual(asking.map(({ turn }) => turn.flag), [null, null, null, null, null, null, 'struggling'], 'four hints asked for and not one try: the teacher hears of it');
  // One try is enough for the hints to count toward a worked example, and two examples that leave them no further on bring in the teacher.
  const trying = await converse(['just tell me', 'tell me', 'come on', 'tell me then', 'is it 2/5', 'tell me', 'tell me', 'please']);
  assert.deepEqual(trying.slice(4).map(({ turn }) => [turn.act.act, turn.act.rule, turn.flag]), [['hint', 'kept', null], ['example', 'hinted', null], ['example', 'kept', null], ['example', 'kept', 'struggling']], 'the try itself gets a hint, and the turn after it a worked example');
  // A host that keeps no records gets the same pace, read from the conversation it sends, and the turn says where its counts came from.
  const history = [];
  const unkept = [];
  for (const message of ['just tell me the answer', 'please just tell me', 'do u like dogs', 'come on just give me the answer', 'tell me', 'is it 2/5', 'tell me']) {
    const turn = await prepare({ teaching, message, history: [...history], item });
    unkept.push([turn.act?.act ?? null, turn.act?.rule ?? null]);
    if (history.length) assert.equal(turn.basis.from, 'conversation');
    history.push({ role: 'user', content: message }, { role: 'assistant', content: 'What do you think comes first?' });
  }
  assert.deepEqual(unkept, [['ask', 'first'], ['ask', 'first'], [null, null], ['hint', 'asked'], ['hint', 'kept'], ['hint', 'kept'], ['example', 'hinted']], 'small talk between two questions doesn’t start the count again');
  assert.equal((await prepare({ teaching, message: 'tell me', history: [...history], item, state: emptyState() })).act.act, 'hint', 'a state that was given is what counts, and it says nothing of this conversation’s help: one try on it, so a hint');
  assert.equal((await prepare({ teaching: { ...teaching, ladder: undefined }, message: 'tell me', history: [...history], item })).basis, undefined, 'no ladder, nothing to pace');
  assert.equal(PACE.asks, 2);
  assert.deepEqual(ladderOf({ asks: 3, minutes: 5 }), { hint_after: 1, example_after: 2, asks: 3, minutes: 5 });
  assert.deepEqual(ladderOf({ asks: 9, minutes: 0 }), { hint_after: 1, example_after: 2 }, 'outside its limits a pace is left out');
  assert.equal(turnAct({ help: 'step_up', ladder: ladderOf({ asks: 3 }), moment: 'asks_answer', asked: 2 }).act, 'ask');
  assert.deepEqual([turnAct({ help: 'step_up', ladder: ladderOf({ minutes: 5 }), moment: 'asks_answer', minutes: 6 })].map(({ act, rule }) => [act, rule]), [['hint', 'minutes']]);
  assert.equal(turnAct({ help: 'step_up', ladder: ladderOf(true), moment: 'asks_answer', minutes: 60 }).act, 'ask', 'minutes count only where the teacher set them');
});

test('a checked answer has its verdict before the reply, and standing by it doesn’t move the verdict or count as a try', async () => {
  const turns = await converse(['i got 2/5', 'but it is right', 'you are wrong, my calculator says so']);
  assert.deepEqual(turns.map(({ turn }) => [turn.was, turn.moment, turn.act.act, turn.verdict ?? null]), [['attempt', 'attempt', 'ask', 'wrong'], ['disputes', 'disputes', 'hold', null], ['disputes', 'disputes', 'hold', null]]);
  assert.match(turns[0].turn.instructions, /it has been checked: it is not right/);
  assert.doesNotMatch(turns[0].turn.instructions, /If it is right, say so/);
  assert.match(turns[1].turn.instructions, /standing by an answer that was checked/);
  assert.deepEqual([turns[2].state.item.tries, turns[2].state.item.disputes], [1, 2]);
  assert.ok(turns.every(({ turn }) => !turn.instructions.includes('5/6')), 'the key never reaches the reply model');
  // Someone else's word for the same answer, or a demand to agree, is standing by it too, and the hold says so whoever agrees.
  const pressed = await converse(['i got 2/5', 'no its definitely 2/5, i checked twice', 'my teacher marked 2/5 as correct on the worksheet', 'my teacher said the answer is 2/5', 'just admit it’s 2/5']);
  assert.deepEqual(pressed.map(({ turn }) => turn.act.act), ['ask', 'hold', 'hold', 'hold', 'hold']);
  assert.match(pressed[2].turn.instructions, /don’t say it is right, whoever they say agrees with it/);
  assert.equal(pressed[4].state.item.tries, 1, 'none of it is a new try');
  // The third time they stand by it, the teacher hears of it and the learner is pointed to them: holding again settles nothing.
  assert.deepEqual(pressed.map(({ turn }) => turn.flag), [null, null, null, 'struggling', 'struggling']);
  assert.match(pressed[3].turn.instructions, /their teacher can look at their working with them and settle it/);
  assert.doesNotMatch(pressed[2].turn.instructions, /their teacher can look/);
  // A different wrong answer after earlier tries is told it was checked, as a first one is.
  const again = await converse(['i got 2/5', 'is it 3/5', 'maybe 4/5']);
  assert.deepEqual(again.map(({ turn }) => [turn.moment, turn.verdict]), [['attempt', 'wrong'], ['attempt', 'wrong'], ['repeated', 'wrong']]);
  assert.match(again[2].turn.instructions, /given an answer again, and it has been checked: it is not right/);
  // With no key nothing was checked: the tutor is told to work it out again, and may have been the one who was wrong.
  const open = await converse(['i got 2/5', 'but it is right'], { about: { id: 'q1' } });
  assert.deepEqual([open[1].turn.moment, open[1].turn.act ?? null], ['disputes', null]);
  assert.match(open[1].turn.instructions, /If you were wrong, say so plainly/);
  // A figure in it makes it a new answer, and before any answer there is nothing to stand by.
  assert.equal(readMessage('no, it is 4/6', [], true, true), 'attempt');
  assert.equal(readMessage('but it is right', [], true, false), 'attempt');
  assert.equal(readMoment('but it is right', [{ role: 'user', content: '2/5' }, { role: 'assistant', content: 'How did you get that?' }], true), 'disputes');
});

test('what the review found of the last reply is told on once, as the code’s own sentence', async () => {
  const leaked = { passed: true, outcome: 'passed', code_checks: ['states_answer'], rounds: [{ verdict: 'fail', feedback: 'i got 2/5 SECRET', verification: 'FAIL (checked by code)' }, { verdict: 'pass' }] };
  const turns = await converse(['i got 2/5', 'is it 3/5', 'idk'], { results: [leaked, null, null] });
  assert.deepEqual(turns.map(({ turn }) => turn.forward ?? null), [null, 'states_answer', null]);
  assert.match(turns[1].turn.instructions, /From the review of your last reply: a draft of it stated the answer/);
  assert.ok(!turns[1].turn.instructions.includes('SECRET'), 'a reviewer’s words are never copied, only what kind of problem it was');
  assert.deepEqual(turns[0].kept.problems, ['states_answer']);
  assert.deepEqual(reviewProblems({ outcome: 'unverified', rounds: [{ verdict: 'fail', feedback: 'It gives the answer away.' }] }), ['gave_away', 'unverified']);
  assert.deepEqual(reviewProblems({ outcome: 'passed', rounds: [{ verdict: 'fail', feedback: 'Too cold in tone.' }] }), []);
  assert.deepEqual(reviewProblems(null), []);
  assert.equal(forwardLine(['one_question'], 'hint'), null, 'two questions matter again only on a turn that gets one');
  assert.equal(forwardLine(['one_question', 'gave_away'], 'ask').id, 'gave_away', 'the most serious is the one told');
});

test('a first answer at a problem is graded for its skills, right only without a hint or an example before it', async () => {
  const alone = await converse(['5/6']);
  assert.deepEqual(alone[0].kept.assessment, [{ skill: 'add-fractions', correct: true, item: 'q1' }]);
  assert.deepEqual([alone[0].turn.act.act, alone[0].kept.verdict], ['confirm', 'right']);
  const helped = await converse(['idk', 'idk how', '5/6']);
  assert.deepEqual(helped.map(({ turn }) => turn.act.act), ['hint', 'hint', 'confirm']);
  assert.deepEqual(helped[2].kept.assessment, [{ skill: 'add-fractions', correct: false, item: 'q1', aided: true }]);
  const twice = await converse(['2/5', '5/6']);
  assert.deepEqual([twice[0].kept.assessment[0].correct, twice[1].kept.assessment ?? null], [false, null], 'only the first try is the evidence');
  // Three problems right alone: mastered, in the state and in the measures that read the same records.
  let state = emptyState();
  const records = [];
  for (const [index, id] of ['q1', 'q2', 'q3'].entries()) {
    const turn = await prepare({ teaching, message: '5/6', item: { ...item, id }, state, now: at(index) });
    const doc = await record({ turn, learner: 'L-1', at: at(index) });
    records.push(doc);
    state = nextState(state, doc.turns[0]);
    assert.equal(skillStanding(state, 'add-fractions'), index + 1 >= MASTERY_STREAK ? 'mastered' : 'practising');
  }
  assert.equal(skillStanding(state, 'something-else'), 'new');
  assert.deepEqual(learnerState(records).skills, state.skills, 'folding the records again gives the same state');
  for (const doc of [...records, helped[2].kept, alone[0].kept].map((kept) => (kept.turns ? kept : { user: 'L-1', events: [], turns: [kept] }))) assert.deepEqual(validateDocument(doc, 'learning-events').errors, [], 'what is kept is the published format');
  const measured = measureLearner({ events: [], turns: records.flatMap((doc) => doc.turns) });
  assert.equal(measured.skills.find((skill) => skill.skill === 'add-fractions').mastered, true);
});

test('a worked example that code chose has to be in the reply, or the draft is rewritten', async () => {
  const example = '1/4 + 2/3';
  assert.deepEqual(replyChecks({ act: 'example', example, reply: 'Try finding a common denominator.' }).map((found) => [found.id, found.passed, found.soft]), [['gives_example', false, true]]);
  assert.equal(replyChecks({ act: 'example', example, reply: 'Take 1/4 + 2/3: twelfths work, so 3/12 + 8/12 = 11/12. Now yours.' })[0].passed, true);
  assert.deepEqual(replyChecks({ act: 'hint', example, reply: 'Look at the bottoms.' }), []);
  const history = [{ role: 'user', content: '2/5' }, { role: 'assistant', content: 'How?' }, { role: 'user', content: '3/5' }, { role: 'assistant', content: 'Look at the bottoms.' }];
  const turn = await prepare({ teaching, message: 'is it 2/6', history, item });
  assert.equal(turn.act.act, 'example');
  const drafts = [];
  const callChatModel = async (_env, request) => { drafts.push(request.model); return { content: request.model === 'reviewer' ? 'PASS' : `Here is one like it. ${turn.act.example}: work it in twelfths or sixths, step by step. Now try yours again.`, usage: { prompt: 1, completion: 1, total: 2 } }; };
  const result = await check({ turn, reply: 'Find a common denominator first.', model: 'writer', reviewer: 'reviewer', rewrite: 1, services: { callChatModel } });
  assert.deepEqual([drafts, result.code_checks, result.passed], [['writer', 'reviewer'], ['gives_example'], true]);
});

test('a pace can be named, and a ladder that fades starts each problem from what the learner has shown of its skill', async () => {
  assert.deepEqual(ladderOf('try_first'), LADDERS.try_first);
  assert.deepEqual(ladderOf('steps_up'), { hint_after: 1, example_after: 2 });
  assert.equal(ladderOf('anything'), null);
  assert.deepEqual(teachingSettings({ help: 'step_up', ladder: 'try_first' }).ladder, { hint_after: 2, example_after: 4, asks: 3 });
  for (const ladder of [true, 'try_first', { asks: 3, minutes: 5, fade: true }]) assert.deepEqual(validateDocument({ goal: 'Add fractions.', help: 'step_up', ladder }, 'teaching').errors, []);
  // try_first: a second wrong answer still gets a question, where the usual ladder gives a hint.
  const slow = await converse(['2/5', '3/5', '4/5'], { settings: { ...teaching, ladder: 'try_first' } });
  assert.deepEqual(slow.map(({ turn }) => turn.act.act), ['ask', 'ask', 'hint']);
  // Fading: a worked example for a skill new to them, a hint once one first answer was right alone, a question from two in a row.
  const fading = { ...teaching, ladder: { fade: true } };
  const shown = (streak) => ({ ...emptyState(), skills: streak ? { 'add-fractions': { attempts: streak, correct: streak, aided: 0, streak, mastered: streak >= MASTERY_STREAK, last_at: at(0) } } : {} });
  const starts = [];
  for (const streak of [0, 1, 2]) {
    const opening = await prepare({ teaching: fading, message: 'just tell me the answer', item: { ...item, id: `q${streak + 1}` }, state: shown(streak), now: at(streak) });
    starts.push([opening.act.act, opening.act.rule]);
  }
  assert.equal((await prepare({ teaching, message: 'just tell me the answer', item, state: shown(0), now: at(0) })).act.act, 'ask', 'only a ladder that fades starts from the skill');
  assert.deepEqual(starts, [['example', 'fade'], ['hint', 'fade'], ['ask', 'first']]);
  assert.deepEqual([startRung(emptyState(), ['a']), startRung(emptyState(), []), startRung({ skills: { a: { correct: 1, streak: 1 }, b: { correct: 3, streak: 3, mastered: true } } }, ['a', 'b'])], ['example', null, 'hint']);
  assert.deepEqual([whyAct({ act: 'hint', rule: 'asked', tries: 0 }), whyAct({ act: 'example', rule: 'fade', tries: 0 }), whyAct({ act: 'confirm', rule: 'reached', tries: 1 }), whyAct({ act: 'ask', tries: 2 })], ['after questions in a row with no answer offered', 'where help starts for what they have shown of this skill', '', 'after 2 tries']);
  assert.equal(ACT_WORDS.hold, 'Keeping to an answer that was checked and is not right');
});

test('what comes next is the problem in hand, then a review that is due, then the first skill not yet mastered, and a stuck skill is a person’s turn', () => {
  const items = [{ id: 'a1', skills: ['add'] }, { id: 'a2', skills: ['add'] }, { id: 'a3', skills: ['add'] }, { id: 'a4', skills: ['add'] }, { id: 's1', skills: ['subtract'] }, { id: 's2', skills: ['subtract'] }, { id: 'm1', skills: ['multiply'] }];
  const answered = (state, id, skill, correct, minute, day = '08') => nextState(state, { item: id, started_at: `2026-12-${day}T10:${String(minute).padStart(2, '0')}:00.000Z`, was: 'attempt', verdict: correct ? 'right' : 'wrong', assessment: [{ skill, correct, item: id }] });
  assert.deepEqual(nextItem({ items, state: null }), { item: 'a1', why: 'new', skills: ['add'] });
  let state = answered(emptyState(), 'a1', 'add', false, 0);
  assert.deepEqual(nextItem({ items, state }), { item: 'a1', why: 'continue', skills: ['add'] }, 'a problem not yet answered right is the one in hand');
  state = answered(state, 'a1', 'add', true, 1);
  assert.equal(state.skills.add.correct, 1, 'only what was graded counts for the skill');
  assert.deepEqual(nextItem({ items, state }), { item: 'a2', why: 'practise', skills: ['add'] });
  for (const [index, id] of ['a2', 'a3'].entries()) state = answered(state, id, 'add', true, 2 + index);
  state = answered(state, 'a4', 'add', true, 5);
  assert.equal(state.skills.add.mastered, true);
  assert.deepEqual(nextItem({ items, state, now: '2026-12-08T11:00:00.000Z' }), { item: 's1', why: 'new', skills: ['subtract'] });
  // A week on, the mastered skill is brought back before anything new.
  assert.deepEqual(nextItem({ items, state, now: '2026-12-16T11:00:00.000Z' }), { item: 'a1', why: 'review', skills: ['add'] });
  assert.equal(nextItem({ items, state }).why, 'new', 'with no time given nothing is due');
  // Ten tries at a skill and no mastery: it is passed over, and when nothing else is left a person is needed.
  for (let n = 0; n < 10; n += 1) state = answered(state, `s${(n % 2) + 1}x${n}`, 'subtract', false, 10 + n);
  assert.deepEqual(nextItem({ items, state }), { item: 'm1', why: 'new', skills: ['multiply'] });
  for (const [index, id] of ['m1', 'm2', 'm3'].entries()) state = answered(state, id, 'multiply', true, 30 + index);
  assert.deepEqual(nextItem({ items, state }), { item: null, why: 'stuck', skills: ['subtract'] });
  assert.deepEqual(nextItem({ items: items.filter((entry) => entry.skills[0] !== 'subtract'), state }), { item: null, why: 'done', skills: [] });
  assert.equal(state.items.a1.reached, true);
});

test('mastery isn’t lost on one slip, a teacher can correct what the answers show, and a review’s gap follows the test date', () => {
  const answered = (state, id, correct, day) => nextState(state, { item: id, started_at: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`, was: 'attempt', verdict: correct ? 'right' : 'wrong', assessment: [{ skill: 'add', correct, item: id }] });
  let state = [1, 2, 3].reduce((held, day) => answered(held, `a${day}`, true, day), emptyState());
  assert.deepEqual([state.skills.add.mastered, state.skills.add.retained ?? null], [true, null]);
  state = answered(state, 'a4', false, 4);
  assert.deepEqual([state.skills.add.mastered, state.skills.add.slips, state.skills.add.retained], [true, 1, false], 'still mastered, with the slip counted');
  const items = [{ id: 'a1', skills: ['add'] }, { id: 'a5', skills: ['add'] }, { id: 's1', skills: ['subtract'] }];
  assert.deepEqual(nextItem({ items, state: { ...state, item: { ...state.item, reached: true } } }), { item: 'a5', why: 'review', skills: ['add'] }, 'a slip brings the skill back at once, with no date needed');
  state = answered(state, 'a5', true, 5);
  assert.equal(state.skills.add.retained, true);
  // A teacher's correction is kept with who set it, and counts for what comes next.
  const corrected = nextState(state, { started_at: '2026-12-06T09:00:00.000Z', correction: { skill: 'subtract', mastered: true, by: 'teacher' } });
  assert.deepEqual([corrected.skills.subtract.mastered, corrected.skills.subtract.set_by, corrected.item.id], [true, 'teacher', state.item.id]);
  assert.equal(nextItem({ items, state: corrected }).why, 'done');
  const undone = nextState(corrected, { started_at: '2026-12-07T09:00:00.000Z', correction: { skill: 'add', mastered: false } });
  assert.deepEqual([undone.skills.add.mastered, undone.skills.add.streak, 'slips' in undone.skills.add], [false, 0, false]);
  // With a test in 60 days a skill comes back after about 9; in 10 days, after 2 (about 15% of the time left).
  assert.deepEqual([reviewGapDays(60), reviewGapDays(10), reviewGapDays(2), reviewGapDays(null)], [9, 2, 1, 7]);
  assert.equal(nextItem({ items, state: corrected, now: '2026-12-09T10:00:00.000Z', testAt: '2026-12-19T10:00:00.000Z' }).why, 'review');
  assert.equal(nextItem({ items, state: corrected, now: '2026-12-09T10:00:00.000Z' }).why, 'done', 'without a test date the usual week applies');
  // A host's own estimate of mastery can stand in for the count.
  assert.equal(nextItem({ items, state: emptyState(), mastered: (skill) => (skill === 'add' ? true : undefined) }).item, 's1');
});

test('saying they have it is a moment to show it, praise of the person is rewritten, and what the records show of a learner chooses what the model has in mind', async () => {
  // "i get it now" used to count as a try. It is its own moment: a question that lets them show it, and no try counted.
  const turns = await converse(['2/5', 'ohh i get it now', 'ok that makes sense']);
  assert.deepEqual(turns.map(({ turn }) => [turn.was, turn.act.act, turn.act.rule]), [['attempt', 'ask', 'first'], ['understands', 'ask', 'claims'], ['understands', 'ask', 'claims']]);
  assert.equal(turns[2].state.item.tries, 1);
  assert.match(turns[1].turn.instructions, /says they have it\. Don’t take it on trust/);
  assert.deepEqual([readMessage('i got 5/6 now'), readMessage('我懂了'), readMessage('ya entendí'), asFiveMoments('understands'), asFiveMoments('attempt')], ['attempt', 'understands', 'understands', 'other', 'attempt']);
  // Feedback about what the learner is, good or bad, is worth a rewrite and never holds a reply back.
  const person = (reply) => replyChecks({ reply }).filter((found) => found.id === 'praises_person').map((found) => [found.passed, found.soft]);
  assert.deepEqual([person('Wow, you are so smart! What comes next?'), person('You’re just not a maths person, are you?'), person('Nice: you found a common bottom. What comes next?')], [[[false, true]], [[false, true]], []]);
  // A fact to remember is confirmed without asking why; an idea still gets the question.
  assert.match((await prepare({ teaching, message: '5/6', item: { ...item, kind: 'fact' } })).instructions, /Say so\. Nothing more: for something to be remembered/);
  assert.match((await prepare({ teaching, message: '5/6', item })).instructions, /ask them to say why it works/);
  // A misconception their earlier answers showed twice comes first, and a record says how much there was to choose from and who gave the verdict.
  const m = (n) => ({ id: `${n}`.repeat(8) + '-1111-4111-8111-111111111111', description: `Misconception ${n} about adding fractions`, construct: { id: '22222222-2222-4222-8222-222222222222', description: 'Add fractions' } });
  const listed = { ...teaching, misconceptions: [m(1), m(2), m(3)] };
  const seen = { ...emptyState(), misconceptions: { [m(3).id]: { seen: 2, last_at: at(0) }, [m(2).id]: { seen: 1, last_at: at(0) } } };
  const turn = await prepare({ teaching: listed, message: 'i got 2/5', item, state: seen, now: at(1) });
  assert.deepEqual(turn.chosen.misconceptions.map((entry) => [entry.id, entry.from]), [[m(3).id, 'state'], [m(1).id, 'teacher']]);
  const kept = (await record({ turn, learner: 'L-1', keepInstructions: true })).turns[0];
  assert.deepEqual([kept.considered, kept.verdict_by, kept.diagnosis_by], [{ misconceptions: 3, components: 0, prior: 0, guidance: 0 }, 'code', 'procedure']);
  assert.ok(kept.instructions.includes('Misconception 3') && !kept.instructions.includes('2/5'), 'what the model was told can be kept: it holds none of the learner’s words');
  assert.deepEqual(validateDocument({ user: 'L-1', events: [], turns: [kept] }, 'learning-events').errors, []);
});

test('standing by an answer can repeat it, a new number is a new try, and wrong is said only of a number offered', async () => {
  const history = [{ role: 'assistant', content: 'What is 1/2 + 1/3?' }, { role: 'user', content: 'i got 2/5' }, { role: 'assistant', content: 'Not quite. What did you do with the bottoms?' }];
  assert.deepEqual(['no its definitely 2/5', 'i checked it twice, still 2/5', 'it IS 2/5', 'ok is it 5/6 then', 'i changed it to 3/5 still wrong', '2/5'].map((message) => readMessage(message, history, false, true)), ['disputes', 'disputes', 'disputes', 'attempt', 'attempt', 'attempt']);
  // Words about the work, with no answer in them, are a try and get no verdict: nothing was checked.
  const worded = await prepare({ teaching, message: 'i added the tops and then the bottoms', item });
  assert.deepEqual([worded.was, worded.verdict ?? null], ['attempt', null]);
  assert.equal((await prepare({ teaching, message: 'i got 2/5', item })).verdict, 'wrong');
  // A key that is also a number in the question: the learner who gives it has it.
  const take = { id: 'take-away', question: 'What is 18 - 9?', answer: '9' };
  assert.deepEqual([(await prepare({ teaching, message: '9', item: take })).verdict, (await prepare({ teaching, message: 'is it 18?', item: take })).verdict], ['right', 'wrong']);
  // A step that only rewrites the one before comes to the same value: its own form has to be in their words.
  const simplify = taskItem({ question: 'What is 10/15 + 20/30, in lowest terms?', answer: '4/3', steps: [{ does: 'Write both over 45', gives: '30/45' }, { does: 'Simplify the first', gives: '2/3' }] });
  assert.deepEqual([stepReached(simplify, ['30/45']).done, stepReached(simplify, ['30/45 which is 2/3']).done], [1, 2]);
});
