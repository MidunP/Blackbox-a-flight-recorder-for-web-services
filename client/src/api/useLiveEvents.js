import { useEffect, useRef, useState } from 'react';

const EVENT_NAMES = [
  'connected',
  'service.created',
  'service.updated',
  'service.deleted',
  'check.recorded',
  'incident.opened',
  'incident.resolved',
  'deploy.recorded',
];

/**
 * Subscribes to /api/events SSE stream, reports connection loss,
 * and triggers onReconnect once reconnected after a drop so views refetch missed data.
 *
 * @param {{
 *   onEvent?: (eventName: string, payload: any) => void,
 *   onReconnect?: () => void
 * }} handlers
 * @returns {'connecting' | 'connected' | 'reconnecting'}
 */
export function useLiveEvents({ onEvent, onReconnect } = {}) {
  const [connectionState, setConnectionState] = useState('connecting');
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    onReconnectRef.current = onReconnect;
  }, [onReconnect]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      return undefined;
    }

    const source = new EventSource('/api/events');
    let hadConnection = false;
    let needsRefetch = false;

    const listeners = EVENT_NAMES.map((name) => {
      const handler = (event) => {
        if (name === 'connected') {
          setConnectionState('connected');
          if (hadConnection && needsRefetch) {
            needsRefetch = false;
            onReconnectRef.current?.();
          }
          hadConnection = true;
        }
        try {
          const payload = event.data ? JSON.parse(event.data) : null;
          onEventRef.current?.(name, payload);
        } catch {
          // Ignore malformed event data frames.
        }
      };
      source.addEventListener(name, handler);
      return [name, handler];
    });

    source.onopen = () => {
      setConnectionState('connected');
      if (hadConnection && needsRefetch) {
        needsRefetch = false;
        onReconnectRef.current?.();
      }
      hadConnection = true;
    };

    source.onerror = () => {
      if (hadConnection) {
        needsRefetch = true;
      }
      setConnectionState('reconnecting');
    };

    return () => {
      for (const [name, handler] of listeners) {
        source.removeEventListener(name, handler);
      }
      source.close();
    };
  }, []);

  return connectionState;
}
