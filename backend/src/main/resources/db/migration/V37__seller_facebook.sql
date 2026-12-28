ALTER TABLE client_profile ADD COLUMN facebook_name VARCHAR(150);
ALTER TABLE client_profile ADD COLUMN facebook_url VARCHAR(1000);
ALTER TABLE delivery_operation_client_snapshot ADD COLUMN facebook_name VARCHAR(150);
ALTER TABLE delivery_operation_client_snapshot ADD COLUMN facebook_url VARCHAR(1000);
