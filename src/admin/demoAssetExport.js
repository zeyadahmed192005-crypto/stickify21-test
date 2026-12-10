import { createDemoAssetArchive } from '../data/demoAssetArchive.js';
import { isCurrentDemoAssetSource } from '../data/demoAssetSource.js';
import { collectEarlierDemoAssets } from '../data/earlierDemoAssets.js';

export function mountDemoAssetExport(root, verifySession) {
  if (!isCurrentDemoAssetSource()) return;
  const form = root.querySelector('form');
  const button = form.querySelector('button');
  const status = root.querySelector('[role=status]');
  const label = (en, ar) => document.documentElement.lang === 'ar' ? ar : en;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    try {
      if (!await verifySession()) return;
      status.textContent = label('Reading demo files in this browser…', 'جاري قراءة ملفات الديمو في المتصفح…');
      const { files, skipped } = await collectEarlierDemoAssets();
      if (!files.length) {
        status.textContent = label('No transferable demo files were found in this browser.', 'مفيش ملفات ديمو قابلة للنقل في المتصفح ده.');
        return;
      }
      const url = URL.createObjectURL(createDemoAssetArchive(files, location.origin));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'stickify21-demo-files.s21demo';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = label(`Exported ${files.length}. Could not read ${skipped}.`, `تم تصدير ${files.length}. تعذّرت قراءة ${skipped}.`);
    } catch {
      status.textContent = label('Could not export demo files from this browser.', 'تعذّر تصدير ملفات الديمو من المتصفح.');
    } finally {
      button.disabled = false;
    }
  });
  root.hidden = false;
}
