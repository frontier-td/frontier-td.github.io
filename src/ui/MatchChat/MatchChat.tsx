import { useEffect, useRef, useState } from 'react';
import { LOBBY_LIMITS, PRESET_CHAT_MESSAGES, type ConnectionInfo } from '../../multiplayer/protocol';
import { IconClose } from '../common/icons';

export interface MatchChatProps {
  conn: ConnectionInfo;
  onSend: (text: string, kind?: 'text' | 'preset') => void;
  onClose: () => void;
}

/** In-match room chat drawer: text input + one-tap presets, shared with the lobby chat history. */
export function MatchChat({ conn, onSend, onClose }: MatchChatProps) {
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const lobby = conn.lobby;
  const messages = lobby?.chat ?? [];

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!lobby) return null;

  const send = (text: string, kind: 'text' | 'preset' = 'text') => {
    const clean = text.trim();
    if (!clean) return;
    onSend(clean, kind);
    setInput('');
  };

  return (
    <div className="mc-wrap" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="mc-panel panel-frame" role="dialog" aria-modal="false" aria-label="Room chat">
        <header className="mc-head">
          <div>
            <p className="overline">Room {lobby.id}</p>
            <h2>Room chat <em>{lobby.players.filter((p) => p.online !== false).length} online</em></h2>
          </div>
          <button type="button" className="icon-btn small" onClick={onClose} aria-label="Close room chat">
            <IconClose size={17} />
          </button>
        </header>
        <div className="mc-list" ref={listRef} role="log" aria-live="polite" aria-label="Room chat messages">
          {messages.length === 0 && <p className="mc-empty">No messages yet — say hello or tap a preset.</p>}
          {messages.map((msg) => {
            if (msg.kind === 'system') return <div className="mc-system" key={msg.id}>{msg.text}</div>;
            return (
              <div className={`mc-row ${msg.playerId === conn.playerId ? 'mine' : ''}`} key={msg.id}>
                <span className="mc-name" style={{ color: msg.accent }}>
                  {msg.name}
                  {msg.playerId === lobby.hostId ? ' ★' : ''}
                </span>
                <span className={`mc-text ${msg.kind === 'preset' ? 'preset' : ''}`}>{msg.text}</span>
              </div>
            );
          })}
        </div>
        <div className="mc-presets" aria-label="Preset messages">
          {PRESET_CHAT_MESSAGES.map((text) => (
            <button key={text} type="button" className="mc-preset" onClick={() => send(text, 'preset')}>
              {text}
            </button>
          ))}
        </div>
        <form
          className="mc-form"
          onSubmit={(e) => {
            e.preventDefault();
            send(input, 'text');
          }}
        >
          <input
            type="text"
            maxLength={LOBBY_LIMITS.chatMax}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Message the room…"
            aria-label="Room chat message"
            autoComplete="off"
          />
          <button type="submit" className="btn cyan small" disabled={!input.trim()}>Send</button>
        </form>
        {!conn.permissions.chat && <p className="mc-denied">You do not have permission to chat in this room.</p>}
      </section>
    </div>
  );
}
