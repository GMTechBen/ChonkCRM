package main

import "github.com/mark3labs/mcp-go/server"

// registerMemberships exposes membership types + records.
func registerMemberships(s *server.MCPServer, c *client) {
	getT(s, c, "list_membership_types", "List membership tiers/types.", nil, func(r H) string { return "/membership-types" })
	getT(s, c, "membership_counts", "Current member counts by type.", nil, func(r H) string { return "/reports/membership-counts" })
	idGet(s, c, "get_membership", "One membership record with computed status.", "/memberships/%s")

	postT(s, c, "join_membership", "Enroll a contact in a membership type.",
		[]toolOpt{reqStr("contact_id", "Contact UUID"), reqStr("type_id", "Membership type UUID"), optStr("method", "card|cash|check")},
		func(r H) string { return "/memberships" },
		func(r H) any {
			return nonEmpty(map[string]any{"contact_id": str(r, "contact_id"), "type_id": str(r, "type_id"), "method": str(r, "method")})
		})

	patchT(s, c, "update_membership", "Update a membership record: change tier (type_id), status, auto-renew, or dates.",
		[]toolOpt{reqStr("id", "Membership UUID"), optStr("type_id", "New tier/type UUID"), optStr("status_override", "active|grace|expired|cancelled|superseded"),
			optBool("auto_renew", "Auto-renew flag"), optStr("start_date", "ISO date"), optStr("end_date", "ISO date")},
		func(r H) string { return "/memberships/" + pth(str(r, "id")) },
		func(r H) any {
			b := nonEmpty(map[string]any{"type_id": str(r, "type_id"), "status_override": str(r, "status_override"),
				"start_date": str(r, "start_date"), "end_date": str(r, "end_date")})
			if _, ok := r.GetArguments()["auto_renew"]; ok {
				b["auto_renew"] = boolean(r, "auto_renew")
			}
			return b
		})
}

// registerEvents exposes events + registrations.
func registerEvents(s *server.MCPServer, c *client) {
	getT(s, c, "list_events", "List events.", nil, func(r H) string { return "/events" })
	idGet(s, c, "get_event", "One event with prices, capacity, and status.", "/events/%s")
	idGet(s, c, "event_participants", "Registrations for an event.", "/events/%s/participants")

	postT(s, c, "create_event", "Create an event.",
		[]toolOpt{reqStr("slug", "URL slug"), reqStr("title", "Event title"), optStr("event_type", "e.g. trail_day, class, camp"), optNum("capacity", "Capacity (0 = unlimited)")},
		func(r H) string { return "/events" },
		func(r H) any {
			return nonEmpty(map[string]any{"slug": str(r, "slug"), "title": str(r, "title"), "event_type": str(r, "event_type"), "capacity": num(r, "capacity")})
		})
}
