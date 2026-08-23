-- name: CreateContact :one
INSERT INTO contacts (kind, first_name, last_name, org_name, display_name,
                      lifecycle_stage, source, primary_chapter_id, custom)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING *;

-- name: GetContact :one
SELECT * FROM contacts
WHERE id = $1 AND deleted_at IS NULL;

-- name: ListContacts :many
SELECT * FROM contacts
WHERE deleted_at IS NULL
  AND ($1::uuid IS NULL OR primary_chapter_id = $1)
ORDER BY lower(display_name)
LIMIT $2 OFFSET $3;

-- name: CountContacts :one
SELECT count(*) FROM contacts
WHERE deleted_at IS NULL
  AND ($1::uuid IS NULL OR primary_chapter_id = $1);

-- name: SoftDeleteContact :exec
UPDATE contacts SET deleted_at = now(), updated_at = now()
WHERE id = $1 AND deleted_at IS NULL;
