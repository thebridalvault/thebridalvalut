/*
 * Scan feedback tones (OQ-24, D-130), made with Web Audio so there are no sound files to load.
 * A scan is a key event, which counts as a user gesture, so the context may start on the first one.
 * Fails silently where audio isn't available.
 */
let ctx: AudioContext | null = null;

const TONES = {
  // One short high beep.
  success: [{ hz: 1320, at: 0, len: 0.07, type: 'sine' }],
  // Two low buzzes: unmistakably "no".
  error: [
    { hz: 220, at: 0, len: 0.12, type: 'square' },
    { hz: 180, at: 0.16, len: 0.16, type: 'square' },
  ],
} as const;

export function playScanSound(kind: keyof typeof TONES) {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime;
    for (const tone of TONES[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone.type;
      osc.frequency.value = tone.hz;
      gain.gain.setValueAtTime(0.0001, t0 + tone.at);
      gain.gain.exponentialRampToValueAtTime(kind === 'error' ? 0.08 : 0.15, t0 + tone.at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + tone.at + tone.len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + tone.at);
      osc.stop(t0 + tone.at + tone.len + 0.02);
    }
  } catch {
    // No audio device or blocked: the visual feedback still shows.
  }
}
