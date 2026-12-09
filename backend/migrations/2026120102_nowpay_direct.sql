CREATE TABLE membership_nowpay_entitlements (
    user_id uuid NOT NULL REFERENCES identities(id),
    app_id text NOT NULL,
    product_id text NOT NULL,
    checked_at timestamptz NOT NULL,
    can_purchase boolean NOT NULL,
    valid_from timestamptz,
    valid_until timestamptz,
    weekly_used boolean NOT NULL DEFAULT false,
    PRIMARY KEY (user_id, app_id, product_id),
    CHECK ((valid_from IS NULL) = (valid_until IS NULL)),
    CHECK (valid_until > valid_from)
);

CREATE TABLE membership_nowpay_purchases (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES identities(id),
    app_id text NOT NULL,
    product_id text NOT NULL,
    sku_id text NOT NULL,
    callback_url text,
    plan_id text NOT NULL CHECK (plan_id IN ('week', 'month', 'quarter', 'year')),
    amount_minor integer NOT NULL CHECK (amount_minor > 0),
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'confirmed', 'closed')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    checkout_expires_at timestamptz,
    purchase_url text,
    purchase_qr_code text,
    next_check_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK ((purchase_url IS NULL) = (purchase_qr_code IS NULL)),
    CHECK (purchase_url IS NULL OR (state = 'pending' AND checkout_expires_at IS NOT NULL))
);

CREATE UNIQUE INDEX membership_nowpay_one_pending ON membership_nowpay_purchases(user_id, app_id, product_id)
    WHERE state = 'pending';
CREATE INDEX membership_nowpay_reconcile ON membership_nowpay_purchases(app_id, product_id, next_check_at)
    WHERE state = 'pending';
