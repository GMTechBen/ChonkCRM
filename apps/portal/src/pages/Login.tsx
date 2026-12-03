import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { Turnstile, useCaptchaRequired } from "../components/Turnstile";

export function Login() {
  const nav = useNavigate();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [capReset, setCapReset] = useState(0);
  const captchaRequired = useCaptchaRequired();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (captchaRequired && !captcha) { setError("Please complete the verification below"); return; }
    setBusy(true);
    try {
      if (mode === "login") await api.login(email, password, captcha);
      else await api.register(email, password, first, last, captcha);
      nav("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setCaptcha(""); setCapReset((n) => n + 1); // single-use token — refresh for retry
    } finally { setBusy(false); }
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center bg-[#F9F6EC]">
      <img src="/chonk-logo.svg" alt="Chonk CRM" className="absolute left-6 top-6 h-24" />
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">My Account</h1>
          <p className="text-sm text-slate-500">{mode === "login" ? "Sign in to your member account" : "Create your member account"}</p>
        </div>
        {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        {mode === "register" && (
          <div className="flex gap-2">
            <Field label="First" value={first} onChange={setFirst} name="fname" autoComplete="given-name" />
            <Field label="Last" value={last} onChange={setLast} name="lname" autoComplete="family-name" />
          </div>
        )}
        <Field label="Email" type="email" value={email} onChange={setEmail} name="email" autoComplete="username" />
        <Field label="Password" type="password" value={password} onChange={setPassword} name="password"
          autoComplete={mode === "register" ? "new-password" : "current-password"} />
        <Turnstile onToken={setCaptcha} action="portal_auth" resetSignal={capReset} />
        <button type="submit" disabled={busy || (captchaRequired && !captcha)} className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
          {busy ? "…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
        <button type="button" onClick={() => setMode(mode === "login" ? "register" : "login")} className="w-full text-center text-sm text-blue-700 hover:underline">
          {mode === "login" ? "Need an account? Register" : "Have an account? Sign in"}
        </button>
        {mode === "login" && (
          <Link to="/forgot" className="block text-center text-xs text-slate-500 hover:underline">Forgot password?</Link>
        )}
      </form>
    </div>
  );
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; type?: string; name?: string; autoComplete?: string }) {
  return (
    <label className="block flex-1">
      <span className="mb-1 block text-sm font-medium text-slate-700">{props.label}</span>
      <input className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
        type={props.type ?? "text"} name={props.name} autoComplete={props.autoComplete}
        value={props.value} onChange={(e) => props.onChange(e.target.value)} />
    </label>
  );
}
