// validate's suggestions for a graph that runs but can't do what was meant: a path or function that
// can't work, the answer key where a model or reader sees it, a rule only instructions hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestGraph } from '../src/agents/suggestions.js';
import { FUNCTION_NAMES } from '../src/agents/expression.js';

const codes = (graph) => suggestGraph(graph).map((item) => [item.code, item.node]);
const graph = (...nodes) => ({ entry: 'in', nodes: [{ id: 'in', type: 'input', next: nodes[0]?.id }, ...nodes] });

test('input is the message text: a field of it is named, in a Branch case, a field or a template', () => {
  const found = suggestGraph(graph(
    { id: 'route', type: 'condition', config: { cases: [{ when: "contains(input.message, 'refund')", to: 'out' }], default: 'out' } },
    { id: 'pick', type: 'condition', config: { field: 'input.subject', op: '==', value: 'x' }, branches: { true: 'out', false: 'out' } },
    { id: 'out', type: 'output', config: { text: '{{input.text}}' } }
  ));
  assert.deepEqual(found.map((item) => [item.code, item.node]), [['input_field', 'route'], ['input_field', 'pick'], ['input_field', 'out']]);
  assert.match(found[0].message, /reads input\.message, but input is the message's text.*context\.<name>/);
  assert.deepEqual(codes(graph({ id: 'out', type: 'output', config: { text: "{{ contains(input, 'refund') ? 'billing' : context.label }}" } })), [], 'input itself and context fields are fine');
});

test('a function expressions don’t have is named, with the ones they do', () => {
  const [item] = suggestGraph(graph({ id: 'route', type: 'condition', config: { cases: [{ when: "includes(input, 'x')", to: 'out' }], default: 'out' } }, { id: 'out', type: 'output', config: { text: 'x' } }));
  assert.equal(item.code, 'unknown_function');
  assert.match(item.message, /calls includes\(\), which expressions don't have, so the run stops/);
  for (const name of ['contains', 'lower', 'default']) assert.ok(FUNCTION_NAMES.includes(name) && item.message.includes(name));
});

test('the answer key is named where a model or the reader sees it, not where only VETTING’s reviewer does', () => {
  assert.deepEqual(codes(graph(
    { id: 'tutor', type: 'llm', config: { model: 'm', system: 'Help with {{context.question}}. Key: {{context.answer_key}}' }, next: 'out' },
    { id: 'out', type: 'output', config: { text: 'The answer is {{context.answer_key}}', data: { key: '{{context.answer_key}}' } } }
  )), [['answer_key_seen', 'tutor'], ['answer_key_seen', 'out']]);
  assert.deepEqual(codes(graph(
    { id: 'tutor', type: 'vetting', config: { mode: 'full', model: 'm', question: '{{context.question}}', answer_key: '{{context.answer_key}}', explanation: 'Uses {{context.answer_key}}' }, next: 'out' },
    { id: 'gate', type: 'condition', config: { expr: 'input == context.answer_key' }, branches: { true: 'out', false: 'out' } },
    { id: 'out', type: 'output', config: { text: '{{tutor.content}}', data: { key: '{{context.answer_key}}' } } }
  )), [], 'the reviewer’s fields, a Branch and the app’s data are fine');
  assert.deepEqual(codes(graph({ id: 'tutor', type: 'vetting', config: { mode: 'simple', model: 'm', chat_prompt: 'The key is {{context.answer_key}}' }, next: 'out' }, { id: 'out', type: 'output', config: { text: 'x' } })), [['answer_key_seen', 'tutor']], 'VETTING’s reply instructions reach the reply model');
  // A step built as a reviewer, returning a verdict that no reader sees, judges by the key; shown, it leaks it.
  const review = { id: 'review', type: 'llm', config: { model: 'm', system: 'Check the draft against {{context.answer_key}}.', outputs: [{ name: 'passed', type: 'boolean' }, { name: 'feedback', type: 'string' }] }, next: 'out' };
  assert.deepEqual(codes(graph(review, { id: 'out', type: 'output', config: { text: 'Checked.' } })), [], 'a reviewer');
  assert.deepEqual(codes(graph(review, { id: 'out', type: 'output', config: { text: '{{review.json.feedback}}' } })), [['answer_key_seen', 'review']], 'its words reach the reader');
});

test('a rule against giving the answer that only instructions hold is named, unless a check reviews replies', () => {
  const tutor = (system) => ({ id: 'tutor', type: 'llm', config: { model: 'm', system }, next: 'out' });
  const out = { id: 'out', type: 'output', config: { text: '{{tutor.content}}' } };
  for (const system of ['Never give the student the final answer.', 'Do not reveal solutions; guide them.', 'You must not just hand them the answer.']) {
    assert.deepEqual(codes(graph(tutor(system), out)), [['answer_rule_unchecked', 'tutor']], system);
  }
  for (const system of ['If you don’t know the answer, say so and tell them where to look.', 'Answer from the syllabus and cite it.']) {
    assert.deepEqual(codes(graph(tutor(system), out)), [], system);
  }
  const reviewed = { id: 'check', type: 'vetting', config: { mode: 'simple', model: 'm', draft: '{{tutor.content}}' } };
  assert.deepEqual(codes(graph(tutor('Never give the final answer.'), reviewed, out)), []);
  const screened = { id: 'check', type: 'guardrail', config: { checks: ['custom'], policy: 'No final answers.', model: 'm' } };
  assert.deepEqual(codes(graph(tutor('Never give the final answer.'), screened, out)), []);
});

test('viable-engine validate gives the same suggestions for an agent file and a package’s agents', async () => {
  const { validateDocument } = await import('../src/validate.js');
  const graph = { entry: 'in', nodes: [{ id: 'in', type: 'input', next: 'route' }, { id: 'route', type: 'condition', config: { cases: [{ when: "contains(input.message, 'refund')", to: 'out' }], default: 'out' } }, { id: 'out', type: 'output', config: { text: 'x' } }] };
  const agent = validateDocument({ format: 'viable.agent', format_version: 1, name: 'Labels', graph });
  assert.deepEqual(agent.errors, []);
  assert.equal(agent.suggestions.length, 1);
  assert.match(agent.suggestions[0], /^\$\.graph: "route" reads input\.message, but input is the message's text/);
  const { validateDocument: harnessOnly } = await import('../../harness/src/validate.js');
  assert.deepEqual(harnessOnly({ format: 'viable.agent', format_version: 1, name: 'Labels', graph }).suggestions, [], 'the Harness alone has no graph checks');
});

test('a value a Values step or an LLM’s named outputs don’t make is named, with what they do make', () => {
  const found = suggestGraph(graph(
    { id: 'pick', type: 'transform', config: { values: [{ name: 'label', value: 'x' }] }, next: 'grade' },
    { id: 'grade', type: 'llm', config: { model: 'm', outputs: [{ name: 'score', type: 'number' }] }, next: 'out' },
    { id: 'out', type: 'output', config: { text: '{{pick.label}} {{grade.json.feedback}} {{grade.json.score}} {{grade.content}}' } }
  ));
  assert.deepEqual(found.map((item) => [item.code, item.node]), [['missing_output', 'out'], ['missing_output', 'out']]);
  assert.match(found[0].message, /reads pick\.label, which "pick" doesn't make, so it is always empty\. "pick" makes nothing yet: its values go in output/);
  assert.match(found[1].message, /reads grade\.json\.feedback, which "grade" doesn't make.*"grade" makes json\.score\./);
  assert.deepEqual(codes(graph({ id: 'pick', type: 'transform', config: { output: { label: 'x' } }, next: 'out' }, { id: 'out', type: 'output', config: { text: '{{pick.label}}' } })), []);
});
