// API client for the Chonk backend. A fully typed client can be generated from
// the live OpenAPI spec via `pnpm gen:api` (openapi-typescript); this hand-written
// layer keeps the app dependency-light for now.
const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8080";
export const apiBase = BASE;
const TOKEN_KEY = "chonk.token";

export const token = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  // Public endpoints are anonymous — never send the staff token (it would also
  // trip the wildcard-CORS preflight, which doesn't allow Authorization).
  const isPublic = path.startsWith("/public/");
  const t = token.get();
  if (t && !isPublic) headers.set("Authorization", `Bearer ${t}`);
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (res.status === 401 && !isPublic) {
    token.clear();
    if (!location.pathname.startsWith("/login")) location.href = "/login";
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const b = await res.json();
      detail = b.detail || b.title || detail;
    } catch { /* ignore */ }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

// uploadImage POSTs a file (multipart) to the staff upload endpoint and returns an
// absolute URL usable by the public display/bidding pages (different origin).
export async function uploadImage(file: File): Promise<{ key: string; url: string }> {
  const fd = new FormData();
  fd.append("file", file);
  const headers = new Headers();
  const t = token.get();
  if (t) headers.set("Authorization", `Bearer ${t}`);
  const res = await fetch(`${BASE}/uploads`, { method: "POST", body: fd, headers });
  if (!res.ok) throw new Error((await res.text()) || "upload failed");
  const b = (await res.json()) as { key: string; url: string };
  return { key: b.key, url: b.url.startsWith("http") ? b.url : `${BASE}${b.url}` };
}

const get = <T>(p: string) => request<T>(p);
const post = <T>(p: string, body: unknown) => request<T>(p, { method: "POST", body: JSON.stringify(body) });
const patch = <T>(p: string, body: unknown) => request<T>(p, { method: "PATCH", body: JSON.stringify(body) });
const put = <T>(p: string, body: unknown) => request<T>(p, { method: "PUT", body: JSON.stringify(body) });
const del = <T>(p: string) => request<T>(p, { method: "DELETE" });

// ---- Types ----
export interface TokenResponse { access_token?: string; mfa_required: boolean; mfa_token?: string }
export interface Me { subject_id: string; kind: string; email: string; roles: string[]; permissions: string[]; chapter_scopes: string[] | null }

export type ContactInput = Partial<{
  kind: string; first_name: string; last_name: string; org_name: string; display_name: string;
  lifecycle_stage: string; source: string; birth_date: string; is_deceased: boolean;
  preferred_channel: string; primary_chapter_id: string;
  do_not_email: boolean; do_not_phone: boolean; do_not_sms: boolean;
  custom: Record<string, unknown>;
  emails: { address: string; is_primary?: boolean }[];
  phones: { number_e164: string; is_primary?: boolean }[];
  addresses: Address[];
}>;
export interface Email { address: string; is_primary?: boolean }
export interface Phone { number_e164: string; is_primary?: boolean }
export interface Address { line1?: string; line2?: string; city?: string; region?: string; postal_code?: string; country?: string }
export interface Contact {
  id: string; kind: string; display_name: string;
  first_name?: string; last_name?: string; org_name?: string;
  lifecycle_stage?: string; source?: string; birth_date?: string; preferred_channel?: string;
  is_minor?: boolean; is_deceased?: boolean; do_not_email: boolean; do_not_phone?: boolean; do_not_sms?: boolean;
  primary_chapter_id?: string;
  custom: Record<string, unknown>;
  emails?: Email[]; phones?: Phone[]; addresses?: Address[]; tag_ids?: string[];
}
export interface SearchResult { contacts: Contact[]; total: number; limit: number; offset: number }
export interface DupGroup { reason: string; key: string; contacts: { id: string; display_name: string }[] }
export interface Note { id: string; subject?: string; body: string; created_at: string }
export interface Activity { id: string; type: string; subject?: string; body?: string; direction?: string; occurred_at: string }
export interface ContactHistoryEntry { action: string; actor: string; changes?: Record<string, { from: unknown; to: unknown }>; at: string }
export interface EmailSend { id: string; subject: string; status: string; created_at: string; opened_at?: string; clicked_at?: string; bounced?: boolean; unsubbed?: boolean }
export interface SmsSend { id: string; body: string; status: string; created_at: string }
export interface RelationshipView { id: string; other_contact_id: string; other_name: string; role: string; is_active: boolean }
export interface Tag { id: string; name: string; label: string; color?: string; used_for?: string }
export interface RelType { id: string; name_a_b: string; name_b_a: string; is_active: boolean }
export interface List { id: string; name: string; kind: string; count: number; filter: Record<string, unknown> }
export interface Member { id: string; display_name: string }

export interface Fund { id: string; name: string; code?: string; gl_code?: string; chapter_id?: string; is_deductible: boolean; is_active?: boolean }
export interface Campaign { id: string; name: string; description?: string; goal_cents: number; raised_cents: number; status: string; start_date?: string; end_date?: string }
export interface OrderItem { kind: string; amount_cents: number; fund_id?: string }
export interface Payment { id: string; amount_cents: number; method: string; status: string; net_cents: number }
export interface Receipt { id: string; contact_id: string; contact_name?: string; order_id?: string; kind: string; deductible_cents: number; currency: string; period_year?: number; issued_at?: string; created_at: string }
export interface SoftCredit { id: string; payment_id: string; contact_id: string; contact_name: string; amount_cents: number; type: string }
export interface MatchingGift { id: string; payment_id: string; donor_name?: string; employer_contact_id?: string; employer_name?: string; amount_cents: number; status: string }
export interface Order { id: string; contact_id?: string; status: string; total_cents: number; currency: string; source?: string; created_at: string; items?: OrderItem[]; payments?: Payment[]; soft_credits?: SoftCredit[]; matching_gifts?: MatchingGift[] }
export interface DonationInput { contact_id: string; amount_cents: number; fund_id?: string; campaign_id?: string; method?: string }
export interface SummaryBucket { key: string; label: string; cents: number; count: number }
export interface Summary { total_cents: number; count: number; by_fund: SummaryBucket[]; by_campaign: SummaryBucket[] }
export interface DonationPage {
  id: string; slug: string; title: string; intro?: string; is_active: boolean;
  campaign_id?: string; default_fund_id?: string;
  allow_recurring: boolean; allow_chapter_designation: boolean;
  config: Record<string, unknown>;
}
export interface MembershipForm {
  id: string; slug: string; title: string; intro: string; is_active: boolean;
  type_ids: string[]; config: Record<string, unknown>;
}
export interface P2PPage { id: string; slug: string; title: string; owner_name: string; goal_cents: number; raised_cents: number }
export interface MembershipType {
  id: string; name: string; tier?: string; description?: string; price_cents: number; currency?: string;
  duration_unit: string; duration_interval?: number; auto_renew_default?: boolean; grace_days?: number;
  default_fund_id?: string; is_active?: boolean;
}
export type MembershipTypeInput = Partial<Omit<MembershipType, "id" | "currency">>;
export interface Membership { id: string; contact_id: string; type_id?: string; type_name: string; tier?: string; status: string; join_date?: string; start_date?: string; end_date?: string; auto_renew: boolean; source?: string }
export type MembershipInput = Partial<{ type_id: string; auto_renew: boolean; status_override: string; start_date: string; end_date: string; source: string }>;
export interface EventPrice { id: string; label: string; amount_cents: number; currency: string }
export interface FormField { id: string; type: string; props?: Record<string, unknown> }

// Unified public cart checkout (POST /public/checkout). Products/events are
// re-priced server-side; only donation amounts are honored from the client.
export type CheckoutItem =
  | { kind: "product"; variant_id: string; quantity: number }
  | { kind: "event_registration"; event_id: string; occurrence_id?: string; price_id?: string; answers?: Record<string, unknown> }
  | { kind: "donation"; amount_cents: number; fund_id?: string };
