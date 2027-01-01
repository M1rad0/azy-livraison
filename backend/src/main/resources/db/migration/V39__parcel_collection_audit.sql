-- A legacy holder is evidence of custody, not proof of a dated pickup.
ALTER TABLE delivery_package ADD COLUMN collected_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE delivery_package ADD COLUMN collected_by_courier_id UUID REFERENCES courier_profile(id);
ALTER TABLE delivery_package ADD CONSTRAINT delivery_package_collection_pair CHECK (
    (collected_at IS NULL AND collected_by_courier_id IS NULL)
    OR (collected_at IS NOT NULL AND collected_by_courier_id IS NOT NULL AND held_by_courier_id IS NOT NULL)
);

ALTER TABLE delivery_event ADD COLUMN occurred_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE delivery_event ADD COLUMN previous_holder_id UUID REFERENCES courier_profile(id);
ALTER TABLE delivery_event ADD COLUMN previous_holder_name VARCHAR(255);
ALTER TABLE delivery_event ADD COLUMN holder_id UUID REFERENCES courier_profile(id);
ALTER TABLE delivery_event ADD COLUMN holder_name VARCHAR(255);
ALTER TABLE delivery_event ADD COLUMN actor_name VARCHAR(255);
CREATE INDEX delivery_event_parcel_time_idx ON delivery_event(delivery_package_id, created_at);
