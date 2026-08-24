import { Link, useLocation, useNavigate } from "react-router-dom";
import { token } from "../lib/api";

const nav = [
  { to: "/", label: "Dashboard" },
  { to: "/contacts", label: "Contacts" },
  { to: "/lists", label: "Lists & Segments" },
  { to: "/fundraising", label: "Fundraising" },
  { to: "/events", label: "Events" },
  { to: "/store", label: "Store" },
  { to: "/volunteers", label: "Volunteers" },
  { to: "/comms", label: "Communications" },
  { to: "/ask-ai", label: "Ask AI" },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="flex">
        <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-white md:block">
          <div className="p-4 text-lg font-semibold text-slate-900">OpenCRM</div>
          <nav className="space-y-1 px-2">
            {nav.map((n) => {
              const active = n.to === "/" ? loc.pathname === "/" : loc.pathname.startsWith(n.to);
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  className={`block rounded-md px-3 py-2 text-sm ${
                    active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {n.label}
                </Link>
              );
            })}
          </nav>
        </aside>
        <div className="flex-1">
          <header className="flex items-center justify-end border-b border-slate-200 bg-white px-6 py-3">
            <button
              onClick={() => { token.clear(); navigate("/login"); }}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              Sign out
            </button>
          </header>
          <main className="p-6">{children}</main>
        </div>
      </div>
    </div>
  );
}
