package com.azylivraison.dailyworkflow.api;

import java.time.LocalDate;

import com.azylivraison.dailyworkflow.api.DailyOperationResponse.DailyPackageResponse;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.SellerReturn;
import com.fasterxml.jackson.annotation.JsonProperty;

public record SellerReturnResponse(
        LocalDate serviceDate, @JsonProperty("package") DailyPackageResponse deliveryPackage, boolean reportClosed) {

    static SellerReturnResponse from(SellerReturn item) {
        return new SellerReturnResponse(item.serviceDate(), DailyPackageResponse.from(item.deliveryPackage()), item.reportClosed());
    }
}
