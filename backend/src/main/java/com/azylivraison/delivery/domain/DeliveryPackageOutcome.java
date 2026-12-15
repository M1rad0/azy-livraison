package com.azylivraison.delivery.domain;

public enum DeliveryPackageOutcome {
    DELIVERED,
    CANCELLED,
    POSTPONED,
    RETURN_TO_SENDER,
    OMITTED;

    /** A final cancellation, either visible in reports or deliberately omitted. */
    public boolean cancellationLike() {
        return this == CANCELLED || this == OMITTED;
    }
}
