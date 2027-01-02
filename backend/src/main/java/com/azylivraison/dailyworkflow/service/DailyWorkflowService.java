package com.azylivraison.dailyworkflow.service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import com.azylivraison.dailyworkflow.domain.DailyOperationDetails;
import com.azylivraison.dailyworkflow.domain.DeliveryFeeMode;
import com.azylivraison.dailyworkflow.domain.OperationDay;
import com.azylivraison.dailyworkflow.domain.OperationDayStatus;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.CarryForwardIds;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.CourierSnapshot;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.DeliveryFeeRecord;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.PackageForUpdate;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.PostponedPackage;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.ReturnHistory;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.SellerReturn;
import com.azylivraison.dailyworkflow.repository.DailyWorkflowRepository.SettingsSnapshot;
import com.azylivraison.delivery.domain.ConfirmedLocation;
import com.azylivraison.delivery.domain.DeliveryPackageOutcome;
import com.azylivraison.delivery.domain.DeliveryPackageStatus;
import com.azylivraison.delivery.domain.DeliveryRequestKind;
import com.azylivraison.delivery.api.CreateDeliveryPackageRequest;
import com.azylivraison.delivery.domain.DeliveryTimeWindow;
import com.azylivraison.pricing.service.PricingConfigurationException;
import com.azylivraison.delivery.repository.ExpressDeliveryRepository;
import com.azylivraison.delivery.service.DailyCapacityExceededException;
import com.azylivraison.delivery.service.DeliveryDateClosedException;
import com.azylivraison.delivery.service.ExpressOutcomesFinalizedEvent;
import com.azylivraison.finance.service.FinancialSettlementService;
import com.azylivraison.finance.cash.CashLedgerService;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DailyWorkflowService {

    private final DailyWorkflowRepository repository;
    private final FinancialSettlementService financialSettlementService;
    private final ExpressDeliveryRepository expressDeliveries;
    private final ApplicationEventPublisher events;
    private final ClientClosureService clientClosures;
    private final CashLedgerService cashLedger;

    public DailyWorkflowService(
            DailyWorkflowRepository repository,
            FinancialSettlementService financialSettlementService,
            ExpressDeliveryRepository expressDeliveries,
            ApplicationEventPublisher events,
            ClientClosureService clientClosures,
            CashLedgerService cashLedger) {
        this.repository = repository;
        this.financialSettlementService = financialSettlementService;
        this.expressDeliveries = expressDeliveries;
        this.events = events;
        this.clientClosures = clientClosures;
        this.cashLedger = cashLedger;
    }

    @Transactional(readOnly = true)
    public DailyOperationDetails get(LocalDate serviceDate) {
        OperationDay day = repository.findDay(serviceDate).orElseGet(() -> OperationDay.open(serviceDate));
        return DailyOperationDetails.of(
                day,
                repository.findPackages(day));
    }

    @Transactional(readOnly = true)
    public List<PostponedPackage> postponed(String query) {
        return repository.findPostponedPackages(query);
    }

    @Transactional(readOnly = true)
    public List<SellerReturn> pendingReturns(String query) {
        return repository.findPendingReturns(query);
    }

    @Transactional(readOnly = true)
    public ReturnHistory returnHistory(String query, int page, int size) {
        if (page < 0) throw new DailyWorkflowInputException("Le numéro de page doit être positif ou nul.");
        if (size < 1 || size > 100) {
            throw new DailyWorkflowInputException("Une page doit contenir entre 1 et 100 éléments.");
        }
        if (query != null && query.trim().length() > 200) {
            throw new DailyWorkflowInputException("La recherche ne doit pas dépasser 200 caractères.");
        }
        return repository.findReturnHistory(query, page, size);
    }

    @Transactional
    public void cancelForClient(UUID packageId, long expectedVersion, UUID clientAccountId) {
        cancel(packageId, expectedVersion, clientAccountId, clientAccountId);
    }

    @Transactional
    public void cancelForAdministration(UUID packageId, long expectedVersion, UUID actorAccountId) {
        cancel(packageId, expectedVersion, null, actorAccountId);
    }

    @Transactional
    public DeliveryFeeRecord updateDeliveryFee(
            UUID packageId,
            DeliveryFeeMode mode,
            Long manualFeeAriary,
            String reason,
            long expectedVersion,
            UUID actorAccountId) {
        if (mode == null) {
            throw new DailyWorkflowInputException("Choisissez le tarif calculé ou un tarif manuel.");
        }
        PackageForUpdate deliveryPackage = requirePackage(packageId);
        requireVersion(expectedVersion, deliveryPackage.version(), "Le colis a été modifié entre-temps.");
        LocalDate operationDate = deliveryPackage.dispatchPlanId() == null
                ? deliveryPackage.requestedDate()
                : repository.serviceDate(deliveryPackage.dispatchPlanId());
        OperationDay day = repository.lockDay(operationDate)
                .orElseThrow(() -> new DailyWorkflowConflictException(
                        "Le compte rendu est disponible après la génération du plan."));
        requireOutcomeEditable(day, deliveryPackage.requestKind(),
                "Rouvrez la journée avant de corriger les frais de livraison.");
        clientClosures.assertClientOpen(operationDate, deliveryPackage.ownerAccountId());
        Long finalFee;
        String normalizedReason = normalizeNullable(reason);
        if (mode == DeliveryFeeMode.CALCULATED) {
            if (deliveryPackage.deliveryFeeAriary() == null) {
                throw new DailyWorkflowInputException(
                        "Aucun tarif calculé n'est disponible pour ce colis. Indiquez un tarif manuel.");
            }
            finalFee = deliveryPackage.deliveryFeeAriary();
        } else {
            if (manualFeeAriary == null || manualFeeAriary < 0) {
                throw new DailyWorkflowInputException("Indiquez un tarif manuel valide en ariary.");
            }
            if (normalizedReason == null) {
                throw new DailyWorkflowInputException("Expliquez pourquoi le tarif annoncé doit être corrigé.");
            }
            finalFee = manualFeeAriary;
        }
        return repository.updateDeliveryFee(
                deliveryPackage, mode, finalFee, normalizedReason, actorAccountId, Instant.now());
    }

    @Transactional
    public DailyOperationDetails recordOutcome(
            LocalDate serviceDate,
            UUID packageId,
            DeliveryPackageOutcome outcome,
            Long actualCollectedAriary,
            UUID actualCourierId,
            String note,
            long expectedVersion,
            UUID actorAccountId) {
        if (outcome == null) {
            throw new DailyWorkflowInputException(
                    "Choisissez Livré, Reporté ou À retourner pour le compte rendu.");
        }
        OperationDay day = repository.lockDay(serviceDate)
                .orElseThrow(() -> new DailyWorkflowNotFoundException("Cette journée est introuvable."));
        PackageForUpdate deliveryPackage = requirePackage(packageId);
        requirePackageInDay(day, deliveryPackage);
        requireOutcomeEditable(day, deliveryPackage.requestKind(),
                "Rouvrez la journée avant de corriger le compte rendu.");
        clientClosures.assertClientOpen(serviceDate, deliveryPackage.ownerAccountId());
        requireVersion(expectedVersion, deliveryPackage.version(), "Le colis a été modifié entre-temps.");
        if (deliveryPackage.technicalStatus() != DeliveryPackageStatus.DISPATCHED) {
            throw new DailyWorkflowConflictException("Ce colis ne fait pas partie du plan dispatché.");
        }
        if (deliveryPackage.returnCompleted()
                && (deliveryPackage.followUpOutcome() != null || outcome != deliveryPackage.finalOutcome())) {
            throw new DailyWorkflowConflictException("Ce colis a déjà été remis au vendeur. Son état ne peut plus changer.");
        }
        if ((outcome != DeliveryPackageOutcome.POSTPONED || deliveryPackage.followUpOutcome() != null)
                && repository.hasCarriedForwardSuccessor(packageId)) {
            throw new DailyWorkflowConflictException(
                    "Ce report a déjà créé un colis reprogrammé. Son état ne peut plus être remplacé.");
        }
        Long recovered = switch (outcome) {
            case DELIVERED -> actualCollectedAriary == null
                    ? deliveryPackage.amountToCollectAriary()
                    : actualCollectedAriary;
            case RETURN_TO_SENDER -> actualCollectedAriary == null ? 0L : actualCollectedAriary;
            case POSTPONED -> null;
            case CANCELLED, OMITTED -> null;
        };
        if ((outcome == DeliveryPackageOutcome.DELIVERED
                || outcome == DeliveryPackageOutcome.RETURN_TO_SENDER)
                && deliveryPackage.finalDeliveryFeeAriary() == null) {
            throw new DailyWorkflowConflictException(
                    "Le tarif de livraison de ce colis est absent. Corrigez-le avant la clôture.");
        }
        boolean actualCourierRequired = outcome == DeliveryPackageOutcome.DELIVERED
                || outcome == DeliveryPackageOutcome.RETURN_TO_SENDER;
        if (actualCourierRequired && actualCourierId == null) {
            throw new DailyWorkflowInputException(
                    "Indiquez le livreur réellement intervenu pour ce colis.");
        }
        if (!actualCourierRequired && actualCourierId != null) {
            throw new DailyWorkflowInputException(
                    "Un colis reporté ne doit pas avoir de livreur réel pour cette journée.");
        }
        CourierSnapshot actualCourier = null;
        if (actualCourierId != null) {
            if (actualCourierId.equals(deliveryPackage.actualCourierId())) {
                actualCourier = new CourierSnapshot(
                        deliveryPackage.actualCourierId(),
                        deliveryPackage.actualCourierName(),
                        deliveryPackage.actualCourierContact(),
                        deliveryPackage.actualCourierVehicleType());
            } else {
                actualCourier = repository.findCourierSnapshot(actualCourierId)
                        .orElseThrow(() -> new DailyWorkflowInputException(
                                "Le livreur réellement intervenu est introuvable."));
            }
        }
        repository.updateOutcome(
                deliveryPackage,
                outcome,
                recovered,
                actualCourier,
                normalizeNullable(note),
                actorAccountId,
                Instant.now());
        // The money follows the actual collector, never the dispatch assignment.
        // Recording/correcting a result and its ledger delta commit together.
        cashLedger.syncCollection(packageId, actualCourierId, recovered == null ? 0 : recovered, actorAccountId);
        if (deliveryPackage.requestKind() == DeliveryRequestKind.EXPRESS) {
            expressDeliveries.completeIfFinal(deliveryPackage.deliveryRequestId());
            events.publishEvent(new ExpressOutcomesFinalizedEvent(deliveryPackage.deliveryRequestId()));
        }
        return currentDetails(serviceDate);
    }

    @Transactional
    public void changeFollowUp(LocalDate serviceDate, UUID packageId, DeliveryPackageOutcome target,
            UUID holderCourierId, long expectedVersion, boolean expectedClosed, UUID actorAccountId) {
        if (target != DeliveryPackageOutcome.RETURN_TO_SENDER && target != DeliveryPackageOutcome.POSTPONED) {
            throw new DailyWorkflowInputException("Choisissez Reporté ou À retourner.");
        }
        OperationDay day = repository.lockDay(serviceDate)
                .orElseThrow(() -> new DailyWorkflowNotFoundException("Cette journée est introuvable."));
        PackageForUpdate source = requirePackage(packageId);
        requirePackageInDay(day, source);
        requireVersion(expectedVersion, source.version(), "Le colis a été modifié entre-temps. Actualisez la liste.");
        DeliveryPackageOutcome current = source.effectiveFollowUp();
        if (source.technicalStatus() != DeliveryPackageStatus.DISPATCHED
                || (current != DeliveryPackageOutcome.RETURN_TO_SENDER && current != DeliveryPackageOutcome.POSTPONED)
                || current == target) {
            throw new DailyWorkflowConflictException("Ce colis ne peut pas changer de suite dans son état actuel.");
        }
        if (source.returnCompleted() || repository.hasCarriedForwardSuccessor(packageId)) {
            throw new DailyWorkflowConflictException("Ce colis a déjà été remis au vendeur ou reprogrammé.");
        }
        // The confirmation dialog must describe the financial effect that is actually applied.
        boolean closed = clientClosures.isClientClosed(serviceDate, source.ownerAccountId());
        if (expectedClosed != closed) {
            throw new DailyWorkflowConflictException("La clôture a changé entre-temps. Actualisez la liste avant de confirmer.");
        }
        if ((target == DeliveryPackageOutcome.RETURN_TO_SENDER) != (holderCourierId != null)) {
            throw new DailyWorkflowInputException("Indiquez le détenteur du colis uniquement pour le passage en retour.");
        }
        if (!closed) {
            if (target != DeliveryPackageOutcome.POSTPONED) {
                throw new DailyWorkflowConflictException("Modifiez ce colis dans le compte rendu avant clôture.");
            }
            recordOutcome(serviceDate, packageId, target, null, null, source.outcomeNote(),
                    expectedVersion, actorAccountId);
            return;
        }
        CourierSnapshot holder = holderCourierId == null ? null : repository.findCourierSnapshot(holderCourierId)
                .orElseThrow(() -> new DailyWorkflowInputException("Le livreur qui détient le colis est introuvable."));
        repository.changeFollowUp(source, target, holder, actorAccountId, Instant.now());
    }

    @Transactional
    public DailyOperationDetails markReturnCompleted(
            LocalDate serviceDate,
            UUID packageId,
            long expectedVersion,
            UUID actorAccountId) {
        OperationDay day = repository.lockDay(serviceDate)
                .orElseThrow(() -> new DailyWorkflowNotFoundException("Cette journée est introuvable."));
        PackageForUpdate deliveryPackage = requirePackage(packageId);
        requirePackageInDay(day, deliveryPackage);
        boolean expressOpen = deliveryPackage.requestKind() == DeliveryRequestKind.EXPRESS
                && day.status() == OperationDayStatus.OPEN;
        if (!expressOpen
                && day.status() != OperationDayStatus.DISPATCHED
                && day.status() != OperationDayStatus.CLOSED) {
            throw new DailyWorkflowConflictException(
                    "Le retour ne peut être confirmé qu'après le dispatch.");
        }
        requireVersion(expectedVersion, deliveryPackage.version(), "Le colis a été modifié entre-temps.");
        if (deliveryPackage.effectiveFollowUp() != DeliveryPackageOutcome.RETURN_TO_SENDER
                || repository.hasCarriedForwardSuccessor(packageId)) {
            throw new DailyWorkflowConflictException("Ce colis n'est pas marqué À retourner.");
        }
        if (deliveryPackage.returnCompleted()) {
            throw new DailyWorkflowConflictException("Le retour de ce colis a déjà été confirmé.");
        }
        repository.markReturnCompleted(deliveryPackage, actorAccountId, Instant.now());
        return currentDetails(serviceDate);
    }

    @Transactional
    public CarryForwardIds carryForward(
            LocalDate serviceDate,
            UUID packageId,
            LocalDate requestedTargetDate,
            ConfirmedLocation newPickup,
            long expectedVersion,
            UUID actorAccountId,
            CreateDeliveryPackageRequest packageDetails,
            UUID heldByCourierId) {
        repository.lockAdmissionGate();
        OperationDay sourceDay = repository.lockDay(serviceDate)
                .orElseThrow(() -> new DailyWorkflowNotFoundException("Cette journée est introuvable."));
        PackageForUpdate source = requirePackage(packageId);
        requirePackageInDay(sourceDay, source);
        requireVersion(expectedVersion, source.version(), "Le colis a été modifié entre-temps.");
        if (source.effectiveFollowUp() != DeliveryPackageOutcome.POSTPONED || source.returnCompleted()) {
            throw new DailyWorkflowConflictException("Seul un colis reporté peut être reprogrammé.");
        }
        if (repository.hasCarriedForwardSuccessor(packageId)) {
            throw new DailyWorkflowConflictException("Ce colis a déjà été reprogrammé.");
        }
        if (!clientClosures.isClientClosed(serviceDate, source.ownerAccountId())) {
            throw new DailyWorkflowConflictException(
                    "Clôturez d'abord ce client ou sa journée avant de reprogrammer ce colis.");
        }
        if (newPickup == null && heldByCourierId == null) {
            throw new DailyWorkflowInputException("Confirmez un point de récupération ou indiquez le livreur qui détient le colis.");
        }
        if (heldByCourierId != null && repository.findCourierSnapshot(heldByCourierId).isEmpty()) {
            throw new DailyWorkflowInputException("Le livreur qui détient le colis est introuvable.");
        }
        if (newPickup == null) newPickup = repository.pickupForRequest(source.deliveryRequestId());
        if (packageDetails != null) {
            try {
                DeliveryTimeWindow.normalize(packageDetails.desiredDeliveryTime(),
                        packageDetails.desiredDeliveryEndTime(), packageDetails.deliveryTimePreference());
            } catch (PricingConfigurationException exception) {
                throw new DailyWorkflowInputException(exception.getMessage());
            }
        }
        LocalDate targetDate = requestedTargetDate == null ? serviceDate.plusDays(1) : requestedTargetDate;
        if (!targetDate.isAfter(serviceDate)
                || targetDate.isBefore(LocalDate.now(ZoneId.of("Indian/Antananarivo")))) {
            throw new DailyWorkflowInputException(
                    "Choisissez une date après la journée d'origine et à partir d'aujourd'hui.");
        }
        clientClosures.assertClientOpenForMutation(targetDate, source.ownerAccountId());
        if (repository.isAdmissionsClosed(targetDate) || repository.isCollectionClosed(targetDate)) {
            throw new DeliveryDateClosedException(targetDate);
        }
        SettingsSnapshot settings = repository.settings();
        int current = repository.countAllocatedPackages(targetDate);
        int projected = Math.addExact(current, 1);
        if (projected > settings.dailyPackageLimit()) {
            throw new DailyCapacityExceededException(
                    targetDate, settings.dailyPackageLimit(), current, 1, projected);
        }
        Instant now = Instant.now();
        CarryForwardIds created = repository.insertCarryForward(
                source, newPickup, targetDate, settings, current, actorAccountId, now);
        repository.customizeCarryForward(created, packageDetails, heldByCourierId, settings, actorAccountId, now);
        return created;
    }

    @Transactional
    public DailyOperationDetails close(LocalDate serviceDate, long expectedVersion, UUID actorAccountId) {
        OperationDay day = repository.lockDay(serviceDate)
                .orElseThrow(() -> new DailyWorkflowNotFoundException("Aucun plan n'existe pour cette date."));
        requireVersion(expectedVersion, day.version(), "La journée a été modifiée entre-temps.");
        boolean normalDispatchedDay = day.status() == OperationDayStatus.DISPATCHED
                && day.dispatchPlanId() != null;
        boolean expressOnlyOpenDay = day.status() == OperationDayStatus.OPEN
                && day.dispatchPlanId() == null;
        if (!normalDispatchedDay && !expressOnlyOpenDay) {
            throw new DailyWorkflowConflictException(
                    "La journée doit être dispatchée avant de pouvoir être clôturée.");
        }
        if (expressOnlyOpenDay) {
            int undispatchedNormal = repository.undispatchedNormalPackageCount(serviceDate);
            if (undispatchedNormal > 0) {
                throw new DailyWorkflowConflictException(
                        "Générez le plan normal avant la clôture : " + undispatchedNormal
                                + " colis " + (undispatchedNormal > 1 ? "sont" : "est")
                                + " encore en attente.");
            }
        }
        int pendingExpress = repository.pendingExpressRequestCount(serviceDate);
        if (pendingExpress > 0) {
            throw new DailyWorkflowConflictException(
                    "Confirmez ou annulez les " + pendingExpress
                            + " demande" + (pendingExpress > 1 ? "s expresses" : " express")
                            + " encore en attente avant la clôture.");
        }
        int incomplete = repository.incompleteDayPackageCount(serviceDate);
        if (incomplete > 0) {
            throw new DailyWorkflowConflictException(
                    "Attribuez un état final aux " + incomplete
                            + " colis restant" + (incomplete > 1 ? "s" : "") + " avant la clôture.");
        }
        int missingActualCouriers = repository.missingActualCourierDayPackageCount(serviceDate);
        if (missingActualCouriers > 0) {
            throw new DailyWorkflowConflictException(
                    "Indiquez le livreur réellement intervenu pour " + missingActualCouriers
                            + " colis facturé" + (missingActualCouriers > 1 ? "s" : "")
                            + " avant la clôture.");
        }
        clientClosures.assertAllClientsClosed(serviceDate);
        repository.close(day, actorAccountId, Instant.now());
        financialSettlementService.materializeClientSettlements(serviceDate);
        return currentDetails(serviceDate);
    }

    @Transactional
    public DailyOperationDetails reopen(
            LocalDate serviceDate,
            long expectedVersion,
            String reason,
            UUID actorAccountId) {
        OperationDay day = repository.lockDay(serviceDate)
                .orElseThrow(() -> new DailyWorkflowNotFoundException("Cette journée est introuvable."));
        requireVersion(expectedVersion, day.version(), "La journée a été modifiée entre-temps.");
        if (day.status() != OperationDayStatus.CLOSED) {
            throw new DailyWorkflowConflictException("Seule une journée clôturée peut être rouverte.");
        }
        String normalizedReason = normalizeNullable(reason);
        if (normalizedReason == null) {
            throw new DailyWorkflowInputException("Indiquez la raison de la réouverture.");
        }
        financialSettlementService.assertDayCanReopen(serviceDate);
        repository.reopen(day, actorAccountId, normalizedReason, Instant.now());
        clientClosures.reopenAllForDay(serviceDate, actorAccountId, normalizedReason);
        return currentDetails(serviceDate);
    }

    private void cancel(
            UUID packageId,
            long expectedVersion,
            UUID requiredOwnerAccountId,
            UUID actorAccountId) {
        repository.lockAdmissionGate();
        PackageForUpdate deliveryPackage = requirePackage(packageId);
        if (requiredOwnerAccountId != null
                && !requiredOwnerAccountId.equals(deliveryPackage.ownerAccountId())) {
            throw new DailyWorkflowNotFoundException("Ce colis est introuvable.");
        }
        requireVersion(expectedVersion, deliveryPackage.version(), "Le colis a été modifié entre-temps.");
        if (requiredOwnerAccountId != null && repository.isCollectionClosed(deliveryPackage.requestedDate())
                && deliveryPackage.requestKind() == DeliveryRequestKind.NORMAL) {
            throw new DailyWorkflowConflictException("Les récupérations de cette journée sont terminées.");
        }
        if (requiredOwnerAccountId != null && repository.hasRecordedPickup(packageId)) {
            throw new DailyWorkflowConflictException("Ce colis a déjà été récupéré.");
        }
        if (deliveryPackage.technicalStatus() != DeliveryPackageStatus.PENDING
                || deliveryPackage.finalOutcome() != null) {
            throw new DailyWorkflowConflictException("Seul un colis encore en attente peut être annulé.");
        }
        if (repository.isAdmissionsClosed(deliveryPackage.requestedDate())) {
            throw new DailyWorkflowConflictException(
                    "Le plan de cette date est déjà en préparation ou enregistré.");
        }
        repository.cancelPackage(deliveryPackage, actorAccountId, Instant.now());
    }

    private void requireOutcomeEditable(
            OperationDay day,
            DeliveryRequestKind requestKind,
            String closedMessage) {
        if (day.status() == OperationDayStatus.CLOSED) {
            throw new DailyWorkflowConflictException(closedMessage);
        }
        boolean expressOpen = requestKind == DeliveryRequestKind.EXPRESS
                && day.status() == OperationDayStatus.OPEN;
        if (!expressOpen && day.status() != OperationDayStatus.DISPATCHED) {
            throw new DailyWorkflowConflictException(
                    "Le compte rendu est disponible après la génération du plan.");
        }
    }

    private PackageForUpdate requirePackage(UUID packageId) {
        return repository.lockPackage(packageId)
                .orElseThrow(() -> new DailyWorkflowNotFoundException("Ce colis est introuvable."));
    }

    private void requirePackageInDay(OperationDay day, PackageForUpdate deliveryPackage) {
        if (deliveryPackage.requestKind() == DeliveryRequestKind.EXPRESS
                && day.serviceDate().equals(deliveryPackage.requestedDate())) {
            return;
        }
        if (day.dispatchPlanId() == null
                || deliveryPackage.dispatchPlanId() == null
                || !day.serviceDate().equals(repository.serviceDate(deliveryPackage.dispatchPlanId()))) {
            throw new DailyWorkflowNotFoundException("Ce colis n'appartient pas au plan de cette journée.");
        }
    }

    private void requireVersion(long expected, long actual, String message) {
        if (expected != actual) throw new DailyWorkflowConflictException(message);
    }

    private DailyOperationDetails currentDetails(LocalDate date) {
        OperationDay day = repository.findDay(date).orElseThrow();
        return DailyOperationDetails.of(day, repository.findPackages(day));
    }

    private String normalizeNullable(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
