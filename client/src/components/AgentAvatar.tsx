import React, { useMemo } from 'react';

// --- Sprite path resolution ---

const CYBERPUNK_CHARS = new Set([
  'jackiewelles', 'johnnysilverhand', 'judycasual', 'judyscuba',
  'panamcasual', 'panamcasualalt', 'panamjacket', 'riverwardcasual',
  'riverwardjacket', 'rogue', 'roguejacket', 'takemuracasual',
  'takemurajacket', 'tbug', 'davidmartinez', 'dorio', 'faraday',
  'kiwi', 'lucy', 'maine', 'rebecca'
]);

function getSpritePath(key: string): string {
  return CYBERPUNK_CHARS.has(key)
    ? `/sprites/characters/cyberpunk/${key}.png`
    : `/sprites/characters/matrix/${key}.png`;
}

// --- Constants ---

const FRAME_WIDTH = 96;
const FRAME_HEIGHT = 96;
const SHEET_WIDTH = 288;  // 3 cols * 96
const SHEET_HEIGHT = 384; // 4 rows * 96

const DIRECTION_ROW: Record<string, number> = {
  down: 0,
  left: 1,
  right: 2,
  up: 3,
};

const SIZE_SCALE: Record<string, number> = {
  sm: 0.5,
  md: 0.667,
  lg: 1.0,
  xl: 1.333,
};

// --- Glow styles per agent state ---

function getGlowStyle(state?: string): React.CSSProperties {
  switch (state) {
    case 'working':
      return { animation: 'avatar-glow-working 3.5s ease-in-out infinite' };
    case 'waiting_input':
      return { animation: 'avatar-glow-waiting 3s ease-in-out infinite' };
    case 'done':
      return { animation: 'avatar-glow-success 1.5s ease-in-out forwards' };
    case 'failed':
      return { animation: 'avatar-glow-failure 1.5s ease-in-out forwards' };
    default:
      return {};
  }
}

// --- Props ---

interface AgentAvatarProps {
  characterKey: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  state?: string;
  animation?: 'idle' | 'walk' | 'none';
  direction?: 'down' | 'left' | 'right' | 'up';
  onClick?: () => void;
  style?: React.CSSProperties;
  className?: string;
}

// --- Component ---

const AgentAvatar: React.FC<AgentAvatarProps> = React.memo(({
  characterKey,
  size = 'lg',
  state,
  animation = 'idle',
  direction = 'down',
  onClick,
  style,
  className,
}) => {
  const scale = SIZE_SCALE[size] ?? 1.0;
  const row = DIRECTION_ROW[direction] ?? 0;
  const isGeneric = !characterKey || characterKey === 'generic';

  // Container dimensions (base frame scaled)
  const containerWidth = FRAME_WIDTH * scale;
  const containerHeight = FRAME_HEIGHT * scale;

  // Memoize sprite styles to avoid recalculating on every render
  const spriteStyle = useMemo<React.CSSProperties>(() => {
    if (isGeneric) return {};

    const baseStyle: React.CSSProperties = {
      width: FRAME_WIDTH,
      height: FRAME_HEIGHT,
      backgroundImage: `url(${getSpritePath(characterKey)})`,
      backgroundSize: `${SHEET_WIDTH}px ${SHEET_HEIGHT}px`,
      backgroundRepeat: 'no-repeat',
      imageRendering: 'pixelated',
      transformOrigin: 'bottom center',
      transform: `scale(${scale})`,
    };

    if (animation === 'walk') {
      // Walk animation: step through 3 columns using keyframes
      baseStyle.backgroundPositionY = `${-row * FRAME_HEIGHT}px`;
      baseStyle.animation = `avatar-walk-down 0.8s steps(4) infinite`;
      // The walk keyframes handle background-position-x cycling
    } else if (animation === 'idle') {
      // Idle: show center frame (col 1) with breathing
      baseStyle.backgroundPositionX = `${-1 * FRAME_WIDTH}px`;
      baseStyle.backgroundPositionY = `${-row * FRAME_HEIGHT}px`;
    } else {
      // None: static center frame, no breathing
      baseStyle.backgroundPositionX = `${-1 * FRAME_WIDTH}px`;
      baseStyle.backgroundPositionY = `${-row * FRAME_HEIGHT}px`;
    }

    return baseStyle;
  }, [isGeneric, characterKey, row, animation, scale]);

  // Glow from agent state
  const glowStyle = useMemo(() => getGlowStyle(state), [state]);

  // Container style
  const containerStyle = useMemo<React.CSSProperties>(() => ({
    width: containerWidth,
    height: containerHeight,
    overflow: 'hidden',
    display: 'inline-flex',
    alignItems: 'flex-end',
    justifyContent: 'center',
    cursor: onClick ? 'pointer' : undefined,
    borderRadius: 4,
    ...glowStyle,
    ...style,
  }), [containerWidth, containerHeight, onClick, glowStyle, style]);

  // Fallback for generic / missing character
  if (isGeneric) {
    return (
      <div
        className={className}
        style={{
          ...containerStyle,
          alignItems: 'center',
          background: 'var(--color-bg-element)',
          color: 'var(--color-text-muted)',
          fontSize: containerHeight * 0.5,
          fontFamily: 'var(--font-family)',
        }}
        onClick={onClick}
      >
        ?
      </div>
    );
  }

  // Build class names for breathing animation
  const breathingClass = animation === 'idle' ? 'avatar-breathe-active' : '';

  return (
    <div
      className={`${className ?? ''} ${breathingClass}`.trim() || undefined}
      style={containerStyle}
      onClick={onClick}
    >
      <div style={spriteStyle} />
    </div>
  );
});

AgentAvatar.displayName = 'AgentAvatar';

export default AgentAvatar;
