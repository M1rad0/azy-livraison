package com.azylivraison.delivery;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class ParcelContactsMigrationTest {
    @Test
    void keepsBothLegacyContactsFirstAndMakesContentOptional() {
        try (var db = new HikariDataSource()) {
            db.setJdbcUrl("jdbc:h2:mem:contacts_" + UUID.randomUUID()
                    + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH");
            db.setUsername("sa");
            Flyway.configure().dataSource(db).target(MigrationVersion.fromVersion("37")).load().migrate();
            var jdbc = new JdbcTemplate(db);
            UUID seller = UUID.randomUUID(), request = UUID.randomUUID(), parcel = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO app_account (id, username, password_hash, enabled, role, display_name)
                    VALUES (?, 'seller', 'unused', TRUE, 'CLIENT', 'Boutique')
                    """, seller);
            jdbc.update("""
                    INSERT INTO delivery_request (id, owner_account_id, requested_date, pickup_label,
                        pickup_latitude, pickup_longitude, capacity_limit_snapshot, capacity_current_snapshot,
                        capacity_requested_snapshot, capacity_projected_snapshot, pickup_contact)
                    VALUES (?, ?, CURRENT_DATE, 'Dépôt', -18.9, 47.5, 20, 0, 1, 1, '0340000001')
                    """, request, seller);
            jdbc.update("""
                    INSERT INTO delivery_package (id, delivery_request_id, sequence_number, recipient_name,
                        faritra, destination_label, destination_latitude, destination_longitude, contact,
                        amount_to_collect_ariary, mobile_money_paid, effective_weight_kg, weight_source,
                        priority_at, delivery_time_preference)
                    VALUES (?, ?, 1, 'Soa', FALSE, 'Ivato', -18.8, 47.5, '0320000002', 0, FALSE, 1,
                        'PROVIDED', CURRENT_TIMESTAMP, 'NONE')
                    """, parcel, request);
            Flyway.configure().dataSource(db).target(MigrationVersion.fromVersion("38")).load().migrate();
            assertThat(jdbc.queryForMap("SELECT contact, package_content FROM delivery_package WHERE id = ?", parcel))
                    .containsEntry("contact", "0320000002").containsEntry("package_content", null);
            assertThat(jdbc.queryForObject("SELECT pickup_contact FROM delivery_request WHERE id = ?", String.class, request))
                    .isEqualTo("0340000001");

            UUID holder = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO courier_profile(id,name,active,vehicle_type,default_departure_time,
                        departure_location_label,departure_latitude,departure_longitude)
                    VALUES (?,'Rado',TRUE,'MOTO','06:00','Depart',-18.9,47.5)
                    """, holder);
            jdbc.update("UPDATE delivery_package SET held_by_courier_id = ? WHERE id = ?", holder, parcel);
            Flyway.configure().dataSource(db).target(MigrationVersion.fromVersion("39")).load().migrate();
            assertThat(jdbc.queryForMap("""
                    SELECT held_by_courier_id, collected_at, collected_by_courier_id FROM delivery_package WHERE id = ?
                    """, parcel)).containsEntry("held_by_courier_id", holder)
                    .containsEntry("collected_at", null).containsEntry("collected_by_courier_id", null);
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(
                    "UPDATE delivery_package SET collected_at = CURRENT_TIMESTAMP WHERE id = ?", parcel))
                    .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        }
    }
}
