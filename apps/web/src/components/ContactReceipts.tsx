import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, money } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";

// ContactReceipts lists a contact's tax receipts with resend + issue-annual-statement.
export function ContactReceipts({ contactId }: { contactId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["receipts", contactId], queryFn: () => api.fundraising.contactReceipts(contactId) });
  const year = new Date().getFullYear();
  const inv = () => qc.invalidateQueries({ queryKey: ["receipts", contactId] });
  const annual = useMutation({
    mutationFn: () => api.fundraising.issueAnnualReceipt(contactId, year),
    onSuccess: () => { inv(); toast.success(`${year} statement issued`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const resend = useMutation({
    mutationFn: (id: string) => api.fundraising.resendReceipt(id),
    onSuccess: () => { inv(); toast.success("Receipt sent"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });
  const receipts = q.data ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="text-sm">Tax receipts</CardTitle>
        <Button size="sm" variant="outline" disabled={annual.isPending} onClick={() => annual.mutate()}>Issue {year} statement</Button>
      </CardHeader>
      <CardContent>
        {receipts.length === 0 ? <p className="text-sm text-muted-foreground">No receipts yet.</p> : (
          <ul className="divide-y text-sm">
            {receipts.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                <span className="flex items-center gap-2">
                  <Badge variant={r.kind === "annual" ? "info" : "muted"} className="capitalize">{r.kind}{r.period_year ? ` ${r.period_year}` : ""}</Badge>
                  <span className="font-medium tabular-nums">{money(r.deductible_cents, r.currency)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{r.issued_at ? new Date(r.issued_at).toLocaleDateString() : "not issued"}</span>
                  <Button size="sm" variant="ghost" disabled={resend.isPending} onClick={() => resend.mutate(r.id)}>Resend</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
