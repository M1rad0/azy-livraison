package com.azylivraison.delivery.service;

import java.time.LocalDate;

public class DeliveryDateClosedException extends RuntimeException {

    private final LocalDate requestedDate;

    public DeliveryDateClosedException(LocalDate requestedDate) {
        super("Les demandes du " + requestedDate + " sont fermées. Choisissez une autre date.");
        this.requestedDate = requestedDate;
    }

    public LocalDate requestedDate() {
        return requestedDate;
    }
}
