package com.azylivraison.reporting.repository;

import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import com.azylivraison.dailyworkflow.domain.DailyPackageRecord;
import com.azylivraison.dailyworkflow.domain.OperationDay;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository;
import com.azylivraison.delivery.domain.DeliveryPackageOutcome;
import com.azylivraison.delivery.domain.DeliveryRequestKind;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

/** Reads the immutable operational snapshot required to render a closed day. */
@Repository
public class DailyReportRepository {

    private final DailyWorkflowRepository workflowRepository;
    private final NamedParameterJdbcTemplate jdbcTemplate;

    public DailyReportRepository(
            DailyWorkflowRepository workflowRepository,
            NamedParameterJdbcTemplate jdbcTemplate) {
        this.workflowRepository = workflowRepository;
        this.jdbcTemplate = jdbcTemplate;
    }

    public Optional<OperationDay> findDay(LocalDate serviceDate) {
        return workflowRepository.findDay(serviceDate);
    }

    public List<LocalDate> listClosedDatesForClient(UUID accountId) {
        return jdbcTemplate.query("""
                SELECT closure.service_date
                FROM delivery_operation_client_closure closure
                WHERE closure.client_account_id = :accountId
                  AND closure.status = 'CLOSED'
                UNION
                SELECT operation_day.service_date
                FROM delivery_operation_day operation_day
                JOIN delivery_operation_client_snapshot snapshot
                  ON snapshot.service_date = operation_day.service_date
                 AND snapshot.closure_revision = operation_day.closure_revision
                WHERE operation_day.status = 'CLOSED'
                  AND snapshot.account_id = :accountId
                  AND NOT EXISTS (
                      SELECT 1 FROM delivery_operation_client_closure closure
                      WHERE closure.service_date = operation_day.service_date
                        AND closure.client_account_id = :accountId
                  )
                ORDER BY service_date DESC
                """, Map.of("accountId", accountId),
                (resultSet, rowNumber) -> resultSet.getObject("service_date", LocalDate.class));
    }

    public ReportSource load(OperationDay day) {
        return load(day, null);
    }

    public ReportSource load(OperationDay day, UUID clientAccountId) {
        List<DailyPackageRecord> packages = workflowRepository.findPackages(day).stream()
                .filter(item -> clientAccountId == null || item.ownerAccountId().equals(clientAccountId))
                .toList();
        ReportContext context = context(day);
        Set<UUID> accountIds = packages.stream()
                .map(DailyPackageRecord::ownerAccountId)
                .collect(java.util.stream.Collectors.toCollection(LinkedHashSet::new));
        Set<UUID> sourcePackageIds = packages.stream()
                // A return rescheduled only in follow-up has no successor in the original report or its identity.
                .filter(deliveryPackage -> deliveryPackage.finalOutcome() == DeliveryPackageOutcome.POSTPONED)
                .filter(deliveryPackage -> deliveryPackage.carriedForwardToPackageId() != null)
                .map(DailyPackageRecord::packageId)
                .collect(java.util.stream.Collectors.toCollection(LinkedHashSet::new));
        return new ReportSource(
                day,
                packages,
                context,
                clientIdentities(accountIds, day),
                successors(sourcePackageIds));
    }

    public boolean clientExpressEnabled(UUID accountId) {
        List<Boolean> values = jdbcTemplate.getJdbcTemplate().query(
                "SELECT express_delivery_enabled FROM client_profile WHERE account_id = ?",
                (resultSet, rowNumber) -> resultSet.getBoolean("express_delivery_enabled"), accountId);
        return values.stream().findFirst().orElse(false);
    }

    public Map<UUID, DeliveryRequestKind> requestKinds(Set<UUID> packageIds) {
        if (packageIds.isEmpty()) return Map.of();
        Map<UUID, DeliveryRequestKind> kinds = new LinkedHashMap<>();
        jdbcTemplate.query("""
                SELECT package.id, request.request_kind
                FROM delivery_package package
                JOIN delivery_request request ON request.id = package.delivery_request_id
                WHERE package.id IN (:packageIds)
                """, new MapSqlParameterSource("packageIds", packageIds),
                (org.springframework.jdbc.core.RowCallbackHandler) resultSet ->
                        kinds.put(resultSet.getObject("id", UUID.class),
                                DeliveryRequestKind.valueOf(resultSet.getString("request_kind"))));
        return Map.copyOf(kinds);
    }

