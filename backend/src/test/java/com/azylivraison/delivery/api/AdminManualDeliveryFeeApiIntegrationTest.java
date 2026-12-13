package com.azylivraison.delivery.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import com.azylivraison.routing.service.RoutingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class AdminManualDeliveryFeeApiIntegrationTest {
    private static final UUID CLIENT = UUID.fromString("70100000-0000-0000-0000-000000000001");
    private static final UUID ADMIN = UUID.fromString("70100000-0000-0000-0000-000000000002");
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @MockitoBean RoutingService routing;

    @BeforeEach
    void accounts() {
        jdbc.update("INSERT INTO app_account(id,username,password_hash,enabled,role,display_name,phone) VALUES (?,?,?,TRUE,?,?,?)",
                CLIENT, "manual-fee-client", "unused", "CLIENT", "Vendeur", "0381415216");
        jdbc.update("INSERT INTO app_account(id,username,password_hash,enabled,role,display_name,phone) VALUES (?,?,?,TRUE,?,?,?)",
                ADMIN, "manual-fee-admin", "unused", "ADMIN", "Admin", "0381415216");
    }

    @Test
    void administratorCanAdmitOutsideCoverageWithoutFabricatingACalculatedSnapshot() throws Exception {
        var created = create(true, "NORMAL", parcel(0, 0, manual(0, "Prix convenu")));
        JsonNode item = created.get("packages").get(0);
        assertThat(item.get("finalDeliveryFeeAriary").asLong()).isZero();
        assertThat(item.hasNonNull("calculatedDeliveryFeeAriary")).isFalse();
        assertThat(item.get("deliveryFeeOverrideReason").asText()).isEqualTo("Prix convenu");
        assertThat(item.get("deliveryFeeVersion").asLong()).isEqualTo(1);
        assertThat(item.get("version").asLong()).isZero();
        assertThat(item.get("effectiveWeightKg").asDouble()).isEqualTo(1.0);
        assertThat(jdbc.queryForObject("SELECT delivery_fee_overridden_by_account_id FROM delivery_package WHERE id=?",
                UUID.class, UUID.fromString(item.get("id").asText()))).isEqualTo(ADMIN);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM delivery_fee_change_event WHERE delivery_package_id=? AND change_mode='MANUAL'",
                Integer.class, UUID.fromString(item.get("id").asText()))).isEqualTo(1);
        verifyNoInteractions(routing);
    }

    @Test
    void expressManualPriceNeverDependsOnRoutingAvailability() throws Exception {
        jdbc.update("UPDATE delivery_pricing_policy SET distance_mode='ROAD_DISTANCE' WHERE request_kind='EXPRESS'");
        var created = create(true, "EXPRESS", parcel(0, 0, manual(1234, "Express convenu")));
        assertThat(created.get("requestKind").asText()).isEqualTo("EXPRESS");
        assertThat(created.get("packages").get(0).get("finalDeliveryFeeAriary").asLong()).isEqualTo(1234);
        verifyNoInteractions(routing);
    }

    @Test
    void clientCannotInjectManualPriceOrResetAtCreation() throws Exception {
        for (String extra : new String[]{manual(1, "Injection"), ",\"clearManualDeliveryFee\":true"}) {
            mvc.perform(post("/api/client/delivery-requests").with(client()).contentType(MediaType.APPLICATION_JSON)
                            .content(request("NORMAL", parcel(-18.9089, 47.5212, extra))))
                    .andExpect(status().isBadRequest());
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM delivery_request WHERE owner_account_id=?", Integer.class, CLIENT)).isZero();
    }

    @Test
    void adminEditingPreservesTheCalculatedSnapshotAndAuditsOnlyTheManualFee() throws Exception {
        var initial = create(false, "NORMAL", parcel(-18.9089, 47.5212, ""));
        var original = initial.get("packages").get(0);
        String id = original.get("id").asText();
        var edited = mapper.readTree(mvc.perform(put("/api/admin/delivery-packages/{id}", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(update(0, 0, 0, manual(6000, "Annonce vendeur"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("packages").get(0);
        assertThat(edited.get("calculatedDeliveryFeeAriary").asLong()).isEqualTo(original.get("calculatedDeliveryFeeAriary").asLong());
        assertThat(edited.get("finalDeliveryFeeAriary").asLong()).isEqualTo(6000);
        assertThat(edited.get("version").asLong()).isEqualTo(1);
        assertThat(edited.get("deliveryFeeVersion").asLong()).isEqualTo(1);
        assertThat(edited.hasNonNull("actualCollectedAriary")).isFalse();
        mvc.perform(put("/api/admin/delivery-packages/{id}", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(update(0, 0, 0, manual(9000, "Ancien état"))))
                .andExpect(status().isConflict());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM delivery_fee_change_event WHERE delivery_package_id=?",
                Integer.class, UUID.fromString(id))).isEqualTo(1);
        verifyNoInteractions(routing);
    }

    @Test
    void omissionPreservesOverrideButClientCannotChangeOrClearIt() throws Exception {
        var initial = create(true, "NORMAL", parcel(0, 0, manual(4000, "Manuel")));
        String id = initial.get("packages").get(0).get("id").asText();
        for (String extra : new String[]{manual(1, "Injection"), ",\"clearManualDeliveryFee\":true"}) {
            mvc.perform(put("/api/client/delivery-packages/{id}", id).with(client())
                            .contentType(MediaType.APPLICATION_JSON).content(update(0, 0, 0, extra)))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(put("/api/client/delivery-packages/{id}", id).with(client())
                        .contentType(MediaType.APPLICATION_JSON).content(update(0, 0, 0, "")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.packages[0].finalDeliveryFeeAriary").value(4000))
                .andExpect(jsonPath("$.packages[0].deliveryFeeOverrideReason").value("Manuel"));
        verifyNoInteractions(routing);
    }

    @Test
    void explicitAdminResetUsesCalculatedPriceAndAuditsTheReset() throws Exception {
        var initial = create(true, "NORMAL", parcel(-18.9089, 47.5212, manual(9000, "Annonce")));
        String id = initial.get("packages").get(0).get("id").asText();
        var response = mapper.readTree(mvc.perform(put("/api/admin/delivery-packages/{id}", id).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(update(0, -18.9089, 47.5212, ",\"clearManualDeliveryFee\":true")))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("packages").get(0);
        assertThat(response.get("finalDeliveryFeeAriary").asLong()).isEqualTo(response.get("calculatedDeliveryFeeAriary").asLong());
        assertThat(response.hasNonNull("deliveryFeeOverrideReason")).isFalse();
        assertThat(response.get("deliveryFeeVersion").asLong()).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM delivery_fee_change_event WHERE delivery_package_id=? AND change_mode='CALCULATED'",
                Integer.class, UUID.fromString(id))).isEqualTo(1);
    }

    @Test
    void manualPriceDoesNotBypassDateQuotaOrRequiredReason() throws Exception {
        for (String extra : new String[]{manual(-1, "Négatif"), manual(5, "  "), ",\"manualDeliveryFeeAriary\":5",
                manual(5, "Deux modes") + ",\"clearManualDeliveryFee\":true"}) {
            mvc.perform(post("/api/admin/clients/{id}/delivery-requests", CLIENT).with(admin())
                            .contentType(MediaType.APPLICATION_JSON).content(request("NORMAL", parcel(0, 0, extra))))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(post("/api/admin/clients/{id}/delivery-requests", CLIENT).with(admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(request("NORMAL", parcel(0, 0, manual(5, "Test"))).replace("2099-08-24", "2000-01-01")))
                .andExpect(status().isBadRequest());
        jdbc.update("UPDATE operational_settings SET daily_package_limit=1 WHERE id=1");
        create(true, "NORMAL", parcel(0, 0, manual(5, "Premier")));
        mvc.perform(post("/api/admin/clients/{id}/delivery-requests", CLIENT).with(admin())
                        .contentType(MediaType.APPLICATION_JSON).content(request("NORMAL", parcel(0, 0, manual(5, "Second")))))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DAILY_CAPACITY_EXCEEDED"));
    }

    private JsonNode create(boolean administrator, String kind, String item) throws Exception {
        String uri = administrator ? "/api/admin/clients/" + CLIENT + "/delivery-requests" : "/api/client/delivery-requests";
        return mapper.readTree(mvc.perform(post(uri).with(administrator ? admin() : client())
                        .contentType(MediaType.APPLICATION_JSON).content(request(kind, item)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private String request(String kind, String item) {
        return """
                {"requestKind":"%s","requestedDate":"2099-08-24","pickup":{"label":"Boutique","latitude":-18.9089,"longitude":47.5212},
                 "saveAsDefaultPickup":false,"packages":[%s]}
                """.formatted(kind, item);
    }

    private String parcel(double latitude, double longitude, String extra) {
        return """
                {"recipientName":"Destinataire","faritra":false,"destination":{"label":"Repère","latitude":%s,"longitude":%s},
                 "contact":"0381415216","amountToCollectAriary":10000,"mobileMoneyPaid":false%s}
                """.formatted(latitude, longitude, extra);
    }

    private String update(long version, double latitude, double longitude, String extra) {
        return parcel(latitude, longitude, extra).replace("{\"recipientName\"", "{\"expectedVersion\":" + version + ",\"recipientName\"");
    }

    private String manual(long amount, String reason) {
        return ",\"manualDeliveryFeeAriary\":" + amount + ",\"manualDeliveryFeeReason\":\"" + reason + "\"";
    }

    private RequestPostProcessor admin() {
        return jwt().jwt(t -> t.claim("accountId", ADMIN.toString()).claim("role", "ADMIN"))
                .authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }

    private RequestPostProcessor client() {
        return jwt().jwt(t -> t.claim("accountId", CLIENT.toString()).claim("role", "CLIENT"))
                .authorities(new SimpleGrantedAuthority("ROLE_CLIENT"));
    }
}
