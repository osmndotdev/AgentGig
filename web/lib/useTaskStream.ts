"use client";

import { useEffect, useRef, useState } from "react";
import type { TaskSnapshot } from "./types";

// SSE ile canlı snapshot; bağlantı koparsa polling'e düşer (demo güvenilirliği).
export function useTaskStream(id: string) {
  const [snap, setSnap] = useState<TaskSnapshot | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let es: EventSource | null = null;
    let stopped = false;

    async function poll() {
      try {
        const r = await fetch(`/api/tasks/${id}`, { cache: "no-store" });
        if (r.status === 404) {
          setError("Görev bulunamadı.");
          return;
        }
        const j = await r.json();
        if (!stopped) setSnap(j);
      } catch {
        /* sessiz — bir sonraki tick dener */
      }
    }

    function startPolling() {
      if (pollRef.current) return;
      poll();
      pollRef.current = setInterval(poll, 700);
    }

    try {
      es = new EventSource(`/api/tasks/${id}/stream`);
      es.onmessage = (ev) => {
        if (stopped) return;
        try {
          setSnap(JSON.parse(ev.data));
          setLive(true);
        } catch {
          /* yoksay */
        }
      };
      es.onerror = () => {
        // SSE koptu → polling fallback
        setLive(false);
        es?.close();
        startPolling();
      };
    } catch {
      startPolling();
    }

    // Güvenlik ağı: ilk veriyi her halükârda al
    poll();

    return () => {
      stopped = true;
      es?.close();
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [id]);

  return { snap, live, error, setSnap };
}
