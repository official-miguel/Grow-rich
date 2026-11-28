"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** The slice of the Web Speech API we use (it is not in TypeScript's DOM lib in every version). */
interface RecResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecEvent {
  results: ArrayLike<RecResult>;
}
interface Rec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecCtor = new () => Rec;

function ctor(): RecCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  // Only shown when the person (or their browser policy) has already said no: otherwise the browser asks for permission itself.
  "not-allowed": "Microphone access is off for this site. Click the lock icon beside the address, allow Microphone, then tap the mic again.",
  "service-not-allowed": "Voice entry is not allowed in this browser right now.",
  "audio-capture": "No microphone was found.",
  network: "Voice entry needs an internet connection.",
  "language-not-supported": "This browser cannot recognise that language.",
};

/**
 * How patient the microphone is. Browsers decide "you have finished" after a very short pause, which cuts off people who
 * speak slowly. So we ask the browser to keep listening and decide ourselves:
 *  - before the first word we wait `firstWordMs`;
 *  - after each word we wait `silenceMs` of quiet before stopping;
 *  - `maxMs` is the longest a single recording can run.
 * If the browser ends the session by itself while we are still within those limits, we quietly start it again and keep
 * the words so far.
 */
export const SPEECH_PATIENCE = { silenceMs: 4000, firstWordMs: 10000, maxMs: 90000 };

export interface SpeechOptions {
  lang?: string;
  silenceMs?: number;
  firstWordMs?: number;
  maxMs?: number;
}

/**
 * Voice entry through the browser's own speech recognition (Chrome, Edge, Safari). Nothing is installed and no key is needed,
 * but in Chrome and Edge the audio is transcribed by the browser vendor's service, so the UI says so.
 * `onText` gets the running transcript while speaking (interim = true) and the finished text once at the end (interim = false).
 */
export function useSpeech(onText: (text: string, interim: boolean) => void, options: SpeechOptions = {}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");

  const cb = useRef(onText);
  cb.current = onText;
  const opts = useRef({ ...SPEECH_PATIENCE, ...options });
  opts.current = { ...SPEECH_PATIENCE, ...options };

  const recRef = useRef<Rec | null>(null);
  const want = useRef(false); // we still intend to listen
  const startedAt = useRef(0);
  const lastWordAt = useRef(0);
  const heardAny = useRef(false);
  const kept = useRef(""); // words from earlier sessions of this recording
  const latest = useRef(""); // everything heard so far in this recording
  const quietTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = () => {
    if (quietTimer.current) clearTimeout(quietTimer.current);
    if (maxTimer.current) clearTimeout(maxTimer.current);
    quietTimer.current = maxTimer.current = null;
  };

  const finish = useCallback(() => {
    want.current = false;
    clearTimers();
    recRef.current = null;
    setListening(false);
    const text = latest.current.trim();
    if (text) cb.current(text, false);
    else setError("I did not hear anything. Tap the mic and try again.");
  }, []);

  const stop = useCallback(() => {
    want.current = false;
    clearTimers();
    const rec = recRef.current;
    if (rec) rec.stop(); // its onend finishes the recording
    else finish();
  }, [finish]);

  const armQuietTimer = useCallback(() => {
    if (quietTimer.current) clearTimeout(quietTimer.current);
    quietTimer.current = setTimeout(stop, heardAny.current ? opts.current.silenceMs : opts.current.firstWordMs);
  }, [stop]);

  const begin = useCallback(() => {
    const C = ctor();
    if (!C) return;
    const rec = new C();
    rec.lang = opts.current.lang || (typeof navigator !== "undefined" && navigator.language) || "en-US";
    rec.continuous = true; // do not let the browser decide that a pause means we are done
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    const began = Date.now();
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      latest.current = `${kept.current} ${text}`.trim();
      heardAny.current = true;
      lastWordAt.current = Date.now();
      armQuietTimer();
      cb.current(latest.current, true);
    };
    rec.onerror = (e) => {
      if (e.error === "aborted" || e.error === "no-speech") return; // our own timers decide when silence is too long
      want.current = false;
      clearTimers();
      setError(ERRORS[e.error] ?? "Voice entry stopped unexpectedly. Try again.");
    };
    rec.onend = () => {
      const within = Date.now() - startedAt.current < opts.current.maxMs;
      const stillWaiting = Date.now() - (heardAny.current ? lastWordAt.current : startedAt.current) < (heardAny.current ? opts.current.silenceMs : opts.current.firstWordMs);
      // The browser ended the session by itself, but the person has not finished: carry on, keeping what was said.
      if (want.current && within && stillWaiting && Date.now() - began > 400) {
        kept.current = latest.current;
        begin();
        return;
      }
      finish();
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch {
      want.current = false;
      clearTimers();
      recRef.current = null;
      setListening(false);
      setError("Voice entry could not start. Try again.");
    }
  }, [armQuietTimer, finish]);

  useEffect(() => {
    setSupported(ctor() !== null);
    return () => {
      want.current = false;
      clearTimers();
      recRef.current?.abort();
    };
  }, []);

  const start = useCallback(() => {
    if (!ctor()) return;
    setError("");
    recRef.current?.abort();
    clearTimers();
    kept.current = "";
    latest.current = "";
    heardAny.current = false;
    want.current = true;
    startedAt.current = Date.now();
    lastWordAt.current = startedAt.current;
    setListening(true);
    maxTimer.current = setTimeout(stop, opts.current.maxMs);
    armQuietTimer();
    begin();
  }, [armQuietTimer, begin, stop]);

  return { supported, listening, error, start, stop };
}
