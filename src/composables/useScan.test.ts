import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { parsePm5Text } from '../core/pm5Parser';
import type { ExtraColumn, Workout } from '../core/workout';
import type { Navigation } from './useNavigation';
import type { ReviewSession } from './useReviewSession';
import { useScan } from './useScan';

const reads = vi.hoisted(() => [] as string[]);
vi.mock('../ocr/scan', () => ({
  scanImage: vi.fn(async () => {
    const text = reads.shift()!;
    return { scan: parsePm5Text(text), text, engine: 'ppocr' };
  }),
}));

/** A 2500 m piece whose monitor showed the total and three laps, then, scrolled down, the last three. */
const FIRST = 'time meter /500m s/m\n10:00.0 2500 2:00.0 24\n2:00.0 500 2:00.0 24\n2:01.0 1000 2:01.0 25\n1:59.0 1500 1:59.0 24';
const SECOND = 'time meter /500m s/m\n1:59.0 1500 1:59.0 24\n2:00.5 2000 2:00.5 25\n1:59.5 2500 1:59.5 26';

function setup() {
  const clearHooks: (() => void)[] = [];
  const review = {
    workout: ref<Workout | null>(null),
    extraColumn: ref<ExtraColumn | null>(null),
    photoUrls: ref<string[]>([]),
    rawText: ref(''),
    notice: ref(''),
    computedSummary: ref(false),
    extraImages: ref(0),
    onClear: (hook: () => void) => clearHooks.push(hook),
    clear: () => clearHooks.forEach((hook) => hook()),
    startEntry: () => {},
  };
  const nav = { show: vi.fn(), showReview: vi.fn() };
  const scan = useScan({
    nav: nav as unknown as Navigation,
    review: review as unknown as ReviewSession,
    t: (key) => key,
    pickPhoto: () => {},
  });
  return { review, scan };
}

describe('useScan', () => {
  beforeEach(() => {
    reads.length = 0;
  });

  it('keeps a fixed cell when another photo adds the rows the first one missed', async () => {
    const { review, scan } = setup();
    reads.push(FIRST, SECOND);
    await scan.scanBlob(new Blob(['first']), new Date(), true);
    expect(scan.moreRows.value).toBe(true);

    // Fixing a misread lap in the review table changes the row in place.
    review.workout.value!.rows[1]!.durationDs = 1211;
    scan.scanMoreRows();
    await scan.scanBlob(new Blob(['second']), new Date(), true);

    expect(review.workout.value!.rows.map((row) => row.durationDs)).toEqual([1200, 1211, 1190, 1205, 1195]);
  });

  it('remembers what the photos were read as, whatever the table is changed to', async () => {
    const { review, scan } = setup();
    reads.push(FIRST);
    await scan.scanBlob(new Blob(['first']), new Date(), true);
    review.workout.value!.rows[0]!.rate = 30;
    review.workout.value!.summary.distanceM = 2600;

    expect(scan.scanSoFar.value!.rows[0]!.rate).toBe(24);
    expect(scan.scanSoFar.value!.summary.distanceM).toBe(2500);
    expect(scan.sources.value).toEqual([{ image: expect.any(Blob), framed: true, engine: 'ppocr', text: FIRST }]);
  });

  it('forgets the photos when the workout is cleared', async () => {
    const { review, scan } = setup();
    reads.push(FIRST);
    await scan.scanBlob(new Blob(['first']), new Date(), false);
    review.clear();
    expect(scan.sources.value).toEqual([]);
    expect(scan.scanSoFar.value).toBeNull();
  });
});
