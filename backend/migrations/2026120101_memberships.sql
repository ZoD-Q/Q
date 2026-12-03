CREATE TABLE membership_orders (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES identities(id),
    environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
    app_id text NOT NULL,
    seller_id text NOT NULL,
    plan_id text NOT NULL CHECK (plan_id IN ('month', 'four_months', 'year', 'week')),
    amount_minor integer NOT NULL CHECK (amount_minor > 0),
    duration_months integer NOT NULL CHECK (duration_months >= 0),
    duration_days integer NOT NULL CHECK (duration_days >= 0),
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'paid', 'closed', 'refunded')),
    trade_no text,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    checkout_expires_at timestamptz NOT NULL,
    paid_at timestamptz,
    expires_at timestamptz,
    next_check_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (checkout_expires_at > created_at),
    CHECK (duration_months + duration_days > 0),
    CHECK (state <> 'paid' OR (paid_at IS NOT NULL AND trade_no IS NOT NULL AND expires_at IS NOT NULL))
);

CREATE UNIQUE INDEX membership_one_pending_order ON membership_orders(user_id)
    WHERE state = 'pending';
CREATE UNIQUE INDEX membership_provider_trade ON membership_orders(environment, trade_no)
    WHERE trade_no IS NOT NULL;
CREATE UNIQUE INDEX membership_paid_week ON membership_orders(user_id, environment)
    WHERE plan_id = 'week' AND paid_at IS NOT NULL;
CREATE INDEX membership_entitlement ON membership_orders(user_id, expires_at)
    WHERE state = 'paid';
CREATE INDEX membership_reconcile ON membership_orders(environment, app_id, seller_id, next_check_at)
    WHERE state IN ('pending', 'paid');

CREATE TABLE membership_chat_turns (
    user_id uuid NOT NULL REFERENCES identities(id),
    conversation_id uuid NOT NULL,
    turn_id uuid NOT NULL,
    request_hash bytea NOT NULL,
    lease_id uuid,
    leased_until timestamptz,
    answer text,
    completion jsonb,
    PRIMARY KEY (user_id, conversation_id, turn_id),
    CHECK ((lease_id IS NULL) = (leased_until IS NULL)),
    CHECK ((answer IS NULL) = (completion IS NULL)),
    CHECK (completion IS NULL OR lease_id IS NULL)
);
