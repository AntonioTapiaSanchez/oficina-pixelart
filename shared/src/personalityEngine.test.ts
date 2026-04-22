import { describe, it, expect } from 'vitest';
import {
  generatePersonality,
  detectArchetype,
  assignTheme,
  hashString,
  CYBERPUNK_CHARS,
  MATRIX_CHARS,
} from './personalityEngine.js';
import type { Archetype } from './types.js';

describe('hashString', () => {
  it('returns a positive integer', () => {
    const h = hashString('test-agent');
    expect(h).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(h)).toBe(true);
  });

  it('is deterministic', () => {
    expect(hashString('abc')).toBe(hashString('abc'));
  });

  it('produces different values for different inputs', () => {
    expect(hashString('agent-a')).not.toBe(hashString('agent-b'));
  });

  it('handles empty string', () => {
    const h = hashString('');
    expect(h).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(h)).toBe(true);
  });
});

describe('detectArchetype', () => {
  it('detects detective from keywords', () => {
    expect(detectArchetype('code-analyzer', 'static analysis')).toBe('detective');
    expect(detectArchetype('debugger', 'finds bugs')).toBe('detective');
    expect(detectArchetype('inspector', 'lint code')).toBe('detective');
    expect(detectArchetype('scanner', 'audit security')).toBe('detective');
  });

  it('detects builder from keywords', () => {
    expect(detectArchetype('creator', 'build features')).toBe('builder');
    expect(detectArchetype('scaffolder', 'generate code')).toBe('builder');
    expect(detectArchetype('initializer', 'setup project')).toBe('builder');
  });

  it('detects runner from keywords', () => {
    expect(detectArchetype('test-runner', 'execute tests')).toBe('runner');
    expect(detectArchetype('deployer', 'ci pipeline')).toBe('runner');
  });

  it('detects sentinel from keywords', () => {
    expect(detectArchetype('monitor-agent', 'watch files')).toBe('sentinel');
    expect(detectArchetype('sentry-bot', 'alert on errors')).toBe('sentinel');
    expect(detectArchetype('guardian', 'observe changes')).toBe('sentinel');
  });

  it('detects scholar from keywords', () => {
    expect(detectArchetype('doc-writer', 'explain api')).toBe('scholar');
    expect(detectArchetype('teacher', 'review code')).toBe('scholar');
    expect(detectArchetype('learner', 'describe features')).toBe('scholar');
  });

  it('detects mechanic from keywords', () => {
    expect(detectArchetype('refactorer', 'clean code')).toBe('mechanic');
    expect(detectArchetype('optimizer', 'migrate legacy')).toBe('mechanic');
    expect(detectArchetype('fixer', 'repair bugs')).toBe('mechanic');
  });

  it('falls back to operative for unknown keywords', () => {
    expect(detectArchetype('agent-42', 'generic task')).toBe('operative');
    expect(detectArchetype('worker', 'process data')).toBe('operative');
    expect(detectArchetype('', '')).toBe('operative');
  });
});

describe('assignTheme', () => {
  it('assigns matrix to detective, sentinel, scholar', () => {
    expect(assignTheme('detective', 100)).toBe('matrix');
    expect(assignTheme('sentinel', 100)).toBe('matrix');
    expect(assignTheme('scholar', 100)).toBe('matrix');
  });

  it('assigns cyberpunk to builder, runner, mechanic', () => {
    expect(assignTheme('builder', 100)).toBe('cyberpunk');
    expect(assignTheme('runner', 100)).toBe('cyberpunk');
    expect(assignTheme('mechanic', 100)).toBe('cyberpunk');
  });

  it('assigns operative based on hash parity', () => {
    expect(assignTheme('operative', 100)).toBe('cyberpunk'); // even
    expect(assignTheme('operative', 101)).toBe('matrix');    // odd
  });
});