    private ReportContext context(OperationDay day) {
        return jdbcTemplate.query("""
                SELECT COALESCE(plan.hub_label, 'Livraisons expresses') AS hub_label,
                       closer.username AS closed_by_username,
                       closer.display_name AS closed_by_display_name,
                       (SELECT COUNT(*)
                        FROM dispatch_plan source_plan
                        WHERE source_plan.service_date = :serviceDate
                          AND source_plan.status IN ('READY', 'READY_WITH_WARNINGS')
                          AND source_plan.lifecycle_status = 'ACTIVE') AS source_plan_count
                FROM delivery_operation_day operation_day
                JOIN app_account closer ON closer.id = :closedByAccountId
                LEFT JOIN dispatch_plan plan ON plan.id = operation_day.dispatch_plan_id
                WHERE operation_day.service_date = :serviceDate
                """, Map.of(
                        "closedByAccountId", day.closedByAccountId(),
                        "serviceDate", day.serviceDate()),
                (resultSet, rowNumber) -> new ReportContext(
                        resultSet.getString("hub_label"),
                        resultSet.getString("closed_by_username"),
                        resultSet.getString("closed_by_display_name"),
                        resultSet.getInt("source_plan_count")))
                .stream()
                .findFirst()
                .orElseThrow(() -> new IllegalStateException(
                        "Les métadonnées de la journée clôturée sont absentes."));
    }

    private Map<UUID, ClientIdentity> clientIdentities(Set<UUID> accountIds, OperationDay day) {
        if (accountIds.isEmpty()) return Map.of();
        Map<UUID, ClientIdentity> identities = new LinkedHashMap<>();
        jdbcTemplate.query("""
                SELECT a.id, a.username, s.facebook_name, s.facebook_url
                FROM app_account a
                LEFT JOIN delivery_operation_client_snapshot s ON s.account_id = a.id
                    AND s.service_date = :date AND s.closure_revision = :revision
                WHERE a.id IN (:accountIds)
                """, new MapSqlParameterSource("accountIds", accountIds)
                .addValue("date", day.serviceDate()).addValue("revision", day.closureRevision()), resultSet -> {
                    UUID accountId = resultSet.getObject("id", UUID.class);
                    identities.put(accountId, new ClientIdentity(accountId, resultSet.getString("username"),
                            resultSet.getString("facebook_name"), resultSet.getString("facebook_url")));
                });
        return Map.copyOf(identities);
    }

    private Map<UUID, SuccessorDetails> successors(Set<UUID> sourcePackageIds) {
        if (sourcePackageIds.isEmpty()) return Map.of();
        Map<UUID, SuccessorDetails> successors = new LinkedHashMap<>();
        jdbcTemplate.query("""
                SELECT successor.carried_forward_from_package_id AS source_package_id,
                       successor.id AS successor_package_id,
                       request.requested_date,
                       request.pickup_label,
                       successor.created_at
                FROM delivery_package successor
                JOIN delivery_request request ON request.id = successor.delivery_request_id
                WHERE successor.carried_forward_from_package_id IN (:sourcePackageIds)
                """, new MapSqlParameterSource("sourcePackageIds", sourcePackageIds), resultSet -> {
                    UUID sourceId = resultSet.getObject("source_package_id", UUID.class);
                    successors.put(sourceId, new SuccessorDetails(
                            resultSet.getObject("successor_package_id", UUID.class),
                            resultSet.getObject("requested_date", LocalDate.class),
                            resultSet.getString("pickup_label"),
                            resultSet.getTimestamp("created_at").toInstant()));
                });
        return Map.copyOf(successors);
    }

    public record ReportSource(
            OperationDay day,
            List<DailyPackageRecord> packages,
            ReportContext context,
            Map<UUID, ClientIdentity> clientIdentities,
            Map<UUID, SuccessorDetails> successors) {

        public ReportSource {
            packages = List.copyOf(packages);
            clientIdentities = Map.copyOf(clientIdentities);
            successors = Map.copyOf(successors);
        }
    }

    public record ReportContext(
            String hubLabel,
            String closedByUsername,
            String closedByDisplayName,
            int sourcePlanCount) {
    }

    public record ClientIdentity(UUID accountId, String username, String facebookName, String facebookUrl) {
    }

    public record SuccessorDetails(
            UUID packageId,
            LocalDate requestedDate,
            String pickupLabel,
            Instant createdAt) {
    }

}
