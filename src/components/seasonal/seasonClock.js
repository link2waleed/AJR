/**
 * "Today" for the Ramadan / Eid features. Development builds can preview another date
 * (see useSeasonal: ajr://season-preview?date=2027-02-08); release builds always use
 * the real date.
 */
let previewDate = null;
const listeners = new Set();

export const seasonNow = () => (previewDate ? new Date(previewDate.getTime()) : new Date());
export const isPreviewing = () => !!previewDate;

export const setSeasonPreview = (date) => {
    previewDate = __DEV__ && date ? date : null;
    listeners.forEach((fn) => fn());
};

export const onSeasonPreviewChange = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};
