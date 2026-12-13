package com.azylivraison.delivery.api;

import java.time.LocalTime;
import jakarta.validation.constraints.*;

public record UpdatePickupDetailsRequest(
        @NotNull @PositiveOrZero Long expectedVersion,
        LocalTime pickupTime,
        @Size(max = 100) String pickupContact,
        @Size(max = 2000) String pickupNote) { }
