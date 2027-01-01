package com.azylivraison.delivery.api;

import java.time.LocalTime;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

public record MoveDeliveryPackageRequest(
        @NotNull @PositiveOrZero Long expectedVersion,
        UUID targetRequestId,
        @PositiveOrZero Long targetRequestVersion,
        @Valid ConfirmedLocationRequest pickup,
        LocalTime pickupTime,
        @Size(max = 1000) @ParcelContacts String pickupContact,
        @Size(max = 2000) String pickupNote) {
}
