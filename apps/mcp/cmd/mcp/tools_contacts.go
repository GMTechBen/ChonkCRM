package main

import "github.com/mark3labs/mcp-go/server"

// registerContacts exposes contact CRUD, sub-collections, and taxonomy reads.
func registerContacts(s *server.MCPServer, c *client) {
	getT(s, c, "search_contacts", "Search CRM contacts by name or email. Returns matches with ids.",
		[]toolOpt{reqStr("q", "Search query (name or email)"), optNum("limit", "Max results (default 20)")},
		func(r H) string {
			lim := num(r, "limit")
			if lim == 0 {
				lim = 20
			}
			return "/contacts?q=" + esc(str(r, "q")) + "&limit=" + itoa(lim)
		})

	getT(s, c, "get_contact", "Fetch a single contact (emails, phones, addresses, custom fields, tags) by id.",
		[]toolOpt{reqStr("id", "Contact UUID")}, func(r H) string { return "/contacts/" + pth(str(r, "id")) })

	postT(s, c, "create_contact", "Create a contact. kind is person|organization|household.",
		[]toolOpt{optStr("kind", "person|organization|household (default person)"), optStr("first_name", "First name (person)"),
			optStr("last_name", "Last name (person)"), optStr("org_name", "Name (organization/household)"),
			optStr("lifecycle_stage", "e.g. prospect, donor, member"), optStr("email", "Primary email")},
		func(r H) string { return "/contacts" },
		func(r H) any {
			kind := str(r, "kind")
			if kind == "" {
				kind = "person"
			}
			b := map[string]any{"kind": kind, "lifecycle_stage": str(r, "lifecycle_stage")}
			if kind == "person" {
				b["first_name"], b["last_name"] = str(r, "first_name"), str(r, "last_name")
				b["display_name"] = trim(str(r, "first_name") + " " + str(r, "last_name"))
			} else {
				b["org_name"], b["display_name"] = str(r, "org_name"), str(r, "org_name")
			}
			if e := str(r, "email"); e != "" {
				b["emails"] = []map[string]any{{"address": e, "is_primary": true}}
			}
			return nonEmpty(b)
		})

	patchT(s, c, "update_contact", "Update a contact's core fields (only the ones you pass).",
		[]toolOpt{reqStr("id", "Contact UUID"), optStr("first_name", ""), optStr("last_name", ""), optStr("org_name", ""),
			optStr("lifecycle_stage", ""), optStr("source", ""), optStr("primary_chapter_id", "Chapter UUID"),
			optStr("preferred_channel", "email|phone|sms|mail")},
		func(r H) string { return "/contacts/" + pth(str(r, "id")) },
		func(r H) any {
			return nonEmpty(map[string]any{
				"first_name": str(r, "first_name"), "last_name": str(r, "last_name"), "org_name": str(r, "org_name"),
				"lifecycle_stage": str(r, "lifecycle_stage"), "source": str(r, "source"),
				"primary_chapter_id": str(r, "primary_chapter_id"), "preferred_channel": str(r, "preferred_channel"),
			})
		})

	idGet(s, c, "contact_activities", "A contact's activity timeline.", "/contacts/%s/activities")
	idGet(s, c, "contact_giving", "A contact's giving history (orders).", "/contacts/%s/giving")
	idGet(s, c, "contact_memberships", "A contact's memberships.", "/contacts/%s/memberships")
	idGet(s, c, "contact_recurring", "A contact's recurring gift plans.", "/contacts/%s/recurring")
	idGet(s, c, "contact_tasks", "Tasks attached to a contact.", "/contacts/%s/tasks")
	idGet(s, c, "contact_cases", "Support cases for a contact.", "/contacts/%s/cases")
	idGet(s, c, "contact_relationships", "A contact's relationships.", "/contacts/%s/relationships")
	idGet(s, c, "contact_receipts", "A contact's tax receipts.", "/contacts/%s/receipts")
	idGet(s, c, "contact_volunteer", "A contact's volunteer summary (skills, certs, hours).", "/contacts/%s/volunteer")
	idGet(s, c, "contact_insights", "AI-generated insights for a contact.", "/contacts/%s/insights")
	idGet(s, c, "donor_score", "A contact's donor RFM score (0-100 + tier). Works without an AI endpoint.", "/contacts/%s/donor-score")

	postT(s, c, "add_note", "Add a note to a contact.",
		[]toolOpt{reqStr("id", "Contact UUID"), reqStr("body", "Note text"), optStr("subject", "Optional subject")},
		func(r H) string { return "/contacts/" + pth(str(r, "id")) + "/notes" },
		func(r H) any { return map[string]any{"subject": str(r, "subject"), "body": str(r, "body")} })

	postT(s, c, "add_relationship", "Relate a contact to another. type_id from list_relationship_types.",
		[]toolOpt{reqStr("id", "This contact UUID"), reqStr("other_contact_id", "Related contact UUID"), reqStr("type_id", "Relationship type UUID"), optStr("description", "Optional note")},
		func(r H) string { return "/contacts/" + pth(str(r, "id")) + "/relationships" },
		func(r H) any {
			return map[string]any{"other_contact_id": str(r, "other_contact_id"), "type_id": str(r, "type_id"), "description": str(r, "description")}
		})

	getT(s, c, "list_tags", "List all contact tags.", nil, func(r H) string { return "/tags" })
	getT(s, c, "list_relationship_types", "List relationship types (for add_relationship).", nil, func(r H) string { return "/relationship-types" })
	getT(s, c, "find_duplicates", "Find likely duplicate contacts.", nil, func(r H) string { return "/contacts/duplicates" })
}
