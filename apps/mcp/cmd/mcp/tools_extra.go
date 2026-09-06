package main

import "github.com/mark3labs/mcp-go/server"

// registerExtra closes coverage gaps: gift cards, event/shift signup + check-in,
// surveys, automations, gated content, staff users, activity feed, refunds.
func registerExtra(s *server.MCPServer, c *client) {
	// ---- Gift cards ----
	getT(s, c, "list_gift_cards", "List issued gift cards.", nil, func(r H) string { return "/gift-cards" })
	idGet(s, c, "get_gift_card", "One gift card with its transaction history.", "/gift-cards/%s")
	postT(s, c, "issue_gift_card", "Issue a comped gift card (no charge). scope is any|store|donations|events|memberships.",
		[]toolOpt{reqNum("amount_cents", "Initial balance in cents"), optStr("scope", "any|store|donations|events|memberships (default any)"),
			optStr("recipient_contact_id", "Recipient contact UUID"), optStr("recipient_email", "Recipient email"),
			optStr("recipient_name", "Recipient name"), optStr("message", "Gift message")},
		func(r H) string { return "/gift-cards" },
		func(r H) any {
			sc := str(r, "scope")
			if sc == "" {
				sc = "any"
			}
			return nonEmpty(map[string]any{"amount_cents": num(r, "amount_cents"), "scope": sc,
				"recipient_contact_id": str(r, "recipient_contact_id"), "recipient_email": str(r, "recipient_email"),
				"recipient_name": str(r, "recipient_name"), "message": str(r, "message")})
		})
	postT(s, c, "redeem_gift_card", "Apply a gift card to an amount; returns the amount applied + remaining balance.",
		[]toolOpt{reqStr("code", "Gift card code"), reqNum("amount_cents", "Amount to apply in cents"), optStr("scope", "any|store|donations|events|memberships"), optStr("entity_id", "Optional entity the card is scoped to")},
		func(r H) string { return "/gift-cards/redeem" },
		func(r H) any {
			return nonEmpty(map[string]any{"code": str(r, "code"), "amount_cents": num(r, "amount_cents"), "scope": str(r, "scope"), "entity_id": str(r, "entity_id")})
		})
	postT(s, c, "adjust_gift_card", "Adjust a gift card's balance (positive or negative cents) with a note.",
		[]toolOpt{reqStr("id", "Gift card UUID"), reqNum("delta_cents", "Change in cents (may be negative)"), optStr("note", "Reason")},
		func(r H) string { return "/gift-cards/" + pth(str(r, "id")) + "/adjust" },
		func(r H) any { return map[string]any{"delta_cents": num(r, "delta_cents"), "note": str(r, "note")} })
	postT(s, c, "void_gift_card", "Void (deactivate) a gift card.",
		[]toolOpt{reqStr("id", "Gift card UUID")}, func(r H) string { return "/gift-cards/" + pth(str(r, "id")) + "/void" },
		func(r H) any { return map[string]any{} })

	// ---- Event + volunteer signup workflow ----
	postT(s, c, "register_for_event", "Register a contact for an event (optionally at a specific price tier).",
		[]toolOpt{reqStr("id", "Event UUID"), reqStr("contact_id", "Contact UUID"), optStr("price_id", "Ticket-tier UUID"), optStr("role", "Optional role")},
		func(r H) string { return "/events/" + pth(str(r, "id")) + "/register" },
		func(r H) any { return nonEmpty(map[string]any{"contact_id": str(r, "contact_id"), "price_id": str(r, "price_id"), "role": str(r, "role")}) })
	postT(s, c, "checkin_participant", "Check in an event participant (mark attended).",
		[]toolOpt{reqStr("id", "Registration UUID")}, func(r H) string { return "/registrations/" + pth(str(r, "id")) + "/checkin" },
		func(r H) any { return map[string]any{} })
	delT(s, c, "cancel_registration", "Cancel an event registration.",
		[]toolOpt{reqStr("id", "Registration UUID")}, func(r H) string { return "/registrations/" + pth(str(r, "id")) })
	postT(s, c, "add_shift", "Add a shift to a volunteer opportunity (opens it for signups). start_at is RFC3339.",
		[]toolOpt{reqStr("id", "Opportunity UUID"), reqStr("start_at", "Start time, RFC3339 e.g. 2026-05-01T09:00:00Z"), optNum("capacity", "Max volunteers (0 = unlimited)"), optStr("role_id", "Volunteer role UUID")},
		func(r H) string { return "/opportunities/" + pth(str(r, "id")) + "/shifts" },
		func(r H) any { return nonEmpty(map[string]any{"start_at": str(r, "start_at"), "capacity": num(r, "capacity"), "role_id": str(r, "role_id")}) })
	idGet(s, c, "shift_signups", "The signup roster for a volunteer shift.", "/shifts/%s/signups")
	postT(s, c, "signup_for_shift", "Sign a contact up for a volunteer shift.",
		[]toolOpt{reqStr("id", "Shift UUID"), reqStr("contact_id", "Contact UUID")},
		func(r H) string { return "/shifts/" + pth(str(r, "id")) + "/signup" },
		func(r H) any { return map[string]any{"contact_id": str(r, "contact_id")} })
	postT(s, c, "checkin_signup", "Check a volunteer in for their shift and log hours.",
		[]toolOpt{reqStr("id", "Signup UUID"), reqNum("hours", "Hours to log")},
		func(r H) string { return "/signups/" + pth(str(r, "id")) + "/checkin" },
		func(r H) any { return map[string]any{"hours": r.GetFloat("hours", 0)} })

	// ---- Surveys / petitions ----
	getT(s, c, "list_surveys", "List surveys and petitions.", nil, func(r H) string { return "/surveys" })
	idGet(s, c, "get_survey", "One survey with its questions.", "/surveys/%s")
	idGet(s, c, "survey_responses", "Responses submitted to a survey.", "/surveys/%s/responses")
	idGet(s, c, "survey_stats", "Aggregate stats for a survey.", "/surveys/%s/stats")

	// ---- Automations (rules engine) ----
	getT(s, c, "list_automations", "List automation rules (trigger → conditions → actions).", nil, func(r H) string { return "/automations" })
	idGet(s, c, "get_automation", "One automation with its conditions + actions.", "/automations/%s")
	idGet(s, c, "automation_runs", "Recent run history for an automation.", "/automations/%s/runs")

	// ---- Gated member content ----
	getT(s, c, "list_content", "List gated member content items.",
		[]toolOpt{optStr("section", "Filter by section key"), optStr("status", "draft|published")},
		func(r H) string {
			q := ""
			if s := str(r, "section"); s != "" {
				q = "?section=" + esc(s)
			}
			if st := str(r, "status"); st != "" {
				if q == "" {
					q = "?"
				} else {
					q += "&"
				}
				q += "status=" + esc(st)
			}
			return "/content" + q
		})
	idGet(s, c, "get_content", "One content item.", "/content/%s")

	// ---- Fundraising pages (read) ----
	getT(s, c, "list_donation_pages", "List embeddable donation pages.", nil, func(r H) string { return "/donation-pages" })
	getT(s, c, "list_p2p", "List peer-to-peer fundraising pages.", nil, func(r H) string { return "/p2p" })

	// ---- Staff + admin reads ----
	getT(s, c, "list_users", "List staff users (for assigning cases/tasks).", nil, func(r H) string { return "/users" })
	getT(s, c, "list_custom_fields", "List custom-field definitions.", nil, func(r H) string { return "/custom-fields" })
	getT(s, c, "recent_activities", "Recent activity feed across the CRM.",
		[]toolOpt{optNum("limit", "Max rows (default 20)")},
		func(r H) string { l := num(r, "limit"); if l == 0 { l = 20 }; return "/activities?limit=" + itoa(l) })

	postT(s, c, "resend_receipt", "Re-issue / resend a tax receipt.",
		[]toolOpt{reqStr("id", "Receipt UUID")}, func(r H) string { return "/receipts/" + pth(str(r, "id")) + "/resend" },
		func(r H) any { return map[string]any{} })

	// ---- Refund ----
	postT(s, c, "refund_payment", "Refund a payment (partial or full).",
		[]toolOpt{reqStr("id", "Payment UUID"), reqNum("amount_cents", "Refund amount in cents"), optStr("reason", "Reason")},
		func(r H) string { return "/payments/" + pth(str(r, "id")) + "/refund" },
		func(r H) any { return nonEmpty(map[string]any{"amount_cents": num(r, "amount_cents"), "reason": str(r, "reason")}) })
}
