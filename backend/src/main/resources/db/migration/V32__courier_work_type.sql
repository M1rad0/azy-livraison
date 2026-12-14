ALTER TABLE courier_profile
    ADD COLUMN work_type VARCHAR(20) NOT NULL DEFAULT 'SALARIED';

ALTER TABLE courier_profile
    ADD CONSTRAINT courier_profile_work_type_check
    CHECK (work_type IN ('SALARIED', 'RELIEF'));
