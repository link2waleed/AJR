export const Platform = { get OS() { return globalThis.__platform || 'android'; } };
export const AppState = { addEventListener: () => ({ remove() {} }), currentState: 'active' };
// Native widget bridge (Android): records the JSON the app hands to the widgets.
export const widgetPayloads = [];
export const NativeModules = {
    AJRWidgetBridge: {
        setWidgetData: (json) => { widgetPayloads.push(JSON.parse(json)); },
        reloadWidgets: () => {},
    },
};
