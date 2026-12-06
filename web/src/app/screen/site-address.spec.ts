import { joinLink, shownLink, siteHost } from './site-address';

describe('site address', () => {
  const site = 'https://192.168.1.10:7100';

  it('links the team page, a team sign in and the referee page of an event', () => {
    expect(joinLink(site, 'e1', 'team')).toBe(`${site}/team/e1`);
    expect(joinLink(site, 'e1', 'team', 't1')).toBe(`${site}/team/e1/sign-in/t1`);
    expect(joinLink(site, 'e1', 'referee')).toBe(`${site}/referee/e1`);
  });

  it('shows the host and the page, without the scheme and the ids', () => {
    expect(siteHost(site)).toBe('192.168.1.10:7100');
    expect(siteHost('https://gameboard.lan')).toBe('gameboard.lan');
    expect(shownLink(site, 'team')).toBe('192.168.1.10:7100/team/…');
    expect(shownLink(site, 'referee')).toBe('192.168.1.10:7100/referee/…');
  });
});
