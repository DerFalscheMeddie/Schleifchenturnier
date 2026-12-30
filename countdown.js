// Countdown mit Alarm. Rechnet mit der Uhrzeit, damit er auch in einem Hintergrund-Tab genau bleibt.
import { $, toast } from "./ui.js";
import { loadCountdown, saveCountdown } from "./storage.js";

export function startCountdown(code, defaultMinutes) {
  const minutes = $("cd-minutes");
  const seconds = $("cd-seconds");
  let remaining = 0; // Sekunden, solange der Countdown steht
  let endAt = null; // Zeitpunkt, solange er läuft
  let started = false; // angehalten, aber nicht zurückgesetzt
  let alarm = null;
  let audio = null;

  const secondsLeft = () => (endAt === null ? remaining : Math.max(0, Math.ceil((endAt - Date.now()) / 1000)));
  const save = () => saveCountdown(code, { remaining, endAt, started, minutes: minutes.value, seconds: seconds.value });

  function render() {
    const left = secondsLeft();
    const text = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
    $("cd-display").textContent = text;
    $("cd-display").classList.toggle("expired", alarm !== null);
    $("nav-countdown").textContent = alarm !== null ? "Zeit ist abgelaufen!" : text;
    $("nav-countdown").hidden = endAt === null && !started && alarm === null;
    $("cd-toggle").textContent = endAt !== null ? "Pause" : started ? "Weiter" : "Start";
    $("cd-ack").disabled = alarm === null;
    minutes.disabled = endAt !== null;
    seconds.disabled = endAt !== null;
  }

  function beep() {
    if (!audio) return;
    for (const offset of [0, 0.25]) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = "square";
      tone.frequency.value = 880;
      volume.gain.value = 0.3;
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + offset);
      tone.stop(audio.currentTime + offset + 0.15);
    }
  }

  function prepareAudio() {
    // Browser erlauben Ton erst nach einem Klick auf der Seite.
    audio ??= new AudioContext();
    audio.resume();
  }

  function stopAlarm() {
    clearInterval(alarm);
    alarm = null;
  }

  function tick() {
    if (endAt === null) return;
    if (secondsLeft() === 0) {
      endAt = null;
      remaining = 0;
      started = false;
      $("cd-message").textContent = "Zeit ist abgelaufen!";
      alarm = setInterval(beep, 900);
      beep();
      save();
    }
    render();
  }

  function reset() {
    stopAlarm();
    const clamp = (input, max) => {
      input.value = Math.min(max, Math.max(0, Math.trunc(Number(input.value)) || 0));
      return Number(input.value);
    };
    remaining = clamp(minutes, 180) * 60 + clamp(seconds, 59);
    endAt = null;
    started = false;
    $("cd-message").textContent = "";
    save();
    render();
  }

  $("cd-toggle").onclick = () => {
    prepareAudio();
    if (endAt !== null) {
      remaining = secondsLeft();
      endAt = null;
    } else {
      if (!started) reset();
      if (remaining === 0) {
        toast("Setze zuerst eine neue Countdown-Dauer.", "secondary");
        return;
      }
      endAt = Date.now() + remaining * 1000;
      started = true;
    }
    save();
    render();
  };
  $("cd-reset").onclick = reset;
  $("cd-ack").onclick = () => {
    stopAlarm();
    $("cd-message").textContent = "Alarm quittiert.";
    render();
  };
  minutes.onchange = reset;
  seconds.onchange = reset;
  // Nach dem Neuladen einer laufenden Seite reicht ein beliebiger Klick, damit der Alarm wieder hörbar ist.
  document.addEventListener("pointerdown", prepareAudio, { once: true });

  const saved = loadCountdown(code);
  minutes.value = saved?.minutes ?? defaultMinutes;
  seconds.value = saved?.seconds ?? 0;
  if (saved && (saved.started || saved.endAt) && (saved.endAt === null || saved.endAt > Date.now())) {
    ({ remaining, endAt, started } = saved);
  } else {
    reset();
  }
  render();
  setInterval(tick, 250);

  return {
    /** Übernimmt eine neue Spieldauer, außer der Countdown läuft gerade. */
    setMinutes(value) {
      if (endAt !== null) return;
      minutes.value = value;
      seconds.value = 0;
      reset();
    },
  };
}
