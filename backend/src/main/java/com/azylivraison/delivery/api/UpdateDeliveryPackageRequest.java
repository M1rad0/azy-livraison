package com.azylivraison.delivery.api;

import java.math.BigDecimal;
import java.time.LocalTime;
import com.azylivraison.delivery.domain.DeliveryTimePreference;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public record UpdateDeliveryPackageRequest(
        @NotNull @PositiveOrZero Long expectedVersion,
        @NotBlank @Size(max = 200) String recipientName,
        @NotNull Boolean faritra,
        @NotNull @Valid ConfirmedLocationRequest destination,
        @NotBlank @Size(max = 1000) @ParcelContacts String contact,
        @NotNull @PositiveOrZero Long amountToCollectAriary,
        @NotNull Boolean mobileMoneyPaid,
        LocalTime desiredDeliveryTime,
        @DecimalMin(value = "0", inclusive = false) @DecimalMax("9999999.999") BigDecimal weightKg,
        LocalTime desiredDeliveryEndTime,
        DeliveryTimePreference deliveryTimePreference,
        @Valid ConfirmedLocationRequest pickup,
        Boolean collectDeliveryFeeFromSeller,
        @PositiveOrZero Long manualDeliveryFeeAriary,
        @Size(max = 1000) String manualDeliveryFeeReason,
        @Size(max = 2000) String deliveryComment,
        Boolean clearManualDeliveryFee,
        @Size(max = 1000) String packageContent) {

    public UpdateDeliveryPackageRequest(Long expectedVersion, String recipientName, Boolean faritra,
            ConfirmedLocationRequest destination, String contact, Long amountToCollectAriary,
            Boolean mobileMoneyPaid, LocalTime desiredDeliveryTime, BigDecimal weightKg,
            LocalTime desiredDeliveryEndTime, DeliveryTimePreference deliveryTimePreference,
            ConfirmedLocationRequest pickup, Boolean collectDeliveryFeeFromSeller) {
        this(expectedVersion, recipientName, faritra, destination, contact, amountToCollectAriary,
                mobileMoneyPaid, desiredDeliveryTime, weightKg, desiredDeliveryEndTime,
                deliveryTimePreference, pickup, collectDeliveryFeeFromSeller, null, null, null, null, null);
    }

    public UpdateDeliveryPackageRequest(Long expectedVersion, String recipientName, Boolean faritra,
            ConfirmedLocationRequest destination, String contact, Long amountToCollectAriary,
            Boolean mobileMoneyPaid, LocalTime desiredDeliveryTime, BigDecimal weightKg,
            LocalTime desiredDeliveryEndTime, DeliveryTimePreference deliveryTimePreference,
            ConfirmedLocationRequest pickup) {
        this(expectedVersion, recipientName, faritra, destination, contact, amountToCollectAriary,
                mobileMoneyPaid, desiredDeliveryTime, weightKg, desiredDeliveryEndTime,
                deliveryTimePreference, pickup, null);
    }

    public CreateDeliveryPackageRequest packageInput() {
        return new CreateDeliveryPackageRequest(recipientName, faritra, destination, contact,
                amountToCollectAriary, mobileMoneyPaid, desiredDeliveryTime, weightKg,
                desiredDeliveryEndTime, deliveryTimePreference, collectDeliveryFeeFromSeller,
                manualDeliveryFeeAriary, manualDeliveryFeeReason, deliveryComment, clearManualDeliveryFee, packageContent);
    }
}
