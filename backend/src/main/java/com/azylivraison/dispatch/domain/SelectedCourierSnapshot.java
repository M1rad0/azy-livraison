package com.azylivraison.dispatch.domain;

import java.util.UUID;

import com.azylivraison.administration.domain.CourierWorkType;
import com.azylivraison.planning.domain.Courier;

public record SelectedCourierSnapshot(
        UUID profileId,
        String contact,
        Courier courier,
        CourierWorkType workType) {
    public SelectedCourierSnapshot(UUID profileId, String contact, Courier courier) {
        this(profileId, contact, courier, CourierWorkType.SALARIED);
    }
}
