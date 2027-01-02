package com.azylivraison.delivery.service;

import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository;
import com.azylivraison.delivery.api.ParcelCustodyController.*;
import com.azylivraison.delivery.domain.StoredDeliveryRequest;
import com.azylivraison.delivery.domain.DeliveryRequestKind;
import com.azylivraison.delivery.repository.DeliveryRequestRepository;
import com.azylivraison.delivery.repository.CollectionPeriodRepository;
import java.time.LocalDate;
import com.azylivraison.dispatch.service.ManualDispatchService;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneId;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ParcelCustodyService {
    private static final ZoneId ZONE = ZoneId.of("Indian/Antananarivo");
    private final JdbcTemplate jdbc;
    private final DeliveryRequestRepository requests;
    private final ManualDispatchService dispatch;

    private final DailyWorkflowRepository workflow;
    private final CollectionPeriodRepository periods;

    public ParcelCustodyService(JdbcTemplate jdbc, DeliveryRequestRepository requests,
            ManualDispatchService dispatch, DailyWorkflowRepository workflow, CollectionPeriodRepository periods) {
        this.periods = periods;
        this.workflow = workflow;
        this.jdbc = jdbc;
        this.requests = requests;
        this.dispatch = dispatch;
    }

    @Transactional(readOnly = true)
    public Board board(LocalDate date) {
        return new Board(date, periods.current(date), periods.locked(date), periods.parcels(date));
    }

    @Transactional
    public void changePeriod(ChangePeriod change, UUID actor) {
        requests.lockOperationalSettings();
        var board = board(change.date());
        if (change.date().isAfter(LocalDate.now(ZONE))) {
            throw new InvalidDeliveryRequestException("La journée de récupération n’a pas encore commencé.");
        }
        if (board.locked()) {
            throw new DeliveryPackageConflictException("Un dispatch ou une clôture bloque cette journée.");
        }
        var remaining = board.parcels().stream().filter(p -> p.holderId() == null)
                .map(p -> new Item(p.id(), p.version())).toList();
        if (board.period().revision() != change.revision() || board.period().closed() == change.closed()
                || remaining.size() != change.remaining().size()
                || !new HashSet<>(remaining).equals(new HashSet<>(change.remaining()))) {
            throw new DeliveryPackageConflictException("La liste ou la période a changé. Actualisez avant de confirmer.");
        }
        periods.change(change.date(), change.revision(), change.closed(), actor);
    }

    @Transactional
    public void record(Batch batch, UUID actor) {
        requests.lockOperationalSettings();
        if (periods.current(batch.date()).closed()) {
            throw new DeliveryPackageConflictException("Rouvrez les récupérations avant de modifier ce colis.");
        }
        Instant now = Instant.now();
        boolean undo = batch.action() == Action.UNDO;
        Instant requestedTime = batch.collectedAt() == null && batch.action() == Action.COLLECT ? now : batch.collectedAt();
        if (undo && (batch.courierId() != null || batch.collectedAt() != null)) {
            throw new InvalidDeliveryRequestException("Ne précisez ni livreur ni heure pour annuler une récupération.");
        }
        if (!undo && batch.courierId() == null) {
            throw new InvalidDeliveryRequestException("Choisissez un livreur actif.");
        }
        if (requestedTime != null && (requestedTime.isAfter(now) || !requestedTime.atZone(ZONE).toLocalDate().equals(batch.date()))) {
            throw new InvalidDeliveryRequestException("Indiquez une heure non future de la journée de récupération.");
        }
        if (batch.items().stream().map(Item::packageId).distinct().count() != batch.items().size()) {
            throw new InvalidDeliveryRequestException("Un colis apparaît plusieurs fois.");
        }
        String name = undo ? null : jdbc.queryForList(
                "SELECT name FROM courier_profile WHERE active = TRUE AND id = ?", String.class, batch.courierId())
                .stream().findFirst().orElseThrow(() -> new InvalidDeliveryRequestException("Choisissez un livreur actif."));
        Map<UUID, StoredDeliveryRequest> byPackage = new HashMap<>();
        Map<UUID, Previous> previous = new HashMap<>();
        Set<UUID> touched = new HashSet<>();
        for (Item item : batch.items()) {
            var request = byPackage.get(item.packageId());
            if (request == null) {
                request = requests.lockRequestForPackage(item.packageId(), null)
                        .orElseThrow(() -> new DeliveryRequestNotFoundException(item.packageId()));
                for (var p : request.packages()) byPackage.put(p.id(), request);
            }
            if (!batch.date().equals(request.requestedDate())
                    || request.requestKind() != DeliveryRequestKind.NORMAL) {
                throw new InvalidDeliveryRequestException("Sélectionnez des colis normaux de la même journée.");
            }
            var parcel = request.packages().stream().filter(p -> p.id().equals(item.packageId())).findFirst()
                    .orElseThrow(() -> new DeliveryRequestNotFoundException(item.packageId()));
            if (!parcel.canEdit() || parcel.version() != item.version()) {
                throw new DeliveryPackageConflictException("Ce colis a changé ou son dispatch est validé.");
            }
            var old = jdbc.queryForObject("""
                    SELECT p.held_by_courier_id, c.name, p.collected_at
                    FROM delivery_package p LEFT JOIN courier_profile c ON c.id = p.held_by_courier_id
                    WHERE p.id = ?
                    """, (rs, i) -> new Previous(rs.getObject(1, UUID.class), rs.getString(2), rs.getTimestamp(3)), item.packageId());
            if (batch.action() == Action.COLLECT ? old.id() != null : old.at() == null) {
                throw new DeliveryPackageConflictException("Vérifiez la récupération et le détenteur de chaque colis.");
            }
            if (old.at() != null && !old.at().toInstant().atZone(ZONE).toLocalDate().equals(batch.date())) {
                throw new DeliveryPackageConflictException("Cette récupération provient d’une autre journée.");
            }
            if (requestedTime != null && requestedTime.isBefore(parcel.createdAt().truncatedTo(java.time.temporal.ChronoUnit.MINUTES))) {
                throw new InvalidDeliveryRequestException("La récupération ne peut pas précéder la demande.");
            }
            previous.put(item.packageId(), old);
        }
        for (Item item : batch.items()) {
            var request = byPackage.get(item.packageId());
            var old = previous.get(item.packageId());
            Instant at = requestedTime == null && !undo ? old.at().toInstant() : requestedTime;
            int changed = jdbc.update("""
                    UPDATE delivery_package SET collected_at = ?, collected_by_courier_id = ?, held_by_courier_id = ?,
                        version = version + 1, updated_at = ? WHERE id = ? AND version = ?
                    """, undo ? null : Timestamp.from(at), batch.courierId(), batch.courierId(),
                    Timestamp.from(now), item.packageId(), item.version());
            if (changed != 1) throw new DeliveryPackageConflictException("Actualisez la liste des colis.");
            touched.add(request.id());
            jdbc.update("""
                    INSERT INTO delivery_event (id, delivery_request_id, delivery_package_id, event_type,
                        from_status, to_status, actor_account_id, actor_name, created_at, occurred_at,
                        previous_holder_id, previous_holder_name, holder_id, holder_name)
                    VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT display_name FROM app_account WHERE id = ?),
                        ?, ?, ?, ?, ?, ?)
                    """, UUID.randomUUID(), request.id(), item.packageId(), switch (batch.action()) {
                        case COLLECT -> "PARCEL_COLLECTED";
                        case CORRECT -> "COLLECTION_CORRECTED";
                        case UNDO -> "COLLECTION_REVOKED";
                    }, old.at() == null ? "PENDING" : "AWAITING_DELIVERY", undo ? "PENDING" : "AWAITING_DELIVERY",
                    actor, actor, Timestamp.from(now), Timestamp.from(undo ? now : at), old.id(), old.name(), batch.courierId(), name);
        }
        for (UUID request : touched) {
            jdbc.update("UPDATE delivery_request SET version = version + 1, updated_at = ? WHERE id = ?", Timestamp.from(now), request);
        }
        dispatch.synchronizePendingPackages(batch.date(), actor);
    }

    private record Previous(UUID id, String name, Timestamp at) {}

    @Transactional(readOnly = true)
    public ParcelTimeline timeline(UUID id) {
        var events = new ArrayList<Entry>();
        var parcel = jdbc.query("""
                SELECT p.version, p.collected_at, p.collected_by_courier_id, collector.name collector,
                       COALESCE(p.follow_up_courier_id, p.actual_delivery_courier_id,
                                last_actual.id, o.distributor_courier_id, express.courier_id, p.held_by_courier_id) holder_id,
                       COALESCE(p.follow_up_courier_name, p.actual_delivery_courier_name,
                                last_actual.name, c.courier_name, express.courier_name_snapshot, h.name) holder,
                       CASE WHEN p.cancelled_before_processing_at IS NOT NULL
                              OR COALESCE(p.follow_up_outcome, p.final_outcome) IN ('DELIVERED','CANCELLED','OMITTED')
                              OR COALESCE(p.follow_up_return_completed_at, p.return_completed_at) IS NOT NULL
                              OR EXISTS (SELECT 1 FROM delivery_package n WHERE n.carried_forward_from_package_id = p.id)
                            THEN TRUE ELSE FALSE END released
                FROM delivery_package p
                LEFT JOIN courier_profile collector ON collector.id = p.collected_by_courier_id
                LEFT JOIN courier_profile h ON h.id = p.held_by_courier_id
                LEFT JOIN dispatch_package_outcome o ON o.delivery_package_id = p.id AND o.dispatch_plan_id = p.dispatch_plan_id
                LEFT JOIN dispatch_plan_courier c ON c.dispatch_plan_id = p.dispatch_plan_id AND c.courier_id = o.distributor_courier_id
                LEFT JOIN courier_profile last_actual ON last_actual.id = ?
                LEFT JOIN express_delivery_courier express ON express.delivery_request_id = p.delivery_request_id
                      AND 1 = (SELECT COUNT(*) FROM express_delivery_courier x WHERE x.delivery_request_id = p.delivery_request_id)
                WHERE p.id = ?
                """, (rs, i) -> new ParcelTimeline(id, rs.getLong("version"), instant(rs.getTimestamp("collected_at")),
                        rs.getObject("collected_by_courier_id", UUID.class), rs.getString("collector"),
                        rs.getBoolean("released") ? null : rs.getObject("holder_id", UUID.class),
                        rs.getBoolean("released") ? null : rs.getString("holder"), events), workflow.lastActualCourier(id), id)
                .stream().findFirst().orElseThrow(() -> new DeliveryRequestNotFoundException(id));
        Set<UUID> visited = new HashSet<>();
        UUID current = id;
        while (current != null && visited.add(current)) {
            current = appendHistory(current, events);
        }
        events.sort(Comparator.comparing(Entry::recordedAt));
        return parcel;
    }

    private UUID appendHistory(UUID id, List<Entry> entries) {
        var changes = jdbc.query("""
                SELECT e.*, COALESCE(e.actor_name, a.display_name) actor
                FROM delivery_event e LEFT JOIN app_account a ON a.id = e.actor_account_id
                WHERE e.delivery_package_id = ?
                   OR (e.delivery_package_id IS NULL AND e.event_type IN ('EXPRESS_CONFIRMED','EXPRESS_CANCELLED_BEFORE_PROCESSING')
                       AND EXISTS (SELECT 1 FROM delivery_package p WHERE p.id = ? AND p.delivery_request_id = e.delivery_request_id
                         AND (p.cancelled_before_processing_at IS NULL OR p.cancelled_before_processing_at >= e.created_at)))
                ORDER BY e.created_at
                """, (rs, i) -> {
            Instant recorded = rs.getTimestamp("created_at").toInstant();
            String type = rs.getString("event_type");
            String to = switch (type) {
                case "EXPRESS_CONFIRMED" -> "DISPATCHED";
                case "PACKAGE_RETURN_COMPLETED" -> "RETURNED";
                case "PACKAGE_CARRIED_FORWARD", "PACKAGE_RESCHEDULED_BEFORE_PROCESSING" -> "RESCHEDULED";
                default -> rs.getString("to_status");
            };
            return new Entry(id, type, rs.getString("from_status"), to, recorded,
                    Objects.requireNonNullElse(instant(rs.getTimestamp("occurred_at")), recorded),
                    rs.getString("actor"), rs.getString("previous_holder_name"), rs.getString("holder_name"));
        }, id, id);
        return jdbc.queryForObject("""
                SELECT p.created_at, p.carried_forward_from_package_id, a.display_name, p.collected_at
                FROM delivery_package p JOIN delivery_request r ON r.id = p.delivery_request_id
                LEFT JOIN app_account a ON a.id = COALESCE((
                    SELECT original.created_by_account_id FROM delivery_event event
                    JOIN delivery_request original ON original.id = event.delivery_request_id
                    WHERE event.delivery_package_id = p.id AND event.event_type = 'PACKAGE_MOVED_OUT'
                    ORDER BY event.created_at LIMIT 1), r.created_by_account_id)
                WHERE p.id = ?
                """, (rs, i) -> {
            UUID parent = rs.getObject("carried_forward_from_package_id", UUID.class);
            Instant created = rs.getTimestamp("created_at").toInstant();
            if (changes.stream().noneMatch(e -> e.type().equals("PACKAGE_ADDED") || e.type().equals("PACKAGE_RESCHEDULED_FROM"))) {
                entries.add(new Entry(id, parent == null ? "REQUEST_CREATED" : "PACKAGE_RESCHEDULED_FROM",
                        null, "PENDING", created, created, rs.getString("display_name"), null, null));
            }
            entries.addAll(changes);
            appendDispatches(id, entries, rs.getTimestamp("collected_at") != null);
            return parent;
        }, id);
    }

    private void appendDispatches(UUID id, List<Entry> entries, boolean collected) {
        jdbc.query("""
                SELECT COALESCE(d.completed_at, d.created_at) confirmed, d.archived_at,
                       a.display_name author, b.display_name archived_by, c.courier_name, o.outcome
                FROM dispatch_package_outcome o JOIN dispatch_plan d ON d.id = o.dispatch_plan_id
                LEFT JOIN app_account a ON a.id = d.created_by_account_id
                LEFT JOIN app_account b ON b.id = d.archived_by_account_id
                LEFT JOIN dispatch_plan_courier c ON c.dispatch_plan_id = d.id AND c.courier_id = o.distributor_courier_id
                WHERE o.delivery_package_id = ? AND d.status IN ('READY', 'READY_WITH_WARNINGS')
                """, rs -> {
            Instant confirmed = rs.getTimestamp("confirmed").toInstant();
            Instant archived = instant(rs.getTimestamp("archived_at"));
            String before = entries.stream().filter(e -> e.packageId().equals(id) && !e.recordedAt().isAfter(confirmed)
                            && (e.type().equals("PARCEL_COLLECTED") || e.type().equals("COLLECTION_REVOKED")))
                    .max(Comparator.comparing(Entry::recordedAt)).map(Entry::toStatus)
                    .orElse(collected && entries.stream().noneMatch(e -> e.packageId().equals(id)
                            && e.type().equals("PARCEL_COLLECTED")) ? "AWAITING_DELIVERY" : "PENDING");
            String status = "ASSIGNED".equals(rs.getString("outcome")) ? "DISPATCHED" : "UNASSIGNED";
            entries.add(new Entry(id, "DISPATCH_CONFIRMED", before, status, confirmed, confirmed,
                    rs.getString("author"), null, rs.getString("courier_name")));
            if (archived != null) {
                entries.add(new Entry(id, "DISPATCH_CANCELLED", status, before, archived, archived,
                        rs.getString("archived_by"), rs.getString("courier_name"), null));
            }
        }, id);
    }

    private static Instant instant(Timestamp timestamp) {
        return timestamp == null ? null : timestamp.toInstant();
    }
}
