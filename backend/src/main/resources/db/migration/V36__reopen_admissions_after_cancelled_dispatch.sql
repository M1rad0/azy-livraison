-- Earlier explicit cancellations detached the plan but left new requests blocked.
-- Only repair the current or a future service day with a matching cancellation.
UPDATE delivery_operation_day
SET admissions_closed_at = NULL, version = version + 1, updated_at = CURRENT_TIMESTAMP
WHERE status = 'OPEN' AND dispatch_plan_id IS NULL
  AND admissions_closed_at IS NOT NULL AND closed_at IS NULL
  AND service_date >= CAST(CURRENT_TIMESTAMP AT TIME ZONE 'Indian/Antananarivo' AS DATE)
  AND EXISTS (
      SELECT 1 FROM delivery_operation_day_event e
      WHERE e.service_date = delivery_operation_day.service_date
        AND e.event_type = 'DISPATCH_CANCELLED'
        AND e.created_at >= delivery_operation_day.admissions_closed_at
  )
  AND EXISTS (
      SELECT 1 FROM dispatch_plan p
      WHERE p.service_date = delivery_operation_day.service_date AND p.lifecycle_status = 'CANCELLED'
  )
  AND NOT EXISTS (
      SELECT 1 FROM dispatch_plan p
      WHERE p.service_date = delivery_operation_day.service_date
        AND p.lifecycle_status = 'ACTIVE' AND p.status <> 'FAILED'
  )
  AND NOT EXISTS (
      SELECT 1 FROM manual_dispatch_draft d
      WHERE d.active_service_date = delivery_operation_day.service_date
  )
  AND NOT EXISTS (
      SELECT 1 FROM dispatch_day_reservation r
      WHERE r.service_date = delivery_operation_day.service_date
  )
  AND NOT EXISTS (
      SELECT 1 FROM dispatch_package_reservation r JOIN dispatch_plan p ON p.id = r.dispatch_plan_id
      WHERE p.service_date = delivery_operation_day.service_date
  );
