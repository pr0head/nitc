// A short tone of two notes for what the player should look at (sky-live.js), once in ten seconds at the most. Whether it is wanted is
// kept in the settings. A browser lets a page sound only after it was touched: till then the sound is asleep.
import { prefs } from './prefs.js';

const EVERY_MS = 10_000, NOTES = [880, 1175], NOTE_S = 0.13, LOUD = 0.18;

export function createChime({ Context = globalThis.AudioContext ?? globalThis.webkitAudioContext, settings = prefs, now = () => Date.now() } = {}) {
  let audio = null, last = -Infinity;
  function play() {
    const start = audio.currentTime + 0.02;
    NOTES.forEach((pitch, i) => {
      const tone = audio.createOscillator(), loud = audio.createGain(), from = start + i * NOTE_S * 1.2;
      tone.frequency.value = pitch;
      // eased in and out, or it clicks
      loud.gain.setValueAtTime(0, from); loud.gain.linearRampToValueAtTime(LOUD, from + 0.015); loud.gain.linearRampToValueAtTime(0, from + NOTE_S);
      tone.connect(loud); loud.connect(audio.destination);
      tone.start(from); tone.stop(from + NOTE_S);
    });
  }
  const chime = {
    get able() { return !!Context; },
    get on() { return settings.skySound; },
    // wanted, but the page hasn't been touched yet
    get asleep() { return !!Context && settings.skySound && !audio; },
    // by a press of the player's
    wake() { if (!Context) return; try { audio ??= new Context(); if (audio.state !== 'running') audio.resume?.()?.catch?.(() => {}); } catch { audio = null; } },
    // → whether it has sounded
    ring() {
      if (!settings.skySound || !audio || now() - last < EVERY_MS) return false;
      last = now();
      // a phone puts it to sleep with the page
      Promise.resolve(audio.state === 'running' ? null : audio.resume?.()).then(play).catch(() => {});
      return true;
    },
    // by a press; switched on it is heard at once
    toggle() { settings.set({ skySound: !settings.skySound }); if (settings.skySound) { chime.wake(); last = -Infinity; chime.ring(); } },
  };
  return chime;
}
