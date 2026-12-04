import { snackbar } from '@nickknissen/m3-vue/ui/snackbar';
import { computed } from 'vue';
import { isJpeg, withoutLocation } from '../core/photoLocation';
import { photoFileName, reportFileName, scanReport, type ReportPhoto } from '../core/scanReport';
import { writeZip } from '../core/zip';
import { saveFile, shareFile } from '../ui/saveFile';
import type { ReviewSession } from './useReviewSession';
import type { useScan } from './useScan';

/** Where a report goes: a new issue on the project's GitHub, with a template that asks for the file. */
export const REPORT_ISSUE_URL = 'https://github.com/nickknissen/n-ergsnap/issues/new?template=wrong-reading.md';

/**
 * Reporting a wrong reading: the photos the open workout was read from, the text read from each,
 * what they were read as and the values in the table now, in one ZIP file the person shares or
 * saves and attaches to a GitHub issue. Nothing is sent anywhere by the app itself.
 */
export function useScanReport(options: {
  scan: Pick<ReturnType<typeof useScan>, 'sources' | 'scanSoFar'>;
  review: Pick<ReviewSession, 'workout' | 'extraColumn'>;
  confirmDialog: (key: string) => Promise<boolean>;
  t: (key: string, params?: Record<string, unknown>) => string;
}) {
  const { scan: { sources, scanSoFar }, review: { workout, extraColumn }, confirmDialog, t } = options;
  const canReport = computed(() => sources.value.length > 0 && workout.value !== null);
  let reporting = false;

  async function reportFile(): Promise<File> {
    const createdAt = new Date();
    const files: { name: string; data: Uint8Array }[] = [];
    const photos: ReportPhoto[] = [];
    for (const [index, source] of sources.value.entries()) {
      const photo = await photoWithoutLocation(source.image);
      const file = photoFileName(index, photo.type);
      files.push({ name: file, data: photo.data });
      photos.push({ file, engine: source.engine, framed: source.framed, text: source.text });
    }
    const report = scanReport({
      createdAt,
      userAgent: navigator.userAgent,
      photos,
      read: scanSoFar.value,
      workout: workout.value!,
      extraColumn: extraColumn.value,
    });
    files.push({ name: 'report.json', data: new TextEncoder().encode(`${JSON.stringify(report, null, 2)}\n`) });
    return new File([writeZip(files, createdAt)], reportFileName(createdAt), { type: 'application/zip' });
  }

  async function report() {
    if (reporting || !canReport.value || !(await confirmDialog('report'))) return;
    reporting = true;
    try {
      const file = await reportFile();
      let handed = await shareFile(file);
      if (handed === 'unsupported') {
        handed = (await saveFile(file, { description: t('report.fileType'), extension: '.zip' })) === null ? 'cancelled' : 'shared';
      }
      if (handed === 'shared' && (await snackbar(t('report.ready'), { action: t('report.newIssue') })) === 'action') {
        window.open(REPORT_ISSUE_URL, '_blank', 'noopener');
      }
    } catch (error) {
      console.warn('Making the report failed', error);
      void snackbar(t('report.failed'));
    } finally {
      reporting = false;
    }
  }

  return { canReport, report };
}

/**
 * The photo's bytes without where it was taken. A JPEG keeps its exact bytes but for its location; anything
 * else, or a JPEG too odd to walk, is drawn again as a PNG, which keeps the pixels and drops all metadata.
 */
async function photoWithoutLocation(image: Blob): Promise<{ data: Uint8Array; type: string }> {
  const bytes = new Uint8Array(await image.arrayBuffer());
  if (isJpeg(bytes)) {
    try {
      return { data: withoutLocation(bytes), type: 'image/jpeg' };
    } catch (error) {
      console.warn('Redrawing the photo to remove its location', error);
    }
  }
  const bitmap = await createImageBitmap(image, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('The photo could not be drawn again');
  return { data: new Uint8Array(await png.arrayBuffer()), type: 'image/png' };
}
