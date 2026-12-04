import { describe, expect, it } from 'vitest';
import { parsePm5Text } from './pm5Parser';
import { photoFileName, reportFileName, scanReport, type ReportPhoto } from './scanReport';
import { newWorkout, type Workout } from './workout';

const TEXT = `Nov 16 2026
Drag Factor: 125
time meter /500m s/m
7:30.0 2000 1:52.5 28
1:52.0 500 1:52.0 27
1:53.0 1000 1:53.0 28
1:52.5 1500 1:52.5 28
1:52.5 2000 1:52.5 29`;

const photos: ReportPhoto[] = [{ file: 'photo-1.jpg', engine: 'ppocr', framed: true, text: TEXT }];
const createdAt = new Date(2026, 11, 3, 21, 5);

/** The workout as the scan opened it on the review screen. */
function scanned(): { read: NonNullable<ReturnType<typeof parsePm5Text>>; workout: Workout } {
  const read = parsePm5Text(TEXT)!;
  const workout: Workout = {
    ...newWorkout(),
    startTime: new Date(2026, 10, 16, 18, 42),
    splitDistance: read.splitDistance,
    dragFactor: read.dragFactor,
    summary: structuredClone(read.summary),
    rows: structuredClone(read.rows),
  };
  return { read, workout };
}

describe('scanReport', () => {
  it('writes what was read and what the table holds the way the test data writes a workout', () => {
    const { read, workout } = scanned();
    const report = scanReport({ createdAt, userAgent: 'Phone', photos, read, workout, extraColumn: null });
    expect(report).toMatchObject({ format: 'n-ergsnap-scan-report', version: 1, userAgent: 'Phone', photos });
    expect(report.table).toEqual({
      date: '2026-11-16',
      splitDistance: 500,
      dragFactor: 125,
      lastColumn: null,
      summary: { time: '7:30.0', meters: 2000, split: '1:52.5', rate: 28 },
      laps: [
        { time: '1:52.0', meters: 500, split: '1:52.0', rate: 27 },
        { time: '1:53.0', meters: 500, split: '1:53.0', rate: 28 },
        { time: '1:52.5', meters: 500, split: '1:52.5', rate: 28 },
        { time: '1:52.5', meters: 500, split: '1:52.5', rate: 29 },
      ],
    });
    expect(report.read).toEqual({ ...report.table, summaryFromScreen: true });
    expect(report.differences).toEqual([]);
  });

  it('lists every field the table changed, and a changed number of laps', () => {
    const { read, workout } = scanned();
    workout.rows[1]!.durationDs = 1131;
    workout.rows[2]!.rate = null;
    workout.rows.push({ ...workout.rows[3]!, isRest: true });
    workout.summary.heartRate = 151;
    workout.splitDistance = 1000;
    const report = scanReport({ createdAt, userAgent: '', photos, read, workout, extraColumn: 'heartRate' });
    expect(report.differences).toEqual([
      { field: 'splitDistance', read: 500, table: 1000 },
      { field: 'lastColumn', read: null, table: 'heartRate' },
      { field: 'summary.heartRate', read: null, table: 151 },
      { field: 'laps', read: 4, table: 5 },
      { field: 'laps[1].time', read: '1:53.0', table: '1:53.1' },
      { field: 'laps[2].rate', read: 28, table: null },
    ]);
    expect(report.table.laps[4]).toMatchObject({ rest: true });
  });

  it('reports a photo nothing was read from, with the table as it was filled in by hand', () => {
    const workout: Workout = { ...newWorkout(), startTime: new Date(2026, 10, 16, 7, 0) };
    workout.summary.durationDs = 12000;
    const report = scanReport({ createdAt, userAgent: '', photos, read: null, workout, extraColumn: null });
    expect(report.read).toBeNull();
    expect(report.differences).toEqual([]);
    expect(report.table.summary).toEqual({ time: '20:00.0' });
  });

  it('leaves out what is not on the monitor: name, notes, feeling, time of day and watch heart rate', () => {
    const { read, workout } = scanned();
    Object.assign(workout, { name: 'Tuesday 2k', notes: 'felt ill', feeling: 2, heartRates: [120, 121] });
    const json = JSON.stringify(scanReport({ createdAt, userAgent: '', photos, read, workout, extraColumn: null }));
    for (const secret of ['Tuesday 2k', 'felt ill', 'feeling', '121', '18:42']) expect(json).not.toContain(secret);
  });
});

describe('report file names', () => {
  it('names the archive after when the report was made', () => {
    expect(reportFileName(createdAt)).toBe('n-ergsnap-report-20261203-2105.zip');
  });

  it('numbers photos in scan order with an extension for their type', () => {
    expect(photoFileName(0, 'image/jpeg')).toBe('photo-1.jpg');
    expect(photoFileName(1, 'image/png')).toBe('photo-2.png');
    expect(photoFileName(2, '')).toBe('photo-3.img');
  });
});
