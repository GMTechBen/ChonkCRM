package main

import "github.com/mark3labs/mcp-go/server"

// registerCommerce exposes the store: products, fulfillment, promo codes.
func registerCommerce(s *server.MCPServer, c *client) {
	getT(s, c, "list_products", "List store products with variants + inventory.", nil, func(r H) string { return "/products" })
	idGet(s, c, "get_product", "One product with variants + stock.", "/products/%s")

	getT(s, c, "fulfillment_queue", "Orders that still need fulfillment (physical products).",
		[]toolOpt{optBool("include_done", "Include delivered/cancelled")},
		func(r H) string { return "/fulfillments?include_done=" + boolStr(boolean(r, "include_done")) })
	idGet(s, c, "order_fulfillment", "An order's fulfillment + shipments.", "/orders/%s/fulfillment")
	patchT(s, c, "set_fulfillment_status", "Set an order's fulfillment status.",
		[]toolOpt{reqStr("order_id", "Order UUID"), reqStr("status", "pending|shipped|delivered|cancelled")},
		func(r H) string { return "/orders/" + pth(str(r, "order_id")) + "/fulfillment" },
		func(r H) any { return map[string]any{"status": str(r, "status")} })
	postT(s, c, "add_shipment", "Record a shipment (carrier + tracking) and mark the order shipped.",
		[]toolOpt{reqStr("order_id", "Order UUID"), optStr("carrier", "USPS, UPS…"), optStr("tracking", "Tracking number")},
		func(r H) string { return "/orders/" + pth(str(r, "order_id")) + "/shipments" },
		func(r H) any { return nonEmpty(map[string]any{"carrier": str(r, "carrier"), "tracking": str(r, "tracking")}) })

	getT(s, c, "list_promo_codes", "List store promo codes.", nil, func(r H) string { return "/promo-codes" })
	postT(s, c, "create_promo_code", "Create a promo code. discount_type is percent|amount.",
		[]toolOpt{reqStr("code", "Code, e.g. TRAIL20"), reqStr("discount_type", "percent|amount"), reqNum("discount_value", "Percent (0-100) or cents"), optNum("max_uses", "0 = unlimited")},
		func(r H) string { return "/promo-codes" },
		func(r H) any {
			return nonEmpty(map[string]any{"code": str(r, "code"), "discount_type": str(r, "discount_type"),
				"discount_value": num(r, "discount_value"), "max_uses": num(r, "max_uses"), "is_active": true})
		})
}
