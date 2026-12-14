package com.azylivraison.administration.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalTime;
import java.util.UUID;

import com.azylivraison.administration.domain.ConfirmedLocation;
import com.azylivraison.administration.domain.CourierWorkType;
import com.azylivraison.administration.repository.CourierProfileRepository;
import com.azylivraison.administration.repository.OperationalSettingsRepository;
import com.azylivraison.administration.repository.VehiclePresetConfigurationRepository;
import com.azylivraison.planning.domain.VehicleType;
import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

/** Isolated migration and repository checks; never connects to the application database. */
class CourierWorkTypeTest {
    private HikariDataSource database;
    private JdbcTemplate jdbc;
    private CourierProfileRepository repository;
    private CourierProfileService service;
    private final UUID historicalId = UUID.randomUUID();

    @BeforeEach
    void setup() {
        database = new HikariDataSource();
        database.setJdbcUrl("jdbc:h2:mem:courier_work_type_" + UUID.randomUUID().toString().replace("-", "")
                + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH");
        database.setUsername("sa");
        database.setPassword("");
        Flyway.configure().dataSource(database).target("31").load().migrate();
        jdbc = new JdbcTemplate(database);
        jdbc.update("""
                INSERT INTO courier_profile (id, name, vehicle_type, default_departure_time,
                    departure_location_label, departure_latitude, departure_longitude)
                VALUES (?, 'Historique', 'MOTO', '06:00:00', 'Départ', -18.9, 47.5)
                """, historicalId);
        Flyway.configure().dataSource(database).load().migrate();
        repository = new CourierProfileRepository(jdbc);
        service = new CourierProfileService(repository,
                new VehiclePresetConfigurationService(new VehiclePresetConfigurationRepository(jdbc)),
                new OperationalSettingsService(new OperationalSettingsRepository(jdbc)));
    }

    @AfterEach
    void teardown() {
        database.close();
    }

    @Test
    void migrationDefaultsHistoricalCouriersToSalariedWithoutRemovingTheirData() {
        var courier = repository.findById(historicalId).orElseThrow();
        assertThat(courier.workType()).isEqualTo(CourierWorkType.SALARIED);
        assertThat(courier.name()).isEqualTo("Historique");
        assertThat(courier.defaultDepartureTime()).isEqualTo(LocalTime.of(6, 0));
        assertThatThrownBy(() -> jdbc.update(
                "UPDATE courier_profile SET work_type = 'UNKNOWN' WHERE id = ?", historicalId))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void newCouriersDefaultToSalariedAndAcceptExplicitRelief() {
        assertThat(service.create(command(null)).courier().workType()).isEqualTo(CourierWorkType.SALARIED);
        var relief = service.create(command(CourierWorkType.RELIEF)).courier();
        assertThat(service.findById(relief.id()).courier().workType()).isEqualTo(CourierWorkType.RELIEF);
        assertThat(relief.withActive(false).workType()).isEqualTo(CourierWorkType.RELIEF);
    }

    @Test
    void omittedWorkTypePreservesExistingRoleAndExplicitChangePersists() {
        var relief = service.create(command(CourierWorkType.RELIEF)).courier();
        var unchanged = service.update(relief.id(), command(null), relief.version()).courier();
        assertThat(unchanged.workType()).isEqualTo(CourierWorkType.RELIEF);
        var changed = service.update(relief.id(), command(CourierWorkType.SALARIED), unchanged.version()).courier();
        assertThat(changed.workType()).isEqualTo(CourierWorkType.SALARIED);
        assertThat(changed.version()).isEqualTo(relief.version() + 2);
    }

    private CourierProfileCommand command(CourierWorkType workType) {
        return new CourierProfileCommand(null, "Tiana", null, null, null, true, VehicleType.MOTO,
                null, null, null, null, null, null, null, LocalTime.of(6, 0),
                new ConfirmedLocation("Départ", null, -18.9, 47.5), workType);
    }
}
