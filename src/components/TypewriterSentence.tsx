"use client";

import { useEffect, useState } from "react";

interface Props {
  text: string;
  animate: boolean;
}

// Reveals `text` one character at a time when `animate` is true (a
// just-arrived sentence). Historical sentences render immediately —
// animating all 150 on first load would make the page feel slow.
export function TypewriterSentence({ text, animate }: Props) {
  const [visibleChars, setVisibleChars] = useState(animate ? 0 : text.length);
  const [done, setDone] = useState(!animate);

  useEffect(() => {
    if (!animate) return;
    let i = 0;
    const speed = Math.max(12, Math.min(35, 900 / text.length));
    const id = setInterval(() => {
      i += 1;
      setVisibleChars(i);
      if (i >= text.length) {
        clearInterval(id);
        setDone(true);
      }
    }, speed);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <span>
      {text.slice(0, visibleChars)}
      {!done && <span className="caret" aria-hidden />}
    </span>
  );
}
