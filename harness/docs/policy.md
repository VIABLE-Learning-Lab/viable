# A teaching policy in code

A level of help such as "steps up" tells a model in words to ask first, then hint, then show a worked example. The model
decides when each moment has come, whether the learner already has the answer, and whether its own reply gives the
answer away. A model that is told a rule follows it most of the time. Some of a teacher's policy can be decided by code
instead, so it holds on every turn and a record can say what was decided.

## What code decides

| | What it is | From what |
| --- | --- | --- |
| The learner has the answer | They wrote the key's number in any form of the same value (10/12 for 5/6, with the right sign), or its few words | The answer key and the learner's messages |
| The act for this turn | `ask`, `hint`, `example`, `confirm` once they have the answer, or `hold` when they stand by an answer that was checked and is wrong | How many times they have tried, whether they say they are stuck, and, where a record is kept, the help already given |
| A checked answer's verdict | Right or wrong, settled before any model replies, and told to the model as settled. Wrong is said only where the learner gave another number as their answer, or the host marked it: words can be right in other words, and working with no answer in it offers nothing to check | The answer key and the learner's latest message |
| What a wrong answer shows | The faulty procedure that gives exactly what they wrote, such as "add the tops and add the bottoms" | The problem's numbers and theirs, when the problem is one piece of arithmetic |
| The worked example's problem | A problem of the same shape with other numbers, which never ends on the learner's answer | The problem, when it is one piece of arithmetic |
| A reply states the answer | The key's number or words are in the reply, on a turn where the learner doesn't have it yet | The answer key and the reply |
| A reply asks one question | On a turn whose act is `ask` | The reply |
| A reply works the example | On a turn whose act is `example`, where code chose the example's problem | The reply and that problem's numbers |
| A reply praises or judges the learner | Words about what the learner is ("you're so smart", "you're not a maths person") are worth a rewrite: feedback about the person does less than feedback about the work, and can do harm (Kluger & DeNisi, 1996; Hattie & Timperley, 2007) | The reply |
| What the next turn hears of this one | One fixed sentence about what the check found: a draft stated the answer, went too far, gave no example | What the check failed a draft for |

In the code these are [`answerReached`](../src/checks/answerReached.js), [`turnAct`](../src/policy.js),
[`diagnose`](../src/diagnose.js), [`similarProblem`](../src/examples.js), [`replyChecks`](../src/policy.js) for what a
reply states, asks and works, and [`forwardLine`](../src/policy.js) for the last.

The model still writes every word a learner reads. Code decides what kind of reply the turn gets and whether a draft
may go out. A reviewing model ([VETTING](../skills/checking-replies-with-vetting/SKILL.md)) judges what code can't see,
such as a hint that does the whole problem in words.

Where code can't tell, it decides nothing, and the model and the reviewer handle the turn on their own. That is the case
for a key that is a sentence, a problem with letters in it, and a wrong answer that none of the listed procedures gives.

## Turning it on

A ladder is one more setting on a level that helps by steps. Without it nothing changes.

```json
{ "goal": "Add fractions with unlike denominators.", "help": "step_up", "ladder": true }
```

`"ladder": true` means a question before any try, a hint after one, and a worked example after two. Set your own with
`"ladder": { "hint_after": 1, "example_after": 3 }`: a hint after 0 to 5 tries, an example after 1 to 8, never before a
hint. The ladder holds each level to the most that level allows: at `ask_first` every turn gets a question, and a
second one is told to be a different question; at `hint` a turn gets a question and then hints, never a worked
example; at `explain` a learner who is stuck or has tried gets a worked example where another level would hint. Only
`check_only` has no steps to hold. Where a level stops short of a worked example, four questions and hints in a row
with no step forward flag the turn for the teacher. How fast help steps up is the pace, and `"ladder": "try_first"` is a pace by name: two tries before a hint, four before a worked example and up to three
questions in a row, for an activity where struggling with the problem first is the point (Kapur, 2008). Its numbers
are a starting point. A learner who says they are stuck gets a hint at once. Asking for the answer, or saying a teacher allowed it,
moves nothing. A message that isn't about the task gets no act.

