// Foreground FCM listeners registered by the app (tests call them to "deliver" a push)
export const messageListeners = new Set();
const messaging = () => ({
    requestPermission: async () => 0,
    getToken: async () => null,
    onTokenRefresh: () => () => {},
    onMessage: (cb) => { messageListeners.add(cb); return () => messageListeners.delete(cb); },
});
messaging.AuthorizationStatus = {};
export default messaging;
