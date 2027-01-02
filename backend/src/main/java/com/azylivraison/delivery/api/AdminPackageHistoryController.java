package com.azylivraison.delivery.api;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class AdminPackageHistoryController {
    private final JdbcTemplate jdbc;

    public AdminPackageHistoryController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Parcel(UUID id, LocalDate serviceDate, Instant createdAt, String kind,
            String seller, String sellerPageName, String pickup, String pickupAddress, LocalTime pickupTime, String pickupContact,
            String pickupNote, String recipient, String contact, String destination, String destinationAddress,
            String comment, String packageContent, String courier, String status, long amount) {}
    public record Page(List<Parcel> items, long totalElements, int page, int size, long totalPages) {}

    public enum HistoryStatus {
        PENDING, AWAITING_DELIVERY, DISPATCHED, UNASSIGNED, DELIVERED, POSTPONED, RESCHEDULED,
        RETURN_TO_SENDER, RETURNED, CANCELLED, OMITTED
    }

    private static final String SOURCE = """
            FROM delivery_package p
            JOIN delivery_request r ON r.id = p.delivery_request_id
            JOIN app_account a ON a.id = r.owner_account_id
            LEFT JOIN client_profile profile ON profile.account_id = a.id
            LEFT JOIN dispatch_plan plan ON plan.id = p.dispatch_plan_id
            LEFT JOIN dispatch_package_outcome assignment ON assignment.dispatch_plan_id = p.dispatch_plan_id
                  AND assignment.delivery_package_id = p.id
            LEFT JOIN dispatch_plan_courier courier ON courier.dispatch_plan_id = p.dispatch_plan_id
                  AND courier.courier_id = assignment.distributor_courier_id
            LEFT JOIN courier_profile holder ON holder.id = p.held_by_courier_id
            LEFT JOIN delivery_package next_parcel ON next_parcel.carried_forward_from_package_id = p.id
            WHERE 1 = 1
            """;
    private static final String DATE = "COALESCE(plan.service_date, r.requested_date)";
    private static final String COURIER = "COALESCE(p.follow_up_courier_name, p.actual_delivery_courier_name, courier.courier_name, holder.name)";
    private static final String CURRENT_STATUS = """
            CASE WHEN next_parcel.id IS NOT NULL THEN 'RESCHEDULED'
                 WHEN p.cancelled_before_processing_at IS NOT NULL THEN 'CANCELLED'
                 WHEN COALESCE(p.follow_up_return_completed_at, p.return_completed_at) IS NOT NULL THEN 'RETURNED'
                 WHEN p.status = 'PENDING' AND p.collected_at IS NOT NULL AND p.final_outcome IS NULL THEN 'AWAITING_DELIVERY'
                 ELSE COALESCE(p.follow_up_outcome, p.final_outcome, p.status) END
            """;
    private static final String SELECT = """
            SELECT p.id, COALESCE(plan.service_date, r.requested_date) AS activity_date, p.created_at,
                   r.request_kind, profile.facebook_name, CASE WHEN NULLIF(profile.facebook_name, '') IS NULL THEN a.display_name
                       ELSE CONCAT(profile.facebook_name, ' · ', a.display_name) END AS display_name, r.pickup_label, r.pickup_query, r.pickup_time,
                   COALESCE(NULLIF(r.pickup_contact, ''), a.phone) AS pickup_phone, r.pickup_note,
                   p.recipient_name, p.contact, p.destination_label, p.destination_query, p.delivery_comment, p.package_content,
                   %s AS courier_name, %s AS current_status, p.amount_to_collect_ariary
            """.formatted(COURIER, CURRENT_STATUS);

    @GetMapping("/api/admin/delivery-packages/history")
    @Transactional(readOnly = true)
    public Page history(@RequestParam(defaultValue = "") String query, @RequestParam(defaultValue = "") String pickup,
            @RequestParam(defaultValue = "") String courier, @RequestParam(required = false) Set<HistoryStatus> status,
            @RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        if (page < 0 || size < 1 || size > 100 || query.length() > 200 || pickup.length() > 200 || courier.length() > 200
                || (from != null && to != null && from.isAfter(to))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Filtres d’historique invalides.");
        }
        StringBuilder source = new StringBuilder(SOURCE);
        List<Object> args = new ArrayList<>();
        if (from != null) { source.append(" AND ").append(DATE).append(" >= ?"); args.add(from); }
        if (to != null) { source.append(" AND ").append(DATE).append(" <= ?"); args.add(to); }
        if (status != null && !status.isEmpty()) {
            source.append(" AND ").append(CURRENT_STATUS).append(" IN (")
                    .append(String.join(", ", Collections.nCopies(status.size(), "?"))).append(")");
            status.forEach(state -> args.add(state.name()));
        }
        match(source, args, courier, COURIER);
        match(source, args, pickup, "r.pickup_label", "r.pickup_query");
        match(source, args, query, "CAST(p.id AS VARCHAR)", "p.recipient_name", "p.contact", "p.destination_label",
                "p.destination_query", "a.display_name", "a.username", "a.phone", "profile.facebook_name",
                "r.pickup_contact", "r.pickup_label", "r.pickup_query", "p.delivery_comment", "p.package_content", "r.pickup_note", COURIER);
        long count = jdbc.queryForObject("SELECT COUNT(*) " + source, Long.class, args.toArray());
        long offset = (long) page * size;
        args.add(size);
        args.add(offset);
        List<Parcel> items = offset >= count ? List.of() : jdbc.query(SELECT + source
                + " ORDER BY activity_date DESC, p.created_at DESC, p.id DESC LIMIT ? OFFSET ?", (rs, row) ->
                new Parcel(rs.getObject("id", UUID.class), rs.getObject("activity_date", LocalDate.class),
                        rs.getTimestamp("created_at").toInstant(), rs.getString("request_kind"), rs.getString("display_name"), rs.getString("facebook_name"),
                        rs.getString("pickup_label"), rs.getString("pickup_query"), rs.getObject("pickup_time", LocalTime.class),
                        rs.getString("pickup_phone"), rs.getString("pickup_note"), rs.getString("recipient_name"),
                        rs.getString("contact"), rs.getString("destination_label"), rs.getString("destination_query"),
                        rs.getString("delivery_comment"), rs.getString("package_content"), rs.getString("courier_name"), rs.getString("current_status"),
                        rs.getLong("amount_to_collect_ariary")), args.toArray());
        return new Page(items, count, page, size, (count + size - 1) / size);
    }

    private static void match(StringBuilder sql, List<Object> args, String input, String... fields) {
        if (input.isBlank()) return;
        String value = input.strip().toLowerCase(Locale.ROOT).replace("!", "!!").replace("%", "!%").replace("_", "!_");
        sql.append(" AND (").append(java.util.Arrays.stream(fields)
                .map(field -> "LOWER(" + field + ") LIKE ? ESCAPE '!'")
                .collect(java.util.stream.Collectors.joining(" OR "))).append(")");
        args.addAll(Collections.nCopies(fields.length, "%" + value + "%"));
    }
}
