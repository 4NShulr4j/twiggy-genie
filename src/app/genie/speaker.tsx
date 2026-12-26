"use client";

/** Reads Genie's replies aloud with the browser's own voices: no key, no model request. Off by default. */
import { useEffect, useRef, useState } from "react";

const SAVED = "genie-speak";

type Props = { busy: boolean; reply: string };

export function Speaker({ busy, reply }: Props) {
  // Shown only where the browser has a voice to speak with. Some load their voices late.
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const check = () => setSupported(synth.getVoices().length > 0);
    check();
    synth.addEventListener("voiceschanged", check);
    setOn(localStorage.getItem(SAVED) === "on");
    return () => {
      synth.removeEventListener("voiceschanged", check);
      synth.cancel();
    };
  }, []);

  // Speak a reply when it finishes. A chat restored on page load was never busy, so it stays quiet.
  const wasBusy = useRef(false);
  useEffect(() => {
    const finished = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (busy) window.speechSynthesis?.cancel();
    if (!finished || !on || !reply) return;
    const speech = new SpeechSynthesisUtterance(reply);
    // Hindi written in Devanagari needs a Hindi voice; Hinglish reads fine in Indian English.
    speech.lang = /\p{sc=Devanagari}/u.test(reply) ? "hi-IN" : "en-IN";
    window.speechSynthesis.speak(speech);
  }, [busy, on, reply]);

  // New chat leaves nothing to read.
  useEffect(() => {
    if (!reply) window.speechSynthesis?.cancel();
  }, [reply]);

  if (!supported) return null;
  return (
    <button
      type="button"
      className="new-chat small"
      aria-pressed={on}
      onClick={() => {
        if (on) window.speechSynthesis.cancel();
        localStorage.setItem(SAVED, on ? "off" : "on");
        setOn(!on);
      }}
    >
      <span aria-hidden="true">{on ? "🔊" : "🔇"}</span> Spoken replies {on ? "on" : "off"}
    </button>
  );
}
