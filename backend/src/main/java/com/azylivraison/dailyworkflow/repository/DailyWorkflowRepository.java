package com.azylivraison.dailyworkflow.repository;

import com.azylivraison.delivery.repository.CollectionPeriodRepository;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import com.azylivraison.dailyworkflow.domain.DailyPackageRecord;
import com.azylivraison.dailyworkflow.domain.DeliveryFeeMode;
import com.azylivraison.dailyworkflow.domain.OperationDay;
import com.azylivraison.dailyworkflow.domain.OperationDayStatus;
import com.azylivraison.delivery.domain.ConfirmedLocation;
import com.azylivraison.delivery.domain.DeliveryPackageOutcome;
import com.azylivraison.delivery.domain.DeliveryPackageStatus;
import com.azylivraison.delivery.domain.DeliveryRequestKind;
import com.azylivraison.delivery.domain.PackageWeightSource;
import com.azylivraison.delivery.domain.DeliveryTimePreference;
import com.azylivraison.delivery.domain.DeliveryTimeWindow;
import com.azylivraison.delivery.api.CreateDeliveryPackageRequest;
import com.azylivraison.pricing.domain.PricingDistanceMode;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class DailyWorkflowRepository {

    private static final String SELECT_DAY = """
            SELECT service_date, status, admissions_closed_at, dispatch_plan_id,
                   closure_revision, closed_at, closed_by_account_id,
                   reopened_at, reopened_by_account_id, reopen_reason,
                   version, created_at, updated_at
            FROM delivery_operation_day
            """;

    private final JdbcTemplate jdbcTemplate;

    public DailyWorkflowRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public void lockAdmissionGate() {
        jdbcTemplate.queryForObject(
                "SELECT id FROM operational_settings WHERE id = 1 FOR UPDATE", Integer.class);
    }

    public Optional<OperationDay> findDay(LocalDate serviceDate) {
        return jdbcTemplate.query(
                SELECT_DAY + " WHERE service_date = ?",
                (resultSet, rowNumber) -> mapDay(resultSet),
                Date.valueOf(serviceDate)).stream().findFirst();
    }

    public Optional<OperationDay> lockDay(LocalDate serviceDate) {
        return jdbcTemplate.query(
                SELECT_DAY + " WHERE service_date = ? FOR UPDATE",
                (resultSet, rowNumber) -> mapDay(resultSet),
                Date.valueOf(serviceDate)).stream().findFirst();
    }

    private static final String REPORT_CLOSED = """
              (listing_day.status = 'CLOSED' OR EXISTS (
                  SELECT 1 FROM delivery_operation_client_closure closure
                  WHERE closure.service_date = listing_day.service_date
                    AND closure.client_account_id = dr.owner_account_id AND closure.status = 'CLOSED'
              ))
              """;

    private static final String SELECT_PACKAGES = """
                SELECT p.id AS package_id, p.delivery_request_id,
                       listing_day.service_date AS source_service_date,
                """ + REPORT_CLOSED + """
                       AS report_closed,
                       dr.owner_account_id,
                       COALESCE(snapshot.display_name, account.display_name) AS owner_display_name,
                       COALESCE(snapshot.phone, account.phone) AS owner_phone,
                       dr.request_kind,
                       dr.requested_date,
                       dr.pickup_label, dr.pickup_query,
                       dr.pickup_latitude, dr.pickup_longitude,
                       dr.pickup_time, COALESCE(NULLIF(dr.pickup_contact, ''), account.phone) AS pickup_contact,
                       dr.pickup_note, p.delivery_comment, p.package_content,
                       CASE WHEN snapshot.account_id IS NULL THEN seller_page.facebook_name
                            ELSE snapshot.facebook_name END AS seller_page_name,
                       p.sequence_number, p.recipient_name, p.faritra,
                       p.destination_label, p.destination_query,
                       p.destination_latitude, p.destination_longitude,
                       p.contact, p.amount_to_collect_ariary, p.mobile_money_paid,
                       p.desired_delivery_time, p.desired_delivery_end_time, p.delivery_time_preference,
                       COALESCE(p.follow_up_courier_id, p.actual_delivery_courier_id, outcome.distributor_courier_id,
                                express_courier.courier_id, p.held_by_courier_id) AS suggested_holder_courier_id,
                       p.pricing_zone_id, p.pricing_zone_name, p.delivery_fee_ariary,
                       p.distance_from_center_meters, p.pricing_distance_mode,
                       COALESCE(p.final_delivery_fee_ariary, p.delivery_fee_ariary) AS final_delivery_fee_ariary,
                       p.delivery_fee_override_reason, p.delivery_fee_overridden_at,
                       p.delivery_fee_version,
                       p.status, p.unassigned_reason, p.final_outcome,
                       p.follow_up_outcome, p.follow_up_courier_id, p.follow_up_courier_name,
                       p.follow_up_courier_contact, p.follow_up_return_completed_at,
                       p.actual_collected_ariary, p.outcome_note, p.outcome_recorded_at,
                       p.return_completed_at, p.carried_forward_from_package_id,
                       successor.id AS carried_forward_to_package_id,
                       p.dispatch_plan_id,
                       COALESCE(outcome.distributor_courier_id,
                                express_courier.courier_id) AS distributor_courier_id,
                       COALESCE(courier.courier_name,
                                express_courier.courier_name_snapshot) AS distributor_courier_name,
                       p.actual_delivery_courier_id, p.actual_delivery_courier_name,
                       p.actual_delivery_courier_contact, p.actual_delivery_vehicle_type,
                       outcome.estimated_delivery_at, p.priority_at, p.version
                FROM delivery_package p
                JOIN delivery_request dr ON dr.id = p.delivery_request_id
                JOIN app_account account ON account.id = dr.owner_account_id
                LEFT JOIN client_profile seller_page ON seller_page.account_id = account.id
                LEFT JOIN dispatch_plan source_plan ON source_plan.id = p.dispatch_plan_id
                JOIN delivery_operation_day listing_day
                     ON listing_day.service_date = COALESCE(source_plan.service_date, dr.requested_date)
                LEFT JOIN delivery_operation_client_snapshot snapshot
                       ON snapshot.service_date = listing_day.service_date
                      AND snapshot.closure_revision = %s
                      AND snapshot.account_id = dr.owner_account_id
                LEFT JOIN delivery_package successor
                       ON successor.carried_forward_from_package_id = p.id
                LEFT JOIN dispatch_package_outcome outcome
                       ON outcome.dispatch_plan_id = p.dispatch_plan_id
                      AND outcome.delivery_package_id = p.id
                LEFT JOIN dispatch_plan_courier courier
                       ON courier.dispatch_plan_id = outcome.dispatch_plan_id
                      AND courier.courier_id = outcome.distributor_courier_id
                LEFT JOIN express_delivery_courier express_courier
                       ON express_courier.delivery_request_id = dr.id
                      AND dr.request_kind = 'EXPRESS'
                      AND 1 = (
                          SELECT COUNT(*)
                          FROM express_delivery_courier selected_courier
                          WHERE selected_courier.delivery_request_id = dr.id
                      )
                """;

    public List<DailyPackageRecord> findPackages(OperationDay day) {
        return jdbcTemplate.query(SELECT_PACKAGES.formatted("?") + """
                WHERE listing_day.service_date = ?
                  AND p.cancelled_before_processing_at IS NULL
                  AND (p.dispatch_plan_id IN (
                        SELECT historical_plan.id
                        FROM dispatch_plan historical_plan
                        WHERE historical_plan.service_date = ?
                          AND historical_plan.status IN ('READY', 'READY_WITH_WARNINGS')
                          AND historical_plan.lifecycle_status = 'ACTIVE'
                    )
                   OR (dr.requested_date = ? AND p.final_outcome IN ('CANCELLED', 'OMITTED'))
                   OR (dr.requested_date = ? AND dr.request_kind = 'EXPRESS'
                       AND dr.express_status IN ('CONFIRMED', 'COMPLETED')))
                ORDER BY dr.owner_account_id, p.priority_at, dr.created_at,
                         p.sequence_number, p.id
                """, this::mapDailyPackage,
                day.closureRevision(),
                Date.valueOf(day.serviceDate()),
                Date.valueOf(day.serviceDate()),
                Date.valueOf(day.serviceDate()),
                Date.valueOf(day.serviceDate()));
    }

    private static final String SELECT_FOLLOW_UP_PACKAGES = SELECT_PACKAGES.formatted("""
                COALESCE((
                    SELECT client_closure.closure_revision
                    FROM delivery_operation_client_closure client_closure
                    WHERE client_closure.service_date = listing_day.service_date
                      AND client_closure.client_account_id = dr.owner_account_id
                      AND client_closure.status = 'CLOSED'
                    ORDER BY client_closure.closure_revision DESC
                    LIMIT 1
                ), listing_day.closure_revision)
                """) + """
                WHERE p.cancelled_before_processing_at IS NULL
                  AND ((dr.request_kind = 'NORMAL'
                        AND source_plan.status IN ('READY', 'READY_WITH_WARNINGS')
                        AND source_plan.lifecycle_status = 'ACTIVE')
                       OR (dr.request_kind = 'EXPRESS'
                           AND dr.express_status IN ('CONFIRMED', 'COMPLETED')))
                """;

    private static final String FOLLOW_UP_ORDER = """
                ORDER BY listing_day.service_date, p.priority_at, dr.created_at, p.sequence_number, p.id
                """;

    public List<PostponedPackage> findPostponedPackages(String query) {
        String normalizedQuery = normalizeFollowUpQuery(query);
        return jdbcTemplate.query(SELECT_FOLLOW_UP_PACKAGES + """
                  AND COALESCE(p.follow_up_outcome, p.final_outcome) = 'POSTPONED'
                  AND successor.id IS NULL
                  AND
                """ + REPORT_CLOSED + FOLLOW_UP_ORDER, (resultSet, rowNumber) -> new PostponedPackage(
                        resultSet.getObject("source_service_date", LocalDate.class),
                        mapDailyPackage(resultSet, rowNumber),
                        resultSet.getObject("suggested_holder_courier_id", UUID.class), null))
                .stream()
                .map(this::withSuggestedHolder)
                .filter(item -> matchesFollowUpQuery(item.deliveryPackage(), item.suggestedHolderCourierName(), normalizedQuery))
                .toList();
    }

    public List<SellerReturn> findPendingReturns(String query) {
        String normalizedQuery = normalizeFollowUpQuery(query);
        // Physical hand-back can be recorded immediately, including after a client or day closes.
        return jdbcTemplate.query(SELECT_FOLLOW_UP_PACKAGES + """
                  AND COALESCE(p.follow_up_outcome, p.final_outcome) = 'RETURN_TO_SENDER'
                  AND p.return_completed_at IS NULL AND p.follow_up_return_completed_at IS NULL
                  AND successor.id IS NULL
                """ + FOLLOW_UP_ORDER, this::mapSellerReturn)
                .stream()
                .filter(item -> matchesFollowUpQuery(item.deliveryPackage(), null, normalizedQuery))
                .toList();
    }

    private SellerReturn mapSellerReturn(ResultSet resultSet, int rowNumber) throws SQLException {
        return new SellerReturn(resultSet.getObject("source_service_date", LocalDate.class),
                mapDailyPackage(resultSet, rowNumber), resultSet.getBoolean("report_closed"));
    }

    // Use the same resolved seller/courier names as the pending list, including closed-day snapshots.
    private static final List<String> HISTORY_SEARCH_FIELDS = List.of(
            "owner_display_name", "seller_page_name", "owner_phone", "recipient_name", "contact", "pickup_contact",
            "pickup_label", "pickup_query", "destination_label", "destination_query", "outcome_note",
            "COALESCE(follow_up_courier_name, actual_delivery_courier_name, distributor_courier_name)",
            "CASE WHEN follow_up_courier_id IS NOT NULL THEN follow_up_courier_contact ELSE actual_delivery_courier_contact END");
    private static final String HISTORY_SEARCH = HISTORY_SEARCH_FIELDS.stream()
            .map(field -> "LOWER(" + field + ") LIKE ? ESCAPE '!'")
            .collect(Collectors.joining(" OR ", " WHERE (", ")"));

    public ReturnHistory findReturnHistory(String query, int page, int size) {
        String source = " FROM (" + SELECT_FOLLOW_UP_PACKAGES + """
                  AND COALESCE(p.follow_up_outcome, p.final_outcome) = 'RETURN_TO_SENDER'
                  AND COALESCE(p.follow_up_return_completed_at, p.return_completed_at) IS NOT NULL
                ) completed_returns
                """;
        List<Object> parameters = new ArrayList<>();
        String normalized = normalizeFollowUpQuery(query);
        if (normalized != null) {
            source += HISTORY_SEARCH;
            String pattern = "%" + normalized.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
            parameters.addAll(Collections.nCopies(HISTORY_SEARCH_FIELDS.size(), pattern));
        }
        long count = jdbcTemplate.queryForObject("SELECT COUNT(*)" + source, Long.class, parameters.toArray());
        long offset = (long) page * size;
        if (offset >= count) return new ReturnHistory(List.of(), count);
        parameters.add(size);
        parameters.add(offset);
        List<SellerReturn> items = jdbcTemplate.query("SELECT *" + source
                        + " ORDER BY COALESCE(follow_up_return_completed_at, return_completed_at) DESC, package_id DESC LIMIT ? OFFSET ?",
                this::mapSellerReturn, parameters.toArray());
        return new ReturnHistory(items, count);
    }

    private PostponedPackage withSuggestedHolder(PostponedPackage item) {
        // Explicit custody and actual hand-offs take precedence over the original pickup.
        UUID holder = item.deliveryPackage().followUpCourierId();
        if (holder == null) holder = item.deliveryPackage().actualCourierId();
        if (holder == null) holder = lastActualCourier(item.deliveryPackage().packageId());
        if (holder == null) holder = item.suggestedHolderCourierId();
        String name = holder == null ? null : findCourierSnapshot(holder).map(CourierSnapshot::name).orElse(null);
        return new PostponedPackage(item.serviceDate(), item.deliveryPackage(), holder, name);
    }

    public UUID lastActualCourier(UUID packageId) {
        // POSTPONED clears the outcome's actual courier. Retain the last real handler
        // from the immutable audit trail before falling back to the final dispatch.
        List<String> events = jdbcTemplate.queryForList("""
                SELECT payload_json FROM delivery_event
                WHERE delivery_package_id = ? AND event_type = 'PACKAGE_OUTCOME_RECORDED'
                  AND payload_json LIKE '%"actualCourierId":"%'
                ORDER BY created_at DESC LIMIT 1
                """, String.class, packageId);
        if (!events.isEmpty()) {
            var matcher = java.util.regex.Pattern.compile("\\\"actualCourierId\\\":\\\"([0-9a-fA-F-]{36})\\\"")
                    .matcher(events.getFirst());
            if (matcher.find()) return UUID.fromString(matcher.group(1));
        }
        return null;
    }

    public ConfirmedLocation pickupForRequest(UUID requestId) {
        return jdbcTemplate.queryForObject("""
                SELECT pickup_label, pickup_query, pickup_latitude, pickup_longitude
                FROM delivery_request WHERE id = ?
                """, (rs, row) -> location(rs, "pickup"), requestId);
    }

    public void customizeCarryForward(CarryForwardIds created, CreateDeliveryPackageRequest details,
            UUID holder, SettingsSnapshot settings, UUID actor, Instant now) {
        jdbcTemplate.update("UPDATE delivery_package SET held_by_courier_id = ? WHERE id = ?", holder, created.packageId());
        if (details != null) {
            if (details.manualDeliveryFeeAriary() != null || details.manualDeliveryFeeReason() != null
                    || Boolean.TRUE.equals(details.clearManualDeliveryFee()))
                throw new com.azylivraison.dailyworkflow.service.DailyWorkflowInputException(
                        "Modifiez le tarif après la reprogrammation.");
            DeliveryTimeWindow window = DeliveryTimeWindow.normalize(details.desiredDeliveryTime(),
                    details.desiredDeliveryEndTime(), details.deliveryTimePreference());
            jdbcTemplate.update("""
                    UPDATE delivery_package SET recipient_name = ?, faritra = ?,
                        destination_label = ?, destination_query = ?, destination_latitude = ?, destination_longitude = ?,
                        contact = ?, amount_to_collect_ariary = ?, mobile_money_paid = ?,
                        desired_delivery_time = ?, desired_delivery_end_time = ?, delivery_time_preference = ?,
                        effective_weight_kg = ?, weight_source = ?, collect_delivery_fee_from_seller = ?, delivery_comment = COALESCE(?, delivery_comment),
                        package_content = COALESCE(?, package_content)
                    WHERE id = ?
                    """, details.recipientName().trim(), details.faritra(), details.destination().label().trim(),
                    details.destination().query() == null ? null : details.destination().query().trim(),
                    details.destination().latitude(), details.destination().longitude(), details.contact().trim(),
                    details.amountToCollectAriary(), details.mobileMoneyPaid(), window.start(), window.end(), window.preference().name(),
                    details.weightKg() == null ? settings.defaultPackageWeightKg() : details.weightKg(),
                    details.weightKg() == null ? PackageWeightSource.DEFAULT_SETTING.name() : PackageWeightSource.PROVIDED.name(),
                    details.collectDeliveryFeeFromSeller(), details.deliveryComment(), details.packageContent(), created.packageId());
        }
        if (details != null || holder != null) {
            jdbcTemplate.update("""
                    INSERT INTO delivery_event (id, delivery_request_id, delivery_package_id, event_type,
                        from_status, to_status, actor_account_id, payload_json, created_at, holder_id, holder_name)
                    VALUES (?, ?, ?, 'CARRIED_PACKAGE_PREPARED', 'PENDING', 'PENDING', ?, ?, ?, ?,
                        (SELECT name FROM courier_profile WHERE id = ?))
                    """, UUID.randomUUID(), created.requestId(), created.packageId(), actor,
                    "{\"detailsModified\":" + (details != null) + ",\"heldByCourierId\":"
                            + jsonString(holder == null ? null : holder.toString()) + "}", timestamp(now), holder, holder);
        }
    }

    private String normalizeFollowUpQuery(String query) {
        return query == null || query.isBlank() ? null : query.trim().toLowerCase(java.util.Locale.ROOT);
    }

    private boolean matchesFollowUpQuery(DailyPackageRecord item, String suggestedName, String query) {
        if (query == null) return true;
        String courierName = item.followUpCourierId() == null ? item.actualCourierName() : item.followUpCourierName();
        String courierContact = item.followUpCourierId() == null ? item.actualCourierContact() : item.followUpCourierContact();
        if (courierName == null) courierName = suggestedName != null ? suggestedName : item.distributorCourierName();
        return java.util.stream.Stream.of(item.ownerDisplayName(), item.sellerPageName(), item.ownerPhone(), item.recipientName(),
                        item.contact(), item.pickupContact(), item.pickup().label(), item.pickup().query(),
                        item.destination().label(), item.destination().query(), item.outcomeNote(),
                        courierName, courierContact)
                .anyMatch(value -> value != null && value.toLowerCase(java.util.Locale.ROOT).contains(query));
    }

    public Optional<PackageForUpdate> lockPackage(UUID packageId) {
        return jdbcTemplate.query("""
                SELECT p.*, dr.owner_account_id, dr.requested_date, dr.request_kind
                FROM delivery_package p
                JOIN delivery_request dr ON dr.id = p.delivery_request_id
                WHERE p.id = ?
                FOR UPDATE
                """, (resultSet, rowNumber) -> mapPackageForUpdate(resultSet), packageId)
                .stream().findFirst();
    }

    public DeliveryFeeRecord updateDeliveryFee(
            PackageForUpdate source,
            DeliveryFeeMode mode,
            Long finalFeeAriary,
            String reason,
            UUID actorAccountId,
            Instant now) {
        String storedReason = mode == DeliveryFeeMode.MANUAL ? reason : null;
        Instant overriddenAt = mode == DeliveryFeeMode.MANUAL ? now : null;
        UUID overriddenBy = mode == DeliveryFeeMode.MANUAL ? actorAccountId : null;
        int updated = jdbcTemplate.update("""
                UPDATE delivery_package
                SET final_delivery_fee_ariary = ?,
                    delivery_fee_override_reason = ?,
                    delivery_fee_overridden_at = ?,
                    delivery_fee_overridden_by_account_id = ?,
                    delivery_fee_version = delivery_fee_version + 1,
                    version = version + 1,
                    updated_at = ?
                WHERE id = ? AND version = ?
                """,
                finalFeeAriary,
                storedReason,
                timestamp(overriddenAt),
                overriddenBy,
                timestamp(now),
                source.packageId(),
                source.version());
        if (updated != 1) {
            throw new IllegalStateException("Le tarif du colis n'a pas pu être modifié.");
        }
        long nextFeeVersion = source.deliveryFeeVersion() + 1;
        jdbcTemplate.update("""
                INSERT INTO delivery_fee_change_event (
                    id, delivery_package_id, fee_version, change_mode,
                    calculated_fee_ariary, previous_final_fee_ariary,
                    new_final_fee_ariary, reason, actor_account_id, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                UUID.randomUUID(), source.packageId(), nextFeeVersion, mode.name(),
                source.deliveryFeeAriary(), source.finalDeliveryFeeAriary(), finalFeeAriary,
                storedReason, actorAccountId, timestamp(now));
        return new DeliveryFeeRecord(
                source.packageId(), source.deliveryFeeAriary(), finalFeeAriary,
                storedReason, overriddenAt, overriddenBy,
                nextFeeVersion, source.version() + 1);
    }

    public boolean isCollectionClosed(LocalDate date) {
        return CollectionPeriodRepository.isClosed(jdbcTemplate, date);
    }

    public boolean isAdmissionsClosed(LocalDate date) {
        Integer count = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM delivery_operation_day
                WHERE service_date = ? AND admissions_closed_at IS NOT NULL
                """, Integer.class, Date.valueOf(date));
        return count != null && count > 0;
    }

    public SettingsSnapshot settings() {
        return jdbcTemplate.queryForObject("""
                SELECT daily_package_limit, default_package_weight_kg
                FROM operational_settings WHERE id = 1
                """, (resultSet, rowNumber) -> new SettingsSnapshot(
                resultSet.getInt("daily_package_limit"),
                resultSet.getBigDecimal("default_package_weight_kg")));
    }

    public int countAllocatedPackages(LocalDate date) {
        Integer count = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM delivery_package p
                JOIN delivery_request dr ON dr.id = p.delivery_request_id
                WHERE dr.requested_date = ?
                  AND dr.request_kind = 'NORMAL'
                  AND p.cancelled_before_processing_at IS NULL
                  AND (p.final_outcome IS NULL OR p.final_outcome NOT IN ('CANCELLED', 'OMITTED'))
                """, Integer.class, Date.valueOf(date));
        return count == null ? 0 : count;
    }

    public boolean hasRecordedPickup(UUID packageId) {
        return Boolean.TRUE.equals(jdbcTemplate.queryForObject(
                "SELECT collected_at IS NOT NULL FROM delivery_package WHERE id = ?", Boolean.class, packageId));
    }

    public void cancelPackage(PackageForUpdate source, UUID actorAccountId, Instant now) {
        int cancelled = jdbcTemplate.update("""
                UPDATE delivery_package
                SET cancelled_before_processing_at = ?,
                    cancelled_before_processing_by_account_id = ?,
                    version = version + 1,
                    updated_at = ?
                WHERE id = ? AND final_outcome IS NULL AND status = 'PENDING'
                  AND cancelled_before_processing_at IS NULL
                """, timestamp(now), actorAccountId, timestamp(now), source.packageId());
        if (cancelled != 1) {
            throw new IllegalStateException("Le colis n'a pas pu être annulé.");
        }
        int requestUpdated = jdbcTemplate.update("""
                UPDATE delivery_request
                SET version = version + 1, updated_at = ?
                WHERE id = ?
                """, timestamp(now), source.deliveryRequestId());
        if (requestUpdated != 1) {
            throw new IllegalStateException("La demande du colis annulé est introuvable.");
        }
        jdbcTemplate.update("""
                UPDATE delivery_request request
                SET cancelled_before_processing_at = ?,
                    cancelled_before_processing_by_account_id = ?,
                    updated_at = ?
                WHERE request.id = ?
                  AND NOT EXISTS (
                      SELECT 1 FROM delivery_package package
                      WHERE package.delivery_request_id = request.id
                        AND package.cancelled_before_processing_at IS NULL
                  )
                """, timestamp(now), actorAccountId, timestamp(now), source.deliveryRequestId());
        insertDeliveryEvent(source, "PACKAGE_CANCELLED_BEFORE_PROCESSING", null, "CANCELLED",
                actorAccountId, null, now);
    }

    public void updateOutcome(
            PackageForUpdate source,
            DeliveryPackageOutcome outcome,
            Long actualCollectedAriary,
            CourierSnapshot actualCourier,
            String note,
            UUID actorAccountId,
            Instant now) {
        jdbcTemplate.update("""
                UPDATE delivery_package
                SET final_outcome = ?,
                    actual_collected_ariary = ?,
                    outcome_note = ?,
                    outcome_recorded_at = ?,
                    outcome_recorded_by_account_id = ?,
                    actual_delivery_courier_id = ?,
                    actual_delivery_courier_name = ?,
                    actual_delivery_courier_contact = ?,
                    actual_delivery_vehicle_type = ?,
                    follow_up_outcome = NULL, follow_up_courier_id = NULL,
                    follow_up_courier_name = NULL, follow_up_courier_contact = NULL,
                    return_completed_at = CASE
                        WHEN ? = 'RETURN_TO_SENDER' THEN return_completed_at ELSE NULL END,
                    return_completed_by_account_id = CASE
                        WHEN ? = 'RETURN_TO_SENDER' THEN return_completed_by_account_id ELSE NULL END,
                    version = version + 1,
                    updated_at = ?
                WHERE id = ?
                """,
                outcome.name(), actualCollectedAriary, note,
                timestamp(now), actorAccountId,
                actualCourier == null ? null : actualCourier.courierId(),
                actualCourier == null ? null : actualCourier.name(),
                actualCourier == null ? null : actualCourier.contact(),
                actualCourier == null ? null : actualCourier.vehicleType(),
                outcome.name(), outcome.name(), timestamp(now), source.packageId());
        insertDeliveryEvent(
                source,
                "PACKAGE_OUTCOME_RECORDED",
                source.finalOutcome() == null ? source.technicalStatus().name() : source.finalOutcome().name(),
                outcome.name(),
                actorAccountId,
                "{\"actualCollectedAriary\":" + (actualCollectedAriary == null ? "null" : actualCollectedAriary)
                        + ",\"actualCourierId\":"
                        + (actualCourier == null ? "null" : "\"" + actualCourier.courierId() + "\"")
                        + ",\"actualCourierName\":"
                        + jsonString(actualCourier == null ? null : actualCourier.name())
                        + ",\"actualCourierContact\":"
                        + jsonString(actualCourier == null ? null : actualCourier.contact())
                        + ",\"actualCourierVehicleType\":"
                        + jsonString(actualCourier == null ? null : actualCourier.vehicleType())
                        + "}",
                now, actualCourier);
    }

    public Optional<CourierSnapshot> findCourierSnapshot(UUID courierId) {
        return jdbcTemplate.query("""
                SELECT id, name, contact, vehicle_type
                FROM courier_profile
                WHERE id = ?
                """, (resultSet, rowNumber) -> new CourierSnapshot(
                resultSet.getObject("id", UUID.class),
                resultSet.getString("name"),
                resultSet.getString("contact"),
                resultSet.getString("vehicle_type")), courierId).stream().findFirst();
    }

    /** The closed accounting outcome, amounts and actual courier must remain untouched. */
    public void changeFollowUp(PackageForUpdate source, DeliveryPackageOutcome target,
            CourierSnapshot holder, UUID actorAccountId, Instant now) {
        jdbcTemplate.update("""
                UPDATE delivery_package
                SET follow_up_outcome = ?,
                    follow_up_courier_id = COALESCE(?, follow_up_courier_id),
                    follow_up_courier_name = COALESCE(?, follow_up_courier_name),
                    follow_up_courier_contact = CASE WHEN ? THEN ? ELSE follow_up_courier_contact END,
                    version = version + 1, updated_at = ?
                WHERE id = ?
                """, target.name(), holder == null ? null : holder.courierId(),
                holder == null ? null : holder.name(), holder != null, holder == null ? null : holder.contact(),
                timestamp(now), source.packageId());
        insertDeliveryEvent(source, "PACKAGE_FOLLOW_UP_CHANGED", source.effectiveFollowUp().name(),
                target.name(), actorAccountId, "{\"holderCourierId\":"
                        + jsonString(holder == null ? null : holder.courierId().toString()) + "}", now, holder);
    }

    public void markReturnCompleted(PackageForUpdate source, UUID actorAccountId, Instant now) {
        // A postponed parcel can come back to the seller after its original report was closed.
        // In that case even the physical return timestamp belongs to the follow-up alone.
        String update = source.finalOutcome() == DeliveryPackageOutcome.POSTPONED ? """
                UPDATE delivery_package
                SET follow_up_return_completed_at = ?, follow_up_return_completed_by_account_id = ?,
                    version = version + 1, updated_at = ?
                WHERE id = ? AND follow_up_outcome = 'RETURN_TO_SENDER'
                  AND follow_up_return_completed_at IS NULL
                """ : """
                UPDATE delivery_package
                SET return_completed_at = ?, return_completed_by_account_id = ?,
                    version = version + 1, updated_at = ?
                WHERE id = ? AND final_outcome = 'RETURN_TO_SENDER'
                  AND return_completed_at IS NULL
                """;
        if (jdbcTemplate.update(update, timestamp(now), actorAccountId, timestamp(now), source.packageId()) != 1) {
            throw new IllegalStateException("Le retour de ce colis n’a pas pu être confirmé.");
        }
        insertDeliveryEvent(
                source, "PACKAGE_RETURN_COMPLETED", "RETURN_TO_SENDER", "RETURN_TO_SENDER",
                actorAccountId, "{\"returnCompleted\":true}", now);
    }

    public int incompleteDayPackageCount(LocalDate serviceDate) {
        Integer count = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM delivery_package package
                JOIN delivery_request request ON request.id = package.delivery_request_id
                LEFT JOIN dispatch_plan plan ON plan.id = package.dispatch_plan_id
                WHERE package.cancelled_before_processing_at IS NULL
                  AND ((plan.service_date = ?
                        AND plan.status IN ('READY', 'READY_WITH_WARNINGS')
                        AND plan.lifecycle_status = 'ACTIVE')
                       OR (request.requested_date = ? AND request.request_kind = 'EXPRESS'
                           AND request.express_status IN ('CONFIRMED', 'COMPLETED')))
                  AND package.final_outcome IS NULL
                """, Integer.class, Date.valueOf(serviceDate), Date.valueOf(serviceDate));
        return count == null ? 0 : count;
    }

    public int pendingExpressRequestCount(LocalDate serviceDate) {
        Integer count = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM delivery_request
                WHERE requested_date = ? AND request_kind = 'EXPRESS'
                  AND express_status = 'PENDING' AND cancelled_before_processing_at IS NULL
                """, Integer.class, Date.valueOf(serviceDate));
        return count == null ? 0 : count;
    }

    public int undispatchedNormalPackageCount(LocalDate serviceDate) {
        Integer count = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM delivery_package package
                JOIN delivery_request request ON request.id = package.delivery_request_id
                WHERE request.requested_date = ?
                  AND request.request_kind = 'NORMAL'
                  AND package.cancelled_before_processing_at IS NULL
                  AND (package.final_outcome IS NULL OR package.final_outcome NOT IN ('CANCELLED', 'OMITTED'))
                  AND (package.status <> 'DISPATCHED' OR package.dispatch_plan_id IS NULL)
                """, Integer.class, Date.valueOf(serviceDate));
        return count == null ? 0 : count;
    }

    public int missingActualCourierDayPackageCount(LocalDate serviceDate) {
        Integer count = jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM delivery_package package
                JOIN delivery_request request ON request.id = package.delivery_request_id
                LEFT JOIN dispatch_plan plan ON plan.id = package.dispatch_plan_id
                WHERE ((plan.service_date = ?
                        AND plan.status IN ('READY', 'READY_WITH_WARNINGS')
                        AND plan.lifecycle_status = 'ACTIVE')
                       OR (request.requested_date = ? AND request.request_kind = 'EXPRESS'
                           AND request.express_status IN ('CONFIRMED', 'COMPLETED')))
                  AND package.final_outcome IN ('DELIVERED', 'RETURN_TO_SENDER')
                  AND package.actual_delivery_courier_id IS NULL
                """, Integer.class, Date.valueOf(serviceDate), Date.valueOf(serviceDate));
        return count == null ? 0 : count;
    }

    public OperationDay close(OperationDay day, UUID actorAccountId, Instant now) {
        int nextRevision = Math.addExact(day.closureRevision(), 1);
        jdbcTemplate.update("""
                UPDATE delivery_operation_day
                SET status = 'CLOSED', closure_revision = ?,
                    admissions_closed_at = COALESCE(admissions_closed_at, ?),
                    closed_at = ?, closed_by_account_id = ?,
                    version = version + 1, updated_at = ?
                WHERE service_date = ?
                  AND ((status = 'DISPATCHED' AND dispatch_plan_id IS NOT NULL)
                       OR (status = 'OPEN' AND dispatch_plan_id IS NULL))
                  AND version = ?
                """, nextRevision, timestamp(now), timestamp(now), actorAccountId, timestamp(now),
                Date.valueOf(day.serviceDate()), day.version());
        snapshotClients(day.serviceDate(), nextRevision, now);
        insertDayEvent(day.serviceDate(), "DAY_CLOSED", actorAccountId,
                "{\"closureRevision\":" + nextRevision + "}", now);
        return lockDay(day.serviceDate()).orElseThrow();
    }

    public OperationDay reopen(
            OperationDay day,
            UUID actorAccountId,
            String reason,
            Instant now) {
        jdbcTemplate.update("""
                UPDATE delivery_operation_day
                SET status = CASE WHEN dispatch_plan_id IS NULL THEN 'OPEN' ELSE 'DISPATCHED' END,
                    admissions_closed_at = CASE
                        WHEN dispatch_plan_id IS NULL THEN NULL ELSE admissions_closed_at END,
                    reopened_at = ?, reopened_by_account_id = ?, reopen_reason = ?,
                    version = version + 1, updated_at = ?
                WHERE service_date = ? AND status = 'CLOSED' AND version = ?
                """, timestamp(now), actorAccountId, reason, timestamp(now),
                Date.valueOf(day.serviceDate()), day.version());
        insertDayEvent(day.serviceDate(), "DAY_REOPENED", actorAccountId,
                "{\"reason\":\"" + jsonEscape(reason) + "\"}", now);
        return lockDay(day.serviceDate()).orElseThrow();
    }

    public LocalDate serviceDate(UUID dispatchPlanId) {
        return jdbcTemplate.queryForObject(
                "SELECT service_date FROM dispatch_plan WHERE id = ?",
                LocalDate.class,
                dispatchPlanId);
    }

    public boolean hasCarriedForwardSuccessor(UUID packageId) {
        Integer count = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM delivery_package
                WHERE carried_forward_from_package_id = ?
                """, Integer.class, packageId);
        return count != null && count > 0;
    }

    public CarryForwardIds insertCarryForward(
            PackageForUpdate source,
            ConfirmedLocation pickup,
            LocalDate targetDate,
            SettingsSnapshot settings,
            int currentCapacity,
            UUID actorAccountId,
            Instant now) {
        UUID requestId = UUID.randomUUID();
        UUID packageId = UUID.randomUUID();
        int projected = Math.addExact(currentCapacity, 1);
        jdbcTemplate.update("""
                INSERT INTO delivery_request (
                    id, owner_account_id, created_by_account_id, request_kind, requested_date,
                    pickup_label, pickup_query, pickup_latitude, pickup_longitude,
                    capacity_limit_snapshot, capacity_current_snapshot,
                    capacity_requested_snapshot, capacity_projected_snapshot,
                    capacity_overflow_warning, capacity_overflow_accepted,
                    status, version, created_at, updated_at
                ) VALUES (?, ?, ?, 'NORMAL', ?, ?, ?, ?, ?, ?, ?, 1, ?, FALSE, FALSE, 'PENDING', 0, ?, ?)
                """,
                requestId, source.ownerAccountId(), actorAccountId, Date.valueOf(targetDate),
                pickup.label(), pickup.query(), pickup.latitude(), pickup.longitude(),
                settings.dailyPackageLimit(), currentCapacity, projected,
                timestamp(now), timestamp(now));
        jdbcTemplate.update("""
                INSERT INTO delivery_package (
                    id, delivery_request_id, sequence_number,
                    recipient_name, faritra,
                    destination_label, destination_query,
                    destination_latitude, destination_longitude,
                    contact, amount_to_collect_ariary, mobile_money_paid,
                    desired_delivery_time, desired_delivery_end_time, delivery_time_preference,
                    pricing_zone_id, pricing_zone_name, delivery_fee_ariary,
                    final_delivery_fee_ariary, delivery_fee_override_reason,
                    delivery_fee_overridden_at, delivery_fee_overridden_by_account_id,
                    distance_from_center_meters, pricing_distance_mode, pricing_zone_max_distance_meters,
                    pricing_policy_version, pricing_policy_id,
                    base_delivery_fee_ariary, weight_surcharge_ariary, time_surcharge_ariary,
                    effective_weight_kg, weight_source,
                    status, unassigned_reason,
                    final_outcome, actual_collected_ariary, outcome_note,
                    outcome_recorded_at, outcome_recorded_by_account_id,
                    return_completed_at, return_completed_by_account_id,
                    carried_forward_from_package_id, dispatch_plan_id, priority_at,
                    version, created_at, updated_at, collect_delivery_fee_from_seller
                ) VALUES (
                    ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    'PENDING', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                    ?, NULL, ?, 0, ?, ?,
                    (SELECT collect_delivery_fee_from_seller FROM delivery_package WHERE id = ?)
                )
                """,
                packageId, requestId,
                source.recipientName(), source.faritra(),
                source.destination().label(), source.destination().query(),
                source.destination().latitude(), source.destination().longitude(),
                source.contact(), source.amountToCollectAriary(), source.mobileMoneyPaid(),
                source.desiredDeliveryTime(),
                source.desiredDeliveryEndTime(), source.deliveryTimePreference().name(),
                source.pricingZoneId(), source.pricingZoneName(), source.deliveryFeeAriary(),
                source.finalDeliveryFeeAriary(), source.deliveryFeeOverrideReason(),
                timestamp(source.deliveryFeeOverriddenAt()), source.deliveryFeeOverriddenByAccountId(),
                source.distanceFromCenterMeters(),
                source.pricingDistanceMode() == null ? null : source.pricingDistanceMode().name(),
                source.pricingZoneMaxDistanceMeters(),
                source.pricingPolicyVersion(), source.pricingPolicyId(),
                source.baseDeliveryFeeAriary(), source.weightSurchargeAriary(),
                source.timeSurchargeAriary(),
                source.effectiveWeightKg(), source.weightSource().name(),
                source.packageId(), timestamp(source.priorityAt()), timestamp(now), timestamp(now), source.packageId());
        jdbcTemplate.update("""
                UPDATE delivery_request SET pickup_time = (SELECT pickup_time FROM delivery_request WHERE id = ?),
                    pickup_contact = (SELECT pickup_contact FROM delivery_request WHERE id = ?),
                    pickup_note = (SELECT pickup_note FROM delivery_request WHERE id = ?) WHERE id = ?
                """, source.deliveryRequestId(), source.deliveryRequestId(), source.deliveryRequestId(), requestId);
        jdbcTemplate.update("""
                UPDATE delivery_package SET delivery_comment = (SELECT delivery_comment FROM delivery_package WHERE id = ?),
                    package_content = (SELECT package_content FROM delivery_package WHERE id = ?) WHERE id = ?
                """, source.packageId(), source.packageId(), packageId);
        jdbcTemplate.update("""
                INSERT INTO delivery_event (
                    id, delivery_request_id, delivery_package_id, event_type,
                    from_status, to_status, actor_account_id, payload_json, created_at
                ) VALUES (?, ?, ?, 'DELIVERY_REQUEST_CARRIED_FORWARD', NULL, 'PENDING', ?, ?, ?)
                """, UUID.randomUUID(), requestId, packageId, actorAccountId,
                "{\"sourcePackageId\":\"" + source.packageId() + "\"}", timestamp(now));
        insertDeliveryEvent(
                source, "PACKAGE_CARRIED_FORWARD", "POSTPONED", "POSTPONED", actorAccountId,
                "{\"newPackageId\":\"" + packageId + "\",\"targetDate\":\"" + targetDate + "\"}", now);
        return new CarryForwardIds(requestId, packageId, targetDate);
    }

    public void insertDayEvent(
            LocalDate serviceDate,
            String eventType,
            UUID actorAccountId,
            String payloadJson,
            Instant now) {
        jdbcTemplate.update("""
                INSERT INTO delivery_operation_day_event (
                    id, service_date, event_type, actor_account_id, payload_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """, UUID.randomUUID(), Date.valueOf(serviceDate), eventType,
                actorAccountId, payloadJson, timestamp(now));
    }

    private void snapshotClients(LocalDate date, int revision, Instant now) {
        jdbcTemplate.update("""
                INSERT INTO delivery_operation_client_snapshot (
                    service_date, closure_revision, account_id, display_name, phone, created_at, facebook_name, facebook_url
                )
                SELECT ?, ?, account.id, account.display_name, account.phone, ?, profile.facebook_name, profile.facebook_url
                FROM app_account account
                LEFT JOIN client_profile profile ON profile.account_id = account.id
                WHERE EXISTS (
                    SELECT 1
                    FROM delivery_request request
                    JOIN delivery_package package ON package.delivery_request_id = request.id
                    WHERE request.owner_account_id = account.id
                      AND (package.dispatch_plan_id IN (
                               SELECT plan.id FROM dispatch_plan plan
                               WHERE plan.service_date = ?
                                 AND plan.status IN ('READY', 'READY_WITH_WARNINGS')
                                 AND plan.lifecycle_status = 'ACTIVE'
                           )
                           OR (request.requested_date = ? AND package.final_outcome IN ('CANCELLED', 'OMITTED'))
                           OR (request.requested_date = ? AND request.request_kind = 'EXPRESS'
                               AND request.express_status IN ('CONFIRMED', 'COMPLETED')))
                      AND package.cancelled_before_processing_at IS NULL
                )
                """, Date.valueOf(date), revision, timestamp(now),
                Date.valueOf(date), Date.valueOf(date), Date.valueOf(date));
    }

    private void insertDeliveryEvent(
            PackageForUpdate source,
            String eventType,
            String fromStatus,
            String toStatus,
            UUID actorAccountId,
            String payload,
            Instant now) {
        insertDeliveryEvent(source, eventType, fromStatus, toStatus, actorAccountId, payload, now, null);
    }

    private void insertDeliveryEvent(PackageForUpdate source, String eventType, String fromStatus, String toStatus,
            UUID actorAccountId, String payload, Instant now, CourierSnapshot courier) {
        jdbcTemplate.update("""
                INSERT INTO delivery_event (
                    id, delivery_request_id, delivery_package_id, event_type,
                    from_status, to_status, actor_account_id, payload_json, created_at, holder_id, holder_name, actor_name
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT display_name FROM app_account WHERE id = ?))
                """, UUID.randomUUID(), source.deliveryRequestId(), source.packageId(), eventType,
                fromStatus, toStatus, actorAccountId, payload, timestamp(now),
                courier == null ? null : courier.courierId(), courier == null ? null : courier.name(), actorAccountId);
    }

    private OperationDay mapDay(ResultSet resultSet) throws SQLException {
        return new OperationDay(
                resultSet.getObject("service_date", LocalDate.class),
                OperationDayStatus.valueOf(resultSet.getString("status")),
                instant(resultSet, "admissions_closed_at"),
                resultSet.getObject("dispatch_plan_id", UUID.class),
                resultSet.getInt("closure_revision"),
                instant(resultSet, "closed_at"),
                resultSet.getObject("closed_by_account_id", UUID.class),
                instant(resultSet, "reopened_at"),
                resultSet.getObject("reopened_by_account_id", UUID.class),
                resultSet.getString("reopen_reason"),
                resultSet.getLong("version"),
                instant(resultSet, "created_at"),
                instant(resultSet, "updated_at"));
    }

    private DailyPackageRecord mapDailyPackage(ResultSet resultSet, int rowNumber) throws SQLException {
        String finalOutcome = resultSet.getString("final_outcome");
        return new DailyPackageRecord(
                resultSet.getObject("package_id", UUID.class),
                resultSet.getObject("delivery_request_id", UUID.class),
                resultSet.getObject("owner_account_id", UUID.class),
                resultSet.getString("owner_display_name"),
                resultSet.getString("owner_phone"),
                DeliveryRequestKind.valueOf(resultSet.getString("request_kind")),
                resultSet.getObject("requested_date", LocalDate.class),
                location(resultSet, "pickup"),
                resultSet.getInt("sequence_number"),
                resultSet.getString("recipient_name"),
                resultSet.getBoolean("faritra"),
                location(resultSet, "destination"),
                resultSet.getString("contact"),
                resultSet.getLong("amount_to_collect_ariary"),
                resultSet.getBoolean("mobile_money_paid"),
                resultSet.getObject("pricing_zone_id", UUID.class),
                resultSet.getString("pricing_zone_name"),
                nullableLong(resultSet, "delivery_fee_ariary"),
                nullableLong(resultSet, "distance_from_center_meters"),
                pricingDistanceMode(resultSet),
                nullableLong(resultSet, "final_delivery_fee_ariary"),
                resultSet.getString("delivery_fee_override_reason"),
                instant(resultSet, "delivery_fee_overridden_at"),
                resultSet.getLong("delivery_fee_version"),
                DeliveryPackageStatus.valueOf(resultSet.getString("status")),
                resultSet.getString("unassigned_reason"),
                finalOutcome == null ? null : DeliveryPackageOutcome.valueOf(finalOutcome),
                nullableLong(resultSet, "actual_collected_ariary"),
                resultSet.getString("outcome_note"),
                instant(resultSet, "outcome_recorded_at"),
                instant(resultSet, "return_completed_at"),
                resultSet.getObject("carried_forward_from_package_id", UUID.class),
                resultSet.getObject("carried_forward_to_package_id", UUID.class),
                resultSet.getObject("dispatch_plan_id", UUID.class),
                resultSet.getObject("distributor_courier_id", UUID.class),
                resultSet.getString("distributor_courier_name"),
                resultSet.getObject("actual_delivery_courier_id", UUID.class),
                resultSet.getString("actual_delivery_courier_name"),
                resultSet.getString("actual_delivery_courier_contact"),
                resultSet.getString("actual_delivery_vehicle_type"),
                instant(resultSet, "estimated_delivery_at"),
                instant(resultSet, "priority_at"),
                resultSet.getLong("version"),
                resultSet.getObject("desired_delivery_time", LocalTime.class),
                resultSet.getObject("desired_delivery_end_time", LocalTime.class),
                DeliveryTimePreference.valueOf(resultSet.getString("delivery_time_preference")),
                resultSet.getObject("pickup_time", LocalTime.class), resultSet.getString("pickup_contact"),
                resultSet.getString("pickup_note"), resultSet.getString("delivery_comment"), resultSet.getString("package_content"), resultSet.getString("seller_page_name"),
                followUpOutcome(resultSet), resultSet.getObject("follow_up_courier_id", UUID.class),
                resultSet.getString("follow_up_courier_name"), resultSet.getString("follow_up_courier_contact"),
                instant(resultSet, "follow_up_return_completed_at"));
    }

    private DeliveryPackageOutcome followUpOutcome(ResultSet resultSet) throws SQLException {
        String value = resultSet.getString("follow_up_outcome");
        return value == null ? null : DeliveryPackageOutcome.valueOf(value);
    }

    private PackageForUpdate mapPackageForUpdate(ResultSet resultSet) throws SQLException {
        String finalOutcome = resultSet.getString("final_outcome");
        return new PackageForUpdate(
                resultSet.getObject("id", UUID.class),
                resultSet.getObject("delivery_request_id", UUID.class),
                resultSet.getObject("owner_account_id", UUID.class),
                resultSet.getObject("requested_date", LocalDate.class),
                DeliveryRequestKind.valueOf(resultSet.getString("request_kind")),
                resultSet.getInt("sequence_number"),
                resultSet.getString("recipient_name"),
                resultSet.getBoolean("faritra"),
                new ConfirmedLocation(
                        resultSet.getString("destination_label"),
                        resultSet.getString("destination_query"),
                        resultSet.getDouble("destination_latitude"),
                        resultSet.getDouble("destination_longitude")),
                resultSet.getString("contact"),
                resultSet.getLong("amount_to_collect_ariary"),
                resultSet.getBoolean("mobile_money_paid"),
                resultSet.getObject("desired_delivery_time", LocalTime.class),
                resultSet.getObject("desired_delivery_end_time", LocalTime.class),
                DeliveryTimePreference.valueOf(resultSet.getString("delivery_time_preference")),
                resultSet.getObject("pricing_zone_id", UUID.class),
                resultSet.getString("pricing_zone_name"),
                nullableLong(resultSet, "delivery_fee_ariary"),
                coalesce(
                        nullableLong(resultSet, "final_delivery_fee_ariary"),
                        nullableLong(resultSet, "delivery_fee_ariary")),
                resultSet.getString("delivery_fee_override_reason"),
                instant(resultSet, "delivery_fee_overridden_at"),
                resultSet.getObject("delivery_fee_overridden_by_account_id", UUID.class),
                resultSet.getLong("delivery_fee_version"),
                nullableLong(resultSet, "distance_from_center_meters"),
                pricingDistanceMode(resultSet),
                nullableLong(resultSet, "pricing_zone_max_distance_meters"),
                nullableLong(resultSet, "pricing_policy_version"),
                resultSet.getObject("pricing_policy_id", Short.class),
                nullableLong(resultSet, "base_delivery_fee_ariary"),
                nullableLong(resultSet, "weight_surcharge_ariary"),
                nullableLong(resultSet, "time_surcharge_ariary"),
                resultSet.getBigDecimal("effective_weight_kg"),
                PackageWeightSource.valueOf(resultSet.getString("weight_source")),
                DeliveryPackageStatus.valueOf(resultSet.getString("status")),
                finalOutcome == null ? null : DeliveryPackageOutcome.valueOf(finalOutcome),
                nullableLong(resultSet, "actual_collected_ariary"),
                resultSet.getObject("actual_delivery_courier_id", UUID.class),
                resultSet.getString("actual_delivery_courier_name"),
                resultSet.getString("actual_delivery_courier_contact"),
                resultSet.getString("actual_delivery_vehicle_type"),
                instant(resultSet, "return_completed_at"),
                resultSet.getString("outcome_note"), followUpOutcome(resultSet),
                instant(resultSet, "follow_up_return_completed_at"),
                resultSet.getObject("dispatch_plan_id", UUID.class),
                instant(resultSet, "priority_at"),
                resultSet.getLong("version"));
    }

    private ConfirmedLocation location(ResultSet resultSet, String prefix) throws SQLException {
        return new ConfirmedLocation(
                resultSet.getString(prefix + "_label"),
                resultSet.getString(prefix + "_query"),
                resultSet.getDouble(prefix + "_latitude"),
                resultSet.getDouble(prefix + "_longitude"));
    }

    private Long nullableLong(ResultSet resultSet, String column) throws SQLException {
        long value = resultSet.getLong(column);
        return resultSet.wasNull() ? null : value;
    }

    private PricingDistanceMode pricingDistanceMode(ResultSet resultSet) throws SQLException {
        String value = resultSet.getString("pricing_distance_mode");
        return value == null ? null : PricingDistanceMode.valueOf(value);
    }

    private Long coalesce(Long preferred, Long fallback) {
        return preferred == null ? fallback : preferred;
    }

    private Instant instant(ResultSet resultSet, String column) throws SQLException {
        Timestamp value = resultSet.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }

    private Timestamp timestamp(Instant value) {
        return value == null ? null : Timestamp.from(value);
    }

    private String jsonEscape(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"")
                .replace("\n", "\\n").replace("\r", "\\r");
    }

    private String jsonString(String value) {
        return value == null ? "null" : "\"" + jsonEscape(value) + "\"";
    }

    public record SettingsSnapshot(int dailyPackageLimit, BigDecimal defaultPackageWeightKg) {
    }

    public record CarryForwardIds(UUID requestId, UUID packageId, LocalDate requestedDate) {
    }

    public record PostponedPackage(LocalDate serviceDate, DailyPackageRecord deliveryPackage,
            UUID suggestedHolderCourierId, String suggestedHolderCourierName) {
    }

    public record SellerReturn(LocalDate serviceDate, DailyPackageRecord deliveryPackage, boolean reportClosed) {
    }

    public record ReturnHistory(List<SellerReturn> items, long totalElements) {
    }

    public record CourierSnapshot(UUID courierId, String name, String contact, String vehicleType) {
    }

    public record DeliveryFeeRecord(
            UUID packageId,
            Long calculatedFeeAriary,
            Long finalFeeAriary,
            String overrideReason,
            Instant overriddenAt,
            UUID overriddenByAccountId,
            long feeVersion,
            long version) {
    }

    public record PackageForUpdate(
            UUID packageId,
            UUID deliveryRequestId,
            UUID ownerAccountId,
            LocalDate requestedDate,
            DeliveryRequestKind requestKind,
            int sequenceNumber,
            String recipientName,
            boolean faritra,
            ConfirmedLocation destination,
            String contact,
            long amountToCollectAriary,
            boolean mobileMoneyPaid,
            LocalTime desiredDeliveryTime,
            LocalTime desiredDeliveryEndTime,
            DeliveryTimePreference deliveryTimePreference,
            UUID pricingZoneId,
            String pricingZoneName,
            Long deliveryFeeAriary,
            Long finalDeliveryFeeAriary,
            String deliveryFeeOverrideReason,
            Instant deliveryFeeOverriddenAt,
            UUID deliveryFeeOverriddenByAccountId,
            long deliveryFeeVersion,
            Long distanceFromCenterMeters,
            PricingDistanceMode pricingDistanceMode,
            Long pricingZoneMaxDistanceMeters,
            Long pricingPolicyVersion,
            Short pricingPolicyId,
            Long baseDeliveryFeeAriary,
            Long weightSurchargeAriary,
            Long timeSurchargeAriary,
            BigDecimal effectiveWeightKg,
            PackageWeightSource weightSource,
            DeliveryPackageStatus technicalStatus,
            DeliveryPackageOutcome finalOutcome,
            Long actualCollectedAriary,
            UUID actualCourierId,
            String actualCourierName,
            String actualCourierContact,
            String actualCourierVehicleType,
            Instant returnCompletedAt,
            String outcomeNote,
            DeliveryPackageOutcome followUpOutcome,
            Instant followUpReturnCompletedAt,
            UUID dispatchPlanId,
            Instant priorityAt,
            long version) {
        public DeliveryPackageOutcome effectiveFollowUp() {
            return followUpOutcome == null ? finalOutcome : followUpOutcome;
        }

        public boolean returnCompleted() {
            return returnCompletedAt != null || followUpReturnCompletedAt != null;
        }
    }
}