export interface ShippingAddress {
  name?: string;
  line1: string;
  line2?: string;
  city: string;
  region: string;
  postal_code: string;
  country?: string;
}
export interface CheckoutBody {
  email: string;
  first_name?: string;
  last_name?: string;
  items: CheckoutItem[];
  shipping_address?: ShippingAddress;
  method?: string;
  token?: string;
  gift_card_code?: string;
  promo_code?: string;
  captcha_token?: string;
}
export interface CheckoutResult {
  order_id: string;
  status: string;
  total_cents: number;
  registrations?: { event_id: string; status: string }[];
}
export interface Occurrence { id: string; start_at: string; end_at?: string; capacity: number; location?: string }
export interface EventItem { id: string; slug: string; title: string; event_type?: string; description?: string; status: string; capacity: number; registered: number; start_at?: string; end_at?: string; location?: string; image_url?: string; images?: string[]; chapter_id?: string; has_waitlist?: boolean; prices?: EventPrice[]; config?: { registration_fields?: FormField[] } & Record<string, unknown>; occurrences?: Occurrence[]; tags?: Tag[] }
export type EventInput = Partial<{ slug: string; title: string; event_type: string; description: string; capacity: number; has_waitlist: boolean; start_at: string; end_at: string; location: string; image_url: string; images: string[]; chapter_id: string; status: string; tag_ids: string[] }>;
export interface Registration { id: string; event_id: string; occurrence_id?: string; contact_id: string; contact_name?: string; status: string; role: string; amount_cents: number; answers?: Record<string, unknown>; checked_in_at?: string; created_at?: string }
export interface GiftCard {
  id: string; code: string; initial_cents: number; balance_cents: number; currency: string;
  status: string; scope: string; scope_ids: string[];
  recipient_contact_id?: string; recipient_email?: string; recipient_name?: string; message?: string;
  issued_at: string; expires_at?: string; created_at: string;
}
export interface GiftCardTxn { id: string; kind: string; amount_cents: number; balance_after_cents: number; order_id?: string; note?: string; created_at: string }
export type GiftCardIssue = { amount_cents: number; currency?: string; scope?: string; scope_ids?: string[]; recipient_email?: string; recipient_name?: string; message?: string; expires_at?: string };
export interface ProductVariant { id: string; name: string; sku?: string; price_cents: number; compare_at_cents?: number; currency?: string; on_hand: number }
export interface Product { id: string; slug: string; name: string; description?: string; kind: string; fund_id?: string; is_active: boolean; image_url?: string; images?: string[]; variants?: ProductVariant[] }
export interface Shipment { id: string; carrier?: string; tracking?: string; shipped_at?: string; created_at: string }
export interface Fulfillment { id: string; order_id: string; status: string; shipments: Shipment[]; created_at: string }
export interface FulfillmentRow { order_id: string; contact_name: string; item_count: number; total_cents: number; status: string; created_at: string }
export interface PromoCode { id: string; code: string; description?: string; discount_type: string; discount_value: number; max_uses: number; used_count: number; active_from?: string; active_to?: string; is_active: boolean }
export type PromoInput = { code: string; description?: string; discount_type?: string; discount_value?: number; max_uses?: number; active_from?: string; active_to?: string; is_active?: boolean };
export interface VolNamed { id: string; name: string }
export interface VolCert { id: string; name: string; status: string; expires_at?: string }
export interface VolSummary { skills: VolNamed[]; certs: VolCert[]; hours_total: number }
export interface Opportunity { id: string; title: string; type: string; chapter_id?: string; location?: string; needed_count: number; is_active: boolean; event_id?: string; event_title?: string }
export interface ShiftView { id: string; start_at: string; end_at?: string; capacity: number; role_id?: string; role_name?: string; signup_count: number }
export interface OpportunityDetail extends Opportunity { description?: string; starts_on?: string; shifts: ShiftView[] }
export interface SignupRow { id: string; contact_id: string; contact_name: string; status: string; checked_in_at?: string }
export interface VolProfile { interests: string; availability: string; emergency_name: string; emergency_phone: string; waiver_signed: boolean; waiver_signed_at?: string }
export interface MsgTemplate { id: string; name: string; channel: string; subject?: string; body: string; design?: unknown }
export interface CommPref { topic: string; channel: string; subscribed: boolean }
export interface SuppressionRow { contact_id: string; contact_name: string; email: string; reason: string; at?: string }
export interface EnrollmentRow { contact_id: string; contact_name: string; status: string; current_step: number; next_run_at?: string; updated_at: string }
export interface JourneyStep { id: string; position: number; kind: string; config: Record<string, unknown> }
export interface Journey { id: string; name: string; trigger_event?: string; is_active: boolean; steps?: JourneyStep[] }
export interface DonorScore {
  contact_id: string; score: number; tier: string; gift_count: number;
  lifetime_cents: number; largest_cents: number;
  first_gift?: string; last_gift?: string; recency_days?: number;
}
export interface SearchHit { contact_id: string; display_name: string; snippet: string; distance: number }
export interface EmailDraft { subject: string; body: string }
export interface AskResult { answer: string; sources: SearchHit[]; sql?: string; row_count?: number }
export interface PublicDonationPage { slug: string; title: string; intro?: string; allow_recurring: boolean; config?: { preset_amounts?: number[]; currency?: string } }
export interface DonateResult { order_id?: string; plan_id?: string; status: string; amount_cents: number; recurring: boolean }
export interface VolunteerShift { id: string; start_at: string; end_at?: string; capacity: number; role_id?: string; role_name?: string; signup_count: number }
export interface VolunteerOpportunity { id: string; title: string; type: string; chapter_id?: string; location?: string; needed_count: number; is_active: boolean; description?: string; starts_on?: string; event_id?: string; event_title?: string; shifts: VolunteerShift[] }
export interface RecurringPlan {
  id: string; contact_id: string; contact_name?: string; amount_cents: number; currency: string;
  frequency: string; interval_count: number; fund_id?: string; campaign_id?: string; processor: string;
  status: string; next_run_at?: string; installments_total: number; installments_done: number; failure_count: number;
}
export type RecurringUpdate = Partial<{ amount_cents: number; status: string; frequency: string; interval_count: number; fund_id: string; campaign_id: string; next_run_at: string }>;
export interface DashboardStats {
  raised_ytd_cents: number; raised_30d_cents: number; gifts_30d: number; donors_30d: number;
  active_members: number; active_recurring: number; recurring_monthly_cents: number;
  upcoming_events: number; total_contacts: number;
  raised_range_cents: number; gifts_range: number; donors_range: number; avg_gift_range_cents: number;
}
export interface TrendPoint { month: string; cents: number; count: number }
export interface RecentActivity { id: string; contact_id: string; contact_name: string; type: string; subject?: string; occurred_at: string }
export interface VolunteerStats { total_hours: number; active_volunteers: number; hours_by_month: { month: string; hours: number }[]; top_skills: { name: string; count: number }[]; top_volunteers?: { contact_id: string; name: string; hours: number }[] }
export interface Grant {
  id: string; name: string; grantor: string; program: string; status: string;
  amount_requested_cents: number; amount_awarded_cents: number; currency: string;
  fund_id?: string; submitted_date?: string; decision_date?: string; report_due_date?: string; notes: string;
}
export interface GrantStats {
  total_awarded_cents: number; pipeline_cents: number; open_count: number;
  by_status: { status: string; count: number; cents: number }[];
  upcoming_deadlines: { id: string; name: string; grantor: string; due_date: string; kind: string }[];
}
export type GrantInput = Partial<Omit<Grant, "id" | "currency">>;
export interface Task {
  id: string; title: string; notes: string; status: string; priority: string;
  due_date?: string; assignee_id?: string; assignee_name?: string;
  contact_id?: string; contact_name?: string; completed_at?: string; created_at: string;
}
export interface TaskCounts { open: number; overdue: number; due_today: number }
export type TaskInput = { title?: string; notes?: string; priority?: string; due_date?: string; assignee_id?: string; contact_id?: string; status?: string };
export interface PledgeInstallment { id: string; seq: number; due_date: string; amount_cents: number; status: string; paid_date?: string; order_id?: string }
export interface Pledge {
  id: string; contact_id: string; contact_name: string; amount_cents: number; currency: string;
  installments: number; frequency: string; start_date: string; status: string;
  fund_id?: string; campaign_id?: string; notes: string; paid_cents: number; schedule?: PledgeInstallment[];
}
export interface PledgeStats { total_pledged_cents: number; paid_cents: number; outstanding_cents: number; due_this_month_cents: number; active_count: number }
export interface CaseRecord {
  id: string; contact_id: string; contact_name: string; case_type_id?: string; case_type?: string;
  subject: string; status: string; priority: string; assignee_id?: string; assignee?: string;
  opened_date: string; closed_date?: string; details: string;
}
export interface CaseStats { open: number; resolved: number; by_status: { status: string; count: number }[] }
export interface LapsedDonor { contact_id: string; display_name: string; last_gift?: string; lifetime_cents: number }
export interface Retention {
  this_year_donors: number; last_year_donors: number; retained_count: number; retention_rate: number;
  lybunt_count: number; sybunt_count: number; lybunt: LapsedDonor[]; sybunt: LapsedDonor[];
}
export interface PipelineMove { from_stage?: string; to_stage?: string; note: string; actor?: string; at: string }
export interface PipelineOpportunity {
  id: string; contact_id: string; contact_name: string; owner_id?: string; owner_name?: string;
  title: string; stage: string; status: string; amount_cents: number; probability: number;
  expected_close?: string; fund_id?: string; campaign_id?: string;
  next_action: string; next_action_date?: string; notes: string; closed_at?: string;
  created_at: string; updated_at: string; moves?: PipelineMove[];
}
export interface StageColumn { stage: string; label: string; count: number; total_cents: number; weighted_cents: number; opportunities: PipelineOpportunity[] }
export interface PipelineBoard { columns: StageColumn[] }
export interface StageCount { stage: string; label: string; count: number; total_cents: number; weighted_cents: number }
export interface PipelineSummary {
  open_count: number; open_cents: number; weighted_cents: number;
  won_count: number; won_ytd_cents: number; lost_count: number; by_stage: StageCount[];
}
export type OpportunityInput = Partial<{ contact_id: string; owner_id: string; title: string; stage: string; amount_cents: number; probability: number; expected_close: string; fund_id: string; campaign_id: string; next_action: string; next_action_date: string; notes: string }>;
export interface EmailTemplateStat { template_id: string; name: string; sent: number; opened: number; clicked: number; open_rate: number; click_rate: number }
export interface EmailDayPoint { day: string; sent: number; opened: number; clicked: number }
export interface EmailLinkStat { url: string; clicks: number }
export interface EmailAnalytics {
  total_sent: number; opened: number; clicked: number; suppressed: number; failed: number;
  open_rate: number; click_rate: number;
  by_template: EmailTemplateStat[]; timeline: EmailDayPoint[]; top_links: EmailLinkStat[];
}
export interface SurveyField { id: string; type: string; props: Record<string, unknown> }
export interface Survey {
  id: string; slug: string; title: string; description: string; kind: string; status: string;
  fields: SurveyField[]; settings: Record<string, unknown>; campaign_id?: string;
  response_count: number; created_at: string; updated_at: string; published_at?: string;
}
export interface SurveyResponse { id: string; survey_id: string; contact_id?: string; display_name: string; email: string; answers: Record<string, unknown>; comment: string; submitted_at: string }
export interface SurveyOptionCount { value: string; count: number }
export interface SurveyQuestionStat { key: string; label: string; type: string; answers: number; options: SurveyOptionCount[] }
export interface SurveyDayCount { day: string; count: number }
export interface SurveyStats { response_count: number; by_day: SurveyDayCount[]; questions: SurveyQuestionStat[] }
export interface ChapterStat {
  chapter_id: string; slug: string; name: string; region: string;
  contacts: number; members: number; donors: number; revenue_cents: number; volunteer_hours: number;
  gifts: number; registrations: number; events: number; classes: number;
  total_memberships: number; active_volunteers: number; sustainers: number; new_members: number;
}
export interface NamedRef { id: string; name: string; extra?: string }
export interface ChapterGift { order_id: string; contact_id: string; contact_name: string; amount_cents: number; created_at: string }
export interface ChapterEvent { id: string; title: string; start_at?: string }
export interface ChapterDetail {
  stat: ChapterStat;
  recent_gifts: ChapterGift[];
  upcoming_events: ChapterEvent[];
  top_volunteers: NamedRef[];
  new_member_list: NamedRef[];
}
export interface Automation {
  id: string; name: string; description: string; trigger: string; segment_id?: string;
  conditions: Record<string, unknown>[]; actions: Record<string, unknown>[];
  is_active: boolean; backfill: boolean; created_at: string;
}
export interface AutomationRun { event: string; matched: boolean; detail?: string; at: string }
export interface CatalogField { key: string; label: string; type: string }
export interface CatalogTrigger { event: string; label: string; fields: CatalogField[] }
export interface CatalogAction { type: string; label: string; param?: string; source?: string }
export interface AutomationCatalog { triggers: CatalogTrigger[]; actions: CatalogAction[] }
export type AutomationInput = {
  name: string; description?: string; trigger: string; segment_id?: string;
  conditions?: Record<string, unknown>[]; actions: Record<string, unknown>[]; backfill?: boolean;
};
export interface TierLevel {
  id: string; ladder_id: string; position: number; name: string;
  filter: Record<string, unknown>; membership_type_id?: string; membership_type_name?: string; is_default: boolean;
}
export interface TierLadder { id: string; name: string; description: string; is_active: boolean; created_at: string; levels: TierLevel[] }
export interface TierLevelCount { level_id: string; name: string; count: number }
export interface TierResult { changed: number; counts: TierLevelCount[] }
export type TierLevelInput = { position?: number; name: string; filter?: Record<string, unknown>; membership_type_id?: string; is_default?: boolean };
export interface DashWidget { id: string; type: string; w: number; h: number; config?: Record<string, unknown> }
export interface DashboardLayout { customized: boolean; widgets: DashWidget[] }
export interface OrderRow { id: string; contact_id: string; contact_name: string; status: string; total_cents: number; currency: string; created_at: string }
export interface CampaignDonor { contact_id: string; display_name: string; cents: number; gifts: number }
export interface CampaignDetail {
  campaign: Campaign; donor_count: number; gift_count: number; top_donors: CampaignDonor[];
}

