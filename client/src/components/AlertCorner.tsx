import React from 'react';
import AgentAvatar from './AgentAvatar';
import SpeechBubble from './SpeechBubble';

// --- Keyframes injected once ---

const KEYFRAMES_ID = 'alert-corner-keyframes';

function ensureKeyframes() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(KEYFRAMES_ID)) return;

  const style = document.createElement('style');
  style.id = KEYFRAMES_ID;
  style.textContent = `
    @keyframes alertCornerSlideUp {
      from {
        opacity: 0;
        transform: translateY(12px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
  `;
  document.head.appendChild(style);
}

// --- Props ---

interface AlertCornerProps {
  agentId: string;
  characterKey: string;
  displayName: string;
  phrase: string;
  onClick: () => void;
}

// --- Component ---

const AlertCorner: React.FC<AlertCornerProps> = React.memo(({
  agentId,
  characterKey,
  displayName,
  phrase,
  onClick,
}) => {
  ensureKeyframes();

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: 16,
    right: 16,
    zIndex: 100,
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    cursor: 'pointer',
    animation: 'alertCornerSlideUp 500ms ease-out forwards',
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
    maxWidth: 64,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  };

  return (
    <div style={containerStyle} onClick={onClick} data-agent-id={agentId}>
      <SpeechBubble text={phrase} position="right" autoHide={0} />
      <div style={avatarColumnStyle}>
        <AgentAvatar
          characterKey={characterKey}
          size="lg"
          state="waiting_input"
          animation="walk"
          direction="down"
        />
        <span style={nameStyle}>{displayName}</span>
      </div>
    </div>
  );
});

AlertCorner.displayName = 'AlertCorner';

export default AlertCorner;
