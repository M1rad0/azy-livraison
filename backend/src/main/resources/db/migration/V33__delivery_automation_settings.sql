ALTER TABLE operational_settings
    ADD COLUMN salaried_delivery_load_percent NUMERIC(5, 2) NOT NULL DEFAULT 70;

ALTER TABLE operational_settings
    ADD COLUMN relief_delivery_load_percent NUMERIC(5, 2) NOT NULL DEFAULT 30;

ALTER TABLE operational_settings
    ADD CONSTRAINT operational_settings_delivery_load_shares_check CHECK (
        salaried_delivery_load_percent BETWEEN 1 AND 99
        AND relief_delivery_load_percent BETWEEN 1 AND 99
        AND salaried_delivery_load_percent + relief_delivery_load_percent = 100
    );
