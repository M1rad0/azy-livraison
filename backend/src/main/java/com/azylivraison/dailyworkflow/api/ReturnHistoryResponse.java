package com.azylivraison.dailyworkflow.api;

import java.util.List;

import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.ReturnHistory;

public record ReturnHistoryResponse(
        List<SellerReturnResponse> items, long totalElements, int page, int size, long totalPages) {

    static ReturnHistoryResponse from(ReturnHistory history, int page, int size) {
        return new ReturnHistoryResponse(
                history.items().stream().map(SellerReturnResponse::from).toList(),
                history.totalElements(), page, size, Math.ceilDiv(history.totalElements(), size));
    }
}
