-- The first number remains primary. Historical single numbers need no rewrite.
-- Allow a compact, ordered list (| separated) in requests and dispatch snapshots.
ALTER TABLE delivery_request ALTER COLUMN pickup_contact TYPE VARCHAR(1000);
ALTER TABLE delivery_package ALTER COLUMN contact TYPE VARCHAR(1000);
ALTER TABLE dispatch_package_outcome ALTER COLUMN contact TYPE VARCHAR(1000);
ALTER TABLE delivery_package ADD COLUMN package_content VARCHAR(1000);
