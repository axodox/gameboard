import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiClient } from '../../core/api/api-client';
import { TemplateDocument } from '../../core/api/library';
import { EventSummary } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { newId } from '../../core/ids';
import { AdminSession } from '../admin-session';
import { AdminDialog } from './admin-dialog';

/** The event a "Start event" created. */
export interface StartedEvent {
  readonly id: string;
  readonly name: string;
}

/**
 * "Start event" of a template (games and events page, template editor): asks first, warns when another event runs,
 * and creates the event (`POST …/templates/{id}/start`). The dialog chooses the event's id, so a start sent again
 * after a lost answer creates one event. The template editor saves its changes first (`saveFirst`).
 */
@Component({
  selector: 'app-start-dialog',
  imports: [TranslatePipe, AdminDialog],
  template: `
    <app-admin-dialog
      [title]="'admin.startTitle' | t: { name: template().name }"
      [width]="520"
      [busy]="busy()"
      (closed)="closed.emit()"
    >
      <p class="dialog-text">
        {{ 'admin.startText' | t }}
        @if (saveFirst()) {
          {{ 'agendaEditor.savedFirst' | t }}
        }
      </p>
      @if (running(); as name) {
        <p class="dialog-box warning">{{ 'admin.startRunning' | t: { name } }}</p>
      }
      @if (error(); as message) {
        <p class="dialog-error" role="alert">{{ message }}</p>
      }
      <button actions type="button" class="btn" [disabled]="busy()" (click)="closed.emit()">
        {{ 'common.cancel' | t }}
      </button>
      <button actions type="button" class="btn btn-primary" [disabled]="busy()" (click)="start()">
        {{ 'admin.startEvent' | t }}
      </button>
    </app-admin-dialog>
  `,
  styleUrls: ['./admin.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StartDialog {
  private readonly session = inject(AdminSession);
  private readonly api = inject(ApiClient);
  private readonly i18n = inject(I18n);
  private readonly eventId = newId();

  readonly template = input.required<TemplateDocument>();
  /** Saves the template's changes before the start; a failure is shown in the dialog. */
  readonly saveFirst = input<(() => Promise<void>) | null>(null);
  readonly started = output<StartedEvent>();
  readonly closed = output<void>();

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The name of an event which runs (another one is started next to it). */
  protected readonly running = signal<string | null>(null);

  constructor() {
    void this.findRunning();
  }

  /** Starts the event; the second click of a double click (before the button is disabled) is ignored. */
  protected async start(): Promise<void> {
    if (this.busy()) return;
    const template = this.template();
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.saveFirst()?.();
      await this.session.run('POST', `/api/admin/templates/${template.id}/start`, {
        eventId: this.eventId,
      });
      this.started.emit({ id: this.eventId, name: template.name });
    } catch (error) {
      this.error.set(this.i18n.error(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async findRunning(): Promise<void> {
    try {
      const events = await this.api.get<EventSummary[]>('/api/admin/events');
      const running = events.find(
        (event) => event.isActive && event.startedAt && !event.finishedAt,
      );
      this.running.set(running?.name ?? null);
    } catch {
      // Only a warning: starting says what failed
    }
  }
}

/** "Event created · the big screen shows its welcome page" with the link to it, after "Start event". */
@Component({
  selector: 'app-started-banner',
  imports: [TranslatePipe, RouterLink],
  template: `
    <p class="banner success" role="status">
      <span>{{ 'admin.started' | t: { name: event().name } }}</span>
      <a class="btn small btn-primary" [routerLink]="['/screen', event().id]">{{
        'admin.openWelcome' | t
      }}</a>
      <button type="button" class="btn small" (click)="closed.emit()">
        {{ 'common.close' | t }}
      </button>
    </p>
  `,
  styleUrls: ['./admin.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StartedBanner {
  readonly event = input.required<StartedEvent>();
  readonly closed = output<void>();
}
