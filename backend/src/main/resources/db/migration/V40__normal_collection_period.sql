-- Separate from day admissions: cancelling a dispatch must not reopen a manual cutoff.
CREATE TABLE delivery_collection_period_event (
    service_date DATE NOT NULL,
    revision BIGINT NOT NULL CHECK (revision > 0),
    closed BOOLEAN NOT NULL,
    actor_account_id UUID NOT NULL REFERENCES app_account(id),
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (service_date, revision)
);
