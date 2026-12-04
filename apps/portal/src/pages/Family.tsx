import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type FamilyMember } from "../lib/api";
import { ArrowLeft, Users, UserPlus, Trash2, Baby } from "lucide-react";

const RELATIONSHIPS = ["Parent of", "Guardian of", "Spouse of"] as const;

// age returns a whole-year age from an RFC3339/ISO birth date, or null if absent.
function age(birth?: string): number | null {
  if (!birth) return null;
  const d = new Date(birth);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
  return a >= 0 ? a : null;
}

export function Family() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["portal-family"], queryFn: api.family });

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [birth, setBirth] = useState("");
  const [relationship, setRelationship] = useState<string>("Parent of");
  const [minor, setMinor] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: () =>
      api.addFamily({
        first_name: first.trim(),
        last_name: last.trim(),
        birth_date: birth ? new Date(birth).toISOString() : undefined,
        is_minor: minor,
        relationship,
      }),
    onMutate: () => setErr(null),
    onSuccess: () => {
      setFirst(""); setLast(""); setBirth(""); setRelationship("Parent of"); setMinor(false);
      qc.invalidateQueries({ queryKey: ["portal-family"] });
    },
    onError: (e) => setErr(e instanceof Error ? e.message : "Couldn't add family member"),
  });

  const remove = useMutation({
    mutationFn: (contactId: string) => api.removeFamily(contactId),
    onMutate: () => setErr(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["portal-family"] }),
    onError: (e) => setErr(e instanceof Error ? e.message : "Couldn't remove family member"),
  });

  const members = q.data ?? [];
  const canAdd = first.trim() !== "" && last.trim() !== "" && !add.isPending;

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-5 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:underline">
            <ArrowLeft className="h-4 w-4" /> My account
          </Link>
          <Link to="/events" className="text-sm font-medium text-slate-600 hover:underline">Events →</Link>
        </div>

        <div className="card p-6">
          <h1 className="inline-flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Users className="h-6 w-6" /> My family
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Add family members so you can register them for events from your own account.
          </p>

          {/* Existing members */}
          <div className="mt-5 border-t pt-5">
            {q.isLoading ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : members.length === 0 ? (
              <p className="text-sm text-slate-500">You haven't added any family members yet.</p>
            ) : (
              <ul className="space-y-2">
                {members.map((m: FamilyMember) => {
                  const yrs = age(m.birth_date);
                  return (
                    <li key={m.contact_id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{m.display_name || `${m.first_name} ${m.last_name}`}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span>{m.relationship}</span>
                          {yrs !== null && <span>· {yrs} yrs</span>}
                          {m.is_minor && (
                            <span className="inline-flex items-center gap-1 rounded-full accent-soft-bg accent-text px-2 py-0.5 font-semibold">
                              <Baby className="h-3 w-3" /> Minor
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => { if (window.confirm(`Remove ${m.display_name || m.first_name} from your family?`)) remove.mutate(m.contact_id); }}
                        disabled={remove.isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" /> Remove
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Add form */}
          <div className="mt-6 border-t pt-6">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <UserPlus className="h-5 w-5" /> Add a family member
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">First name *</label>
                <input value={first} onChange={(e) => setFirst(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Last name *</label>
                <input value={last} onChange={(e) => setLast(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Birth date</label>
                <input type="date" value={birth} onChange={(e) => setBirth(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Relationship</label>
                <select value={relationship} onChange={(e) => setRelationship(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                  {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} />
              This family member is a minor
            </label>
            {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
            <button
              onClick={() => add.mutate()}
              disabled={!canAdd}
              className="accent-bg mt-4 inline-flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" /> {add.isPending ? "Adding…" : "Add family member"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