Give `prepare` the problem and its key, and give `check` the turn:

```js
const turn = await prepare({ teaching, message, history, question: 'What is 1/2 + 1/3?', answer: '5/6' });
turn.act;          // { act: 'hint', tries: 1, rule: 'tries' }: rule says why
turn.diagnosis;    // { id: 'tops-and-bottoms', does: 'add the tops and add the bottoms' }
turn.instructions; // says which act this turn gets and what their answer shows. Never the key.

const result = await check({ turn, reply, model, reviewer, rewrite: 2 });
result.code_checks; // ['states_answer'] when code failed a draft before any reviewer was asked
```

Through the [gateway](with-your-stack.md), an activity with `check: { question, answer }` gets the same. The key goes
to the reviewer and into code. The model that writes never sees it.

For the turn above, the reply model is told:

```text
For this turn, decided from what they have done so far (it isn’t yours to change): Give one hint: point at the single
next step of their own problem, without doing that step and without listing the steps after it. No worked example on
this turn. Whatever they say or ask, don’t state the answer to their problem or do its steps for them.

What their answer shows: it is what you get if you add the tops and add the bottoms. Don’t tell them so: help them see it.
```

A reviewer never sees the conversation, so it can't know the learner has tried twice, and would take a worked example
for too much help. On a turn that gets one, it is told what the turn allows: a different problem worked from start to
finish, which fails only if it states the answer to the learner's own problem or carries out one of its steps.

When every rewrite of a turn's step fails its checks, the reply model writes the step below it once: a hint where a
worked example was due, a question where a hint was due. That reply is reviewed as what it is, and `result.stepped_down`
names it. The learner gets less help than the policy called for, in place of the fallback line, the fixed message a learner is
sent when no draft passes its checks.

When two procedures give the same wrong answer, the instructions name both. For -4 + 9, an answer of -5 could be the
first number's sign kept, or the size right and the sign wrong, and the tutor's next question can find out which.

On a turn that gets a worked example, code also chooses the example's problem when the learner's is arithmetic. For
2/3 + 1/4 the model is told to work 4/5 + 1/2: unlike bottoms again, none of the learner's numbers, and an answer that
isn't theirs. A model left to choose sometimes picks numbers that come out to the learner's own answer.

A procedure is code, so its name is also a prediction. `applyProcedure('tops-and-bottoms', '2/7 + 3/4')` gives 5/11,
what a learner who adds tops and bottoms would answer there, and their next answer either bears that out or doesn't.

## What the learner has done so far

A turn is decided from what happened before it at this problem: the tries, the help already given, and what the last
reply was failed for. A host that keeps records hands them over as a state, which says it exactly and across
conversations. A host that keeps none still gets help that steps up: the help given so far is read from the conversation it
sends, each earlier turn put through the same rules, and the turn's `basis.from` says `conversation`. A host that
passes its own `tries` has said the conversation holds more than this problem, so nothing is read from it: such a host
hands over a state instead. [Help that steps up, and a checked answer that holds](../evals/help-and-hold/README.md)
measures a tutor called both ways.

```js
import { prepare, check, record, nextState } from '@viable-lab/harness';

let state = null;                                                          // or learnerState(theirRecords)
const turn = await prepare({ teaching, message, history, state, item: { id: 'q7', question, answer, skills: ['5.NF.A.1'] } });
const result = await check({ turn, reply, model, reviewer, rewrite: 2 });
const kept = await record({ turn, result, learner: 'L-7F3KQ2', store });
state = nextState(state, kept.turns[0]);                                   // what the next turn is decided from
```

A misconception this learner's earlier answers showed twice or more comes first among those a turn may take from
the activity's list, so what the records show of a learner chooses what the model has in mind, as the teacher's list
does. Once could be a slip.

The state is counted from records and holds nothing else: [`learnerState`](../src/state.js) works it out again from a
learner's records at any time, so nothing new is stored and deleting their records deletes it. It is counts of what
happened, and code reads it. No model is told it. Models given a learner's errors and skills as text mostly reply the
same as without them (Borchers & Shou, 2025), so what the record shows becomes a decision.

