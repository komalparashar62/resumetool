"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";

/**
 * Optional browser speech-to-text. Rendered only when the browser exposes SpeechRecognition.
 * The transcript is appended as plain text; CareerOS never analyses audio, tone or confidence.
 */
export function SpeechInput({ onText, disabled }: { onText: (t: string) => void; disabled?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const recRef = useRef<any>(null);

  useEffect(() => {
    const w = window as any;
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => recRef.current?.abort?.();
  }, []);
  if (!supported) return null;

  const start = () => {
    const w = window as any;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = document.documentElement.lang || "en-US";
    rec.onresult = (e: any) => {
      let text = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) text += e.results[i][0].transcript;
      if (text.trim()) onText(text.trim());
    };
    rec.onerror = (e: any) => {
      setErr(e?.error === "not-allowed" ? "Microphone permission was denied." : "Speech recognition stopped. You can keep typing.");
      setListening(false);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setErr(null);
    rec.start();
    setListening(true);
  };
  const stop = () => {
    recRef.current?.stop();
    setListening(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={listening ? stop : start} disabled={disabled} aria-pressed={listening}>
        {listening ? "Stop dictation" : "Dictate (browser speech-to-text)"}
      </Button>
      <span className="text-xs text-slate-500" role="status">
        {listening ? "Listening… text is added to your answer." : "Transcribed by your browser; only the text is used."}
      </span>
      {err && <span className="text-xs text-red-700">{err}</span>}
    </div>
  );
}
