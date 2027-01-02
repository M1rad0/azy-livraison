package com.azylivraison.dispatch.repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.azylivraison.dispatch.domain.ManualDispatchDraft;
import com.azylivraison.dispatch.service.DispatchConflictException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;
import com.azylivraison.dispatch.domain.DispatchSourcePackage;

@Repository
public class ManualDispatchDraftRepository {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public ManualDispatchDraftRepository(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    public Optional<ManualDispatchDraft> active(LocalDate date) {
        return read("active_service_date = ?", date);
    }

    public Optional<ManualDispatchDraft> find(UUID id, boolean lock) {
        return read("id = ?" + (lock ? " FOR UPDATE" : ""), id);
    }

    public Optional<ManualDispatchDraft> forPlan(UUID id) {
        return read("final_plan_id = ?", id);
    }

    public Optional<ManualDispatchDraft> replay(UUID actor, String key, String hash) {
        return replay(actor, key, hash, null);
    }

    public Optional<ManualDispatchDraft> replay(UUID actor, String key, String hash, String legacyHash) {
        List<ManualDispatchDraft> rows = jdbc.query("""
                SELECT snapshot_json, request_hash FROM manual_dispatch_draft
                WHERE actor_account_id = ? AND idempotency_key = ?
                """, (rs, n) -> {
            String storedHash = rs.getString("request_hash");
            if (!hash.equals(storedHash) && (legacyHash == null || !legacyHash.equals(storedHash))) {
                throw new DispatchConflictException("Cette clé a déjà été utilisée avec une autre sélection.");
            }
            return readSnapshot(rs.getString("snapshot_json"));
        }, actor, key);
        return rows.stream().findFirst();
    }

    private Optional<ManualDispatchDraft> read(String where, Object value) {
        return jdbc.query("SELECT snapshot_json FROM manual_dispatch_draft WHERE " + where,
                (rs, n) -> readSnapshot(rs.getString("snapshot_json")), value)
                .stream().findFirst();
    }

    private ManualDispatchDraft readSnapshot(String json) {
        ManualDispatchDraft draft = mapper.readValue(json, ManualDispatchDraft.class);
        var tree = mapper.readTree(json);
        if ("DRAFT".equals(draft.status())) {
            java.util.Map<UUID, Long> legacyFees = new java.util.HashMap<>();
            java.util.Map<UUID, PickupMetadata> legacyMetadata = new java.util.HashMap<>();
            java.util.Map<UUID, String> legacyPages = new java.util.HashMap<>();
            for (var item : tree.path("packages")) {
                if (!item.has("sellerPageName") && item.hasNonNull("ownerAccountId")) {
                    UUID owner = UUID.fromString(item.path("ownerAccountId").asText());
                    if (!legacyPages.containsKey(owner)) {
                        String page = jdbc.queryForObject("SELECT MAX(facebook_name) FROM client_profile WHERE account_id = ?",
                                String.class, owner);
                        legacyPages.put(owner, page);
                    }
                }
                // Only enrich the new field when absent in pre-upgrade drafts. Explicit
                // nulls and every historical business input remain optimistically checked.
                if (!item.has("finalDeliveryFeeAriary")) {
                    var values = jdbc.queryForList("SELECT final_delivery_fee_ariary FROM delivery_package WHERE id = ?",
                            Long.class, UUID.fromString(item.path("packageId").asText()));
                    Long fee = values.isEmpty() ? null : values.getFirst();
                    legacyFees.put(UUID.fromString(item.path("packageId").asText()), fee);
                }
                if (!item.has("pickupContact") && !item.has("pickupTime") && !item.has("pickupNote")
                        && !item.has("deliveryComment")) {
                    UUID packageId = UUID.fromString(item.path("packageId").asText());
                    jdbc.query("""
                            SELECT dr.pickup_time, COALESCE(NULLIF(dr.pickup_contact,''), seller.phone) AS pickup_contact,
                                dr.pickup_note, p.delivery_comment
                            FROM delivery_package p JOIN delivery_request dr ON dr.id=p.delivery_request_id
                            JOIN app_account seller ON seller.id=dr.owner_account_id WHERE p.id=?
                            """, (rs, row) -> new PickupMetadata(rs.getObject("pickup_time",java.time.LocalTime.class),
                            rs.getString("pickup_contact"),rs.getString("pickup_note"),rs.getString("delivery_comment")), packageId)
                            .stream().findFirst().ifPresent(value -> legacyMetadata.put(packageId,value));
                }
            }
            if (!legacyFees.isEmpty() || !legacyMetadata.isEmpty() || !legacyPages.isEmpty()) {
                var packages = draft.packages().stream().map(p -> {
                    PickupMetadata metadata = legacyMetadata.get(p.packageId());
                    return new DispatchSourcePackage(p.packageId(), p.deliveryRequestId(), p.ownerAccountId(),
                                p.serviceClientName(), p.requestedDate(), p.pickup(), p.recipientName(), p.faritra(),
                                p.destination(), p.contact(), p.amountToCollectAriary(), p.mobileMoneyPaid(),
                                p.pricingSnapshot(), p.effectiveWeightKg(), p.desiredDeliveryTime(), p.desiredDeliveryEndTime(),
                                p.deliveryTimePreference(), p.collectDeliveryFeeFromSeller(),
                                legacyFees.containsKey(p.packageId()) ? legacyFees.get(p.packageId()) : p.finalDeliveryFeeAriary(),
                                p.heldByCourierId(), metadata == null ? p.pickupTime() : metadata.time(),
                                metadata == null ? p.pickupContact() : metadata.contact(),
                                metadata == null ? p.pickupNote() : metadata.note(),
                                metadata == null ? p.deliveryComment() : metadata.comment(), p.packageContent(), p.finalOutcome(),
                                legacyPages.getOrDefault(p.ownerAccountId(), p.sellerPageName()));
                }).toList();
                return new ManualDispatchDraft(draft.id(), draft.serviceDate(), draft.version(), draft.status(), draft.step(),
                        draft.hub(), draft.couriers(), packages, draft.pickups(), draft.collections(), draft.deliveries(), draft.finalPlanId(),
                        draft.deliveryAutomationMode(), draft.salariedDeliveryLoadPercent(), draft.reliefDeliveryLoadPercent());
            }
        }
        return draft;
    }

    private record PickupMetadata(java.time.LocalTime time, String contact, String note, String comment) { }

    public void insert(ManualDispatchDraft draft, UUID actor, String key, String hash) {
        jdbc.update("""
                INSERT INTO manual_dispatch_draft (
                    id, service_date, active_service_date, status, actor_account_id,
                    idempotency_key, request_hash, snapshot_json
                ) VALUES (?, ?, ?, 'DRAFT', ?, ?, ?, ?)
                """, draft.id(), draft.serviceDate(), draft.serviceDate(), actor, key, hash,
                mapper.writeValueAsString(draft));
    }

    public void update(ManualDispatchDraft draft, long expectedVersion) {
        int changed = jdbc.update("""
                UPDATE manual_dispatch_draft SET status = ?, version = ?, active_service_date = ?,
                    snapshot_json = ?, final_plan_id = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND version = ? AND status = 'DRAFT'
                """, draft.status(), draft.version(), "DRAFT".equals(draft.status()) ? draft.serviceDate() : null,
                mapper.writeValueAsString(draft), draft.finalPlanId(), draft.id(), expectedVersion);
        if (changed != 1) throw new DispatchConflictException("Le brouillon a changé. Rechargez-le avant de continuer.");
    }

    public void event(LocalDate date, UUID actor, String type, Object payload) {
        jdbc.update("""
                INSERT INTO delivery_operation_day_event
                    (id, service_date, event_type, actor_account_id, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                """, UUID.randomUUID(), date, type, actor, mapper.writeValueAsString(payload));
    }
}
