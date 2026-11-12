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
