PRAGMA foreign_keys=ON;
CREATE TABLE users(
 id INTEGER PRIMARY KEY, login TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL, pass_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('operator','manager'))
);
CREATE TABLE sessions(
 token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, csrf TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX sessions_expires_idx ON sessions(expires);
CREATE TABLE clients(id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, label TEXT NOT NULL, CHECK(code GLOB 'DEMO-*'));
CREATE TABLE categories(id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL, target_hours INTEGER NOT NULL CHECK(target_hours>0));
CREATE TABLE requests(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 5 AND 120),
 description TEXT NOT NULL CHECK(length(description) BETWEEN 15 AND 2000),
 client_id INTEGER NOT NULL REFERENCES clients(id), category_id INTEGER NOT NULL REFERENCES categories(id),
 priority TEXT NOT NULL CHECK(priority IN ('low','normal','high')),
 channel TEXT NOT NULL CHECK(channel IN ('web','office','phone')),
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','in_progress','waiting','resolved','archived')),
 assignee_id INTEGER REFERENCES users(id), created_by INTEGER NOT NULL REFERENCES users(id),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, due_at INTEGER NOT NULL, resolved_at INTEGER, resolution TEXT,
 archived_from TEXT CHECK(archived_from IS NULL OR archived_from IN ('new','resolved')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
 CHECK(status!='resolved' OR (resolved_at IS NOT NULL AND length(resolution)>=15))
);
CREATE INDEX requests_status_updated_idx ON requests(status,updated_at DESC,id DESC);
CREATE INDEX requests_assignee_status_idx ON requests(assignee_id,status);
CREATE INDEX requests_due_active_idx ON requests(due_at) WHERE status IN ('new','in_progress','waiting');
CREATE INDEX requests_client_idx ON requests(client_id);
CREATE INDEX requests_category_idx ON requests(category_id);
CREATE TABLE events(
 id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER REFERENCES requests(id), actor_id INTEGER NOT NULL REFERENCES users(id),
 action TEXT NOT NULL CHECK(action IN ('created','edited','assigned','status_changed','archived','restored','note','login','logout')),
 reason TEXT NOT NULL, changes_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(changes_json)), created_at INTEGER NOT NULL
);
CREATE INDEX events_request_time_idx ON events(request_id,created_at DESC,id DESC);
CREATE INDEX events_action_time_idx ON events(action,created_at DESC,id DESC);
PRAGMA user_version=1;