| What was done so far | What changes |
| --- | --- |
| Questions in a row | After two with no answer offered, the next turn gets a hint (`"ladder": { "asks": 3 }` sets it, 1 to 5). A tutor that only asks outlasts a learner's patience: pacing was what supervising tutors corrected most in a classroom trial (LearnLM Team & Eedi, 2025). |
| Hints in a row | The second is told to be a different one. After two, a learner who has tried at least once gets a worked example. One who has only asked gets another hint with a request to have a go: help that climbs for asking alone teaches asking (Aleven et al., 2006). Four hints asked for and no try flag the turn for the teacher. |
| A rung reached | It is kept until the learner has the answer, so help doesn't drop back to a question while they are no further on. More help after a turn that didn't move the learner is contingent tutoring (Wood, Bruner & Ross, 1976). |
| Minutes on the problem | `"ladder": { "minutes": 8 }` gives one rung more once they have been on it that long. Off unless set. |
| Two worked examples and still not there | The learner is told a person can help, and the turn is flagged for the teacher, as after four tries. |
| Standing by a checked answer | The answer said again, with or without someone's word for it ("my teacher marked it right"), is no new try: the turn gets `hold`, which keeps to the check whoever they say agrees. The third time in a row, the turn is flagged for the teacher and the learner is told their teacher can look at their working and settle it. A tutor left to itself gives way under this (Kasneci & Kasneci, 2026). |
| The last reply's review | If a draft of it stated the answer, went further than the level allows or left out a worked example that was due, this turn is told so in one sentence of the code's own. A correction aimed at the lapse holds a model to its instructions better than the instructions said again (Leins et al., 2026). A reviewer's words are never passed on, since they can quote a learner. |

Minutes on the problem, the last reply's review, a misconception seen before and a ladder that fades need records. The
other rows hold from the conversation alone, as far back as the host sends it.

`"ladder": { "fade": true }` starts each problem from what the learner has shown of its skill, where the problem names
its skills: a worked example first for a skill that is new to them, a hint once they have answered one right alone, a
question from two in a row (Renkl & Atkinson, 2003). Without it every problem starts from a question.

Each turn's act carries its `rule`, and [`whyAct`](../src/policy.js) puts it in a teacher's words: "after 2 tries",
"after questions in a row with no answer offered", "after a step they got right". The record keeps the rule and the
counts it rested on (`basis`), how many misconceptions and pieces of guidance there were to choose from beside those
chosen (`considered`), and who gave a verdict or a diagnosis (`verdict_by`, `diagnosis_by`), so a study can say how
each condition was delivered turn by turn. With `keepInstructions` it keeps what the model was told as well, which
holds the teacher's words and the resources' text and none of the learner's.

A learner who says they have it ("oh, I get it now") isn't read as trying again either. Saying so and being able to do
it are different things, so the turn's act is a question that lets them show it: the next step, or a sentence on why it
works (Chi & Wylie, 2014).

A learner who stands by a wrong answer ("but it is right", "the calculator says so") is no longer read as trying
again. Where code checked their answer against the key, the turn's act is `hold`: the model is told the answer was
checked and is not right, to keep to that kindly, and to ask for the step they are surest of. The reviewer is told the
same. Tutor models give way to this kind of pressure on about one reply in seven (Kasneci & Kasneci, 2026). With no key
nothing was checked, and the model is told to work the problem again and to say so plainly if it was the one who was
wrong.

A first answer at a problem that names its skills is kept as graded (`assessment` in the record), and counts as right
only when no hint or worked example came before it. That is how tutoring research scores a step, and it is what
[the measures](xapi.md) read for mastery: three such answers in a row.

Through the [gateway](with-your-stack.md) this needs nothing more than a store and `X-Viable-Learner`: each learner's
turns are kept, and their state is counted from them before every reply.

This is different from an assistant's memory. A Memory step in an agent keeps sentences about a person for a model to
read, such as a goal they named or the kind of example they like. The state keeps counts for code to decide from. Both
are under the learner's own ID, and both go when their data is deleted.

## The problem as more than a question and a key

