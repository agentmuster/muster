// Loaded by the lessons learning run. Its one tool records what the owner's guidance teaches.

const text = (value: string) => ({content: [{type: 'text', text: value}], details: {}});

export default function (pi: any) {
  pi.registerTool({
    name: 'submit_lessons',
    label: 'Submit lessons',
    description:
      'Report new and updated lessons once, then stop. ref is "new" or an existing lesson\'s L-ref. evidence lists the ' +
      'c-refs of the owner messages a lesson comes from. Leave lessons empty when the messages teach nothing new.',
    parameters: {
      type: 'object',
      properties: {
        lessons: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ref: {type: 'string', description: '"new", or the L-ref of a lesson these messages refine'},
              rule: {type: 'string', description: 'One imperative sentence an agent can act on, under 160 characters'},
              why: {type: 'string', description: "The owner's reason, in a few words"},
              how: {type: 'string', description: 'A concrete command or step, if known'},
              scope: {type: 'string', description: '"global", or the project folder it applies to'},
              keywords: {type: 'array', items: {type: 'string'}, description: 'Up to 8 lowercase words that show a task is relevant'},
              tools: {
                type: 'array',
                description: 'When the lesson is about avoiding a tool for something: the tool the agent would wrongly use and a regex on its arguments',
                items: {
                  type: 'object',
                  properties: {
                    tool: {type: 'string', description: 'Tool name, such as browseros or bash'},
                    pattern: {type: 'string', description: 'Case-insensitive regex matched against the call arguments as JSON'},
                  },
                  required: ['tool', 'pattern'],
                  additionalProperties: false,
                },
              },
              evidence: {type: 'array', items: {type: 'string'}, description: 'c-refs of the owner messages; for an existing lesson, also o-refs of coach notes that did not land'},
            },
            required: ['ref', 'rule', 'why', 'how', 'scope', 'keywords', 'tools', 'evidence'],
            additionalProperties: false,
          },
        },
        retire: {
          type: 'array',
          description: 'Lessons the owner has since contradicted, or that the coach notes show no longer hold',
          items: {
            type: 'object',
            properties: {
              ref: {type: 'string'},
              reason: {type: 'string'},
              evidence: {type: 'array', items: {type: 'string'}},
            },
            required: ['ref', 'reason', 'evidence'],
            additionalProperties: false,
          },
        },
        attention: {
          type: 'array',
          description: "The owner's own lessons whose coach notes keep missing, for the owner to look at",
          items: {
            type: 'object',
            properties: {ref: {type: 'string'}, reason: {type: 'string', description: 'What the misses suggest, in a sentence'}},
            required: ['ref', 'reason'],
            additionalProperties: false,
          },
        },
      },
      required: ['lessons', 'retire', 'attention'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });
}
