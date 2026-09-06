import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type CommPref } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { toast } from "@/components/ui/sonner";

// Canonical subscription topics. "all" is the master opt-out; the rest are
// granular. A missing row means subscribed (opt-out model).
export const TOPICS: { key: string; label: string }[] = [
  { key: "all", label: "All communications" },
  { key: "newsletter", label: "Newsletter" },
  { key: "events", label: "Events & rides" },
  { key: "fundraising", label: "Fundraising appeals" },
  { key: "volunteer", label: "Volunteer opportunities" },
];
const CHANNELS = ["email", "sms"] as const;

// effective returns whether a contact is subscribed to a topic/channel (default true).
export function effective(prefs: CommPref[], topic: string, channel: string): boolean {
  const row = prefs.find((p) => p.topic === topic && p.channel === channel);
  return row ? row.subscribed : true;
}

// ContactPreferences renders the topic × channel opt-in matrix for a contact (admin).
export function ContactPreferences({ contactId }: { contactId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["comm-prefs", contactId], queryFn: () => api.comms.preferences(contactId) });
  const prefs = q.data ?? [];
  const set = useMutation({
    mutationFn: (v: { topic: string; channel: string; subscribed: boolean }) => api.comms.setPreference(contactId, v),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["comm-prefs", contactId] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Communication preferences</CardTitle></CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs uppercase tracking-wide text-muted-foreground">
              <th className="pb-2 text-left font-medium">Topic</th>
              {CHANNELS.map((c) => <th key={c} className="pb-2 text-center font-medium capitalize">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {TOPICS.map((t) => (
              <tr key={t.key} className="border-t">
                <td className="py-1.5">{t.label}</td>
                {CHANNELS.map((c) => (
                  <td key={c} className="py-1.5 text-center">
                    <input type="checkbox" checked={effective(prefs, t.key, c)} disabled={set.isPending}
                      onChange={(e) => set.mutate({ topic: t.key, channel: c, subscribed: e.target.checked })} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">Unchecking “All communications” suppresses that channel entirely.</p>
      </CardContent>
    </Card>
  );
}
