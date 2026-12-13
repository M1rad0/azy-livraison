package com.azylivraison.dispatch.api;

import java.time.LocalTime;
import java.util.List;
import java.util.UUID;
import com.azylivraison.delivery.api.LocationResponse;
import com.azylivraison.delivery.domain.ConfirmedLocation;
import com.azylivraison.dispatch.service.ManualDispatchService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Outstanding returns survive the closure of their original operating day. */
@RestController
@RequestMapping("/api/admin/manual-dispatch-drafts")
public class PendingReturnBriefingController {
    private final ManualDispatchService dispatch;
    private final JdbcTemplate jdbc;

    public PendingReturnBriefingController(ManualDispatchService dispatch, JdbcTemplate jdbc) {
        this.dispatch = dispatch; this.jdbc = jdbc;
    }

    @GetMapping("/{id}/pending-returns")
    @Transactional(readOnly = true)
    public List<PendingReturn> list(@PathVariable UUID id) {
        var draft = dispatch.get(id);
        var active = draft.couriers().stream().map(courier -> courier.courierId()).toList();
        if (active.isEmpty()) return List.of();
        String holderParameters = String.join(",", java.util.Collections.nCopies(active.size(), "?"));
        var parameters = new java.util.ArrayList<Object>(active);
        parameters.add(java.sql.Date.valueOf(draft.serviceDate()));
        return jdbc.query("""
                SELECT p.id, dr.owner_account_id, seller.display_name AS seller_name,
                    COALESCE(NULLIF(dr.pickup_contact, ''), seller.phone) AS seller_contact,
                    dr.pickup_label, dr.pickup_query, dr.pickup_latitude, dr.pickup_longitude,
                    dr.pickup_time, dr.pickup_note, p.recipient_name, p.contact, p.delivery_comment,
                    p.destination_label, p.destination_query, p.destination_latitude, p.destination_longitude,
                    COALESCE(p.actual_delivery_courier_id, final_assignment.distributor_courier_id,
                        p.held_by_courier_id) AS holder_id,
                    COALESCE(p.actual_delivery_courier_name, courier.name) AS holder_name
                FROM delivery_package p
                JOIN delivery_request dr ON dr.id = p.delivery_request_id
                JOIN app_account seller ON seller.id = dr.owner_account_id
                LEFT JOIN dispatch_package_outcome final_assignment
                    ON final_assignment.dispatch_plan_id = p.dispatch_plan_id
                    AND final_assignment.delivery_package_id = p.id
                LEFT JOIN dispatch_plan plan ON plan.id = p.dispatch_plan_id
                LEFT JOIN courier_profile courier ON courier.id = COALESCE(p.actual_delivery_courier_id,
                    final_assignment.distributor_courier_id, p.held_by_courier_id)
                WHERE p.final_outcome = 'RETURN_TO_SENDER' AND p.return_completed_at IS NULL
                    AND p.cancelled_before_processing_at IS NULL AND dr.cancelled_before_processing_at IS NULL
                    AND (p.dispatch_plan_id IS NULL OR plan.lifecycle_status = 'ACTIVE')
                    AND COALESCE(p.actual_delivery_courier_id, final_assignment.distributor_courier_id,
                        p.held_by_courier_id) IN (%s)
                    AND dr.requested_date <= ?
                ORDER BY dr.requested_date, dr.created_at, p.sequence_number
                """.formatted(holderParameters), (rs, row) -> new PendingReturn(rs.getObject("id", UUID.class), rs.getObject("holder_id", UUID.class),
                rs.getString("holder_name"), rs.getObject("owner_account_id", UUID.class),
                rs.getString("seller_name"), rs.getString("seller_contact"),
                LocationResponse.from(new ConfirmedLocation(rs.getString("pickup_label"), rs.getString("pickup_query"),
                        rs.getDouble("pickup_latitude"), rs.getDouble("pickup_longitude"))),
                rs.getString("recipient_name"),
                LocationResponse.from(new ConfirmedLocation(rs.getString("destination_label"), rs.getString("destination_query"),
                        rs.getDouble("destination_latitude"), rs.getDouble("destination_longitude"))),
                rs.getString("contact"), rs.getObject("pickup_time", LocalTime.class), rs.getString("seller_contact"),
                rs.getString("pickup_note"), rs.getString("delivery_comment")), parameters.toArray());
    }

    public record PendingReturn(UUID packageId, UUID holderCourierId, String holderCourierName,
            UUID ownerAccountId, String sellerName, String sellerContact, LocationResponse pickup,
            String recipientName, LocationResponse destination, String contact,
            LocalTime pickupTime, String pickupContact, String pickupNote, String deliveryComment) { }
}
