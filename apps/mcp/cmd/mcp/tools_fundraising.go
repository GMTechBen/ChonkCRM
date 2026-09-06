package main

import "github.com/mark3labs/mcp-go/server"

// registerFundraising exposes gifts, funds/campaigns, recurring plans, soft
// credits, matching gifts, and receipts.
func registerFundraising(s *server.MCPServer, c *client) {
	getT(s, c, "giving_summary", "Giving totals by fund and campaign (last 12 months).", nil,
		func(r H) string { return "/reports/giving-summary" })
	getT(s, c, "giving_trend", "Monthly giving trend.",
		[]toolOpt{optNum("months", "How many months (default 12)")},
		func(r H) string { m := num(r, "months"); if m == 0 { m = 12 }; return "/reports/giving-trend?months=" + itoa(m) })
	getT(s, c, "dashboard_stats", "Headline KPIs (raised, donors, members, recurring).",
		[]toolOpt{optNum("days", "Window in days (default 30)")},
		func(r H) string { d := num(r, "days"); if d == 0 { d = 30 }; return "/reports/dashboard?days=" + itoa(d) })
	getT(s, c, "donor_retention", "Donor retention / LYBUNT-SYBUNT cohorts.", nil, func(r H) string { return "/reports/retention" })

	postT(s, c, "record_donation", "Record a donation for a contact. amount_cents is integer cents.",
		[]toolOpt{reqStr("contact_id", "Contact UUID"), reqNum("amount_cents", "Amount in cents"),
			optStr("method", "cash|check|card (default cash)"), optStr("fund_id", "Fund UUID"), optStr("campaign_id", "Campaign UUID")},
		func(r H) string { return "/donations" },
		func(r H) any {
			m := str(r, "method")
			if m == "" {
				m = "cash"
			}
			return nonEmpty(map[string]any{"contact_id": str(r, "contact_id"), "amount_cents": num(r, "amount_cents"),
				"method": m, "fund_id": str(r, "fund_id"), "campaign_id": str(r, "campaign_id")})
		})

	getT(s, c, "list_orders", "Recent gifts/orders across all contacts.",
		[]toolOpt{optNum("limit", "Max rows (default 100)")},
		func(r H) string { l := num(r, "limit"); if l == 0 { l = 100 }; return "/orders?limit=" + itoa(l) })
	idGet(s, c, "get_order", "One order with line items, payments, soft credits, matching gifts.", "/orders/%s")
	idGet(s, c, "order_receipt", "The tax receipt for an order.", "/orders/%s/receipt")

	getT(s, c, "list_funds", "List funds.", nil, func(r H) string { return "/funds" })
	getT(s, c, "list_campaigns", "List campaigns.", nil, func(r H) string { return "/campaigns" })
	postT(s, c, "create_campaign", "Create a fundraising campaign.",
		[]toolOpt{reqStr("name", "Campaign name"), optNum("goal_cents", "Goal in cents")},
		func(r H) string { return "/campaigns" },
		func(r H) any { return nonEmpty(map[string]any{"name": str(r, "name"), "goal_cents": num(r, "goal_cents")}) })

	// Recurring / sustainers
	getT(s, c, "list_recurring", "List recurring gift plans (sustainer roster).",
		[]toolOpt{optStr("status", "all|active|paused|cancelled|failed|completed")},
		func(r H) string { st := str(r, "status"); if st == "" { st = "all" }; return "/recurring?status=" + esc(st) })
	patchT(s, c, "update_recurring", "Change a recurring plan: pause/resume/cancel or change amount.",
		[]toolOpt{reqStr("id", "Plan UUID"), optStr("status", "active|paused|cancelled"), optNum("amount_cents", "New amount in cents")},
		func(r H) string { return "/recurring/" + pth(str(r, "id")) },
		func(r H) any { return nonEmpty(map[string]any{"status": str(r, "status"), "amount_cents": num(r, "amount_cents")}) })

	// Soft credits + matching gifts
	postT(s, c, "add_soft_credit", "Soft-credit a secondary contact for an order's gift.",
		[]toolOpt{reqStr("order_id", "Order UUID"), reqStr("contact_id", "Contact to credit"), reqNum("amount_cents", "Amount in cents"), optStr("type", "solicited|household|honor")},
		func(r H) string { return "/orders/" + pth(str(r, "order_id")) + "/soft-credits" },
		func(r H) any { return nonEmpty(map[string]any{"contact_id": str(r, "contact_id"), "amount_cents": num(r, "amount_cents"), "type": str(r, "type")}) })

	getT(s, c, "list_matching_gifts", "Matching-gift tracker across all gifts.",
		[]toolOpt{optStr("status", "all|pending|requested|received|declined")},
		func(r H) string { st := str(r, "status"); if st == "" { st = "all" }; return "/matching-gifts?status=" + esc(st) })
	postT(s, c, "add_matching_gift", "Record an employer matching gift on an order.",
		[]toolOpt{reqStr("order_id", "Order UUID"), reqNum("amount_cents", "Match amount in cents"), optStr("employer_contact_id", "Employer org contact UUID")},
		func(r H) string { return "/orders/" + pth(str(r, "order_id")) + "/matching-gifts" },
		func(r H) any { return nonEmpty(map[string]any{"amount_cents": num(r, "amount_cents"), "employer_contact_id": str(r, "employer_contact_id")}) })
	patchT(s, c, "update_matching_gift", "Advance a matching gift's status (requested/received/declined).",
		[]toolOpt{reqStr("id", "Matching gift UUID"), reqStr("status", "pending|requested|received|declined")},
		func(r H) string { return "/matching-gifts/" + pth(str(r, "id")) },
		func(r H) any { return map[string]any{"status": str(r, "status")} })

	postT(s, c, "issue_annual_receipt", "Issue a year-end tax statement for a contact.",
		[]toolOpt{reqStr("id", "Contact UUID"), reqNum("year", "Calendar year, e.g. 2025")},
		func(r H) string { return "/contacts/" + pth(str(r, "id")) + "/annual-receipt?year=" + itoa(num(r, "year")) },
		func(r H) any { return map[string]any{} })

	// Pledges
	getT(s, c, "list_pledges", "List pledges.", nil, func(r H) string { return "/pledges" })
	idGet(s, c, "get_pledge", "One pledge with its installment schedule.", "/pledges/%s")
}