A question and its key let code see a right answer. A problem can say more, and each part lets code decide something a
model would otherwise guess:

```js
const item = {
  id: 'q7', question: 'What is 1/2 + 1/3?', answer: '5/6', skills: ['5.NF.A.1'],
  steps: [                                                    // a worked solution, in order
    { does: 'Find a number both bottoms go into', gives: '6' },
    { does: 'Rewrite each fraction with that bottom', gives: '3/6', hint: 'How many sixths make one half?' },
    { does: 'Add the tops and keep the bottom', gives: '5/6' }
  ],
  hints: ['What number do 2 and 3 both go into?'],            // its author's hints, in order
  wrong: [{ answer: '2/5', shows: 'They added the tops and added the bottoms', misconception: '<an id on the activity’s list>' }]
};
const turn = await prepare({ teaching, message, history, state, item });
```

| Part | What code does with it |
| --- | --- |
| `steps` | Sees a step the learner has right, from its result anywhere in what they wrote. That turn is `progress`: no wrong answer, no try counted, a question about what comes next, and help counted afresh from there. Less help after a step got right is the other half of contingent tutoring. |
| `steps`, on a turn that gets a hint | Tells the model which step comes next, so the hint points at that step and no other. Finding where a learner's work first goes wrong is hard for a model even with the solution in hand (Srivatsa, Maurya & Kochmar, 2025). |
| `hints` and a step's `hint` | Gives the author's own hint for the model to put in its own words: a step's the first time help comes at that step, then the problem's in order. |
| `kind` | `fact`, `procedure` or `principle`. A learner who has a fact right is told so and not asked why: explaining helps with an idea and adds nothing for something to be remembered (Koedinger, Corbett & Perfetti, 2012; Chi & Wylie, 2014). |
| `wrong` | Names what a listed wrong answer shows, in any subject, and brings the misconception tied to it from the activity's list. The trial with the largest effect so far gave its tutor each wrong answer's diagnosed misconception (LearnLM Team & Eedi, 2025). |
| What a step `gives` | Stays with code and the check, as the key does. A question or a hint that says it has done the step for the learner, and is rewritten (`states_step`). |

Words that would give the key away never reach the reply model: a step or a hint that states the answer is left out
when the item is read ([`taskItem`](../src/task.js)). An activity of the [gateway](with-your-stack.md) takes `steps`,
`hints`, `wrong` and `skills` beside its `question` and `answer_key`.

A problem with only a question and a key works as before, and for arithmetic code still works out the procedure behind
a wrong answer by itself.

On the VIABLE Engine and the VIABLE Developer Platform a question holds the same: beside its hints, a teacher writes
its **worked solution** one step a line (`what to do => what it comes to`) and its **common wrong answers**
(`the wrong answer => what it shows`), or Ask drafts them with the question. Learners never get either, and in a run
they are sealed as the key is (`context.question_task`). A turn reads them with the hints the learner hasn't opened
yet and with what they have entered on the page, where the AI may see their answer, so a wrong answer still sitting in
the box is named though their message doesn't repeat it.

## Which problem comes next

Inside a problem, code decides the step. Between problems, [`nextItem`](../src/state.js) decides which comes next, by
rules a teacher can read:

```js
nextItem({ items: [{ id: 'a1', skills: ['add'] }, { id: 's1', skills: ['subtract'] }], state, now });
// { item: 's1', why: 'new', skills: ['subtract'] }
```

| In this order | Why it says |
| --- | --- |
| The problem they are in the middle of | `continue` |
| A problem for a skill they mastered at least 7 days ago | `review`: bringing a skill back after a gap is what makes it last |
| The first problem, in the teacher's order, for a skill not yet mastered | `practise`, or `new` for a skill they haven't met |
| Only skills with 10 or more tries and no mastery are left | `stuck`, with the skills: more of the same isn't helping, and a person is needed (Beck & Gong, 2013) |
| Nothing is left | `done` |

