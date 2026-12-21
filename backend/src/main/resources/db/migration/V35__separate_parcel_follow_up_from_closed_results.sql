-- Existing outcomes remain the source of truth for the report and the cash ledger.
-- A null follow-up means the original decision is still in effect.
ALTER TABLE delivery_package ADD COLUMN follow_up_outcome VARCHAR(30);
ALTER TABLE delivery_package ADD COLUMN follow_up_courier_id UUID REFERENCES courier_profile(id);
ALTER TABLE delivery_package ADD COLUMN follow_up_courier_name VARCHAR(150);
ALTER TABLE delivery_package ADD COLUMN follow_up_courier_contact VARCHAR(100);
ALTER TABLE delivery_package ADD COLUMN follow_up_return_completed_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE delivery_package ADD COLUMN follow_up_return_completed_by_account_id UUID REFERENCES app_account(id);

ALTER TABLE delivery_package ADD CONSTRAINT delivery_package_follow_up_check CHECK (
    (follow_up_outcome IS NULL AND follow_up_courier_id IS NULL)
    OR (follow_up_outcome IS NOT NULL AND follow_up_outcome IN ('POSTPONED', 'RETURN_TO_SENDER')
        AND final_outcome IS NOT NULL AND final_outcome IN ('POSTPONED', 'RETURN_TO_SENDER')
        AND (follow_up_outcome <> 'RETURN_TO_SENDER' OR follow_up_courier_id IS NOT NULL)
        AND (follow_up_outcome <> 'POSTPONED' OR return_completed_at IS NULL))
);

-- A confirmed hand-back of an originally postponed parcel is operational only.
ALTER TABLE delivery_package ADD CONSTRAINT delivery_package_follow_up_completion_check CHECK (
    (follow_up_return_completed_at IS NULL AND follow_up_return_completed_by_account_id IS NULL)
    OR (follow_up_outcome IS NOT NULL AND follow_up_outcome = 'RETURN_TO_SENDER'
        AND final_outcome = 'POSTPONED'
        AND follow_up_return_completed_at IS NOT NULL
        AND follow_up_return_completed_by_account_id IS NOT NULL)
);
