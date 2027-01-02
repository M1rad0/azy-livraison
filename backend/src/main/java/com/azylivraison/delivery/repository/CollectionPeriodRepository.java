package com.azylivraison.delivery.repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class CollectionPeriodRepository {
    private final JdbcTemplate jdbc;

    public CollectionPeriodRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Period(long revision, boolean closed, Instant changedAt, String changedBy) {}
    public record Parcel(UUID id, long version, UUID requestId, String seller, String sellerPageName, String pickup,
            String pickupContact, String pickupTime, String pickupNote, String recipient, String destination,
            String content, UUID holderId, String holder, Instant collectedAt, boolean editable) {}

    public static boolean isClosed(JdbcTemplate jdbc, LocalDate date) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT COALESCE((SELECT closed FROM delivery_collection_period_event
                    WHERE service_date = ? ORDER BY revision DESC LIMIT 1), FALSE)
                """, Boolean.class, date));
    }

    public Period current(LocalDate date) {
        return jdbc.query("""
                SELECT e.revision, e.closed, e.recorded_at, a.display_name
                FROM delivery_collection_period_event e
                JOIN app_account a ON a.id = e.actor_account_id
                WHERE service_date = ? ORDER BY revision DESC LIMIT 1
                """, (rs, i) -> new Period(rs.getLong(1), rs.getBoolean(2), rs.getTimestamp(3).toInstant(),
                        rs.getString(4)), date).stream().findFirst().orElse(new Period(0, false, null, null));
    }

    public boolean locked(LocalDate date) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM delivery_operation_day
                    WHERE service_date = ? AND (status <> 'OPEN' OR dispatch_plan_id IS NOT NULL
                        OR admissions_closed_at IS NOT NULL))
                """, Boolean.class, date));
    }

    public List<Parcel> parcels(LocalDate date) {
        return jdbc.query("""
                SELECT p.id, p.version, r.id request_id, profile.facebook_name, r.pickup_label, r.pickup_time, r.pickup_note,
                       COALESCE(NULLIF(r.pickup_contact, ''), a.phone) pickup_contact,
                       CASE WHEN NULLIF(profile.facebook_name, '') IS NULL THEN a.display_name
                            ELSE CONCAT(profile.facebook_name, ' · ', a.display_name) END seller,
                       p.recipient_name, p.destination_label, p.package_content,
                       p.held_by_courier_id, h.name holder, p.collected_at,
                       (p.status = 'PENDING' AND p.final_outcome IS NULL AND p.dispatch_plan_id IS NULL
                           AND NOT EXISTS (SELECT 1 FROM delivery_operation_client_closure cc
                             WHERE cc.service_date = r.requested_date AND cc.client_account_id = r.owner_account_id
                               AND cc.status = 'CLOSED')) editable
                FROM delivery_request r
                JOIN delivery_package p ON p.delivery_request_id = r.id
                JOIN app_account a ON a.id = r.owner_account_id
                LEFT JOIN client_profile profile ON profile.account_id = a.id
                LEFT JOIN courier_profile h ON h.id = p.held_by_courier_id
                WHERE r.requested_date = ? AND r.request_kind = 'NORMAL'
                    AND p.cancelled_before_processing_at IS NULL AND r.cancelled_before_processing_at IS NULL
                ORDER BY r.created_at, r.id, p.sequence_number
                """, (rs, i) -> {
            Timestamp collected = rs.getTimestamp("collected_at");
            return new Parcel(rs.getObject("id", UUID.class), rs.getLong("version"),
                    rs.getObject("request_id", UUID.class), rs.getString("seller"), rs.getString("facebook_name"), rs.getString("pickup_label"),
                    rs.getString("pickup_contact"), rs.getString("pickup_time"), rs.getString("pickup_note"),
                    rs.getString("recipient_name"), rs.getString("destination_label"), rs.getString("package_content"),
                    rs.getObject("held_by_courier_id", UUID.class), rs.getString("holder"),
                    collected == null ? null : collected.toInstant(), rs.getBoolean("editable"));
        }, date);
    }

    public void change(LocalDate date, long revision, boolean close, UUID actor) {
        jdbc.update("""
                INSERT INTO delivery_collection_period_event(service_date, revision, closed, actor_account_id, recorded_at)
                VALUES (?, ?, ?, ?, ?)
                """, date, revision + 1, close, actor, Timestamp.from(Instant.now()));
    }
}
