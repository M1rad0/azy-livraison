package com.azylivraison.delivery.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.UUID;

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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class DeliveryRequestApiIntegrationTest {

    @MockitoSpyBean
    private DispatchCollectionGuard dispatchCollections;

    private static final UUID CLIENT_ONE_ID = UUID.fromString("10000000-0000-0000-0000-000000000001");
    private static final UUID CLIENT_TWO_ID = UUID.fromString("10000000-0000-0000-0000-000000000002");
    private static final UUID ADMIN_ID = UUID.fromString("10000000-0000-0000-0000-000000000003");
    private static final String MOVE = "/api/{role}/delivery-packages/{id}/move";
    private static final String TARGETS = "/api/{role}/delivery-requests/{id}/move-targets";
    private static final String APPEND = "/api/{role}/delivery-requests/{id}/packages";
    private static final String NEW_PICKUP = """
            {"expectedVersion":0,
             "pickup":{"label":"Dépôt Est","query":"Dépôt Est, Antananarivo","latitude":-18.89,"longitude":47.55},
             "pickupTime":"08:15","pickupContact":"0381415216","pickupNote":"Portail bleu"}
            """;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void createAccounts() {
        insertAccount(CLIENT_ONE_ID, "client-one", "Client un", "CLIENT");
        insertAccount(CLIENT_TWO_ID, "client-two", "Client deux", "CLIENT");
        insertAccount(ADMIN_ID, "queue-admin", "Administrateur", "ADMIN");
    }

    @Test
    void createsAndReadsAnIsolatedDeliveryRequest() throws Exception {
        MvcResult creation = mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(true, false)))
                .andExpect(status().isCreated())
                .andExpect(header().exists(HttpHeaders.LOCATION))
                .andExpect(jsonPath("$.ownerAccountId").value(CLIENT_ONE_ID.toString()))
                .andExpect(jsonPath("$.ownerPhone").value("034 00 000 00"))
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.pickup.label").value("Boutique Analakely"))
                .andExpect(jsonPath("$.packages[0].recipientName").value("Rakoto"))
                .andExpect(jsonPath("$.packages[0].faritra").value(true))
                .andExpect(jsonPath("$.packages[0].effectiveWeightKg").value(1.0))
                .andExpect(jsonPath("$.packages[0].weightSource").value("DEFAULT_SETTING"))
                .andReturn();

        String id = objectMapper.readTree(creation.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(get("/api/client/delivery-requests/{id}", id).with(client(CLIENT_ONE_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id));

        mockMvc.perform(get("/api/client/delivery-requests/{id}", id).with(client(CLIENT_TWO_ID)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("DELIVERY_REQUEST_NOT_FOUND"));

        mockMvc.perform(get("/api/client/delivery-requests").with(client(CLIENT_TWO_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        String savedPickup = jdbcTemplate.queryForObject("""
                SELECT default_pickup_label FROM client_profile WHERE account_id = ?
                """, String.class, CLIENT_ONE_ID);
        org.assertj.core.api.Assertions.assertThat(savedPickup).isEqualTo("Boutique Analakely");
    }

    @Test
    void rejectsTheWholeRequestWhenTheDailyLimitWouldBeExceeded() throws Exception {
        jdbcTemplate.update("UPDATE operational_settings SET daily_package_limit = 1 WHERE id = 1");

        mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, true)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DAILY_CAPACITY_EXCEEDED"))
                .andExpect(jsonPath("$.limit").value(1))
                .andExpect(jsonPath("$.current").value(0))
                .andExpect(jsonPath("$.requested").value(2))
                .andExpect(jsonPath("$.projected").value(2))
                .andExpect(jsonPath("$.remaining").value(1))
                .andExpect(jsonPath("$.excess").value(1));

        mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, true)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DAILY_CAPACITY_EXCEEDED"))
                .andExpect(jsonPath("$.excess").value(1));

        Integer inserted = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM delivery_request", Integer.class);
        org.assertj.core.api.Assertions.assertThat(inserted).isZero();
    }

    @Test
    void exposesTheDatedPendingQueueToAdministrators() throws Exception {
        mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, true)))
                .andExpect(status().isCreated());

        mockMvc.perform(get("/api/admin/queue")
                        .param("date", "2099-08-24")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.date").value("2099-08-24"))
                .andExpect(jsonPath("$.stats.pendingRequestCount").value(1))
                .andExpect(jsonPath("$.stats.pendingPackageCount").value(2))
                .andExpect(jsonPath("$.requests[0].ownerDisplayName").value("Client un"))
                .andExpect(jsonPath("$.requests[0].ownerPhone").value("034 00 000 00"))
                .andExpect(jsonPath("$.requests[0].packages.length()").value(2));

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("date", "2099-08-24")
                        .param("status", "PENDING")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void keepsAPreviousDateOutOfTheNextQueueButVisibleInTheGlobalList() throws Exception {
        LocalDate requestDate = LocalDate.now(java.time.ZoneId.of("Indian/Antananarivo"));
        LocalDate nextQueueDate = requestDate.plusDays(1);
        mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false)
                                .replace("2099-08-24", requestDate.toString())))
                .andExpect(status().isCreated());

        mockMvc.perform(get("/api/admin/queue")
                        .param("date", nextQueueDate.toString())
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stats.pendingRequestCount").value(0))
                .andExpect(jsonPath("$.stats.pendingPackageCount").value(0))
                .andExpect(jsonPath("$.requests.length()").value(0));

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("from", requestDate.toString())
                        .param("to", requestDate.toString())
                        .param("pendingOnly", "true")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].requestedDate").value(requestDate.toString()));
    }

    @Test
    void filtersTheGlobalPendingListByPeriodAndClient() throws Exception {
        MvcResult firstCreation = mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, true)))
                .andExpect(status().isCreated())
                .andReturn();
        String firstRequestId = objectMapper.readTree(firstCreation.getResponse().getContentAsString())
                .get("id").asText();
        jdbcTemplate.update("""
                UPDATE delivery_package
                SET status = 'DISPATCHED'
                WHERE delivery_request_id = ? AND sequence_number = 1
                """, UUID.fromString(firstRequestId));
        jdbcTemplate.update("UPDATE delivery_request SET status = 'PARTIALLY_DISPATCHED' WHERE id = ?",
                UUID.fromString(firstRequestId));

        mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_TWO_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false)
                                .replace("2099-08-24", "2099-08-26")))
                .andExpect(status().isCreated());

        MvcResult completedCreation = mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false)
                                .replace("2099-08-24", "2099-08-25")))
                .andExpect(status().isCreated())
                .andReturn();
        UUID completedRequestId = UUID.fromString(objectMapper
                .readTree(completedCreation.getResponse().getContentAsString()).get("id").asText());
        jdbcTemplate.update("UPDATE delivery_package SET status = 'DISPATCHED' WHERE delivery_request_id = ?",
                completedRequestId);
        jdbcTemplate.update("UPDATE delivery_request SET status = 'DISPATCHED' WHERE id = ?", completedRequestId);

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("pendingOnly", "true")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].requestedDate").value("2099-08-24"))
                .andExpect(jsonPath("$[1].requestedDate").value("2099-08-26"));

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("from", "2099-08-24")
                        .param("to", "2099-08-24")
                        .param("pendingOnly", "true")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].ownerDisplayName").value("Client un"))
                .andExpect(jsonPath("$[0].status").value("PARTIALLY_DISPATCHED"))
                .andExpect(jsonPath("$[0].packages.length()").value(1))
                .andExpect(jsonPath("$[0].packages[0].recipientName").value("Soa"));

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("from", "2099-08-25")
                        .param("to", "2099-08-27")
                        .param("client", "  CLIENT-TWO  ")
                        .param("pendingOnly", "true")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].ownerDisplayName").value("Client deux"))
                .andExpect(jsonPath("$[0].requestedDate").value("2099-08-26"));

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("client", "nom absent")
                        .param("pendingOnly", "true")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("client", "Soa")
                        .param("pendingOnly", "true")
                        .with(admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        for (String literalQuery : new String[] {"%", "_", "\\"}) {
            mockMvc.perform(get("/api/admin/delivery-requests")
                            .param("client", literalQuery)
                            .param("pendingOnly", "true")
                            .with(admin()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(0));
        }
    }

    @Test
    void rejectsAmbiguousOrReversedAdministrationDateFilters() throws Exception {
        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("date", "2099-08-24")
                        .param("from", "2099-08-23")
                        .with(admin()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("DELIVERY_REQUEST_FILTER_INVALID"))
                .andExpect(jsonPath("$.message").value("Le filtre date ne peut pas être combiné avec une période."));

        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("from", "2099-08-27")
                        .param("to", "2099-08-25")
                        .with(admin()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("DELIVERY_REQUEST_FILTER_INVALID"))
                .andExpect(jsonPath("$.message").value(
                        "La date de début doit précéder ou être égale à la date de fin."));
    }

    @Test
    void keepsTheGlobalPendingListRestrictedToAdministrators() throws Exception {
        mockMvc.perform(get("/api/admin/delivery-requests")
                        .param("pendingOnly", "true")
                        .with(client(CLIENT_ONE_ID)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }

    @Test
    void validatesEveryRequiredBusinessField() throws Exception {
        mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "requestedDate": "2099-08-24",
                                  "pickup": {
                                    "label": "Boutique", "latitude": -18.91, "longitude": 47.52
                                  },
                                  "packages": [{
                                    "recipientName": "",
                                    "destination": null,
                                    "contact": "",
                                    "amountToCollectAriary": null
                                  }]
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("DELIVERY_REQUEST_INVALID"))
                .andExpect(jsonPath("$.violations.length()").value(6));
    }

    @Test
    void persistsLongCustomWindowsAndMorningPreference() throws Exception {
        mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false).replace("\"mobileMoneyPaid\": false",
                                "\"mobileMoneyPaid\": false, \"desiredDeliveryTime\":\"08:00\","
                                        + "\"desiredDeliveryEndTime\":\"11:30\",\"deliveryTimePreference\":\"CUSTOM\"")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.packages[0].desiredDeliveryTime").value("08:00:00"))
                .andExpect(jsonPath("$.packages[0].desiredDeliveryEndTime").value("11:30:00"))
                .andExpect(jsonPath("$.packages[0].deliveryTimePreference").value("CUSTOM"))
                .andExpect(jsonPath("$.packages[0].canEdit").value(true));
        mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false).replace("\"mobileMoneyPaid\": false",
                                "\"mobileMoneyPaid\": false,\"deliveryTimePreference\":\"MORNING\"")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.packages[0].desiredDeliveryTime").value("00:00:00"))
                .andExpect(jsonPath("$.packages[0].desiredDeliveryEndTime").value("12:00:00"))
                .andExpect(jsonPath("$.packages[0].deliveryTimePreference").value("MORNING"));
    }

    @Test
    void ownerCanEditAllPackageInputsWithOptimisticVersionAndAdminOverridePreserved() throws Exception {
        var created = createSinglePackage(false);
        String requestId = created.get("id").asText();
        String packageId = created.get("packages").get(0).get("id").asText();
        jdbcTemplate.update("""
                UPDATE delivery_package SET final_delivery_fee_ariary = 1234,
                    delivery_fee_override_reason = 'Accord commercial', delivery_fee_overridden_at = CURRENT_TIMESTAMP,
                    delivery_fee_overridden_by_account_id = ? WHERE id = ?
                """, ADMIN_ID, UUID.fromString(packageId));
        mockMvc.perform(put("/api/client/delivery-packages/{id}", packageId).with(client(CLIENT_TWO_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(updateJson(0)))
                .andExpect(status().isNotFound());
        mockMvc.perform(put("/api/client/delivery-packages/{id}", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(updateJson(0)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(requestId))
                .andExpect(jsonPath("$.packages[0].recipientName").value("Nouveau destinataire"))
                .andExpect(jsonPath("$.packages[0].faritra").value(false))
                .andExpect(jsonPath("$.packages[0].destination.label").value("Nouvelle adresse"))
                .andExpect(jsonPath("$.packages[0].contact").value("034 11 222 33"))
                .andExpect(jsonPath("$.packages[0].amountToCollectAriary").value(98000))
                .andExpect(jsonPath("$.packages[0].mobileMoneyPaid").value(true))
                .andExpect(jsonPath("$.packages[0].effectiveWeightKg").value(3.5))
                .andExpect(jsonPath("$.packages[0].desiredDeliveryEndTime").value("18:00:00"))
                .andExpect(jsonPath("$.packages[0].finalDeliveryFeeAriary").value(1234))
                .andExpect(jsonPath("$.packages[0].deliveryFeeOverrideReason").value("Accord commercial"))
                .andExpect(jsonPath("$.packages[0].version").value(1));
        mockMvc.perform(put("/api/admin/delivery-packages/{id}", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(updateJson(0)))
                .andExpect(status().isConflict());
        mockMvc.perform(put("/api/admin/delivery-packages/{id}", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(updateJson(1)))
                .andExpect(status().isOk());
    }

    @Test
    void dailyValidationFreezesEvenUnassignedPendingPackages() throws Exception {
        var created = createSinglePackage(false);
        String packageId = created.get("packages").get(0).get("id").asText();
        UUID planId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO dispatch_plan(id,service_date,status,created_by_account_id,idempotency_key,request_hash,
                    hub_label,hub_latitude,hub_longitude,input_snapshot_json,policy_snapshot_json,
                    selected_package_count,selected_courier_count)
                VALUES (?,'2099-08-24','READY',?,'validated-day',?,'Hub',-18.9,47.5,'{}','{}',1,1)
                """, planId, ADMIN_ID, "0".repeat(64));
        jdbcTemplate.update("""
                INSERT INTO delivery_operation_day(service_date,status,dispatch_plan_id)
                VALUES ('2099-08-24','DISPATCHED',?)
                """, planId);
        mockMvc.perform(get("/api/client/delivery-requests/{id}", created.get("id").asText()).with(client(CLIENT_ONE_ID)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].canEdit").value(false));
        mockMvc.perform(put("/api/client/delivery-packages/{id}", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(updateJson(0)))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/admin/delivery-packages/{id}/reschedule", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":0,\"requestedDate\":\"2099-08-25\"}"))
                .andExpect(status().isConflict());
        mockMvc.perform(post(MOVE, "client", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(NEW_PICKUP))
                .andExpect(status().isConflict());
        mockMvc.perform(post(APPEND, "admin", created.get("id").asText()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(0, false)))
                .andExpect(status().isConflict());
    }

    @Test
    void splitsOneParcelThenMergesItBackWithoutLosingItsIdentityOrConsumingCapacity() throws Exception {
        jdbcTemplate.update("UPDATE operational_settings SET daily_package_limit = 2 WHERE id = 1");
        var source = createSinglePackage(true);
        String sourceId = source.get("id").asText();
        String packageId = source.get("packages").get(0).get("id").asText();
        UUID parcel = UUID.fromString(packageId);
        jdbcTemplate.update("""
                UPDATE delivery_package SET final_delivery_fee_ariary = 1234,
                    delivery_fee_override_reason = 'Accord', delivery_fee_overridden_at = CURRENT_TIMESTAMP,
                    delivery_fee_overridden_by_account_id = ? WHERE id = ?
                """, ADMIN_ID, parcel);
        String snapshot = """
                SELECT priority_at, created_at, delivery_fee_ariary, final_delivery_fee_ariary,
                    delivery_fee_overridden_by_account_id, delivery_fee_overridden_at
                FROM delivery_package WHERE id = ?
                """;
        var initial = jdbcTemplate.queryForMap(snapshot, parcel);
        var split = mockMvc.perform(post(MOVE, "client", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(NEW_PICKUP))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ownerAccountId").value(CLIENT_ONE_ID.toString()))
                .andExpect(jsonPath("$.requestedDate").value("2099-08-24"))
                .andExpect(jsonPath("$.pickup.label").value("Dépôt Est"))
                .andExpect(jsonPath("$.pickupTime").value("08:15:00"))
                .andExpect(jsonPath("$.pickupContact").value("0381415216"))
                .andExpect(jsonPath("$.pickupNote").value("Portail bleu"))
                .andExpect(jsonPath("$.packages.length()").value(1))
                .andExpect(jsonPath("$.packages[0].id").value(packageId))
                .andExpect(jsonPath("$.packages[0].version").value(1))
                .andExpect(jsonPath("$.packages[0].finalDeliveryFeeAriary").value(1234)).andReturn();
        assertThat(objectMapper.readTree(split.getResponse().getContentAsString()).get("id").asText()).isNotEqualTo(sourceId);
        mockMvc.perform(get("/api/client/delivery-requests/{id}", sourceId).with(client(CLIENT_ONE_ID)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.pickup.label").value("Boutique Analakely"))
                .andExpect(jsonPath("$.packages.length()").value(1))
                .andExpect(jsonPath("$.packages[0].recipientName").value("Soa"));

        // A stale source or destination must not silently accept another administrator's change.
        for (String stale : new String[]{moveJson(0, sourceId, 1), moveJson(1, sourceId, 0)}) {
            mockMvc.perform(post(MOVE, "admin", packageId).with(admin())
                            .contentType(MediaType.APPLICATION_JSON).content(stale))
                    .andExpect(status().isConflict());
        }
        mockMvc.perform(post(MOVE, "admin", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(moveJson(1, sourceId, 1)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(sourceId))
                .andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.pickup.label").value("Boutique Analakely"))
                .andExpect(jsonPath("$.packages.length()").value(2))
                .andExpect(jsonPath("$.packages[1].id").value(packageId))
                .andExpect(jsonPath("$.packages[1].deliveryFeeOverrideReason").value("Accord"));
        assertThat(jdbcTemplate.queryForMap(snapshot, parcel)).isEqualTo(initial);
        mockMvc.perform(get("/api/client/delivery-requests").with(client(CLIENT_ONE_ID)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(sourceId));
        mockMvc.perform(get("/api/admin/queue").param("date", "2099-08-24").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.stats.pendingRequestCount").value(1))
                .andExpect(jsonPath("$.stats.pendingPackageCount").value(2));
    }

    @Test
    void exposesAndAcceptsOnlyAnotherPendingRequestOfTheSameOwnerAndDay() throws Exception {
        var source = createSinglePackage(false);
        String sourceId = source.get("id").asText();
        String packageId = source.get("packages").get(0).get("id").asText();
        String valid = createSinglePackage(false).get("id").asText();
        String otherSeller = createRequestId(CLIENT_TWO_ID, "2099-08-24");
        String otherDay = createRequestId(CLIENT_ONE_ID, "2099-08-25");
        mockMvc.perform(get(TARGETS, "client", sourceId).with(client(CLIENT_TWO_ID)))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(TARGETS, "admin", sourceId).with(client(CLIENT_ONE_ID)))
                .andExpect(status().isForbidden());
        for (String role : new String[]{"admin", "client"}) {
            var actor = role.equals("admin") ? admin() : client(CLIENT_ONE_ID);
            mockMvc.perform(get(TARGETS, role, sourceId).with(actor))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                    .andExpect(jsonPath("$[0].id").value(valid));
            mockMvc.perform(post(MOVE, role, packageId).with(actor)
                            .contentType(MediaType.APPLICATION_JSON).content(moveJson(0, otherSeller, 0)))
                    .andExpect(status().isNotFound());
        }
        mockMvc.perform(post(MOVE, "client", packageId).with(client(CLIENT_TWO_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(NEW_PICKUP))
                .andExpect(status().isNotFound());
        mockMvc.perform(post(APPEND, "client", sourceId).with(client(CLIENT_TWO_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(0, false)))
                .andExpect(status().isNotFound());
        for (String invalid : new String[]{moveJson(0, sourceId, 0), moveJson(0, otherDay, 0),
                "{\"expectedVersion\":0}", NEW_PICKUP.replace("\"expectedVersion\":0",
                        "\"expectedVersion\":0,\"targetRequestId\":\"" + valid + "\",\"targetRequestVersion\":0")}) {
            mockMvc.perform(post(MOVE, "client", packageId).with(client(CLIENT_ONE_ID))
                            .contentType(MediaType.APPLICATION_JSON).content(invalid))
                    .andExpect(status().isBadRequest());
        }
        mockMvc.perform(post(MOVE, "client", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(moveJson(0, valid, 0)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(valid))
                .andExpect(jsonPath("$.packages[1].id").value(packageId));
    }

    @Test
    void addsToAnExistingRequestWithCurrentPricingVersionProtectionAndTheDailyQuota() throws Exception {
        jdbcTemplate.update("UPDATE operational_settings SET daily_package_limit = 3 WHERE id = 1");
        var source = createSinglePackage(false);
        String requestId = source.get("id").asText();
        long expectedFee = source.get("packages").get(0).get("finalDeliveryFeeAriary").asLong();
        mockMvc.perform(post(APPEND, "client", requestId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(0, true)))
                .andExpect(status().isBadRequest());
        mockMvc.perform(post(APPEND, "client", requestId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(0, false)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(requestId))
                .andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.packages.length()").value(2))
                .andExpect(jsonPath("$.packages[1].sequenceNumber").value(2))
                .andExpect(jsonPath("$.packages[1].recipientName").value("Tiana"))
                .andExpect(jsonPath("$.packages[1].calculatedDeliveryFeeAriary").value(expectedFee))
                .andExpect(jsonPath("$.packages[1].finalDeliveryFeeAriary").value(expectedFee))
                .andExpect(jsonPath("$.packages[1].deliveryComment").value("Appeler avant"))
                .andExpect(jsonPath("$.packages[1].collectDeliveryFeeFromSeller").value(true));
        mockMvc.perform(post(APPEND, "admin", requestId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(0, true)))
                .andExpect(status().isConflict());
        mockMvc.perform(post(APPEND, "admin", requestId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(1, true)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.packages[2].finalDeliveryFeeAriary").value(1234))
                .andExpect(jsonPath("$.packages[2].deliveryFeeOverrideReason").value("Accord vendeur"));
        assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM delivery_fee_change_event WHERE actor_account_id = ? AND change_mode = 'MANUAL'
                """, Integer.class, ADMIN_ID)).isEqualTo(1);
        mockMvc.perform(post(APPEND, "client", requestId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(2, false)))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DAILY_CAPACITY_EXCEEDED"))
                .andExpect(jsonPath("$.current").value(3)).andExpect(jsonPath("$.excess").value(1));
        mockMvc.perform(get("/api/client/delivery-requests/{id}", requestId).with(client(CLIENT_ONE_ID)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.packages.length()").value(3));
    }

    @Test
    void reschedulingMovesOnlyOnePackageAndPreservesSourceDatePickupAndPrice() throws Exception {
        var created = createSinglePackage(true);
        String requestId = created.get("id").asText();
        String packageId = created.get("packages").get(0).get("id").asText();
        long price = created.get("packages").get(0).get("finalDeliveryFeeAriary").asLong();
        MvcResult moved = mockMvc.perform(post("/api/client/delivery-packages/{id}/reschedule", packageId)
                        .with(client(CLIENT_ONE_ID)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":0,\"requestedDate\":\"2099-08-25\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requestedDate").value("2099-08-25"))
                .andExpect(jsonPath("$.pickup.label").value("Boutique Analakely"))
                .andExpect(jsonPath("$.packages.length()").value(1))
                .andExpect(jsonPath("$.packages[0].carriedForwardFromPackageId").value(packageId))
                .andExpect(jsonPath("$.packages[0].finalDeliveryFeeAriary").value(price))
                .andReturn();
        org.assertj.core.api.Assertions.assertThat(objectMapper.readTree(moved.getResponse().getContentAsString()).get("id").asText())
                .isNotEqualTo(requestId);
        mockMvc.perform(get("/api/client/delivery-requests/{id}", requestId).with(client(CLIENT_ONE_ID)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.requestedDate").value("2099-08-24"))
                .andExpect(jsonPath("$.packages.length()").value(1))
                .andExpect(jsonPath("$.packages[0].recipientName").value("Soa"));
        Integer sourceAllocated = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM delivery_package p JOIN delivery_request r ON r.id = p.delivery_request_id
                WHERE r.requested_date = '2099-08-24' AND p.cancelled_before_processing_at IS NULL
                """, Integer.class);
        org.assertj.core.api.Assertions.assertThat(sourceAllocated).isEqualTo(1);
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                "SELECT requested_date FROM delivery_request WHERE id = ?", LocalDate.class, UUID.fromString(requestId)))
                .isEqualTo(LocalDate.of(2099, 8, 24));
    }

    @Test
    void reschedulingRejectsFullAndClosedTargetsWithoutRetiringSource() throws Exception {
        jdbcTemplate.update("UPDATE operational_settings SET daily_package_limit = 1 WHERE id = 1");
        var created = createSinglePackage(false);
        String packageId = created.get("packages").get(0).get("id").asText();
        mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_TWO_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false).replace("2099-08-24", "2099-08-25")))
                .andExpect(status().isCreated());
        mockMvc.perform(post("/api/client/delivery-packages/{id}/reschedule", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":0,\"requestedDate\":\"2099-08-25\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DAILY_CAPACITY_EXCEEDED"));
        jdbcTemplate.update("""
                INSERT INTO delivery_operation_day(service_date,status,closed_at,closed_by_account_id)
                VALUES ('2099-08-26','CLOSED',CURRENT_TIMESTAMP,?)
                """, ADMIN_ID);
        mockMvc.perform(post("/api/client/delivery-packages/{id}/reschedule", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":0,\"requestedDate\":\"2099-08-26\"}"))
                .andExpect(status().isConflict());
        mockMvc.perform(get("/api/client/delivery-requests/{id}", created.get("id").asText()).with(client(CLIENT_ONE_ID)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].version").value(0));
    }

    @Test
    void expressIsEditableAndReprogrammableOnlyBeforeConfirmation() throws Exception {
        jdbcTemplate.update("INSERT INTO client_profile(account_id,express_delivery_enabled) VALUES (?,TRUE)", CLIENT_ONE_ID);
        String body = requestJson(false, false).replace("\"requestedDate\": \"2099-08-24\"",
                "\"requestKind\":\"EXPRESS\"");
        var first = objectMapper.readTree(mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        String packageId = first.get("packages").get(0).get("id").asText();
        mockMvc.perform(post(APPEND, "client", first.get("id").asText()).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(0, false)))
                .andExpect(status().isConflict());
        mockMvc.perform(post(MOVE, "admin", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(NEW_PICKUP))
                .andExpect(status().isConflict());
        mockMvc.perform(put("/api/client/delivery-packages/{id}", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(updateJson(0)
                                .replace("\"desiredDeliveryTime\":\"13:00\",\"desiredDeliveryEndTime\":\"18:00\",\"deliveryTimePreference\":\"CUSTOM\"",
                                        "\"deliveryTimePreference\":\"NONE\"")))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/client/delivery-packages/{id}/reschedule", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":1,\"requestedDate\":\"2099-08-25\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.requestKind").value("NORMAL"));
        var second = objectMapper.readTree(mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        jdbcTemplate.update("UPDATE delivery_request SET express_status='CONFIRMED' WHERE id = ?",
                UUID.fromString(second.get("id").asText()));
        mockMvc.perform(post("/api/admin/delivery-packages/{id}/reschedule",
                        second.get("packages").get(0).get("id").asText()).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":0,\"requestedDate\":\"2099-08-25\"}"))
                .andExpect(status().isConflict());
    }

    @Test
    void editsAndMovesPackagesWhileManualDraftsArePreparedAndSynchronizesBothDrafts() throws Exception {
        var source = createSinglePackage(true);
        String packageId = source.get("packages").get(0).get("id").asText();
        mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_TWO_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false).replace("2099-08-24", "2099-08-25")))
                .andExpect(status().isCreated());
        UUID courier = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile(id,name,active,vehicle_type,default_departure_time,
                    departure_location_label,departure_latitude,departure_longitude)
                VALUES (?,'Livreur test',TRUE,'MOTO','06:00','Depart',-18.9,47.5)
                """, courier);
        createManualDraft("2099-08-24", courier, "source-draft");
        createManualDraft("2099-08-25", courier, "target-draft");
        mockMvc.perform(put("/api/client/delivery-packages/{id}", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(updateJson(0)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].canEdit").value(true));
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/active").param("date", "2099-08-24").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.packages[?(@.packageId == '" + packageId + "')].recipientName")
                        .value("Nouveau destinataire"));
        mockMvc.perform(post("/api/client/delivery-packages/{id}/reschedule", packageId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedVersion\":1,\"requestedDate\":\"2099-08-25\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/active").param("date", "2099-08-24").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages.length()").value(1));
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/active").param("date", "2099-08-25").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages.length()").value(2));
    }

    @Test
    void movingAndAddingParcelsRefreshesTheOpenDraftAndItsPickupGroups() throws Exception {
        var source = createSinglePackage(true);
        String packageId = source.get("packages").get(0).get("id").asText();
        UUID courier = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile(id,name,active,vehicle_type,default_departure_time,
                    departure_location_label,departure_latitude,departure_longitude)
                VALUES (?,'Livreur test',TRUE,'MOTO','06:00','Depart',-18.9,47.5)
                """, courier);
        createManualDraft("2099-08-24", courier, "split-draft");
        var split = objectMapper.readTree(mockMvc.perform(post(MOVE, "admin", packageId).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(NEW_PICKUP))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        String requestId = split.get("id").asText();
        mockMvc.perform(post(APPEND, "client", requestId).with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(appendJson(split.get("version").asLong(), false)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages.length()").value(2));
        mockMvc.perform(get("/api/admin/manual-dispatch-drafts/active").param("date", "2099-08-24").with(admin()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.pickups.length()").value(2))
                .andExpect(jsonPath("$.packages.length()").value(3))
                .andExpect(jsonPath("$.packages[?(@.packageId == '" + packageId + "')].deliveryRequestId")
                        .value(requestId))
                .andExpect(jsonPath("$.packages[?(@.recipientName == 'Tiana')].pickupNote").value("Portail bleu"));
    }

    private String createRequestId(UUID owner, String date) throws Exception {
        return objectMapper.readTree(mockMvc.perform(post("/api/client/delivery-requests").with(client(owner))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson(false, false).replace("2099-08-24", date)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
    }

    private String moveJson(long packageVersion, String targetId, long targetVersion) {
        return """
                {"expectedVersion":%d,"targetRequestId":"%s","targetRequestVersion":%d}
                """.formatted(packageVersion, targetId, targetVersion);
    }

    private String appendJson(long version, boolean manualFee) {
        return """
                {"expectedVersion":%d,"packageInput":{
                  "recipientName":"Tiana","faritra":true,"contact":"0381415216",
                  "destination":{"label":"Ampasampito","query":"Ampasampito, Antananarivo",
                     "latitude":-18.8957,"longitude":47.5458},
                  "amountToCollectAriary":12000,"mobileMoneyPaid":false,
                  "deliveryComment":"Appeler avant","collectDeliveryFeeFromSeller":true%s}}
                """.formatted(version,
                        manualFee ? ",\"manualDeliveryFeeAriary\":1234,\"manualDeliveryFeeReason\":\"Accord vendeur\"" : "");
    }

    private void createManualDraft(String date, UUID courier, String key) throws Exception {
        // Recreate a pre-collection draft to exercise backwards compatibility.
        org.mockito.Mockito.doNothing().when(dispatchCollections).requireReady(LocalDate.parse(date));
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                        .header("Idempotency-Key", key).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"serviceDate":"%s","courierIds":["%s"],
                                 "hubOverride":{"label":"Hub test","latitude":-18.9,"longitude":47.5}}
                                """.formatted(date, courier)))
                .andExpect(status().isOk());
    }

    @Test
    void closingCollectionProtectsSameDayAdmissionsAndLetsAdminResolveMissedParcels() throws Exception {
        String date = LocalDate.now(java.time.ZoneId.of("Indian/Antananarivo")).toString();
        String path = "/api/admin/delivery-packages/collections";
        String request = requestJson(false, false).replace("2099-08-24", date);
        var created = objectMapper.readTree(mockMvc.perform(post("/api/client/delivery-requests")
                        .with(client(CLIENT_ONE_ID)).contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        String id = created.get("packages").get(0).get("id").asText();
        String stale = """
                {"date":"%s","revision":0,"closed":true,"remaining":[]}
                """.formatted(date);
        String close = stale.replace("[]", "[{\"packageId\":\"" + id + "\",\"version\":0}]");
        mockMvc.perform(get(path).param("date", date).with(client(CLIENT_ONE_ID))).andExpect(status().isForbidden());
        mockMvc.perform(get(path).param("date", date).with(admin())).andExpect(status().isOk())
                .andExpect(jsonPath("$.period.closed").value(false))
                .andExpect(jsonPath("$.parcels[0].id").value(id))
                .andExpect(jsonPath("$.parcels[0].editable").value(true));
        mockMvc.perform(put(path + "/period").with(client(CLIENT_ONE_ID)).contentType(MediaType.APPLICATION_JSON)
                .content(close)).andExpect(status().isForbidden());
        mockMvc.perform(put(path + "/period").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(stale)).andExpect(status().isConflict());
        mockMvc.perform(put(path + "/period").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(close)).andExpect(status().isNoContent());
        mockMvc.perform(get(path).param("date", date).with(admin())).andExpect(jsonPath("$.period.revision").value(1))
                .andExpect(jsonPath("$.period.changedBy").isNotEmpty());
        UUID courier = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile(id,name,active,vehicle_type,default_departure_time,
                    departure_location_label,departure_latitude,departure_longitude)
                VALUES (?,'Rado',TRUE,'MOTO','06:00','Depart',-18.9,47.5)
                """, courier);
        mockMvc.perform(post("/api/admin/manual-dispatch-drafts").with(admin())
                        .header("Idempotency-Key", "missed-collection").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"serviceDate":"%s","courierIds":["%s"],
                                 "hubOverride":{"label":"Hub test","latitude":-18.9,"longitude":47.5}}
                                """.formatted(date, courier)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Traitez les colis non récupérés dans Récupérations avant le dispatch."));
        mockMvc.perform(post(path).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"date":"%s","action":"COLLECT","courierId":"%s","items":[{"packageId":"%s","version":0}]}
                                """.formatted(date, courier, id)))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_TWO_ID))
                .contentType(MediaType.APPLICATION_JSON).content(request)).andExpect(status().isConflict());
        mockMvc.perform(get("/api/client/delivery-requests").with(client(CLIENT_ONE_ID)))
                .andExpect(jsonPath("$[0].packages[0].collectionClosed").value(true));
        mockMvc.perform(post("/api/client/delivery-packages/{id}/cancel", id).with(client(CLIENT_ONE_ID))
                .contentType(MediaType.APPLICATION_JSON).content("{\"version\":0}")).andExpect(status().isConflict());
        mockMvc.perform(post("/api/admin/delivery-packages/{id}/reschedule", id).with(admin())
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"expectedVersion":0,"requestedDate":"2099-08-25"}
                        """)).andExpect(status().isOk());
        mockMvc.perform(get(path).param("date", date).with(admin())).andExpect(jsonPath("$.parcels.length()").value(0));
        mockMvc.perform(put(path + "/period").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(stale.replace("true", "false"))).andExpect(status().isConflict());
        mockMvc.perform(put(path + "/period").with(admin()).contentType(MediaType.APPLICATION_JSON)
                .content(stale.replace("true", "false").replace(":0,", ":1,"))).andExpect(status().isNoContent());
        mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_TWO_ID))
                .contentType(MediaType.APPLICATION_JSON).content(request)).andExpect(status().isCreated());
    }

    @Test
    void collectionsAreAtomicVersionedRestrictedAndReversible() throws Exception {
        String date = java.time.LocalDate.now(java.time.ZoneId.of("Indian/Antananarivo")).toString();
        var parcels = objectMapper.readTree(mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(requestJson(false, true).replace("2099-08-24", date)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("packages");
        String id = parcels.get(0).get("id").asText();
        String second = parcels.get(1).get("id").asText();
        String path = "/api/admin/delivery-packages/collections";
        String timeline = "/api/admin/delivery-packages/" + id + "/timeline";
        UUID firstCourier = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO courier_profile(id,name,active,vehicle_type,default_departure_time,
                    departure_location_label,departure_latitude,departure_longitude)
                VALUES (?,'Rado',TRUE,'MOTO','06:00','Depart',-18.9,47.5),
                       (?,'Jean',TRUE,'MOTO','06:00','Depart',-18.9,47.5)
                """, firstCourier, other);
        String body = """
                {"date":"%s","action":"COLLECT","courierId":"%s","items":[
                  {"packageId":"%s","version":0},{"packageId":"%s","version":0}]}
                """.formatted(date, firstCourier, id, second);
        mockMvc.perform(post(path).with(client(CLIENT_ONE_ID)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mockMvc.perform(get(timeline).with(client(CLIENT_ONE_ID))).andExpect(status().isForbidden());
        mockMvc.perform(post(path).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(body.replace("0}]", "7}]"))).andExpect(status().isConflict());
        mockMvc.perform(get(timeline).with(admin())).andExpect(status().isOk())
                .andExpect(jsonPath("$.events.length()").value(1)).andExpect(jsonPath("$.version").value(0));
        mockMvc.perform(post(path).with(admin()).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/client/delivery-requests").with(client(CLIENT_ONE_ID)))
                .andExpect(jsonPath("$[0].packages[0].collected").value(true))
                .andExpect(jsonPath("$[0].packages[0].holderId").doesNotExist());
        mockMvc.perform(post(MOVE, "client", id).with(client(CLIENT_ONE_ID)).contentType(MediaType.APPLICATION_JSON)
                        .content(NEW_PICKUP.replace(":0", ":1"))).andExpect(status().isConflict());
        mockMvc.perform(get("/api/admin/delivery-packages/history").with(admin())
                        .param("status", "AWAITING_DELIVERY").param("courier", "Rado"))
                .andExpect(jsonPath("$.totalElements").value(2));
        mockMvc.perform(post(path).with(admin()).contentType(MediaType.APPLICATION_JSON)
                        .content(body.replace("COLLECT", "CORRECT").replace(firstCourier.toString(), other.toString())
                                .replace(":0}", ":1}"))).andExpect(status().isNoContent());
        mockMvc.perform(get(timeline).with(admin())).andExpect(jsonPath("$.holder").value("Jean"))
                .andExpect(jsonPath("$.events[1].actor").isNotEmpty())
                .andExpect(jsonPath("$.events[2].previousHolder").value("Rado"));
        mockMvc.perform(post(path).with(admin()).contentType(MediaType.APPLICATION_JSON).content("""
                {"date":"%s","action":"UNDO","items":[{"packageId":"%s","version":2}]}
                """.formatted(date, id))).andExpect(status().isNoContent());
        mockMvc.perform(get(timeline).with(admin())).andExpect(jsonPath("$.holder").doesNotExist())
                .andExpect(jsonPath("$.events[3].toStatus").value("PENDING"));
    }

    @Test
    void searchesAcrossSellersAndDatesAtPackageLevelWithoutExposingOtherAccountsToClients() throws Exception {
        createSinglePackage(true);
        createRequestId(CLIENT_TWO_ID, "2099-08-25");
        String path = "/api/admin/delivery-packages/history";
        mockMvc.perform(get(path).with(client(CLIENT_ONE_ID))).andExpect(status().isForbidden());
        mockMvc.perform(get(path).with(admin()).param("size", "1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.items[0].serviceDate").value("2099-08-25"));
        mockMvc.perform(get(path).with(admin()).param("from", "2099-08-24").param("to", "2099-08-24")
                        .param("pickup", "analakely").param("query", "sOa"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].recipient").value("Soa"));
        mockMvc.perform(get(path).with(admin()).param("pickup", "%"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
        mockMvc.perform(get(path).with(admin()).param("from", "2099-08-25").param("to", "2099-08-24"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void contactsKeepTheirOrderAndContentFollowsAMovedParcel() throws Exception {
        String body = requestJson(false, false)
                .replace("\"pickup\":", "\"pickupContact\":\"0320000001|0340000002\",\"pickup\":")
                .replace("\"032 00 000 00\"", "\"0380000003|0320000004\",\"packageContent\":\"Deux robes\"");
        var result = mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.pickupContact").value("0320000001|0340000002"))
                .andExpect(jsonPath("$.packages[0].contact").value("0380000003|0320000004"))
                .andExpect(jsonPath("$.packages[0].packageContent").value("Deux robes")).andReturn();
        String id = objectMapper.readTree(result.getResponse().getContentAsString()).get("packages").get(0).get("id").asText();
        mockMvc.perform(post(MOVE, "admin", id).with(admin()).contentType(MediaType.APPLICATION_JSON).content(NEW_PICKUP))
                .andExpect(status().isOk()).andExpect(jsonPath("$.pickupContact").value("0381415216"))
                .andExpect(jsonPath("$.packages[0].contact").value("0380000003|0320000004"))
                .andExpect(jsonPath("$.packages[0].packageContent").value("Deux robes"));
        for (String invalid : java.util.List.of("0320000001|0320000001", "0320000001|", "0320000001|abc")) {
            mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_ONE_ID))
                            .contentType(MediaType.APPLICATION_JSON).content(body.replace("0320000001|0340000002", invalid)))
                    .andExpect(status().is4xxClientError());
        }
    }

    private tools.jackson.databind.JsonNode createSinglePackage(boolean twoPackages) throws Exception {
        return objectMapper.readTree(mockMvc.perform(post("/api/client/delivery-requests").with(client(CLIENT_ONE_ID))
                        .contentType(MediaType.APPLICATION_JSON).content(requestJson(false, twoPackages)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private String updateJson(long version) {
        return """
                {"expectedVersion":%d,"recipientName":"Nouveau destinataire","faritra":false,
                 "destination":{"label":"Nouvelle adresse","query":"Analakely","latitude":-18.9096,"longitude":47.5236},
                 "contact":"034 11 222 33","amountToCollectAriary":98000,"mobileMoneyPaid":true,"weightKg":3.5,
                 "desiredDeliveryTime":"13:00","desiredDeliveryEndTime":"18:00","deliveryTimePreference":"CUSTOM"}
                """.formatted(version);
    }

    private org.springframework.test.web.servlet.request.RequestPostProcessor client(UUID accountId) {
        return jwt()
                .jwt(token -> token.subject("client").claim("accountId", accountId.toString()).claim("role", "CLIENT"))
                .authorities(new SimpleGrantedAuthority("ROLE_CLIENT"));
    }

    private org.springframework.test.web.servlet.request.RequestPostProcessor admin() {
        return jwt()
                .jwt(token -> token.subject("admin").claim("accountId", ADMIN_ID.toString()).claim("role", "ADMIN"))
                .authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }

    private void insertAccount(UUID id, String username, String displayName, String role) {
        jdbcTemplate.update("""
                INSERT INTO app_account (
                    id, username, password_hash, enabled, role, display_name, phone
                ) VALUES (?, ?, ?, TRUE, ?, ?, ?)
                """, id, username, "unused-password-hash", role, displayName, "034 00 000 00");
    }

    private String requestJson(boolean savePickup, boolean twoPackages) {
        String secondPackage = twoPackages ? """
                ,{
                  "recipientName": "Soa",
                  "faritra": false,
                  "destination": {
                    "label": "Ankorondrano",
                    "query": "Ankorondrano, Antananarivo",
                    "latitude": -18.8792,
                    "longitude": 47.5215
                  },
                  "contact": "034 00 000 01",
                  "amountToCollectAriary": 0,
                  "mobileMoneyPaid": true,
                  "weightKg": 2.5
                }
                """ : "";
        return """
                {
                  "requestedDate": "2099-08-24",
                  "pickup": {
                    "label": "Boutique Analakely",
                    "query": "Analakely, Antananarivo",
                    "latitude": -18.9089,
                    "longitude": 47.5212
                  },
                  "saveAsDefaultPickup": %s,
                  "packages": [{
                    "recipientName": "Rakoto",
                    "faritra": true,
                    "destination": {
                      "label": "Ampasampito",
                      "query": "Ampasampito, Antananarivo",
                      "latitude": -18.8957,
                      "longitude": 47.5458
                    },
                    "contact": "032 00 000 00",
                    "amountToCollectAriary": 45000,
                    "mobileMoneyPaid": false
                  }%s]
                }
                """.formatted(savePickup, secondPackage);
    }
}
