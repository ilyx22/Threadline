"use client";

import * as React from "react";
import css from "./page.module.css";

function tell(token: string, kind: "open" | "play") {
  // Keeps going if they leave straight away. Never blocks the page.
  void fetch(`/api/p/${token}/seen`, { method: "POST", body: kind, keepalive: true }).catch(() => {});
}

/** Counts one open per tab, once a person has really had it on screen for 3 seconds (link previews don't). */
export function Seen({ token }: { token: string }) {
  React.useEffect(() => {
    const key = `seen-${token}`;
    try {
      if (sessionStorage.getItem(key)) return;
    } catch {
      // Storage blocked: count it anyway.
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = setTimeout(() => {
        document.removeEventListener("visibilitychange", start);
        try {
          sessionStorage.setItem(key, "1");
        } catch {}
        tell(token, "open");
      }, 3000);
    };
    document.addEventListener("visibilitychange", start);
    start();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
    };
  }, [token]);
  return null;
}

/** The video loads only when they press play, so the page stays fast. */
export function Player({ src, token, name, label }: { src: string | null; token: string | null; name: string; label?: string }) {
  const [playing, setPlaying] = React.useState(false);
  if (!src) return <div className={css.video}><p>Your video goes here</p></div>;
  if (playing) return <iframe className={css.video} src={src} title={name ? `A video for ${name}` : "Video"} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />;
  return (
    <button
      type="button"
      className={css.video}
      onClick={() => {
        setPlaying(true);
        if (token) tell(token, "play");
      }}
    >
      <span aria-hidden className={css.play} />
      <span>{name ? `${name}, I made this for you` : (label ?? "Play the video")}</span>
    </button>
  );
}