describe('generatePersonality', () => {
  const p = generatePersonality('agent-1', 'test-runner', 'execute tests');

  it('is deterministic — same input produces same output', () => {
    const p1 = generatePersonality('agent-1', 'test-runner', 'execute tests');
    const p2 = generatePersonality('agent-1', 'test-runner', 'execute tests');
    expect(p1).toEqual(p2);
  });

  it('returns a valid archetype for runner keywords', () => {
    expect(p.archetype).toBe('runner');
  });

  it('assigns cyberpunk theme for runner', () => {
    expect(p.theme).toBe('cyberpunk');
  });

  it('picks a character from the correct pool', () => {
    expect(CYBERPUNK_CHARS).toContain(p.characterKey);
  });

  it('has a non-empty displayName', () => {
    expect(p.displayName.length).toBeGreaterThan(0);
  });

  it('has a non-empty title in Spanish', () => {
    expect(p.title.length).toBeGreaterThan(0);
  });

  it('traits are within valid 0-100 range', () => {
    expect(p.energy).toBeGreaterThanOrEqual(0);
    expect(p.energy).toBeLessThanOrEqual(100);
    expect(p.confidence).toBeGreaterThanOrEqual(0);
    expect(p.confidence).toBeLessThanOrEqual(100);
    expect(p.sociability).toBeGreaterThanOrEqual(0);
    expect(p.sociability).toBeLessThanOrEqual(100);
    expect(p.patience).toBeGreaterThanOrEqual(0);
    expect(p.patience).toBeLessThanOrEqual(100);
  });

  it('traits are within archetype-specific ranges', () => {
    // runner: energy 70-100, confidence 40-70, sociability 40-70, patience 10-40
    expect(p.energy).toBeGreaterThanOrEqual(70);
    expect(p.energy).toBeLessThanOrEqual(100);
    expect(p.confidence).toBeGreaterThanOrEqual(40);
    expect(p.confidence).toBeLessThanOrEqual(70);
    expect(p.sociability).toBeGreaterThanOrEqual(40);
    expect(p.sociability).toBeLessThanOrEqual(70);
    expect(p.patience).toBeGreaterThanOrEqual(10);
    expect(p.patience).toBeLessThanOrEqual(40);
  });

  it('moveSpeed is in valid range (0.5 to 2.0)', () => {
    expect(p.moveSpeed).toBeGreaterThanOrEqual(0.5);
    expect(p.moveSpeed).toBeLessThanOrEqual(2.0);
  });

  it('waitMin < waitMax', () => {
    expect(p.waitMin).toBeLessThan(p.waitMax);
  });

  it('waitMin >= 240 (minimum possible)', () => {
    expect(p.waitMin).toBeGreaterThanOrEqual(240);
  });

  it('idleBehavior is one of the valid values', () => {
    expect(['still', 'restless', 'curious']).toContain(p.idleBehavior);
  });

  it('celebrationStyle is one of the valid values', () => {
    expect(['subtle', 'enthusiastic', 'cool']).toContain(p.celebrationStyle);
  });

  it('voicePrompt is non-empty and contains the displayName', () => {
    expect(p.voicePrompt.length).toBeGreaterThan(0);
    expect(p.voicePrompt).toContain(p.displayName);
  });

  it('voicePrompt contains the title', () => {
    expect(p.voicePrompt).toContain(p.title);
  });
});

describe('generatePersonality — detective (matrix theme)', () => {
  const p = generatePersonality('det-1', 'code-analyzer', 'analyze bugs');

  it('detects detective archetype', () => {
    expect(p.archetype).toBe('detective');
  });

  it('assigns matrix theme', () => {
    expect(p.theme).toBe('matrix');
  });

  it('picks character from matrix pool', () => {
    expect(MATRIX_CHARS).toContain(p.characterKey);
  });

  it('detective traits are in range', () => {
    expect(p.energy).toBeGreaterThanOrEqual(20);
    expect(p.energy).toBeLessThanOrEqual(50);
    expect(p.confidence).toBeGreaterThanOrEqual(60);
    expect(p.confidence).toBeLessThanOrEqual(90);
  });
});

describe('generatePersonality — builder (cyberpunk theme)', () => {
  const p = generatePersonality('bld-1', 'feature-creator', 'build new features');

  it('detects builder archetype', () => {
    expect(p.archetype).toBe('builder');
  });

  it('assigns cyberpunk theme', () => {
    expect(p.theme).toBe('cyberpunk');
  });

  it('picks character from cyberpunk pool', () => {
    expect(CYBERPUNK_CHARS).toContain(p.characterKey);
  });
});

describe('generatePersonality — sentinel', () => {
  const p = generatePersonality('sen-1', 'sentry-analyst', 'monitor errors');

  it('detects sentinel archetype', () => {
    expect(p.archetype).toBe('sentinel');
  });

  it('assigns matrix theme', () => {
    expect(p.theme).toBe('matrix');
  });

  it('sentinel traits are in range', () => {
    expect(p.energy).toBeGreaterThanOrEqual(10);
    expect(p.energy).toBeLessThanOrEqual(40);
    expect(p.patience).toBeGreaterThanOrEqual(60);
    expect(p.patience).toBeLessThanOrEqual(90);
  });
});

describe('generatePersonality — scholar', () => {
  const p = generatePersonality('sch-1', 'doc-writer', 'explain apis');

  it('detects scholar archetype', () => {
    expect(p.archetype).toBe('scholar');
  });

  it('assigns matrix theme', () => {
    expect(p.theme).toBe('matrix');
  });
});

