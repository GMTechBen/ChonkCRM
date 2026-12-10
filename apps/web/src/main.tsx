import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation, Link } from "react-router-dom";
import "./index.css";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { Contacts } from "./pages/Contacts";
import { ContactProfile } from "./pages/ContactProfile";
import { Lists } from "./pages/Lists";
import { Fundraising } from "./pages/Fundraising";
import { Events } from "./pages/Events";
import { EventDetail } from "./pages/EventDetail";
import { Store } from "./pages/Store";
import { GiftCards } from "./pages/GiftCards";
import { Volunteers } from "./pages/Volunteers";
import { Comms } from "./pages/Comms";
import { GiftDetail } from "./pages/GiftDetail";
import { CampaignDetail } from "./pages/CampaignDetail";
import { TemplateDetail } from "./pages/TemplateDetail";
import { JourneyBuilder } from "./pages/JourneyBuilder";
import { DonationFormBuilder } from "./pages/DonationFormBuilder";
import { MembershipFormBuilder } from "./pages/MembershipFormBuilder";
import { Memberships } from "./pages/Memberships";
import { Reports } from "./pages/Reports";
import { SegmentBuilder } from "./pages/SegmentBuilder";
import { Grants } from "./pages/Grants";
import { GrantDetail } from "./pages/GrantDetail";
import { Tasks } from "./pages/Tasks";
import { DataHealth } from "./pages/DataHealth";
import { Pledges } from "./pages/Pledges";
import { PledgeDetail } from "./pages/PledgeDetail";
import { Cases } from "./pages/Cases";
import { CaseDetail } from "./pages/CaseDetail";
import { MembershipDetail } from "./pages/MembershipDetail";
import { Pipeline } from "./pages/Pipeline";
import { CommsAnalytics } from "./pages/CommsAnalytics";
import { Surveys } from "./pages/Surveys";
import { SurveyDetail } from "./pages/SurveyDetail";
import { PublicSurvey } from "./pages/PublicSurvey";
import { PublicDonate } from "./pages/PublicDonate";
import { PublicDonateGeneral } from "./pages/PublicDonateGeneral";
import { PublicVolunteer } from "./pages/PublicVolunteer";
import { PublicEvent } from "./pages/PublicEvent";
import { PublicEvents } from "./pages/PublicEvents";
import { PublicCalendar } from "./pages/PublicCalendar";
import { PublicJoin } from "./pages/PublicJoin";
import { PublicStore } from "./pages/PublicStore";
import { PublicHome } from "./pages/PublicHome";
import { PublicProduct } from "./pages/PublicProduct";
import { PublicContent } from "./pages/PublicContent";
import { LiveGalaDisplay } from "./pages/LiveGalaDisplay";
import { LiveGive } from "./pages/LiveGive";
import { LiveAuction } from "./pages/LiveAuction";
import { LiveAuctionBoard } from "./pages/LiveAuctionBoard";
import { LiveFundraising } from "./pages/LiveFundraising";
import { Chapters } from "./pages/Chapters";
import { ChapterDetail } from "./pages/ChapterDetail";
import { OpportunityDetail } from "./pages/OpportunityDetail";
import { Automations } from "./pages/Automations";
import { TierLadders } from "./pages/TierLadders";
import { AskAI } from "./pages/AskAI";
import { Content } from "./pages/Content";
import { Badges } from "./pages/Badges";
import { Settings } from "./pages/Settings";
import { FunctionalityMap } from "./pages/FunctionalityMap";
import { Layout } from "@/components/Layout";
import { api } from "./lib/api";
import { isPathEnabled, moduleForPath } from "./lib/modules";
import { UserDetail } from "./pages/settings/UserDetail";
import { RoleDetail } from "./pages/settings/RoleDetail";
import { TeamDetail } from "./pages/settings/TeamDetail";
import { WebhookDetail } from "./pages/settings/WebhookDetail";
import { ConnectorDetail } from "./pages/settings/ConnectorDetail";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PublicCheckout } from "./pages/PublicCheckout";
import { CartProvider } from "./lib/cart";
import { token } from "./lib/api";
import { applyTheme, getTheme } from "./lib/theme";

