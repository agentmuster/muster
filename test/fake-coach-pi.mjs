#!/usr/bin/env node
// Stands in for the coach's resident Pi: answers each prompt with a submit_coach call, based on what it was shown.
if (process.argv.includes('--list-models')) {
  process.stdout.write('provider       model          context  max-out  thinking  images\nopenai-codex   gpt-5.6-terra  400K     128K     yes       yes\n');
  process.exit(0);
}
const emit = record => process.stdout.write(JSON.stringify(record) + '\n');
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
      const args = text.includes('The call it is about to make') && text.includes('browseros')
        ? {action: 'block', note: 'Read the ticket with servis_read_ticket instead of the browser.', cites: ['L1']}
        : /^Task: .*servis/im.test(text)
          ? {action: 'note', note: 'Use the servis-tickets skill for tickets.', cites: ['S1']}
          : {action: 'none', note: '', cites: []};
      setTimeout(() => emit({type: 'tool_execution_start', toolCallId: 'c', toolName: 'submit_coach', args}), delay);
    }
  }
});
setInterval(() => {}, 1000);
