import { describe, expect, it } from 'vitest';
import { githubCity } from './github-city';
import { githubCityCanvas } from './github-city-canvas';
import { SITE_LOCALE } from './site-locale';

describe('city canvas copy', () => {
  it('names the step control in both languages', () => {
    expect(githubCityCanvas[SITE_LOCALE.en].step).toBe(
      'Step through the pull requests, Enter opens one',
    );
    expect(githubCityCanvas[SITE_LOCALE.pt].step).toBe('Percorrer os pull requests, Enter abre um');
  });

  it('specifies the direction that turns the city on a touch screen', () => {
    expect(githubCity.en.how).toContain('swipe sideways');
    expect(githubCity.pt.how).toContain('deslize de lado');
  });

  it('distinguishes zooming in from zooming out in both languages', () => {
    expect(githubCity.en.how).toContain('Plus zooms in, Minus zooms out');
    expect(githubCity.pt.how).toContain('Mais aproxima, Menos afasta');
  });

  it('writes the card dates in the language of the page', () => {
    expect(githubCityCanvas[SITE_LOCALE.en].dates).toBe('en-US');
    expect(githubCityCanvas[SITE_LOCALE.pt].dates).toBe('pt-BR');
  });

  it('explains how to move around, by mouse, touch and keyboard, in both languages', () => {
    expect(githubCity[SITE_LOCALE.pt].how).toMatch(/mouse.*toque.*teclado/s);
    expect(githubCity[SITE_LOCALE.en].how).toMatch(/mouse.*touch.*keyboard/s);
    expect(githubCityCanvas[SITE_LOCALE.pt].tips.touch.turn).toBe('Deslize para girar');
  });
});
