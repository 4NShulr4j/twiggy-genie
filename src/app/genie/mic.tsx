"use client";

/**
 * Voice input: record a short clip, have the server write it down, and put the words in the
 * message box. The user reads them and presses Send, so a misheard word can't approve an order.
 */
import { useEffect, useRef, useState } from "react";

const MAX_SECONDS = 30;

type Props = { disabled: boolean; onText: (text: string) => void; onError: (message: string) => void };

/** One press of the mic, from recording until the words arrive. */
type Take = { cancelled: boolean; recorder?: MediaRecorder };

export function Mic({ disabled, onText, onError }: Props) {
  // Known only in the browser, so the server renders no button.
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(Boolean(navigator.mediaDevices && window.MediaRecorder)), []);

  const [state, setState] = useState<"idle" | "recording" | "writing">("idle");
  const current = useRef<Take | null>(null);

  // A message was sent, or the page is closing: a late result must not refill the box.
  function cancel() {
    const take = current.current;
    if (!take) return;
    take.cancelled = true;
    current.current = null;
    if (take.recorder?.state === "recording") take.recorder.stop();
    setState("idle");
  }
  useEffect(() => {
    if (disabled) cancel();
  }, [disabled]);
  useEffect(() => cancel, []);

  async function write(clip: Blob, take: Take) {
    setState("writing");
    try {
      const res = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": clip.type }, body: clip });
      const body = (await res.json()) as { text?: string; error?: string };
      if (take.cancelled) return;
      if (body.text) onText(body.text);
      else onError(body.error ?? "Didn't catch any words. Try again.");
    } catch {
      if (!take.cancelled) onError("Couldn't send the recording. Try again.");
    }
    if (current.current === take) {
      current.current = null;
      setState("idle");
    }
  }

  async function start() {
    const take: Take = { cancelled: false };
    current.current = take;
    onError("");
    // Genie's own voice must not end up in the recording.
    window.speechSynthesis?.cancel();
    setState("recording");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (!take.cancelled) onError("Allow microphone access to speak your order.");
      return cancel();
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    if (take.cancelled) return release();

    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const limit = setTimeout(() => recorder.state === "recording" && recorder.stop(), MAX_SECONDS * 1000);
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      clearTimeout(limit);
      release();
      if (!take.cancelled) void write(new Blob(chunks, { type: recorder.mimeType }), take);
    };
    take.recorder = recorder;
    recorder.start();
  }

  if (!supported) return null;
  const label = { idle: "Speak your order", recording: "Stop recording", writing: "Writing it down" }[state];
  return (
    <button
      type="button"
      className={state === "idle" ? "mic secondary" : "mic busy"}
      onClick={() => (state === "recording" ? current.current?.recorder?.stop() : void start())}
      disabled={disabled || state === "writing"}
      aria-pressed={state === "recording"}
      aria-label={label}
      title={label}
    >
      <span aria-hidden="true">{state === "recording" ? "⏹" : state === "writing" ? "…" : "🎤"}</span>
    </button>
  );
}
