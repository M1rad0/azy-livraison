package com.azylivraison.delivery.service;

import java.time.Instant;
import java.util.UUID;
import com.azylivraison.delivery.api.*;
import com.azylivraison.delivery.repository.DeliveryRequestRepository;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository;
import com.azylivraison.dailyworkflow.service.ClientClosureService;
import com.azylivraison.dailyworkflow.domain.OperationDayStatus;
import com.azylivraison.dispatch.service.ManualDispatchService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PickupDetailsService {
    private final DeliveryRequestRepository requests;
    private final DailyWorkflowRepository days;
    private final ClientClosureService closures;
    private final ManualDispatchService manualDispatch;

    public PickupDetailsService(DeliveryRequestRepository requests, DailyWorkflowRepository days,
            ClientClosureService closures, ManualDispatchService manualDispatch) {
        this.requests = requests; this.days = days; this.closures = closures; this.manualDispatch = manualDispatch;
    }

    @Transactional
    public DeliveryRequestResponse update(UUID id, UpdatePickupDetailsRequest input, UUID actor) {
        requests.lockOperationalSettings();
        var source = requests.findById(id).orElseThrow(() -> new DeliveryRequestNotFoundException(id));
        days.lockDay(source.requestedDate()).ifPresent(day -> {
            if (day.status() == OperationDayStatus.CLOSED || day.status() == OperationDayStatus.DISPATCHING)
                throw new DeliveryPackageConflictException("Rouvrez la journée avant de modifier la récupération.");
        });
        closures.assertClientOpenForMutation(source.requestedDate(), source.ownerAccountId());
        requests.updatePickupDetails(id, input.expectedVersion(), input.pickupTime(), input.pickupContact(),
                input.pickupNote(), actor, Instant.now());
        // Existing drafts must be rebuilt against the new pickup instructions.
        manualDispatch.synchronizePendingPackages(source.requestedDate(), actor);
        return DeliveryRequestResponse.from(requests.findById(id).orElseThrow());
    }
}
