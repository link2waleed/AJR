// Offline-style reverse geocoder for the test locations.
const PLACES = [
    { lat: [51, 52], city: 'London', country: 'United Kingdom', isoCountryCode: 'GB' },
    { lat: [24, 25.5], city: 'Karachi', country: 'Pakistan', isoCountryCode: 'PK' },
    { lat: [40, 41], city: 'New York', country: 'United States', isoCountryCode: 'US' },
];
exports.reverseGeocodeAsync = async ({ latitude }) => {
    const p = PLACES.find((x) => latitude > x.lat[0] && latitude < x.lat[1]);
    return p ? [{ city: p.city, country: p.country, isoCountryCode: p.isoCountryCode }] : [];
};

// Controllable GPS for start-up tests (permission, fix, how long a fix takes)
exports.Accuracy = { Balanced: 3, High: 4 };
exports.__gps = { permission: 'granted', coords: null, delayMs: 0, calls: 0 };
exports.getForegroundPermissionsAsync = async () => ({ status: exports.__gps.permission });
exports.requestForegroundPermissionsAsync = async () => ({ status: exports.__gps.permission });
exports.getCurrentPositionAsync = async () => {
    exports.__gps.calls++;
    if (exports.__gps.delayMs) await new Promise((r) => setTimeout(r, exports.__gps.delayMs));
    if (!exports.__gps.coords) throw new Error('no fix');
    return { coords: { ...exports.__gps.coords } };
};
exports.getLastKnownPositionAsync = async () => null;
