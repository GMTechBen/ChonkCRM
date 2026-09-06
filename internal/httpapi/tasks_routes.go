package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/tasks"
)

type taskBody struct {
	Title      string `json:"title,omitempty"`
	Notes      string `json:"notes,omitempty"`
	Priority   string `json:"priority,omitempty" doc:"low|normal|high"`
	DueDate    string `json:"due_date,omitempty"`
	AssigneeID string `json:"assignee_id,omitempty"`
	ContactID  string `json:"contact_id,omitempty"`
	Status     string `json:"status,omitempty" doc:"open|done|cancelled"`
}

func (b taskBody) toInput() tasks.Input {
	return tasks.Input{Title: b.Title, Notes: b.Notes, Priority: b.Priority, DueDate: b.DueDate,
		AssigneeID: b.AssigneeID, ContactID: b.ContactID, Status: b.Status}
}

func taskErr(err error) error {
	if errors.Is(err, tasks.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

func registerTasks(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "list-tasks", Method: http.MethodGet, Path: "/tasks",
		Summary: "List tasks", Tags: []string{"tasks"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Status     string `query:"status"`
			ContactID  string `query:"contact_id"`
			AssigneeID string `query:"assignee_id"`
			Mine       bool   `query:"mine"`
		}) (*struct{ Body []tasks.Task }, error) {
			p, err := requirePermission(ctx, "tasks.read")
			if err != nil {
				return nil, err
			}
			f := tasks.Filter{Status: in.Status, ContactID: in.ContactID, AssigneeID: in.AssigneeID}
			if in.Mine {
				f.Mine = p.SubjectID
			}
			t, err := d.Tasks.List(ctx, f)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []tasks.Task }{Body: t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "my-task-counts", Method: http.MethodGet, Path: "/tasks/my-counts",
		Summary: "My open/overdue/due-today task counts", Tags: []string{"tasks"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body tasks.Counts }, error) {
			p, err := requirePermission(ctx, "tasks.read")
			if err != nil {
				return nil, err
			}
			c, err := d.Tasks.MyCounts(ctx, p.SubjectID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body tasks.Counts }{Body: *c}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "contact-tasks", Method: http.MethodGet, Path: "/contacts/{id}/tasks",
		Summary: "Tasks for a contact", Tags: []string{"tasks"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct{ Body []tasks.Task }, error) {
			if _, err := requirePermission(ctx, "tasks.read"); err != nil {
				return nil, err
			}
			t, err := d.Tasks.List(ctx, tasks.Filter{ContactID: in.ID})
			if err != nil {
				return nil, err
			}
			return &struct{ Body []tasks.Task }{Body: t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-task", Method: http.MethodPost, Path: "/tasks",
		Summary: "Create a task", Tags: []string{"tasks"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body taskBody }) (*struct{ Body tasks.Task }, error) {
			p, err := requirePermission(ctx, "tasks.write")
			if err != nil {
				return nil, err
			}
			assignee := in.Body.AssigneeID
			if assignee == "" {
				assignee = p.SubjectID // default: assign to me
			}
			body := in.Body.toInput()
			body.AssigneeID = assignee
			t, err := d.Tasks.Create(ctx, body, p.SubjectID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body tasks.Task }{Body: *t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-task", Method: http.MethodPatch, Path: "/tasks/{id}",
		Summary: "Update a task", Tags: []string{"tasks"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body taskBody
		}) (*struct{ Body tasks.Task }, error) {
			if _, err := requirePermission(ctx, "tasks.write"); err != nil {
				return nil, err
			}
			t, err := d.Tasks.Update(ctx, in.ID, in.Body.toInput())
			if err != nil {
				return nil, taskErr(err)
			}
			return &struct{ Body tasks.Task }{Body: *t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-task", Method: http.MethodDelete, Path: "/tasks/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a task", Tags: []string{"tasks"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "tasks.write"); err != nil {
				return nil, err
			}
			if err := d.Tasks.Delete(ctx, in.ID); err != nil {
				return nil, taskErr(err)
			}
			_ = Audit(ctx, d.DB, "delete", "tasks", in.ID, nil)
			return nil, nil
		})
}
