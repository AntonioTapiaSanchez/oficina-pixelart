import React, { useState, useEffect, useCallback } from 'react';
import AgentAvatar from './AgentAvatar';
import SpeechBubble from './SpeechBubble';

// --- Props ---

interface CelebrationToastProps {
  agentId: string;
  characterKey: string;
  displayName: string;
  result: 'success' | 'failure';
  phrase: string;
  onDone: () => void;
}

// --- Constants ---

const AUTO_DISMISS_MS = 4000;
const FADE_OUT_MS = 500;

// --- Component ---

const CelebrationToast: React.FC<CelebrationToastProps> = React.memo(({
  agentId,
  characterKey,
  displayName,
  result,
  phrase,
  onDone,
}) => {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);

  // Fade in on mount
  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Auto-dismiss timer
  useEffect(() => {
    const fadeTimer = setTimeout(() => {
      setFading(true);
    }, AUTO_DISMISS_MS - FADE_OUT_MS);

    const doneTimer = setTimeout(() => {
      onDone();
    }, AUTO_DISMISS_MS);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [onDone]);

  const avatarDirection = result === 'success' ? 'down' : 'up';
  const avatarState = result === 'success' ? 'done' : 'failed';

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: 90,
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    pointerEvents: 'none',
    opacity: visible && !fading ? 1 : 0,
    transition: fading ? `opacity ${FADE_OUT_MS}ms ease` : 'opacity 400ms ease',
  };

  const avatarColumnStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 2,
  };

  const nameStyle: React.CSSProperties = {
    fontSize: 'var(--font-size-xs)',
    fontFamily: 'inherit',
    color: 'var(--color-text-muted)',
    textAlign: 'center',
    maxWidth: 48,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  };

  return (
    <div style={containerStyle} data-agent-id={agentId}>
      <AgentAvatar
        characterKey={characterKey}
        size="md"
        state={avatarState}
        animation="idle"
        direction={avatarDirection as 'down' | 'up'}
      />
      <div style={avatarColumnStyle}>
        <SpeechBubble text={phrase} position="left" autoHide={0} />
        <span style={nameStyle}>{displayName}</span>
      </div>
    </div>
  );
});

CelebrationToast.displayName = 'CelebrationToast';

export default CelebrationToast;
