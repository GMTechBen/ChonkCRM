import { useEffect, useRef, useState } from "react";

// Cloudflare Turnstile widget for the portal's public auth forms (login, register,
// forgot-password). Fetches the sitekey from the API's /public/config and renders
// nothing when CAPTCHA is disabled (empty sitekey), so local dev and self-hosters
// without Turnstile still submit normally. Tokens are single-use — the parent bumps
// resetSignal to get a fresh one after a failed submit.
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
  }
}

const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const SCRIPT_ID = "cf-turnstile-script";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";

let configPromise: Promise<{ turnstile_sitekey: string }> | null = null;
function loadConfig() {
  if (!configPromise) {
    configPromise = fetch(`${BASE}/public/config`).then((r) => r.json()).catch(() => ({ turnstile_sitekey: "" }));
  }
  return configPromise;
}

export function Turnstile({ onToken, action, resetSignal }: { onToken: (t: string) => void; action?: string; resetSignal?: number }) {
  const [sitekey, setSitekey] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);

  useEffect(() => {
    loadConfig().then((c) => setSitekey(c.turnstile_sitekey || ""));
  }, []);

  // Single-use tokens: after a failed submit the parent bumps resetSignal.
  useEffect(() => {
    if (resetSignal && window.turnstile && widgetId.current !== undefined) {
      window.turnstile.reset(widgetId.current);
      onToken("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  useEffect(() => {
    if (!sitekey || !ref.current) return;
    if (!document.getElementById(SCRIPT_ID)) {
      const s = document.createElement("script");
      s.id = SCRIPT_ID; s.src = SCRIPT_SRC; s.async = true; s.defer = true;
      document.head.appendChild(s);
    }
    let cancelled = false;
    const tryRender = () => {
      if (cancelled) return;
      if (window.turnstile && ref.current && widgetId.current === undefined) {
        widgetId.current = window.turnstile.render(ref.current, {
          sitekey, action,
          callback: (t: string) => onToken(t),
          "expired-callback": () => onToken(""),
          "error-callback": () => onToken(""),
        });
      } else if (widgetId.current === undefined) {
        setTimeout(tryRender, 200);
      }
    };
    tryRender();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sitekey]);

  if (!sitekey) return null;
  return <div ref={ref} className="my-1" />;
}

// useCaptchaRequired reports whether a token is required (sitekey configured) so
// forms can gate their submit button.
export function useCaptchaRequired(): boolean {
  const [required, setRequired] = useState(false);
  useEffect(() => {
    loadConfig().then((c) => setRequired(!!c.turnstile_sitekey));
  }, []);
  return required;
}
