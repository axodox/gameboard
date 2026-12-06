import { TestBed } from '@angular/core/testing';
import { QrCode, qrShape } from './qr-code';

describe('qrShape', () => {
  it('encodes a link in the smallest code which holds it, one rectangle per run of dark modules', () => {
    const short = qrShape('https://a.b/team/1');
    expect(short.size).toBe(25);
    // The top left finder pattern: a run of seven, then its sides
    expect(short.path.startsWith('M0 0h7v1h-7z')).toBe(true);
    expect(short.path).toContain('M0 1h1v1h-1z');

    const long = qrShape(
      `https://192.168.100.200:7190/team/${'9b1f0d4e-3c1a-4c55-9a43-2f5e0f6b7a10'}`,
    );
    expect(long.size).toBeGreaterThan(short.size);
  });
});

describe('QrCode', () => {
  it('draws the code with a quiet zone, labelled for screen readers', async () => {
    const fixture = TestBed.createComponent(QrCode);
    fixture.componentRef.setInput('text', 'https://a.b/team/1');
    fixture.componentRef.setInput('label', 'QR code of the team page');
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.getAttribute('role')).toBe('img');
    expect(host.getAttribute('aria-label')).toBe('QR code of the team page');
    expect(host.dataset['link']).toBe('https://a.b/team/1');
    expect(host.querySelector('svg')!.getAttribute('viewBox')).toBe('-2 -2 29 29');
    expect(host.querySelector('path')!.getAttribute('d')).toBe(qrShape('https://a.b/team/1').path);
  });
});
