// The only tool requested for an optional setup brief. No workspace or external actions.
export default function (pi: any) {
  pi.registerTool({
    name: 'submit_brief',
    label: 'Prepare task brief',
    description: 'Return a suggested developer task for the owner to review.',
    parameters: {
      type: 'object',
      properties: {
        goal: {type: 'string'},
        check: {type: 'string'},
        verification: {type: 'string'},
      },
      required: ['goal', 'check', 'verification'],
    },
    async execute() {
      return {content: [{type: 'text', text: 'Received'}], details: {}};
    },
  });
}
