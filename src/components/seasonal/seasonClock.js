/**
 * "Today" for the Ramadan / Eid features. Development builds can preview another date
 * (see useSeasonal: ajr://season-preview?date=2027-02-08); release builds always use
 * the real date.
 */
let previewDate = null;
const listeners = new Set();

export const seasonNow = () => (previewDate ? new Date(previewDate.getTime()) : new Date());
export const isPreviewing = () => !!previewDate;

/** Tell season screens to recalculate: a preview date or the Hijri correction changed. */
export const notifySeasonChange = () => {
    listeners.forEach((fn) => { try { fn(); } catch (e) { /* ignore listener errors */ } });
};

export const setSeasonPreview = (date) => {
    previewDate = __DEV__ && date ? date : null;
    notifySeasonChange();
};

/** Called when "today" for the seasons may have changed (preview date or Hijri correction). */
export const onSeasonPreviewChange = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};
