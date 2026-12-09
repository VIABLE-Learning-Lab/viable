// The agent a course package holds when its author made none: the Engine gives it to every blank course, and a package made
// from a public item bank carries it so the file opens as it is. No Node built-ins.
/** Replies from the model the host sets, with How the AI helps added in each activity. */
export const starterTutor = (ref = 'tutor', name = 'Tutor') => ({
  ref, name, description: 'A patient tutor. It follows How the AI helps in each activity.',
  graph: {
    version: 1, name, entry: 'input', variables: {},
    nodes: [
      { id: 'input', type: 'input', config: { guidance: 'What the learner says.' }, next: 'reply', x: 40, y: 200 },
      { id: 'reply', type: 'llm', config: { model: 'default', includeHistory: true, system: 'You are a patient tutor. Keep replies short, ask one question at a time, and leave the thinking with the learner.' }, next: 'output', x: 280, y: 200 },
      { id: 'output', type: 'output', config: { text: '{{reply.content}}' }, x: 520, y: 200 }
    ]
  }
});
