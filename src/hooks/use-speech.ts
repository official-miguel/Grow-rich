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
  "no-speech": "I did not hear anything. Tap the mic and try again.",
  "audio-capture": "No microphone was found.",
  network: "Voice entry needs an internet connection.",
  "language-not-supported": "This browser cannot recognise that language.",
};

/**
 * Voice entry through the browser's own speech recognition (Chrome, Edge, Safari). Nothing is installed and no key is needed,
 * but in Chrome and Edge the audio is transcribed by the browser vendor's service, so the UI says so. `onText` gets the
 * running transcript (interim=true while still speaking) and the final text once.
 */
export function useSpeech(onText: (text: string, interim: boolean) => void, lang?: string) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recRef = useRef<Rec | null>(null);
  const cb = useRef(onText);
  cb.current = onText;

  useEffect(() => {
    setSupported(ctor() !== null);
    return () => recRef.current?.abort();
  }, []);

  const stop = useCallback(() => recRef.current?.stop(), []);

  const start = useCallback(() => {
    const C = ctor();
    if (!C) return;
    setError("");
    recRef.current?.abort();
    const rec = new C();
    rec.lang = lang || (typeof navigator !== "undefined" && navigator.language) || "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let text = "";
      let final = true;
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (!e.results[i].isFinal) final = false;
      }
      cb.current(text.trim(), !final);
    };
    rec.onerror = (e) => {
      if (e.error !== "aborted") setError(ERRORS[e.error] ?? "Voice entry stopped unexpectedly. Try again.");
    };
    rec.onend = () => {
      setListening(false);
      if (recRef.current === rec) recRef.current = null;
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setError("Voice entry could not start. Try again.");
    }
  }, [lang]);

  return { supported, listening, error, start, stop };
}
