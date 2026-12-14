package com.azylivraison.dispatch.api;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.azylivraison.administration.domain.CourierWorkType;
import com.azylivraison.dispatch.domain.DeliveryAutomationMode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Additive editor options must not change the legacy optimizer's API. */
public record CreateManualDispatchRequest(
        @NotNull(message = "Choisissez la date du dispatch.") LocalDate serviceDate,
        @NotEmpty(message = "Sélectionnez au moins un livreur.")
        @Size(max = 98, message = "La sélection contient trop de livreurs pour un seul dispatch.")
        List<@NotNull UUID> courierIds,
        @Valid DispatchLocationRequest hubOverride,
        @Size(max = 98) Map<@NotNull UUID, @NotNull CourierWorkType> courierWorkTypes,
        DeliveryAutomationMode deliveryAutomationMode) {
}
