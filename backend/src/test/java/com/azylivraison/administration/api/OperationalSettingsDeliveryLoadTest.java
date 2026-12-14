package com.azylivraison.administration.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.util.UUID;

import com.azylivraison.administration.repository.OperationalSettingsRepository;
import com.azylivraison.administration.service.AdministrationConflictException;
import com.azylivraison.administration.service.OperationalSettingsService;
import com.azylivraison.planning.domain.RoutingPreset;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.validation.Validation;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

/** Isolated settings persistence: never reads or writes the application's database. */
class OperationalSettingsDeliveryLoadTest {
    HikariDataSource database;
    JdbcTemplate jdbc;
    OperationalSettingsController controller;

    @BeforeEach void setup() {
        database = new HikariDataSource();
        database.setJdbcUrl("jdbc:h2:mem:delivery_load_settings_" + UUID.randomUUID().toString().replace("-", "")
                + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH");
        database.setUsername("sa");
        database.setPassword("");
        Flyway.configure().dataSource(database).target("32").load().migrate();
        jdbc = new JdbcTemplate(database);
        jdbc.update("UPDATE operational_settings SET daily_package_limit = 217");
        Flyway.configure().dataSource(database).load().migrate();
        controller = new OperationalSettingsController(
                new OperationalSettingsService(new OperationalSettingsRepository(jdbc)));
    }

    @AfterEach void teardown() { database.close(); }

    @Test void migrationAddsSeventyThirtyWithoutChangingExistingConfiguration() {
        var settings = controller.get();
        assertThat(settings.dailyPackageLimit()).isEqualTo(217);
        assertThat(settings.salariedDeliveryLoadPercent()).isEqualByComparingTo("70");
        assertThat(settings.reliefDeliveryLoadPercent()).isEqualByComparingTo("30");
    }

    @Test void savesExactDecimalSharesAndIncrementsSettingsVersion() {
        var saved = controller.update(request("72.25", "27.75"));
        assertThat(saved.salariedDeliveryLoadPercent()).isEqualByComparingTo("72.25");
        assertThat(saved.reliefDeliveryLoadPercent()).isEqualByComparingTo("27.75");
        assertThat(saved.version()).isEqualTo(1);
        assertThat(controller.get().salariedDeliveryLoadPercent()).isEqualByComparingTo("72.25");
    }

    @Test void oldClientsOmittingBothNewFieldsPreserveTheConfiguredShares() {
        controller.update(request("80", "20"));
        var oldRequest = new OperationalSettingsUpdateRequest(120, null, BigDecimal.ONE,
                10, 15, 5, 0, 30, 5, RoutingPreset.MAIN_ROADS, 1, 3, 5000L, true, 1L);
        var saved = controller.update(oldRequest);
        assertThat(saved.dailyPackageLimit()).isEqualTo(120);
        assertThat(saved.salariedDeliveryLoadPercent()).isEqualByComparingTo("80");
        assertThat(saved.reliefDeliveryLoadPercent()).isEqualByComparingTo("20");
    }

    @Test void validatesBoundsPrecisionAndTotalBeforeSaving() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            for (String[] shares : new String[][] {
                    {"0", "100"}, {"100", "0"}, {"-1", "101"}, {"70", "20"}, {"70.001", "29.999"}
            }) {
                assertThat(validator.validate(request(shares[0], shares[1]))).isNotEmpty();
                assertThatThrownBy(() -> controller.update(request(shares[0], shares[1])))
                        .isInstanceOf(AdministrationConflictException.class);
            }
            assertThat(validator.validate(request("1", "99"))).isEmpty();
            assertThat(validator.validate(request("70.25", "29.75"))).isEmpty();
            assertThat(validator.validate(request(null, null))).isEmpty();
        }
        assertThat(controller.get().version()).isZero();
    }

    @Test void validatesTheMergedTotalWhenOnlyOneFieldIsSupplied() {
        assertThatThrownBy(() -> controller.update(request("80", null)))
                .isInstanceOf(AdministrationConflictException.class)
                .hasMessageContaining("totaliser 100 %");
        var saved = controller.update(request(null, "30"));
        assertThat(saved.salariedDeliveryLoadPercent()).isEqualByComparingTo("70");
    }

    @Test void databaseAlsoProtectsTheCombinedTotal() {
        assertThatThrownBy(() -> jdbc.update("UPDATE operational_settings SET salaried_delivery_load_percent = 80"))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    private OperationalSettingsUpdateRequest request(String salaried, String relief) {
        return new OperationalSettingsUpdateRequest(120, null, BigDecimal.ONE,
                10, 15, 5, 0, 30, 5, RoutingPreset.MAIN_ROADS, 1, 3, 5000L, true,
                controller.get().version(),
                salaried == null ? null : new BigDecimal(salaried),
                relief == null ? null : new BigDecimal(relief));
    }
}
