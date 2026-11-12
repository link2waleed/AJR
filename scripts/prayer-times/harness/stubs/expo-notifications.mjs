export const AndroidImportance = { MAX: 5, HIGH: 4, LOW: 2 };
export const SchedulableTriggerInputTypes = { DATE: 'date', DAILY: 'daily' };
export const scheduled = [];
export const channels = new Map();
export const setNotificationHandler = () => {};
export const getPermissionsAsync = async () => ({ status: 'granted' });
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
