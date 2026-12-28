package com.azylivraison.account.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateClientProfileRequest(
        @NotBlank @Size(max = 150) String displayName,
        @NotBlank @Size(max = 50) String phone,
        @Valid DefaultPickupRequest defaultPickup,
        @Size(max = 150) String facebookName,
        @Size(max = 1000) @jakarta.validation.constraints.Pattern(
                regexp = "(?i)^(?:https://(?:www\\.|m\\.|web\\.)?facebook\\.com/[^\\s]+)?$",
                message = "Indiquez un lien de page https://www.facebook.com/…") String facebookUrl) {
}
