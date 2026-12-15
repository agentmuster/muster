import {ChatInput} from './composer';

export function SampleChat({
  messages,
  running,
  stop,
  suggestions,
  open,
}: {
  messages: any[];
  running: boolean;
  stop: () => void;
  suggestions: boolean;
  open: (panel: 'learnings' | 'automations') => void;
}) {
  return (
    <div className="sample-chat">
      <div className="sample-transcript">
        {messages.map((message) => (
          <article key={message.id} className={message.role === 'user' ? 'mac-user' : 'sample-answer'}>
            {typeof message.content === 'string'
              ? message.content
                  .replaceAll('**', '')
                  .replace(/\| Nightly export[\s\S]*?\n\n/, 'Illustrative export · 12,354 → 12,418 accounts\nMissing accounts · 64 → 0\n\n')
              : message.content.map((part: any, i: number) =>
                  part.type === 'text' ? part.text : <img key={i} alt="Sample attachment" src={part.source.value} />,
                )}
          </article>
        ))}
        {suggestions && (
          <div className="sample-tools">
            <button onClick={() => open('learnings')}>Review suggested lesson</button>
            <button onClick={() => open('automations')}>Review automation draft</button>
          </div>
        )}
      </div>
      <ChatInput sample inProgress={running} onSend={async () => {}} onStop={stop} />
    </div>
  );
}
