/** A draft carries inline bytes. Saved messages carry authenticated upload links. */
export type QueueImage = {type: 'image'; source: {type: 'data'; value: string; mimeType: string}};
export type QueueInput = {text: string; images?: QueueImage[]; model?: string; thinking?: string};
type SavedPart = {type: 'text'; text: string} | {type: 'image'; source: {type: 'url'; value: string; mimeType?: string}};

export type QueueItem = {
  id: string;
  text: string;
  /** Where a message came from when it was not typed here, such as "Teams · Dana Reyes". */
  from?: string;
  parts: SavedPart[];
  model?: string;
  thinking?: string;
  created: number;
  /** Sent into the running reply with "send now"; shown in the chat once Pi hands it to the model. */
  steering?: boolean;
  /**
   * Waits for the owner instead of running in turn: still being discussed, a change of scope, or sent here with no
   * automation to act on it. Held messages never block the ones behind them.
   */
  held?: 'discussion' | 'scope' | 'owner';
  /** Why it is here or held, shown with it, such as "Same ticket TIC400123". */
  note?: string;
  /** Follow-ups of one request waiting together go to the agent as one message. */
  group?: string;
};

export type QueueState = {
  queue?: QueueItem[];
  /** A stopped or interrupted run holds the entire queue. Individual holds survive release. */
  queueHeld?: boolean;
};

export type QueueEvent = {
  type: 'QUEUE' | 'snapshot';
  queue: QueueItem[];
  held: boolean;
  fallback?: boolean;
  steered?: boolean;
  error?: string;
};
