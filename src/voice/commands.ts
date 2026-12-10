export type VoiceCommand = 'pause' | 'slow' | 'replay' | 'rest' | 'skip' | 'ready'

// One exact phrase per command, from the plan's voice command table.
export const voicePhrases: Record<VoiceCommand, string> = {
  pause: 'pause',
  slow: 'slow down',
  replay: 'show me again',
  rest: 'more rest',
  skip: 'skip this',
  ready: 'ready',
}

const byPhrase = new Map<string, VoiceCommand>(
  (Object.keys(voicePhrases) as VoiceCommand[]).map(command => [voicePhrases[command], command]),
)

// Exact match after case, outer punctuation and whitespace normalization. Anything else,
// including extra words ("please pause") or numbers ("pause 2"), is not a command.
export function parseVoiceCommand(transcript: string): VoiceCommand | null {
  const phrase = transcript.trim().toLowerCase().replace(/[.!?,]+$/, '').replace(/\s+/g, ' ').trim()
  return byPhrase.get(phrase) ?? null
}
