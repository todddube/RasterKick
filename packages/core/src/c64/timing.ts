/**
 * VIC-II frame timing per video standard. RasterKick is NTSC-first (spec 00 §3, goal 4):
 * budgets and views default to the NTSC 6567R8.
 */

export type VideoStandard = 'ntsc' | 'pal';

export interface FrameTiming {
  readonly standard: VideoStandard;
  readonly chip: string;
  readonly rasterLines: number;
  readonly cyclesPerLine: number;
  readonly cyclesPerFrame: number;
  /** CPU clock in Hz. */
  readonly clockHz: number;
  readonly frameRateHz: number;
}

function timing(
  standard: VideoStandard,
  chip: string,
  rasterLines: number,
  cyclesPerLine: number,
  clockHz: number,
): FrameTiming {
  const cyclesPerFrame = rasterLines * cyclesPerLine;
  return {
    standard,
    chip,
    rasterLines,
    cyclesPerLine,
    cyclesPerFrame,
    clockHz,
    frameRateHz: clockHz / cyclesPerFrame,
  };
}

export const FRAME_TIMING: Readonly<Record<VideoStandard, FrameTiming>> = {
  ntsc: timing('ntsc', 'MOS 6567R8', 263, 65, 1_022_727),
  pal: timing('pal', 'MOS 6569', 312, 63, 985_248),
};

export const DEFAULT_VIDEO_STANDARD: VideoStandard = 'ntsc';
