import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// Cloudflare Turnstile widget for public forms. Fetches the sitekey from the API's
// public config; renders nothing when CAPTCHA is disabled (empty sitekey), so dev
// and self-hosters without Turnstile still submit normally. The token is single-use
// — reset() clears it for another attempt after a failed/expired submit.
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
    };
  }
}

const SCRIPT_ID = "cf-turnstile-script";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";

// Fetch the public config once per page load and share it (a form page mounts both
// <Turnstile> and useCaptchaRequired — this avoids a duplicate request each).
let configPromise: Promise<{ turnstile_sitekey: string }> | null = null;
function loadConfig() {
  if (!configPromise) configPromise = api.publicConfig().catch(() => ({ turnstile_sitekey: "" }));
  return configPromise;
}

export function Turnstile({ onToken, action, resetSignal }: { onToken: (t: string) => void; action?: string; resetSignal?: number }) {
  const [sitekey, setSitekey] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);

  useEffect(() => {
    loadConfig().then((c) => setSitekey(c.turnstile_sitekey || ""));
  }, []);

  // Tokens are single-use; after a submit the parent bumps resetSignal to get a
  // fresh one (needed on pages that submit repeatedly, e.g. the auction).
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
  return <div ref={ref} className="my-2" />;
}

// Whether a captcha token is required (sitekey configured). Forms use this to know
// if they must wait for a token before enabling submit.
export function useCaptchaRequired(): boolean {
  const [required, setRequired] = useState(false);
  useEffect(() => {
    loadConfig().then((c) => setRequired(!!c.turnstile_sitekey));
  }, []);
  return required;
}
