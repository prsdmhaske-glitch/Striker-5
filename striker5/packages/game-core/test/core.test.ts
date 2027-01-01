import { describe, expect, it } from 'vitest';
import { clampAttribute, ratingFromAttributes, validateLineup } from '../src/index';

describe('game core validation', () => {
  it('clamps attributes to the supported range', () => {
    expect(clampAttribute(120)).toBe(99);
    expect(clampAttribute(-4)).toBe(1);
  });
  it('requires exactly five unique players and one goalkeeper', () => {
    expect(validateLineup(['a','b','c','d','e'], ['GK','DEF','DEF','MID','FWD'])).toBe(true);
    expect(validateLineup(['a','a','c','d','e'], ['GK','DEF','DEF','MID','FWD'])).toBe(false);
    expect(validateLineup(['a','b','c','d','e'], ['DEF','DEF','DEF','MID','FWD'])).toBe(false);
  });
  it('calculates a deterministic overall rating', () => {
    expect(ratingFromAttributes({ pace:80, shooting:70, passing:75, dribbling:85, defending:40, physicality:65, stamina:85 })).toBe(71);
  });
});
