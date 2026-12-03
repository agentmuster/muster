// Loaded by the coach's resident Pi. Its one tool records the coach's decision.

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
        note: {type: 'string', description: 'For note or block: one to three sentences to the agent, naming the skill path, command or rule'},
        cites: {type: 'array', items: {type: 'string'}, description: 'Refs of the lessons, skills or rules the note relies on (L1, S2, R1)'},
      },
      required: ['action', 'note', 'cites'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });
}
