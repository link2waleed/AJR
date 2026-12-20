// Same values as expo-notifications
export const AndroidImportance = { UNKNOWN: 0, UNSPECIFIED: 1, NONE: 2, MIN: 3, LOW: 4, DEFAULT: 5, HIGH: 6, MAX: 7 };
export const SchedulableTriggerInputTypes = { DATE: 'date', DAILY: 'daily' };
export const scheduled = [];
export const channels = new Map();
// What the app asks for when a notification arrives while it is open
export let notificationHandler = null;
export const setNotificationHandler = (h) => { notificationHandler = h; };
// What the phone's settings say (tests change it)
export const permission = { status: 'granted', ios: { allowsAlert: true } };
export const getPermissionsAsync = async () => JSON.parse(JSON.stringify(permission));
export const requestPermissionsAsync = async () => ({ status: 'granted' });
export const deleteNotificationChannelAsync = async (id) => { channels.delete(id); };
export const setNotificationChannelAsync = async (id, config) => { channels.set(id, config); };
export const getNotificationChannelAsync = async (id) => channels.get(id);
let nextId = 1;
export const getAllScheduledNotificationsAsync = async () =>
    scheduled.map((n) => ({ identifier: n.identifier, content: n.content, trigger: n.trigger }));
export const cancelScheduledNotificationAsync = async (identifier) => {
    const i = scheduled.findIndex((n) => n.identifier === identifier);
    if (i >= 0) scheduled.splice(i, 1);
};
export const scheduleNotificationAsync = async (request) => {
    const identifier = String(nextId++);
    scheduled.push({ ...request, identifier });
    return identifier;
};
