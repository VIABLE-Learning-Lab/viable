// Which knowledge bases a step searches: fixed ones, or the one each run names, and what a model
// is told about passages that come from more than one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgent } from '../src/index.js';
import { knowledgeBaseIds } from '../src/agents/engine.js';
import { describeGraphSchema, graphKnowledgeRefs, linkKnowledgeRefs, validateGraph } from '../src/agents/graph.js';
import { STEP_MANIFESTS, describeChoices } from '../src/agents/steps/index.js';

const chat = (content) => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { headers: { 'content-type': 'application/json' } });
const passage = (kb, n) => ({ text: `Loops in ${kb}.`, title: `Python ${n}`, document_id: `kd_${n}`, chunk_id: `kc_${n}`, knowledge_base_id: kb, knowledge_base_name: kb === 'kb_ug' ? 'Undergraduate Python' : 'Graduate Python' });
const search = (asked) => async (request) => { asked.push(request.knowledgeBaseIds); return request.knowledgeBaseIds.map((kb) => passage(kb, kb)); };
const knowledgeGraph = (knowledgeBases) => ({
  entry: 'search',
  nodes: [
    { id: 'search', type: 'knowledge', config: { knowledge_bases: knowledgeBases }, next: 'out' },
    { id: 'out', type: 'output', config: { text: '{{search.context}}' } }
  ]
});

test('a run names the knowledge base it searches, and searches only that one', async () => {
  const graph = knowledgeGraph(['{{context.knowledge_base}}']);
  assert.doesNotThrow(() => validateGraph(graph));
  const asked = [];
  const result = await runAgent(graph, { input: 'for loops', context: { knowledge_base: 'kb_grad' }, services: { searchKnowledge: search(asked) } });
  assert.deepEqual(asked, [['kb_grad']]);
  assert.equal(result.output.text, '[1] Python kb_grad\nLoops in kb_grad.', 'one knowledge base: no label');
  assert.deepEqual(result.steps.find((step) => step.nodeId === 'search').input.knowledge_bases, ['kb_grad'], 'the trace says which one was searched');
});

test('a run that names none stops at the step instead of searching others', async () => {
  const asked = [];
  for (const context of [null, { knowledge_base: '' }, { knowledge_base: [] }]) {
    await assert.rejects(runAgent(knowledgeGraph(['kb_ug', '{{context.knowledge_base}}']), { input: 'loops', context, services: { searchKnowledge: search(asked) } }), { code: 'knowledge_base_missing' });
  }
  assert.deepEqual(asked, []);
});

test('fixed and run-time entries mix, lists flatten, repeats count once, and six are refused', () => {
  const scope = { context: { course: 'kb_ug', courses: ['kb_ug', 'kb_grad'] } };
  assert.deepEqual(knowledgeBaseIds(['kb_shared', '{{context.course}}'], scope), ['kb_shared', 'kb_ug']);
  assert.deepEqual(knowledgeBaseIds(['{{context.courses}}', 'kb_ug'], scope), ['kb_ug', 'kb_grad']);
  assert.throws(() => knowledgeBaseIds(['{{context.many}}'], { context: { many: ['a', 'b', 'c', 'd', 'e', 'f'] } }), { code: 'too_many_knowledge_bases' });
});

test('passages from several knowledge bases each say which one they came from', async () => {
  const result = await runAgent(knowledgeGraph(['kb_ug', 'kb_grad']), { input: 'loops', services: { searchKnowledge: search([]) } });
  assert.equal(result.output.text, '[1] Python kb_ug, from the knowledge base "Undergraduate Python"\nLoops in kb_ug.\n\n[2] Python kb_grad, from the knowledge base "Graduate Python"\nLoops in kb_grad.');
});

