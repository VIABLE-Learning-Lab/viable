/**
 * Suggestions for a graph that passes validation: values that can't be what was meant (input.message,
 * a function expressions don't have, a value a Values step or an LLM's named outputs don't make), the answer key where a model or reader sees it, a rule against
 * giving answers that only instructions hold, and what is harder to read or change than it needs to be
 * (numbered copies a list would hold, copied steps, a && b || c as a choice, very long expressions).
 * Never errors: validate returns them beside valid: true, and the editor shows the same ones
 * (agentSuggestions.ts in the portal).
 */

import { FUNCTION_NAMES, parseExpression, templateExpressions } from './expression.js';

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
// "image_prompt_2" → ["image_prompt", 2]; "imageTwo" → ["image", 2]; "image" → ["image", 1].
function numbered(name) {
  const digits = /^(.*?[A-Za-z])_?(\d{1,2})$/.exec(name);
  if (digits) return [digits[1], Number(digits[2])];
  const word = /^(.*?[a-z])(One|Two|Three|Four|Five|Six)$/.exec(name) || /^(.*?)_(one|two|three|four|five|six)$/.exec(name);
  if (word) return [word[1], NUMBER_WORDS[word[2].toLowerCase()]];
  return [name, 1];
}

// Names that are copies of one another: at least two sharing a stem, one numbered 2 or more.
function copies(names) {
  const groups = new Map();
  for (const name of names) {
    const [stem, n] = numbered(name);
    if (!groups.has(stem)) groups.set(stem, []);
    groups.get(stem).push({ name, n });
  }
  return [...groups.values()].filter((group) => group.length > 1 && group.some((item) => item.n > 1)).map((group) => group.map((item) => item.name));
}

const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const BOOLEAN_OPS = new Set(['==', '!=', '===', '!==', '<', '>', '<=', '>=', '&&', '||']);
const yieldsBoolean = (node) => (node.kind === 'binary' && BOOLEAN_OPS.has(node.op)) || (node.kind === 'unary' && node.op === '!') || (node.kind === 'literal' && typeof node.value === 'boolean') || (node.kind === 'group' && yieldsBoolean(node.expr));

// a && b || c where b is a value, not a test: it means "b if a, else c", but gives c when b is empty.
function choiceIdioms(node, found = { count: 0 }) {
  if (!node || typeof node !== 'object') return found;
  if (node.kind === 'binary' && node.op === '||' && node.left.kind === 'binary' && node.left.op === '&&' && !yieldsBoolean(node.left.right)) found.count += 1;
  for (const child of [node.operand, node.left, node.right, node.expr, node.object, node.index, node.test, node.then, node.otherwise, ...(node.args || []), ...(node.items || []), ...(node.entries || []).map((entry) => entry[1])]) choiceIdioms(child, found);
  return found;
}

// How long an expression's code is, quoted text not counted: a long message is not a long calculation.
const codeLength = (expr) => expr.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '""').length;

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => strings(item, out));
  return out;
}

// Every expression a step's config holds: {{ }} in its text, and a Branch's or Loop's own conditions.
function expressionsOf(cfg) {
  const found = [];
  for (const text of strings(cfg)) for (const { expr } of templateExpressions(text)) found.push(expr);
  for (const key of ['expr', 'while']) if (typeof cfg[key] === 'string') found.push(cfg[key]);
  if (Array.isArray(cfg.cases)) for (const item of cfg.cases) if (typeof item?.when === 'string') found.push(item.when);
  return found;
}

// The paths an expression reads, such as ["input", "message"].
function pathsOf(node, found = []) {
  if (!node || typeof node !== 'object') return found;
  if (node.kind === 'path') found.push(node.path);
  for (const child of [node.operand, node.left, node.right, node.expr, node.object, node.index, node.test, node.then, node.otherwise, ...(node.args || []), ...(node.items || []), ...(node.entries || []).map((entry) => entry[1])]) pathsOf(child, found);
  return found;
}

