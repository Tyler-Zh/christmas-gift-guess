import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

export function useChannel(auth) {
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef(null);
  const hostKey = auth.hostKey || '';
  const token = auth.token || '';

  useEffect(() => {
    const socket = io({ auth: { hostKey, token } });
    socketRef.current = socket;
    const onState = (next) => setState(next);
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    socket.on('state', onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('state', onState);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [hostKey, token]);

  function emit(event, payload = {}) {
    const socket = socketRef.current;
    if (!socket) return Promise.resolve({ ok: false, error: 'Connecting…' });
    return new Promise((resolve) => {
      socket.emit(event, payload, (result) => {
        resolve(result || { ok: false, error: 'No response from the room.' });
      });
    });
  }

  return { state, connected, emit };
}
