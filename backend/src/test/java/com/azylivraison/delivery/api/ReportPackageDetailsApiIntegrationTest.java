package com.azylivraison.delivery.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class ReportPackageDetailsApiIntegrationTest {
    private static final UUID CLIENT_ID = UUID.fromString("31000000-0000-0000-0000-000000000001");
    private static final UUID OTHER_CLIENT_ID = UUID.fromString("31000000-0000-0000-0000-000000000002");
    private static final UUID ADMIN_ID = UUID.fromString("31000000-0000-0000-0000-000000000003");
    private static final UUID COURIER_ID = UUID.fromString("31000000-0000-0000-0000-000000000004");
    private static final LocalDate DATE = LocalDate.of(2099, 9, 11);

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper mapper;

    @BeforeEach
    void accounts() {
        insertAccount(CLIENT_ID, "report-edit-client", "CLIENT");
        insertAccount(OTHER_CLIENT_ID, "report-edit-other", "CLIENT");
        insertAccount(ADMIN_ID, "report-edit-admin", "ADMIN");
        jdbc.update("""
                INSERT INTO courier_profile (id, name, contact, active, vehicle_type,
                    default_departure_time, departure_location_label, departure_latitude, departure_longitude)
                VALUES (?, 'Livreur réel', '0340000004', TRUE, 'MOTO', '06:00', 'Départ', -18.91, 47.52)
                """, COURIER_ID);
    }

    @Test
    void correctsADispatchedFinalPackageWithoutChangingAnyMoneyOrTheRecordedOutcome() throws Exception {
        JsonNode created = create("NORMAL", DATE, false);
        UUID packageId = packageId(created);
        installPlan(DATE, packageId);
        mvc.perform(put("/api/admin/delivery-packages/{id}/delivery-fee", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"MANUAL\",\"manualFeeAriary\":4500,\"reason\":\"Tarif annoncé\",\"version\":1}"))
                .andExpect(status().isOk());
        recordOutcome(DATE, packageId, "DELIVERED", 25_000L);
        Map<String, Object> financialBefore = financialPackageState(packageId);
        List<Map<String, Object>> ledgerBefore = ledgerState();
        JsonNode totalsBefore = day(DATE).get("totals");
        Map<String, Object> assignmentBefore = jdbc.queryForMap(
                "SELECT * FROM dispatch_package_outcome WHERE delivery_package_id = ?", packageId);

        JsonNode result = response(mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", packageId)
                        .with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(editJson(version(packageId), true)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ownerAccountId").value(CLIENT_ID.toString()))
                .andExpect(jsonPath("$.requestedDate").value(DATE.toString()))
                .andExpect(jsonPath("$.requestKind").value("NORMAL"))
                .andExpect(jsonPath("$.pickup.label").value("Boutique initiale"))
                .andExpect(jsonPath("$.packages[0].recipientName").value("Destinataire corrigé"))
                .andExpect(jsonPath("$.packages[0].destination.label").value("Portail bleu"))
                .andExpect(jsonPath("$.packages[0].faritra").value(true))
                .andExpect(jsonPath("$.packages[0].contact").value("0381415216"))
                .andExpect(jsonPath("$.packages[0].amountToCollectAriary").value(99_999))
                .andExpect(jsonPath("$.packages[0].mobileMoneyPaid").value(true))
                .andExpect(jsonPath("$.packages[0].effectiveWeightKg").value(2.5))
                .andExpect(jsonPath("$.packages[0].deliveryTimePreference").value("CUSTOM"))
                .andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(true))
                .andExpect(jsonPath("$.packages[0].canEdit").value(false))
                .andExpect(jsonPath("$.packages[0].finalOutcome").value("DELIVERED"))
                .andExpect(jsonPath("$.packages[0].actualCollectedAriary").value(25_000))
                .andReturn());

        assertThat(result.get("packages").get(0).get("version").asLong()).isEqualTo(4);
        assertThat(financialPackageState(packageId)).isEqualTo(financialBefore);
        assertThat(ledgerState()).isEqualTo(ledgerBefore);
        assertThat(day(DATE).get("totals")).isEqualTo(totalsBefore);
        assertThat(jdbc.queryForMap("SELECT * FROM dispatch_package_outcome WHERE delivery_package_id = ?", packageId))
                .isEqualTo(assignmentBefore);
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM delivery_event
                WHERE delivery_package_id = ? AND event_type = 'PACKAGE_DETAILS_CORRECTED_IN_REPORT'
                """, Long.class, packageId)).isEqualTo(1);

        mvc.perform(get("/api/client/delivery-requests/{id}", created.get("id").asText()).with(client(CLIENT_ID)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].canEdit").value(false));
        closeClient(DATE);
        mvc.perform(get("/api/client/reports/{date}", DATE).with(client(CLIENT_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.packages[0].destinationLabel").value("Portail bleu"))
                .andExpect(jsonPath("$.packages[0].actualAmountCollectedAriary").value(25_000))
                .andExpect(jsonPath("$.packages[0].appliedDeliveryFeeAriary").value(4_500))
                .andExpect(jsonPath("$.totals.amountCollectedAriary").value(25_000))
                .andExpect(jsonPath("$.totals.deliveryFeesAriary").value(4_500))
                .andExpect(jsonPath("$.totals.amountToRemitAriary").value(20_500));
    }

    @Test
    void supportsConfirmedAndCompletedExpressWithoutRejectingPastDesiredTimesOrChangingCash() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Indian/Antananarivo"));
        JsonNode created = create("EXPRESS", today, true);
        UUID packageId = packageId(created);
        mvc.perform(post("/api/admin/express-deliveries/{id}/confirm", created.get("id").asText())
                        .with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"courierIds\":[\"" + COURIER_ID + "\"],\"version\":0}"))
                .andExpect(status().isOk());
        Map<String, Object> before = financialPackageState(packageId);
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(editJson(version(packageId), true)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expressStatus").value("CONFIRMED"))
                .andExpect(jsonPath("$.packages[0].desiredDeliveryTime").value(startsWith("00:00")));
        assertThat(financialPackageState(packageId)).isEqualTo(before);
        recordOutcome(today, packageId, "DELIVERED", 12_345L);
        before = financialPackageState(packageId);
        List<Map<String, Object>> cashBefore = ledgerState();
        ObjectNode edit = (ObjectNode) mapper.readTree(editJson(version(packageId), false));
        edit.remove("collectDeliveryFeeFromSeller");
        edit.remove("weightKg");
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(edit)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expressStatus").value("COMPLETED"))
                .andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(true))
                .andExpect(jsonPath("$.packages[0].weightSource").value("DEFAULT_SETTING"))
                .andExpect(jsonPath("$.packages[0].actualCollectedAriary").value(12_345))
                .andExpect(jsonPath("$.packages[0].canEdit").value(false));
        assertThat(financialPackageState(packageId)).isEqualTo(before);
        assertThat(ledgerState()).isEqualTo(cashBefore);
    }

    @Test
    void enforcesAdministrationOwnershipAndOptimisticVersionAtTheHttpBoundary() throws Exception {
        JsonNode created = create("NORMAL", DATE, false);
        UUID id = packageId(created);
        installPlan(DATE, id);
        String body = editJson(version(id), true);
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id)
                        .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id).with(client(CLIENT_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/delivery-requests/{id}", created.get("id").asText()))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/delivery-requests/{id}", created.get("id").asText()).with(client(CLIENT_ID)))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/client/delivery-requests/{id}", created.get("id").asText()).with(client(OTHER_CLIENT_ID)))
                .andExpect(status().isNotFound());
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(editJson(0, true)))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/admin/delivery-requests/{id}", created.get("id").asText()).with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].version").value(1));
        assertThat(version(id)).isEqualTo(1);
    }

    @Test
    void rejectsSharedPickupAndLeavesTheWholePackageUnchanged() throws Exception {
        UUID id = packageId(create("NORMAL", DATE, false));
        installPlan(DATE, id);
        Map<String, Object> before = jdbc.queryForMap("SELECT * FROM delivery_package WHERE id = ?", id);
        ObjectNode edit = (ObjectNode) mapper.readTree(editJson(version(id), true));
        edit.set("pickup", mapper.readTree("{\"label\":\"Autre retrait\",\"latitude\":-18.9,\"longitude\":47.52}"));
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(edit)))
                .andExpect(status().isConflict());
        assertThat(jdbc.queryForMap("SELECT * FROM delivery_package WHERE id = ?", id)).isEqualTo(before);
    }

    @Test
    void refusesReportCorrectionsBeforeDispatchAndWhileDispatchIsBeingValidated() throws Exception {
        UUID id = packageId(create("NORMAL", DATE, false));
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(editJson(0, true)))
                .andExpect(status().isConflict());
        installPlan(DATE, id);
        jdbc.update("UPDATE delivery_operation_day SET status = 'DISPATCHING' WHERE service_date = ?", DATE);
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(editJson(1, true)))
                .andExpect(status().isConflict());
        assertThat(version(id)).isEqualTo(1);
    }

    @Test
    void freezesDetailsAtClientClosureAndAtGlobalClosure() throws Exception {
        UUID id = packageId(create("NORMAL", DATE, true));
        installPlan(DATE, id);
        recordOutcome(DATE, id, "DELIVERED", 10_000L);
        closeClient(DATE);
        String body = editJson(version(id), false);
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/admin/delivery-days/{date}/close", DATE).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + dayVersion(DATE) + "}"))
                .andExpect(status().isOk());
        Map<String, Object> before = jdbc.queryForMap("SELECT * FROM delivery_package WHERE id = ?", id);
        mvc.perform(put("/api/admin/delivery-packages/{id}/report-details", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict());
        assertThat(jdbc.queryForMap("SELECT * FROM delivery_package WHERE id = ?", id)).isEqualTo(before);
    }

    @Test
    void defaultsTheInstructionToFalseAndPreservesItWhenAnOlderUpdateOmitsIt() throws Exception {
        ObjectNode request = (ObjectNode) mapper.readTree(requestJson("NORMAL", DATE, false));
        ((ObjectNode) request.get("packages").get(0)).remove("collectDeliveryFeeFromSeller");
        JsonNode created = response(mvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(false)).andReturn());
        UUID id = packageId(created);
        mvc.perform(put("/api/client/delivery-packages/{id}", id).with(client(CLIENT_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(editJson(0, true)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(true));
        ObjectNode edit = (ObjectNode) mapper.readTree(editJson(version(id), false));
        edit.remove("collectDeliveryFeeFromSeller");
        mvc.perform(put("/api/admin/delivery-packages/{id}", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(edit)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(true));
        mvc.perform(put("/api/admin/delivery-packages/{id}", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(editJson(version(id), false)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(false));
    }

    @Test
    void preservesTheInstructionWhenReschedulingAndWhenCarryingAClosedPostponementForward() throws Exception {
        JsonNode created = create("NORMAL", DATE, true);
        UUID id = packageId(created);
        JsonNode moved = response(mvc.perform(post("/api/admin/delivery-packages/{id}/reschedule", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestedDate\":\"" + DATE.plusDays(2) + "\",\"expectedVersion\":0}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.packages[0].collectDeliveryFeeFromSeller").value(true)).andReturn());
        UUID movedId = packageId(moved);
        LocalDate movedDate = DATE.plusDays(2);
        installPlan(movedDate, movedId);
        recordOutcome(movedDate, movedId, "POSTPONED", null);
        closeClient(movedDate);
        JsonNode carried = response(mvc.perform(post("/api/admin/delivery-days/{date}/packages/{id}/carry-forward", movedDate, movedId)
                        .with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"targetDate":"%s","version":%d,
                                 "pickup":{"label":"Retrait du report","latitude":-18.9089,"longitude":47.5212}}
                                """.formatted(movedDate.plusDays(5), version(movedId))))
                .andExpect(status().isOk()).andReturn());
        UUID successorId = UUID.fromString(carried.get("packageId").asText());
        assertThat(jdbc.queryForObject("SELECT collect_delivery_fee_from_seller FROM delivery_package WHERE id = ?",
                Boolean.class, successorId)).isTrue();
        assertThat(jdbc.queryForObject("SELECT amount_to_collect_ariary FROM delivery_package WHERE id = ?",
                Long.class, successorId)).isEqualTo(10_000);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM cash_ledger_movement", Long.class)).isZero();
    }

    private JsonNode create(String kind, LocalDate date, boolean sellerFee) throws Exception {
        return response(mvc.perform(post("/api/admin/clients/{clientId}/delivery-requests", CLIENT_ID).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(requestJson(kind, date, sellerFee)))
                .andExpect(status().isCreated()).andReturn());
    }

    private String requestJson(String kind, LocalDate date, boolean sellerFee) {
        return """
                {"requestKind":"%s","requestedDate":"%s",
                 "pickup":{"label":"Boutique initiale","query":"Analakely, Antananarivo","latitude":-18.9089,"longitude":47.5212},
                 "packages":[{"recipientName":"Destinataire initial","faritra":false,
                   "destination":{"label":"Bureau","query":"Analakely, Antananarivo","latitude":-18.9089,"longitude":47.5212},
                   "contact":"0340000000","amountToCollectAriary":10000,"mobileMoneyPaid":false,
                   "collectDeliveryFeeFromSeller":%s}]}
                """.formatted(kind, date, sellerFee);
    }

    private String editJson(long version, boolean sellerFee) {
        return """
                {"expectedVersion":%d,"recipientName":"Destinataire corrigé","faritra":true,
                 "destination":{"label":"Portail bleu","query":"Nouvelle adresse, Antananarivo","latitude":-18.91,"longitude":47.55},
                 "contact":"0381415216","amountToCollectAriary":99999,"mobileMoneyPaid":true,"weightKg":2.5,
                 "desiredDeliveryTime":"00:00","desiredDeliveryEndTime":"02:30","deliveryTimePreference":"CUSTOM",
                 "collectDeliveryFeeFromSeller":%s}
                """.formatted(version, sellerFee);
    }

    private JsonNode day(LocalDate date) throws Exception {
        return response(mvc.perform(get("/api/admin/delivery-days/{date}", date).with(admin()))
                .andExpect(status().isOk()).andReturn());
    }

    private void recordOutcome(LocalDate date, UUID id, String outcome, Long amount) throws Exception {
        String courier = outcome.equals("POSTPONED") ? "null" : "\"" + COURIER_ID + "\"";
        mvc.perform(put("/api/admin/delivery-days/{date}/packages/{id}/outcome", date, id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"outcome\":\"" + outcome + "\",\"actualCollectedAriary\":" + amount
                                + ",\"actualCourierId\":" + courier + ",\"note\":\"Observation initiale\",\"version\":" + version(id) + "}"))
                .andExpect(status().isOk());
    }

    private void closeClient(LocalDate date) throws Exception {
        mvc.perform(post("/api/admin/delivery-days/{date}/clients/{clientId}/close", date, CLIENT_ID).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + dayVersion(date) + "}"))
                .andExpect(status().isOk());
    }

    private long dayVersion(LocalDate date) {
        return jdbc.queryForObject("SELECT version FROM delivery_operation_day WHERE service_date = ?", Long.class, date);
    }

    private long version(UUID id) {
        return jdbc.queryForObject("SELECT version FROM delivery_package WHERE id = ?", Long.class, id);
    }

    private Map<String, Object> financialPackageState(UUID id) {
        return jdbc.queryForMap("""
                SELECT pricing_zone_id, pricing_zone_name, delivery_fee_ariary, final_delivery_fee_ariary,
                    delivery_fee_override_reason, delivery_fee_overridden_at, delivery_fee_overridden_by_account_id,
                    delivery_fee_version, distance_from_center_meters, pricing_distance_mode,
                    pricing_zone_max_distance_meters, pricing_policy_version, pricing_policy_id,
                    base_delivery_fee_ariary, weight_surcharge_ariary, time_surcharge_ariary,
                    final_outcome, actual_collected_ariary, actual_delivery_courier_id,
                    actual_delivery_courier_name, actual_delivery_courier_contact, actual_delivery_vehicle_type,
                    outcome_note, outcome_recorded_at, outcome_recorded_by_account_id
                FROM delivery_package WHERE id = ?
                """, id);
    }

    private List<Map<String, Object>> ledgerState() {
        List<Map<String, Object>> state = new java.util.ArrayList<>();
        state.addAll(jdbc.queryForList("SELECT * FROM cash_ledger_state ORDER BY id"));
        state.addAll(jdbc.queryForList("SELECT * FROM cash_ledger_leg ORDER BY movement_id, account_key"));
        state.addAll(jdbc.queryForList("SELECT * FROM cash_ledger_movement ORDER BY id"));
        state.addAll(jdbc.queryForList("SELECT * FROM cash_ledger_collection_state ORDER BY package_id"));
        return state;
    }

    private void installPlan(LocalDate date, UUID id) {
        UUID planId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO dispatch_plan (id, service_date, status, strategy, created_by_account_id,
                    idempotency_key, request_hash, hub_label, hub_latitude, hub_longitude,
                    input_snapshot_json, policy_snapshot_json, selected_package_count, assigned_package_count,
                    unassigned_package_count, selected_courier_count, used_courier_count)
                VALUES (?, ?, 'READY', 'VIA_HUB', ?, ?, ?, 'Ralliement', -18.9, 47.52, '{}', '{}', 1, 1, 0, 1, 1)
                """, planId, date, ADMIN_ID, "report-edit-" + planId, "0".repeat(64));
        jdbc.update("""
                INSERT INTO delivery_operation_day (service_date, status, admissions_closed_at, dispatch_plan_id)
                VALUES (?, 'DISPATCHED', CURRENT_TIMESTAMP, ?)
                """, date, planId);
        jdbc.update("""
                INSERT INTO dispatch_plan_courier (dispatch_plan_id, courier_id, courier_name, courier_contact,
                    vehicle_type, max_weight_kg, average_speed_kmh, departure_at, departure_label,
                    departure_latitude, departure_longitude, used, collection_role, distribution_role)
                VALUES (?, ?, 'Livreur réel', '0340000004', 'MOTO', 30, 25, CURRENT_TIMESTAMP,
                    'Départ', -18.91, 47.52, TRUE, TRUE, TRUE)
                """, planId, COURIER_ID);
        jdbc.update("UPDATE delivery_package SET status = 'DISPATCHED', dispatch_plan_id = ?, version = version + 1 WHERE id = ?", planId, id);
        jdbc.update("""
                INSERT INTO dispatch_package_outcome (dispatch_plan_id, delivery_package_id, delivery_request_id,
                    outcome, collector_courier_id, distributor_courier_id, transferred, delivery_order,
                    recipient_name, faritra, contact, amount_to_collect_ariary, mobile_money_paid,
                    effective_weight_kg, destination_label, destination_query, destination_latitude, destination_longitude)
                SELECT ?, p.id, p.delivery_request_id, 'ASSIGNED', ?, ?, FALSE, 1, p.recipient_name,
                    p.faritra, p.contact, p.amount_to_collect_ariary, p.mobile_money_paid, p.effective_weight_kg,
                    p.destination_label, p.destination_query, p.destination_latitude, p.destination_longitude
                FROM delivery_package p WHERE p.id = ?
                """, planId, COURIER_ID, COURIER_ID, id);
    }

    private UUID packageId(JsonNode request) { return UUID.fromString(request.get("packages").get(0).get("id").asText()); }
    private JsonNode response(MvcResult result) throws Exception { return mapper.readTree(result.getResponse().getContentAsString()); }

    private void insertAccount(UUID id, String username, String role) {
        jdbc.update("""
                INSERT INTO app_account (id, username, password_hash, enabled, role, display_name, phone)
                VALUES (?, ?, 'unused', TRUE, ?, ?, '0340000000')
                """, id, username, role, username);
    }

    private RequestPostProcessor client(UUID id) {
        return jwt().jwt(token -> token.subject("client").claim("accountId", id.toString()).claim("role", "CLIENT"))
                .authorities(new SimpleGrantedAuthority("ROLE_CLIENT"));
    }

    private RequestPostProcessor admin() {
        return jwt().jwt(token -> token.subject("admin").claim("accountId", ADMIN_ID.toString()).claim("role", "ADMIN"))
                .authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }
}
