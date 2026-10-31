// Tiny 8-bit sound effects with Web Audio, no files. Browsers only allow sound after the first click or key.
let ctx: AudioContext | null = null;
let muted = false;

const TUNES = {
  blip: [[880, 0.05]],
  chime: [[660, 0.08], [990, 0.12]],
  coin: [[988, 0.06], [1319, 0.15]],
  win: [[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.25]],
  talk: [[440, 0.03]],
  fanfare: [[523, 0.08], [523, 0.08], [523, 0.08], [659, 0.18], [784, 0.1], [1047, 0.4]],
} as const;

export type Sound = keyof typeof TUNES;

// Kept in the module, so every sound call checks it without passing it around.
export function setMuted(value: boolean) {
  muted = value;
}

// Plays a tune as square-wave beeps, one note after another.
export function sfx(sound: Sound) {
  if (muted || typeof window === "undefined") return;
  try {
    ctx ??= new AudioContext();
    let t = ctx.currentTime;
    for (const [freq, dur] of TUNES[sound]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur);
      t += dur;
    }
  } catch {
    // No audio support: the game just stays silent.
  }
}