export interface AdminUser { id: string; email: string; display_name: string; is_active: boolean; roles: string[] }
export interface AdminRole { id: string; name: string; description: string; is_system: boolean; permissions: string[] }
export interface AdminTeam { id: string; name: string; description: string; chapter_id?: string; members: number }
export interface AdminConnector { id: string; name: string; kind: string; is_active: boolean }
export interface CustomField { id: string; entity_type: string; field_group: string; key: string; label: string; data_type: string; is_required: boolean; is_active: boolean }
export interface ApiKey { id: string; name: string; prefix: string; permissions: string[]; last_used_at?: string; revoked_at?: string }
export interface Webhook { id: string; url: string; events: string[]; is_active: boolean }
export interface AutomationRule { id: string; name: string; trigger: string; is_active: boolean }
export interface AdminRef { id: string; name: string }
export interface AdminMemberRef { id: string; name: string; email: string }
export interface UserDetail { id: string; email: string; display_name: string; is_active: boolean; mfa_enabled: boolean; roles: AdminRef[]; teams: AdminRef[]; created_at: string }
export interface RoleDetail { id: string; name: string; description: string; is_system: boolean; permissions: string[]; member_count: number }
export interface TeamDetail { id: string; name: string; description: string; chapter_id?: string; roles: AdminRef[]; members: AdminMemberRef[] }
export interface FieldDetail { id: string; entity_type: string; field_group: string; key: string; label: string; data_type: string; is_required: boolean; is_active: boolean; options: string[]; weight: number }
export interface KeyDetail { id: string; name: string; prefix: string; permissions: string[]; last_used_at?: string; revoked_at?: string; created_at: string }
export interface WebhookDetail { id: string; url: string; events: string[]; is_active: boolean; created_at: string }
export interface WebhookDelivery { event: string; status: string; attempts: number; response_code?: number }
export interface ConnectorRun { status: string; detail: string; at: string }
export interface ConnectorDetail { id: string; name: string; kind: string; config: Record<string, unknown>; is_active: boolean; runs: ConnectorRun[] }
export interface OrgSettings { org_name: string; brand_color: string; currency: string; timezone: string; address: Record<string, unknown>; require_mfa: boolean; event_types?: string[]; modules?: Record<string, boolean>; ga_measurement_id?: string }
export interface AuditEntry { action: string; entity_type: string; entity_id: string; actor: string; at: string }

// ---- Community Hub: content + access ----
export interface Audience { entitlement: string; label: string; kind: string }
export interface ContentSection { key: string; label: string; description?: string; icon?: string; sort: number; is_active: boolean }
export interface ContentItem {
  id: string; slug: string; section: string; title: string; summary?: string;
  body: Record<string, unknown>; hero_image_id?: string; status: string;
  audience: string[]; sort: number; published_at?: string; created_at: string; updated_at: string;
}
export interface ContentInput {
  slug: string; section: string; title: string; summary?: string;
  body?: Record<string, unknown>; status?: string; audience?: string[]; sort?: number;
}
// ---- Public content (CMS pages surfaced in the shared public nav) ----
export interface PublicContentItemRef { slug: string; title: string; summary?: string; sort: number }
export interface PublicContentSection { key: string; label: string; icon?: string; sort: number; items: PublicContentItemRef[] }
export interface PublicContentItem {
  slug: string; title: string; summary?: string;
  body: Record<string, unknown>; section_key: string; section_label: string;
  hero_image_id?: string; hero_image_url?: string;
}
export interface AccessGrant { id: string; contact_id: string; entitlement: string; source: string; note?: string; expires_at?: string; created_at: string }
export interface BadgeDef { id: string; slug: string; name: string; description?: string; icon: string; category: string; criteria: Record<string, unknown>; tier: string; points: number; public_default: boolean; is_active: boolean; sort: number }
export interface EarnedBadge { slug: string; name: string; description?: string; icon: string; category: string; tier: string; points: number; awarded_at: string; auto: boolean }

