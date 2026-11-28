// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPEECH_PATIENCE, useSpeech } from "@/hooks/use-speech";

type Handlers = { onresult?: (e: unknown) => void; onerror?: (e: { error: string }) => void; onend?: () => void };
let sessions: FakeRecognition[] = [];
class FakeRecognition {
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  stopped = false;
  onresult: Handlers["onresult"] = undefined;
  onerror: Handlers["onerror"] = undefined;
  onend: Handlers["onend"] = undefined;
  start() {
    sessions.push(this);
  }
  stop() {
    this.stopped = true;
    this.onend?.();
  }
  abort() {}
}
const say = (rec: FakeRecognition, transcript: string) => rec.onresult!({ results: [Object.assign([{ transcript }], { isFinal: false })] });

beforeEach(() => {
  vi.useFakeTimers();
  sessions = [];
  (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = FakeRecognition;
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
});

function setup() {
  const seen: Array<[string, boolean]> = [];
  const hook = renderHook(() => useSpeech((t, interim) => seen.push([t, interim])));
  return { hook, seen };
}
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("the microphone is patient", () => {
  it("asks the browser to keep listening instead of letting it decide a pause means 'done'", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    expect(sessions[0].continuous).toBe(true);
    expect(sessions[0].interimResults).toBe(true);
  });

  it("waits through a slow speaker's pauses, and only stops after a few quiet seconds", () => {
    const { hook, seen } = setup();
    act(() => hook.result.current.start());
    act(() => say(sessions[0], "gym"));
    wait(SPEECH_PATIENCE.silenceMs - 500); // a long pause, but not too long
    expect(hook.result.current.listening).toBe(true);
    act(() => say(sessions[0], "gym tomorrow")); // they carry on: the quiet timer starts again
    wait(SPEECH_PATIENCE.silenceMs - 500);
    expect(hook.result.current.listening).toBe(true);
    wait(600); // now it has been quiet long enough
    expect(hook.result.current.listening).toBe(false);
    expect(seen.at(-1)).toEqual(["gym tomorrow", false]); // the finished text, delivered once
    expect(seen.filter(([, interim]) => !interim)).toHaveLength(1);
  });

  it("gives plenty of time before the first word", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    wait(SPEECH_PATIENCE.firstWordMs - 1000);
    expect(hook.result.current.listening).toBe(true);
    wait(1500);
    expect(hook.result.current.listening).toBe(false);
    expect(hook.result.current.error).toMatch(/did not hear anything/i);
  });

  it("if the browser ends the session by itself mid-sentence, it starts again and keeps the words", () => {
    const { hook, seen } = setup();
    act(() => hook.result.current.start());
    wait(1000);
    act(() => say(sessions[0], "gym tomorrow"));
    wait(1000);
    act(() => sessions[0].onend!()); // the browser gave up early
    expect(sessions).toHaveLength(2); // a second session began
    expect(hook.result.current.listening).toBe(true);
    act(() => say(sessions[1], "at six pm"));
    expect(seen.at(-1)).toEqual(["gym tomorrow at six pm", true]); // both halves, in order
    act(() => hook.result.current.stop());
    expect(seen.at(-1)).toEqual(["gym tomorrow at six pm", false]);
  });

  it("does not restart after the person tapped stop, or after a long silence", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    act(() => say(sessions[0], "gym"));
    act(() => hook.result.current.stop());
    expect(sessions).toHaveLength(1);
    expect(hook.result.current.listening).toBe(false);

    act(() => hook.result.current.start());
    act(() => say(sessions[1], "read"));
    wait(SPEECH_PATIENCE.silenceMs + 100);
    expect(hook.result.current.listening).toBe(false);
    expect(sessions).toHaveLength(2);
  });

  it("a recording never runs longer than the limit", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    for (let t = 0; t < SPEECH_PATIENCE.maxMs; t += 3000) {
      act(() => say(sessions[0], `word ${t}`)); // keeps talking, so silence never triggers
      wait(3000);
    }
    expect(hook.result.current.listening).toBe(false);
  });

  it("ignores the browser's own 'no speech' complaint, but reports a real failure", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    act(() => sessions[0].onerror!({ error: "no-speech" }));
    expect(hook.result.current.error).toBe("");
    expect(hook.result.current.listening).toBe(true);
    act(() => sessions[0].onerror!({ error: "network" }));
    expect(hook.result.current.error).toMatch(/internet connection/);
  });
});
