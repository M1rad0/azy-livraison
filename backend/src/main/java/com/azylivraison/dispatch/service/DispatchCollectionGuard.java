package com.azylivraison.dispatch.service;

import com.azylivraison.delivery.repository.CollectionPeriodRepository;
import com.azylivraison.dispatch.repository.DispatchSourceRepository;
import java.time.LocalDate;
import org.springframework.stereotype.Component;

@Component
public class DispatchCollectionGuard {
    private final CollectionPeriodRepository periods;
    private final DispatchSourceRepository source;

    public DispatchCollectionGuard(CollectionPeriodRepository periods, DispatchSourceRepository source) {
        this.periods = periods;
        this.source = source;
    }

    /** Called under the admission lock, after checking for an idempotent replay. */
    public void requireReady(LocalDate date) {
        if (!periods.current(date).closed()) {
            throw new DispatchConflictException("Terminez les récupérations de cette journée avant le dispatch.");
        }
        if (source.hasUnresolvedCollections(date)) {
            throw new DispatchConflictException("Traitez les colis non récupérés dans Récupérations avant le dispatch.");
        }
    }
}
