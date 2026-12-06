import { TestBed } from '@angular/core/testing';
import { NotFound } from './not-found';

describe('NotFound', () => {
  it('says that the page was not found', async () => {
    localStorage.clear();
    const fixture = TestBed.createComponent(NotFound);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent).toBe(
      'Page not found',
    );
  });
});
