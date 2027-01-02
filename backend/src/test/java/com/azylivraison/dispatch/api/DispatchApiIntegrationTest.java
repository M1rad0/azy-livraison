package com.azylivraison.dispatch.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.HexFormat;
import java.util.UUID;
import java.util.Map;
import com.azylivraison.administration.domain.CourierWorkType;
import com.azylivraison.dispatch.domain.DeliveryAutomationMode;
import com.azylivraison.dispatch.domain.ManualDispatchDraft;

import com.azylivraison.optimization.domain.OptimizationComparisonResult.CourierHubManifest;
import com.azylivraison.optimization.domain.OptimizationComparisonResult.HubExecution;
import com.azylivraison.optimization.domain.OptimizationComparisonResult.HubRole;
import com.azylivraison.optimization.domain.OptimizationComparisonResult.OperationalPolicySnapshot;
import com.azylivraison.optimization.domain.OptimizationComparisonResult.PackageReference;
import com.azylivraison.optimization.domain.OptimizationComparisonResult.PackageTransfer;
import com.azylivraison.optimization.domain.OptimizationComparisonResult.StrategyMetrics;
import com.azylivraison.optimization.domain.OptimizationResult;
import com.azylivraison.optimization.domain.OptimizationResult.CourierRoute;
import com.azylivraison.optimization.domain.OptimizationResult.DataContext;
import com.azylivraison.optimization.domain.OptimizationResult.OptimizationStatus;
import com.azylivraison.optimization.domain.OptimizationResult.OptimizationSummary;
import com.azylivraison.optimization.domain.OptimizationResult.RouteStop;
import com.azylivraison.optimization.domain.OptimizationResult.RouteStopType;
import com.azylivraison.optimization.domain.ViaHubOptimizationResult;
import com.azylivraison.optimization.domain.ViaHubRunPolicy;
import com.azylivraison.optimization.service.ViaHubOptimizationFacade;
import com.azylivraison.planning.domain.Courier;
import com.azylivraison.planning.domain.DeliveryGroup;
import com.azylivraison.planning.domain.DeliveryPackage;
import com.azylivraison.planning.domain.DeliveryPlan;
import com.azylivraison.planning.domain.RoutingPreset;
import com.azylivraison.routing.domain.GeoJsonLineString;
import com.azylivraison.routing.domain.RoutingLeg;
import com.azylivraison.routing.domain.RoutingWaypoint;
import com.azylivraison.routing.provider.RoutingProvider;
import com.azylivraison.routing.provider.RoutingRouteData;