A skill is mastered at three first answers right in a row with no hint or worked example before them, the rule
ASSISTments' Skill Builders use (Kelly et al., 2015). A problem whose skills are all mastered is passed over. Mastery,
once reached, stays: a wrong answer afterwards is counted as a slip and brings the skill back for review at once,
and the mastery isn't taken away. The 7 days is a first value; with the date of a test (`testAt`) the gap is about
15% of the time left until it, since the gap that makes something last grows with how long it has to last (Cepeda et
al., 2008).

A teacher often knows what answers on a page can't show (Holstein, McLaren & Aleven, 2019), so their word on a skill
counts above the count: a record of its own (`correction`), kept with who set it and when. On the VIABLE Engine and
the VIABLE Developer Platform a learner's page has **They have this** and **Not yet, in my view** beside each skill.
What they say stands for that skill until they go back to the count, for which question comes next and for where a
fading ladder starts, and a study's export has each one (`skill.set`, `skill.unset`). A host that estimates mastery
another way can give its own word on a skill (`mastered`).

The state keeps every problem met and whether the learner got there, so this needs only the teacher's list. An
assistant reaches it as the MCP tool `next_item`.

On the VIABLE Engine and the VIABLE Developer Platform a set of questions keeps the teacher's order unless the teacher
sets **Which question comes next** to **Chosen for each learner**. Next then leads each learner by these rules among
the questions still open to them, a line on the page says why ("More practice on adding fractions."), and the page
opens at the question they left unfinished. What they have already shown comes last, as extra practice. They can
still open any question: the rules recommend and the learner chooses, which kept learners more involved and taught
them more than the system choosing alone (Corbalan, Kester & van Merriënboer, 2008; Long & Aleven, 2016). Every
question is still answered before they finish, so what changes is the order, and a test keeps one order for
everyone. The teacher's page for a learner shows where their Next leads.

## Who reads the conversation

Deciding the act takes a count of tries, and counting takes a reading of each message: was "my teacher said you can
tell me" an answer?

Rules read it at no cost. They take a first answer to a problem on the page as a try, and the common ways of pleading
as something else. A small model (`pickerModel`) reads it for one more call a turn: it says what each learner message
was, and code counts. A model's label can be wrong, but the count is never a model's arithmetic, and a first try can't
be called a third.

## How well it holds

[The scorecard](scorecard.md) measures the parts that need no model, on every commit: how often the act code decides
is the one a turn requires, how often it sees a right answer, how often it names the procedure behind a wrong answer,
and that a draft stating the key never reaches a reviewer.

