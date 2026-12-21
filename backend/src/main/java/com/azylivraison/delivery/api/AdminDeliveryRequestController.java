package com.azylivraison.delivery.api;

import java.net.URI;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import com.azylivraison.delivery.domain.DeliveryRequestStatus;
import com.azylivraison.delivery.service.DeliveryRequestService;
import com.azylivraison.pricing.service.AdvancedPricingService;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/admin")
public class AdminDeliveryRequestController {

    @GetMapping("/delivery-requests/{id}/move-targets")
    public List<DeliveryRequestResponse> moveTargets(@PathVariable UUID id) {
        return service.moveTargets(id, null);
    }

    @PostMapping("/delivery-requests/{id}/packages")
    public DeliveryRequestResponse addPackage(@PathVariable UUID id,
            @Valid @RequestBody AddDeliveryPackageRequest request, @AuthenticationPrincipal Jwt jwt) {
        UUID actor = UUID.fromString(jwt.getClaimAsString("accountId"));
        return service.addPackage(id, null, actor, request);
    }

    @GetMapping("/delivery-requests/{id}")
    public DeliveryRequestResponse get(@PathVariable UUID id) {
        return service.findForAdministration(id);
    }

    private final DeliveryRequestService service;
    private final AdvancedPricingService pricingService;
    private final com.azylivraison.delivery.service.PickupDetailsService pickupDetails;

    public AdminDeliveryRequestController(DeliveryRequestService service,
            AdvancedPricingService pricingService,
            com.azylivraison.delivery.service.PickupDetailsService pickupDetails) {
        this.service = service;
        this.pricingService = pricingService;
        this.pickupDetails = pickupDetails;
    }

    @org.springframework.web.bind.annotation.PutMapping("/delivery-requests/{id}/pickup-details")
    public DeliveryRequestResponse updatePickupDetails(@PathVariable UUID id,
            @Valid @RequestBody UpdatePickupDetailsRequest input, @AuthenticationPrincipal Jwt jwt) {
        return pickupDetails.update(id, input, UUID.fromString(jwt.getClaimAsString("accountId")));
    }

    @GetMapping("/delivery-requests")
    public List<DeliveryRequestResponse> list(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) DeliveryRequestStatus status,
            @RequestParam(required = false) String client,
            @RequestParam(defaultValue = "false") boolean pendingOnly) {
        return service.findForAdministration(date, from, to, status, client, pendingOnly);
    }

    @GetMapping("/queue")
    public AdminQueueResponse queue(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.queue(date);
    }

    @PostMapping("/clients/{clientAccountId}/delivery-requests")
    public ResponseEntity<DeliveryRequestResponse> createForClient(
            @PathVariable UUID clientAccountId,
            @Valid @RequestBody CreateDeliveryRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        DeliveryRequestResponse created = service.createForAdministration(clientAccountId,
                UUID.fromString(jwt.getClaimAsString("accountId")), request);
        return ResponseEntity.created(URI.create("/api/admin/delivery-requests/" + created.id())).body(created);
    }

    @PostMapping("/clients/{clientAccountId}/delivery-pricing/quote")
    public AdvancedPricingQuoteResponse quoteForClient(
            @PathVariable UUID clientAccountId,
            @Valid @RequestBody DeliveryPricingQuoteRequest request) {
        ConfirmedLocationRequest destination = request.destination();
        return AdvancedPricingQuoteResponse.from(pricingService.quote(
                clientAccountId, request.requestKind(), destination.latitude(), destination.longitude(),
                request.weightKg(), request.desiredDeliveryTime(), request.desiredDeliveryEndTime(),
                request.deliveryTimePreference(), destination.label(), destination.query()));
    }
}
