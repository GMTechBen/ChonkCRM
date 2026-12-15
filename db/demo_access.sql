-- Demo access — a limited "Demo" role + demo@chonk.local login for the PUBLIC demo.
-- Idempotent. Run against the demo DB:  psql "$DATABASE_URL" -f db/demo_access.sql
--
-- The Demo role gets read + write on every module (so the demo feels real), but
-- NOT '*' (superuser) and NOT 'admin' (the Settings hub: users/roles/org/data-health).
-- The real superuser (admin@chonk.local) stays private and unadvertised.

BEGIN;

-- Limited "Demo" role.
INSERT INTO roles (name, description, is_system)
VALUES ('Demo', 'Public demo: create/edit across modules; no admin hub or superuser', false)
ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description;

-- Grant every module read/write permission — never '*' or 'admin'.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'Demo'
  AND (p.key LIKE '%.read' OR p.key LIKE '%.write')
ON CONFLICT DO NOTHING;

-- Demo user (password: demo12345 — intentionally public demo credential).
INSERT INTO users (email, display_name, password_hash, is_active)
VALUES ('demo@chonk.local', 'Demo User', '$2y$10$eTCekP1ujwJPAwCXJE0cKOy5aYjAF2na/hcMj2FQ3nhFMxvZt.buC', true)
ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = true;

-- Assign the Demo role globally (chapter_id NULL).
INSERT INTO role_assignments (user_id, role_id, chapter_id)
SELECT u.id, r.id, NULL
FROM users u, roles r
WHERE u.email = 'demo@chonk.local' AND r.name = 'Demo'
  AND NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.user_id = u.id AND ra.role_id = r.id AND ra.chapter_id IS NULL);

COMMIT;

-- Verify: should print demo@chonk.local | Demo | <N module perms, no '*'/'admin'>.
SELECT u.email, r.name AS role, count(rp.permission_id) AS perms
FROM users u
JOIN role_assignments ra ON ra.user_id = u.id
JOIN roles r ON r.id = ra.role_id
LEFT JOIN role_permissions rp ON rp.role_id = r.id
WHERE u.email = 'demo@chonk.local'
GROUP BY u.email, r.name;
