-- Only expand the permitted final outcomes. Existing records and historical
-- migrations are intentionally left untouched.
ALTER TABLE delivery_package DROP CONSTRAINT delivery_package_final_outcome_check;
ALTER TABLE delivery_package
    ADD CONSTRAINT delivery_package_final_outcome_check CHECK (
        final_outcome IS NULL
        OR final_outcome IN ('DELIVERED', 'CANCELLED', 'POSTPONED', 'RETURN_TO_SENDER', 'OMITTED')
    );
