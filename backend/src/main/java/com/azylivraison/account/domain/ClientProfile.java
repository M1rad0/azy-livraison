package com.azylivraison.account.domain;

import java.util.List;
import java.util.UUID;

public record ClientProfile(
        UUID accountId,
        DefaultPickupLocation defaultPickup,
        boolean expressDeliveryEnabled,
        List<ClientContactNumber> contactNumbers,
        List<ClientPayoutDestination> payoutDestinations,
        long version, String facebookName, String facebookUrl) {

    public ClientProfile(UUID accountId, DefaultPickupLocation defaultPickup, boolean expressDeliveryEnabled,
            List<ClientContactNumber> contacts, List<ClientPayoutDestination> payouts, long version) {
        this(accountId, defaultPickup, expressDeliveryEnabled, contacts, payouts, version, null, null);
    }

    public ClientProfile {
        contactNumbers = List.copyOf(contactNumbers);
        payoutDestinations = List.copyOf(payoutDestinations);
    }
}
