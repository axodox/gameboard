import { TestBed } from '@angular/core/testing';
import { screenView } from '../../../testing/screen';
import { AmbientGradient, ambientSides, idleColor } from './ambient-gradient';

describe('ambientSides', () => {
  it('takes the teams’ colors and the strengths of the screen’s side glows', () => {
    const view = screenView({ phase: 'revealed', winners: [screenView().teams[1].id] });
    expect(ambientSides('results', view)).toEqual([
      { color: '#FF8A3D', strength: 0.14 },
      { color: '#3DA5FF', strength: 0.46 },
    ]);
  });

  it('glows in the idle color on the sides of teams which did not join yet, and before the event is known', () => {
    const view = screenView({ phase: 'beforeEvent', teams: [screenView().teams[0]] });
    expect(ambientSides('start', view)).toEqual([
      { color: '#FF8A3D', strength: 0.26 },
      { color: idleColor, strength: 0.26 },
    ]);
    expect(ambientSides(null, null)).toEqual([
      { color: idleColor, strength: 0.2 },
      { color: idleColor, strength: 0.2 },
    ]);
  });
});

describe('AmbientGradient', () => {
  it('draws three drifting glows per side, the right side mirrored, in each side’s color', () => {
    const fixture = TestBed.createComponent(AmbientGradient);
    fixture.componentRef.setInput('left', { color: '#FF8A3D', strength: 0.5 });
    fixture.componentRef.setInput('right', { color: '#3DA5FF', strength: 0.2 });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.getAttribute('aria-hidden')).toBe('true');
    const sides = Array.from(element.querySelectorAll<HTMLElement>('.side'));
    expect(sides.map((side) => side.classList.contains('right'))).toEqual([false, true]);
    expect(sides.map((side) => side.querySelectorAll('.glow').length)).toEqual([3, 3]);
    expect(sides[0].style.getPropertyValue('--glow')).toBe('rgba(255, 138, 61, 0.35)');
    expect(sides[0].style.getPropertyValue('--soft')).toBe('rgba(255, 138, 61, 0.23)');
    expect(sides[1].style.getPropertyValue('--glow')).toBe('rgba(61, 165, 255, 0.14)');
  });
});
