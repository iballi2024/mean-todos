// /todos: the logged-in user's own todos. The API only ever returns THEIR todos
// (owner is in every query), so there's nothing to filter out here, and nothing
// another user's todo could leak through.
import { Component, inject, signal } from '@angular/core';
import { HttpClient, httpResource } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { API_URL, MAX_TODOS, Todo, TodoPage, describeError } from '../core/api';

type Filter = 'all' | 'active' | 'done';

@Component({
  selector: 'app-todos-page',
  imports: [DatePipe, ReactiveFormsModule],
  template: `
    <h1>My todos</h1>

    <form class="add" [formGroup]="addForm" (ngSubmit)="add()" novalidate>
      <input formControlName="title" placeholder="What needs doing?" aria-label="New todo" maxlength="200" />
      <button type="submit" class="primary" [disabled]="busy()">Add</button>
    </form>

    @if (message(); as m) {
      <p class="banner" role="alert" data-testid="message">{{ m }}</p>
    }

    <nav class="filters" aria-label="Show">
      @for (f of filters; track f) {
        <button type="button" [class.active]="filter() === f" [attr.aria-pressed]="filter() === f" (click)="setFilter(f)">
          {{ f }}
        </button>
      }
    </nav>

    @if (todos.error(); as error) {
      <p class="banner" role="alert" data-testid="load-error">
        {{ describe(error) }} <button type="button" (click)="todos.reload()">Try again</button>
      </p>
    } @else if (todos.hasValue()) {
      @let result = todos.value();
      <ul class="todos">
        @for (todo of result.data; track todo.id) {
          <li data-testid="todo" [class.done]="todo.completed">
            <label>
              <input type="checkbox" [checked]="todo.completed" (change)="toggle(todo)" [disabled]="busy()" />
              <!-- {{ }}: a title is whatever the user typed, shown as text -->
              <span>{{ todo.title }}</span>
            </label>
            <small>{{ todo.createdAt | date: 'd MMM, HH:mm' }}</small>
            <button type="button" (click)="remove(todo)" [disabled]="busy()" [attr.aria-label]="'Delete ' + todo.title">✕</button>
          </li>
        } @empty {
          <li class="empty">Nothing here.</li>
        }
      </ul>
      <p class="summary" data-testid="summary">
        {{ result.count }} {{ filter() === 'all' ? 'todos' : filter() }} · you can have up to {{ max }}
      </p>
      @if (result.pages > 1) {
        <nav class="pages">
          <button type="button" (click)="page.set(page() - 1)" [disabled]="page() <= 1">« Newer</button>
          <span>Page {{ result.page }} of {{ result.pages }}</span>
          <button type="button" (click)="page.set(page() + 1)" [disabled]="page() >= result.pages">Older »</button>
        </nav>
      }
    } @else {
      <p>Loading…</p>
    }
  `,
  styles: `
    .add { display: flex; gap: 0.5rem; }
    .add input { flex: 1; }
    .filters { display: flex; gap: 0.4rem; margin: 1rem 0 0.5rem; }
    .filters button { text-transform: capitalize; }
    .filters button.active { background: #c3002f; color: #fff; border-color: #c3002f; }
    .todos { list-style: none; padding: 0; margin: 0; }
    .todos li { display: flex; align-items: center; gap: 0.75rem; padding: 0.45rem 0; border-bottom: 1px solid #eee; }
    .todos label { flex: 1; display: flex; gap: 0.5rem; align-items: center; font-weight: normal; margin: 0; word-break: break-word; }
    .todos li.done span { text-decoration: line-through; color: #888; }
    .todos small { color: #888; white-space: nowrap; }
    .empty { color: #666; }
    .summary { color: #666; font-size: 0.85rem; }
    .pages { display: flex; gap: 1rem; align-items: center; }
  `,
})
export class TodosPage {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  protected readonly max = MAX_TODOS;
  protected readonly filters: Filter[] = ['all', 'active', 'done'];

  protected readonly filter = signal<Filter>('all');
  protected readonly page = signal(1);
  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly describe = describeError;

  protected readonly todos = httpResource<TodoPage>(() => {
    const params: Record<string, string> = { page: String(this.page()), limit: '10' };
    if (this.filter() !== 'all') params['completed'] = String(this.filter() === 'done');
    return { url: `${this.api}/todos`, params };
  });

  protected readonly addForm = inject(NonNullableFormBuilder).group({
    title: ['', [Validators.required, Validators.maxLength(200), Validators.pattern(/\S/)]],
  });

  protected setFilter(filter: Filter): void {
    this.filter.set(filter);
    this.page.set(1);
  }

  protected async add(): Promise<void> {
    if (this.addForm.invalid) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post<Todo>(`${this.api}/todos`, { title: this.addForm.getRawValue().title.trim() }));
      this.addForm.reset();
      this.page.set(1); // newest first: show the new one
    });
  }

  protected async toggle(todo: Todo): Promise<void> {
    await this.run(() =>
      firstValueFrom(this.http.patch<Todo>(this.todoUrl(todo), { completed: !todo.completed })).then(() => undefined),
    );
  }

  protected async remove(todo: Todo): Promise<void> {
    await this.run(() => firstValueFrom(this.http.delete(this.todoUrl(todo))).then(() => undefined));
  }

  private todoUrl(todo: Todo): string {
    return `${this.api}/todos/${encodeURIComponent(todo.id)}`; // lesson 07: encode path parameters
  }

  // Every change: one at a time, show the API's error (403 at 100 todos), then
  // reload the list, so the page always shows what the SERVER has.
  private async run(change: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      await change();
    } catch (error) {
      this.message.set(describeError(error));
    } finally {
      this.busy.set(false);
      this.todos.reload();
    }
  }
}
