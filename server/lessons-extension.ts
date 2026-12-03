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
              kind: {type: 'string', enum: ['how-to-work', 'what-to-build', 'one-off'], description: 'Only how-to-work is kept'},
              later: {type: 'string', description: 'A different future task where this changes what the agent does'},
              rule: {type: 'string', description: 'One imperative sentence an agent can act on, under 160 characters'},
              why: {type: 'string', description: "The owner's reason, in a few words"},
              how: {type: 'string', description: 'A concrete command or step with full paths, if known'},
              scope: {type: 'string', description: '"global", or the P-refs of the projects it applies in, separated by commas'},
              evidence: {type: 'array', items: {type: 'string'}, description: 'c-refs of the owner messages; for an existing lesson, also o-refs of coach notes that did not land'},
            },
            required: ['ref', 'kind', 'later', 'rule', 'why', 'how', 'scope', 'evidence'],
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

  pi.registerTool({
    name: 'submit_scopes',
    label: 'Submit scopes',
    description: 'Report where every listed lesson applies once, then stop.',
    parameters: {
      type: 'object',
      properties: {
        lessons: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ref: {type: 'string', description: 'The A-ref'},
              scope: {type: 'string', description: '"global", P-refs separated by commas, or the current folder to keep it'},
              reason: {type: 'string', description: 'Why, in a sentence'},
            },
            required: ['ref', 'scope', 'reason'],
            additionalProperties: false,
          },
        },
      },
      required: ['lessons'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });

  pi.registerTool({
    name: 'submit_audit',
    label: 'Submit audit',
    description: 'Report your judgment of every listed lesson once, then stop.',
    parameters: {
      type: 'object',
      properties: {
        lessons: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ref: {type: 'string', description: 'The A-ref'},
              kind: {type: 'string', enum: ['how-to-work', 'what-to-build', 'one-off']},
              reason: {type: 'string', description: 'Why, in a sentence'},
            },
            required: ['ref', 'kind', 'reason'],
            additionalProperties: false,
          },
        },
      },
      required: ['lessons'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });
}
