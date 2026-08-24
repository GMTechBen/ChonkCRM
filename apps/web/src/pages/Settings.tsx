import { Layout } from "@/components/Layout";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { KeyRound, Webhook, Workflow, Users, Plug, SlidersHorizontal } from "lucide-react";

const sections = [
  { title: "Users, Roles & Teams", desc: "RBAC: permission templates, teams, chapter scopes.", icon: Users },
  { title: "API Keys", desc: "Scoped keys for integrations and the MCP server.", icon: KeyRound },
  { title: "Webhooks", desc: "Outbound event subscriptions + delivery log.", icon: Webhook },
  { title: "Automation Rules", desc: "Event → condition → action rules.", icon: Workflow },
  { title: "Connectors", desc: "CSV export, Loops/Mailchimp/Slack, and more.", icon: Plug },
  { title: "Custom Fields", desc: "Define custom fields per entity.", icon: SlidersHorizontal },
];

export function Settings() {
  return (
    <Layout>
      <PageHeader title="Settings" description="Platform administration. Full management UI lands in the settings slice." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sections.map((s) => (
          <Card key={s.title}>
            <CardHeader>
              <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-primary">
                <s.icon className="h-5 w-5" />
              </div>
              <CardTitle className="text-base">{s.title}</CardTitle>
              <CardDescription>{s.desc}</CardDescription>
            </CardHeader>
            <CardContent>
              <span className="text-xs text-muted-foreground">Coming in the admin slice</span>
            </CardContent>
          </Card>
        ))}
      </div>
    </Layout>
  );
}
