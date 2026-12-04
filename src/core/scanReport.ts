import { toLocalInput } from './dates';
import type { ParsedScan } from './pm5Parser';
import { formatTime } from './time';
import type { ExtraColumn, Workout, WorkoutRow } from './workout';

/**
 * A report of a wrong reading: what n:ergsnap read from the photos, and what the review table held when
 * the report was made, in the shape of the labelled test data (`testdata/*.json`), so a report can
 * become a test image. It leaves out everything that isn't on the monitor's screen: the workout's
 * name, notes, feeling, time of day and watch heart rate.
 */

export const REPORT_FORMAT = 'n-ergsnap-scan-report';

/** One photo in the report: its file in the archive, how it was read, and the text read from it. */
export interface ReportPhoto {
  file: string;
  engine: 'ppocr' | 'tesseract';
  /** Taken in the app's camera frame, so only the framed screen was read. */
  framed: boolean;
  text: string;
}

/** A row as the test data writes a lap, with the table's other columns; empty cells are left out. */
export interface ReportRow {
  time?: string;
  meters?: number;
  split?: string;
  rate?: number;
  heartRate?: number;
  watts?: number;
  calories?: number;
  rest?: true;
}

export interface ReportWorkout {
  /** `YYYY-MM-DD`, or null when the screen's date wasn't read. */
  date: string | null;
  splitDistance: 500 | 1000;
  dragFactor: number | null;
  lastColumn: ExtraColumn | null;
  summary: ReportRow;
  laps: ReportRow[];
}

export interface ReportDifference {
  /** Such as `summary.time` or `laps[2].meters`; `laps` alone when the number of laps differs. */
  field: string;
  read: string | number | boolean | null;
  table: string | number | boolean | null;
}

export interface ScanReport {
  format: typeof REPORT_FORMAT;
  version: 1;
  createdAt: string;
  userAgent: string;
  photos: ReportPhoto[];
  /** What the photos were read as, null when no results table was found. */
  read: (ReportWorkout & { summaryFromScreen: boolean }) | null;
  table: ReportWorkout;
  differences: ReportDifference[];
}

export function scanReport(input: {
  createdAt: Date;
  userAgent: string;
  photos: ReportPhoto[];
  read: ParsedScan | null;
  workout: Workout;
  extraColumn: ExtraColumn | null;
}): ScanReport {
  const { read, workout } = input;
  const readWorkout = read && {
    date: read.date ? `${read.date.year}-${pad(read.date.month)}-${pad(read.date.day)}` : null,
    splitDistance: read.splitDistance,
    dragFactor: read.dragFactor,
    lastColumn: read.extraColumn,
    summaryFromScreen: read.summaryFromScreen,
    summary: reportRow(read.summary),
    laps: read.rows.map(reportRow),
  };
  const table: ReportWorkout = {
    date: toLocalInput(workout.startTime).slice(0, 10),
    splitDistance: workout.splitDistance,
    dragFactor: workout.dragFactor,
    lastColumn: input.extraColumn,
    summary: reportRow(workout.summary),
    laps: workout.rows.map(reportRow),
  };
  return {
    format: REPORT_FORMAT,
    version: 1,
    createdAt: input.createdAt.toISOString(),
    userAgent: input.userAgent,
    photos: input.photos,
    read: readWorkout,
    table,
    differences: readWorkout ? differences(readWorkout, table) : [],
  };
}

function reportRow(row: WorkoutRow): ReportRow {
  const out: ReportRow = {};
  if (row.durationDs !== null) out.time = formatTime(row.durationDs);
  if (row.distanceM !== null) out.meters = row.distanceM;
  if (row.splitDs !== null) out.split = formatTime(row.splitDs);
  if (row.rate !== null) out.rate = row.rate;
  if (row.heartRate !== null) out.heartRate = row.heartRate;
  if (row.watts !== null) out.watts = row.watts;
  if (row.calories !== null) out.calories = row.calories;
  if (row.isRest) out.rest = true;
  return out;
}

const ROW_FIELDS = ['time', 'meters', 'split', 'rate', 'heartRate', 'watts', 'calories', 'rest'] as const;
const WORKOUT_FIELDS = ['date', 'splitDistance', 'dragFactor', 'lastColumn'] as const;

/** Every field the table changed from what was read. Laps are compared by position, as far as both go. */
function differences(read: ReportWorkout, table: ReportWorkout): ReportDifference[] {
  const out: ReportDifference[] = [];
  const add = (field: string, a: ReportDifference['read'] | undefined, b: ReportDifference['table'] | undefined) => {
    if ((a ?? null) !== (b ?? null)) out.push({ field, read: a ?? null, table: b ?? null });
  };
  for (const key of WORKOUT_FIELDS) add(key, read[key], table[key]);
  for (const key of ROW_FIELDS) add(`summary.${key}`, read.summary[key], table.summary[key]);
  add('laps', read.laps.length, table.laps.length);
  for (let i = 0; i < Math.min(read.laps.length, table.laps.length); i++) {
    for (const key of ROW_FIELDS) add(`laps[${i}].${key}`, read.laps[i]![key], table.laps[i]![key]);
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `n-ergsnap-report-20261203-2105.zip`, from when the report was made. */
export function reportFileName(createdAt: Date): string {
  return `n-ergsnap-report-${toLocalInput(createdAt).replace(/-/g, '').replace('T', '-').replace(':', '')}.zip`;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

/** `photo-1.jpg`: the photo's place in scan order, starting at 1, and an extension for its type. */
export function photoFileName(index: number, type: string): string {
  return `photo-${index + 1}.${EXTENSIONS[type] ?? 'img'}`;
}
