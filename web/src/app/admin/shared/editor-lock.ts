import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/pipes';
import { AdminSession } from '../admin-session';
import { UnlockDialog } from './unlock-dialog';

/**
 * What an editor shows while editing is locked (opened from a link or a bookmark, locked in another tab, or the
 * admin PIN was reset meanwhile): a note with "Unlock editing", whose dialog opens at once. The editor keeps its
 * unsaved changes meanwhile and shows them again once unlocked.
 */
@Component({
  selector: 'app-editor-lock',
  imports: [RouterLink, TranslatePipe, UnlockDialog],
  template: `
    <div class="locked">
      <h2 class="num">{{ 'editor.lockedTitle' | t }}</h2>
      <p>{{ (session.sessionEnded() ? 'admin.sessionEnded' : 'editor.lockedText') | t }}</p>
      <div class="buttons">
        <a class="btn" routerLink="/admin">{{ 'editor.toLibrary' | t }}</a>
        <button type="button" class="btn btn-primary" (click)="open()">
          {{ 'admin.unlock' | t }}
        </button>
      </div>
    </div>
    @if (dialog(); as dialog) {
      <app-unlock-dialog [first]="dialog.first" (done)="close()" (closed)="close()" />
    }
  `,
  styleUrl: './admin.css',
  styles: `
    :host {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .locked {
      max-width: 480px;
      padding: 28px;
      border-radius: 20px;
      background: var(--surface);
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    h2 {
      margin: 0;
      font-size: 24px;
    }
    p {
      margin: 0;
      font-size: 15px;
      line-height: 1.5;
      color: var(--text-2);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 10px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditorLock {
  protected readonly session = inject(AdminSession);
  protected readonly dialog = signal<{ readonly first: boolean } | null>(null);

  constructor() {
    void this.open();
  }

  protected async open(): Promise<void> {
    this.dialog.set({ first: await this.session.firstRun() });
  }

  protected close(): void {
    this.dialog.set(null);
  }
}