applyTheme(getTheme());
const queryClient = new QueryClient();

function RequireAuth({ children }: { children: React.ReactNode }) {
  if (!token.get()) return <Navigate to="/login" replace />;
  return <ModuleGate>{children}</ModuleGate>;
}

// ModuleGate blocks direct navigation to a route whose module the super-admin has
// switched off on the Functionality Map. Unmapped/core routes always pass; while
// settings load we render optimistically (modules default to on).
function ModuleGate({ children }: { children: React.ReactNode }) {
  const loc = useLocation();
  const org = useQuery({ queryKey: ["org-settings"], queryFn: api.admin.orgSettings, staleTime: 60_000 });
  if (org.data && !isPathEnabled(org.data.modules, loc.pathname)) {
    return <ModuleDisabled path={loc.pathname} />;
  }
  return <>{children}</>;
}

function ModuleDisabled({ path }: { path: string }) {
  const mod = moduleForPath(path);
  return (
    <Layout>
      <div className="mx-auto max-w-md py-24 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9" /><path d="M5 5l14 14" />
          </svg>
        </div>
        <h1 className="text-lg font-semibold">{mod?.title ?? "This module"} is turned off</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          A super-admin has disabled this module for your organization. Your data is safe — it's just
          hidden. Turn it back on from the Functionality Map.
        </p>
        <Link to="/settings/map" className="mt-5 inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          Open Functionality Map
        </Link>
      </div>
    </Layout>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
      <BrowserRouter>
        <CartProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/s/:slug" element={<PublicSurvey />} />
          <Route path="/give/:slug" element={<PublicDonate />} />
          <Route path="/donate" element={<PublicDonateGeneral />} />
          <Route path="/volunteer" element={<PublicVolunteer />} />
          <Route path="/home" element={<PublicHome />} />
          <Route path="/e" element={<PublicEvents />} />
          <Route path="/e/:slug" element={<PublicEvent />} />
          <Route path="/calendar" element={<PublicCalendar />} />
          <Route path="/join" element={<PublicJoin />} />
          <Route path="/shop" element={<PublicStore />} />
          <Route path="/shop/:slug" element={<PublicProduct />} />
          <Route path="/checkout" element={<PublicCheckout />} />
          <Route path="/p/:slug" element={<PublicContent />} />
          <Route path="/live/:slug" element={<LiveGalaDisplay />} />
          <Route path="/live/:slug/give" element={<LiveGive />} />
          <Route path="/live/:slug/auction" element={<LiveAuction />} />
          <Route path="/live/:slug/board" element={<LiveAuctionBoard />} />
          <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
          <Route path="/contacts" element={<RequireAuth><Contacts /></RequireAuth>} />
          <Route path="/contacts/:id" element={<RequireAuth><ContactProfile /></RequireAuth>} />
          <Route path="/lists" element={<RequireAuth><Lists /></RequireAuth>} />
          <Route path="/segments" element={<RequireAuth><SegmentBuilder /></RequireAuth>} />
          <Route path="/data-health" element={<RequireAuth><DataHealth /></RequireAuth>} />
          <Route path="/reports" element={<RequireAuth><Reports /></RequireAuth>} />
          <Route path="/tasks" element={<RequireAuth><Tasks /></RequireAuth>} />
          <Route path="/fundraising" element={<RequireAuth><Fundraising /></RequireAuth>} />
          <Route path="/live-fundraising" element={<RequireAuth><LiveFundraising /></RequireAuth>} />
          <Route path="/orders/:id" element={<RequireAuth><GiftDetail /></RequireAuth>} />
          <Route path="/campaigns/:id" element={<RequireAuth><CampaignDetail /></RequireAuth>} />
          <Route path="/donation-pages/:id" element={<RequireAuth><DonationFormBuilder /></RequireAuth>} />
          <Route path="/grants" element={<RequireAuth><Grants /></RequireAuth>} />
          <Route path="/grants/:id" element={<RequireAuth><GrantDetail /></RequireAuth>} />
          <Route path="/pledges" element={<RequireAuth><Pledges /></RequireAuth>} />
          <Route path="/pledges/:id" element={<RequireAuth><PledgeDetail /></RequireAuth>} />
          <Route path="/cases" element={<RequireAuth><Cases /></RequireAuth>} />
          <Route path="/cases/:id" element={<RequireAuth><CaseDetail /></RequireAuth>} />
          <Route path="/pipeline" element={<RequireAuth><Pipeline /></RequireAuth>} />
          <Route path="/comms/analytics" element={<RequireAuth><CommsAnalytics /></RequireAuth>} />
          <Route path="/surveys" element={<RequireAuth><Surveys /></RequireAuth>} />
          <Route path="/surveys/:id" element={<RequireAuth><SurveyDetail /></RequireAuth>} />
          <Route path="/chapters" element={<RequireAuth><Chapters /></RequireAuth>} />
          <Route path="/chapters/:id" element={<RequireAuth><ChapterDetail /></RequireAuth>} />
          <Route path="/opportunities/:id" element={<RequireAuth><OpportunityDetail /></RequireAuth>} />
          <Route path="/automations" element={<RequireAuth><Automations /></RequireAuth>} />
          <Route path="/donor-levels" element={<RequireAuth><TierLadders /></RequireAuth>} />
          <Route path="/memberships" element={<RequireAuth><Memberships /></RequireAuth>} />
          <Route path="/membership-forms/:id" element={<RequireAuth><MembershipFormBuilder /></RequireAuth>} />
          <Route path="/templates/:id" element={<RequireAuth><TemplateDetail /></RequireAuth>} />
          <Route path="/journeys/:id" element={<RequireAuth><JourneyBuilder /></RequireAuth>} />
          <Route path="/memberships/:id" element={<RequireAuth><MembershipDetail /></RequireAuth>} />
          <Route path="/events" element={<RequireAuth><Events /></RequireAuth>} />
          <Route path="/events/:id" element={<RequireAuth><EventDetail /></RequireAuth>} />
          <Route path="/store" element={<RequireAuth><Store /></RequireAuth>} />
          <Route path="/gift-cards" element={<RequireAuth><GiftCards /></RequireAuth>} />
          <Route path="/volunteers" element={<RequireAuth><Volunteers /></RequireAuth>} />
          <Route path="/comms" element={<RequireAuth><Comms /></RequireAuth>} />
          <Route path="/ask-ai" element={<RequireAuth><AskAI /></RequireAuth>} />
          <Route path="/content" element={<RequireAuth><Content /></RequireAuth>} />
          <Route path="/badges" element={<RequireAuth><Badges /></RequireAuth>} />
          <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
          <Route path="/settings/map" element={<RequireAuth><FunctionalityMap /></RequireAuth>} />
          <Route path="/settings/users/:id" element={<RequireAuth><UserDetail /></RequireAuth>} />
          <Route path="/settings/roles/:id" element={<RequireAuth><RoleDetail /></RequireAuth>} />
          <Route path="/settings/teams/:id" element={<RequireAuth><TeamDetail /></RequireAuth>} />
          <Route path="/settings/webhooks/:id" element={<RequireAuth><WebhookDetail /></RequireAuth>} />
          <Route path="/settings/connectors/:id" element={<RequireAuth><ConnectorDetail /></RequireAuth>} />
        </Routes>
        </CartProvider>
      </BrowserRouter>
      <Toaster richColors position="top-right" />
      </TooltipProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
