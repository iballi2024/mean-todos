// Custom validators: functions that look at a control and return
//   null           → valid
//   { key: info }  → invalid, with an error named "key"
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

// The SAME rules as the API's joi schema (server/schemas/auth.js).
// Keeping them in one place in the front end means one place to update when the API changes.
export const USERNAME_RULES = { min: 3, max: 20, pattern: /^[a-zA-Z0-9_]+$/ };
export const PASSWORD_RULES = { min: 8, maxBytes: 72 };

const encoder = new TextEncoder();
export function utf8Bytes(text: string): number {
  return encoder.encode(text).length; // "é" is 1 character but 2 bytes; "🔑" is 4
}

// bcrypt only uses the first 72 BYTES of a password (Express lesson 06), so the
// API refuses longer ones. Validators.maxLength counts characters, not bytes.
export function maxBytes(max: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const bytes = utf8Bytes(String(control.value ?? ''));
    return bytes > max ? { maxBytes: { max, actual: bytes } } : null;
  };
}

// A GROUP validator: it sees the whole group, so it can compare two fields
export function fieldsMatch(field: string, confirmField: string): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const a = group.get(field)?.value;
    const b = group.get(confirmField)?.value;
    return a && b && a !== b ? { mismatch: true } : null;
  };
}
