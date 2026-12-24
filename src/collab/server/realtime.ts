export function realtimeEnabled() {
  return Boolean(process.env.REALTIME_INTERNAL_URL && process.env.REALTIME_SECRET);
}

export async function publish(projectId: string, notice: { revision?: number; members?: boolean; locks?: boolean; removedId?: string; deleted?: boolean; comments?: string }) {
  if (!realtimeEnabled()) return;
  try {
    const reply = await fetch(new URL('/internal/publish', process.env.REALTIME_INTERNAL_URL), {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(750),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.REALTIME_SECRET}` },
      body: JSON.stringify({ projectId, ...notice }),
    });
    if (!reply.ok) console.warn('Realtime notification was not delivered:', reply.status);
  } catch {
    console.warn('Realtime service not reachable; clients will poll.');
  }
}

export interface ChatRealtimeEvent {
  kind: 'message' | 'reaction' | 'groups';
  groupId?: string;
  messageId?: string;
  authorId?: string;
  authorName?: string;
  groupTitle?: string;
  preview?: string;
  sealed?: boolean;
}

export async function publishChat(event: ChatRealtimeEvent) {
  if (!realtimeEnabled()) return;
  try {
    await fetch(new URL('/internal/publish-chat', process.env.REALTIME_INTERNAL_URL), {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(750),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.REALTIME_SECRET}` },
      body: JSON.stringify(event),
    });
  } catch {
    // Clients also poll, so messages remain reliable even without WebSocket.
  }
}
