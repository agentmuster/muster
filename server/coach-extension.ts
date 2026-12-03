// Loaded by the coach's resident Pi. Its tools record the coach's decisions: coaching for a session, and whether a
// message from the owner teaches a lesson.

const text = (value: string) => ({content: [{type: 'text', text: value}], details: {}});

export default function (pi: any) {
  pi.registerTool({
    name: 'submit_coach',
    label: 'Submit coaching',
    description: 'Report your decision once, then stop. action none means say nothing.',
    parameters: {
      type: 'object',
      properties: {
        action: {type: 'string', enum: ['none', 'note', 'block']},
        suggestion: {type: 'string', description: 'For note or block: the better next step for the agent\'s goal, at most 25 words, naming the skill path, command or rule. Empty for none.'},
        why: {type: 'string', description: 'What it rests on and what the agent gains, at most 20 words, so the agent can decide. Empty for none.'},
        topic: {type: 'string', description: 'A 2 to 5 word label for what the suggestion is about, such as "servis ticket CLI". Empty for none.'},
        cites: {type: 'array', items: {type: 'string'}, description: 'Refs of the lessons, skills or rules it relies on (L1, S2, R1)'},
        outcomes: {
          type: 'array',
          description: 'For earlier notes you can now judge: did the agent follow it or go against it? Leave out notes it is too early to tell.',
          items: {
            type: 'object',
            properties: {
              ref: {type: 'string', description: 'The N-ref of the earlier note'},
              result: {type: 'string', enum: ['followed', 'ignored']},
            },
            required: ['ref', 'result'],
            additionalProperties: false,
          },
        },
      },
      required: ['action', 'suggestion', 'why', 'topic', 'cites', 'outcomes'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });

  pi.registerTool({
    name: 'submit_lesson',
    label: 'Submit lesson',
    description: 'Report once whether the owner message teaches a lesson, then stop. ref none means it teaches nothing.',
    parameters: {
      type: 'object',
      properties: {
        kind: {type: 'string', enum: ['how-to-work', 'what-to-build', 'one-off'], description: 'Only how-to-work is a lesson'},
        later: {type: 'string', description: 'For how-to-work: a different future task where this changes what the agent does. Empty otherwise.'},
        ref: {type: 'string', description: '"none", "new", or the L-ref of the lesson it restates or refines'},
        rule: {type: 'string', description: 'One imperative sentence an agent can act on, under 160 characters, naming the tool, command or system'},
        why: {type: 'string', description: "The owner's reason, in a few words"},
        how: {type: 'string', description: 'A concrete command or step, if the message shows one'},
        scope: {type: 'string', enum: ['global', 'project'], description: "project when it is about working in the repositories this thread works in, global otherwise"},
      },
      required: ['kind', 'later', 'ref', 'rule', 'why', 'how', 'scope'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });
}
