// Loaded by the Inbox triage Pi run. Its one tool records how new messages group into requests.

const text = (value: string) => ({content: [{type: 'text', text: value}], details: {}});

export default function (pi: any) {
  pi.registerTool({
    name: 'submit_requests',
    label: 'Submit requests',
    description:
      'Report the grouping once, then stop. Every new message ref (m1, m2, …) must appear exactly once: in one ' +
      "request's items, or in ignore. request is an open request's ref (R1, R2, …) to add to it, or \"new\". A new " +
      'request that continues the work of an agent thread names its T-ref in thread.',
    parameters: {
      type: 'object',
      properties: {
        requests: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              request: {type: 'string', description: 'R-ref of an open request this continues, or "new"'},
              title: {type: 'string', description: 'Imperative and specific, under 80 characters'},
              summary: {type: 'string', description: 'One to three sentences with the details needed to act'},
              people: {type: 'array', items: {type: 'string'}, description: 'Who is asking'},
              priority: {type: 'string', enum: ['high', 'normal', 'low']},
              kind: {type: 'string', enum: ['task', 'question', 'decision', 'review']},
              items: {type: 'array', items: {type: 'string'}, description: 'm-refs of the new messages in it'},
              thread: {type: 'string', description: 'For a new request only: T-ref of the agent thread whose work it continues'},
              reason: {
                type: 'string',
                description:
                  'Under 90 characters: why these messages are here. For an open request or thread, what ties them to it ' +
                  '(same ticket, PR, requester, conversation or topic); for a new request, what the owner is asked to do',
              },
              state: {
                type: 'string',
                enum: ['decided', 'detail', 'discussion'],
                description:
                  'decided: someone settled what to do (agreed, confirmed, approved, assigned, an action item). detail: a ' +
                  'fact, file or answer that does not change what to do. discussion: ideas, options or open questions people ' +
                  'are still debating',
              },
              changes_scope: {type: 'boolean', description: 'For messages joining work already under way: true if they change or contradict what is being done, beyond a small addition'},
            },
            required: ['request', 'title', 'summary', 'people', 'priority', 'kind', 'items', 'reason', 'state'],
            additionalProperties: false,
          },
        },
        ignore: {type: 'array', items: {type: 'string'}, description: 'm-refs that ask nothing of the owner: thanks, FYIs, updates, small talk'},
      },
      required: ['requests', 'ignore'],
      additionalProperties: false,
    },
    async execute() {
      return text('Recorded. Stop now.');
    },
  });
}
