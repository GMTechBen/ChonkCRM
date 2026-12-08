import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, MapPin, Users, Check } from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const resolveImg = (u?: string) => (!u ? "" : u.startsWith("http") ? u : `${API_URL}${u}`);
import { api, money } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";
import { ImageGallery } from "@/components/ImageGallery";
import { VolunteerOpportunities } from "@/components/VolunteerOpportunities";
import { RegFields, missingRequired, type Answers } from "@/components/RegFields";
import { useCart } from "@/lib/cart";
import { Button } from "@/components/ui/button";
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
  const navigate = useNavigate();
  const { add } = useCart();
  const event = useQuery({ queryKey: ["public-event", slug], queryFn: () => api.publicEvents.get(slug), retry: false });
  const eventId = event.data?.id ?? "";
  const volOpps = useQuery({
    queryKey: ["public-event-volunteer", eventId],
    queryFn: () => api.publicVolunteer.list(eventId),
    enabled: !!eventId,
    retry: false,
  });

  const [priceId, setPriceId] = useState("");
  const [occurrenceId, setOccurrenceId] = useState("");
  const [answers, setAnswers] = useState<Answers>({});
  const [added, setAdded] = useState(false);

  if (event.isLoading) return <PublicShell><p className="text-center text-muted-foreground">Loading…</p></PublicShell>;
  if (event.isError || !event.data) return <PublicShell><p className="text-center text-muted-foreground">This event isn’t available.</p></PublicShell>;
  const e = event.data;

  const prices = e.prices ?? [];
  const occ = e.occurrences ?? [];
  const fields = e.config?.registration_fields ?? [];
  const full = e.capacity > 0 && e.registered >= e.capacity;
  const selectedPrice = prices.find((p) => p.id === priceId);
  const selectedOcc = occ.find((o) => o.id === occurrenceId);
  const blocked = full || (prices.length > 0 && !priceId) || missingRequired(fields, answers);

  // Add-to-cart carries all registration detail; the attendee's email is collected
  // once at checkout. Server re-prices from price_id, so feeCents is display-only.
  const addToCart = () => {
    const sessionLabel = selectedOcc ? fmtSession(selectedOcc) : occ.length > 0 ? "All sessions" : "";
    const attendeeLabel = [selectedPrice?.label, sessionLabel].filter(Boolean).join(" · ") || undefined;
    add({
      kind: "event_registration",
      event_id: e.id,
      occurrence_id: occurrenceId || undefined,
      price_id: priceId || undefined,
      answers: Object.keys(answers).length ? answers : undefined,
      title: e.title,
      feeCents: selectedPrice?.amount_cents ?? 0,
      attendeeLabel,
    });
    setAdded(true);
    // Reset per-attendee fields so the same session can be added again.
    setAnswers({});
    setTimeout(() => setAdded(false), 1800);
  };

  const gallery = (e.images && e.images.length ? e.images : e.image_url ? [e.image_url] : []).map(resolveImg);
  const mapsUrl = e.location ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location)}` : "";

  return (
    <PublicShell>
      <Link to="/e" className="text-xs text-muted-foreground hover:underline">← All events</Link>

      <ImageGallery images={gallery} alt={e.title} className="mt-2" />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {e.event_type && <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold capitalize text-primary">{e.event_type.replace(/_/g, " ")}</span>}
      </div>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{e.title}</h1>
      <div className="mt-3 space-y-1.5 text-sm text-muted-foreground">
        {e.start_at && <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{new Date(e.start_at).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}</p>}
        {e.location && (
          <p className="flex items-center gap-2">
            <MapPin className="h-4 w-4" />
            <a href={mapsUrl} target="_blank" rel="noreferrer" className="hover:underline">{e.location}</a>
          </p>
        )}
        <p className="flex items-center gap-2"><Users className="h-4 w-4" />{e.registered}{e.capacity > 0 ? ` / ${e.capacity}` : ""} registered</p>
      </div>

      {e.description && (
        <div className="mt-6 border-t pt-6">
          <h2 className="text-sm font-semibold">About this event</h2>
          <p className="mt-2 whitespace-pre-wrap text-base leading-relaxed text-foreground/90">{e.description}</p>
        </div>
      )}

      {occ.length > 0 && (
        <div className="mt-6 rounded-lg border bg-muted/20 p-3">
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

        {fields.length > 0 && <div className="border-t pt-5"><RegFields fields={fields} answers={answers} onChange={setAnswers} /></div>}

        <Button className="w-full" size="lg" disabled={blocked} onClick={addToCart}>
          {full ? "Event is full"
            : added ? <><Check className="mr-1 h-4 w-4" /> Added to cart</>
            : selectedPrice ? `Add to cart · ${money(selectedPrice.amount_cents, selectedPrice.currency)}` : "Add to cart"}
        </Button>
        {added && (
          <Button variant="outline" className="w-full" onClick={() => navigate("/checkout")}>
            Go to checkout
          </Button>
        )}
        <p className="text-center text-xs text-muted-foreground">
          Add more attendees or items, then enter your details once at checkout.
        </p>
      </div>

      {volOpps.data && volOpps.data.length > 0 && (
        <div className="mt-8 border-t pt-6">
          <h2 className="text-xl font-semibold tracking-tight">Help make this happen — volunteer</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            This event needs volunteers. Pick a shift below and we'll be in touch.
          </p>
          <div className="mt-4">
            <VolunteerOpportunities opportunities={volOpps.data} />
          </div>
        </div>
      )}
    </PublicShell>
  );
}
