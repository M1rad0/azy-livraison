package com.azylivraison.delivery.api;

import com.azylivraison.delivery.service.ParcelCustodyService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/delivery-packages")
public class ParcelCustodyController {
    private final ParcelCustodyService custody;

    public ParcelCustodyController(ParcelCustodyService custody) {
        this.custody = custody;
    }

    public enum Action { COLLECT, CORRECT, UNDO }
    public record Item(@NotNull UUID packageId, @NotNull @PositiveOrZero Long version) {}
    public record Batch(@NotNull LocalDate date, @NotNull Action action, UUID courierId, Instant collectedAt,
                        @NotEmpty @Size(max = 500) List<@NotNull @Valid Item> items) {}

    @PostMapping("/collections")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void record(@Valid @RequestBody Batch batch, @AuthenticationPrincipal Jwt jwt) {
        custody.record(batch, UUID.fromString(jwt.getClaimAsString("accountId")));
    }

    @GetMapping("/{id}/timeline")
    public ParcelTimeline timeline(@PathVariable UUID id) {
        return custody.timeline(id);
    }

    public record ParcelTimeline(UUID id, long version, Instant collectedAt, UUID collectorId,
            String collector, UUID holderId, String holder, List<Entry> events) {}
    public record Entry(UUID packageId, String type, String fromStatus, String toStatus, Instant recordedAt,
            Instant occurredAt, String actor, String previousHolder, String holder) {}
}
