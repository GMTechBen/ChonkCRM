import { useCallback, useEffect, useRef, useState } from "react";

// Offline-resilient gift queue for the gala console: if the network drops mid-event,
// paddle entries are stashed in localStorage and flushed automatically when the
// connection returns, so nothing is lost on flaky venue wifi.
export type QueuedGift = {
  email?: string; first_name?: string; last_name?: string;
  amount_cents: number; level_id?: string; kind: string; anonymous?: boolean; paddle_number?: number;
};

const key = (momentId: string) => `opencrm.gala.queue.${momentId}`;

export function readQueue(momentId: string): QueuedGift[] {
  try { return JSON.parse(localStorage.getItem(key(momentId)) || "[]"); } catch { return []; }
}
function writeQueue(momentId: string, q: QueuedGift[]) {
  localStorage.setItem(key(momentId), JSON.stringify(q));
}
export function enqueueGift(momentId: string, g: QueuedGift) {
  writeQueue(momentId, [...readQueue(momentId), g]);
}
// Flush in order; stop at the first failure so items keep their order and retry later.
export async function flushQueue(momentId: string, send: (g: QueuedGift) => Promise<unknown>): Promise<number> {
  let q = readQueue(momentId);
  let sent = 0;
  while (q.length > 0) {
    try {
      await send(q[0]);
      q = q.slice(1);
      writeQueue(momentId, q);
      sent++;
    } catch {
      break;
    }
  }
  return sent;
}

// React hook: exposes the pending count, an enqueue helper, and auto-flushes on
// reconnect and on a 15s timer.
export function useGiftQueue(momentId: string, send: (g: QueuedGift) => Promise<unknown>) {
  const [count, setCount] = useState(0);
  const sendRef = useRef(send);
  sendRef.current = send;
  const refresh = useCallback(() => setCount(readQueue(momentId).length), [momentId]);

  const flush = useCallback(async () => {
    await flushQueue(momentId, (g) => sendRef.current(g));
    refresh();
  }, [momentId, refresh]);

  const enqueue = useCallback((g: QueuedGift) => { enqueueGift(momentId, g); refresh(); }, [momentId, refresh]);

  useEffect(() => {
    refresh();
    const onOnline = () => { void flush(); };
    window.addEventListener("online", onOnline);
    const iv = setInterval(() => { if (navigator.onLine) void flush(); }, 15000);
    return () => { window.removeEventListener("online", onOnline); clearInterval(iv); };
  }, [flush, refresh]);

  return { count, enqueue, flush };
}
