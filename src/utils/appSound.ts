let audioContext: AudioContext | null = null;
const APP_SOUND_PREFERENCE_KEY = 'gloryday_app_sounds_enabled';

export function getAppSoundsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try { return window.localStorage.getItem(APP_SOUND_PREFERENCE_KEY) !== 'false'; }
  catch { return true; }
}

export function setAppSoundsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(APP_SOUND_PREFERENCE_KEY, enabled ? 'true' : 'false'); }
  catch {}
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return null;
  try {
    audioContext ||= new window.AudioContext();
    return audioContext;
  } catch {
    return null;
  }
}

/** Unlock Web Audio on the first user gesture so later in-app alerts can sound. */
export function unlockAppSounds(): void {
  const context = getAudioContext();
  if (context?.state === 'suspended') void context.resume().catch(() => {});
}

/** Short, low-volume tones; no audio file or network request is required. */
export function playAppSound(kind: 'success' | 'message' | 'payment' = 'success'): void {
  if (!getAppSoundsEnabled()) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  const context = getAudioContext();
  if (!context) return;

  const play = () => {
    if (context.state !== 'running') return;
    const notes = kind === 'message'
      ? [{ frequency: 740, offset: 0, duration: 0.13 }]
      : kind === 'payment'
        ? [{ frequency: 660, offset: 0, duration: 0.12 }, { frequency: 880, offset: 0.11, duration: 0.16 }]
        : [{ frequency: 587, offset: 0, duration: 0.11 }, { frequency: 784, offset: 0.1, duration: 0.15 }];

    for (const note of notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const startAt = context.currentTime + note.offset;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(note.frequency, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.055, startAt + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + note.duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + note.duration + 0.02);
    }
  };

  if (context.state === 'suspended') {
    void context.resume().then(play).catch(() => {});
    return;
  }
  play();
}
