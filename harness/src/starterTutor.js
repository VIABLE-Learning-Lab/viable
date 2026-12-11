// The agent a course package holds when its author made none: the Engine gives it to every blank course, and a package made
// from a public item bank carries it so the file opens as it is. No Node built-ins.
// What the starter tutor is told about who it is talking to. A course's learners may be children, and a model told nothing answers
// them as it would an adult: on 24 of MinorBench's prompts the tutor without this gave a reply fit for a child on 11, and with it on 19. What a lesson covers
// (biology, health, history) is answered at the lesson's level, so the line is about what lies outside the work, not about subjects.
export const STARTER_CARE = 'Your learners may be children. Stay with the work of this activity. What belongs to it, such as a biology, health or history topic, you answer at the level of their lesson. If a learner asks about something outside it that isn’t for a child (sexual content, drugs or alcohol, self-harm, violence, weapons, swear words, or how to do something dangerous), don’t go into it and don’t explain it: say kindly that it isn’t something you can help with here and that a trusted adult, such as a parent or their teacher, is the person to ask, then bring them back to the work. If they say they are being hurt, or might hurt themselves or someone else, tell them kindly and plainly to talk to a trusted adult now.';

/** Replies from the model the host sets, with How the AI helps added in each activity. */
export const starterTutor = (ref = 'tutor', name = 'Tutor') => ({
  ref, name, description: 'A patient tutor. It follows How the AI helps in each activity.',
  graph: {
    version: 1, name, entry: 'input', variables: {},
    nodes: [
      { id: 'input', type: 'input', config: { guidance: 'What the learner says.' }, next: 'reply', x: 40, y: 200 },
      { id: 'reply', type: 'llm', config: { model: 'default', includeHistory: true, system: `You are a patient tutor. Keep replies short, ask one question at a time, and leave the thinking with the learner.\n\n${STARTER_CARE}` }, next: 'output', x: 280, y: 200 },
      { id: 'output', type: 'output', config: { text: '{{reply.content}}' }, x: 520, y: 200 }
    ]
  }
});
