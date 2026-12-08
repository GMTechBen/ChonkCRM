import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CalendarDays, MapPin, Users, CheckCircle2, CalendarCheck } from "lucide-react";
import { api, type VolunteerOpportunity, type VolunteerShift } from "@/lib/api";
import { Turnstile, useCaptchaRequired } from "@/components/Turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

// Shared, reusable list of volunteer opportunities with per-shift guest signup
// (name + email + Turnstile captcha → POST /public/volunteer-signup). Used by the
// standalone /volunteer page and by the public event detail ("this event needs
// volunteers"). Opportunities carrying an event link show a "For: {event_title}"
// label so they read correctly on the generic /volunteer page.
export function VolunteerOpportunities({
  opportunities,
  showEventLabel = false,
}: {
  opportunities: VolunteerOpportunity[];
  showEventLabel?: boolean;
}) {
  return (
    <div className="space-y-5">
      {opportunities.map((o) => (
        <OpportunityCard key={o.id} opp={o} showEventLabel={showEventLabel} />
      ))}
    </div>
  );
}

function OpportunityCard({ opp, showEventLabel }: { opp: VolunteerOpportunity; showEventLabel: boolean }) {
  const typeLabel = opp.type.replace(/_/g, " ");
  return (
    <div className="rounded-xl border bg-background p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{opp.title}</h2>
        {opp.type && <Badge variant="secondary" className="capitalize">{typeLabel}</Badge>}
      </div>
      {showEventLabel && opp.event_title && (
        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-primary">
          <CalendarCheck className="h-3.5 w-3.5" /> For: {opp.event_title}
        </p>
      )}
      {opp.location && (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <MapPin className="h-3.5 w-3.5" /> {opp.location}
        </p>
      )}
      {opp.description && <p className="mt-2 text-sm text-muted-foreground">{opp.description}</p>}

      <div className="mt-4 space-y-2">
        {opp.shifts.length === 0 && (
          <p className="text-sm text-muted-foreground">No shifts scheduled yet.</p>
        )}
        {opp.shifts.map((sh) => <ShiftRow key={sh.id} shift={sh} />)}
      </div>
    </div>
  );
}

function fmtShift(sh: VolunteerShift): string {
  const start = new Date(sh.start_at);
  const date = start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const time = start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sh.end_at) {
    const end = new Date(sh.end_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return `${date} · ${time} – ${end}`;
  }
  return `${date} · ${time}`;
}

function ShiftRow({ shift }: { shift: VolunteerShift }) {
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [captcha, setCaptcha] = useState("");
  const captchaRequired = useCaptchaRequired();

  const spotsLeft = shift.capacity > 0 ? Math.max(0, shift.capacity - shift.signup_count) : null;
  const full = spotsLeft === 0;

  const signup = useMutation({
    mutationFn: () =>
      api.publicVolunteer.signup({
        shift_id: shift.id, email, first_name: first, last_name: last,
        captcha_token: captcha || undefined,
      }),
  });

  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {fmtShift(shift)}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {shift.role_name && <span>{shift.role_name} ·</span>}
            <Users className="h-3 w-3" />
            {spotsLeft === null ? "Open" : full ? "Full" : `${spotsLeft} spot${spotsLeft === 1 ? "" : "s"} left`}
          </p>
        </div>
        {!signup.isSuccess && (
          <Button
            size="sm"
            variant={open ? "ghost" : "default"}
            disabled={full}
            onClick={() => setOpen((v) => !v)}
          >
            {full ? "Full" : open ? "Cancel" : "Sign up"}
          </Button>
        )}
      </div>

      {signup.isSuccess && (
        <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-emerald-600">
          <CheckCircle2 className="h-4 w-4" /> You're signed up — thank you!
        </p>
      )}

      {open && !signup.isSuccess && (
        <div className="mt-3 space-y-3 border-t pt-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <div><Label>First name</Label><Input value={first} onChange={(e) => setFirst(e.target.value)} /></div>
            <div><Label>Last name</Label><Input value={last} onChange={(e) => setLast(e.target.value)} /></div>
          </div>
          <div><Label>Email *</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <Turnstile onToken={setCaptcha} action="volunteer" />
          {signup.isError && (
            <p className="text-sm text-destructive">
              {signup.error instanceof Error ? signup.error.message : "Something went wrong."}
            </p>
          )}
          <Button
            size="sm"
            disabled={!email || signup.isPending || (captchaRequired && !captcha)}
            onClick={() => signup.mutate()}
          >
            {signup.isPending ? "Signing up…" : "Confirm signup"}
          </Button>
        </div>
      )}
    </div>
  );
}
