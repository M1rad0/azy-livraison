package com.azylivraison.dailyworkflow.api;

import java.time.LocalDate;

import com.azylivraison.dailyworkflow.api.DailyOperationResponse.DailyPackageResponse;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.PendingReturn;
import com.fasterxml.jackson.annotation.JsonProperty;

public record PendingReturnResponse(
        LocalDate serviceDate, @JsonProperty("package") DailyPackageResponse deliveryPackage) {

    static PendingReturnResponse from(PendingReturn item) {
        return new PendingReturnResponse(item.serviceDate(), DailyPackageResponse.from(item.deliveryPackage()));
    }
}