// A rule against giving the answer, written in a model's instructions.
const ANSWER_RULE = /\b(never|don['’]?t|do not|must not|mustn['’]?t|should not|shouldn['’]?t|avoid)\b[^.\n]{0,60}\b(give|giving|reveal|revealing|tell|telling|state|stating|share|sharing|provide|providing|hand)\b[^.\n]{0,40}\b(answers?|solutions?)\b/i;
// What a step's model or reader sees. A VETTING step's answer key, worked solution, key concepts,
// reviewer instructions and reference go to its reviewer only.
const REVIEWER_ONLY = new Set(['answer_key', 'explanation', 'key_concepts', 'verification_prompt', 'reference']);
const seenBy = (node) => {
  const cfg = node.config || {};
  if (['llm', 'agent', 'router'].includes(node.type)) return cfg;
  if (node.type === 'vetting') return Object.fromEntries(Object.entries(cfg).filter(([key]) => !REVIEWER_ONLY.has(key)));
  if (node.type === 'output') return { text: cfg.text };
  if (node.type === 'speech') return { text: cfg.text };
  return null;
};
const readsAnswerKey = (value) => expressionsOf(value).some((expr) => /\banswer_(key|accepts)\b/.test(expr));

export function suggestGraph(graph) {
  const suggestions = [];
  const nodes = (Array.isArray(graph?.nodes) ? graph.nodes : []).filter((node) => node && typeof node.id === 'string');
  const checked = nodes.some((node) => node.type === 'vetting' || (node.type === 'guardrail' && Array.isArray(node.config?.checks) && node.config.checks.includes('custom')));
  // A step that returns a verdict, read by no Reply or Speech step, is a reviewer: the answer key is its
  // to judge by, as a VETTING reviewer's is.
  const shown = new Set(nodes.filter((node) => node.type === 'output' || node.type === 'speech').flatMap((node) => expressionsOf({ text: node.config?.text }).flatMap((expr) => {
    try { return pathsOf(parseExpression(expr)).map((path) => path[0]); } catch { return []; }
  })));
  const reviewer = (node) => node.type === 'llm' && Array.isArray(node.config?.outputs) && node.config.outputs.some((item) => item?.type === 'boolean') && !shown.has(node.id);
  // What a Values step or an LLM's named outputs make, as their authors declared it.
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const declared = (path) => {
    const source = byId.get(path[0]);
    const cfg = source?.config || {};
    if (source?.type === 'transform' && path.length > 1) {
      const names = cfg.output && typeof cfg.output === 'object' && !Array.isArray(cfg.output) ? Object.keys(cfg.output) : [];
      return names.includes(path[1]) ? null : { field: path[1], has: names, how: 'its values go in output, as {"name": "{{ … }}"}' };
    }
    if (source?.type === 'llm' && path[1] === 'json' && path.length > 2) {
      const names = Array.isArray(cfg.outputs) ? cfg.outputs.map((item) => item?.name).filter((name) => typeof name === 'string') : [];
      return names.includes(path[2]) ? null : { field: `json.${path[2]}`, has: names.map((name) => `json.${name}`), how: 'named outputs go in outputs, as [{"name": …, "type": …}]' };
    }
    return null;
  };
  for (const node of nodes) {
    const cfg = node.config || {};
    // Values that can't be what was meant, and checks the step's own words ask for.
    const inputFields = new Set();
    const unknown = new Set();
    const missing = new Map();
    for (const expr of expressionsOf(cfg)) {
      let tree;
      try { tree = parseExpression(expr); } catch (error) {
        const name = /Unknown function "([^"]+)"/.exec(error?.message || '')?.[1];
        if (name) unknown.add(name);
        continue;
      }
      for (const path of pathsOf(tree)) {
        if (path[0] === 'input' && path.length > 1) inputFields.add(path.join('.'));
        const gap = declared(path);
        if (gap) missing.set(`${path[0]}.${gap.field}`, { step: path[0], ...gap });
      }
    }
    if (node.type === 'condition' && typeof cfg.field === 'string' && /^input\./.test(cfg.field)) inputFields.add(cfg.field);
    for (const field of inputFields) suggestions.push({ code: 'input_field', node: node.id, message: `"${node.id}" reads ${field}, but input is the message's text, so ${field} is always empty. Write input for the text; fields an app sends with the run are context.<name>.` });
    for (const [path, gap] of missing) suggestions.push({ code: 'missing_output', node: node.id, message: `"${node.id}" reads ${path}, which "${gap.step}" doesn't make, so it is always empty. ${gap.has.length ? `"${gap.step}" makes ${list(gap.has)}.` : `"${gap.step}" makes nothing yet: ${gap.how}.`}` });
    if (unknown.size) suggestions.push({ code: 'unknown_function', node: node.id, message: `"${node.id}" calls ${list([...unknown].map((name) => `${name}()`))}, which expressions don't have, so the run stops at this step. They have: ${[...FUNCTION_NAMES].sort().join(', ')}.` });
    const seen = seenBy(node);
    if (seen && !reviewer(node) && readsAnswerKey(seen)) {
      suggestions.push({ code: 'answer_key_seen', node: node.id, message: node.type === 'output' || node.type === 'speech'
        ? `"${node.id}" puts the answer key in what the reader gets. Put it in the Reply's data for your app, or leave it to a VETTING step's Answer key, which only its reviewer sees.`
        : `"${node.id}" gives its model the answer key, so a reply can repeat it. Put the key in a VETTING step's Answer key instead: only its reviewer sees it.` });
    }
    if (!checked && ['llm', 'agent'].includes(node.type) && typeof cfg.system === 'string' && ANSWER_RULE.test(cfg.system)) {
      suggestions.push({ code: 'answer_rule_unchecked', node: node.id, message: `"${node.id}" is told not to give the answer, and only its instructions say so: a model can still give it. A VETTING step after it reviews each reply against that rule and rewrites one that breaks it, with the question's answer key when your app has one.` });
    }
    const fields = node.type === 'llm' && Array.isArray(cfg.outputs) ? cfg.outputs.map((o) => o?.name).filter((name) => typeof name === 'string')
      : node.type === 'transform' && cfg.output && typeof cfg.output === 'object' && !Array.isArray(cfg.output) ? Object.keys(cfg.output)
        : node.type === 'state' && Array.isArray(cfg.assignments) ? cfg.assignments.map((a) => a?.name).filter((name) => typeof name === 'string') : [];
    for (const group of copies(fields)) {
      const message = node.type === 'llm'
        ? `"${node.id}" returns ${list(group)}. One list output holds any number of them (each item with its own fields), and later steps go through it with a picture step's items or a For each step.`
        : `"${node.id}" keeps ${list(group)}. One list holds any number of them, read with where(), pluck() and count().`;
      suggestions.push({ code: 'numbered_copies', node: node.id, message });
    }
    let choices = 0;
    let longest = 0;
    for (const expr of expressionsOf(cfg)) {
      longest = Math.max(longest, codeLength(expr));
      try { choices += choiceIdioms(parseExpression(expr)).count; } catch { /* unknown functions are named above; the run says the rest */ }
    }
    if (choices) suggestions.push({ code: 'and_or_choice', node: node.id, message: `"${node.id}" chooses a value with "a && b || c" ${choices === 1 ? 'once' : `${choices} times`}, which gives c whenever b is empty, 0 or false. Write "a ? b : c" (or if(a, b, c)) instead.` });
    if (longest > 400) suggestions.push({ code: 'long_expression', node: node.id, message: `"${node.id}" has a ${longest}-character expression. Work it out in parts as Transform fields, each reading the ones above it by name.` });
  }
  for (const type of ['image', 'llm', 'condition', 'transform', 'state']) {
    for (const group of copies(nodes.filter((node) => node.type === type).map((node) => node.id))) {
      const how = type === 'image' ? 'One picture step with items draws every picture' : 'One For each step runs the same steps for every item';
      suggestions.push({ code: 'copied_steps', node: group[0], message: `${list(group.map((id) => `"${id}"`))} look like copies of one ${type} step. ${how}, so adding one more needs no new step.` });
    }
  }
  return suggestions.slice(0, 30);
}
