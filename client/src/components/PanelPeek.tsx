import React from 'react';
import AgentAvatar from './AgentAvatar';
import SpeechBubble from './SpeechBubble';

// --- Props ---

interface PanelPeekProps {
  agentId: string;
  characterKey: string;
  displayName: string;
  phrase?: string;
  onClick: () => void;
}

// --- Component ---

const PanelPeek: React.FC<PanelPeekProps> = React.memo(({
  agentId,
  characterKey,
  displayName,
  phrase,
  onClick,
}) => {
  // AgentAvatar sm = 0.5 scale, frame 96 → 48px rendered height
  // Show top ~60% → clip container height to 60% of rendered avatar height
  const avatarRenderedHeight = 96 * 0.5; // 48px
  const clipHeight = Math.round(avatarRenderedHeight * 0.6); // ~29px

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: 0,
    left: 8,
    zIndex: 50,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 4,
    cursor: 'pointer',
    opacity: 0,
    animation: 'panelPeekFadeIn 500ms ease-out forwards',
  };

  const clipStyle: React.CSSProperties = {
    width: 48 * 0.5, // match avatar sm container width
    height: clipHeight,
    overflow: 'hidden',
    position: 'relative',
  };

  const avatarWrapperStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
  };

  return (
    <>
      <style>{`
        @keyframes panelPeekFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>
      <div style={containerStyle} onClick={onClick} data-agent-id={agentId}>
        {phrase && (
          <SpeechBubble text={phrase} position="top" autoHide={4000} />
        )}
        <div style={clipStyle}>
          <div style={avatarWrapperStyle}>
            <AgentAvatar
              characterKey={characterKey}
              size="sm"
              animation="idle"
              direction="down"
            />
          </div>
        </div>
      </div>
    </>
  );
});

PanelPeek.displayName = 'PanelPeek';

export default PanelPeek;
