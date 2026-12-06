// Loaded by the skill watcher's Pi run. Its one tool records where the agent's skills fell short in a run.

const text = (value: string) => ({content: [{type: 'text', text: value}], details: {}});

export default function (pi: any) {
  pi.registerTool({
    name: 'submit_skill_findings',
    label: 'Submit skill findings',
    description: 'Report where skills fell short in this run, once, then stop. An empty list when no skill change would help.',
    parameters: {
      type: 'object',
      properties: {
        findings: {
          type: 'array',
          maxItems: 3,
          items: {
            type: 'object',
            properties: {
              skill: {type: 'string', description: 'S-ref of the skill, or "new"'},
              name: {type: 'string', description: 'For a new skill: a short lowercase name'},
              gap: {type: 'string', description: 'One sentence: what the skill lacked or got wrong, and what it cost'},
              fix: {type: 'string', enum: ['script', 'skill', 'both'], description: 'script: a CLI command does the steps; skill: a line in SKILL.md'},
              change: {type: 'string', description: 'At most two sentences: the change, in general terms'},
            },
            required: ['skill', 'gap', 'fix', 'change'],
            additionalProperties: false,
          },
        },
      },
      required: ['findings'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });
}
