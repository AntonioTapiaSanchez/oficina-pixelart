/**
 * Voice synthesis — extracts ```voice blocks from agent responses.
 * The agent generates the spoken text as part of its response (same pattern as sprite phrases).
 * No external API calls needed.
 */

/**
 * Extracts the voice phrase from a response containing a ```voice block.
 * Returns the text to speak, or null if no voice block found.
 */
export function extractVoicePhrase(responseText: string): string | null {
  const match = responseText.match(/```voice\s*\n([\s\S]*?)\n\s*```/);
  if (!match) return null;
  const phrase = match[1].trim();
  if (phrase.length < 5) return null;
  return phrase;
}

/**
 * shouldSynthesize checks if there's a voice block to extract.
 */
export function shouldSynthesize(text: string): boolean {
  return extractVoicePhrase(text) !== null;
}

/**
 * synthesizeVerbal extracts the voice block — the agent already generated the spoken version.
 */
export async function synthesizeVerbal(
  _agentName: string,
  _role: string,
  originalResponse: string,
  _archetype: string
): Promise<string | null> {
  return extractVoicePhrase(originalResponse);
}
