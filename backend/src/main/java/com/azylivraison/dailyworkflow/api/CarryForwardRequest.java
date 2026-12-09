package com.azylivraison.dailyworkflow.api;

import java.time.LocalDate;
import java.util.UUID;

import com.azylivraison.delivery.api.ConfirmedLocationRequest;
import com.azylivraison.delivery.api.CreateDeliveryPackageRequest;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

public record CarryForwardRequest(
        LocalDate targetDate,
        @Valid ConfirmedLocationRequest pickup,
        @NotNull @PositiveOrZero Long version,
        @Valid CreateDeliveryPackageRequest packageDetails,
        UUID heldByCourierId) {
}
