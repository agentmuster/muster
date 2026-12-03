#!/usr/bin/env node
// Stands in for the coach's resident Pi: answers each prompt with a submit_coach call, based on what it was shown.
if (process.argv.includes('--list-models')) {
  process.stdout.write('provider       model          context  max-out  thinking  images\nopenai-codex   gpt-5.6-terra  400K     128K     yes       yes\n');
  process.exit(0);
}
const emit = record => process.stdout.write(JSON.stringify(record) + '\n');
// The skill list is in the instructions; cite the servis-tickets skill by its ref there.
const system = process.argv[process.argv.indexOf('--system-prompt') + 1] ?? '';
const ticketSkill = /\[(S\d+)\] servis-tickets:/.exec(system)?.[1] ?? 'S1';
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  input += chunk;
  let newline;
  while ((newline = input.indexOf('\n')) >= 0) {
    const command = JSON.parse(input.slice(0, newline));
    input = input.slice(newline + 1);
    if (command.type === 'new_session') emit({id: command.id, type: 'response', command: 'new_session', success: true, data: {cancelled: false}});
    if (command.type === 'abort') emit({type: 'agent_settled'});
    if (command.type === 'prompt') {
      const text = String(command.message);
      const delay = text.includes('SLOW') ? 9000 : 30;
      if (text.includes('Call submit_lesson')) {
        const message = text.slice(text.indexOf("# The owner's message"), text.indexOf('# Current lessons'));
        const args = /\bagain\b/i.test(message)
          ? {kind: 'how-to-work', later: 'Any task that needs a ticket', ref: 'L1', rule: 'Read Servis tickets with the servis CLI', why: '', how: '', scope: 'global'}
          : /browser/i.test(message) && /\bCLI\b/.test(message)
            ? {kind: 'how-to-work', later: 'Looking up an issue for another fix', ref: 'new', rule: 'Read Jira issues with the jira CLI, not the browser', why: 'No sign-in needed', how: 'jira issue view <key>', scope: /this repo/i.test(message) ? 'folder' : 'global'}
            : /coach suggestions/i.test(message)
              // A feature request phrased as a rule: the model may even give it a ref, but the kind decides.
              ? {kind: 'what-to-build', later: '', ref: 'new', rule: 'Make coach suggestions visually distinct', why: '', how: '', scope: 'global'}
              : {kind: 'one-off', later: '', ref: 'none', rule: '', why: '', how: '', scope: 'global'};
        setTimeout(() => emit({type: 'tool_execution_start', toolCallId: 'c', toolName: 'submit_lesson', args}), delay);
        continue;
      }
      const outcomes = /\[N1\] \([^)]*not judged yet/.test(text) ? [{ref: 'N1', result: /servis ticket show/.test(text) ? 'followed' : 'ignored'}] : [];
      const args = text.includes('The call it is about to make') && text.includes('browseros')
        ? {action: 'block', suggestion: 'Read the ticket with servis_read_ticket instead of the browser.', why: 'Owner lesson L1: no sign-in needed.', topic: 'servis ticket CLI', cites: ['L1'], outcomes}
        : /^Task: .*REWORD/m.test(text)
          ? {action: 'note', suggestion: 'Try bin/servis ticket show, which prints the ticket and its notes.', why: 'Quicker than the web app.', topic: 'Servis tickets skill', cites: [ticketSkill], outcomes}
        : /^Task: .*servis/im.test(text) && !text.includes('The run has ended')
          ? {action: 'note', suggestion: 'Use the servis-tickets skill for tickets.', why: `${ticketSkill} shows a ticket without the browser.`, topic: 'servis tickets skill', cites: [ticketSkill, 'L1'], outcomes}
          : {action: 'none', suggestion: '', why: '', topic: '', cites: [], outcomes};
      setTimeout(() => emit({type: 'tool_execution_start', toolCallId: 'c', toolName: 'submit_coach', args}), delay);
    }
  }
});
setInterval(() => {}, 1000);
