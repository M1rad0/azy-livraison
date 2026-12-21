package com.azylivraison.dailyworkflow.api;

import java.util.UUID;

import com.azylivraison.delivery.domain.DeliveryPackageOutcome;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

public record ChangePackageFollowUpRequest(
        @NotNull DeliveryPackageOutcome target,
        @NotNull @PositiveOrZero Long version,
        @NotNull Boolean reportClosed,
        UUID holderCourierId) {
}
