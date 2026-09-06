package main

import "github.com/mark3labs/mcp-go/server"

// registerOps exposes cases, tasks, grants, lists/segments, chapters, and pipeline.
func registerOps(s *server.MCPServer, c *client) {
	// Cases
	getT(s, c, "list_cases", "List support cases.",
		[]toolOpt{optStr("status", "open|resolved|closed")},
		func(r H) string { st := str(r, "status"); if st != "" { return "/cases?status=" + esc(st) }; return "/cases" })
	idGet(s, c, "get_case", "One case with full detail.", "/cases/%s")
	getT(s, c, "case_types", "List case types.", nil, func(r H) string { return "/case-types" })
	postT(s, c, "create_case", "Open a support case for a contact.",
		[]toolOpt{reqStr("contact_id", "Contact UUID"), reqStr("subject", "Case subject"), optStr("priority", "low|normal|high"), optStr("case_type_id", "Case type UUID"), optStr("details", "Description")},
		func(r H) string { return "/cases" },
		func(r H) any {
			return nonEmpty(map[string]any{"contact_id": str(r, "contact_id"), "subject": str(r, "subject"),
				"priority": str(r, "priority"), "case_type_id": str(r, "case_type_id"), "details": str(r, "details")})
		})
	patchT(s, c, "update_case", "Update a case: status, priority, assignee, details.",
		[]toolOpt{reqStr("id", "Case UUID"), optStr("subject", ""), optStr("status", "open|resolved|closed"), optStr("priority", "low|normal|high"), optStr("assignee_id", "Staff user UUID"), optStr("details", "")},
		func(r H) string { return "/cases/" + pth(str(r, "id")) },
		func(r H) any {
			return nonEmpty(map[string]any{"subject": str(r, "subject"), "status": str(r, "status"),
				"priority": str(r, "priority"), "assignee_id": str(r, "assignee_id"), "details": str(r, "details")})
		})

	// Tasks
	getT(s, c, "list_tasks", "List tasks.", []toolOpt{optBool("mine", "Only my tasks")},
		func(r H) string { if boolean(r, "mine") { return "/tasks?mine=true" }; return "/tasks" })
	postT(s, c, "create_task", "Create a task, optionally attached to a contact.",
		[]toolOpt{reqStr("title", "Task title"), optStr("contact_id", "Contact UUID"), optStr("priority", "low|normal|high"), optStr("due_date", "ISO date")},
		func(r H) string { return "/tasks" },
		func(r H) any {
			return nonEmpty(map[string]any{"title": str(r, "title"), "contact_id": str(r, "contact_id"), "priority": str(r, "priority"), "due_date": str(r, "due_date")})
		})
	patchT(s, c, "complete_task", "Mark a task done.",
		[]toolOpt{reqStr("id", "Task UUID")}, func(r H) string { return "/tasks/" + pth(str(r, "id")) },
		func(r H) any { return map[string]any{"status": "done"} })

	// Grants
	getT(s, c, "list_grants", "List grants (pipeline).", nil, func(r H) string { return "/grants" })
	idGet(s, c, "get_grant", "One grant with amounts + dates.", "/grants/%s")
	getT(s, c, "grant_stats", "Grant pipeline rollup.", nil, func(r H) string { return "/reports/grant-stats" })

	// Lists / segments
	getT(s, c, "list_lists", "List static lists + smart segments (with counts).", nil, func(r H) string { return "/lists" })
	getT(s, c, "list_members", "Members of a list.",
		[]toolOpt{reqStr("id", "List UUID")}, func(r H) string { return "/lists/" + pth(str(r, "id")) + "/members" })

	// Chapters
	getT(s, c, "chapter_stats", "Per-chapter rollups (members, giving, volunteers).", nil, func(r H) string { return "/reports/chapters" })
	idGet(s, c, "chapter_detail", "One chapter with recent gifts, events, volunteers, members.", "/reports/chapters/%s")

	// Pipeline (major-gift opportunities)
	getT(s, c, "pipeline_board", "Major-gift pipeline board (opportunities by stage).", nil, func(r H) string { return "/pipeline/board" })
	getT(s, c, "pipeline_summary", "Pipeline value + weighted forecast by stage.", nil, func(r H) string { return "/reports/pipeline-summary" })
}
