package main

import "github.com/mark3labs/mcp-go/server"

// registerAI exposes the AI/RAG entrypoints. These 503 when no LLM is configured
// (donor_score, which is rule-based, lives in registerContacts and always works).
func registerAI(s *server.MCPServer, c *client) {
	postT(s, c, "ask_crm", "Ask a natural-language question about the CRM. Returns a grounded, retrieval-augmented answer with its source contacts.",
		[]toolOpt{reqStr("question", "The natural-language question")},
		func(r H) string { return "/ai/ask" },
		func(r H) any { return map[string]any{"question": str(r, "question")} })

	getT(s, c, "semantic_search", "Find contacts by meaning (semantic/vector search), not just keywords. Good for fuzzy intents like 'lapsed monthly donors who volunteer'.",
		[]toolOpt{reqStr("q", "Natural-language search intent"), optNum("limit", "Max results (default 10)")},
		func(r H) string {
			l := num(r, "limit")
			if l == 0 {
				l = 10
			}
			return "/ai/search?limit=" + itoa(l) + "&q=" + esc(str(r, "q"))
		})
}