// ---- Live fundraising (gala / raise-the-paddle) ----
export interface GivingLevel { id: string; label: string; amount_cents: number; goal_qty: number; sort: number }
export interface LiveMoment {
  id: string; slug: string; name: string; campaign_id: string; event_id?: string; fund_id?: string;
  status: string; match_pool_cents: number; match_multiplier: number; text_keyword?: string;
  starts_at?: string; ends_at?: string; levels?: GivingLevel[];
  goal_cents?: number; raised_cents?: number;
}
export interface DisplayTheme {
  accent?: string; headline?: string; subhead?: string;
  bg_color?: string; bg_image?: string; font?: string; text_color?: string; card_color?: string;
}
export interface WinItem { name: string; amount_cents: number }
export interface WinnerStatement { contact_id: string; name: string; email: string; phone: string; items: WinItem[]; total_cents: number }
export interface Paddle { id: string; paddle_number: number; contact_id: string; contact_name: string }
export interface AuctionBid { id: string; contact_id: string; contact_name: string; amount_cents: number; source: string; created_at: string }
export interface AuctionItem {
  id: string; moment_id: string; name: string; description?: string; category: string;
  fair_market_value_cents: number; starting_bid_cents: number; min_increment_cents: number; image_url?: string;
  status: string; winner_contact_id?: string; winner_name?: string; sold_cents?: number; sort: number;
  current_bid_cents: number; bid_count: number; high_bidder_name?: string; min_next_bid_cents: number; bids?: AuctionBid[];
}
export interface BidResult { item: AuctionItem; outbid: boolean }
export interface LiveLevelProgress extends GivingLevel { claimed: number; raised_cents: number }
export interface LiveGiftLine { name: string; amount_cents: number; kind: string; at: string }
export interface LiveLeaderLine { name: string; amount_cents: number }
export interface LiveSnapshot {
  moment_id: string; slug: string; name: string; status: string; goal_cents: number;
  raised_cents: number; paid_cents: number; committed_cents: number; gift_count: number; donor_count: number;
  match_pool_cents: number; match_multiplier: number; matched_cents: number; total_with_match_cents: number;
  levels: LiveLevelProgress[]; recent: LiveGiftLine[]; leaders: LiveLeaderLine[];
  chapter_leaders: LiveLeaderLine[]; config?: DisplayTheme & Record<string, unknown>;
  updated_at: string;
}
export interface OutstandingRow { contact_id: string; name: string; email: string; phone: string; amount_cents: number }
export interface AuctionResult { item: string; winner: string; amount_cents: number }
export interface MomentReport {
  moment_id: string; name: string; goal_cents: number; paid_cents: number; committed_cents: number; matched_cents: number;
  total_cents: number; gift_count: number; donor_count: number;
  outstanding: OutstandingRow[]; outstanding_cents: number; auction_results: AuctionResult[];
}
export interface FloorGiftResult { kind: string; contact_id: string; pledge_id?: string; order_id?: string; amount_cents: number; moment_id: string; campaign_id: string }
export interface LiveFeedItem { id: string; kind: string; name: string; amount_cents: number; at: string; anonymous: boolean; hidden: boolean }

