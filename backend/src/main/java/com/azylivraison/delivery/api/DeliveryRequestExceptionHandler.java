package com.azylivraison.delivery.api;

import java.util.Comparator;
import java.util.List;

import com.azylivraison.delivery.service.DailyCapacityExceededException;
import com.azylivraison.delivery.service.DeliveryDateClosedException;
import com.azylivraison.delivery.service.DeliveryRequestNotFoundException;
import com.azylivraison.delivery.service.InvalidDeliveryRequestFilterException;
import com.azylivraison.delivery.service.InvalidDeliveryRequestException;
import com.azylivraison.delivery.service.ExpressDeliveryForbiddenException;
import com.azylivraison.delivery.service.DeliveryPackageConflictException;
import com.azylivraison.dailyworkflow.service.DailyWorkflowConflictException;
import com.azylivraison.pricing.service.DestinationOutsidePricingZonesException;
import com.azylivraison.pricing.service.PricingConfigurationException;
import com.azylivraison.pricing.api.PublicPricingController;
import com.azylivraison.routing.service.RoutingNotFoundException;
import com.azylivraison.routing.service.RoutingUnavailableException;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice(assignableTypes = {
        ClientDeliveryRequestController.class,
        ClientDeliveryPricingController.class,
        AdminDeliveryRequestController.class,
        AdminExpressDeliveryController.class,
        ClientDeliveryPackageController.class,
        AdminDeliveryPackageController.class,
        ParcelCustodyController.class,
        PublicPricingController.class
})
public class DeliveryRequestExceptionHandler {

    @ExceptionHandler(DeliveryPackageConflictException.class)
    ResponseEntity<DeliveryApiErrorResponse> packageConflict(DeliveryPackageConflictException exception) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new DeliveryApiErrorResponse(
                "DELIVERY_PACKAGE_CONFLICT", exception.getMessage(), List.of()));
    }

    @ExceptionHandler(DailyWorkflowConflictException.class)
    ResponseEntity<DeliveryApiErrorResponse> closedClientConflict(DailyWorkflowConflictException exception) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new DeliveryApiErrorResponse(
                "DAILY_WORKFLOW_CONFLICT", exception.getMessage(), List.of()));
    }

    @ExceptionHandler(DailyCapacityExceededException.class)
    ResponseEntity<DailyCapacityErrorResponse> dailyCapacityExceeded(
            DailyCapacityExceededException exception) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new DailyCapacityErrorResponse(
                "DAILY_CAPACITY_EXCEEDED",
                exception.getMessage(),
                exception.requestedDate(),
                exception.limit(),
                exception.current(),
                exception.requested(),
                exception.projected(),
                exception.remaining(),
                exception.excess()));
    }

    @ExceptionHandler(DeliveryDateClosedException.class)
    ResponseEntity<DeliveryApiErrorResponse> deliveryDateClosed(DeliveryDateClosedException exception) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new DeliveryApiErrorResponse(
                "DELIVERY_DATE_CLOSED",
                exception.getMessage(),
                List.of()));
    }

    @ExceptionHandler(ExpressDeliveryForbiddenException.class)
    ResponseEntity<DeliveryApiErrorResponse> expressForbidden(ExpressDeliveryForbiddenException exception) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(new DeliveryApiErrorResponse(
                "EXPRESS_DELIVERY_FORBIDDEN", exception.getMessage(), List.of()));
    }

    @ExceptionHandler(DestinationOutsidePricingZonesException.class)
    ResponseEntity<DeliveryApiErrorResponse> destinationOutsideCoverage(
            DestinationOutsidePricingZonesException exception) {
        return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(new DeliveryApiErrorResponse(
                "DESTINATION_OUTSIDE_PRICING_ZONES",
                exception.getMessage(),
                List.of()));
    }

    @ExceptionHandler(PricingConfigurationException.class)
    ResponseEntity<DeliveryApiErrorResponse> invalidPricingRequest(PricingConfigurationException exception) {
        return ResponseEntity.badRequest().body(new DeliveryApiErrorResponse(
                "DELIVERY_PRICING_INVALID",
                exception.getMessage(),
                List.of()));
    }

    @ExceptionHandler(RoutingNotFoundException.class)
    ResponseEntity<DeliveryApiErrorResponse> pricingRouteNotFound(RoutingNotFoundException exception) {
        return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(new DeliveryApiErrorResponse(
                "ROUTE_NOT_FOUND",
                exception.getMessage(),
                List.of()));
    }

    @ExceptionHandler(RoutingUnavailableException.class)
    ResponseEntity<DeliveryApiErrorResponse> pricingRoutingUnavailable(RoutingUnavailableException exception) {
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(new DeliveryApiErrorResponse(
                "ROUTING_UNAVAILABLE",
                exception.getMessage(),
                List.of()));
    }

    @ExceptionHandler(DeliveryRequestNotFoundException.class)
    ResponseEntity<DeliveryApiErrorResponse> notFound(DeliveryRequestNotFoundException exception) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(new DeliveryApiErrorResponse(
                "DELIVERY_REQUEST_NOT_FOUND",
                "Cette demande de livraison est introuvable.",
                List.of()));
    }

    @ExceptionHandler(InvalidDeliveryRequestFilterException.class)
    ResponseEntity<DeliveryApiErrorResponse> invalidFilter(InvalidDeliveryRequestFilterException exception) {
        return ResponseEntity.badRequest().body(new DeliveryApiErrorResponse(
                "DELIVERY_REQUEST_FILTER_INVALID",
                exception.getMessage(),
                List.of()));
    }

    @ExceptionHandler(InvalidDeliveryRequestException.class)
    ResponseEntity<DeliveryApiErrorResponse> invalidDeliveryRequest(
            InvalidDeliveryRequestException exception) {
        return ResponseEntity.badRequest().body(new DeliveryApiErrorResponse(
                "DELIVERY_REQUEST_INVALID",
                exception.getMessage(),
                List.of()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<DeliveryApiErrorResponse> invalidRequest(MethodArgumentNotValidException exception) {
        List<DeliveryApiErrorResponse.FieldViolation> violations = exception.getBindingResult()
                .getFieldErrors()
                .stream()
                .map(error -> new DeliveryApiErrorResponse.FieldViolation(
                        error.getField(), error.getDefaultMessage()))
                .sorted(Comparator.comparing(DeliveryApiErrorResponse.FieldViolation::field))
                .toList();
        return ResponseEntity.badRequest().body(new DeliveryApiErrorResponse(
                "DELIVERY_REQUEST_INVALID",
                "La demande de livraison contient des informations invalides.",
                violations));
    }
}
