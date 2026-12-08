import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { PublicShell } from "@/components/PublicShell";
import { VolunteerOpportunities } from "@/components/VolunteerOpportunities";

// Generic, reusable volunteer signup page. Lists active opportunities with their
// shifts (date/time + spots remaining) via the shared VolunteerOpportunities
// component, which also handles per-shift guest signup. Opportunities tied to an
// event surface a "For: {event_title}" label here.
export function PublicVolunteer() {
  const opps = useQuery({ queryKey: ["public-volunteer"], queryFn: () => api.publicVolunteer.list(), retry: false });

  return (
    <PublicShell wide>
      <h1 className="text-2xl font-semibold tracking-tight">Volunteer with us</h1>
      <p className="mt-2 text-muted-foreground">
        Give your time and talent. Pick a shift below and we'll be in touch.
      </p>

      <div className="mt-6">
        {opps.isLoading && <p className="text-sm text-muted-foreground">Loading opportunities…</p>}
        {opps.isError && <p className="text-sm text-destructive">Couldn't load opportunities right now.</p>}
        {opps.data && opps.data.length === 0 && (
          <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            No volunteer opportunities are open right now. Please check back soon.
          </div>
        )}
        {opps.data && opps.data.length > 0 && (
          <VolunteerOpportunities opportunities={opps.data} showEventLabel />
        )}
      </div>
    </PublicShell>
  );
}
