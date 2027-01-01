package com.azylivraison.delivery.api;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;

import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.util.HashSet;

/** A single legacy contact stays readable. Lists use national numbers, principal first. */
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = ParcelContacts.Validator.class)
public @interface ParcelContacts {
    String message() default "Vérifiez les numéros : chaque numéro doit être valide et unique.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};

    class Validator implements ConstraintValidator<ParcelContacts, String> {
        @Override
        public boolean isValid(String value, ConstraintValidatorContext context) {
            if (value == null || !value.contains("|")) return value == null || value.length() <= 100;
            var seen = new HashSet<String>();
            for (String number : value.split("\\|", -1)) {
                if (!number.matches("0[0-9]{9}") || !seen.add(number)) return false;
            }
            return true;
        }
    }
}
