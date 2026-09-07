package commerce

import "testing"

func TestComputeDiscountCents(t *testing.T) {
	cases := []struct {
		name     string
		typ      string
		value    int64
		subtotal int64
		want     int64
	}{
		{"percent 10% of $50", "percent", 10, 5000, 500},
		{"percent 100% caps at subtotal", "percent", 100, 5000, 5000},
		{"percent over 100 caps at subtotal", "percent", 150, 5000, 5000},
		{"amount $5 off $50", "amount", 500, 5000, 500},
		{"amount larger than subtotal caps", "amount", 9999, 5000, 5000},
		{"zero subtotal → zero", "percent", 10, 0, 0},
		{"zero value → zero", "amount", 0, 5000, 0},
		{"negative value → zero", "amount", -100, 5000, 0},
		{"percent rounds down (integer div)", "percent", 33, 100, 33}, // 100*33/100 = 33
		{"percent tiny", "percent", 1, 199, 1},                        // 199*1/100 = 1 (floor)
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := computeDiscountCents(c.typ, c.value, c.subtotal); got != c.want {
				t.Errorf("computeDiscountCents(%q,%d,%d)=%d, want %d", c.typ, c.value, c.subtotal, got, c.want)
			}
		})
	}
}

// TestCapGiftCredit guards the promo + gift-card over-redeem bug: a gift card can
// never redeem more than the post-discount order total.
func TestCapGiftCredit(t *testing.T) {
	cases := []struct {
		name                             string
		subtotal, discount, cardBalance int64
		want                             int64
	}{
		{"no promo, card covers all", 5000, 0, 9999, 5000},
		{"no promo, card partial", 5000, 0, 2000, 2000},
		{"promo reduces total, card capped to net", 5000, 1000, 9999, 4000},
		{"promo + big card: never exceed net total", 5000, 4000, 9999, 1000},
		{"promo covers everything → zero credit", 5000, 5000, 9999, 0},
		{"discount larger than subtotal → zero credit", 5000, 6000, 9999, 0},
		{"card smaller than net wins", 5000, 1000, 500, 500},
		{"zero balance → zero", 5000, 0, 0, 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := CapGiftCredit(c.subtotal, c.discount, c.cardBalance)
			if got != c.want {
				t.Errorf("CapGiftCredit(%d,%d,%d)=%d, want %d", c.subtotal, c.discount, c.cardBalance, got, c.want)
			}
			// Invariant: credit never exceeds the net order total.
			net := c.subtotal - c.discount
			if net < 0 {
				net = 0
			}
			if got > net {
				t.Errorf("credit %d exceeds net total %d (over-redeem!)", got, net)
			}
		})
	}
}
