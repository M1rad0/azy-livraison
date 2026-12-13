ALTER TABLE delivery_request ADD COLUMN pickup_time TIME;
ALTER TABLE delivery_request ADD COLUMN pickup_contact VARCHAR(100);
ALTER TABLE delivery_request ADD COLUMN pickup_note VARCHAR(2000);
ALTER TABLE delivery_package ADD COLUMN delivery_comment VARCHAR(2000);
