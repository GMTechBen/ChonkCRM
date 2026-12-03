import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { Turnstile, useCaptchaRequired } from "../components/Turnstile";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#F9F6EC]">
      <img src="/chonk-logo.svg" alt="Chonk CRM" className="absolute left-6 top-6 h-24" />
      <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-8 shadow-sm ring-1 ring-slate-200">{children}</div>
    </div>
  );
}

// VerifyEmail runs the token from the email link on mount.
export function VerifyEmail() {
  const [params] = useSearchParams();
  const [state, setState] = useState<"working" | "ok" | "error">("working");
  useEffect(() => {
    const t = params.get("token");
    if (!t) { setState("error"); return; }
    api.verifyEmail(t).then(() => setState("ok")).catch(() => setState("error"));
  }, [params]);
  return (
    <Shell>
      <h1 className="text-xl font-semibold text-slate-900">Email verification</h1>
      {state === "working" && <p className="text-sm text-slate-500">Verifying…</p>}
      {state === "ok" && <p className="text-sm text-green-700">Your email is confirmed. Thanks!</p>}
      {state === "error" && <p className="text-sm text-red-700">This link is invalid or has expired.</p>}
      <Link to="/" className="block text-center text-sm text-blue-700 hover:underline">Go to my account</Link>
    </Shell>
  );
}

// ForgotPassword requests a reset email.
export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState("");
  const [capReset, setCapReset] = useState(0);
  const captchaRequired = useCaptchaRequired();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    if (captchaRequired && !captcha) { setError("Please complete the verification below"); return; }
    setBusy(true);
    try {
      await api.forgotPassword(email, captcha);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setCaptcha(""); setCapReset((n) => n + 1); // single-use token — refresh for retry
    } finally { setBusy(false); }
  }
  return (
    <Shell>
      <h1 className="text-xl font-semibold text-slate-900">Reset your password</h1>
      {sent ? (
        <p className="text-sm text-slate-600">If an account exists for {email}, we've sent a reset link. Check your inbox.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">Email</span>
            <input type="email" name="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <Turnstile onToken={setCaptcha} action="portal_forgot" resetSignal={capReset} />
          <button disabled={busy || (captchaRequired && !captcha)} className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "…" : "Send reset link"}
          </button>
        </form>
      )}
      <Link to="/login" className="block text-center text-sm text-blue-700 hover:underline">Back to sign in</Link>
    </Shell>
  );
}

// ResetPassword sets a new password from the token in the email link.
export function ResetPassword() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = params.get("token") ?? "";

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      await api.resetPassword(token, pw);
      nav("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally { setBusy(false); }
  }
  return (
    <Shell>
      <h1 className="text-xl font-semibold text-slate-900">Choose a new password</h1>
      {!token && <p className="text-sm text-red-700">Missing reset token.</p>}
      {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">New password</span>
          <input type="password" name="new-password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </label>
        <button disabled={busy || !token || pw.length < 8} className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "…" : "Set new password"}
        </button>
      </form>
    </Shell>
  );
}
