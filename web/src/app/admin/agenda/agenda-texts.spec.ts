import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { I18n } from '../../core/i18n/i18n';
import { AgendaRow } from './agenda-list';
import { agendaSummary, RulesQuery } from './agenda-texts';

/** A page of an event editor, with its `rules` query parameter. */
@Component({ template: '' })
class EditorPage {
  readonly rules = new RulesQuery();
}

describe('agendaSummary', () => {
  it('counts the matches and breaks, with the times', () => {
    const row = (kind: AgendaRow['kind']) => ({ kind }) as AgendaRow;
    const i18n = TestBed.inject(I18n);
    expect(agendaSummary([row('match'), row('break'), row('match')], '17:30', '19:00', i18n)).toBe(
      '2 matches · 1 break · 17:30 – 19:00 approx.',
    );
  });
});

describe('RulesQuery', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let location: Location;
  let page: EditorPage;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/templates/:template', component: EditorPage }]),
        provideLocationMocks(),
      ],
    });
    harness = await RouterTestingHarness.create();
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    page = await harness.navigateByUrl('/admin/templates/t1?tab=x', EditorPage);
  });

  const open = async (id: string) => {
    page.rules.open(id);
    await harness.fixture.whenStable();
  };
  const close = async () => {
    page.rules.close();
    await harness.fixture.whenStable();
  };

  it('opens with a history entry, which closing goes back to', async () => {
    const back = vi.spyOn(location, 'back');
    await open('m1');
    expect(router.url).toBe('/admin/templates/t1?tab=x&rules=m1');
    await close();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('opens another match in the same entry', async () => {
    const back = vi.spyOn(location, 'back');
    const navigate = vi.spyOn(router, 'navigate');
    await open('m1');
    await open('m2');
    expect(router.url).toBe('/admin/templates/t1?tab=x&rules=m2');
    expect(navigate.mock.calls.map(([, extras]) => extras!.replaceUrl)).toEqual([false, true]);
    await close();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('closes without going back when the page moved to another address meanwhile', async () => {
    const back = vi.spyOn(location, 'back');
    await open('m1');
    await router.navigate(['/admin/templates', 't2'], {
      queryParamsHandling: 'preserve',
      replaceUrl: true,
    });
    await close();
    expect(back).not.toHaveBeenCalled();
    expect(router.url).toBe('/admin/templates/t2?tab=x');
  });

  it('closes rules opened with the address', async () => {
    page = await harness.navigateByUrl('/admin/templates/t3?rules=m1', EditorPage);
    const back = vi.spyOn(location, 'back');
    await close();
    expect(back).not.toHaveBeenCalled();
    expect(router.url).toBe('/admin/templates/t3');
  });
});
