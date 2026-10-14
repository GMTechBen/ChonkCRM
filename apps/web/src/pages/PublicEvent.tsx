import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { CalendarDays, MapPin, Users } from "lucide-react";
import { api, money } from "@/lib/api";
import { PublicShell, PublicSuccess } from "@/components/PublicShell";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { RegFields, missingRequired, type Answers } from "@/components/RegFields";
import { useStripeCard, StripeCardField } from "@/components/StripeCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const fmtSession = (s: { start_at: string; end_at?: string }) => {
  const a = new Date(s.start_at);
  const d = a.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const t = a.toLocaleString(undefined, { hour: "numeric", minute: "2-digit" });
  const end = s.end_at ? `–${new Date(s.end_at).toLocaleString(undefined, { hour: "numeric", minute: "2-digit" })}` : "";
  return `${d} · ${t}${end}`;
};

export function PublicEvent() {
  const { slug = "" } = useParams();
  const event = useQuery({ queryKey: ["public-event", slug], queryFn: () => api.publicEvents.get(slug), retry: false });

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [priceId, setPriceId] = useState("");
  const [occurrenceId, setOccurrenceId] = useState("");
  const [answers, setAnswers] = useState<Answers>({});
  const [captcha, setCaptcha] = useState("");
  const captchaRequired = useCaptchaRequired();
  const card = useStripeCard();
  const register = useMutation({
    mutationFn: async () => {
      const paid = (event.data?.prices?.length ?? 0) > 0 && !!priceId;
      const token = card.enabled && paid ? await card.tokenize() : undefined;
      return api.publicEvents.register(slug, {
        email, first_name: first, last_name: last,
        price_id: priceId || undefined, occurrence_id: occurrenceId || undefined, answers,
        method: card.enabled && paid ? "card" : undefined, token,
        captcha_token: captcha || undefined,
      });
    },
  });

  if (event.isLoading) return <PublicShell><p className="text-center text-muted-foreground">Loading…</p></PublicShell>;
  if (event.isError || !event.data) return <PublicShell><p className="text-center text-muted-foreground">This event isn’t available.</p></PublicShell>;
  const e = event.data;
  if (register.isSuccess) return <PublicShell><PublicSuccess title="You’re registered!" note={`See you at ${e.title}.`} /></PublicShell>;

  const prices = e.prices ?? [];
  const occ = e.occurrences ?? [];
  const fields = e.config?.registration_fields ?? [];
  const full = e.capacity > 0 && e.registered >= e.capacity;
  const blocked = !email || full || (prices.length > 0 && !priceId) || register.isPending || (captchaRequired && !captcha) || missingRequired(fields, answers);

  return (
    <PublicShell>
      <Link to="/e" className="text-xs text-muted-foreground hover:underline">← All events</Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">{e.title}</h1>
      <div className="mt-3 space-y-1.5 text-sm text-muted-foreground">
        {e.start_at && <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{new Date(e.start_at).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}</p>}
        {e.location && <p className="flex items-center gap-2"><MapPin className="h-4 w-4" />{e.location}</p>}
        <p className="flex items-center gap-2"><Users className="h-4 w-4" />{e.registered}{e.capacity > 0 ? ` / ${e.capacity}` : ""} registered</p>
      </div>
      {e.description && <p className="mt-3 whitespace-pre-wrap text-sm">{e.description}</p>}

      {occ.length > 0 && (
        <div className="mt-5 rounded-lg border bg-muted/20 p-3">
          <p className="text-sm font-medium">Schedule</p>
          <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground">
            {occ.map((s) => <li key={s.id}>{fmtSession(s)}{s.location ? ` · ${s.location}` : ""}</li>)}
          </ul>
        </div>
      )}

      <div className="mt-6 space-y-5">
        {prices.length > 0 && (
          <div>
            <Label>Ticket</Label>
            <div className="mt-1.5 space-y-2">
              {prices.map((pr) => (
                <button key={pr.id} onClick={() => setPriceId(pr.id)}
                  className={cn("flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-accent", priceId === pr.id ? "border-primary bg-primary/5" : "")}>
                  <span>{pr.label}</span><span className="font-medium">{money(pr.amount_cents, pr.currency)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {occ.length > 0 && (
          <div>
            <Label>Which session?</Label>
            <div className="mt-1.5 space-y-2">
              <button onClick={() => setOccurrenceId("")}
                className={cn("flex w-full rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-accent", occurrenceId === "" ? "border-primary bg-primary/5" : "")}>
                All sessions
              </button>
              {occ.map((s) => (
                <button key={s.id} onClick={() => setOccurrenceId(s.id)}
                  className={cn("flex w-full rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-accent", occurrenceId === s.id ? "border-primary bg-primary/5" : "")}>
                  {fmtSession(s)}{s.location ? ` · ${s.location}` : ""}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>First name</Label><Input value={first} onChange={(ev) => setFirst(ev.target.value)} /></div>
          <div><Label>Last name</Label><Input value={last} onChange={(ev) => setLast(ev.target.value)} /></div>
        </div>
        <div><Label>Email *</Label><Input type="email" value={email} onChange={(ev) => setEmail(ev.target.value)} /></div>

        {fields.length > 0 && <div className="border-t pt-5"><RegFields fields={fields} answers={answers} onChange={setAnswers} /></div>}

        {prices.length > 0 && priceId !== "" && <StripeCardField cardRef={card.ref} />}
        <Turnstile onToken={setCaptcha} action="event" />
        {register.isError && <p className="text-sm text-destructive">{register.error instanceof Error ? register.error.message : "Something went wrong."}</p>}
        <Button className="w-full" size="lg" disabled={blocked} onClick={() => register.mutate()}>
          {full ? "Event is full" : register.isPending ? "Registering…" : "Register"}
        </Button>
      </div>
    </PublicShell>
  );
}
