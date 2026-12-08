// Which step for which need: the choices every builder makes before setting one up, for people, the
// portal's AI builder and coding agents (graph-schema, the CLI's `agents schema`). Each step's own
// `use` line holds its costs and limits; this holds what sets steps apart. Plain data, as manifests are.
export const STEP_CHOICES = Object.freeze({
  rules: Object.freeze([
    'Start from what the request requires. Give each hard requirement, something that must happen every time, a step that does it; put soft goals (warm, brief, encouraging) in instructions. Add no step just in case.',
    'A rule written only in a model’s instructions is a request the model may not follow. What a step may read is held by what it is connected to, such as the knowledge bases it searches, which no model can change. What a reply may say is held best by a step that checks it: VETTING, or a guardrail that stops it.',
    'Who reads the replies decides the checks. Learners, minors above all, or the public: screen what they send with a guardrail. Rules about what the AI may say (no answers given away, only what the sources say, a rubric to meet): VETTING on the reply. A tool for staff that drafts for a person to review needs a check only for rules that must hold every time.',
    'Take the cheapest step that meets a requirement: no chat model (Branch, Values, Knowledge, State, Fetch URL) before one call (LLM, Router, Guardrail) before several (Agent, VETTING).',
    'Readers see a reply as it is written only when an LLM or Agent step leads straight to a Reply whose text is just its {{id.content}}. A check between them makes readers wait for the whole reply, so check what people send before the answering step when waiting matters, and review the reply after it when accuracy matters more.',
    'In a course activity the platform gives the agent what the learner has open and the teacher’s How the AI helps: reply steps get the goal, standard or durable skill and how far to go as instructions, a VETTING step checks replies against them, and templates can read {{context.workspace.teaching.goal}}, {{context.workspace.teaching.help}} and {{context.workspace.teaching.standard.description}}. Build a general tutor and leave the subject, grade and answer policy to each activity.'
  ]),
  needs: Object.freeze([
    { need: 'Answer from your documents when one search is enough', steps: ['knowledge', 'llm'], how: 'A Knowledge step, then an LLM whose instructions include {{search.context}}.' },
    { need: 'Answer open questions that need several searches or whole sections', steps: ['agent'], how: 'An Agent step with the knowledge bases under tools.knowledge_bases.' },
    { need: 'Keep collections apart, such as two courses with an assignment of the same name, or undergraduate and graduate material', steps: ['knowledge', 'agent', 'condition'], how: 'One knowledge base per collection, and each run searches only its own: fixed in the step, a Branch to one Knowledge step per collection, or named per run as {{context.knowledge_base}} so one agent serves every course. Several knowledge bases in one step are searched as one pool.' },
    { need: 'Search across collections on purpose', steps: ['knowledge', 'agent'], how: 'List them in one step, up to 5. Their passages are ranked together and each names its knowledge base.' },
    { need: 'Screen or block what people send: personal data, jailbreaks, harmful content, another subject', steps: ['guardrail'], how: 'A Guardrail before the answering step; connect fail to a reply that steers back.' },
    { need: 'Make what the AI says or drafts follow rules: no answers given away, only what the sources say, a rubric or standard to meet', steps: ['vetting'], how: 'VETTING on the reply: an answer key (mode full), or a guideline with a reference; draft reviews an earlier step’s answer.' },
    { need: 'Choose a path by something an earlier step already decided: a count, a status field, a check’s result', steps: ['condition'], how: 'A Branch on that field. No model call.' },
    { need: 'Sort requests by kind when only their words tell', steps: ['router', 'llm'], how: 'A Router, or an LLM that returns the kind as a named field and a Branch on it.' },
    { need: 'A judgment, label, score or fields for later steps or the calling app', steps: ['llm', 'output'], how: 'An LLM with named outputs; the Reply step’s data returns them to the app.' },
    { need: 'Work out values or text from earlier outputs', steps: ['transform'], how: 'A Values step. No model call.' },
    { need: 'The same steps for every item of a list', steps: ['each', 'image'], how: 'A For each step; for pictures, one Image step with the list as items.' },
    { need: 'Repeat until something holds, or do independent work at once', steps: ['loop', 'parallel'], how: 'A Loop for repeats; Parallel for paths that don’t need each other.' },
    { need: 'Ask the person for a detail and carry on with the answer', steps: ['ask', 'state'], how: 'An Ask step; keep what later turns need in a State step with conversation scope.' },
    { need: 'Remember a person across conversations', steps: ['memory', 'agent'], how: 'Memory steps, or tools.memory on an Agent step.' },
    { need: 'Read one web page, or send data to an API or webhook', steps: ['http'], how: 'A Fetch URL step with the exact address. It doesn’t search the web.' },
    { need: 'Use another team’s method or another published agent', steps: ['component', 'subagent', 'agent'], how: 'A Component step for a method with a manifest; a Sub-agent step to always run another agent, or tools.agents on an Agent step to let its model decide.' },
    { need: 'Pictures, speech or recordings', steps: ['image', 'speech', 'transcribe'], how: 'Image to draw, Speech to read a reply aloud, Transcribe before the steps that use what was said.' }
  ]),
  apart: Object.freeze([
    { steps: ['guardrail', 'vetting'], difference: 'A Guardrail decides whether text goes on and changes nothing; it suits what people send. VETTING makes a reply follow your rules by reviewing it and rewriting it until it passes; it suits what the AI says. A tutor for students often has both.' },
    { steps: ['condition', 'router'], difference: 'A Branch reads a field that is already there, free and the same every time. A Router asks a model to sort the words, one model call.' },
    { steps: ['llm', 'agent'], difference: 'An LLM makes one call with what it is given and can return named fields. An Agent decides which tools to call and how often, so it is slower, costs more, varies, and returns text only.' },
    { steps: ['knowledge', 'agent'], difference: 'A Knowledge step searches once, for the query you give it. An Agent with knowledge searches, browses and reads as often as it decides.' },
    { steps: ['state', 'memory'], difference: 'State keeps values for this run or this conversation. Memory keeps facts about a person across conversations.' },
    { steps: ['loop', 'each'], difference: 'A Loop repeats by count or while a condition holds. For each goes through a list, one item at a time.' },
    { steps: ['subagent', 'agent'], difference: 'A Sub-agent step always runs the other agent. An Agent step’s tools.agents lets its model decide whether to.' }
  ])
});

/** The choices as plain lines, for a builder's instructions and the CLI. */
export function describeChoices(choices = STEP_CHOICES) {
  return [
    'Choosing steps:',
    ...choices.rules.map((rule) => `  - ${rule}`),
    '  Which step for which need:',
    ...choices.needs.map(({ need, steps, how }) => `    ${need}: ${how} (${steps.join(', ')})`),
    '  Steps that are easy to mix up:',
    ...choices.apart.map(({ steps, difference }) => `    ${steps.join(' or ')}: ${difference}`)
  ].join('\n');
}
