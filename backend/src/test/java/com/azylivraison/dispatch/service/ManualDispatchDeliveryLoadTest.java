package com.azylivraison.dispatch.service;

import static org.junit.jupiter.api.Assertions.*;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import com.azylivraison.dispatch.domain.ManualDispatchDraft.DraftCourier;
import com.azylivraison.planning.domain.Location;
import com.azylivraison.planning.domain.VehicleType;
import org.junit.jupiter.api.Test;

class ManualDispatchDeliveryLoadTest {
    @Test
    void equalSharesAlwaysAddUpExactlyAndKeepEveryCourierPositive() {
        for (int size = 1; size <= 98; size++) {
            var couriers = IntStream.range(0, size).mapToObj(i -> courier(null)).toList();
            var loaded = ManualDispatchService.equalDeliveryLoads(couriers);
            assertEquals(0, loaded.stream().map(DraftCourier::deliveryLoadPercent)
                    .reduce(BigDecimal.ZERO, BigDecimal::add).compareTo(new BigDecimal("100")));
            assertTrue(loaded.stream().allMatch(c -> c.deliveryLoadPercent().signum() > 0));
            assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(loaded));
            assertEquals(couriers.getFirst().courierId(), loaded.getFirst().courierId());
            assertNull(couriers.getFirst().deliveryLoadPercent());
        }
    }

    @Test
    void acceptsLegacyPreferencesAndExactHundredthsWithoutFloatingPointDrift() {
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(List.of(courier(null), courier(null))));
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(
                List.of(courier("33.34"), courier("33.33"), courier("33.33"))));
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(
                List.of(courier("0.01"), courier("99.99"))));
    }

    private DraftCourier courier(String share) {
        return new DraftCourier(UUID.randomUUID(), "Jean", "0340000000", VehicleType.MOTO,
                BigDecimal.TEN, BigDecimal.valueOf(20), OffsetDateTime.parse("2026-08-24T06:00:00+03:00"),
                new Location("Analakely", null, -18.9, 47.5), share == null ? null : new BigDecimal(share));
    }
}
