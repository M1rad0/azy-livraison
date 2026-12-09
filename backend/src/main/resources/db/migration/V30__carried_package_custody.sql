-- A postponed parcel can remain in a courier's custody instead of being collected again.
ALTER TABLE delivery_package
    ADD COLUMN held_by_courier_id UUID REFERENCES courier_profile(id);

CREATE INDEX delivery_package_holder_idx ON delivery_package(held_by_courier_id);
