import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const statusVariant: Record<string, "warning" | "success" | "muted"> = { open: "warning", resolved: "success", closed: "muted" };

// ContactCases: a contact's open/closed cases on the 360 profile.
export function ContactCases({ contactId }: { contactId: string }) {
  const q = useQuery({ queryKey: ["contact-cases", contactId], queryFn: () => api.cases.forContact(contactId) });
  if (!q.data?.length) return null;
  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm">Cases</CardTitle></CardHeader>
      <CardContent>
        <ul className="space-y-1.5 text-sm">
          {q.data.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-2">
              <Link to={`/cases/${k.id}`} className="truncate hover:underline">{k.subject}</Link>
              <Badge variant={statusVariant[k.status] ?? "muted"} dot className="capitalize">{k.status}</Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
