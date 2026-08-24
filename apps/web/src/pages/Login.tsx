import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mountain } from "lucide-react";
import { api, token } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function Login() {
  const nav = useNavigate();
  const [email, setEmail] = useState("admin@opencrm.local");
  const [password, setPassword] = useState("REDACTED");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = mfaToken ? await api.verifyMfa(mfaToken, code) : await api.login(email, password);
      if (res.mfa_required && res.mfa_token) setMfaToken(res.mfa_token);
      else if (res.access_token) { token.set(res.access_token); nav("/"); }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-sm">
        <CardContent className="pt-6">
          <form onSubmit={submit} className="space-y-4">
            <div className="mb-2 flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Mountain className="h-5 w-5" /></div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight">OpenCRM</h1>
                <p className="text-xs text-muted-foreground">Sign in to your account</p>
              </div>
            </div>

            {error && <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}

            {!mfaToken ? (
              <>
                <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                <div className="space-y-1.5"><Label>Password</Label><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              </>
            ) : (
              <div className="space-y-1.5"><Label>MFA code</Label><Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /></div>
            )}

            <Button type="submit" disabled={busy} className="w-full">{busy ? "…" : mfaToken ? "Verify" : "Sign in"}</Button>

            {!mfaToken && (
              <Button asChild variant="outline" className="w-full">
                <a href={api.googleStartUrl()}>Continue with Google</a>
              </Button>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
