package main

import "github.com/mark3labs/mcp-go/server"

// registerVolunteer exposes volunteer opportunities, catalog, hours, and stats.
func registerVolunteer(s *server.MCPServer, c *client) {
	getT(s, c, "list_opportunities", "List volunteer opportunities.", nil, func(r H) string { return "/opportunities" })
	idGet(s, c, "get_opportunity", "One opportunity with its shifts + signup counts.", "/opportunities/%s")
	getT(s, c, "list_skills", "List volunteer skills.", nil, func(r H) string { return "/skills" })
	getT(s, c, "list_certifications", "List certifications.", nil, func(r H) string { return "/certifications" })
	getT(s, c, "list_volunteer_roles", "List volunteer roles.", nil, func(r H) string { return "/volunteer-roles" })
	getT(s, c, "volunteer_stats", "Org-wide volunteer stats (hours, active volunteers, top skills).", nil,
		func(r H) string { return "/reports/volunteer-stats" })

	postT(s, c, "log_hours", "Log volunteer hours for a contact.",
		[]toolOpt{reqStr("id", "Contact UUID"), reqNum("hours", "Hours (may be fractional cents-free number)"), optStr("note", "What they did")},
		func(r H) string { return "/contacts/" + pth(str(r, "id")) + "/hours" },
		func(r H) any {
			return map[string]any{"hours": r.GetFloat("hours", 0), "note": str(r, "note"), "source": "manual"}
		})

	postT(s, c, "create_opportunity", "Create a volunteer opportunity.",
		[]toolOpt{reqStr("title", "Title"), optStr("type", "trail_day|camp|education|event|other"), optStr("location", "Location"), optNum("needed_count", "Volunteers needed")},
		func(r H) string { return "/opportunities" },
		func(r H) any {
			return nonEmpty(map[string]any{"title": str(r, "title"), "type": str(r, "type"), "location": str(r, "location"), "needed_count": num(r, "needed_count")})
		})
}

// registerComms exposes templates, sends, journeys, and suppression.
func registerComms(s *server.MCPServer, c *client) {
	getT(s, c, "list_templates", "List message templates (email/SMS).", nil, func(r H) string { return "/message-templates" })
	postT(s, c, "send_email", "Send a template email to a contact (honors suppression/preferences).",
		[]toolOpt{reqStr("contact_id", "Contact UUID"), reqStr("template_id", "Template UUID")},
		func(r H) string { return "/contacts/" + pth(str(r, "contact_id")) + "/send-email" },
		func(r H) any { return map[string]any{"template_id": str(r, "template_id")} })

	getT(s, c, "list_journeys", "List automation journeys.", nil, func(r H) string { return "/journeys" })
	idGet(s, c, "get_journey", "One journey with its steps.", "/journeys/%s")
	idGet(s, c, "journey_enrollments", "A journey's enrolled contacts + progress.", "/journeys/%s/enrollments")

	getT(s, c, "email_analytics", "Email engagement analytics (open/click rates, by template).", nil,
		func(r H) string { return "/reports/email-analytics" })
	getT(s, c, "suppression_list", "Contacts suppressed from email (do-not-email, unsub, bounce).", nil,
		func(r H) string { return "/reports/suppression-list" })

	getT(s, c, "contact_preferences", "A contact's communication preferences.",
		[]toolOpt{reqStr("id", "Contact UUID")}, func(r H) string { return "/contacts/" + pth(str(r, "id")) + "/preferences" })
	postT(s, c, "set_preference", "Set a contact's subscription for a topic/channel.",
		[]toolOpt{reqStr("id", "Contact UUID"), reqStr("topic", "all|newsletter|events|fundraising|volunteer"), reqStr("channel", "email|sms"), optBool("subscribed", "Subscribe? default true")},
		func(r H) string { return "/contacts/" + pth(str(r, "id")) + "/preferences" },
		func(r H) any {
			sub := true
			if _, ok := r.GetArguments()["subscribed"]; ok {
				sub = boolean(r, "subscribed")
			}
			return map[string]any{"topic": str(r, "topic"), "channel": str(r, "channel"), "subscribed": sub}
		})
	postT(s, c, "resubscribe_contact", "Reverse email suppression for a contact.",
		[]toolOpt{reqStr("id", "Contact UUID")}, func(r H) string { return "/contacts/" + pth(str(r, "id")) + "/resubscribe" },
		func(r H) any { return map[string]any{} })
}
