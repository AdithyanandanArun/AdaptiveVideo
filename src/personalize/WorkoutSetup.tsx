import type { WorkoutPreferences } from './index'

export function WorkoutSetup({ preferences, onChange, hasJumpingJacks }: {
  preferences: WorkoutPreferences
  onChange: (preferences: WorkoutPreferences) => void
  hasJumpingJacks: boolean
}) {
  return (
    <fieldset className="workout-setup" aria-describedby="workout-settings-note">
      <legend>Workout settings</legend>
      <p id="workout-settings-note" className="workout-setup-note">Adjust the session before you begin.</p>
      <label>Workout mode
        <select value={preferences.style} onChange={event => onChange({
          ...preferences, style: event.currentTarget.value as WorkoutPreferences['style'],
        })}>
          <option value="sync">Sync Mode</option>
          <option value="personalized">Personalized Mode</option>
          <option value="technique">Technique Mode</option>
        </select>
      </label>
      <label>Preferred tempo
        <select value={preferences.tempo ?? ''} onChange={event => onChange({
          ...preferences, tempo: Number(event.currentTarget.value) || null,
        })}>
          <option value="">Automatic</option>
          {[2, 3, 4, 5, 6].map(seconds => <option value={seconds} key={seconds}>{seconds} seconds per rep</option>)}
        </select>
      </label>
      {preferences.style === 'personalized' && <label>Difficulty
        <select value={preferences.difficulty} onChange={event => onChange({
          ...preferences, difficulty: event.currentTarget.value as WorkoutPreferences['difficulty'],
        })}>
          <option value="lighter">Lighter · fewer reps, longer rest</option>
          <option value="standard">As reviewed</option>
          <option value="higher">Higher · more reps, shorter rest</option>
        </select>
      </label>}
      {hasJumpingJacks && <label className="substitution-option">
        <input type="checkbox" checked={preferences.substituteJacks} onChange={event => onChange({
          ...preferences, substituteJacks: event.currentTarget.checked,
        })} />
        Replace jumping jacks with squats for this workout plan
      </label>}
      {preferences.style === 'technique' && <p>Watch at a controlled pace, repeat demonstrations and use basic camera cues when available.</p>}
    </fieldset>
  )
}
