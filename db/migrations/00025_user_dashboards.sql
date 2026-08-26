-- +goose Up
-- +goose StatementBegin
-- Per-user dashboard layout: an ordered array of widget configs. A missing row
-- means the user hasn't customized (render the built-in default).
CREATE TABLE user_dashboards (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    widgets    jsonb NOT NULL DEFAULT '[]'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS user_dashboards;
-- +goose StatementEnd
