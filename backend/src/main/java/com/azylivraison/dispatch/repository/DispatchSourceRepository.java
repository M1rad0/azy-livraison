package com.azylivraison.dispatch.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.azylivraison.dispatch.domain.DispatchSourcePackage;
import com.azylivraison.planning.domain.Location;
import com.azylivraison.pricing.domain.DeliveryPricingSnapshot;
import com.azylivraison.pricing.domain.PricingDistanceMode;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class DispatchSourceRepository {

    private static final String SELECT_PENDING = """
            SELECT p.id AS package_id,
                   p.delivery_request_id,
                   dr.owner_account_id,
                   CASE WHEN NULLIF(page.facebook_name, '') IS NULL THEN a.display_name
                        ELSE CONCAT(page.facebook_name, ' · ', a.display_name) END AS service_client_name, page.facebook_name,
                   dr.requested_date,
                   dr.pickup_label, dr.pickup_query,
                   dr.pickup_latitude, dr.pickup_longitude,
                   dr.pickup_time, COALESCE(NULLIF(dr.pickup_contact, ''), a.phone) AS pickup_contact,
                   dr.pickup_note, p.delivery_comment, p.package_content,
                   p.recipient_name, p.faritra,
                   p.destination_label, p.destination_query,
                   p.destination_latitude, p.destination_longitude,
                   p.contact, p.amount_to_collect_ariary, p.mobile_money_paid, p.collect_delivery_fee_from_seller,
                   p.pricing_zone_id, p.pricing_zone_name, p.delivery_fee_ariary,
                   p.final_delivery_fee_ariary, p.held_by_courier_id,
                   COALESCE(p.follow_up_outcome, p.final_outcome) AS final_outcome,
                   p.distance_from_center_meters, p.pricing_distance_mode,
                   p.pricing_zone_max_distance_meters,
                   p.pricing_policy_version, p.pricing_policy_id,
                   p.base_delivery_fee_ariary, p.weight_surcharge_ariary,
                   p.time_surcharge_ariary,
                   p.effective_weight_kg,
                   p.desired_delivery_time, p.desired_delivery_end_time, p.delivery_time_preference
            FROM delivery_package p
            JOIN delivery_request dr ON dr.id = p.delivery_request_id
            JOIN app_account a ON a.id = dr.owner_account_id
            LEFT JOIN client_profile page ON page.account_id = a.id
            LEFT JOIN dispatch_package_reservation reservation
                   ON reservation.delivery_package_id = p.id
            WHERE p.status = 'PENDING'
              AND p.final_outcome IS NULL
              AND dr.requested_date = :serviceDate
              AND dr.request_kind = 'NORMAL'
              AND dr.cancelled_before_processing_at IS NULL
              AND p.cancelled_before_processing_at IS NULL
              AND reservation.delivery_package_id IS NULL
            """;

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public DispatchSourceRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public void lockAdmissionGate() {
        jdbcTemplate.getJdbcTemplate().queryForObject("""
                SELECT id FROM operational_settings WHERE id = 1 FOR UPDATE
                """, Integer.class);
    }

    public boolean hasUnresolvedCollections(LocalDate date) {
        return com.azylivraison.delivery.repository.CollectionPeriodRepository.isClosed(jdbcTemplate.getJdbcTemplate(), date)
                && Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                    SELECT EXISTS (SELECT 1 FROM delivery_package p
                        JOIN delivery_request r ON r.id = p.delivery_request_id
                        WHERE r.requested_date = :date AND r.request_kind = 'NORMAL'
                          AND r.cancelled_before_processing_at IS NULL AND p.cancelled_before_processing_at IS NULL
                          AND p.status = 'PENDING' AND p.final_outcome IS NULL AND p.held_by_courier_id IS NULL)
                    """, new MapSqlParameterSource("date", date), Boolean.class));
    }

    public List<DispatchSourcePackage> findPending(LocalDate serviceDate) {
        return findPending(serviceDate, null);
    }

    /** Live briefing details include operational follow-up, without changing the closed outcome or plan snapshots. */
    public List<DispatchSourcePackage> findCurrentByIds(List<UUID> packageIds) {
        if (packageIds.isEmpty()) return List.of();
        String current = SELECT_PENDING.substring(0, SELECT_PENDING.indexOf("WHERE p.status"));
        return jdbcTemplate.query(current + " WHERE p.id IN (:packageIds)",
                new MapSqlParameterSource("packageIds", packageIds), (rs, row) -> map(rs));
    }

    public List<DispatchSourcePackage> findPending(LocalDate serviceDate, List<UUID> packageIds) {
        MapSqlParameterSource parameters = new MapSqlParameterSource("serviceDate", serviceDate);
        String selection = "";
        if (packageIds != null) {
            parameters.addValue("packageIds", packageIds);
            selection = " AND p.id IN (:packageIds)";
        }
        return jdbcTemplate.query(
                SELECT_PENDING + selection
                        + " ORDER BY p.priority_at, dr.requested_date, dr.created_at, p.sequence_number, p.id",
                parameters,
                (resultSet, rowNumber) -> map(resultSet));
    }

    public void markAssigned(UUID dispatchPlanId, List<UUID> packageIds) {
        if (packageIds.isEmpty()) return;
        int updated = jdbcTemplate.update("""
                UPDATE delivery_package
                SET status = 'DISPATCHED',
                    unassigned_reason = NULL,
                    dispatch_plan_id = :dispatchPlanId,
                    version = version + 1,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id IN (:packageIds)
                  AND EXISTS (
                      SELECT 1 FROM dispatch_package_reservation reservation
                      WHERE reservation.delivery_package_id = delivery_package.id
                        AND reservation.dispatch_plan_id = :dispatchPlanId
                  )
                """, Map.of("packageIds", packageIds, "dispatchPlanId", dispatchPlanId));
        if (updated != packageIds.size()) {
            throw new IllegalStateException("Tous les colis affectés n'étaient plus réservés par ce plan.");
        }
    }

    public void markUnassigned(UUID dispatchPlanId, Map<UUID, String> reasons) {
        for (Map.Entry<UUID, String> reason : reasons.entrySet()) {
            int updated = jdbcTemplate.update("""
                    UPDATE delivery_package
                    SET status = 'DISPATCHED',
                        unassigned_reason = :reason,
                        dispatch_plan_id = :dispatchPlanId,
                        version = version + 1,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = :packageId
                      AND EXISTS (
                          SELECT 1 FROM dispatch_package_reservation reservation
                          WHERE reservation.delivery_package_id = delivery_package.id
                            AND reservation.dispatch_plan_id = :dispatchPlanId
                      )
                    """, Map.of(
                            "reason", reason.getValue(),
                            "packageId", reason.getKey(),
                            "dispatchPlanId", dispatchPlanId));
            if (updated != 1) {
                throw new IllegalStateException("Un colis non affecté n'était plus réservé par ce plan.");
            }
        }
    }

    public void recomputeRequestStatuses(List<UUID> requestIds) {
        for (UUID requestId : requestIds.stream().distinct().toList()) {
            int updated = jdbcTemplate.update("""
                    UPDATE delivery_request
                    SET status = CASE
                            WHEN NOT EXISTS (
                                SELECT 1 FROM delivery_package p
                                WHERE p.delivery_request_id = delivery_request.id
                                  AND p.final_outcome IS NULL
                                  AND p.status <> 'DISPATCHED'
                            ) THEN 'DISPATCHED'
                            WHEN EXISTS (
                                SELECT 1 FROM delivery_package p
                                WHERE p.delivery_request_id = delivery_request.id
                                  AND p.status = 'DISPATCHED'
                                  AND p.final_outcome IS NULL
                            ) THEN 'PARTIALLY_DISPATCHED'
                            ELSE 'PENDING'
                        END,
                        version = version + 1,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = :requestId
                    """, Map.of("requestId", requestId));
            if (updated != 1) {
                throw new IllegalStateException("Une demande du plan est introuvable.");
            }
        }
    }

    private DispatchSourcePackage map(ResultSet resultSet) throws SQLException {
        return new DispatchSourcePackage(
                resultSet.getObject("package_id", UUID.class),
                resultSet.getObject("delivery_request_id", UUID.class),
                resultSet.getObject("owner_account_id", UUID.class),
                resultSet.getString("service_client_name"),
                resultSet.getObject("requested_date", LocalDate.class),
                new Location(
                        resultSet.getString("pickup_label"),
                        resultSet.getString("pickup_query"),
                        resultSet.getDouble("pickup_latitude"),
                        resultSet.getDouble("pickup_longitude")),
                resultSet.getString("recipient_name"),
                resultSet.getBoolean("faritra"),
                new Location(
                        resultSet.getString("destination_label"),
                        resultSet.getString("destination_query"),
                        resultSet.getDouble("destination_latitude"),
                        resultSet.getDouble("destination_longitude")),
                resultSet.getString("contact"),
                resultSet.getLong("amount_to_collect_ariary"),
                resultSet.getBoolean("mobile_money_paid"),
                new DeliveryPricingSnapshot(
                        resultSet.getObject("pricing_zone_id", UUID.class),
                        resultSet.getString("pricing_zone_name"),
                        nullableLong(resultSet, "delivery_fee_ariary"),
                        nullableLong(resultSet, "distance_from_center_meters"),
                        pricingDistanceMode(resultSet),
                        nullableLong(resultSet, "pricing_zone_max_distance_meters"),
                        nullableLong(resultSet, "pricing_policy_version"),
                        resultSet.getObject("pricing_policy_id", Short.class),
                        nullableLong(resultSet, "base_delivery_fee_ariary"),
                        nullableLong(resultSet, "weight_surcharge_ariary"),
                        nullableLong(resultSet, "time_surcharge_ariary")),
                resultSet.getBigDecimal("effective_weight_kg"),
                resultSet.getObject("desired_delivery_time", java.time.LocalTime.class),
                resultSet.getObject("desired_delivery_end_time", java.time.LocalTime.class),
                com.azylivraison.delivery.domain.DeliveryTimePreference.valueOf(resultSet.getString("delivery_time_preference")),
                resultSet.getBoolean("collect_delivery_fee_from_seller"),
                nullableLong(resultSet, "final_delivery_fee_ariary"),
                resultSet.getObject("held_by_courier_id", UUID.class),
                resultSet.getObject("pickup_time", java.time.LocalTime.class), resultSet.getString("pickup_contact"),
                resultSet.getString("pickup_note"), resultSet.getString("delivery_comment"), resultSet.getString("package_content"),
                resultSet.getString("final_outcome") == null ? null
                        : com.azylivraison.delivery.domain.DeliveryPackageOutcome.valueOf(resultSet.getString("final_outcome")),
                resultSet.getString("facebook_name"));
    }

    private Long nullableLong(ResultSet resultSet, String column) throws SQLException {
        long value = resultSet.getLong(column);
        return resultSet.wasNull() ? null : value;
    }

    private PricingDistanceMode pricingDistanceMode(ResultSet resultSet) throws SQLException {
        String value = resultSet.getString("pricing_distance_mode");
        return value == null ? null : PricingDistanceMode.valueOf(value);
    }
}
