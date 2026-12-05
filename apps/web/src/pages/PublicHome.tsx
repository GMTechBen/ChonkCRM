import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight, CalendarDays, MapPin, ShoppingBag, Heart, HandHeart, IdCard,
} from "lucide-react";
import { api, money, type EventItem, type Product } from "@/lib/api";
import { PublicNav } from "@/components/PublicNav";
import { Button } from "@/components/ui/button";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
const resolveImg = (u?: string) => (!u ? "" : u.startsWith("http") ? u : `${API_URL}${u}`);

// The org's primary donation page lives at /give/:slug, but there's no public
// endpoint to discover its slug, so the Donate CTA points at /join (which offers
// membership + giving). TODO: point to the org's primary donation page.
const DONATE_TO = "/join";

const eventImg = (e: EventItem) => resolveImg(e.image_url || e.images?.[0]);
const productImg = (p: Product) => resolveImg(p.image_url || p.images?.[0]);

// Lowest price across a product's variants, for a "from $X" label.
const fromPrice = (p: Product): string => {
  const variants = p.variants ?? [];
  if (variants.length === 0) return "";
  const min = Math.min(...variants.map((v) => v.price_cents));
  return variants.length > 1 ? `from ${money(min)}` : money(min);
};

export function PublicHome() {
  const events = useQuery({ queryKey: ["public-events"], queryFn: () => api.publicEvents.list(), retry: false });
  const products = useQuery({ queryKey: ["public-products"], queryFn: api.publicStore.products, retry: false });

  const featuredEvents = (events.data ?? []).slice(0, 3);
  const featuredProducts = (products.data ?? []).slice(0, 4);

  return (
    <div className="min-h-screen bg-muted/30">
      <PublicNav />

      {/* Hero */}
      <section className="border-b bg-gradient-to-b from-primary/10 to-background">
        <div className="mx-auto max-w-5xl px-4 py-20 text-center sm:py-28">
          <div className="mx-auto mb-6 flex items-center justify-center gap-2">
            <img src="/chonk-mark.svg" alt="" className="h-10 w-auto" />
            <span className="text-base font-semibold tracking-tight">Chonk Cat Collective</span>
          </div>
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
            Powered by people who care
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">
            Join a community working for a better tomorrow. Every gift, every event, and
            every helping hand brings our mission a little closer.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg">
              <Link to={DONATE_TO}>
                <Heart className="mr-2 h-5 w-5" /> Donate
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/e">
                Browse events <ArrowRight className="ml-2 h-5 w-5" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-16 px-4 py-16">
        {/* Featured upcoming events */}
        {featuredEvents.length > 0 && (
          <section>
            <div className="mb-6 flex items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">Upcoming events</h2>
                <p className="mt-1 text-muted-foreground">Find something near you and sign up.</p>
              </div>
              <Link to="/e" className="shrink-0 text-sm font-medium text-primary hover:underline">
                See all events →
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {featuredEvents.map((e) => <EventCard key={e.id} event={e} />)}
            </div>
          </section>
        )}

        {/* Featured merch */}
        {featuredProducts.length > 0 && (
          <section>
            <div className="mb-6 flex items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">From the shop</h2>
                <p className="mt-1 text-muted-foreground">Gear up and support the cause.</p>
              </div>
              <Link to="/shop" className="shrink-0 text-sm font-medium text-primary hover:underline">
                Visit the shop →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {featuredProducts.map((p) => <ProductCard key={p.id} product={p} />)}
            </div>
          </section>
        )}

        {/* Get involved */}
        <section>
          <div className="mb-6 text-center">
            <h2 className="text-2xl font-semibold tracking-tight">Get involved</h2>
            <p className="mt-1 text-muted-foreground">There's a place for everyone.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <InvolveCard
              icon={HandHeart}
              title="Volunteer"
              body="Give your time and talent. Join a team and make a hands-on difference in your community."
              /* TODO: point to a dedicated volunteer page once one exists. */
              to="/join"
              cta="Lend a hand"
            />
            <InvolveCard
              icon={IdCard}
              title="Become a member"
              body="Membership keeps us going year-round — and comes with perks, events, and a say in what's next."
              to="/join"
              cta="Join today"
            />
            <InvolveCard
              icon={Heart}
              title="Donate"
              body="Your gift fuels everything we do. Give once or set up a recurring donation that fits your budget."
              to={DONATE_TO}
              cta="Give now"
            />
          </div>
        </section>
      </div>

      {/* Closing CTA band */}
      <section className="border-t bg-primary/5">
        <div className="mx-auto max-w-5xl px-4 py-16 text-center">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Ready to make a difference?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
            Whether you give, join, or show up — every bit of support moves us forward.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg">
              <Link to={DONATE_TO}>
                <Heart className="mr-2 h-5 w-5" /> Donate
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/join">Become a member</Link>
            </Button>
          </div>
          <p className="mt-10 text-xs text-muted-foreground">Powered by Chonk</p>
        </div>
      </section>
    </div>
  );
}

function EventCard({ event: e }: { event: EventItem }) {
  const d = e.start_at ? new Date(e.start_at) : null;
  const img = eventImg(e);
  return (
    <Link
      to={`/e/${e.slug}`}
      className="flex flex-col overflow-hidden rounded-xl border bg-background transition hover:border-primary/40 hover:shadow-sm"
    >
      {img ? (
        <img src={img} alt={e.title} className="h-40 w-full object-cover" />
      ) : (
        <div className="flex h-40 items-center justify-center bg-muted text-muted-foreground">
          <CalendarDays className="h-8 w-8" />
        </div>
      )}
      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-semibold leading-snug">{e.title}</h3>
        <div className="mt-2 space-y-1 text-sm text-muted-foreground">
          {d && (
            <div className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5" />
              {d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            </div>
          )}
          {e.location && (
            <div className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" />
              {e.location}
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}

function ProductCard({ product: p }: { product: Product }) {
  const img = productImg(p);
  const price = fromPrice(p);
  return (
    <Link
      to={`/shop/${p.slug}`}
      className="flex flex-col overflow-hidden rounded-xl border bg-background transition hover:border-primary/40 hover:shadow-sm"
    >
      {img ? (
        <img src={img} alt={p.name} className="h-36 w-full object-cover" />
      ) : (
        <div className="flex h-36 items-center justify-center bg-muted text-muted-foreground">
          <ShoppingBag className="h-8 w-8" />
        </div>
      )}
      <div className="flex flex-1 flex-col p-3">
        <p className="text-sm font-semibold leading-snug">{p.name}</p>
        {price && <p className="mt-1 text-sm text-muted-foreground">{price}</p>}
      </div>
    </Link>
  );
}

function InvolveCard({
  icon: Icon, title, body, to, cta,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
  to: string;
  cta: string;
}) {
  return (
    <div className="flex flex-col rounded-xl border bg-background p-6">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-1 flex-1 text-sm text-muted-foreground">{body}</p>
      <Button asChild variant="outline" size="sm" className="mt-4 self-start">
        <Link to={to}>
          {cta} <ArrowRight className="ml-1.5 h-4 w-4" />
        </Link>
      </Button>
    </div>
  );
}
