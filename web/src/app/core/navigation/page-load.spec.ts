import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withNavigationErrorHandler } from '@angular/router';
import { loadPageOnNavigationError, PAGE_LOADER } from './page-load';

@Component({ template: '' })
class Page {}

describe('loadPageOnNavigationError', () => {
  let loads: string[];
  let router: Router;

  beforeEach(() => {
    loads = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'admin', component: Page },
            {
              path: 'screen/:event',
              loadComponent: () =>
                Promise.reject(new TypeError('Failed to fetch dynamically imported module')),
            },
          ],
          withNavigationErrorHandler(loadPageOnNavigationError),
        ),
        { provide: PAGE_LOADER, useValue: (url: string) => loads.push(url) },
      ],
    });
    router = TestBed.inject(Router);
  });

  const navigate = (url: string) => router.navigateByUrl(url).catch(() => false);

  it('loads the address as a page when the code of its screen cannot be loaded', async () => {
    await navigate('/admin');
    await navigate('/screen/e1');
    expect(loads).toEqual(['/screen/e1']);
    expect(router.url).toBe('/admin');
  });

  it('does not load the page again when its first navigation fails', async () => {
    await navigate('/screen/e1');
    expect(loads).toEqual([]);
  });
});

describe('PAGE_LOADER', () => {
  it('navigates the browser', () => {
    TestBed.inject(PAGE_LOADER)('#loaded');
    expect(location.hash).toBe('#loaded');
    location.hash = '';
  });
});
