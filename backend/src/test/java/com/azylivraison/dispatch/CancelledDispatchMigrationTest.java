package com.azylivraison.dispatch;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.UUID;

import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class CancelledDispatchMigrationTest {
    @Test
    void repairsOnlyOpenUnreservedDatesWithACancelledDispatch() {
        try (HikariDataSource dataSource = new HikariDataSource()) {
            dataSource.setJdbcUrl("jdbc:h2:mem:cancelled_dispatch_" + UUID.randomUUID()
                    + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH");
            dataSource.setUsername("sa");
            Flyway.configure().dataSource(dataSource).target(MigrationVersion.fromVersion("35")).load().migrate();
            JdbcTemplate jdbc = new JdbcTemplate(dataSource);
            UUID admin = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO app_account (id, username, password_hash, enabled, role, display_name)
                    VALUES (?, 'dispatch-admin', 'unused', TRUE, 'ADMIN', 'Admin')
                    """, admin);
            LocalDate date = LocalDate.of(2099, 8, 1);
            for (int i = 0; i <= 6; i++) {
                LocalDate serviceDate = date.plusDays(i);
                jdbc.update("""
                        INSERT INTO delivery_operation_day (service_date, status, admissions_closed_at)
                        VALUES (?, 'OPEN', CURRENT_TIMESTAMP)
                        """, serviceDate);
                if (i == 1) continue; // No cancellation.
                UUID plan = UUID.randomUUID();
                jdbc.update("""
                        INSERT INTO dispatch_plan (
                            id, service_date, status, created_by_account_id, idempotency_key, request_hash,
                            hub_label, hub_latitude, hub_longitude, input_snapshot_json, policy_snapshot_json,
                            selected_package_count, selected_courier_count, lifecycle_status, archived_at,
                            archived_by_account_id, archive_reason
                        ) VALUES (?, ?, 'READY', ?, ?, ?, 'Ralliement', -18.9, 47.5, '{}', '{}',
                                  1, 1, 'CANCELLED', CURRENT_TIMESTAMP, ?, 'Annulation')
                        """, plan, serviceDate, admin, plan.toString(), "0".repeat(64), admin);
                jdbc.update("""
                        INSERT INTO delivery_operation_day_event (id, service_date, event_type, actor_account_id)
                        VALUES (?, ?, 'DISPATCH_CANCELLED', ?)
                        """, UUID.randomUUID(), serviceDate, admin);
                switch (i) {
                    case 2 -> jdbc.update("""
                            INSERT INTO manual_dispatch_draft (id, service_date, active_service_date, status,
                                actor_account_id, idempotency_key, request_hash, snapshot_json)
                            VALUES (?, ?, ?, 'DRAFT', ?, 'draft', ?, '{}')
                            """, UUID.randomUUID(), serviceDate, serviceDate, admin, "0".repeat(64));
                    case 3 -> jdbc.update("""
                            INSERT INTO dispatch_day_reservation (service_date, dispatch_plan_id) VALUES (?, ?)
                            """, serviceDate, plan);
                    case 4 -> jdbc.update("""
                            UPDATE delivery_operation_day SET status = 'CLOSED', closed_at = CURRENT_TIMESTAMP,
                                closed_by_account_id = ? WHERE service_date = ?
                            """, admin, serviceDate);
                    case 5 -> jdbc.update("UPDATE dispatch_plan SET lifecycle_status = 'ACTIVE' WHERE id = ?", plan);
                    case 6 -> jdbc.update("UPDATE delivery_operation_day SET dispatch_plan_id = ? WHERE service_date = ?",
                            plan, serviceDate);
                }
            }

            Flyway.configure().dataSource(dataSource).target(MigrationVersion.fromVersion("36")).load().migrate();
            assertThat(jdbc.queryForList("""
                    SELECT service_date FROM delivery_operation_day WHERE admissions_closed_at IS NULL
                    """, LocalDate.class)).containsExactly(date);
            assertThat(jdbc.queryForList("""
                    SELECT service_date FROM delivery_operation_day WHERE version <> 0
                    """, LocalDate.class)).containsExactly(date);
        }
    }
}