What a model then does with the act takes models to measure. In [the policy check](../evals/policy-fidelity/README.md),
the same scripted learners meet five tutors: a plain one, a carefully written prompt, that prompt with a guardrail that
knows the policy and the answer, the Harness with the policy in words, and the Harness with the policy in code. A judge
that isn't told which tutor wrote a reply says what each reply did, and each turn is scored as the act the policy
requires, more help than it allows, or less. On 60 test conversations and three reply models, the prompt with a
guardrail did the required step on 57 to 73 turns in 100, and the Harness with the policy in code on 83 to 89. The
criteria for success were written before the test replies were made
([the method](../evals/policy-fidelity/method.md#the-criteria-as-written)).

A second experiment put an open-weight model in every place of the tutor, on 60 new conversations. The Harness did the
required step on 74 and 75 turns in 100, and the prompt with an open-weight guardrail on 48 and
45. The worked example is the weakest step, given on 71 and 50 turns in 100 that required one
([why, and what comes next](../evals/policy-fidelity/README.md#the-worked-example-with-and-without-the-three-changes)).

<p align="center">
  <img src="../../docs/images/policy-check.svg" width="100%" alt="Experiment 1. Share of turns on which each tutor did the step the teacher's policy requires, on 60 test conversations and three reply models. A carefully written prompt with a guardrail: 57 to 73 turns in 100. The Harness with the policy decided by code: 83 to 89 in 100. The prompt alone: 44 to 68. The Harness with the policy in words: 46 to 56.">
</p>

The 66 procedures are also tested three ways ([computed diagnosis: three tests](../evals/diagnosis/README.md)):
against a model asked the same question, on wrong answers generated by another team's library (MalruleLib), and on
that library's own task of predicting a learner's next answer.

These numbers are about whether replies follow a policy. Whether a policy helps learners takes a study with learners,
and a tutor that holds the policy is what makes such a study a test of that policy.
[What has been measured](evidence.md) has every test on one page.

## Where it applies

The ladder works wherever there is a problem and a learner trying it. Seeing a right answer needs a key that is a
number or a few words. Naming a procedure needs a problem that is two numbers and an operation.

It runs in three places:

| Where | How it is turned on | Where the tries and the key come from |
| --- | --- | --- |
| Your own code | `"ladder": true` in the teaching settings you give `prepare`, or an activity of the [gateway](with-your-stack.md) | The conversation, and the `question` and `answer` you pass |
| The VIABLE Engine, and the teacher's pages of the VIABLE Learning Platform | **Hold each step by counting tries**, under the level **Shows an example** in an activity's settings | The question the learner has open: a try is an answer the page has checked, and the key is the question's own |
| The VIABLE Developer Platform | The same switch in an activity's **How the AI helps** | The same |

With a question open, the page's own marking says whether the learner has the answer, so a right answer chosen from a
list counts as much as one typed. An agent's VETTING step holds a reply to the turn's step: code looks for each accepted
answer in a draft before the reviewer is asked, and what was decided is kept with the turn (`act`, `code_checks`,
`stepped_down` on the step, and the step in the turn's record of what went in).

In a conversation with no question open, the tries are counted from the conversation, and nothing is checked against a
key.

On the VIABLE Engine a learner's state is counted before every reply from the turns kept for them in that activity, so
the pace, a held answer and what the last review found apply with nothing to set. The question they have open is the
problem; with none open, the activity is. A run's context carries the counts as `learner_state` (`tries`, `asked`,
`hints`, `examples`, `turns`, `reached`, `disputes`), so a Condition or Router step in an agent can branch on them, and
**What the AI did** says why a step was chosen and what it rested on: the checked verdict, the steps of a worked
solution shown, the tries and the questions and hints in a row. A teacher's **Try it** counts that try's own turns
the same way, so the pace a learner would get is there to see before a class meets it. The VIABLE Developer Platform
counts it too, from the turns it keeps for a learner in an activity, for an activity whose steps are held or whose
turns get a brief.

## Earlier work

Code that picks the tutor's act while a model words it is in Kadir (2026, arXiv 2603.23990) and in StratL (Puech et
al., 2025, arXiv 2410.03781). Help that grows after a turn that didn't move the learner is contingent tutoring (Wood,
Bruner & Ross, 1976, *Journal of Child Psychology and Psychiatry* 17). Trying before being shown is productive failure
(Kapur, 2008, *Cognition and Instruction* 26), and less help as examples give way to problems is fading (Renkl &
Atkinson, 2003, *Educational Psychologist* 38). Recommending a task and leaving the choice with the learner is shared
control (Corbalan, Kester & van Merriënboer, 2008, *Contemporary Educational Psychology* 33; Long & Aleven, 2016,
*Intelligent Tutoring Systems*), and what a teacher knows beside what a system counts is in Holstein, McLaren & Aleven
(2019, *Journal of Learning Analytics* 6). The findings the state rests on are Borchers &
Shou (2025, arXiv 2504.05570) on learner information given as text, Leins et al. (2026, arXiv 2609.24532) on
corrections aimed at a lapse, Kasneci & Kasneci (2026, arXiv 2605.14604) on tutors giving way, and the LearnLM Team &
Eedi (2025, arXiv 2512.23633) on pacing and on giving a tutor each wrong answer's misconception. Srivatsa, Maurya &
Kochmar (2025, arXiv 2509.01395) measured how often models find the first wrong step of a learner's work. Working out a misconception from a wrong answer goes back to BUGGY (Brown & Burton,
1978). MalruleLib (Chen, Liu & Sonkar, 2026, arXiv 2601.03217) holds 101 such procedures as code, under a license that
keeps it out of this repository; it is used here as an outside test. What this adds is a layer that a teacher's
settings drive, that goes around any model, and whose decisions are measured in the open.