export const api = {
  login: (email: string, password: string, captchaToken?: string) => post<TokenResponse>("/auth/login", { email, password, captcha_token: captchaToken || undefined }),
  verifyMfa: (mfa_token: string, code: string) => post<TokenResponse>("/auth/mfa/verify", { mfa_token, code }),
  me: () => get<Me>("/me"),
  googleStartUrl: () => `${BASE}/auth/google/start`,

  contacts: {
    search: (q: string, limit = 50, offset = 0) =>
      get<SearchResult>(`/contacts?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`),
    get: (id: string) => get<Contact>(`/contacts/${id}`),
    create: (body: Partial<Contact>) => post<Contact>("/contacts", body),
    update: (id: string, body: ContactInput) => patch<Contact>(`/contacts/${id}`, body),
    notes: (id: string) => get<Note[]>(`/contacts/${id}/notes`),
    addNote: (id: string, subject: string, body: string) => post<Note>(`/contacts/${id}/notes`, { subject, body }),
    activities: (id: string) => get<Activity[]>(`/contacts/${id}/activities`),
    logActivity: (id: string, type: string, subject: string) => post<Activity>(`/contacts/${id}/activities`, { type, subject }),
    relationships: (id: string) => get<RelationshipView[]>(`/contacts/${id}/relationships`),
    addRelationship: (id: string, body: { other_contact_id: string; type_id: string; description?: string }) => post<{ id: string }>(`/contacts/${id}/relationships`, body),
    deleteRelationship: (relId: string) => del<void>(`/relationships/${relId}`),
    history: (id: string) => get<ContactHistoryEntry[]>(`/contacts/${id}/history`),
    emails: (id: string) => get<EmailSend[]>(`/contacts/${id}/emails`),
    sms: (id: string) => get<SmsSend[]>(`/contacts/${id}/sms`),
    resubscribe: (id: string) => post<void>(`/contacts/${id}/resubscribe`, {}),
    addTag: (id: string, tag_id: string) => post<void>(`/contacts/${id}/tags`, { tag_id }),
    duplicates: () => get<DupGroup[]>("/contacts/duplicates"),
    merge: (primaryId: string, duplicate_id: string) => post<Contact>(`/contacts/${primaryId}/merge`, { duplicate_id }),
  },
  tags: {
    list: () => get<Tag[]>("/tags"),
    create: (body: { name: string; label: string; color?: string; used_for?: string }) => post<Tag>("/tags", body),
    update: (id: string, body: { label: string; color?: string; used_for?: string }) => patch<Tag>(`/tags/${id}`, body),
  },
  relationshipTypes: {
    list: () => get<RelType[]>("/relationship-types"),
    create: (body: { name_a_b: string; name_b_a: string }) => post<RelType>("/relationship-types", body),
    update: (id: string, body: { name_a_b: string; name_b_a: string; is_active?: boolean }) => patch<RelType>(`/relationship-types/${id}`, body),
  },
  lists: {
    all: () => get<List[]>("/lists"),
    members: (id: string) => get<Member[]>(`/lists/${id}/members`),
    create: (body: { name: string; kind?: string; filter?: Record<string, unknown>; description?: string }) =>
      post<List>("/lists", body),
    update: (id: string, body: { name: string; description?: string; filter?: Record<string, unknown>; chapter_id?: string }) =>
      patch<List>(`/lists/${id}`, body),
    previewSegment: (filter: Record<string, unknown>) =>
      post<{ count: number }>("/segments/preview-count", { filter }),
  },
  chapters: () => get<{ id: string; name: string; slug: string }[]>("/public/chapters"),
  tasks: {
    list: (q = "") => get<Task[]>(`/tasks${q ? `?${q}` : ""}`),
    mine: () => get<Task[]>("/tasks?mine=true"),
    forContact: (cid: string) => get<Task[]>(`/contacts/${cid}/tasks`),
    myCounts: () => get<TaskCounts>("/tasks/my-counts"),
    create: (body: TaskInput) => post<Task>("/tasks", body),
    update: (id: string, body: TaskInput) => patch<Task>(`/tasks/${id}`, body),
    complete: (id: string) => patch<Task>(`/tasks/${id}`, { status: "done" }),
    delete: (id: string) => del<void>(`/tasks/${id}`),
  },
  pledges: {
    list: () => get<Pledge[]>("/pledges"),
    get: (id: string) => get<Pledge>(`/pledges/${id}`),
    stats: () => get<PledgeStats>("/reports/pledge-stats"),
    create: (body: { contact_id: string; amount_cents: number; installments: number; frequency?: string; start_date?: string; fund_id?: string; notes?: string }) => post<Pledge>("/pledges", body),
    update: (id: string, body: { status?: string; notes?: string; fund_id?: string; campaign_id?: string }) => patch<Pledge>(`/pledges/${id}`, body),
    pay: (id: string, installmentId: string, method = "check") => post<void>(`/pledges/${id}/installments/${installmentId}/pay`, { method }),
  },
  cases: {
    list: (status = "") => get<CaseRecord[]>(`/cases${status ? `?status=${status}` : ""}`),
    get: (id: string) => get<CaseRecord>(`/cases/${id}`),
    stats: () => get<CaseStats>("/reports/case-stats"),
    types: () => get<{ id: string; name: string }[]>("/case-types"),
    forContact: (cid: string) => get<CaseRecord[]>(`/contacts/${cid}/cases`),
    create: (body: { contact_id: string; subject: string; case_type_id?: string; priority?: string; details?: string }) => post<CaseRecord>("/cases", body),
    update: (id: string, body: Partial<{ subject: string; status: string; priority: string; case_type_id: string; assignee_id: string; details: string }>) => patch<CaseRecord>(`/cases/${id}`, body),
  },
  pipeline: {
    board: () => get<PipelineBoard>("/pipeline/board"),
    summary: () => get<PipelineSummary>("/reports/pipeline-summary"),
    list: (q = "") => get<PipelineOpportunity[]>(`/pipeline/opportunities${q ? `?${q}` : ""}`),
    get: (id: string) => get<PipelineOpportunity>(`/pipeline/opportunities/${id}`),
    create: (body: OpportunityInput) => post<PipelineOpportunity>("/pipeline/opportunities", body),
    update: (id: string, body: OpportunityInput) => patch<PipelineOpportunity>(`/pipeline/opportunities/${id}`, body),
    move: (id: string, stage: string, note = "") => post<PipelineOpportunity>(`/pipeline/opportunities/${id}/move`, { stage, note }),
    forContact: (cid: string) => get<PipelineOpportunity[]>(`/contacts/${cid}/opportunities`),
  },
  surveys: {
    list: () => get<Survey[]>("/surveys"),
    get: (id: string) => get<Survey>(`/surveys/${id}`),
    create: (body: { title: string; slug?: string; kind?: string; description?: string; fields?: string; settings?: string }) => post<Survey>("/surveys", body),
    update: (id: string, body: { title?: string; description?: string; fields?: string; settings?: string }) => patch<Survey>(`/surveys/${id}`, body),
    setStatus: (id: string, status: string) => post<Survey>(`/surveys/${id}/status`, { status }),
    remove: (id: string) => del<void>(`/surveys/${id}`),
    responses: (id: string) => get<SurveyResponse[]>(`/surveys/${id}/responses`),
    stats: (id: string) => get<SurveyStats>(`/surveys/${id}/stats`),
  },
  publicSurveys: {
    get: (slug: string) => get<Survey>(`/public/surveys/${slug}`),
    submit: (slug: string, body: { first_name?: string; last_name?: string; email?: string; answers?: string; comment?: string; captcha_token?: string }) =>
      post<{ status: string }>(`/public/surveys/${slug}/submit`, body),
  },
  publicConfig: () => get<{ turnstile_sitekey: string; stripe_publishable_key?: string; payment_mode?: string; ga_measurement_id?: string }>("/public/config"),
  publicContent: () => get<PublicContentSection[]>("/public/content"),
  publicContentItem: (slug: string) => get<PublicContentItem>(`/public/content/${encodeURIComponent(slug)}`),
  publicGiving: {
    page: (slug: string) => get<PublicDonationPage>(`/public/donation-pages/${slug}`),
    donate: (body: { page_slug?: string; email: string; first_name?: string; last_name?: string; amount_cents: number; recurring?: boolean; frequency?: string; chapter_id?: string; gift_card_code?: string; method?: string; token?: string; captcha_token?: string }) =>
      post<DonateResult>("/public/donations", body),
  },
  publicEvents: {
    list: () => get<EventItem[]>("/public/events"),
    get: (slug: string) => get<EventItem>(`/public/events/${slug}`),
    register: (slug: string, body: { email: string; first_name?: string; last_name?: string; price_id?: string; occurrence_id?: string; answers?: Record<string, unknown>; method?: string; token?: string; captcha_token?: string }) =>
      post<{ status: string }>(`/public/events/${slug}/register`, body),
  },
  publicMemberships: {
    types: () => get<MembershipType[]>("/public/membership-types"),
    join: (body: { email: string; first_name?: string; last_name?: string; type_id: string; method?: string; token?: string; captcha_token?: string }) =>
      post<{ status: string; end_date?: string }>("/public/memberships/join", body),
  },
  publicStore: {
    products: () => get<Product[]>("/public/products"),
    product: (slug: string) => get<Product>(`/public/products/${slug}`),
    buy: (body: { variant_id: string; quantity?: number; email: string; first_name?: string; last_name?: string; method?: string; token?: string; gift_card_code?: string; promo_code?: string; captcha_token?: string }) =>
      post<{ order_id: string; status: string; total_cents: number }>("/public/buy", body),
    promoPreview: (code: string, subtotal_cents: number) =>
      post<{ discount_cents: number }>("/public/promo-preview", { code, subtotal_cents }),
  },
  publicCheckout: (body: CheckoutBody) => post<CheckoutResult>("/public/checkout", body),
  publicVolunteer: {
    list: (eventId?: string) => get<VolunteerOpportunity[]>(`/public/volunteer-opportunities${eventId ? `?event_id=${eventId}` : ""}`),
    signup: (body: { shift_id: string; email: string; first_name?: string; last_name?: string; captcha_token?: string }) =>
      post<{ status: string }>("/public/volunteer-signup", body),
  },
  automations: {
    list: () => get<Automation[]>("/automations"),
    get: (id: string) => get<Automation>(`/automations/${id}`),
    catalog: () => get<AutomationCatalog>("/automation-catalog"),
    create: (body: AutomationInput) => post<Automation>("/automations", body),
    update: (id: string, body: Partial<AutomationInput> & { is_active?: boolean }) => patch<Automation>(`/automations/${id}`, body),
    remove: (id: string) => del<void>(`/automations/${id}`),
    runs: (id: string) => get<AutomationRun[]>(`/automations/${id}/runs`),
    runNow: (id: string) => post<{ actioned: number }>(`/automations/${id}/run-now`, {}),
  },
  tiers: {
    list: () => get<TierLadder[]>("/tier-ladders"),
    get: (id: string) => get<TierLadder>(`/tier-ladders/${id}`),
    create: (body: { name: string; description?: string }) => post<TierLadder>("/tier-ladders", body),
    update: (id: string, body: { name?: string; description?: string; is_active?: boolean }) => patch<TierLadder>(`/tier-ladders/${id}`, body),
    remove: (id: string) => del<void>(`/tier-ladders/${id}`),
    addLevel: (id: string, body: TierLevelInput) => post<TierLevel>(`/tier-ladders/${id}/levels`, body),
    updateLevel: (levelId: string, body: TierLevelInput) => patch<TierLevel>(`/tier-levels/${levelId}`, body),
    deleteLevel: (levelId: string) => del<void>(`/tier-levels/${levelId}`),
    reorder: (id: string, level_ids: string[]) => post<void>(`/tier-ladders/${id}/reorder`, { level_ids }),
    preview: (id: string) => get<TierResult>(`/tier-ladders/${id}/preview`),
    reconcile: (id: string) => post<TierResult>(`/tier-ladders/${id}/reconcile`, {}),
  },
  content: {
    sections: () => get<ContentSection[]>("/content-sections"),
    upsertSection: (body: ContentSection) => put<ContentSection>("/content-sections", body),
    deleteSection: (key: string) => del<void>(`/content-sections/${encodeURIComponent(key)}`),
    list: (section?: string, status?: string) => {
      const qs = new URLSearchParams();
      if (section) qs.set("section", section);
      if (status) qs.set("status", status);
      const s = qs.toString();
      return get<ContentItem[]>(`/content${s ? `?${s}` : ""}`);
    },
    get: (id: string) => get<ContentItem>(`/content/${id}`),
    create: (body: ContentInput) => post<ContentItem>("/content", body),
    update: (id: string, body: ContentInput) => put<ContentItem>(`/content/${id}`, body),
    remove: (id: string) => del<void>(`/content/${id}`),
  },
  audiences: () => get<Audience[]>("/audiences"),
  accessGrants: {
    list: (contactId: string) => get<AccessGrant[]>(`/contacts/${contactId}/access-grants`),
    add: (contactId: string, body: { entitlement: string; note?: string; expires_at?: string }) =>
      post<AccessGrant>(`/contacts/${contactId}/access-grants`, body),
    remove: (grantId: string) => del<void>(`/access-grants/${grantId}`),
  },
  badges: {
    list: () => get<BadgeDef[]>("/badges"),
    upsert: (b: Partial<BadgeDef>) => put<BadgeDef>("/badges", b),
    remove: (id: string) => del<void>(`/badges/${id}`),
    recompute: () => post<{ awarded: number }>("/badges/recompute", {}),
    forContact: (contactId: string) => get<EarnedBadge[]>(`/contacts/${contactId}/badges`),
    award: (contactId: string, badge_id: string) => post<EarnedBadge[]>(`/contacts/${contactId}/badges`, { badge_id }),
    revoke: (contactId: string, badgeId: string) => del<void>(`/contacts/${contactId}/badges/${badgeId}`),
  },
  grants: {
    list: () => get<Grant[]>("/grants"),
    get: (id: string) => get<Grant>(`/grants/${id}`),
    stats: () => get<GrantStats>("/reports/grant-stats"),
    create: (body: GrantInput) => post<Grant>("/grants", body),
    update: (id: string, body: GrantInput) => patch<Grant>(`/grants/${id}`, body),
    delete: (id: string) => del<void>(`/grants/${id}`),
  },
  admin: {
    users: () => get<AdminUser[]>("/users"),
    roles: () => get<AdminRole[]>("/roles"),
    teams: () => get<AdminTeam[]>("/teams"),
    permissions: () => get<{ key: string }[]>("/permissions"),
    connectors: () => get<AdminConnector[]>("/connectors"),
    apiKeys: () => get<ApiKey[]>("/api-keys"),
    createApiKey: (body: { name: string; permissions?: string[] }) => post<ApiKey & { key?: string }>("/api-keys", body),
    revokeApiKey: (id: string) => del<void>(`/api-keys/${id}`),
    webhooks: () => get<Webhook[]>("/webhooks"),
    createWebhook: (body: { url: string; events: string[] }) => post<Webhook>("/webhooks", body),
    deleteWebhook: (id: string) => del<void>(`/webhooks/${id}`),
    rules: () => get<AutomationRule[]>("/automation-rules"),
    updateRule: (id: string, body: { name: string; trigger: string; conditions?: Record<string, unknown>[]; actions?: Record<string, unknown>[]; is_active?: boolean }) => patch<AutomationRule>(`/automation-rules/${id}`, body),
    deleteRule: (id: string) => del<void>(`/automation-rules/${id}`),
    customFields: (entityType = "") => get<CustomField[]>(`/custom-fields${entityType ? `?entity_type=${entityType}` : ""}`),
    createCustomField: (body: { entity_type: string; key: string; label: string; data_type: string; is_required?: boolean }) =>
      post<CustomField>("/custom-fields", body),
    deleteCustomField: (id: string) => del<void>(`/custom-fields/${id}`),
    // detail + edit
    getUser: (id: string) => get<UserDetail>(`/users/${id}`),
    createUser: (body: { email: string; display_name?: string; password: string; role_ids?: string[] }) => post<UserDetail>("/users", body),
    updateUser: (id: string, body: { display_name?: string; is_active: boolean; role_ids?: string[] }) => patch<UserDetail>(`/users/${id}`, body),
    setPassword: (id: string, password: string) => post<void>(`/users/${id}/set-password`, { password }),
    deactivateUser: (id: string) => del<void>(`/users/${id}`),
    createRole: (body: { name: string; description?: string }) => post<{ id: string }>("/roles", body),
    getRole: (id: string) => get<RoleDetail>(`/roles/${id}`),
    updateRole: (id: string, body: { name?: string; description?: string; permissions: string[] }) => patch<RoleDetail>(`/roles/${id}`, body),
    deleteRole: (id: string) => del<void>(`/roles/${id}`),
    createTeam: (body: { name: string; chapter_id?: string }) => post<{ id: string }>("/teams", body),
    getTeam: (id: string) => get<TeamDetail>(`/teams/${id}`),
    updateTeam: (id: string, body: { name?: string; description?: string; chapter_id?: string }) => patch<TeamDetail>(`/teams/${id}`, body),
    deleteTeam: (id: string) => del<void>(`/teams/${id}`),
    addTeamMember: (id: string, user_id: string) => post<void>(`/teams/${id}/members`, { user_id }),
    removeTeamMember: (id: string, userId: string) => del<void>(`/teams/${id}/members/${userId}`),
    getField: (id: string) => get<FieldDetail>(`/custom-fields/${id}`),
    updateField: (id: string, body: { label?: string; data_type?: string; is_required: boolean; is_active: boolean; options?: string[]; weight?: number }) => patch<FieldDetail>(`/custom-fields/${id}`, body),
    getKey: (id: string) => get<KeyDetail>(`/api-keys/${id}`),
    updateKey: (id: string, body: { name?: string; permissions: string[] }) => patch<KeyDetail>(`/api-keys/${id}`, body),
    getWebhook: (id: string) => get<WebhookDetail>(`/webhooks/${id}`),
    updateWebhook: (id: string, body: { url?: string; events: string[]; is_active: boolean }) => patch<WebhookDetail>(`/webhooks/${id}`, body),
    webhookDeliveries: (id: string) => get<WebhookDelivery[]>(`/webhooks/${id}/deliveries`),
    getConnector: (id: string) => get<ConnectorDetail>(`/connectors/${id}`),
    updateConnector: (id: string, body: { name?: string; config?: Record<string, unknown>; is_active: boolean }) => patch<ConnectorDetail>(`/connectors/${id}`, body),
    deleteConnector: (id: string) => del<void>(`/connectors/${id}`),
    runConnector: (id: string) => post<{ detail: string }>(`/connectors/${id}/run`, {}),
    orgSettings: () => get<OrgSettings>("/org-settings"),
    saveOrgSettings: (body: OrgSettings) => put<OrgSettings>("/org-settings", body),
    auditLog: (limit = 100) => get<AuditEntry[]>(`/audit-log?limit=${limit}`),
  },
  fundraising: {
    funds: () => get<Fund[]>("/funds"),
    campaigns: () => get<Campaign[]>("/campaigns"),
    recordDonation: (body: DonationInput) => post<Order>("/donations", body),
    giving: (contactId: string) => get<Order[]>(`/contacts/${contactId}/giving`),
    getOrder: (id: string) => get<Order>(`/orders/${id}`),
    contactReceipts: (contactId: string) => get<Receipt[]>(`/contacts/${contactId}/receipts`),
    orderReceipt: (orderId: string) => get<Receipt | null>(`/orders/${orderId}/receipt`),
    resendReceipt: (id: string) => post<Receipt>(`/receipts/${id}/resend`, {}),
    issueAnnualReceipt: (contactId: string, year: number) => post<Receipt>(`/contacts/${contactId}/annual-receipt?year=${year}`, {}),
    deleteDonationPage: (id: string) => del<void>(`/donation-pages/${id}`),
    deleteP2P: (id: string) => del<void>(`/p2p/${id}`),
    addSoftCredit: (orderId: string, body: { contact_id: string; amount_cents: number; type?: string }) => post<SoftCredit>(`/orders/${orderId}/soft-credits`, body),
    deleteSoftCredit: (id: string) => del<void>(`/soft-credits/${id}`),
    addMatchingGift: (orderId: string, body: { employer_contact_id?: string; amount_cents: number }) => post<MatchingGift>(`/orders/${orderId}/matching-gifts`, body),
    updateMatchingGift: (id: string, body: { status?: string; amount_cents?: number }) => patch<MatchingGift>(`/matching-gifts/${id}`, body),
    deleteMatchingGift: (id: string) => del<void>(`/matching-gifts/${id}`),
    matchingGifts: (status = "all") => get<MatchingGift[]>(`/matching-gifts?status=${status}`),
    recentOrders: (limit = 100) => get<OrderRow[]>(`/orders?limit=${limit}`),
    getCampaign: (id: string) => get<CampaignDetail>(`/campaigns/${id}`),
    createCampaign: (body: { name: string; goal_cents?: number; chapter_id?: string }) =>
      post<Campaign>("/campaigns", body),
    updateCampaign: (id: string, body: { name: string; description?: string; goal_cents?: number; status?: string; start_date?: string; end_date?: string }) =>
      patch<void>(`/campaigns/${id}`, body),
    refundPayment: (paymentId: string, amount_cents: number, reason: string) =>
      post<void>(`/payments/${paymentId}/refund`, { amount_cents, reason }),
    getDonationPage: (id: string) => get<DonationPage>(`/donation-pages/${id}`),
    updateDonationPage: (id: string, body: Partial<DonationPage>) =>
      patch<DonationPage>(`/donation-pages/${id}`, body),
    summary: () => get<Summary>("/reports/giving-summary"),
    donationPages: () => get<DonationPage[]>("/donation-pages"),
    createDonationPage: (body: Partial<DonationPage> & { slug: string; title: string }) =>
      post<DonationPage>("/donation-pages", body),
    p2pPages: () => get<P2PPage[]>("/p2p"),
    createFund: (body: { name: string; code?: string; gl_code?: string; chapter_id?: string; is_deductible?: boolean }) => post<Fund>("/funds", body),
    updateFund: (id: string, body: { name: string; code?: string; gl_code?: string; chapter_id?: string; is_deductible?: boolean; is_active?: boolean }) => patch<Fund>(`/funds/${id}`, body),
    recurring: (status = "all") => get<RecurringPlan[]>(`/recurring?status=${status}`),
    contactRecurring: (contactId: string) => get<RecurringPlan[]>(`/contacts/${contactId}/recurring`),
    updateRecurring: (id: string, body: RecurringUpdate) => patch<RecurringPlan>(`/recurring/${id}`, body),
    runRecurringDue: () => post<{ processed: number }>("/recurring/run-due", {}),
  },
  live: {
    moments: () => get<LiveMoment[]>("/fundraising-moments"),
    moment: (id: string) => get<LiveMoment>(`/fundraising-moments/${id}`),
    createMoment: (body: { slug: string; name: string; campaign_id: string; event_id?: string; fund_id?: string; match_pool_cents?: number; match_multiplier?: number; text_keyword?: string }) =>
      post<LiveMoment>("/fundraising-moments", body),
    updateMoment: (id: string, body: Partial<{ name: string; status: string; match_pool_cents: number; match_multiplier: number; fund_id: string; text_keyword: string; display_config: Record<string, unknown> }>) =>
      patch<LiveMoment>(`/fundraising-moments/${id}`, body),
    report: (id: string) => get<MomentReport>(`/fundraising-moments/${id}/report`),
    deleteMoment: (id: string) => del<void>(`/fundraising-moments/${id}`),
    addLevel: (momentId: string, body: { label: string; amount_cents: number; goal_qty?: number; sort?: number }) =>
      post<GivingLevel>(`/fundraising-moments/${momentId}/levels`, body),
    deleteLevel: (id: string) => del<void>(`/giving-levels/${id}`),
    recordGift: (momentId: string, body: { contact_id?: string; email?: string; first_name?: string; last_name?: string; amount_cents: number; level_id?: string; kind?: string; method?: string; anonymous?: boolean; paddle_number?: number }) =>
      post<FloorGiftResult>(`/fundraising-moments/${momentId}/gifts`, body),
    feed: (momentId: string) => get<LiveFeedItem[]>(`/fundraising-moments/${momentId}/feed`),
    moderate: (momentId: string, body: { kind: string; gift_id: string; hidden: boolean }) =>
      post<{ ok: boolean }>(`/fundraising-moments/${momentId}/moderate`, body),
    paddles: (momentId: string) => get<Paddle[]>(`/fundraising-moments/${momentId}/paddles`),
    assignPaddle: (momentId: string, body: { paddle_number: number; contact_id?: string; email?: string; first_name?: string; last_name?: string }) =>
      post<Paddle>(`/fundraising-moments/${momentId}/paddles`, body),
    lookupPaddle: (momentId: string, number: number) => get<Paddle>(`/fundraising-moments/${momentId}/paddles/${number}`),
    deletePaddle: (id: string) => del<void>(`/paddles/${id}`),
    settlement: (momentId: string) => get<WinnerStatement[]>(`/fundraising-moments/${momentId}/settlement`),
    collect: (momentId: string, body: { contact_ids?: string[]; method?: string }) =>
      post<{ collected: number; total_cents: number }>(`/fundraising-moments/${momentId}/collect`, body),
    snapshot: (slug: string) => get<LiveSnapshot>(`/public/live/moments/${slug}`),
    give: (slug: string, body: { email: string; first_name?: string; last_name?: string; amount_cents: number; level_id?: string; anonymous?: boolean; captcha_token?: string }) =>
      post<{ status: string; amount_cents: number }>(`/public/live/moments/${slug}/give`, body),
    streamUrl: (slug: string) => `${BASE}/public/live/moments/${slug}/stream`,
  },
  auction: {
    items: (momentId: string) => get<AuctionItem[]>(`/fundraising-moments/${momentId}/auction-items`),
    createItem: (momentId: string, body: { name: string; description?: string; category?: string; fair_market_value_cents?: number; starting_bid_cents?: number; min_increment_cents?: number; image_url?: string; sort?: number }) =>
      post<AuctionItem>(`/fundraising-moments/${momentId}/auction-items`, body),
    item: (id: string) => get<AuctionItem>(`/auction-items/${id}`),
    deleteItem: (id: string) => del<void>(`/auction-items/${id}`),
    close: (id: string) => post<AuctionItem>(`/auction-items/${id}/close`, {}),
    sell: (id: string, body: { winner_contact_id?: string; paddle_number?: number; email?: string; sold_cents: number }) =>
      post<AuctionItem>(`/auction-items/${id}/sell`, body),
    publicItems: (slug: string) => get<AuctionItem[]>(`/public/live/moments/${slug}/auction`),
    publicItem: (id: string) => get<AuctionItem>(`/public/live/auction-items/${id}`),
    bid: (id: string, body: { email?: string; phone?: string; first_name?: string; last_name?: string; amount_cents: number; captcha_token?: string }) =>
      post<BidResult>(`/public/live/auction-items/${id}/bids`, body),
    voidBid: (bidId: string) => del<void>(`/auction-bids/${bidId}`),
    emailStatements: (momentId: string) => post<{ sent: number }>(`/fundraising-moments/${momentId}/email-statements`, {}),
  },
  commerce: {
    products: () => get<Product[]>("/products"),
    createProduct: (body: { slug: string; name: string; kind?: string; image_url?: string; images?: string[] }) => post<Product>("/products", body),
    updateProduct: (id: string, body: { name: string; description?: string; kind?: string; fund_id?: string; is_active?: boolean; image_url?: string; images?: string[] }) =>
      patch<Product>(`/products/${id}`, body),
    addVariant: (id: string, body: { name?: string; sku?: string; price_cents: number; compare_at_cents?: number; on_hand?: number }) =>
      post<ProductVariant>(`/products/${id}/variants`, body),
    updateVariant: (id: string, body: { name: string; price_cents: number; compare_at_cents?: number; sku?: string; on_hand?: number }) =>
      patch<{ ok: boolean }>(`/variants/${id}`, body),
    deleteProduct: (id: string) => del<void>(`/products/${id}`),
    deleteVariant: (id: string) => del<void>(`/variants/${id}`),
    // Fulfillment
    fulfillmentQueue: (includeDone = false) => get<FulfillmentRow[]>(`/fulfillments?include_done=${includeDone}`),
    fulfillment: (orderId: string) => get<Fulfillment | null>(`/orders/${orderId}/fulfillment`),
    setFulfillmentStatus: (orderId: string, status: string) => patch<Fulfillment>(`/orders/${orderId}/fulfillment`, { status }),
    addShipment: (orderId: string, body: { carrier?: string; tracking?: string }) => post<Fulfillment>(`/orders/${orderId}/shipments`, body),
    // Promo codes
    promoCodes: () => get<PromoCode[]>("/promo-codes"),
    createPromo: (body: PromoInput) => post<PromoCode>("/promo-codes", body),
    updatePromo: (id: string, body: PromoInput) => patch<PromoCode>(`/promo-codes/${id}`, body),
    deletePromo: (id: string) => del<void>(`/promo-codes/${id}`),
  },
  giftCards: {
    list: () => get<GiftCard[]>("/gift-cards"),
    get: (id: string) => get<{ card: GiftCard; history: GiftCardTxn[] }>(`/gift-cards/${id}`),
    issue: (body: GiftCardIssue) => post<GiftCard>("/gift-cards", body),
    purchase: (body: GiftCardIssue & { token?: string }) => post<GiftCard>("/gift-cards/purchase", { ...body, method: "card", token: body.token ?? "tok_web" }),
    adjust: (id: string, delta_cents: number, note: string) => post<GiftCard>(`/gift-cards/${id}/adjust`, { delta_cents, note }),
    void: (id: string) => post<GiftCard>(`/gift-cards/${id}/void`, {}),
    redeem: (body: { code: string; amount_cents: number; scope?: string; entity_id?: string }) =>
      post<{ applied_cents: number; remaining_cents: number }>("/gift-cards/redeem", body),
    balance: (code: string) => get<{ code: string; balance_cents: number; currency: string; status: string; scope: string }>(`/public/gift-cards/${encodeURIComponent(code)}`),
  },
  events: {
    list: () => get<EventItem[]>("/events"),
    get: (id: string) => get<EventItem>(`/events/${id}`),
    create: (body: { slug: string; title: string; event_type?: string; capacity?: number }) =>
      post<EventItem>("/events", body),
    update: (id: string, body: EventInput) => patch<EventItem>(`/events/${id}`, body),
    delete: (id: string) => del<void>(`/events/${id}`),
    addPrice: (id: string, label: string, amount_cents: number) =>
      post<EventPrice>(`/events/${id}/prices`, { label, amount_cents }),
    participants: (id: string) => get<Registration[]>(`/events/${id}/participants`),
    register: (id: string, contact_id: string, price_id?: string) =>
      post<Registration>(`/events/${id}/register`, { contact_id, price_id, method: "card", token: "tok_web" }),
    checkin: (regId: string) => post<Registration>(`/registrations/${regId}/checkin`, {}),
    forContact: (contactId: string) => get<Registration[]>(`/contacts/${contactId}/registrations`),
    setRegistrationForm: (id: string, fields: FormField[]) => put<EventItem>(`/events/${id}/registration-form`, { fields }),
    addOccurrence: (id: string, body: { start_at: string; end_at?: string; capacity?: number; location?: string }) =>
      post<Occurrence>(`/events/${id}/occurrences`, body),
    deleteOccurrence: (occId: string) => del<void>(`/occurrences/${occId}`),
  },
  comms: {
    templates: () => get<MsgTemplate[]>("/message-templates"),
    getTemplate: (id: string) => get<MsgTemplate>(`/message-templates/${id}`),
    createTemplate: (body: { name: string; channel?: string; subject?: string; body: string; design?: string }) =>
      post<MsgTemplate>("/message-templates", body),
    updateTemplate: (id: string, body: { name: string; subject?: string; body: string; design?: string }) =>
      patch<MsgTemplate>(`/message-templates/${id}`, body),
    deleteTemplate: (id: string) => del<void>(`/message-templates/${id}`),
    sendEmail: (cid: string, template_id: string) => post<void>(`/contacts/${cid}/send-email`, { template_id }),
    preferences: (cid: string) => get<CommPref[]>(`/contacts/${cid}/preferences`),
    setPreference: (cid: string, body: { topic: string; channel: string; subscribed: boolean }) =>
      post<void>(`/contacts/${cid}/preferences`, body),
    suppressionList: () => get<SuppressionRow[]>("/reports/suppression-list"),
    journeyEnrollments: (jid: string) => get<EnrollmentRow[]>(`/journeys/${jid}/enrollments`),
    deleteJourney: (jid: string) => del<void>(`/journeys/${jid}`),
    unenroll: (jid: string, contactId: string) => del<void>(`/journeys/${jid}/enrollments/${contactId}`),
    journeys: () => get<Journey[]>("/journeys"),
    getJourney: (id: string) => get<Journey>(`/journeys/${id}`),
    createJourney: (body: { name: string; trigger_event?: string }) => post<Journey>("/journeys", body),
    addStep: (jid: string, kind: string, config: Record<string, unknown>) =>
      post<JourneyStep>(`/journeys/${jid}/steps`, { kind, config }),
    updateStep: (jid: string, sid: string, kind: string, config: Record<string, unknown>) =>
      patch<void>(`/journeys/${jid}/steps/${sid}`, { kind, config }),
    deleteStep: (jid: string, sid: string) => del<void>(`/journeys/${jid}/steps/${sid}`),
    reorderSteps: (jid: string, step_ids: string[]) => post<void>(`/journeys/${jid}/reorder-steps`, { step_ids }),
    analytics: () => get<EmailAnalytics>("/reports/email-analytics"),
  },
  volunteer: {
    summary: (cid: string) => get<VolSummary>(`/contacts/${cid}/volunteer`),
    skills: () => get<VolNamed[]>("/skills"),
    certs: () => get<VolNamed[]>("/certifications"),
    createSkill: (name: string) => post<VolNamed>("/skills", { name }),
    updateSkill: (id: string, name: string, category = "") => patch<VolNamed>(`/skills/${id}`, { name, category }),
    createCert: (name: string, valid_months: number) => post<VolNamed>("/certifications", { name, valid_months }),
    updateCert: (id: string, name: string, valid_months = 0) => patch<VolNamed>(`/certifications/${id}`, { name, valid_months }),
    roles: () => get<VolNamed[]>("/volunteer-roles"),
    createRole: (name: string, description = "") => post<VolNamed>("/volunteer-roles", { name, description }),
    updateRole: (id: string, name: string, description = "") => patch<VolNamed>(`/volunteer-roles/${id}`, { name, description }),
    attachSkill: (cid: string, skill_id: string) => post<void>(`/contacts/${cid}/skills`, { skill_id }),
    issueCert: (cid: string, certification_id: string) => post<void>(`/contacts/${cid}/certifications`, { certification_id, source: "manual" }),
    logHours: (cid: string, hours: number, note: string) => post<void>(`/contacts/${cid}/hours`, { hours, note, source: "manual" }),
    opportunities: (eventId?: string) => get<Opportunity[]>(`/opportunities${eventId ? `?event_id=${eventId}` : ""}`),
    createOpportunity: (body: { title: string; type?: string; location?: string; needed_count?: number; event_id?: string }) => post<Opportunity>("/opportunities", body),
    getOpportunity: (id: string) => get<OpportunityDetail>(`/opportunities/${id}`),
    deleteOpportunity: (id: string) => del<void>(`/opportunities/${id}`),
    deleteSkill: (id: string) => del<void>(`/skills/${id}`),
    deleteRole: (id: string) => del<void>(`/volunteer-roles/${id}`),
    updateOpportunity: (id: string, body: { title: string; type?: string; chapter_id?: string; location?: string; description?: string; needed_count?: number; starts_on?: string; is_active?: boolean }) => patch<OpportunityDetail>(`/opportunities/${id}`, body),
    addShift: (opportunityId: string, body: { start_at: string; end_at?: string; capacity?: number; role_id?: string }) => post<{ id: string }>(`/opportunities/${opportunityId}/shifts`, body),
    shiftSignups: (shiftId: string) => get<SignupRow[]>(`/shifts/${shiftId}/signups`),
    signup: (shiftId: string, contactId: string) => post<{ id: string }>(`/shifts/${shiftId}/signup`, { contact_id: contactId }),
    checkinSignup: (signupId: string, hours: number) => post<void>(`/signups/${signupId}/checkin`, { hours }),
    profile: (cid: string) => get<VolProfile>(`/contacts/${cid}/volunteer-profile`),
    updateProfile: (cid: string, body: VolProfile) => put<VolProfile>(`/contacts/${cid}/volunteer-profile`, body),
  },
  dashboard: {
    get: () => get<DashboardLayout>("/me/dashboard"),
    save: (widgets: DashWidget[]) => put<void>("/me/dashboard", { widgets }),
    reset: () => del<void>("/me/dashboard"),
  },
  reports: {
    dashboard: (days = 30) => get<DashboardStats>(`/reports/dashboard?days=${days}`),
    givingTrend: (months = 12) => get<TrendPoint[]>(`/reports/giving-trend?months=${months}`),
    activities: (limit = 20) => get<RecentActivity[]>(`/activities?limit=${limit}`),
    givingSummary: () => get<Summary>("/reports/giving-summary"),
    volunteerStats: () => get<VolunteerStats>("/reports/volunteer-stats"),
    retention: () => get<Retention>("/reports/retention"),
    chapters: () => get<ChapterStat[]>("/reports/chapters"),
    chapterDetail: (id: string) => get<ChapterDetail>(`/reports/chapters/${id}`),
  },
  ai: {
    donorScore: (cid: string) => get<DonorScore>(`/contacts/${cid}/donor-score`),
    insights: (cid: string) => get<{ insights: string }>(`/contacts/${cid}/insights`),
    draftEmail: (cid: string, instruction: string) =>
      post<EmailDraft>(`/contacts/${cid}/draft-email`, { instruction }),
    search: (q: string, limit = 10) =>
      get<SearchHit[]>(`/ai/search?q=${encodeURIComponent(q)}&limit=${limit}`),
    ask: (question: string, contactId?: string) =>
      post<AskResult>("/ai/ask", contactId ? { question, contact_id: contactId } : { question }),
    reindexContacts: () => post<{ indexed: number }>("/ai/reindex-contacts", {}),
  },
  membershipForms: {
    list: () => get<MembershipForm[]>("/membership-forms"),
    create: (body: { slug: string; title: string }) => post<MembershipForm>("/membership-forms", body),
    get: (id: string) => get<MembershipForm>(`/membership-forms/${id}`),
    update: (id: string, body: Partial<MembershipForm>) => patch<MembershipForm>(`/membership-forms/${id}`, body),
  },
  memberships: {
    types: () => get<MembershipType[]>("/membership-types"),
    createType: (body: MembershipTypeInput) => post<MembershipType>("/membership-types", body),
    updateType: (id: string, body: MembershipTypeInput) => patch<MembershipType>(`/membership-types/${id}`, body),
    forContact: (contactId: string) => get<Membership[]>(`/contacts/${contactId}/memberships`),
    get: (id: string) => get<Membership>(`/memberships/${id}`),
    join: (contactId: string, typeId: string, method = "card") =>
      post<Membership>("/memberships", { contact_id: contactId, type_id: typeId, method, token: "tok_web" }),
    renew: (id: string) => post<Membership>(`/memberships/${id}/renew`, {}),
    update: (id: string, body: MembershipInput) => patch<Membership>(`/memberships/${id}`, body),
    counts: () => get<Record<string, number>>("/reports/membership-counts"),
  },
};

export const money = (cents: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