test('an Agent step searches the knowledge base the run names, and is told when several are pooled', async () => {
  const agent = (knowledgeBases) => ({
    entry: 'helper',
    nodes: [
      { id: 'helper', type: 'agent', config: { model: 'm', tools: { knowledge_bases: knowledgeBases } }, next: 'out' },
      { id: 'out', type: 'output', config: { text: '{{helper.content}}' } }
    ]
  });
  const run = async (knowledgeBases, context) => {
    const asked = [];
    const prompts = [];
    const replies = ['{"tool": "search_knowledge", "arguments": {"query": "loops"}}', '{"final": "Done."}'];
    await runAgent(agent(knowledgeBases), { input: 'loops', context, services: { searchKnowledge: search(asked) }, fetch: async (url, init) => { prompts.push(JSON.parse(init.body)); return chat(replies.shift()); } });
    return { asked, prompts };
  };
  const one = await run(['{{context.knowledge_base}}'], { knowledge_base: 'kb_ug' });
  assert.deepEqual(one.asked, [['kb_ug']]);
  assert.doesNotMatch(one.prompts[0].messages[0].content, /searched together/);
  const both = await run(['kb_ug', 'kb_grad']);
  assert.match(both.prompts[0].messages[0].content, /They are "kb_ug", "kb_grad"\. All are searched together unless knowledge_base names one, and each passage says which it is from/);
  assert.match(both.prompts[1].messages.at(-1).content, /from the knowledge base "Graduate Python"/);
  await assert.rejects(run(['{{context.knowledge_base}}'], {}), { code: 'knowledge_base_missing' });
});

test('an Agent step with several knowledge bases can search one of them by name', async () => {
  const graph = { entry: 'helper', nodes: [{ id: 'helper', type: 'agent', config: { model: 'm', tools: { knowledge_bases: ['kb_ug', 'kb_grad'] } }, next: 'out' }, { id: 'out', type: 'output', config: { text: '{{helper.content}}' } }] };
  const run = async (wanted, services = {}) => {
    const asked = [];
    const prompts = [];
    const replies = [JSON.stringify({ tool: 'search_knowledge', arguments: { query: 'loops', knowledge_base: wanted } }), '{"final": "Done."}'];
    await runAgent(graph, { input: 'loops', services: { searchKnowledge: search(asked), ...services }, fetch: async (url, init) => { prompts.push(JSON.parse(init.body)); return chat(replies.shift()); } });
    return { asked, prompts };
  };
  const describeKnowledgeBases = async (ids) => ids.map((id) => ({ id, name: id === 'kb_ug' ? 'Undergraduate Python' : 'Graduate Python' }));
  const named = await run('graduate python', { describeKnowledgeBases });
  assert.deepEqual(named.asked, [['kb_grad']], 'by its name, in any case');
  assert.match(named.prompts[0].messages[0].content, /They are "Undergraduate Python", "Graduate Python"\. All are searched together unless knowledge_base names one/);
  const unknown = await run('PY 999', { describeKnowledgeBases });
  assert.deepEqual(unknown.asked, [], 'a name it doesn’t have searches nothing');
  assert.match(unknown.prompts[1].messages.at(-1).content, /No attached knowledge base is called "PY 999"\. They are "Undergraduate Python", "Graduate Python"\./);
  assert.deepEqual((await run('')).asked, [['kb_ug', 'kb_grad']], 'none named: all of them');
  assert.deepEqual((await run('kb_grad')).asked, [['kb_grad']], 'a host that can’t name them offers their IDs');
});

test('a package keeps a run-time entry as it is', () => {
  const graph = { entry: 's', nodes: [{ id: 's', type: 'knowledge', config: { knowledge_base_refs: ['syllabus', '{{context.knowledge_base}}'] } }] };
  assert.deepEqual(graphKnowledgeRefs(graph), ['syllabus']);
  assert.deepEqual(linkKnowledgeRefs(graph, (ref) => `kb_${ref}`).nodes[0].config.knowledge_bases, ['kb_syllabus', '{{context.knowledge_base}}']);
});

test('graph-schema says which step fits which need, naming only steps that exist', () => {
  const { choosing } = describeGraphSchema();
  const types = new Set(STEP_MANIFESTS.map((manifest) => manifest.type));
  assert.ok(choosing.rules.length && choosing.needs.length && choosing.apart.length);
  for (const { steps } of [...choosing.needs, ...choosing.apart]) for (const type of steps) assert.ok(types.has(type), type);
  const text = describeChoices();
  assert.match(text, /guardrail or vetting: A Guardrail decides whether text goes on and changes nothing/);
  assert.match(text, /Keep collections apart[^\n]*\{\{context\.knowledge_base\}\}/);
});
