package com.azylivraison.dispatch.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalTime;
import java.util.UUID;

import com.azylivraison.delivery.api.CreateDeliveryPackageRequest;
import com.azylivraison.delivery.api.UpdateDeliveryPackageRequest;
import com.azylivraison.delivery.domain.DeliveryTimePreference;
import com.azylivraison.planning.domain.Location;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class PackageBriefingInstructionTest {
    private final JsonMapper mapper = JsonMapper.builder().build();

    @Test
    void legacyJsonWithoutTheInstructionStillReadsAsRecipientCollection() {
        String legacy = "{\"recipientName\":\"Client\",\"faritra\":false,\"amountToCollectAriary\":0,\"mobileMoneyPaid\":false";
        var source = mapper.readValue(legacy + "}", DispatchSourcePackage.class);
        var outcome = mapper.readValue(legacy + ",\"assigned\":true,\"transferred\":false}", DispatchPackageOutcome.class);
        var create = mapper.readValue("{\"recipientName\":\"Client\"}", CreateDeliveryPackageRequest.class);
        var update = mapper.readValue("{\"recipientName\":\"Client\"}", UpdateDeliveryPackageRequest.class);
        assertThat(source.collectDeliveryFeeFromSeller()).isFalse();
        assertThat(outcome.collectDeliveryFeeFromSeller()).isFalse();
        assertThat(create.collectDeliveryFeeFromSeller()).isFalse();
        assertThat(update.collectDeliveryFeeFromSeller()).isNull(); // Preserve an existing instruction on old clients.
    }

    @Test
    void instructionRoundTripsInDraftJson() {
        DispatchSourcePackage source = currentDetails();
        var restored = mapper.readValue(mapper.writeValueAsString(source), DispatchSourcePackage.class);
        assertThat(restored).isEqualTo(source);
        assertThat(restored.collectDeliveryFeeFromSeller()).isTrue();
    }

    @Test
    void currentDetailsOverlayPreservesAssignmentsAndNeverAddsToCash() {
        UUID collector = UUID.randomUUID(), distributor = UUID.randomUUID();
        Instant estimate = Instant.parse("2026-12-01T07:30:00Z");
        var old = new DispatchPackageOutcome(UUID.randomUUID(), UUID.randomUUID(), true,
                collector, distributor, true, estimate, 3, null, null, "Ancien", false,
                "0340000000", 10000, false, null, null, BigDecimal.ONE,
                new Location("Ancien lieu", null, -18.9, 47.5));
        DispatchSourcePackage current = currentDetails();
        var updated = old.withCurrentDetails(current);
        assertThat(updated.packageId()).isEqualTo(old.packageId());
        assertThat(updated.deliveryRequestId()).isEqualTo(old.deliveryRequestId());
        assertThat(updated.collectorCourierId()).isEqualTo(collector);
        assertThat(updated.distributorCourierId()).isEqualTo(distributor);
        assertThat(updated.estimatedDeliveryAt()).isEqualTo(estimate);
        assertThat(updated.deliveryOrder()).isEqualTo(3);
        assertThat(updated.transferred()).isTrue();
        assertThat(updated.recipientName()).isEqualTo("Corrigé");
        assertThat(updated.destination()).isEqualTo(current.destination());
        assertThat(updated.collectDeliveryFeeFromSeller()).isTrue();
        assertThat(updated.cashToCollectAriary()).isEqualTo(current.amountToCollectAriary());
        assertThat(old.collectDeliveryFeeFromSeller()).isFalse();
    }

    private DispatchSourcePackage currentDetails() {
        return new DispatchSourcePackage(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "Vendeur", null, new Location("Retrait", null, -18.9, 47.5), "Corrigé", false,
                new Location("Repère corrigé", "Adresse longue", -18.91, 47.51), "0341111111", 25000,
                true, null, new BigDecimal("2.5"), LocalTime.of(8, 0), LocalTime.of(11, 0),
                DeliveryTimePreference.CUSTOM, true);
    }
}
