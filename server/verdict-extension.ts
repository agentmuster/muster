// Loaded by an automation's goal check. Its one tool records whether the agent's latest reply meets the goal.

const text = (value: string) => ({content: [{type: 'text', text: value}], details: {}});

export default function (pi: any) {
  pi.registerTool({
    name: 'submit_verdict',
    label: 'Submit verdict',
    description: 'Report once whether the goal is met, then stop.',
    parameters: {
      type: 'object',
      properties: {
        verdict: {type: 'string', enum: ['met', 'not_met', 'impossible']},
        reason: {type: 'string', description: 'One sentence: what is still missing, or why it is met or impossible'},
      },
      required: ['verdict', 'reason'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });
}
