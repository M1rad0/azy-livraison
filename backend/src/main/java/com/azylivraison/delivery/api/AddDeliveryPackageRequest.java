package com.azylivraison.delivery.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

public record AddDeliveryPackageRequest(
        @NotNull @PositiveOrZero Long expectedVersion,
        @NotNull @Valid CreateDeliveryPackageRequest packageInput) {
}
