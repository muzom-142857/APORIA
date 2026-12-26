CREATE TABLE IF NOT EXISTS guest_sessions (
 id uuid PRIMARY KEY, display_name text NOT NULL, credential_hash text NOT NULL UNIQUE, expires_at bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS rooms (
 id uuid PRIMARY KEY, code text NOT NULL UNIQUE, revision integer NOT NULL, snapshot jsonb NOT NULL, updated_at bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS matches (
 id uuid PRIMARY KEY, room_id uuid NOT NULL REFERENCES rooms ON DELETE CASCADE, ruleset_version text NOT NULL,
 phase text NOT NULL, revision integer NOT NULL, deadline bigint, private_snapshot jsonb NOT NULL, updated_at bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS match_seats (
 match_id uuid REFERENCES matches ON DELETE CASCADE, seat_id integer NOT NULL, session_id uuid,
 kind text NOT NULL, display_name text NOT NULL, PRIMARY KEY(match_id,seat_id)
);
CREATE TABLE IF NOT EXISTS match_events (
 match_id uuid REFERENCES matches ON DELETE CASCADE, seq integer NOT NULL, public_payload jsonb NOT NULL,
 recorded_at bigint NOT NULL, PRIMARY KEY(match_id,seq)
);
CREATE TABLE IF NOT EXISTS command_receipts (
 room_id uuid REFERENCES rooms ON DELETE CASCADE, scope uuid NOT NULL, session_id uuid NOT NULL, request_id uuid NOT NULL,
 digest text NOT NULL, ack jsonb NOT NULL, PRIMARY KEY(scope,session_id,request_id)
);
CREATE INDEX IF NOT EXISTS match_seats_session ON match_seats(session_id,match_id);
