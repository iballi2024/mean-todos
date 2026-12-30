// <app-field-errors id="username-errors" [errors]="control.errors" [show]="control.touched" />
//
// Turns a control's error object ({ minlength: {...}, pattern: {...} }) into
// sentences. Every field uses it, so every field's errors look and read the same.
import { Component, computed, input } from '@angular/core';
import { ValidationErrors } from '@angular/forms';

type Describe = (info: any) => string;

const MESSAGES: Record<string, Describe> = {
  required: () => 'This is required.',
  minlength: (e) => `At least ${e.requiredLength} characters (you have ${e.actualLength}).`,
  maxlength: (e) => `At most ${e.requiredLength} characters (you have ${e.actualLength}).`,
  pattern: () => 'Only letters, numbers and underscores.',
  maxBytes: (e) => `Too long: at most ${e.max} bytes (you have ${e.actual}). Some characters, like é or emoji, take 2 to 4.`,
  mismatch: () => "The passwords don't match.",
  taken: () => 'That username is taken.',
  server: (message) => String(message), // an error the server sent back
};

@Component({
  selector: 'app-field-errors',
  template: `
    @if (show()) {
      @for (message of messages(); track message) {
        <p class="error">{{ message }}</p>
      }
    }
  `,
  styles: `
    .error { color: #c3002f; font-size: 0.85rem; margin: 0.2rem 0 0; }
  `,
  // aria-live: screen readers announce new errors as they appear
  host: { 'aria-live': 'polite' },
})
export class FieldErrors {
  // The errors OBJECT, not the control: a new object each time validation runs,
  // so this component (OnPush, like every component in Angular 22) sees each change.
  readonly errors = input<ValidationErrors | null>(null);
  readonly show = input(false);
  // Messages for THIS field, used instead of the defaults: [custom]="{ required: 'Please tick this box.' }"
  readonly custom = input<Record<string, string>>({});

  protected readonly messages = computed(() =>
    Object.entries(this.errors() ?? {}).map(
      ([key, info]) => this.custom()[key] ?? (MESSAGES[key] ?? (() => 'This value is not valid.'))(info),
    ),
  );
}
