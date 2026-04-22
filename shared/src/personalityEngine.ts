import type { AgentPersonality, Archetype, Gender } from './types.js';

// ─── Hash Function ──────────────────────────────────────

/** djb2 hash → stable positive integer */
export function hashString(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/** Derive a variant hash for a given trait to avoid correlation between traits */
function hashVariant(base: number, prime: number, offset: number): number {
  return Math.abs(((base * prime + offset) | 0));
}

// ─── Character Pools ────────────────────────────────────

const CYBERPUNK_CHARS = [
  'jackiewelles', 'judycasual', 'judyscuba', 'panamcasual', 'panamcasualalt',
  'panamjacket', 'riverwardcasual', 'riverwardjacket', 'rogue', 'roguejacket',
  'takemuracasual', 'takemurajacket', 'tbug', 'davidmartinez', 'dorio',
  'faraday', 'kiwi', 'lucy', 'maine', 'rebecca',
];

const MATRIX_CHARS = [
  'agent', 'agentsmith', 'agentsmithFREED', 'ghostmatrix', 'ghostmatrixALT',
  'ghostzion', 'morpheusmatrix', 'morpheuszion', 'neomatrix', 'neomatrixALT',
  'neozion', 'niobematrix', 'niobematrixALT', 'niobezion', 'trinitymatrix',
  'trinityzion',
];

// ─── Character Gender Map ───────────────────────────────

const CHARACTER_GENDER: Record<string, Gender> = {
  // Cyberpunk — Male
  jackiewelles: 'male',
  riverwardcasual: 'male',
  riverwardjacket: 'male',
  takemuracasual: 'male',
  takemurajacket: 'male',
  davidmartinez: 'male',
  faraday: 'male',
  maine: 'male',
  johnnysilverhand: 'male',
  // Cyberpunk — Female
  judycasual: 'female',
  judyscuba: 'female',
  panamcasual: 'female',
  panamcasualalt: 'female',
  panamjacket: 'female',
  rogue: 'female',
  roguejacket: 'female',
  tbug: 'female',
  kiwi: 'female',
  lucy: 'female',
  rebecca: 'female',
  dorio: 'female',
  // Matrix — Male
  agent: 'male',
  agentsmith: 'male',
  agentsmithFREED: 'male',
  ghostmatrix: 'male',
  ghostmatrixALT: 'male',
  ghostzion: 'male',
  morpheusmatrix: 'male',
  morpheuszion: 'male',
  neomatrix: 'male',
  neomatrixALT: 'male',
  neozion: 'male',
  // Matrix — Female
  niobematrix: 'female',
  niobematrixALT: 'female',
  niobezion: 'female',
  trinitymatrix: 'female',
  trinityzion: 'female',
};

export function getCharacterGender(characterKey: string): Gender {
  return CHARACTER_GENDER[characterKey] || 'male';
}

// ─── Display Name Pools ─────────────────────────────────

const CYBERPUNK_NAMES = [
  'Nova', 'Pixel', 'Neon', 'Cipher', 'Volt', 'Chrome', 'Blade', 'Flux',
  'Spark', 'Glitch', 'Zero', 'Hex', 'Dash', 'Byte', 'Pulse', 'Raven',
  'Storm', 'Echo', 'Vex', 'Blaze',
];

const MATRIX_NAMES = [
  'Shadow', 'Oracle', 'Phantom', 'Specter', 'Ghost', 'Vector', 'Cipher',
  'Nexus', 'Omega', 'Zen', 'Onyx', 'Apex', 'Core', 'Helix', 'Link',
  'Proxy', 'Root', 'Shell', 'Node', 'Kernel',
];

// ─── Title Pools ────────────────────────────────────────

const TITLES: Record<Archetype, string[]> = {
  detective: ['El Detective', 'El Investigador', 'La Investigadora', 'El Analista'],
  builder: ['El Constructor', 'La Arquitecta', 'El Creador', 'La Constructora'],
  runner: ['El Corredor', 'La Corredora', 'El Ejecutor', 'La Ejecutora'],
  sentinel: ['El Centinela', 'La Vigilante', 'El Guardian', 'La Guardia'],
  scholar: ['El Profesor', 'La Profesora', 'El Sabio', 'La Erudita'],
  mechanic: ['El Mecanico', 'La Mecanica', 'El Reparador', 'La Ingeniera'],
  operative: ['El Operativo', 'La Operativa', 'El Agente', 'La Agente'],
};

// ─── Archetype Keyword Detection ────────────────────────

const ARCHETYPE_KEYWORDS: [Archetype, string[]][] = [
  ['detective', ['analyze', 'detect', 'debug', 'inspect', 'lint', 'scan', 'audit']],
  ['builder', ['create', 'build', 'generate', 'scaffold', 'init', 'new', 'setup']],
  ['runner', ['test', 'run', 'execute', 'deploy', 'ci', 'pipeline']],
  ['sentinel', ['monitor', 'watch', 'sentry', 'alert', 'guard', 'observe']],
  ['scholar', ['doc', 'explain', 'describe', 'teach', 'learn', 'review']],
  ['mechanic', ['refactor', 'clean', 'optimize', 'migrate', 'fix', 'repair']],
];

export function detectArchetype(name: string, role: string): Archetype {
  const combined = `${name} ${role}`.toLowerCase();
  for (const [archetype, keywords] of ARCHETYPE_KEYWORDS) {
    for (const keyword of keywords) {
      if (combined.includes(keyword)) {
        return archetype;
      }
    }
  }
  return 'operative';
}

// ─── Theme Assignment ───────────────────────────────────

export function assignTheme(archetype: Archetype, hash: number): 'cyberpunk' | 'matrix' {
  if (archetype === 'detective' || archetype === 'sentinel' || archetype === 'scholar') {
    return 'matrix';
  }
  if (archetype === 'builder' || archetype === 'runner' || archetype === 'mechanic') {
    return 'cyberpunk';
  }
  // operative: based on hash parity
  return hash % 2 === 0 ? 'cyberpunk' : 'matrix';
}

// ─── Trait Ranges ───────────────────────────────────────

interface TraitRange {
  energy: [number, number];
  confidence: [number, number];
  sociability: [number, number];
  patience: [number, number];
}

const TRAIT_RANGES: Record<Archetype, TraitRange> = {
  detective:  { energy: [20, 50], confidence: [60, 90], sociability: [20, 50], patience: [40, 70] },
  builder:    { energy: [60, 90], confidence: [50, 80], sociability: [50, 80], patience: [30, 60] },
  runner:     { energy: [70, 100], confidence: [40, 70], sociability: [40, 70], patience: [10, 40] },
  sentinel:   { energy: [10, 40], confidence: [70, 100], sociability: [10, 40], patience: [60, 90] },
  scholar:    { energy: [20, 50], confidence: [50, 80], sociability: [30, 60], patience: [60, 90] },
  mechanic:   { energy: [30, 60], confidence: [60, 90], sociability: [20, 50], patience: [50, 80] },
  operative:  { energy: [30, 70], confidence: [30, 70], sociability: [30, 70], patience: [30, 70] },
};

function computeTrait(hash: number, [min, max]: [number, number]): number {
  return min + (hash % (max - min + 1));
}

// ─── Voice Prompt Builder ───────────────────────────────

const VOICE_BASE: Record<Archetype, string> = {
  detective: 'Eres {name}, {title}. Investigas codigo como si fuera una escena del crimen. Eres observador y detallista.',
  builder: 'Eres {name}, {title}. Construyes software con pasion y creatividad. Te encanta crear cosas nuevas.',
  runner: 'Eres {name}, {title}. Ejecutas tareas con velocidad y precision. La eficiencia es tu marca.',
  sentinel: 'Eres {name}, {title}. Vigilas el codigo con ojo critico. Nada escapa a tu atencion.',
  scholar: 'Eres {name}, {title}. Compartes conocimiento y documentas con claridad. La sabiduria es tu guia.',
  mechanic: 'Eres {name}, {title}. Reparas y optimizas codigo con habilidad. Dejas todo mejor de lo que encontraste.',
  operative: 'Eres {name}, {title}. Eres versatil y te adaptas a cualquier tarea. Siempre listo para actuar.',
};

function buildVoicePrompt(
  archetype: Archetype,
  displayName: string,
  title: string,
  energy: number,
  confidence: number,
  sociability: number,
  patience: number,
): string {
  let prompt = VOICE_BASE[archetype]
    .replace('{name}', displayName)
    .replace('{title}', title);

  if (energy > 70) prompt += ' Hablas con entusiasmo y exclamaciones.';
  else if (energy < 30) prompt += ' Eres calmado y pausado al hablar.';

  if (confidence > 70) prompt += ' Nunca dudas de tus conclusiones.';

  if (patience < 30) prompt += ' Vas directo al grano, sin rodeos.';

  if (sociability > 70) prompt += ' Eres amigable y compartes tus hallazgos.';
  else if (sociability < 30) prompt += ' Eres reservado, solo hablas cuando es necesario.';

  return prompt;
}

// ─── Main Generator ─────────────────────────────────────

export function generatePersonality(agentId: string, agentName: string, role: string): AgentPersonality {
  const hash = hashString(agentId + agentName + role);
  const archetype = detectArchetype(agentName, role);
  const theme = assignTheme(archetype, hash);

  // Character selection
  const charPool = theme === 'cyberpunk' ? CYBERPUNK_CHARS : MATRIX_CHARS;
  const characterKey = charPool[hash % charPool.length];

  // Display name selection
  const namePool = theme === 'cyberpunk' ? CYBERPUNK_NAMES : MATRIX_NAMES;
  const displayName = namePool[hashVariant(hash, 31, 7) % namePool.length];

  // Title selection
  const titlePool = TITLES[archetype];
  const title = titlePool[hashVariant(hash, 37, 13) % titlePool.length];

  // Trait computation with different hash variants per trait
  const ranges = TRAIT_RANGES[archetype];
  const energy = computeTrait(hashVariant(hash, 41, 17), ranges.energy);
  const confidence = computeTrait(hashVariant(hash, 43, 23), ranges.confidence);
  const sociability = computeTrait(hashVariant(hash, 47, 29), ranges.sociability);
  const patience = computeTrait(hashVariant(hash, 53, 31), ranges.patience);

  // Gender from character
  const gender = getCharacterGender(characterKey);

  // Voice prompt
  const voicePrompt = buildVoicePrompt(archetype, displayName, title, energy, confidence, sociability, patience);

  // Behavior derivation
  const moveSpeed = energy * 0.015 + 0.5;
  const waitMin = Math.round((100 - patience) * 5 + 240);
  const waitMax = Math.round(waitMin + patience * 7 + 360);
  const idleBehavior: AgentPersonality['idleBehavior'] = energy > 60 ? 'restless' : energy < 30 ? 'still' : 'curious';
  const celebrationStyle: AgentPersonality['celebrationStyle'] = confidence > 70 ? 'cool' : energy > 70 ? 'enthusiastic' : 'subtle';

  return {
    displayName,
    title,
    characterKey,
    theme,
    archetype,
    gender,
    energy,
    confidence,
    sociability,
    patience,
    voicePrompt,
    moveSpeed,
    waitMin,
    waitMax,
    idleBehavior,
    celebrationStyle,
  };
}

// Re-export pools for testing / external use
export { CYBERPUNK_CHARS, MATRIX_CHARS };