describe('generatePersonality — mechanic', () => {
  const p = generatePersonality('mech-1', 'refactorer', 'clean up code');

  it('detects mechanic archetype', () => {
    expect(p.archetype).toBe('mechanic');
  });

  it('assigns cyberpunk theme', () => {
    expect(p.theme).toBe('cyberpunk');
  });
});

describe('generatePersonality — operative (fallback)', () => {
  const p = generatePersonality('op-1', 'generic-worker', 'process data');

  it('falls back to operative', () => {
    expect(p.archetype).toBe('operative');
  });

  it('theme depends on hash', () => {
    expect(['cyberpunk', 'matrix']).toContain(p.theme);
  });

  it('character is from the matching pool', () => {
    const pool = p.theme === 'cyberpunk' ? CYBERPUNK_CHARS : MATRIX_CHARS;
    expect(pool).toContain(p.characterKey);
  });
});

describe('generatePersonality — edge cases', () => {
  it('handles empty name and role gracefully', () => {
    const p = generatePersonality('id-only', '', '');
    expect(p.archetype).toBe('operative');
    expect(p.displayName.length).toBeGreaterThan(0);
    expect(p.characterKey.length).toBeGreaterThan(0);
    expect(p.voicePrompt.length).toBeGreaterThan(0);
  });

  it('handles empty agentId gracefully', () => {
    const p = generatePersonality('', 'test-runner', 'run');
    expect(p.archetype).toBe('runner');
    expect(p.displayName.length).toBeGreaterThan(0);
  });

  it('handles all empty strings gracefully', () => {
    const p = generatePersonality('', '', '');
    expect(p.archetype).toBe('operative');
    expect(p.moveSpeed).toBeGreaterThanOrEqual(0.5);
    expect(p.moveSpeed).toBeLessThanOrEqual(2.0);
  });

  it('different agentIds produce different personalities', () => {
    const p1 = generatePersonality('agent-a', 'test-runner', 'run tests');
    const p2 = generatePersonality('agent-b', 'test-runner', 'run tests');
    // At minimum the hash-derived fields should differ (statistically)
    const differ = p1.characterKey !== p2.characterKey ||
                   p1.displayName !== p2.displayName ||
                   p1.energy !== p2.energy;
    expect(differ).toBe(true);
  });
});

describe('generatePersonality — moveSpeed derivation', () => {
  it('moveSpeed formula: energy * 0.015 + 0.5', () => {
    const p = generatePersonality('ms-test', 'test-runner', 'run tests');
    const expected = p.energy * 0.015 + 0.5;
    expect(p.moveSpeed).toBeCloseTo(expected, 10);
  });

  it('moveSpeed is at least 0.5 (minimum energy 0)', () => {
    // Even with energy=0 (not possible in practice), formula yields 0.5
    // For operative min energy=30: 30*0.015+0.5 = 0.95
    const p = generatePersonality('slow-id', '', '');
    expect(p.moveSpeed).toBeGreaterThanOrEqual(0.5);
  });
});

describe('generatePersonality — behavior derivation', () => {
  it('high-energy agent is restless', () => {
    // runner has energy 70-100, so always > 60 → restless
    const p = generatePersonality('run-1', 'test-runner', 'run tests');
    expect(p.idleBehavior).toBe('restless');
  });

  it('low-energy agent is still', () => {
    // sentinel has energy 10-40; when energy < 30 → still
    // We need to find a sentinel with energy < 30
    // Since it's deterministic, let's check the trait range allows it
    const p = generatePersonality('sen-still', 'sentry-analyst', 'monitor errors');
    if (p.energy < 30) {
      expect(p.idleBehavior).toBe('still');
    } else if (p.energy > 60) {
      expect(p.idleBehavior).toBe('restless');
    } else {
      expect(p.idleBehavior).toBe('curious');
    }
  });

  it('celebrationStyle follows confidence/energy rules', () => {
    const p = generatePersonality('cel-1', 'test-runner', 'run tests');
    if (p.confidence > 70) {
      expect(p.celebrationStyle).toBe('cool');
    } else if (p.energy > 70) {
      expect(p.celebrationStyle).toBe('enthusiastic');
    } else {
      expect(p.celebrationStyle).toBe('subtle');
    }
  });
});

describe('generatePersonality — johnnysilverhand exclusion', () => {
  it('johnnysilverhand is NOT in the cyberpunk pool', () => {
    expect(CYBERPUNK_CHARS).not.toContain('johnnysilverhand');
  });
});
