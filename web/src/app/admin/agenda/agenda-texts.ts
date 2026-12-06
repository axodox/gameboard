import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { I18n } from '../../core/i18n/i18n';
import { AgendaRow } from './agenda-list';

/** "5 matches · 3 breaks · 17:30 – 19:45 approx." */
export function agendaSummary(
  rows: readonly AgendaRow[],
  start: string,
  end: string,
  i18n: I18n,
): string {
  const matches = rows.filter((row) => row.kind === 'match').length;
  return i18n.t('agendaEditor.summary', {
    matches: i18n.t('admin.matches', { count: matches }),
    breaks: i18n.t('admin.breaks', { count: rows.length - matches }),
    start,
    end,
  });
}

/**
 * The `rules` query parameter of the event editors: the match whose "Edit rules" is open. Opening it adds a history
 * entry, so the browser's back button closes it; closing it goes back to that entry when it is still there (the
 * page did not move to another address meanwhile, as a new template does when it is saved).
 * Create it in an injection context.
 */
export class RulesQuery {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  /** The path of the page when opening added the history entry. */
  private pushedAt: string | null = null;

  open(itemId: string): void {
    // Another match's rules replace the open ones in the same entry
    const replace = this.route.snapshot.queryParamMap.has('rules');
    if (!replace) this.pushedAt = this.path();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { rules: itemId },
      queryParamsHandling: 'merge',
      replaceUrl: replace,
    });
  }

  close(): void {
    if (this.pushedAt === this.path()) {
      this.pushedAt = null;
      this.location.back();
      return;
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { rules: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private path(): string {
    return this.router.url.split('?')[0];
  }
}
