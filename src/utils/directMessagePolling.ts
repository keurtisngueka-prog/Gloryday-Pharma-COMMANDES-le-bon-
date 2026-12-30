import type { DirectMessage } from '../types';

export interface DirectMessageCursor {
  since: number;
  idsAtCursor: string[];
}

const timestampOf = (message: DirectMessage): number => {
  const timestamp = Date.parse(message.createdAt);
  return Number.isFinite(timestamp) ? timestamp : 0;
};

export function advanceDirectMessageCursor(
  incoming: DirectMessage[],
  previous?: DirectMessageCursor,
): DirectMessageCursor | undefined {
  let since = previous?.since ?? -1;
  const idsAtCursor = new Set(previous?.idsAtCursor || []);

  for (const message of incoming) {
    const timestamp = timestampOf(message);
    if (timestamp > since) {
      since = timestamp;
      idsAtCursor.clear();
      idsAtCursor.add(message.id);
    } else if (timestamp === since) {
      idsAtCursor.add(message.id);
    }
  }

  if (since < 0) return previous;
  return { since, idsAtCursor: [...idsAtCursor].slice(-200) };
}

export function mergeDirectMessages(current: DirectMessage[], incoming: DirectMessage[]): DirectMessage[] {
  const merged = new Map(current.map(message => [message.id, message]));
  for (const message of incoming) merged.set(message.id, message);
  return [...merged.values()].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}
