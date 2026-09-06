package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
)

func registerFundraising(api huma.API, d Deps) {
	// ---- Funds ----
	huma.Register(api, huma.Operation{
		OperationID: "create-fund", Method: http.MethodPost, Path: "/funds",
		Summary: "Create a fund", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Name         string  `json:"name"`
			Code         *string `json:"code,omitempty"`
			GLCode       *string `json:"gl_code,omitempty"`
			ChapterID    *string `json:"chapter_id,omitempty"`
			IsDeductible *bool   `json:"is_deductible,omitempty"`
		}
	}) (*struct{ Body fundraising.Fund }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		ded := in.Body.IsDeductible == nil || *in.Body.IsDeductible
		f, err := d.Fundraising.CreateFund(ctx, in.Body.Name, in.Body.Code, in.Body.GLCode, in.Body.ChapterID, ded)
		if err != nil {
			return nil, err
		}
		return &struct{ Body fundraising.Fund }{Body: *f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-funds", Method: http.MethodGet, Path: "/funds",
		Summary: "List funds", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []fundraising.Fund }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		f, err := d.Fundraising.ListFunds(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.Fund }{Body: f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-fund", Method: http.MethodPatch, Path: "/funds/{id}",
		Summary: "Update a fund", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Name         string  `json:"name"`
			Code         *string `json:"code,omitempty"`
			GLCode       *string `json:"gl_code,omitempty"`
			ChapterID    *string `json:"chapter_id,omitempty"`
			IsDeductible *bool   `json:"is_deductible,omitempty"`
			IsActive     *bool   `json:"is_active,omitempty"`
		}
	}) (*struct{ Body fundraising.Fund }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		ded := in.Body.IsDeductible == nil || *in.Body.IsDeductible
		active := in.Body.IsActive == nil || *in.Body.IsActive
		f, err := d.Fundraising.UpdateFund(ctx, in.ID, in.Body.Name, in.Body.Code, in.Body.GLCode, in.Body.ChapterID, ded, active)
		if err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "funds", f.ID, nil)
		return &struct{ Body fundraising.Fund }{Body: *f}, nil
	})

	// ---- Campaigns ----
	huma.Register(api, huma.Operation{
		OperationID: "create-campaign", Method: http.MethodPost, Path: "/campaigns",
		Summary: "Create a campaign", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Name      string  `json:"name"`
			GoalCents int64   `json:"goal_cents,omitempty"`
			ChapterID *string `json:"chapter_id,omitempty"`
		}
	}) (*struct{ Body fundraising.Campaign }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		c, err := d.Fundraising.CreateCampaign(ctx, in.Body.Name, in.Body.GoalCents, in.Body.ChapterID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body fundraising.Campaign }{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-campaigns", Method: http.MethodGet, Path: "/campaigns",
		Summary: "List campaigns (with raised totals)", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []fundraising.Campaign }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		c, err := d.Fundraising.ListCampaigns(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.Campaign }{Body: c}, nil
	})

	// ---- Donations / Orders ----
	huma.Register(api, huma.Operation{
		OperationID: "record-donation", Method: http.MethodPost, Path: "/donations",
		Summary: "Record a donation (offline or card)", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body fundraising.DonationInput }) (*struct{ Body fundraising.Order }, error) {
		p, err := requirePermission(ctx, "donations.write")
		if err != nil {
			return nil, err
		}
		o, err := d.Fundraising.RecordDonation(ctx, in.Body, p.SubjectID)
		if err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "orders", o.ID, nil)
		if d.Bus != nil && o.Status == "completed" {
			d.Bus.Publish(ctx, "donation.completed", map[string]any{
				"contact_id": o.ContactID, "order_id": o.ID, "amount_cents": o.TotalCents,
			})
		}
		return &struct{ Body fundraising.Order }{Body: *o}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-order", Method: http.MethodGet, Path: "/orders/{id}",
		Summary: "Get an order", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body fundraising.Order }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		o, err := d.Fundraising.GetOrder(ctx, in.ID)
		if err != nil {
			return nil, fundErr(err)
		}
		return &struct{ Body fundraising.Order }{Body: *o}, nil
	})

	// ---- Receipts ----
	huma.Register(api, huma.Operation{
		OperationID: "contact-receipts", Method: http.MethodGet, Path: "/contacts/{id}/receipts",
		Summary: "A contact's tax receipts", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []fundraising.Receipt }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		r, err := d.Fundraising.ReceiptsForContact(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.Receipt }{Body: r}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "order-receipt", Method: http.MethodGet, Path: "/orders/{id}/receipt",
		Summary: "An order's tax receipt", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body *fundraising.Receipt }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		r, err := d.Fundraising.OrderReceipt(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body *fundraising.Receipt }{Body: r}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "resend-receipt", Method: http.MethodPost, Path: "/receipts/{id}/resend",
		Summary: "Re-issue/resend a receipt", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body fundraising.Receipt }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		r, err := d.Fundraising.ResendReceipt(ctx, in.ID)
		if err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "resend", "receipts", r.ID, nil)
		return &struct{ Body fundraising.Receipt }{Body: *r}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "issue-annual-receipt", Method: http.MethodPost, Path: "/contacts/{id}/annual-receipt",
		Summary: "Issue a year-end tax statement", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Year int    `query:"year"`
	}) (*struct{ Body fundraising.Receipt }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		r, err := d.Fundraising.IssueAnnualReceipt(ctx, in.ID, in.Year)
		if err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "receipts", r.ID, nil)
		return &struct{ Body fundraising.Receipt }{Body: *r}, nil
	})

	// ---- Soft credits ----
	huma.Register(api, huma.Operation{
		OperationID: "add-soft-credit", Method: http.MethodPost, Path: "/orders/{id}/soft-credits",
		Summary: "Add a soft credit to an order", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			ContactID   string `json:"contact_id" format:"uuid"`
			AmountCents int64  `json:"amount_cents"`
			Type        string `json:"type,omitempty"`
		}
	}) (*struct{ Body fundraising.SoftCredit }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		sc, err := d.Fundraising.AddSoftCreditToOrder(ctx, in.ID, in.Body.ContactID, in.Body.AmountCents, in.Body.Type)
		if err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "soft_credits", sc.ID, nil)
		return &struct{ Body fundraising.SoftCredit }{Body: *sc}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-soft-credit", Method: http.MethodDelete, Path: "/soft-credits/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Remove a soft credit", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		if err := d.Fundraising.DeleteSoftCredit(ctx, in.ID); err != nil {
			return nil, fundErr(err)
		}
		return nil, nil
	})

	// ---- Matching gifts ----
	huma.Register(api, huma.Operation{
		OperationID: "add-matching-gift", Method: http.MethodPost, Path: "/orders/{id}/matching-gifts",
		Summary: "Record an employer matching gift on an order", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			EmployerContactID *string `json:"employer_contact_id,omitempty"`
			AmountCents       int64   `json:"amount_cents"`
		}
	}) (*struct{ Body fundraising.MatchingGift }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		mg, err := d.Fundraising.AddMatchingGiftToOrder(ctx, in.ID, in.Body.EmployerContactID, in.Body.AmountCents)
		if err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "matching_gifts", mg.ID, nil)
		return &struct{ Body fundraising.MatchingGift }{Body: *mg}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-matching-gift", Method: http.MethodPatch, Path: "/matching-gifts/{id}",
		Summary: "Update a matching gift (status/amount)", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Status      string `json:"status,omitempty" enum:"pending,requested,received,declined"`
			AmountCents *int64 `json:"amount_cents,omitempty"`
		}
	}) (*struct{ Body fundraising.MatchingGift }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		mg, err := d.Fundraising.UpdateMatchingGift(ctx, in.ID, in.Body.Status, in.Body.AmountCents)
		if err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "matching_gifts", mg.ID, nil)
		if d.Bus != nil && in.Body.Status != "" {
			d.Bus.Publish(ctx, "matching_gift."+in.Body.Status, map[string]any{
				"matching_gift_id": mg.ID, "amount_cents": mg.AmountCents, "employer_name": mg.EmployerName,
			})
		}
		return &struct{ Body fundraising.MatchingGift }{Body: *mg}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-matching-gift", Method: http.MethodDelete, Path: "/matching-gifts/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Remove a matching gift", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		if err := d.Fundraising.DeleteMatchingGift(ctx, in.ID); err != nil {
			return nil, fundErr(err)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-matching-gifts", Method: http.MethodGet, Path: "/matching-gifts",
		Summary: "Matching-gift tracker across all gifts", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Status string `query:"status" enum:"all,pending,requested,received,declined" default:"all"`
	}) (*struct{ Body []fundraising.MatchingGift }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		mg, err := d.Fundraising.ListMatchingGifts(ctx, in.Status)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.MatchingGift }{Body: mg}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-orders", Method: http.MethodGet, Path: "/orders",
		Summary: "Recent gifts/orders across all contacts", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Limit int `query:"limit" default:"100"`
	}) (*struct{ Body []fundraising.OrderRow }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		rows, err := d.Fundraising.RecentOrders(ctx, in.Limit)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.OrderRow }{Body: rows}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-campaign", Method: http.MethodPatch, Path: "/campaigns/{id}",
		Summary: "Update a campaign", Tags: []string{"fundraising"}, DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Name        string `json:"name"`
			Description string `json:"description,omitempty"`
			GoalCents   int64  `json:"goal_cents,omitempty"`
			Status      string `json:"status,omitempty" enum:"active,completed,cancelled,draft"`
			StartDate   string `json:"start_date,omitempty"`
			EndDate     string `json:"end_date,omitempty"`
		}
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		var desc *string
		if in.Body.Description != "" {
			desc = &in.Body.Description
		}
		var start, end *time.Time
		if t, err := time.Parse("2006-01-02", in.Body.StartDate); err == nil {
			start = &t
		}
		if t, err := time.Parse("2006-01-02", in.Body.EndDate); err == nil {
			end = &t
		}
		if err := d.Fundraising.UpdateCampaign(ctx, in.ID, in.Body.Name, desc, in.Body.GoalCents, in.Body.Status, start, end); err != nil {
			return nil, fundErr(err)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-campaign", Method: http.MethodGet, Path: "/campaigns/{id}",
		Summary: "Get a campaign with progress + top donors", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body fundraising.CampaignDetail }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		c, err := d.Fundraising.GetCampaign(ctx, in.ID)
		if err != nil {
			return nil, fundErr(err)
		}
		return &struct{ Body fundraising.CampaignDetail }{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "contact-giving", Method: http.MethodGet, Path: "/contacts/{id}/giving",
		Summary: "Contact giving history", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []fundraising.Order }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		o, err := d.Fundraising.GivingHistory(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.Order }{Body: o}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "refund-payment", Method: http.MethodPost, Path: "/payments/{id}/refund",
		Summary: "Refund a payment", Tags: []string{"fundraising"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			AmountCents int64  `json:"amount_cents,omitempty"`
			Reason      string `json:"reason,omitempty"`
		}
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		if err := d.Fundraising.RefundPayment(ctx, in.ID, in.Body.AmountCents, in.Body.Reason); err != nil {
			return nil, fundErr(err)
		}
		_ = Audit(ctx, d.DB, "refund", "payments", in.ID, nil)
		return nil, nil
	})

	// ---- Recurring ----
	huma.Register(api, huma.Operation{
		OperationID: "create-recurring", Method: http.MethodPost, Path: "/recurring",
		Summary: "Create a recurring plan", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body fundraising.RecurringInput }) (*struct{ Body fundraising.RecurringPlan }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		p, err := d.Fundraising.CreateRecurringPlan(ctx, in.Body)
		if err != nil {
			return nil, fundErr(err)
		}
		if d.Bus != nil {
			d.Bus.Publish(ctx, "recurring.started", map[string]any{"contact_id": p.ContactID, "amount_cents": p.AmountCents})
		}
		return &struct{ Body fundraising.RecurringPlan }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-recurring", Method: http.MethodGet, Path: "/recurring",
		Summary: "List recurring plans (sustainer roster)", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Status string `query:"status" enum:"all,active,paused,cancelled,failed,completed" default:"all"`
	}) (*struct{ Body []fundraising.RecurringPlanRow }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		p, err := d.Fundraising.ListAllRecurring(ctx, in.Status)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.RecurringPlanRow }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-recurring", Method: http.MethodPatch, Path: "/recurring/{id}",
		Summary: "Update a recurring plan (pause/resume/cancel/change amount)", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body fundraising.RecurringUpdateInput
	}) (*struct{ Body fundraising.RecurringPlan }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		p, err := d.Fundraising.UpdateRecurringPlan(ctx, in.ID, in.Body)
		if err != nil {
			return nil, fundErr(err)
		}
		if d.Bus != nil && in.Body.Status != nil {
			d.Bus.Publish(ctx, "recurring."+*in.Body.Status, map[string]any{"contact_id": p.ContactID, "plan_id": p.ID})
		}
		_ = Audit(ctx, d.DB, "update", "recurring_plans", p.ID, nil)
		return &struct{ Body fundraising.RecurringPlan }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "contact-recurring", Method: http.MethodGet, Path: "/contacts/{id}/recurring",
		Summary: "Contact recurring plans", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []fundraising.RecurringPlan }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		p, err := d.Fundraising.ListRecurring(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.RecurringPlan }{Body: p}, nil
	})

	// Manual trigger for the recurring-billing run (also runs on a schedule in the worker).
	huma.Register(api, huma.Operation{
		OperationID: "run-recurring-due", Method: http.MethodPost, Path: "/recurring/run-due",
		Summary: "Process due recurring plans now", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct {
		Body struct {
			Processed int `json:"processed"`
		}
	}, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		n, err := d.Fundraising.ChargeDueRecurring(ctx, time.Now(), 500)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Processed int `json:"processed"`
			}
		}{}
		out.Body.Processed = n
		return out, nil
	})

	// ---- Reports ----
	huma.Register(api, huma.Operation{
		OperationID: "giving-summary", Method: http.MethodGet, Path: "/reports/giving-summary",
		Summary: "Giving summary by fund and campaign", Tags: []string{"reports"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		From string `query:"from" doc:"ISO date (inclusive), default 1 year ago"`
		To   string `query:"to" doc:"ISO date (exclusive), default tomorrow"`
	}) (*struct{ Body fundraising.Summary }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		from := parseDate(in.From, time.Now().AddDate(-1, 0, 0))
		to := parseDate(in.To, time.Now().AddDate(0, 0, 1))
		sum, err := d.Fundraising.Summary(ctx, from, to)
		if err != nil {
			return nil, err
		}
		return &struct{ Body fundraising.Summary }{Body: *sum}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-retention", Method: http.MethodGet, Path: "/reports/retention",
		Summary: "Donor retention + LYBUNT/SYBUNT", Tags: []string{"reports"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body fundraising.Retention }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		r, err := d.Fundraising.Retention(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body fundraising.Retention }{Body: *r}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-dashboard", Method: http.MethodGet, Path: "/reports/dashboard",
		Summary: "Command-center KPI rollup", Tags: []string{"reports"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Days int `query:"days" default:"30" doc:"Window in days for range-based KPIs; 0 = all time"`
	}) (*struct{ Body fundraising.DashboardStats }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		st, err := d.Fundraising.Dashboard(ctx, in.Days)
		if err != nil {
			return nil, err
		}
		return &struct{ Body fundraising.DashboardStats }{Body: *st}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reports-giving-trend", Method: http.MethodGet, Path: "/reports/giving-trend",
		Summary: "Monthly giving totals for the trend chart", Tags: []string{"reports"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Months int `query:"months" default:"12"`
	}) (*struct{ Body []fundraising.TrendPoint }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		pts, err := d.Fundraising.GivingTrend(ctx, in.Months)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.TrendPoint }{Body: pts}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "recent-activities", Method: http.MethodGet, Path: "/activities",
		Summary: "Recent activity across all contacts (dashboard feed)", Tags: []string{"reports"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Limit int `query:"limit" default:"20"`
	}) (*struct{ Body []crmcore.RecentActivity }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		acts, err := d.Core.RecentActivities(ctx, in.Limit)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []crmcore.RecentActivity }{Body: acts}, nil
	})
}

func parseDate(s string, def time.Time) time.Time {
	if s == "" {
		return def
	}
	if t, err := time.Parse("2006-01-02", s); err == nil {
		return t
	}
	return def
}

func fundErr(err error) error {
	var ve *fundraising.ValidationError
	switch {
	case errors.Is(err, fundraising.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}
