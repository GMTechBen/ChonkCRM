package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/domain/volunteer"
)

func registerVolunteer(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "volunteer-stats", Method: http.MethodGet, Path: "/reports/volunteer-stats",
		Summary: "Volunteer program metrics", Tags: []string{"reports"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body volunteer.Stats }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			st, err := d.Volunteer.Stats(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body volunteer.Stats }{Body: *st}, nil
		})

	// ---- Skills ----
	huma.Register(api, huma.Operation{OperationID: "create-skill", Method: http.MethodPost, Path: "/skills",
		Summary: "Create a skill", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name     string `json:"name"`
				Category string `json:"category,omitempty"`
			}
		}) (*struct{ Body volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.CreateSkill(ctx, in.Body.Name, in.Body.Category)
			if err != nil {
				return nil, err
			}
			return &struct{ Body volunteer.Named }{Body: *n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-skills", Method: http.MethodGet, Path: "/skills",
		Summary: "List skills", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.ListSkills(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []volunteer.Named }{Body: n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-skill", Method: http.MethodPatch, Path: "/skills/{id}",
		Summary: "Rename a skill", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name     string `json:"name"`
				Category string `json:"category,omitempty"`
			}
		}) (*struct{ Body volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.UpdateSkill(ctx, in.ID, in.Body.Name, in.Body.Category)
			if err != nil {
				return nil, volunteerCatalogErr(err)
			}
			_ = Audit(ctx, d.DB, "update", "skills", n.ID, nil)
			return &struct{ Body volunteer.Named }{Body: *n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-skill", Method: http.MethodDelete, Path: "/skills/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a skill", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			if err := d.Volunteer.DeleteSkill(ctx, in.ID); err != nil {
				return nil, volunteerCatalogErr(err)
			}
			_ = Audit(ctx, d.DB, "delete", "skills", in.ID, nil)
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "attach-skill", Method: http.MethodPost, Path: "/contacts/{id}/skills",
		Summary: "Attach a skill to a contact", Tags: []string{"volunteers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				SkillID string `json:"skill_id" format:"uuid"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			return nil, d.Volunteer.AttachSkill(ctx, in.ID, in.Body.SkillID)
		})

	// ---- Certifications ----
	huma.Register(api, huma.Operation{OperationID: "create-cert", Method: http.MethodPost, Path: "/certifications",
		Summary: "Create a certification", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name        string `json:"name"`
				Description string `json:"description,omitempty"`
				ValidMonths int    `json:"valid_months,omitempty"`
			}
		}) (*struct{ Body volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.CreateCertification(ctx, in.Body.Name, in.Body.Description, in.Body.ValidMonths)
			if err != nil {
				return nil, err
			}
			return &struct{ Body volunteer.Named }{Body: *n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-certs", Method: http.MethodGet, Path: "/certifications",
		Summary: "List certifications", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.ListCertifications(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []volunteer.Named }{Body: n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-cert", Method: http.MethodPatch, Path: "/certifications/{id}",
		Summary: "Rename a certification", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name        string `json:"name"`
				Description string `json:"description,omitempty"`
				ValidMonths int    `json:"valid_months,omitempty"`
			}
		}) (*struct{ Body volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.UpdateCertification(ctx, in.ID, in.Body.Name, in.Body.Description, in.Body.ValidMonths)
			if err != nil {
				return nil, volunteerCatalogErr(err)
			}
			_ = Audit(ctx, d.DB, "update", "certifications", n.ID, nil)
			return &struct{ Body volunteer.Named }{Body: *n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "issue-cert", Method: http.MethodPost, Path: "/contacts/{id}/certifications",
		Summary: "Issue a certification (badge) to a contact", Tags: []string{"volunteers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				CertificationID string `json:"certification_id" format:"uuid"`
				Source          string `json:"source,omitempty"`
			}
		}) (*struct{}, error) {
			p, err := requirePermission(ctx, "volunteers.write")
			if err != nil {
				return nil, err
			}
			if err := d.Volunteer.IssueCert(ctx, in.ID, in.Body.CertificationID, in.Body.Source, p.SubjectID); err != nil {
				return nil, volunteerErr(err)
			}
			return nil, nil
		})

	// ---- Roles + event assignment ----
	huma.Register(api, huma.Operation{OperationID: "create-vol-role", Method: http.MethodPost, Path: "/volunteer-roles",
		Summary: "Create a volunteer role", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name        string `json:"name"`
				Description string `json:"description,omitempty"`
			}
		}) (*struct{ Body volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.CreateRole(ctx, in.Body.Name, in.Body.Description)
			if err != nil {
				return nil, err
			}
			return &struct{ Body volunteer.Named }{Body: *n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-vol-role", Method: http.MethodPatch, Path: "/volunteer-roles/{id}",
		Summary: "Rename a volunteer role", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name        string `json:"name"`
				Description string `json:"description,omitempty"`
			}
		}) (*struct{ Body volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.UpdateRole(ctx, in.ID, in.Body.Name, in.Body.Description)
			if err != nil {
				return nil, volunteerCatalogErr(err)
			}
			_ = Audit(ctx, d.DB, "update", "volunteer_roles", n.ID, nil)
			return &struct{ Body volunteer.Named }{Body: *n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-vol-role", Method: http.MethodDelete, Path: "/volunteer-roles/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a volunteer role", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			if err := d.Volunteer.DeleteRole(ctx, in.ID); err != nil {
				return nil, volunteerCatalogErr(err)
			}
			_ = Audit(ctx, d.DB, "delete", "volunteer_roles", in.ID, nil)
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-vol-roles", Method: http.MethodGet, Path: "/volunteer-roles",
		Summary: "List volunteer roles", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []volunteer.Named }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			n, err := d.Volunteer.ListRoles(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []volunteer.Named }{Body: n}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "assign-volunteer", Method: http.MethodPost, Path: "/events/{id}/volunteers",
		Summary: "Assign a volunteer to an event in a role", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				ContactID string `json:"contact_id" format:"uuid"`
				RoleID    string `json:"role_id,omitempty"`
			}
		}) (*struct {
			Body struct {
				ID string `json:"id"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			id, err := d.Volunteer.AssignToEvent(ctx, in.Body.ContactID, in.ID, in.Body.RoleID)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					ID string `json:"id"`
				}
			}{}
			out.Body.ID = id
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "checkin-assignment", Method: http.MethodPost, Path: "/volunteer-assignments/{id}/checkin",
		Summary: "Check in an assignment + log hours", Tags: []string{"volunteers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Hours float64 `json:"hours,omitempty"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			if err := d.Volunteer.CheckInAssignment(ctx, in.ID, in.Body.Hours); err != nil {
				return nil, volunteerErr(err)
			}
			return nil, nil
		})

	// ---- Opportunities / shifts / signups ----
	huma.Register(api, huma.Operation{OperationID: "create-opportunity", Method: http.MethodPost, Path: "/opportunities",
		Summary: "Create a volunteer opportunity", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Title       string  `json:"title"`
				Type        string  `json:"type,omitempty" enum:"trail_day,camp,education,event,other"`
				ChapterID   *string `json:"chapter_id,omitempty"`
				Location    *string `json:"location,omitempty"`
				NeededCount int     `json:"needed_count,omitempty"`
				EventID     *string `json:"event_id,omitempty"`
			}
		}) (*struct{ Body volunteer.Opportunity }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			o, err := d.Volunteer.CreateOpportunity(ctx, in.Body.Title, in.Body.Type, in.Body.ChapterID, in.Body.Location, in.Body.NeededCount, in.Body.EventID)
			if err != nil {
				return nil, volunteerErr(err)
			}
			return &struct{ Body volunteer.Opportunity }{Body: *o}, nil
		})

	// List volunteer opportunities. An optional ?event_id filters to one event's
	// linked opportunities (returned with their shifts); otherwise all active ones.
	huma.Register(api, huma.Operation{OperationID: "list-opportunities", Method: http.MethodGet, Path: "/opportunities",
		Summary: "List volunteer opportunities", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			EventID string `query:"event_id"`
		}) (*struct{ Body []volunteer.Opportunity }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			if in.EventID != "" {
				dets, err := d.Volunteer.OpportunitiesForEvent(ctx, in.EventID)
				if err != nil {
					return nil, err
				}
				out := make([]volunteer.Opportunity, 0, len(dets))
				for _, det := range dets {
					out = append(out, det.Opportunity)
				}
				return &struct{ Body []volunteer.Opportunity }{Body: out}, nil
			}
			o, err := d.Volunteer.ListOpportunities(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []volunteer.Opportunity }{Body: o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-opportunity", Method: http.MethodGet, Path: "/opportunities/{id}",
		Summary: "Get an opportunity with its shifts", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body volunteer.OpportunityDetail }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			o, err := d.Volunteer.GetOpportunity(ctx, in.ID)
			if err != nil {
				return nil, volunteerErr(err)
			}
			return &struct{ Body volunteer.OpportunityDetail }{Body: *o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-opportunity", Method: http.MethodDelete, Path: "/opportunities/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a volunteer opportunity", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			if err := d.Volunteer.DeleteOpportunity(ctx, in.ID); err != nil {
				return nil, volunteerErr(err)
			}
			_ = Audit(ctx, d.DB, "delete", "volunteer_opportunities", in.ID, nil)
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-opportunity", Method: http.MethodPatch, Path: "/opportunities/{id}",
		Summary: "Update a volunteer opportunity", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Title       string  `json:"title"`
				Type        string  `json:"type,omitempty" enum:"trail_day,camp,education,event,other"`
				ChapterID   *string `json:"chapter_id,omitempty"`
				Location    *string `json:"location,omitempty"`
				Description *string `json:"description,omitempty"`
				NeededCount int     `json:"needed_count,omitempty"`
				StartsOn    string  `json:"starts_on,omitempty"`
				IsActive    bool    `json:"is_active,omitempty"`
				EventID     *string `json:"event_id,omitempty"`
			}
		}) (*struct{ Body volunteer.OpportunityDetail }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			o, err := d.Volunteer.UpdateOpportunity(ctx, in.ID, in.Body.Title, in.Body.Type, in.Body.ChapterID,
				in.Body.Location, in.Body.Description, in.Body.NeededCount, in.Body.StartsOn, in.Body.IsActive, in.Body.EventID)
			if err != nil {
				return nil, volunteerErr(err)
			}
			_ = Audit(ctx, d.DB, "update", "volunteer_opportunities", in.ID, nil)
			return &struct{ Body volunteer.OpportunityDetail }{Body: *o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "add-shift", Method: http.MethodPost, Path: "/opportunities/{id}/shifts",
		Summary: "Add a shift", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				StartAt  time.Time  `json:"start_at"`
				EndAt    *time.Time `json:"end_at,omitempty"`
				Capacity int        `json:"capacity,omitempty"`
				RoleID   string     `json:"role_id,omitempty"`
			}
		}) (*struct {
			Body struct {
				ID string `json:"id"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			id, err := d.Volunteer.AddShift(ctx, in.ID, in.Body.StartAt, in.Body.EndAt, in.Body.Capacity, in.Body.RoleID)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					ID string `json:"id"`
				}
			}{}
			out.Body.ID = id
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "shift-signup", Method: http.MethodPost, Path: "/shifts/{id}/signup",
		Summary: "Sign a contact up for a shift", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				ContactID string `json:"contact_id" format:"uuid"`
			}
		}) (*struct {
			Body struct {
				ID string `json:"id"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			id, err := d.Volunteer.Signup(ctx, in.ID, in.Body.ContactID)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					ID string `json:"id"`
				}
			}{}
			out.Body.ID = id
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "shift-signups", Method: http.MethodGet, Path: "/shifts/{id}/signups",
		Summary: "List shift signups", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []volunteer.SignupRow }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			r, err := d.Volunteer.ShiftSignups(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []volunteer.SignupRow }{Body: r}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "checkin-signup", Method: http.MethodPost, Path: "/signups/{id}/checkin",
		Summary: "Check in a signup + log hours", Tags: []string{"volunteers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Hours float64 `json:"hours,omitempty"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			if err := d.Volunteer.CheckInSignup(ctx, in.ID, in.Body.Hours); err != nil {
				return nil, volunteerErr(err)
			}
			return nil, nil
		})

	// ---- Hours + summary ----
	huma.Register(api, huma.Operation{OperationID: "log-hours", Method: http.MethodPost, Path: "/contacts/{id}/hours",
		Summary: "Log volunteer hours", Tags: []string{"volunteers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				Hours  float64 `json:"hours"`
				Source string  `json:"source,omitempty"`
				Note   string  `json:"note,omitempty"`
			}
		}) (*struct{}, error) {
			p, err := requirePermission(ctx, "volunteers.write")
			if err != nil {
				return nil, err
			}
			src := in.Body.Source
			if src == "" {
				src = "manual"
			}
			if err := d.Volunteer.LogHours(ctx, in.ID, in.Body.Hours, src, "", p.SubjectID, in.Body.Note); err != nil {
				return nil, volunteerErr(err)
			}
			if d.Bus != nil {
				d.Bus.Publish(ctx, "volunteer.hours_logged", map[string]any{"contact_id": in.ID, "hours": in.Body.Hours})
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "contact-volunteer", Method: http.MethodGet, Path: "/contacts/{id}/volunteer",
		Summary: "Contact volunteer summary (skills, certs, hours)", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct{ Body volunteer.VolunteerSummary }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			sm, err := d.Volunteer.Summary(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body volunteer.VolunteerSummary }{Body: *sm}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-volunteer-profile", Method: http.MethodGet, Path: "/contacts/{id}/volunteer-profile",
		Summary: "Get a contact's volunteer profile", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct{ Body volunteer.Profile }, error) {
			if _, err := requirePermission(ctx, "volunteers.read"); err != nil {
				return nil, err
			}
			p, err := d.Volunteer.GetProfile(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body volunteer.Profile }{Body: *p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-volunteer-profile", Method: http.MethodPut, Path: "/contacts/{id}/volunteer-profile",
		Summary: "Update a contact's volunteer profile", Tags: []string{"volunteers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				Interests      string `json:"interests,omitempty"`
				Availability   string `json:"availability,omitempty"`
				EmergencyName  string `json:"emergency_name,omitempty"`
				EmergencyPhone string `json:"emergency_phone,omitempty"`
				WaiverSigned   bool   `json:"waiver_signed,omitempty"`
			}
		}) (*struct{ Body volunteer.Profile }, error) {
			if _, err := requirePermission(ctx, "volunteers.write"); err != nil {
				return nil, err
			}
			p, err := d.Volunteer.UpsertProfile(ctx, in.ID, volunteer.Profile{
				Interests: in.Body.Interests, Availability: in.Body.Availability,
				EmergencyName: in.Body.EmergencyName, EmergencyPhone: in.Body.EmergencyPhone,
				WaiverSigned: in.Body.WaiverSigned,
			})
			if err != nil {
				return nil, err
			}
			return &struct{ Body volunteer.Profile }{Body: *p}, nil
		})
}

func volunteerErr(err error) error {
	var ve *volunteer.ValidationError
	switch {
	case errors.Is(err, volunteer.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}

// volunteerCatalogErr maps catalog rename errors: not-found → 404, anything else
// (validation, unique-name conflict) → 422.
func volunteerCatalogErr(err error) error {
	if errors.Is(err, volunteer.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return huma.Error422UnprocessableEntity(err.Error())
}