import org.mockito.ArgumentCaptor;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import com.azylivraison.dispatch.service.DispatchCollectionGuard;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class DispatchApiIntegrationTest {

    @MockitoSpyBean
    private DispatchCollectionGuard dispatchCollections;

    private static final UUID ADMIN_ID = UUID.fromString("20000000-0000-0000-0000-000000000001");
    private static final UUID CLIENT_ID = UUID.fromString("20000000-0000-0000-0000-000000000002");
    private static final UUID COURIER_ID = UUID.fromString("20000000-0000-0000-0000-000000000003");
    private static final UUID REQUEST_ID = UUID.fromString("20000000-0000-0000-0000-000000000004");
    private static final UUID PACKAGE_ID = UUID.fromString("20000000-0000-0000-0000-000000000005");
    private static final OffsetDateTime DEPARTURE = OffsetDateTime.of(
            2026, 8, 24, 6, 0, 0, 0, ZoneOffset.ofHours(3));

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private com.azylivraison.dispatch.service.ManualDispatchService manualDispatchService;

    @MockitoBean
    private ViaHubOptimizationFacade optimizationFacade;

    @MockitoBean
    private RoutingProvider routingProvider;

    @BeforeEach
    void prepareQueue() {
        // Most scenarios replay the legacy solver and pickup-based editor.
        org.mockito.Mockito.doNothing().when(dispatchCollections).requireReady(DEPARTURE.toLocalDate());
        reset(optimizationFacade, routingProvider);
        when(routingProvider.name()).thenReturn("TEST");
        insertAccount(ADMIN_ID, "dispatch-admin", "Administrateur", "ADMIN");
        insertAccount(CLIENT_ID, "dispatch-client", "Boutique Soa", "CLIENT");
        jdbcTemplate.update("""
                UPDATE operational_settings
                SET default_hub_label = 'Point de ralliement Antanimena',
                    default_hub_query = 'Antanimena, Antananarivo',
                    default_hub_latitude = -18.8952,
                    default_hub_longitude = 47.5183
                WHERE id = 1
                """);
        jdbcTemplate.update("""
                INSERT INTO courier_profile (
                    id, name, contact, vehicle_type, default_departure_time,
                    departure_location_label, departure_location_query,
                    departure_latitude, departure_longitude
                ) VALUES (?, 'Soa', '034 00 000 01', 'MOTO', '06:00:00',
                          'Alasora', 'Alasora, Madagascar', -18.9553, 47.5675)
                """, COURIER_ID);
        jdbcTemplate.update("""
                INSERT INTO delivery_request (
                    id, owner_account_id, requested_date,
                    pickup_label, pickup_query, pickup_latitude, pickup_longitude,
                    capacity_limit_snapshot, capacity_current_snapshot,
                    capacity_requested_snapshot, capacity_projected_snapshot
                ) VALUES (?, ?, '2026-08-24',
                          'Boutique Analakely', 'Analakely, Antananarivo', -18.9081, 47.5210,
                          100, 0, 1, 1)
                """, REQUEST_ID, CLIENT_ID);
        jdbcTemplate.update("""
                INSERT INTO delivery_package (
                    id, delivery_request_id, sequence_number,
                    recipient_name, faritra,
                    destination_label, destination_query,
                    destination_latitude, destination_longitude,
                    contact, amount_to_collect_ariary, mobile_money_paid,
                    desired_delivery_time,
                    pricing_zone_id, pricing_zone_name, delivery_fee_ariary,
                    distance_from_center_meters, pricing_distance_mode, pricing_zone_max_distance_meters,
                    pricing_policy_version, pricing_policy_id,
                    base_delivery_fee_ariary, weight_surcharge_ariary, time_surcharge_ariary,
                    effective_weight_kg, weight_source, priority_at
                ) VALUES (?, ?, 1, 'Rakoto', TRUE,
                          'Ampasapito', 'Ampasapito, Antananarivo', -18.8990, 47.5440,
                          '034 11 222 33', 45000, FALSE,
                          '23:30:00',
                          '71000000-0000-0000-0000-000000000001', 'Centre-ville', 3000,
                          2448, 'AIR_DISTANCE', 2500, 7, 1,
                          2000, 400, 600,
                          2.5, 'PROVIDED', CURRENT_TIMESTAMP)
                """, PACKAGE_ID, REQUEST_ID);
        when(optimizationFacade.optimize(any(DeliveryPlan.class), any(ViaHubRunPolicy.class)))
                .thenAnswer(invocation -> successfulResult(invocation.getArgument(0), invocation.getArgument(1)));
    }

    @Test
    void persistsAndReturnsOneViaHubScheduleIdempotently() throws Exception {
        String body = """
                {
                  "serviceDate": "2026-08-24",
                  "courierIds": ["%s"]
                }
                """.formatted(COURIER_ID);

        MvcResult first = mockMvc.perform(post("/api/admin/dispatch-plans")
                        .with(admin())
                        .header("Idempotency-Key", "dispatch-2026-08-24")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isCreated())
                .andExpect(header().exists(HttpHeaders.LOCATION))
                .andExpect(jsonPath("$.plan.strategy").value("VIA_HUB"))
                .andExpect(jsonPath("$.plan.status").value("READY"))
                .andExpect(jsonPath("$.plan.assignedPackageCount").value(1))
                .andExpect(jsonPath("$.result.summary.assignedPackageCount").value(1))
                .andExpect(jsonPath("$.hubExecution.manifests[0].courierName").value("Soa"))
                .andExpect(jsonPath("$.packages[0].recipientName").value("Rakoto"))
                .andExpect(jsonPath("$.packages[0].cashToCollectAriary").value(45000))
                .andExpect(jsonPath("$.packages[0].pricingZoneName").value("Centre-ville"))
                .andExpect(jsonPath("$.packages[0].deliveryFeeAriary").value(3000))
                .andExpect(jsonPath("$.packages[0].distanceFromCenterMeters").value(2448))
                .andExpect(jsonPath("$.packages[0].pricingDistanceMode").value("AIR_DISTANCE"))
                .andExpect(jsonPath("$.packages[0].pricingPolicyVersion").value(7))
                .andExpect(jsonPath("$.packages[0].pricingPolicyId").value(1))
                .andExpect(jsonPath("$.packages[0].baseDeliveryFeeAriary").value(2000))
                .andExpect(jsonPath("$.packages[0].weightSurchargeAriary").value(400))
                .andExpect(jsonPath("$.packages[0].timeSurchargeAriary").value(600))
                .andExpect(jsonPath("$.packages[0].desiredDeliveryTime").value(org.hamcrest.Matchers.startsWith("23:30")))
                .andExpect(jsonPath("$.packages[0].desiredDeliveryEndTime").value(org.hamcrest.Matchers.startsWith("00:30")))
                .andExpect(jsonPath("$.packages[0].desiredDeliveryEndsNextDay").value(true))
                .andReturn();

        String id = objectMapper.readTree(first.getResponse().getContentAsString())
                .get("plan").get("id").asText();

        mockMvc.perform(post("/api/admin/dispatch-plans")
                        .with(admin())
                        .header("Idempotency-Key", "dispatch-2026-08-24")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.id").value(id));

        mockMvc.perform(get("/api/admin/dispatch-plans/{id}", id).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.id").value(id));

        mockMvc.perform(get("/api/admin/dispatch-plans")
                        .param("date", "2026-08-24")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(id))
                .andExpect(jsonPath("$[0].strategy").value("VIA_HUB"));

        ArgumentCaptor<DeliveryPlan> planCaptor = ArgumentCaptor.forClass(DeliveryPlan.class);
        verify(optimizationFacade, times(1)).optimize(planCaptor.capture(), any(ViaHubRunPolicy.class));
        var deliveryWindow = planCaptor.getValue().clients().getFirst().deliveryGroups().getFirst()
                .packages().getFirst().deliveryWindow();
        org.assertj.core.api.Assertions.assertThat(deliveryWindow.startAt())
                .isEqualTo(OffsetDateTime.of(2026, 8, 24, 23, 30, 0, 0, ZoneOffset.ofHours(3)));
        org.assertj.core.api.Assertions.assertThat(deliveryWindow.endAt())
                .isEqualTo(OffsetDateTime.of(2026, 8, 25, 0, 30, 0, 0, ZoneOffset.ofHours(3)));
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM delivery_package WHERE id = ?", String.class, PACKAGE_ID))
                .isEqualTo("DISPATCHED");
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM delivery_request WHERE id = ?", String.class, REQUEST_ID))
                .isEqualTo("DISPATCHED");
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM dispatch_stop WHERE dispatch_plan_id = ?", Integer.class, UUID.fromString(id)))
                .isEqualTo(4);
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT delivery_fee_ariary FROM dispatch_package_outcome WHERE dispatch_plan_id = ?",
                Long.class, UUID.fromString(id))).isEqualTo(3000L);
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT pricing_policy_id FROM dispatch_package_outcome WHERE dispatch_plan_id = ?",
                Short.class, UUID.fromString(id))).isEqualTo((short) 1);
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT base_delivery_fee_ariary FROM dispatch_package_outcome WHERE dispatch_plan_id = ?",
                Long.class, UUID.fromString(id))).isEqualTo(2000L);
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT weight_surcharge_ariary FROM dispatch_package_outcome WHERE dispatch_plan_id = ?",
                Long.class, UUID.fromString(id))).isEqualTo(400L);
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT time_surcharge_ariary FROM dispatch_package_outcome WHERE dispatch_plan_id = ?",
                Long.class, UUID.fromString(id))).isEqualTo(600L);
    }

    @Test
    void keepsDispatchEndpointsRestrictedToAdministrators() throws Exception {
        mockMvc.perform(get("/api/admin/dispatch-plans").with(client()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }

    @Test
    void validatesTheCourierSelectionBeforeDispatching() throws Exception {
        mockMvc.perform(post("/api/admin/dispatch-plans")
                        .with(admin())
                        .header("Idempotency-Key", "invalid-dispatch")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"serviceDate":"2026-08-24","courierIds":[]}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("DISPATCH_VALIDATION_FAILED"))
                .andExpect(jsonPath("$.message").value("Validation impossible."));
    }

    @Test
    void recoversAStaleInterruptedDispatchBeforeCreatingTheDailyPlan() throws Exception {
        UUID stalePlanId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO dispatch_plan (
                    id, service_date, status, strategy, created_by_account_id,
                    idempotency_key, request_hash,
                    hub_label, hub_latitude, hub_longitude,
                    input_snapshot_json, policy_snapshot_json,
                    selected_package_count, selected_courier_count, created_at
                ) VALUES (?, '2026-08-24', 'GENERATING', 'VIA_HUB', ?,
                          ?, ?, 'Ancien siège', -18.90, 47.52, '{}', '{}', 1, 1, ?)
                """, stalePlanId, ADMIN_ID, "stale-" + stalePlanId, "0".repeat(64),
                Timestamp.from(Instant.now().minusSeconds(31 * 60)));
        jdbcTemplate.update("""
                INSERT INTO delivery_operation_day (
                    service_date, status, admissions_closed_at, dispatch_plan_id
                ) VALUES ('2026-08-24', 'DISPATCHING', CURRENT_TIMESTAMP, ?)
                """, stalePlanId);

        mockMvc.perform(post("/api/admin/dispatch-plans")
                        .with(admin())
                        .header("Idempotency-Key", "replacement-after-crash")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "serviceDate": "2026-08-24",
                                  "courierIds": ["%s"]
                                }
                                """.formatted(COURIER_ID)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.plan.status").value("READY"));

        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM dispatch_plan WHERE id = ?", String.class, stalePlanId))
                .isEqualTo("FAILED");
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM delivery_operation_day_event
                WHERE service_date = '2026-08-24' AND event_type = 'STALE_DISPATCH_RECOVERED'
                """, Integer.class)).isEqualTo(1);
    }

    @Test
    void turnsAStaleIdempotentReplayIntoAnAuditedFailure() throws Exception {
        UUID stalePlanId = UUID.randomUUID();
        String key = "stale-idempotent-replay";
        String canonical = "2026-08-24\n" + COURIER_ID + "\nALL_ELIGIBLE\nDEFAULT_HUB";
        String requestHash = HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8)));
        jdbcTemplate.update("""
                INSERT INTO dispatch_plan (
                    id, service_date, status, strategy, created_by_account_id,
                    idempotency_key, request_hash,
                    hub_label, hub_latitude, hub_longitude,
                    input_snapshot_json, policy_snapshot_json,
                    selected_package_count, selected_courier_count, created_at
                ) VALUES (?, '2026-08-24', 'GENERATING', 'VIA_HUB', ?,
                          ?, ?, 'Ancien siège', -18.90, 47.52, '{}',
                          '{"pickupServiceSeconds":600,"hubTransferSeconds":900,"deliveryServiceSeconds":300,"deliveryWindowEarlyToleranceSeconds":0,"deliveryWindowLateToleranceSeconds":1800,"windowAppliesTo":"DELIVERY"}',
                          1, 1, ?)
                """, stalePlanId, ADMIN_ID, key, requestHash,
                Timestamp.from(Instant.now().minusSeconds(31 * 60)));
        jdbcTemplate.update("""
                INSERT INTO delivery_operation_day (
                    service_date, status, admissions_closed_at, dispatch_plan_id
                ) VALUES ('2026-08-24', 'DISPATCHING', CURRENT_TIMESTAMP, ?)
                """, stalePlanId);

        mockMvc.perform(post("/api/admin/dispatch-plans")
                        .with(admin())
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "serviceDate": "2026-08-24",
                                  "courierIds": ["%s"]
                                }
                                """.formatted(COURIER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.id").value(stalePlanId.toString()))
                .andExpect(jsonPath("$.plan.status").value("FAILED"));

        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject("""
                SELECT status FROM delivery_operation_day WHERE service_date = '2026-08-24'
                """, String.class)).isEqualTo("OPEN");
        verify(optimizationFacade, times(0)).optimize(any(DeliveryPlan.class), any(ViaHubRunPolicy.class));
    }

    @Test
    void dispatchesOnlyTheSelectedActivityDate() throws Exception {
        UUID oldRequestId = UUID.randomUUID();
        UUID oldPackageId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO delivery_request (
                    id, owner_account_id, requested_date,
                    pickup_label, pickup_latitude, pickup_longitude,
                    capacity_limit_snapshot, capacity_current_snapshot,
                    capacity_requested_snapshot, capacity_projected_snapshot
                ) VALUES (?, ?, '2026-08-23', 'Ancien retrait', -18.91, 47.52, 100, 0, 1, 1)
                """, oldRequestId, CLIENT_ID);
        jdbcTemplate.update("""
                INSERT INTO delivery_package (
                    id, delivery_request_id, sequence_number,
                    recipient_name, faritra,
                    destination_label, destination_latitude, destination_longitude,
                    contact, amount_to_collect_ariary, mobile_money_paid,
                    effective_weight_kg, weight_source, priority_at
                ) VALUES (?, ?, 1, 'Ancien destinataire', FALSE,
                          'Ancienne destination', -18.90, 47.53,
                          '034 00 000 09', 1000, FALSE,
                          1, 'DEFAULT_SETTING', CURRENT_TIMESTAMP)
                """, oldPackageId, oldRequestId);

        mockMvc.perform(post("/api/admin/dispatch-plans")
                        .with(admin())
                        .header("Idempotency-Key", "strict-daily-queue")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "serviceDate": "2026-08-24",
                                  "courierIds": ["%s"]
                                }
                                """.formatted(COURIER_ID)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.plan.selectedPackageCount").value(1));

        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM delivery_package WHERE id = ?", String.class, oldPackageId))
                .isEqualTo("PENDING");
    }

    @Test
    void cancellingAnUntouchedPlanReopensAdmissions() throws Exception {
        MvcResult created = createReadyPlan("cancel-ready-plan");
        String planId = objectMapper.readTree(created.getResponse().getContentAsString())
                .get("plan").get("id").asText();

        mockMvc.perform(post("/api/admin/dispatch-plans/{id}/cancel", planId)
                        .with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedVersion":0,"reason":"Livreur indisponible"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.status").value("CANCELLED"))
                .andExpect(jsonPath("$.plan.version").value(1))
                .andExpect(jsonPath("$.plan.archiveReason").value("Livreur indisponible"))
                .andExpect(jsonPath("$.plan.editable").value(false));

        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM delivery_package WHERE id = ?", String.class, PACKAGE_ID))
                .isEqualTo("PENDING");
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT dispatch_plan_id FROM delivery_package WHERE id = ?", UUID.class, PACKAGE_ID))
                .isNull();
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject("""
                SELECT status FROM delivery_operation_day WHERE service_date = '2026-08-24'
                """, String.class)).isEqualTo("OPEN");
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject("""
                SELECT admissions_closed_at IS NULL
                FROM delivery_operation_day WHERE service_date = '2026-08-24'
                """, Boolean.class)).isTrue();
    }

    @Test
    void cancellingDispatchRequiresExplicitReopeningBeforeNewRequestsWithinQuota() throws Exception {
        String today = java.time.LocalDate.now(java.time.ZoneId.of("Indian/Antananarivo")).toString();
        jdbcTemplate.update("UPDATE delivery_package SET held_by_courier_id = ? WHERE id = ?", COURIER_ID, PACKAGE_ID);
        String period = "/api/admin/delivery-packages/collections/period";
        jdbcTemplate.update("UPDATE delivery_request SET requested_date = ? WHERE id = ?", java.time.LocalDate.parse(today), REQUEST_ID);
        mockMvc.perform(put(period).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"date":"%s","revision":0,"closed":true,"remaining":[]}
                                """.formatted(today)))
                .andExpect(status().isNoContent());
        jdbcTemplate.update("UPDATE operational_settings SET daily_package_limit = 3 WHERE id = 1");
        String request = """
                {"requestedDate":"%s",
                 "pickup":{"label":"Boutique","latitude":-18.9089,"longitude":47.5212},
                 "packages":[{"recipientName":"Soa","faritra":false,
                   "destination":{"label":"Analakely","latitude":-18.9096,"longitude":47.5236},
                   "contact":"0341111111","amountToCollectAriary":25000,"mobileMoneyPaid":false}]}
                """.formatted(today);
        ManualDispatchDraft draft = manualDraft("closed-before-cancellation", List.of(COURIER_ID), today);
        ManualDispatchDraft saved = saveManual(draft,
                List.of(),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        var finalized = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id())
                        .with(admin()).contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk()).andReturn();
        String planId = objectMapper.readTree(finalized.getResponse().getContentAsString()).path("plan").path("id").asText();
        mockMvc.perform(post("/api/client/delivery-requests").with(client())
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DELIVERY_DATE_CLOSED"));

        mockMvc.perform(post("/api/admin/dispatch-plans/{id}/cancel", planId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":0,\"reason\":\"Nouveaux colis\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.plan.status").value("CANCELLED"));
        mockMvc.perform(post("/api/client/delivery-requests").with(client())
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DELIVERY_DATE_CLOSED"));
        mockMvc.perform(put(period).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"date":"%s","revision":1,"closed":false,"remaining":[]}
                                """.formatted(today)))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/api/client/delivery-requests").with(client())
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isCreated());
        mockMvc.perform(post("/api/admin/clients/{id}/delivery-requests", CLIENT_ID).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isCreated());
        mockMvc.perform(post("/api/client/delivery-requests").with(client())
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DAILY_CAPACITY_EXCEEDED"));
        var items = jdbcTemplate.query("""
                SELECT p.id, p.version FROM delivery_package p JOIN delivery_request r ON r.id = p.delivery_request_id
                WHERE r.requested_date = ? AND p.held_by_courier_id IS NULL
                """, (rs, i) -> Map.of("packageId", rs.getString("id"), "version", rs.getLong("version")),
                java.time.LocalDate.parse(today));
        assertEquals(2, items.size());
        mockMvc.perform(post("/api/admin/delivery-packages/collections").with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(
                                Map.of("date", today, "action", "COLLECT", "courierId", COURIER_ID, "items", items))))
                .andExpect(status().isNoContent());
        mockMvc.perform(put(period).with(admin()).contentType(MediaType.APPLICATION_JSON).content("""
                        {"date":"%s","revision":2,"closed":true,"remaining":[]}
                        """.formatted(today)))
                .andExpect(status().isNoContent());
        ManualDispatchDraft next = manualDraft("after-cancellation", List.of(COURIER_ID), today);
        assertTrue(next.pickups().isEmpty());
        assertEquals(List.of(0, 1, 2), next.deliveries().stream().map(ManualDispatchDraft.Delivery::order).toList());
        assertEquals(3, next.packages().size());
        assertTrue(next.packages().stream().anyMatch(parcel -> PACKAGE_ID.equals(parcel.packageId())));
    }

    @Test
    void refusesToCancelAfterAResultWasRecorded() throws Exception {
        MvcResult created = createReadyPlan("cancel-after-outcome");
        String planId = objectMapper.readTree(created.getResponse().getContentAsString())
                .get("plan").get("id").asText();
        jdbcTemplate.update("""
                UPDATE delivery_package
                SET final_outcome = 'DELIVERED', actual_collected_ariary = 45000,
                    outcome_recorded_at = CURRENT_TIMESTAMP,
                    outcome_recorded_by_account_id = ?
                WHERE id = ?
                """, ADMIN_ID, PACKAGE_ID);

        mockMvc.perform(post("/api/admin/dispatch-plans/{id}/cancel", planId)
                        .with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedVersion":0,"reason":"Changement tardif"}
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DISPATCH_CONFLICT"))
                .andExpect(jsonPath("$.message").value(
                        org.hamcrest.Matchers.containsString("résultat renseigné")));

        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT lifecycle_status FROM dispatch_plan WHERE id = ?", String.class, UUID.fromString(planId)))
                .isEqualTo("ACTIVE");
    }

    @Test
    void regeneratesTheExactCohortAndLinksBothRevisions() throws Exception {
        MvcResult created = createReadyPlan("regenerate-source");
        var source = objectMapper.readTree(created.getResponse().getContentAsString()).get("plan");
        String sourceId = source.get("id").asText();
        UUID laterRequestId = UUID.randomUUID();
        UUID laterPackageId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO delivery_request (
                    id, owner_account_id, requested_date,
                    pickup_label, pickup_latitude, pickup_longitude,
                    capacity_limit_snapshot, capacity_current_snapshot,
                    capacity_requested_snapshot, capacity_projected_snapshot
                ) VALUES (?, ?, '2026-08-24', 'Retrait arrivé plus tard', -18.91, 47.52, 100, 1, 1, 2)
                """, laterRequestId, CLIENT_ID);
        jdbcTemplate.update("""
                INSERT INTO delivery_package (
                    id, delivery_request_id, sequence_number,
                    recipient_name, faritra,
                    destination_label, destination_latitude, destination_longitude,
                    contact, amount_to_collect_ariary, mobile_money_paid,
                    effective_weight_kg, weight_source, priority_at
                ) VALUES (?, ?, 1, 'Nouvelle demande', FALSE,
                          'Nouvelle destination', -18.90, 47.53,
                          '034 00 000 10', 10000, FALSE,
                          1, 'DEFAULT_SETTING', CURRENT_TIMESTAMP)
                """, laterPackageId, laterRequestId);

        MvcResult regenerated = mockMvc.perform(post("/api/admin/dispatch-plans/{id}/regenerate", sourceId)
                        .with(admin())
                        .header("Idempotency-Key", "regenerate-exact-cohort")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedVersion": 0,
                                  "reason": "Changer la sélection de livreurs",
                                  "courierIds": ["%s"],
                                  "includeNewPending": false
                                }
                                """.formatted(COURIER_ID)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.plan.revision").value(2))
                .andExpect(jsonPath("$.plan.supersedesPlanId").value(sourceId))
                .andExpect(jsonPath("$.plan.selectedPackageCount").value(1))
                .andReturn();

        String replacementId = objectMapper.readTree(regenerated.getResponse().getContentAsString())
                .get("plan").get("id").asText();
        mockMvc.perform(get("/api/admin/dispatch-plans/{id}", sourceId).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.status").value("SUPERSEDED"));
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT dispatch_plan_id FROM delivery_package WHERE id = ?", UUID.class, PACKAGE_ID))
                .isEqualTo(UUID.fromString(replacementId));
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM delivery_package WHERE id = ?", String.class, laterPackageId))
                .isEqualTo("PENDING");
        mockMvc.perform(post("/api/admin/dispatch-plans/{id}/regenerate", sourceId)
                        .with(admin())
                        .header("Idempotency-Key", "regenerate-exact-cohort")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedVersion": 2,
                                  "reason": "Changer la sélection de livreurs",
                                  "courierIds": ["%s"],
                                  "includeNewPending": false
                                }
                                """.formatted(COURIER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.id").value(replacementId));
        verify(optimizationFacade, times(2)).optimize(any(DeliveryPlan.class), any(ViaHubRunPolicy.class));
    }

    @Test
    void replacesTheDistributionOrderWithAnOptimisticallyLockedManualLayout() throws Exception {
        MvcResult created = createReadyPlan("manual-layout-source");
        String planId = objectMapper.readTree(created.getResponse().getContentAsString())
                .get("plan").get("id").asText();
        when(routingProvider.route(any())).thenAnswer(invocation -> {
            List<com.azylivraison.routing.domain.RoutingPoint> points = invocation.getArgument(0);
            return new RoutingRouteData(
                    2_900,
                    480,
                    new GeoJsonLineString(List.of(
                            List.of(points.get(0).longitude(), points.get(0).latitude()),
                            List.of(points.get(1).longitude(), points.get(1).latitude()))),
                    List.of(
                            new RoutingWaypoint(points.get(0).id(), points.get(0).latitude(), points.get(0).longitude(),
                                    points.get(0).latitude(), points.get(0).longitude(), 0, "Hub"),
                            new RoutingWaypoint(points.get(1).id(), points.get(1).latitude(), points.get(1).longitude(),
                                    points.get(1).latitude(), points.get(1).longitude(), 0, "Destination")),
                    List.of(new RoutingLeg(
                            0, 1, points.get(0).id(), points.get(1).id(), 2_900, 480, "Route test")));
        });

        mockMvc.perform(put("/api/admin/dispatch-plans/{id}/manual-layout", planId)
                        .with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedVersion": 0,
                                  "reason": "Ordre confirmé par l'exploitation",
                                  "assignments": [{
                                    "packageId": "%s",
                                    "distributorCourierId": "%s",
                                    "deliveryOrder": 1
                                  }]
                                }
                                """.formatted(PACKAGE_ID, COURIER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.mode").value("MANUAL"))
                .andExpect(jsonPath("$.plan.version").value(1))
                .andExpect(jsonPath("$.packages[0].distributorCourierId").value(COURIER_ID.toString()))
                .andExpect(jsonPath("$.packages[0].deliveryOrder").value(1))
                .andExpect(jsonPath("$.stops[3].type").value("DELIVERY"));
    }

    private MvcResult createReadyPlan(String idempotencyKey) throws Exception {
        return mockMvc.perform(post("/api/admin/dispatch-plans")
                        .with(admin())
                        .header("Idempotency-Key", idempotencyKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"serviceDate":"2026-08-24","courierIds":["%s"]}
                                """.formatted(COURIER_ID)))
                .andExpect(status().isCreated())
                .andReturn();
    }

    private ViaHubOptimizationResult successfulResult(DeliveryPlan plan, ViaHubRunPolicy policy) {
        Courier courier = plan.couriers().getFirst();
        DeliveryGroup group = plan.clients().getFirst().deliveryGroups().getFirst();
        DeliveryPackage deliveryPackage = group.packages().getFirst();
        OffsetDateTime pickupAt = DEPARTURE.plusMinutes(10);
        OffsetDateTime meetingAt = DEPARTURE.plusMinutes(20);
        OffsetDateTime redistributedAt = meetingAt.plus(policy.operationalPolicy().hubTransferDuration());
        OffsetDateTime deliveryAt = redistributedAt.plusMinutes(10);
        OffsetDateTime completedAt = deliveryAt.plus(policy.operationalPolicy().deliveryServiceDuration());

        RouteStop pickup = new RouteStop(
                1, RouteStopType.PICKUP,
                plan.clients().getFirst().id(), plan.clients().getFirst().name(),
                group.id(), group.name(), deliveryPackage.id(), deliveryPackage.label(),
                deliveryPackage.phone(), deliveryPackage.weightKg(), group.pickup(), pickupAt,
                1_000, 240, 1_000, 240);
        RouteStop delivery = new RouteStop(
                2, RouteStopType.DELIVERY,
                plan.clients().getFirst().id(), plan.clients().getFirst().name(),
                group.id(), group.name(), deliveryPackage.id(), deliveryPackage.label(),
                deliveryPackage.phone(), deliveryPackage.weightKg(), deliveryPackage.destination(), deliveryAt,
                4_000, 600, 5_000, 840);
        CourierRoute route = new CourierRoute(
                courier.id(), courier.name(), courier.vehicleType(), deliveryPackage.weightKg(),
                courier.maxWeightKg(), courier.maxWeightKg().subtract(deliveryPackage.weightKg()),
                new BigDecimal("8.33"), courier.departureLocation(), courier.departureAt(), completedAt,
                5_000, 3_000, List.of(pickup, delivery));
        OptimizationResult result = new OptimizationResult(
                "1.0", plan.planId(), DEPARTURE, OptimizationStatus.SUCCESS, "ROUTING_SUCCESS", 25,
                new DataContext("TEST", RoutingPreset.MAIN_ROADS, "OR_TOOLS", "9.15"),
                new OptimizationSummary(1, 1, 0, 1, 1, deliveryPackage.weightKg(), 5_000, 3_000),
                List.of(route), List.of(), List.of());

        PackageReference reference = new PackageReference(
                deliveryPackage.id(), deliveryPackage.label(), deliveryPackage.weightKg(),
                plan.clients().getFirst().id(), plan.clients().getFirst().name(), group.id(), group.name());
        CourierHubManifest manifest = new CourierHubManifest(
                courier.id(), courier.name(), List.of(HubRole.COLLECTION, HubRole.DISTRIBUTION),
                meetingAt, redistributedAt, 0,
                deliveryPackage.weightKg(), deliveryPackage.weightKg(),
                List.of(reference), List.of(reference), List.of(), List.of(), List.of(reference));
        HubExecution hubExecution = new HubExecution(
                plan.redistributionHub(), meetingAt, redistributedAt,
                2_000, 0, 3_000, 0,
                List.of(manifest),
                List.of(new PackageTransfer(
                        reference, courier.id(), courier.name(), courier.id(), courier.name(), false,
                        meetingAt, redistributedAt)));
        StrategyMetrics metrics = new StrategyMetrics(
                1, 1, 1, 0, 0, 0, 5_000, completedAt, 1,
                840, 0,
                policy.operationalPolicy().pickupServiceDuration().toSeconds()
                        + policy.operationalPolicy().hubTransferDuration().toSeconds()
                        + policy.operationalPolicy().deliveryServiceDuration().toSeconds());
        OperationalPolicySnapshot snapshot = new OperationalPolicySnapshot(
                policy.operationalPolicy().pickupServiceDuration().toSeconds(),
                policy.operationalPolicy().hubTransferDuration().toSeconds(),
                policy.operationalPolicy().deliveryServiceDuration().toSeconds(),
                policy.operationalPolicy().deliveryWindowEarlyTolerance().toSeconds(),
                policy.operationalPolicy().deliveryWindowLateTolerance().toSeconds(),
                "SERVICE_START");
        return new ViaHubOptimizationResult(result, hubExecution, metrics, snapshot);
    }

    private org.springframework.test.web.servlet.request.RequestPostProcessor admin() {
        return jwt()
                .jwt(token -> token.subject("admin")
                        .claim("accountId", ADMIN_ID.toString())
                        .claim("role", "ADMIN"))
                .authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }

    private org.springframework.test.web.servlet.request.RequestPostProcessor client() {
        return jwt()
                .jwt(token -> token.subject("client")
                        .claim("accountId", CLIENT_ID.toString())
                        .claim("role", "CLIENT"))
                .authorities(new SimpleGrantedAuthority("ROLE_CLIENT"));
    }

    @Test
    void manualDraftIsDurableIdempotentAndPreventsAnotherDispatch() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-draft-1", List.of(COURIER_ID));
        assertEquals(draft.id(), manualDraft("manual-draft-1", List.of(COURIER_ID)).id());
        assertEquals(1, draft.pickups().size());
        assertTrue(draft.collections().isEmpty());
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/active?date=2026-08-24").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(draft.id().toString()));
        mockMvc.perform(post("/api/admin/dispatch-plans").with(admin()).header("Idempotency-Key", "legacy-blocked")
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID)))))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin()).header("Idempotency-Key", "other-draft")
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID)))))
                .andExpect(status().isConflict());
        assertEquals("OPEN", jdbcTemplate.queryForObject("SELECT status FROM delivery_operation_day WHERE service_date='2026-08-24'", String.class));
        assertEquals(Boolean.TRUE, jdbcTemplate.queryForObject("SELECT admissions_closed_at IS NOT NULL FROM delivery_operation_day WHERE service_date='2026-08-24'", Boolean.class));
        verifyNoInteractions(optimizationFacade);
    }

    @Test
    void manualValidationRequiresAllAssignmentsAndChecksVersions() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-incomplete", List.of(COURIER_ID));
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isUnprocessableEntity());
        var collections = List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0));
        ManualDispatchDraft saved = saveManual(draft, collections, List.of());
        assertEquals(1, saved.version());
        mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", 0, "step", "COLLECTION", "couriers", draft.couriers(),
                        "collections", collections, "deliveries", List.of()))))
                .andExpect(status().isConflict());
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM dispatch_plan", Integer.class));
    }

    @Test
    void manualPlanGroupsExactPickupsKeepsTransfersAndDoesNotUseSolverOrHub() throws Exception {
        UUID secondCourier = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile (id, name, vehicle_type, max_weight_kg_override, default_departure_time,
                    departure_location_label, departure_latitude, departure_longitude)
                VALUES (?, 'Jean', 'MOTO', 0.1, '08:00:00', 'Ankadivato', -18.91, 47.54)
                """, secondCourier);
        UUID secondRequest = UUID.randomUUID(), secondPackage = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO delivery_request (id, owner_account_id, requested_date,
                    pickup_label, pickup_query, pickup_latitude, pickup_longitude,
                    capacity_limit_snapshot, capacity_current_snapshot, capacity_requested_snapshot, capacity_projected_snapshot)
                SELECT ?, owner_account_id, requested_date, 'Autre boutique au même point', pickup_query,
                    pickup_latitude, pickup_longitude, 100, 1, 1, 2 FROM delivery_request WHERE id = ?
                """, secondRequest, REQUEST_ID);
        jdbcTemplate.update("""
                INSERT INTO delivery_package (id, delivery_request_id, sequence_number, recipient_name, faritra,
                    destination_label, destination_latitude, destination_longitude, contact,
                    amount_to_collect_ariary, mobile_money_paid, effective_weight_kg, weight_source, priority_at)
                VALUES (?, ?, 1, 'Rabe', FALSE, 'Ankadivato', -18.91, 47.54, '034', 10000, FALSE, 20, 'PROVIDED', CURRENT_TIMESTAMP)
                """, secondPackage, secondRequest);
        ManualDispatchDraft draft = manualDraft("manual-transfer", List.of(COURIER_ID, secondCourier));
        assertEquals(1, draft.pickups().size());
        assertEquals(2, draft.pickups().getFirst().packageIds().size());
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, secondCourier, 0),
                        new ManualDispatchDraft.Delivery(secondPackage, secondCourier, 1)));
        MvcResult result = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.plan.strategy").value("MANUAL"))
                .andExpect(jsonPath("$.plan.status").value("READY"))
                .andExpect(jsonPath("$.plan.assignedPackageCount").value(2))
                .andExpect(jsonPath("$.packages[0].transferred").value(true))
                .andExpect(jsonPath("$.result").doesNotExist()).andExpect(jsonPath("$.hubExecution").doesNotExist())
                .andExpect(jsonPath("$.plan.totalDistanceMeters").doesNotExist())
                .andReturn();
        String planId = objectMapper.readTree(result.getResponse().getContentAsString()).path("plan").path("id").asText();
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM dispatch_stop WHERE stop_type = 'HUB'", Integer.class));
        assertEquals(2, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM delivery_package WHERE status = 'DISPATCHED'", Integer.class));
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.plan.id").value(planId));
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/for-plan/{id}", planId).with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("FINALIZED"));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM dispatch_plan", Integer.class));
        verifyNoInteractions(optimizationFacade);
        verify(routingProvider, times(0)).route(any());
    }

    @Test
    void manualFinalizationRejectsStaleBusinessInputsEvenIfIdsAreUnchanged() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-changed", List.of(COURIER_ID));
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        jdbcTemplate.update("UPDATE delivery_package SET destination_latitude = -18.95 WHERE id = ?", PACKAGE_ID);
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isConflict());
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM dispatch_plan", Integer.class));
        assertEquals("PENDING", jdbcTemplate.queryForObject("SELECT status FROM delivery_package WHERE id = ?", String.class, PACKAGE_ID));
    }

    @Test
    void pendingEditRefreshesDraftWithoutLosingAssignmentsAndPersistsRealWindow() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-refresh-window", List.of(COURIER_ID));
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        jdbcTemplate.update("""
                UPDATE delivery_package SET contact = '032', desired_delivery_time = TIME '08:00:00',
                    desired_delivery_end_time = TIME '11:30:00', delivery_time_preference = 'CUSTOM'
                WHERE id = ?
                """, PACKAGE_ID);
        manualDispatchService.synchronizePendingPackages(draft.serviceDate(), ADMIN_ID);
        ManualDispatchDraft refreshed = manualDispatchService.get(draft.id());
        assertEquals(saved.collections(), refreshed.collections());
        assertEquals(saved.deliveries(), refreshed.deliveries());
        assertEquals(2, refreshed.version());
        assertEquals("032", refreshed.packages().getFirst().contact());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.packages[0].desiredDeliveryEndTime").value("11:30:00"))
                .andExpect(jsonPath("$.packages[0].deliveryTimePreference").value("CUSTOM"));
    }

    @Test
    void movingTheLastPackageAwayCancelsEmptyDraftAndReopensAdmissions() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-empty-after-reschedule", List.of(COURIER_ID));
        jdbcTemplate.update("UPDATE delivery_package SET cancelled_before_processing_at = CURRENT_TIMESTAMP WHERE id = ?", PACKAGE_ID);
        manualDispatchService.synchronizePendingPackages(draft.serviceDate(), ADMIN_ID);
        assertEquals("CANCELLED", manualDispatchService.get(draft.id()).status());
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM delivery_operation_day WHERE service_date = ? AND admissions_closed_at IS NOT NULL", Integer.class, draft.serviceDate()));
    }

    @Test
    void cancellingOldDraftCannotReopenNewDraftAndClientCannotReadIt() throws Exception {
        ManualDispatchDraft first = manualDraft("manual-cancel-1", List.of(COURIER_ID));
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/cancel", first.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isNoContent());
        assertEquals(Boolean.TRUE, jdbcTemplate.queryForObject("SELECT admissions_closed_at IS NULL FROM delivery_operation_day WHERE service_date='2026-08-24'", Boolean.class));
        ManualDispatchDraft second = manualDraft("manual-cancel-2", List.of(COURIER_ID));
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/cancel", first.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isNoContent());
        assertEquals(Boolean.TRUE, jdbcTemplate.queryForObject("SELECT admissions_closed_at IS NOT NULL FROM delivery_operation_day WHERE service_date='2026-08-24'", Boolean.class));
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/{id}", second.id()).with(
                jwt().authorities(new SimpleGrantedAuthority("ROLE_CLIENT")).jwt(token -> token.claim("accountId", CLIENT_ID.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void reopensManualPlanAtomicallyUntilFirstOutcome() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-edit", List.of(COURIER_ID));
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        var finalized = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk()).andReturn();
        String planId = objectMapper.readTree(finalized.getResponse().getContentAsString()).path("plan").path("id").asText();
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/from-plan/{id}", planId).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.step").value("REVIEW"))
                .andExpect(jsonPath("$.deliveries[0].courierId").value(COURIER_ID.toString()));
        assertEquals("CANCELLED", jdbcTemplate.queryForObject("SELECT lifecycle_status FROM dispatch_plan WHERE id = ?", String.class, UUID.fromString(planId)));
        assertEquals("PENDING", jdbcTemplate.queryForObject("SELECT status FROM delivery_package WHERE id = ?", String.class, PACKAGE_ID));
    }

    @Test
    void manualPlanSupportsDailyOutcomesProgressiveClientClosureReportsAndCompensation() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-workflow", List.of(COURIER_ID));
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        var result = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk()).andReturn();
        String planId = objectMapper.readTree(result.getResponse().getContentAsString()).path("plan").path("id").asText();
        mockMvc.perform(get("/api/admin/delivery-days/2026-08-24").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].distributorCourierId").value(COURIER_ID.toString()));
        mockMvc.perform(put("/api/admin/delivery-days/2026-08-24/packages/{id}/outcome", PACKAGE_ID).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "outcome", "DELIVERED", "actualCourierId", COURIER_ID, "version", 1))))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/from-plan/{id}", planId).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isConflict());
        long dayVersion = jdbcTemplate.queryForObject("SELECT version FROM delivery_operation_day WHERE service_date='2026-08-24'", Long.class);
        var closedClient = mockMvc.perform(post("/api/admin/delivery-days/2026-08-24/clients/{id}/close", CLIENT_ID).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + dayVersion + "}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.allClientsClosed").value(true)).andReturn();
        long nextVersion = objectMapper.readTree(closedClient.getResponse().getContentAsString()).path("dayVersion").asLong();
        mockMvc.perform(get("/api/admin/delivery-days/2026-08-24/reports/clients/{id}.pdf", CLIENT_ID).with(admin()))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/admin/finance/delivery-days/2026-08-24/clients/{id}/courier-compensations", CLIENT_ID).with(admin()))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/admin/delivery-days/2026-08-24/close").with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + nextVersion + "}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CLOSED"));
        mockMvc.perform(get("/api/admin/delivery-days/2026-08-24/reports/general.pdf").with(admin()))
                .andExpect(status().isOk());
    }

    @Test
    void manualSaveRejectsDuplicateOrdersAndPreservesServerOwnedCourierMetadata() throws Exception {
        ManualDispatchDraft draft = manualDraft("manual-integrity", List.of(COURIER_ID));
        var original = draft.couriers().getFirst();
        var changed = new ManualDispatchDraft.DraftCourier(original.courierId(), "Faux nom", "Faux contact", original.vehicleType(),
                BigDecimal.valueOf(900), BigDecimal.valueOf(999), original.departureAt().plusHours(1), original.departure());
        mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", 0, "step", "COLLECTION", "couriers", List.of(changed),
                        "collections", List.of(), "deliveries", List.of()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.couriers[0].name").value("Soa"))
                .andExpect(jsonPath("$.couriers[0].departureAt").value("2026-08-24T07:00:00+03:00"));
        mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", 1, "step", "COLLECTION", "couriers", draft.couriers(),
                        "collections", List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0),
                                new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 1)),
                        "deliveries", List.of()))))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void persistsDeliveryLoadPreferencesThroughFinalizationAndReopeningWithoutConstrainingManualAssignments() throws Exception {
        UUID second = insertLoadCourier("Jean"), third = insertLoadCourier("Baptiste");
        ManualDispatchDraft draft = manualDraft("manual-delivery-loads", List.of(COURIER_ID, second, third));
        // Automatic shares allocate the rounding remainder by UUID, not by selection order.
        assertEquals(List.of(new BigDecimal("33.34"), new BigDecimal("33.33"), new BigDecimal("33.33")),
                draft.couriers().stream().sorted(java.util.Comparator.comparing(c -> c.courierId().toString()))
                        .map(ManualDispatchDraft.DraftCourier::deliveryLoadPercent).toList());

        var couriers = List.of(withLoad(draft.couriers().get(0), "50"),
                withLoad(draft.couriers().get(1), "30"), withLoad(draft.couriers().get(2), "20"));
        // With fewer parcels than couriers, keep complete manual control: even the
        // lightest target may receive the only parcel and the others may be idle.
        var saved = saveManualWithCouriers(draft, couriers,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), second, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, third, 0)));
        assertLoadPreferences(saved, List.of(50, 30, 20));
        assertLoadPreferences(manualDispatchService.get(saved.id()), List.of(50, 30, 20));
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/active?date=2026-08-24").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.couriers[1].deliveryLoadPercent").value(30));

        var result = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk()).andReturn();
        UUID plan = UUID.fromString(objectMapper.readTree(result.getResponse().getContentAsString()).path("plan").path("id").asText());
        ManualDispatchDraft snapshot = objectMapper.readValue(jdbcTemplate.queryForObject(
                "SELECT input_snapshot_json FROM dispatch_plan WHERE id = ?", String.class, plan), ManualDispatchDraft.class);
        assertLoadPreferences(snapshot, List.of(50, 30, 20));
        assertLoadPreferences(manualDispatchService.forPlan(plan).orElseThrow(), List.of(50, 30, 20));

        var editing = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/from-plan/{id}", plan).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isOk()).andReturn();
        var reopened = objectMapper.readValue(editing.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertLoadPreferences(reopened, List.of(50, 30, 20));
        assertEquals(saved.collections(), reopened.collections());
        assertEquals(saved.deliveries(), reopened.deliveries());
    }

    @Test
    void olderClientsCannotEraseConfiguredDeliveryLoadPreferences() throws Exception {
        UUID second = insertLoadCourier("Jean");
        var draft = manualDraft("manual-load-omission", List.of(COURIER_ID, second));
        var configured = saveManualWithCouriers(draft,
                List.of(withLoad(draft.couriers().get(0), "70"), withLoad(draft.couriers().get(1), "30")),
                List.of(), List.of());
        List<ManualDispatchDraft.DraftCourier> olderPayload = configured.couriers().stream().map(c ->
                new ManualDispatchDraft.DraftCourier(c.courierId(), "Ignored name", "Ignored contact", c.vehicleType(),
                        BigDecimal.ONE, BigDecimal.ONE, c.departureAt().plusMinutes(10), c.departure())).toList();
        var result = mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", configured.version(), "step", "DELIVERY", "couriers", olderPayload,
                        "collections", List.of(), "deliveries", List.of()))))
                .andExpect(status().isOk()).andReturn();
        var saved = objectMapper.readValue(result.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertEquals(DeliveryAutomationMode.CUSTOM, saved.deliveryAutomationMode());
        assertLoadPreferences(saved, List.of(70, 30));
        assertEquals("Soa", saved.couriers().getFirst().name());
        assertEquals(configured.couriers().getFirst().maxWeightKg(), saved.couriers().getFirst().maxWeightKg());
        assertEquals(configured.couriers().getFirst().departureAt().plusMinutes(10), saved.couriers().getFirst().departureAt());
    }

    @Test
    void legacyDeliveryLoadSnapshotsRemainReadableWithoutRewritingHistory() throws Exception {
        var draft = manualDraft("manual-load-legacy", List.of(COURIER_ID));
        String legacy = jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?",
                String.class, draft.id()).replaceAll(",\\\"deliveryLoadPercent\\\":[0-9.]+", "")
                .replaceAll(",\\\"workType\\\":\\\"[A-Z]+\\\"", "")
                .replaceAll(",\\\"deliveryAutomationMode\\\":\\\"[A-Z]+\\\"", "")
                .replaceAll(",\\\"salariedDeliveryLoadPercent\\\":[0-9.]+", "")
                .replaceAll(",\\\"reliefDeliveryLoadPercent\\\":[0-9.]+", "");
        String legacyHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(objectMapper.writeValueAsBytes(new com.azylivraison.dispatch.domain.CreateDispatchCommand(
                        draft.serviceDate(), List.of(COURIER_ID), null, "manual-load-legacy", ADMIN_ID))));
        jdbcTemplate.update("UPDATE manual_dispatch_draft SET snapshot_json = ?, request_hash = ? WHERE id = ?", legacy, legacyHash, draft.id());
        var reloaded = manualDispatchService.get(draft.id());
        assertNull(reloaded.couriers().getFirst().deliveryLoadPercent());
        assertEquals(DeliveryAutomationMode.CUSTOM, reloaded.deliveryAutomationMode());
        assertEquals(CourierWorkType.SALARIED, reloaded.couriers().getFirst().effectiveWorkType());
        assertEquals(reloaded, manualDraft("manual-load-legacy", List.of(COURIER_ID)));
        assertEquals(legacy, jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?",
                String.class, draft.id()));
        var saved = saveManual(reloaded,
                List.of(new ManualDispatchDraft.Collection(reloaded.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        assertNull(saved.couriers().getFirst().deliveryLoadPercent());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk());
    }

    @Test
    void rejectsIncompleteOrInvalidDeliveryLoadPreferencesWithoutChangingTheDraft() throws Exception {
        UUID second = insertLoadCourier("Jean");
        var draft = manualDraft("manual-load-invalid", List.of(COURIER_ID, second));
        String original = jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?",
                String.class, draft.id());
        List<List<ManualDispatchDraft.DraftCourier>> invalid = List.of(
                List.of(withLoad(draft.couriers().get(0), "50"), withLoad(draft.couriers().get(1), null)),
                List.of(withLoad(draft.couriers().get(0), "50"), withLoad(draft.couriers().get(1), "49.99")),
                List.of(withLoad(draft.couriers().get(0), "0"), withLoad(draft.couriers().get(1), "100")),
                List.of(withLoad(draft.couriers().get(0), "-10"), withLoad(draft.couriers().get(1), "110")),
                List.of(withLoad(draft.couriers().get(0), "100.01"), withLoad(draft.couriers().get(1), "0.01")),
                List.of(withLoad(draft.couriers().get(0), "49.999"), withLoad(draft.couriers().get(1), "50.001")));
        for (var couriers : invalid) {
            mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                            .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                                    "expectedVersion", 0, "step", "DELIVERY", "couriers", couriers,
                                    "collections", List.of(), "deliveries", List.of(), "deliveryAutomationMode", "CUSTOM"))))
                    .andExpect(status().isUnprocessableEntity());
            assertEquals(original, jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?",
                    String.class, draft.id()));
        }
    }

    @Test
    void automaticLoadsSnapshotGlobalGroupsAndDailyOverridesWithoutChangingProfilesOrHistory() throws Exception {
        UUID second = insertLoadCourier("Jean"), third = insertLoadCourier("Baptiste");
        jdbcTemplate.update("UPDATE courier_profile SET work_type = 'RELIEF' WHERE id = ?", second);
        jdbcTemplate.update("UPDATE operational_settings SET salaried_delivery_load_percent = 80, relief_delivery_load_percent = 20 WHERE id = 1");
        var created = mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", "automatic-groups-snapshot").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID, second, third),
                        "courierWorkTypes", Map.of(COURIER_ID, "RELIEF")))))
                .andExpect(status().isOk()).andReturn();
        var draft = objectMapper.readValue(created.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertEquals(DeliveryAutomationMode.AUTOMATIC, draft.deliveryAutomationMode());
        assertLoadPreferences(draft, List.of(10, 10, 80));
        assertEquals(List.of(CourierWorkType.RELIEF, CourierWorkType.RELIEF, CourierWorkType.SALARIED),
                draft.couriers().stream().map(ManualDispatchDraft.DraftCourier::workType).toList());
        assertEquals("SALARIED", jdbcTemplate.queryForObject("SELECT work_type FROM courier_profile WHERE id = ?", String.class, COURIER_ID));

        // Changing today's settings/profiles must not revise this already-created
        // operation. An older PUT omits both mode and type and even supplies stale
        // numeric targets: automatic mode remains authoritative.
        jdbcTemplate.update("UPDATE operational_settings SET salaried_delivery_load_percent = 60, relief_delivery_load_percent = 40 WHERE id = 1");
        jdbcTemplate.update("UPDATE courier_profile SET work_type = 'RELIEF' WHERE id = ?", third);
        var olderCouriers = draft.couriers().stream().map(c -> withLoad(c, "99")).toList();
        var firstSave = mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", 0, "step", "COLLECTION", "couriers", olderCouriers,
                        "collections", List.of(), "deliveries", List.of()))))
                .andExpect(status().isOk()).andReturn();
        var stable = objectMapper.readValue(firstSave.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertLoadPreferences(stable, List.of(10, 10, 80));
        assertEquals(0, stable.salariedDeliveryLoadPercent().compareTo(BigDecimal.valueOf(80)));
        assertEquals(0, stable.reliefDeliveryLoadPercent().compareTo(BigDecimal.valueOf(20)));
        assertEquals(CourierWorkType.RELIEF, stable.couriers().getFirst().workType());

        var couriers = List.of(withWorkType(stable.couriers().get(0), CourierWorkType.SALARIED),
                stable.couriers().get(1), stable.couriers().get(2));
        var collections = List.of(new ManualDispatchDraft.Collection(stable.pickups().getFirst().id(), third, 0));
        var deliveries = List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, second, 0));
        var changed = mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", stable.version(), "step", "REVIEW", "couriers", couriers,
                        "collections", collections, "deliveries", deliveries, "deliveryAutomationMode", "AUTOMATIC"))))
                .andExpect(status().isOk()).andReturn();
        var saved = objectMapper.readValue(changed.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertLoadPreferences(saved, List.of(40, 20, 40));
        assertEquals(collections, saved.collections());
        assertEquals(deliveries, saved.deliveries());

        var finalized = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":2}"))
                .andExpect(status().isOk()).andReturn();
        UUID plan = UUID.fromString(objectMapper.readTree(finalized.getResponse().getContentAsString()).path("plan").path("id").asText());
        var snapshot = objectMapper.readValue(jdbcTemplate.queryForObject("SELECT input_snapshot_json FROM dispatch_plan WHERE id = ?", String.class, plan),
                ManualDispatchDraft.class);
        assertEquals(DeliveryAutomationMode.AUTOMATIC, snapshot.deliveryAutomationMode());
        assertLoadPreferences(snapshot, List.of(40, 20, 40));
        assertEquals(DeliveryAutomationMode.AUTOMATIC, manualDispatchService.forPlan(plan).orElseThrow().deliveryAutomationMode());
        var editing = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/from-plan/{id}", plan).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isOk()).andReturn();
        var reopened = objectMapper.readValue(editing.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertEquals(DeliveryAutomationMode.AUTOMATIC, reopened.deliveryAutomationMode());
        assertEquals(saved.couriers(), reopened.couriers());
        assertEquals(0, reopened.salariedDeliveryLoadPercent().compareTo(BigDecimal.valueOf(80)));
        assertEquals(collections, reopened.collections());
        assertEquals(deliveries, reopened.deliveries());
    }

    @Test
    void manualCreationIdentityIncludesDailyTypesAndModeAndRejectsUnselectedOverrides() throws Exception {
        var body = Map.of("serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID),
                "courierWorkTypes", Map.of(COURIER_ID, "RELIEF"), "deliveryAutomationMode", "AUTOMATIC");
        var first = mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", "daily-type-identity").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body))).andExpect(status().isOk()).andReturn();
        UUID id = UUID.fromString(objectMapper.readTree(first.getResponse().getContentAsString()).path("id").asText());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", "daily-type-identity").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.couriers[0].deliveryLoadPercent").value(100));
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", "daily-type-identity").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID),
                        "courierWorkTypes", Map.of(COURIER_ID, "SALARIED"), "deliveryAutomationMode", "AUTOMATIC"))))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", "daily-type-identity").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID),
                        "courierWorkTypes", Map.of(COURIER_ID, "RELIEF"), "deliveryAutomationMode", "CUSTOM"))))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", "unselected-override").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID),
                        "courierWorkTypes", Map.of(UUID.randomUUID(), "RELIEF")))))
                .andExpect(status().isUnprocessableEntity());
    }

    @Test
    void switchingAutomationModesOnlyChangesTargetsNotManualAssignments() throws Exception {
        UUID second = insertLoadCourier("Jean");
        jdbcTemplate.update("UPDATE courier_profile SET work_type = 'RELIEF' WHERE id = ?", second);
        var created = mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", "custom-mode-at-creation").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID, second),
                        "deliveryAutomationMode", "CUSTOM"))))
                .andExpect(status().isOk()).andReturn();
        var draft = objectMapper.readValue(created.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertEquals(DeliveryAutomationMode.CUSTOM, draft.deliveryAutomationMode());
        assertLoadPreferences(draft, List.of(50, 50));
        var collections = List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0));
        var deliveries = List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, second, 0));
        var custom = saveManualWithCouriers(draft,
                List.of(withLoad(draft.couriers().get(0), "20"), withLoad(draft.couriers().get(1), "80")), collections, deliveries);
        assertLoadPreferences(custom, List.of(20, 80));
        var result = mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", custom.version(), "step", "DELIVERY", "couriers", custom.couriers(),
                        "collections", collections, "deliveries", deliveries, "deliveryAutomationMode", "AUTOMATIC"))))
                .andExpect(status().isOk()).andReturn();
        var automatic = objectMapper.readValue(result.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertLoadPreferences(automatic, List.of(70, 30));
        assertEquals(collections, automatic.collections());
        assertEquals(deliveries, automatic.deliveries());
        assertEquals(CourierWorkType.RELIEF, automatic.couriers().get(1).workType());
        var semiAutomatic = saveManualWithCouriers(automatic,
                List.of(withLoad(automatic.couriers().get(0), "55"), withLoad(automatic.couriers().get(1), "45")), collections, deliveries);
        assertEquals(DeliveryAutomationMode.CUSTOM, semiAutomatic.deliveryAutomationMode());
        assertLoadPreferences(semiAutomatic, List.of(55, 45));
        assertEquals(collections, semiAutomatic.collections());
        assertEquals(deliveries, semiAutomatic.deliveries());
    }

    @Test
    void refreshesBriefingDetailsWithoutRewritingSnapshotsAndRetainsCorrectionsWhenEditingThePlan() throws Exception {
        jdbcTemplate.update("UPDATE delivery_package SET collect_delivery_fee_from_seller = TRUE WHERE id = ?", PACKAGE_ID);
        ManualDispatchDraft draft = manualDraft("corrected-briefing", List.of(COURIER_ID));
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        var finalized = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(true))
                .andReturn();
        UUID planId = UUID.fromString(objectMapper.readTree(finalized.getResponse().getContentAsString()).path("plan").path("id").asText());
        String snapshot = jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?", String.class, saved.id());
        mockMvc.perform(put("/api/admin/delivery-packages/{id}/report-details", PACKAGE_ID).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"expectedVersion":1,"recipientName":"Destinataire corrigé","faritra":false,
                                 "destination":{"label":"Nouveau repère","query":"Longue adresse conservée", "latitude":-18.91,"longitude":47.52},
                                 "contact":"0341111111","amountToCollectAriary":27000,"mobileMoneyPaid":false,
                                 "collectDeliveryFeeFromSeller":false,"weightKg":2}
                                """))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/for-plan/{id}", planId).with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].recipientName").value("Destinataire corrigé"))
                .andExpect(jsonPath("$.packages[0].destination.label").value("Nouveau repère"))
                .andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(false))
                .andExpect(jsonPath("$.collections[0].pickupId").value(draft.pickups().getFirst().id()))
                .andExpect(jsonPath("$.deliveries[0].courierId").value(COURIER_ID.toString()));
        mockMvc.perform(get("/api/admin/dispatch-plans/{id}", planId).with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].recipientName").value("Destinataire corrigé"))
                .andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(false));
        assertEquals(snapshot, jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?", String.class, saved.id()));
        assertEquals(true, jdbcTemplate.queryForObject("SELECT collect_delivery_fee_from_seller FROM dispatch_package_outcome WHERE dispatch_plan_id = ?", Boolean.class, planId));
        var editing = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/from-plan/{id}", planId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].recipientName").value("Destinataire corrigé"))
                .andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(false)).andReturn();
        ManualDispatchDraft next = objectMapper.readValue(editing.getResponse().getContentAsString(), ManualDispatchDraft.class);
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", next.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":0}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].recipientName").value("Destinataire corrigé"));
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/for-plan/{id}", planId).with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(true));
    }

    @Test
    void heldParcelNeedsNoSellerPickupAndKeepsTheRealHolderForTransfers() throws Exception {
        UUID receiver = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile (id, name, vehicle_type, default_departure_time,
                    departure_location_label, departure_latitude, departure_longitude)
                VALUES (?, 'Jean', 'MOTO', '08:00:00', 'Ankadivato', -18.91, 47.54)
                """, receiver);
        jdbcTemplate.update("""
                UPDATE delivery_package SET collected_at = CURRENT_TIMESTAMP, collected_by_courier_id = ?,
                    held_by_courier_id = ?, delivery_fee_ariary = 6500, final_delivery_fee_ariary = 6500 WHERE id = ?
                """, COURIER_ID, COURIER_ID, PACKAGE_ID);
        org.mockito.Mockito.doCallRealMethod().when(dispatchCollections).requireReady(DEPARTURE.toLocalDate());
        String body = objectMapper.writeValueAsString(Map.of("serviceDate", DEPARTURE.toLocalDate(),
                "courierIds", List.of(COURIER_ID, receiver)));
        for (String endpoint : List.of("manual-dispatch-drafts", "dispatch-plans")) {
            mockMvc.perform(post("/api/admin/" + endpoint).with(admin())
                            .header("Idempotency-Key", "before-close-" + endpoint)
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("Terminez les récupérations de cette journée avant le dispatch."));
        }
        jdbcTemplate.update("""
                INSERT INTO delivery_collection_period_event(service_date, revision, closed, actor_account_id, recorded_at)
                VALUES (?, 1, TRUE, ?, CURRENT_TIMESTAMP)
                """, DEPARTURE.toLocalDate(), ADMIN_ID);
        ManualDispatchDraft draft = manualDraft("held-parcel-transfer", List.of(COURIER_ID, receiver));
        assertEquals(ManualDispatchDraft.Step.DELIVERY, draft.step());
        assertEquals(List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)), draft.deliveries());
        assertEquals(draft.id(), manualDraft("held-parcel-transfer", List.of(COURIER_ID, receiver)).id());
        assertTrue(draft.pickups().isEmpty());
        assertEquals(COURIER_ID, draft.packages().getFirst().heldByCourierId());
        assertEquals(6500L, draft.packages().getFirst().finalDeliveryFeeAriary());
        ManualDispatchDraft saved = saveManual(draft, List.of(),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, receiver, 0)));
        MvcResult result = mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.packages[0].collectorCourierId").value(COURIER_ID.toString()))
                .andExpect(jsonPath("$.packages[0].distributorCourierId").value(receiver.toString()))
                .andExpect(jsonPath("$.packages[0].transferred").value(true)).andReturn();
        UUID plan = UUID.fromString(objectMapper.readTree(result.getResponse().getContentAsString()).path("plan").path("id").asText());
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM dispatch_stop WHERE dispatch_plan_id = ? AND stop_type = 'PICKUP'", Integer.class, plan));
        assertEquals(1, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM dispatch_stop WHERE dispatch_plan_id = ? AND courier_id = ? AND stop_type = 'START'", Integer.class, plan, COURIER_ID));
        mockMvc.perform(get("/api/admin/delivery-packages/{id}/timeline", PACKAGE_ID).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.collectorId").value(COURIER_ID.toString()))
                .andExpect(jsonPath("$.holderId").value(receiver.toString()));
        mockMvc.perform(post("/api/admin/dispatch-plans/{id}/cancel", plan).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("""
                                {"expectedVersion":0,"reason":"Livreur indisponible"}
                                """))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/admin/delivery-packages/{id}/timeline", PACKAGE_ID).with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.holderId").value(COURIER_ID.toString()))
                .andExpect(jsonPath("$.collectedAt").isNotEmpty())
                .andExpect(jsonPath("$.events[1].type").value("DISPATCH_CONFIRMED"))
                .andExpect(jsonPath("$.events[2].type").value("DISPATCH_CANCELLED"))
                .andExpect(jsonPath("$.events[2].toStatus").value("AWAITING_DELIVERY"));
        verifyNoInteractions(optimizationFacade);
    }

    @Test
    void rejectsAssignmentsWhenTheExistingParcelHolderIsNotActiveInTheDispatch() throws Exception {
        UUID absent = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile (id, name, vehicle_type, default_departure_time, departure_latitude, departure_longitude)
                VALUES (?, 'Absent', 'MOTO', '08:00:00', -18.91, 47.54)
                """, absent);
        jdbcTemplate.update("UPDATE delivery_package SET held_by_courier_id = ? WHERE id = ?", absent, PACKAGE_ID);
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                        .header("Idempotency-Key", "held-parcel-missing-holder").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("serviceDate", "2026-08-24", "courierIds", List.of(COURIER_ID)))))
                .andExpect(status().isUnprocessableEntity());
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM manual_dispatch_draft", Integer.class));
        assertEquals(0, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM delivery_operation_day WHERE service_date = '2026-08-24'", Integer.class));
    }

    @Test
    void resumesPreUpgradeDraftsWithoutMaskingOtherChangedBusinessInputs() throws Exception {
        ManualDispatchDraft draft = manualDraft("legacy-additive-fields", List.of(COURIER_ID));
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        String legacyJson = jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?", String.class, saved.id())
                .replaceAll(",\\\"finalDeliveryFeeAriary\\\":(?:null|[0-9]+)", "")
                .replaceAll(",\\\"heldByCourierId\\\":(?:null|\\\"[0-9a-fA-F-]+\\\")", "");
        jdbcTemplate.update("UPDATE manual_dispatch_draft SET snapshot_json = ? WHERE id = ?", legacyJson, saved.id());
        // Changed legacy business fields still prevent finalization.
        jdbcTemplate.update("UPDATE delivery_package SET amount_to_collect_ariary = amount_to_collect_ariary + 1 WHERE id = ?", PACKAGE_ID);
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isConflict());
        jdbcTemplate.update("UPDATE delivery_package SET amount_to_collect_ariary = amount_to_collect_ariary - 1 WHERE id = ?", PACKAGE_ID);
        ManualDispatchDraft reloaded = manualDispatchService.get(saved.id());
        ManualDispatchDraft resaved = saveManual(reloaded, reloaded.collections(), reloaded.deliveries());
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", resaved.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":2}"))
                .andExpect(status().isOk());
    }

    @Test
    void newDraftWithAnExplicitNullFeeStillDetectsSubsequentFeeChanges() throws Exception {
        jdbcTemplate.update("UPDATE delivery_package SET final_delivery_fee_ariary = NULL WHERE id = ?", PACKAGE_ID);
        ManualDispatchDraft draft = manualDraft("new-null-additive-fee", List.of(COURIER_ID));
        ManualDispatchDraft saved = saveManual(draft,
                List.of(new ManualDispatchDraft.Collection(draft.pickups().getFirst().id(), COURIER_ID, 0)),
                List.of(new ManualDispatchDraft.Delivery(PACKAGE_ID, COURIER_ID, 0)));
        var json = objectMapper.readTree(jdbcTemplate.queryForObject("SELECT snapshot_json FROM manual_dispatch_draft WHERE id = ?", String.class, saved.id()));
        assertTrue(json.path("packages").get(0).has("finalDeliveryFeeAriary"));
        jdbcTemplate.update("UPDATE delivery_package SET final_delivery_fee_ariary = delivery_fee_ariary WHERE id = ?", PACKAGE_ID);
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts/{id}/finalize", saved.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\":1}"))
                .andExpect(status().isConflict());
    }

    @Test
    void changingTheDateBeforeDispatchPreservesTheParcelsExistingCustody() throws Exception {
        jdbcTemplate.update("UPDATE delivery_package SET held_by_courier_id = ? WHERE id = ?", COURIER_ID, PACKAGE_ID);
        MvcResult rescheduled = mockMvc.perform(post("/api/admin/delivery-packages/{id}/reschedule", PACKAGE_ID)
                        .with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":0,\"requestedDate\":\"2099-08-27\"}"))
                .andExpect(status().isOk()).andReturn();
        UUID successor = UUID.fromString(objectMapper.readTree(rescheduled.getResponse().getContentAsString()).path("packages").get(0).path("id").asText());
        assertEquals(COURIER_ID, jdbcTemplate.queryForObject("SELECT held_by_courier_id FROM delivery_package WHERE id = ?", UUID.class, successor));
        assertEquals(PACKAGE_ID, jdbcTemplate.queryForObject("SELECT carried_forward_from_package_id FROM delivery_package WHERE id = ?", UUID.class, successor));
        jdbcTemplate.update("""
                INSERT INTO delivery_collection_period_event(service_date, revision, closed, actor_account_id, recorded_at)
                VALUES ('2099-08-27', 1, TRUE, ?, CURRENT_TIMESTAMP)
                """, ADMIN_ID);
        MvcResult prepared = mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                        .header("Idempotency-Key", "custody-preserved-after-date-change").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("serviceDate", "2099-08-27", "courierIds", List.of(COURIER_ID)))))
                .andExpect(status().isOk()).andReturn();
        ManualDispatchDraft draft = objectMapper.readValue(prepared.getResponse().getContentAsString(), ManualDispatchDraft.class);
        assertTrue(draft.pickups().isEmpty());
        assertEquals(COURIER_ID, draft.packages().getFirst().heldByCourierId());
    }

    private ManualDispatchDraft manualDraft(String key, List<UUID> courierIds) throws Exception {
        return manualDraft(key, courierIds, "2026-08-24");
    }

    private ManualDispatchDraft manualDraft(String key, List<UUID> courierIds, String date) throws Exception {
        var result = mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                .header("Idempotency-Key", key).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("serviceDate", date, "courierIds", courierIds))))
                .andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), ManualDispatchDraft.class);
    }

    private UUID insertLoadCourier(String name) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile (id, name, vehicle_type, default_departure_time,
                    departure_location_label, departure_latitude, departure_longitude)
                VALUES (?, ?, 'MOTO', '06:00:00', 'Analakely', -18.9081, 47.5210)
                """, id, name);
        return id;
    }

    private ManualDispatchDraft.DraftCourier withLoad(ManualDispatchDraft.DraftCourier c, String percent) {
        return new ManualDispatchDraft.DraftCourier(c.courierId(), c.name(), c.contact(), c.vehicleType(),
                c.maxWeightKg(), c.averageSpeedKmh(), c.departureAt(), c.departure(),
                percent == null ? null : new BigDecimal(percent));
    }

    private ManualDispatchDraft.DraftCourier withWorkType(ManualDispatchDraft.DraftCourier c, CourierWorkType type) {
        return new ManualDispatchDraft.DraftCourier(c.courierId(), c.name(), c.contact(), c.vehicleType(),
                c.maxWeightKg(), c.averageSpeedKmh(), c.departureAt(), c.departure(), c.deliveryLoadPercent(), type);
    }

    private void assertLoadPreferences(ManualDispatchDraft draft, List<Integer> expected) {
        assertEquals(expected.size(), draft.couriers().size());
        for (int i = 0; i < expected.size(); i++) {
            assertEquals(0, draft.couriers().get(i).deliveryLoadPercent().compareTo(BigDecimal.valueOf(expected.get(i))));
        }
    }

    private ManualDispatchDraft saveManualWithCouriers(ManualDispatchDraft draft,
            List<ManualDispatchDraft.DraftCourier> couriers,
            List<ManualDispatchDraft.Collection> collections, List<ManualDispatchDraft.Delivery> deliveries) throws Exception {
        var result = mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                                "expectedVersion", draft.version(), "step", "DELIVERY", "couriers", couriers,
                                "collections", collections, "deliveries", deliveries, "deliveryAutomationMode", "CUSTOM"))))
                .andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), ManualDispatchDraft.class);
    }

    private ManualDispatchDraft saveManual(ManualDispatchDraft draft, List<ManualDispatchDraft.Collection> collections,
            List<ManualDispatchDraft.Delivery> deliveries) throws Exception {
        var result = mockMvc.perform(put("/api/admin/manual-dispatch-drafts/{id}", draft.id()).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of(
                        "expectedVersion", draft.version(), "step", "COLLECTION", "couriers", draft.couriers(),
                        "collections", collections, "deliveries", deliveries))))
                .andExpect(status().isOk()).andReturn();
        return objectMapper.readValue(result.getResponse().getContentAsString(), ManualDispatchDraft.class);
    }

    private void insertAccount(UUID id, String username, String displayName, String role) {
        jdbcTemplate.update("""
                INSERT INTO app_account (
                    id, username, password_hash, enabled, role, display_name, phone
                ) VALUES (?, ?, '$2a$10$dummyhash', TRUE, ?, ?, NULL)
                """, id, username, role, displayName);
    }
}
