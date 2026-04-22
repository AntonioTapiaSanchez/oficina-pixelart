import React, { useState, useEffect, useCallback } from 'react';

// --- Props ---

interface SpeechBubbleProps {
  text: string;
  position?: 'top' | 'left' | 'right';
  autoHide?: number;
  onHidden?: () => void;
  style?: React.CSSProperties;
}

// --- Triangle pointer styles per position ---

function getPointerStyle(position: 'top' | 'left' | 'right'): React.CSSProperties {
  const base: React.CSSProperties = {
    position: 'absolute',
    width: 0,
    height: 0,
  };

  switch (position) {
    case 'top':
      return {
        ...base,
        bottom: -5,
        left: '50%',
        transform: 'translateX(-50%)',
        borderLeft: '5px solid transparent',
        borderRight: '5px solid transparent',
        borderTop: '5px solid rgba(15, 15, 17, 0.85)',
      };
    case 'left':
      return {
        ...base,
        right: -5,
        top: '50%',
        transform: 'translateY(-50%)',
        borderTop: '5px solid transparent',
        borderBottom: '5px solid transparent',
        borderLeft: '5px solid rgba(15, 15, 17, 0.85)',
      };
    case 'right':
      return {
        ...base,
        left: -5,
        top: '50%',
        transform: 'translateY(-50%)',
        borderTop: '5px solid transparent',
        borderBottom: '5px solid transparent',
        borderRight: '5px solid rgba(15, 15, 17, 0.85)',
      };
  }
}

// --- Component ---

const SpeechBubble: React.FC<SpeechBubbleProps> = React.memo(({
  text,
  position = 'top',
  autoHide = 4000,
  onHidden,
  style,
}) => {
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);

  // Fade in on mount
  useEffect(() => {
    // Use rAF to ensure the initial opacity:0 is painted before transitioning
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Auto-hide timer
  useEffect(() => {
    if (autoHide <= 0) return;

    const fadeTimer = setTimeout(() => {
      setFading(true);
    }, autoHide);

    return () => clearTimeout(fadeTimer);
  }, [autoHide]);

  // After fade-out completes, notify parent
  const handleTransitionEnd = useCallback(() => {
    if (fading) {
      onHidden?.();
    }
  }, [fading, onHidden]);

  const bubbleStyle: React.CSSProperties = {
    position: 'relative',
    background: 'rgba(15, 15, 17, 0.85)',
    color: '#E8E8EA',
    borderRadius: 6,
    padding: '6px 10px',
    maxWidth: 180,
    wordWrap: 'break-word',
    fontSize: 'var(--font-size-xs)',
    fontFamily: 'inherit',
    lineHeight: 1.3,
    opacity: visible && !fading ? 1 : 0,
    transition: 'opacity 400ms ease',
    pointerEvents: 'none',
    whiteSpace: 'pre-wrap',
    ...style,
  };

  return (
    <div style={bubbleStyle} onTransitionEnd={handleTransitionEnd}>
      {text}
      <div style={getPointerStyle(position)} />
    </div>
  );
});

SpeechBubble.displayName = 'SpeechBubble';

export default SpeechBubble;
