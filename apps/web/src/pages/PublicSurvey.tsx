import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Cat, CheckCircle2 } from "lucide-react";
import { api, type SurveyField } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";

const asStr = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const asArr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

export function PublicSurvey() {
  const { slug = "" } = useParams();
  const survey = useQuery({ queryKey: ["public-survey", slug], queryFn: () => api.publicSurveys.get(slug), retry: false });

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [comment, setComment] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [done, setDone] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [capReset, setCapReset] = useState(0);
  const captchaRequired = useCaptchaRequired();

  const submit = useMutation({
    mutationFn: () => api.publicSurveys.submit(slug, {
      first_name: first, last_name: last, email, comment,
      answers: JSON.stringify(answers),
      captcha_token: captcha || undefined,
    }),
    onSuccess: () => setDone(true),
    onError: () => { setCaptcha(""); setCapReset((n) => n + 1); }, // single-use token — refresh for retry
  });

  if (survey.isLoading) return <Shell><p className="text-center text-muted-foreground">Loading…</p></Shell>;
  if (survey.isError || !survey.data) return <Shell><p className="text-center text-muted-foreground">This form isn’t available.</p></Shell>;

  const s = survey.data;
  const isPetition = s.kind === "petition";

  if (done) {
    return (
      <Shell>
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <CheckCircle2 className="h-12 w-12 text-emerald-500" />
          <h2 className="text-xl font-semibold">{asStr(s.settings?.thank_you, "Thank you!")}</h2>
          <p className="text-sm text-muted-foreground">Your {isPetition ? "signature" : "response"} has been recorded.</p>
        </div>
      </Shell>
    );
  }

  const setAns = (id: string, v: string | string[]) => setAnswers((a) => ({ ...a, [id]: v }));
  const canSubmit = (isPetition ? !!(first && email) : true) && !(captchaRequired && !captcha);

  return (
    <Shell>
      <h1 className="text-2xl font-semibold tracking-tight">{s.title}</h1>
      {s.description && <p className="mt-2 text-muted-foreground">{s.description}</p>}

      <div className="mt-6 space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>First name{isPetition && " *"}</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
        </div>
        <div><Label>Email{isPetition && " *"}</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>

        {(s.fields ?? []).map((f: SurveyField) => (
          <FieldInput key={f.id} f={f} value={answers[f.id]} onChange={(v) => setAns(f.id, v)} />
        ))}

        {isPetition && (
          <div><Label>Comment (optional)</Label><Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Why does this matter to you?" /></div>
        )}

        {submit.isError && <p className="text-sm text-destructive">{submit.error instanceof Error ? submit.error.message : "Something went wrong."}</p>}
        <Turnstile onToken={setCaptcha} action="survey_submit" resetSignal={capReset} />
        <Button className="w-full" size="lg" disabled={!canSubmit || submit.isPending} onClick={() => submit.mutate()}>
          {isPetition ? "Add my name" : "Submit"}
        </Button>
      </div>
    </Shell>
  );
}

function FieldInput({ f, value, onChange }: { f: SurveyField; value: string | string[] | undefined; onChange: (v: string | string[]) => void }) {
  const label = asStr(f.props.label, "Question");
  const opts = asArr(f.props.options);
  return (
    <div>
      <Label>{label}</Label>
      {f.type === "short_text" && <Input value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} />}
      {f.type === "long_text" && <Textarea rows={3} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} />}
      {f.type === "dropdown" && (
        <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      )}
      {f.type === "radio" && (
        <div className="mt-1 space-y-1.5">
          {opts.map((o) => (
            <label key={o} className="flex items-center gap-2 text-sm">
              <input type="radio" name={f.id} checked={value === o} onChange={() => onChange(o)} /> {o}
            </label>
          ))}
        </div>
      )}
      {f.type === "checkbox" && (
        <div className="mt-1 space-y-1.5">
          {opts.map((o) => {
            const arr = Array.isArray(value) ? value : [];
            return (
              <label key={o} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={arr.includes(o)} onChange={(e) => onChange(e.target.checked ? [...arr, o] : arr.filter((x) => x !== o))} /> {o}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-muted/30">
      <div className="mx-auto flex max-w-xl flex-col px-4 py-10">
        <div className="mb-6 flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Cat className="h-5 w-5" /></div>
          <span className="text-base font-semibold tracking-tight">Chonk</span>
        </div>
        <div className="rounded-xl border bg-background p-6 shadow-sm sm:p-8">{children}</div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Powered by Chonk</p>
      </div>
    </div>
  );
}
