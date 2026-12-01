-- An operational instruction only: it does not alter receivables, fees or cash.
ALTER TABLE delivery_package
    ADD COLUMN collect_delivery_fee_from_seller BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE dispatch_package_outcome
    ADD COLUMN collect_delivery_fee_from_seller BOOLEAN NOT NULL DEFAULT FALSE;
