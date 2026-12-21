package com.azylivraison.delivery.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import com.azylivraison.dispatch.domain.ManualDispatchDraft;
import com.azylivraison.dispatch.repository.DispatchSourceRepository;
import com.azylivraison.dispatch.repository.ManualDispatchDraftRepository;
import com.azylivraison.planning.domain.Location;
import com.azylivraison.planning.domain.VehicleType;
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
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class PickupMetadataApiIntegrationTest {
    private static final UUID SELLER = UUID.fromString("30000000-0000-0000-0000-000000000001");
    private static final UUID ADMIN = UUID.fromString("30000000-0000-0000-0000-000000000002");
    private static final UUID COURIER = UUID.fromString("30000000-0000-0000-0000-000000000003");
    private static final LocalDate DATE = LocalDate.of(2099, 8, 25);
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired DispatchSourceRepository source;
    @Autowired ManualDispatchDraftRepository drafts;

    @BeforeEach
    void setup() {
        for (var account : List.of(SELLER, ADMIN)) jdbc.update("""
                INSERT INTO app_account(id,username,password_hash,enabled,role,display_name,phone)
                VALUES (?,?,'unused',TRUE,?,?,'0381415216')
                """, account, account.toString(), account.equals(ADMIN) ? "ADMIN" : "CLIENT",
                account.equals(ADMIN) ? "Admin" : "Vendeur");
        jdbc.update("""
                INSERT INTO courier_profile(id,name,contact,active,vehicle_type,default_departure_time,
                    departure_location_label,departure_latitude,departure_longitude)
                VALUES (?,'Jean','0341112233',TRUE,'MOTO','06:00','Départ',-18.90,47.52)
                """, COURIER);
    }

    @Test
    void storesPickupInstructionsAndCommentsAndIncludesThemInDispatchInputs() throws Exception {
        JsonNode created = create(true);
        assertThat(created.path("pickupTime").asText()).startsWith("08:30");
        assertThat(created.path("pickupContact").asText()).isEqualTo("0341234567");
        assertThat(created.path("pickupNote").asText()).isEqualTo("Appeler au portail");
        assertThat(created.path("packages").get(0).path("deliveryComment").asText()).isEqualTo("Maison bleue");
        var input = source.findPending(DATE).getFirst();
        assertThat(input.pickupTime().toString()).isEqualTo("08:30");
        assertThat(input.pickupContact()).isEqualTo("0341234567");
        assertThat(input.pickupNote()).isEqualTo("Appeler au portail");
        assertThat(input.deliveryComment()).isEqualTo("Maison bleue");
    }

    @Test
    void defaultsPickupContactToSellerAndAllowsVersionedAdminEditingOnly() throws Exception {
        JsonNode created = create(false);
        String id = created.path("id").asText();
        assertThat(created.path("pickupContact").asText()).isEqualTo("0381415216");
        String body = """
                {"expectedVersion":0,"pickupTime":"09:15","pickupContact":"0321234567","pickupNote":"Entrée arrière"}
                """;
        mvc.perform(put("/api/admin/delivery-requests/{id}/pickup-details", id).with(auth(SELLER, "CLIENT"))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        mvc.perform(put("/api/admin/delivery-requests/{id}/pickup-details", id).with(auth(ADMIN, "ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1)).andExpect(jsonPath("$.pickupContact").value("0321234567"));
        mvc.perform(put("/api/admin/delivery-requests/{id}/pickup-details", id).with(auth(ADMIN, "ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isConflict());
        closeDay();
        mvc.perform(put("/api/admin/delivery-requests/{id}/pickup-details", id).with(auth(ADMIN, "ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(body.replace("\"expectedVersion\":0", "\"expectedVersion\":1")))
                .andExpect(status().isConflict());
    }

    @Test
    void preservesInstructionsWhenAnUnprocessedPackageIsRescheduled() throws Exception {
        JsonNode created = create(true);
        String id = created.path("packages").get(0).path("id").asText();
        mvc.perform(post("/api/client/delivery-packages/{id}/reschedule",id).with(auth(SELLER,"CLIENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"expectedVersion\":0,\"requestedDate\":\"2099-08-26\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.requestedDate").value("2099-08-26"))
                .andExpect(jsonPath("$.pickupContact").value("0341234567"))
                .andExpect(jsonPath("$.pickupNote").value("Appeler au portail"))
                .andExpect(jsonPath("$.packages[0].deliveryComment").value("Maison bleue"));
    }

    @Test
    void listsOutstandingReturnsForTheActualHolderEvenAfterTheOriginalDayIsClosed() throws Exception {
        JsonNode request = create(true);
        UUID packageId = UUID.fromString(request.path("packages").get(0).path("id").asText());
        jdbc.update("""
                UPDATE delivery_package SET status='DISPATCHED',final_outcome='RETURN_TO_SENDER',
                    actual_collected_ariary=0,outcome_recorded_at=CURRENT_TIMESTAMP,outcome_recorded_by_account_id=?,
                    actual_delivery_courier_id=?,actual_delivery_courier_name='Jean',
                    actual_delivery_courier_contact='0341112233',actual_delivery_vehicle_type='MOTO'
                WHERE id=?
                """, ADMIN, COURIER, packageId);
        assertThat(source.findCurrentByIds(List.of(packageId)).getFirst().finalOutcome())
                .isEqualTo(com.azylivraison.delivery.domain.DeliveryPackageOutcome.RETURN_TO_SENDER);
        closeDay();
        UUID draftId = draft(DATE.plusDays(1), COURIER);
        mvc.perform(get("/api/admin/manual-dispatch-drafts/{id}/pending-returns", draftId).with(auth(ADMIN,"ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].holderCourierId").value(COURIER.toString()))
                .andExpect(jsonPath("$[0].sellerName").value("Vendeur"))
                .andExpect(jsonPath("$[0].pickup.label").value("Boutique"))
                .andExpect(jsonPath("$[0].pickupContact").value("0341234567"));
        jdbc.update("UPDATE delivery_request SET requested_date=? WHERE id=?",DATE.plusDays(2),UUID.fromString(request.path("id").asText()));
        mvc.perform(get("/api/admin/manual-dispatch-drafts/{id}/pending-returns", draftId).with(auth(ADMIN,"ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        jdbc.update("UPDATE delivery_request SET requested_date=? WHERE id=?",DATE,UUID.fromString(request.path("id").asText()));
        jdbc.update("UPDATE delivery_package SET return_completed_at=CURRENT_TIMESTAMP, return_completed_by_account_id=? WHERE id=?", ADMIN, packageId);
        mvc.perform(get("/api/admin/manual-dispatch-drafts/{id}/pending-returns", draftId).with(auth(ADMIN,"ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void briefingUsesTheCurrentReturnInstructionAndHolderWithoutRewritingClosedOutcomes() throws Exception {
        UUID originalHolder = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO courier_profile(id,name,contact,active,vehicle_type,default_departure_time,
                    departure_location_label,departure_latitude,departure_longitude)
                VALUES (?,'Fara','0341112234',TRUE,'MOTO','06:00','Départ',-18.90,47.52)
                """, originalHolder);
        UUID originalReturn = UUID.fromString(create(true).path("packages").get(0).path("id").asText());
        UUID originallyPostponed = UUID.fromString(create(false).path("packages").get(0).path("id").asText());
        jdbc.update("""
                UPDATE delivery_package SET status='DISPATCHED',final_outcome='RETURN_TO_SENDER',
                    actual_collected_ariary=0,outcome_recorded_at=CURRENT_TIMESTAMP,outcome_recorded_by_account_id=?,
                    actual_delivery_courier_id=?,actual_delivery_courier_name='Fara',
                    actual_delivery_courier_contact='0341112234',actual_delivery_vehicle_type='MOTO'
                WHERE id=?
                """, ADMIN, originalHolder, originalReturn);
        jdbc.update("""
                UPDATE delivery_package SET status='DISPATCHED',final_outcome='POSTPONED',
                    outcome_recorded_at=CURRENT_TIMESTAMP,outcome_recorded_by_account_id=? WHERE id=?
                """, ADMIN, originallyPostponed);
        closeDay();
        UUID originalDraft = draft(DATE.plusDays(1), originalHolder);
        UUID newDraft = draft(DATE.plusDays(2), COURIER);
        String path = "/api/admin/manual-dispatch-drafts/{id}/pending-returns";

        jdbc.update("UPDATE delivery_package SET follow_up_outcome='POSTPONED' WHERE id=?", originalReturn);
        jdbc.update("""
                UPDATE delivery_package SET follow_up_outcome='RETURN_TO_SENDER', follow_up_courier_id=? WHERE id=?
                """, COURIER, originallyPostponed);
        mvc.perform(get(path, originalDraft).with(auth(ADMIN, "ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
        mvc.perform(get(path, newDraft).with(auth(ADMIN, "ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].packageId").value(originallyPostponed.toString()))
                .andExpect(jsonPath("$[0].holderCourierId").value(COURIER.toString()));

        jdbc.update("""
                UPDATE delivery_package SET follow_up_return_completed_at=CURRENT_TIMESTAMP,
                    follow_up_return_completed_by_account_id=? WHERE id=?
                """, ADMIN, originallyPostponed);
        jdbc.update("""
                UPDATE delivery_package SET follow_up_outcome='RETURN_TO_SENDER', follow_up_courier_id=? WHERE id=?
                """, COURIER, originalReturn);
        mvc.perform(get(path, originalDraft).with(auth(ADMIN, "ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
        mvc.perform(get(path, newDraft).with(auth(ADMIN, "ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].packageId").value(originalReturn.toString()))
                .andExpect(jsonPath("$[0].holderCourierId").value(COURIER.toString()))
                .andExpect(jsonPath("$[0].holderCourierName").value("Jean"));

        jdbc.update("""
                UPDATE delivery_package SET return_completed_at=CURRENT_TIMESTAMP,
                    return_completed_by_account_id=? WHERE id=?
                """, ADMIN, originalReturn);
        mvc.perform(get(path, newDraft).with(auth(ADMIN, "ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
    }

    private UUID draft(LocalDate date, UUID courier) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO delivery_operation_day(service_date,status) VALUES (?,'OPEN')",date);
        var position = new Location("Départ",null,-18.90,47.52);
        var person = new ManualDispatchDraft.DraftCourier(courier,"Jean","0341112233",VehicleType.MOTO,
                BigDecimal.valueOf(30),BigDecimal.valueOf(25),OffsetDateTime.parse(date+"T06:00:00+03:00"),position);
        drafts.insert(new ManualDispatchDraft(id,date,0,"DRAFT",ManualDispatchDraft.Step.REVIEW,position,
                List.of(person),List.of(),List.of(),List.of(),List.of(),null),ADMIN,"metadata-"+id,"0".repeat(64));
        return id;
    }

    private void closeDay() {
        jdbc.update("""
                INSERT INTO delivery_operation_day(service_date,status,closure_revision,closed_at,closed_by_account_id)
                VALUES (?,'CLOSED',1,CURRENT_TIMESTAMP,?)
                """, DATE, ADMIN);
    }

    private JsonNode create(boolean metadata) throws Exception {
        String fields = metadata ? "\"pickupTime\":\"08:30\",\"pickupContact\":\"0341234567\",\"pickupNote\":\"Appeler au portail\"," : "";
        String body = """
                {"requestedDate":"%s",%s"pickup":{"label":"Boutique","query":"Analakely, Antananarivo","latitude":-18.9089,"longitude":47.5212},
                 "packages":[{"recipientName":"Destinataire","faritra":false,
                    "destination":{"label":"Portail","query":"Analakely, Antananarivo","latitude":-18.9089,"longitude":47.5212},
                    "contact":"0340000000","amountToCollectAriary":10000,"mobileMoneyPaid":false,"deliveryComment":"Maison bleue"}]}
                """.formatted(DATE,fields);
        return mapper.readTree(mvc.perform(post("/api/client/delivery-requests").with(auth(SELLER,"CLIENT"))
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString());
    }

    private RequestPostProcessor auth(UUID account, String role) {
        return jwt().jwt(token -> token.subject(account.toString()).claim("accountId",account.toString()).claim("role",role))
                .authorities(new SimpleGrantedAuthority("ROLE_"+role));
    }
}
