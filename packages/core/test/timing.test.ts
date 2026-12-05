import { describe, expect, it } from 'vitest';
import { DEFAULT_VIDEO_STANDARD, FRAME_TIMING } from '../src';

describe('FRAME_TIMING', () => {
  it('is NTSC-first', () => {
    expect(DEFAULT_VIDEO_STANDARD).toBe('ntsc');
  });

  it('NTSC 6567R8: 263 lines x 65 cycles = 17095 cycles/frame, ~59.83 Hz', () => {
    expect(FRAME_TIMING.ntsc.cyclesPerFrame).toBe(17095);
    expect(FRAME_TIMING.ntsc.frameRateHz).toBeCloseTo(59.83, 2);
  });

  it('PAL 6569: 312 lines x 63 cycles = 19656 cycles/frame, ~50.12 Hz', () => {
    expect(FRAME_TIMING.pal.cyclesPerFrame).toBe(19656);
    expect(FRAME_TIMING.pal.frameRateHz).toBeCloseTo(50.12, 2);
  });
});
