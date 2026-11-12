/**
 * Calculation methods and the country → method mapping.
 *
 * A prayer time is "correct" when it matches what the local religious
 * authority publishes, so each country is mapped to the convention its
 * authority (or most of its mosques) actually uses. Users can override the
 * automatic choice in Settings → Calculation Method.
 *
 * Methods marked `verified` are checked against official published
 * timetables by scripts/prayer-times/verify.mjs.
 */

import { CalculationMethod, CalculationParameters, Rounding } from 'adhan';

const custom = (fajrAngle, ishaAngle, { ishaInterval = 0, maghribAngle = 0, adjustments = {}, rounding } = {}) => {
    const params = new CalculationParameters('Other', fajrAngle, ishaAngle, ishaInterval, maghribAngle);
    params.methodAdjustments = { ...params.methodAdjustments, ...adjustments };
    if (rounding) params.rounding = rounding;
    return params;
};

/**
 * key → definition. `build()` returns fresh adhan CalculationParameters.
 * Keys are persisted in storage — never rename one.
 */
export const METHODS = {
    MWL: {
        label: 'Muslim World League',
        region: 'Europe, Far East, parts of the Americas',
        build: () => CalculationMethod.MuslimWorldLeague(),
    },
    ISNA: {
        label: 'Islamic Society of North America (ISNA)',
        region: 'USA, Canada',
        build: () => CalculationMethod.NorthAmerica(),
    },
    MOONSIGHTING: {
        label: 'Moonsighting Committee Worldwide',
        region: 'Many mosques in North America and the UK',
        build: () => CalculationMethod.MoonsightingCommittee(),
    },
    EGYPTIAN: {
        label: 'Egyptian General Authority of Survey',
        region: 'Egypt, Sudan, Levant, parts of Africa',
        build: () => CalculationMethod.Egyptian(),
    },
    KARACHI: {
        label: 'University of Islamic Sciences, Karachi',
        region: 'Pakistan, India, Bangladesh, Afghanistan',
        build: () => CalculationMethod.Karachi(),
    },
    UMM_AL_QURA: {
        label: 'Umm al-Qura University, Makkah',
        region: 'Saudi Arabia (Isha 90 min after Maghrib, 120 in Ramadan)',
        build: () => CalculationMethod.UmmAlQura(),
        ramadanIshaInterval: 120,
    },
    DUBAI: {
        label: 'Dubai (UAE)',
        region: 'United Arab Emirates',
        build: () => CalculationMethod.Dubai(),
    },
    KUWAIT: {
        label: 'Kuwait',
        region: 'Kuwait',
        build: () => CalculationMethod.Kuwait(),
    },
    QATAR: {
        label: 'Qatar',
        region: 'Qatar',
        build: () => CalculationMethod.Qatar(),
    },
    GULF: {
        label: 'Gulf Region',
        region: 'Bahrain, Oman',
        build: () => custom(19.5, 0, { ishaInterval: 90 }),
    },
    SINGAPORE: {
        label: 'Majlis Ugama Islam Singapura (MUIS)',
        region: 'Singapore',
        build: () => CalculationMethod.Singapore(),
    },
    JAKIM: {
        label: 'JAKIM (Malaysia)',
        region: 'Malaysia, Brunei',
        verified: true,
        // JAKIM's published e-Solat tables correspond to Fajr 18° / Isha 18°
        // (not the 20° often assumed) plus ~1-2 min ihtiyat. Fitted against
        // 2,555 official zone-days: 92-94% within ±1 min, ~100% within ±2 min.
        build: () => custom(18, 18, { adjustments: { fajr: 1, sunrise: -1, dhuhr: 2, asr: 1, maghrib: 1, isha: 1 }, rounding: Rounding.Up }),
    },
    KEMENAG: {
        label: 'Kemenag (Indonesia)',
        region: 'Indonesia',
        verified: true,
        // Fajr 20° / Isha 18° plus Kemenag ihtiyat. Fitted against 912 official
        // city-days across all three Indonesian timezones: 100% within ±1 min.
        build: () => custom(20, 18, { adjustments: { fajr: 2, sunrise: -4, dhuhr: 3, asr: 2, maghrib: 3, isha: 2 }, rounding: Rounding.Up }),
    },
    DIYANET: {
        label: 'Diyanet İşleri Başkanlığı (Turkey)',
        region: 'Turkey',
        verified: true,
        // adhan's Turkey preset, with Asr +1 min more (Diyanet temkin), fitted
        // against official Diyanet tables: 100% within ±1 min.
        build: () => {
            const params = CalculationMethod.Turkey();
            params.methodAdjustments = { ...params.methodAdjustments, asr: params.methodAdjustments.asr + 1 };
            return params;
        },
    },
    TEHRAN: {
        label: 'Institute of Geophysics, University of Tehran',
        region: 'Iran',
        build: () => CalculationMethod.Tehran(),
    },
    FRANCE: {
        label: 'Union des Organisations Islamiques de France (12°)',
        region: 'France',
        build: () => custom(12, 12),
    },
    RUSSIA: {
        label: 'Spiritual Administration of Muslims of Russia',
        region: 'Russia',
        build: () => custom(16, 15),
    },
    MOROCCO: {
        label: 'Ministry of Habous and Islamic Affairs (Morocco)',
        region: 'Morocco',
        build: () => custom(19, 17),
    },
    ALGERIA: {
        label: 'Ministry of Religious Affairs (Algeria)',
        region: 'Algeria',
        build: () => custom(18, 17),
    },
    TUNISIA: {
        label: 'Ministry of Religious Affairs (Tunisia)',
        region: 'Tunisia',
        build: () => custom(18, 18),
    },
    JORDAN: {
        label: 'Ministry of Awqaf (Jordan)',
        region: 'Jordan, Palestine',
        build: () => custom(18, 18, { adjustments: { maghrib: 5 } }),
    },
};

export const DEFAULT_METHOD_KEY = 'MWL';

/** ISO 3166-1 alpha-2 → method key. Anything not listed uses MWL. */
export const COUNTRY_METHODS = {
    // North America
    US: 'ISNA', CA: 'ISNA',
    // South Asia
    PK: 'KARACHI', IN: 'KARACHI', BD: 'KARACHI', AF: 'KARACHI', NP: 'KARACHI', LK: 'KARACHI', MV: 'KARACHI',
    // Arabian Peninsula
    SA: 'UMM_AL_QURA', YE: 'UMM_AL_QURA',
    AE: 'DUBAI', KW: 'KUWAIT', QA: 'QATAR', BH: 'GULF', OM: 'GULF',
    // Levant / Iraq / North-East Africa
    EG: 'EGYPTIAN', SD: 'EGYPTIAN', SS: 'EGYPTIAN', LY: 'EGYPTIAN', SY: 'EGYPTIAN', LB: 'EGYPTIAN', IQ: 'EGYPTIAN',
    JO: 'JORDAN', PS: 'JORDAN',
    // Maghreb
    MA: 'MOROCCO', DZ: 'ALGERIA', TN: 'TUNISIA',
    // Turkey, Iran
    TR: 'DIYANET', IR: 'TEHRAN',
    // South-East Asia
    MY: 'JAKIM', BN: 'JAKIM', SG: 'SINGAPORE', ID: 'KEMENAG',
    // Europe with a dominant national convention
    FR: 'FRANCE', RU: 'RUSSIA',
    // UK & Ireland: Moonsighting Committee is by far the closest method to the
    // London Unified Prayer Timetable (Dhuhr/Maghrib exact, Fajr within ~±7 min
    // year-round, where MWL is off by up to an hour in summer).
    GB: 'MOONSIGHTING', IE: 'MOONSIGHTING',
};

/** Countries where the Hanafi Asr is the majority practice. */
export const HANAFI_COUNTRIES = new Set([
    'PK', 'IN', 'BD', 'AF', 'NP',
    'UZ', 'TJ', 'KG', 'KZ', 'TM',
]);

/**
 * Offline fallback when reverse geocoding is unavailable: IANA timezone →
 * country. Only needs to cover timezones whose country changes the method
 * or the Asr school.
 */
const TIMEZONE_COUNTRIES = {
    'Asia/Karachi': 'PK', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Dhaka': 'BD', 'Asia/Kabul': 'AF',
    'Asia/Kathmandu': 'NP', 'Asia/Katmandu': 'NP', 'Asia/Colombo': 'LK',
    'Asia/Riyadh': 'SA', 'Asia/Aden': 'YE', 'Asia/Dubai': 'AE', 'Asia/Kuwait': 'KW', 'Asia/Qatar': 'QA',
    'Asia/Bahrain': 'BH', 'Asia/Muscat': 'OM',
    'Africa/Cairo': 'EG', 'Africa/Khartoum': 'SD', 'Africa/Tripoli': 'LY', 'Asia/Damascus': 'SY', 'Asia/Beirut': 'LB',
    'Asia/Baghdad': 'IQ', 'Asia/Amman': 'JO', 'Asia/Gaza': 'PS', 'Asia/Hebron': 'PS',
    'Africa/Casablanca': 'MA', 'Africa/Algiers': 'DZ', 'Africa/Tunis': 'TN',
    'Europe/Istanbul': 'TR', 'Asia/Istanbul': 'TR', 'Asia/Tehran': 'IR',
    'Asia/Kuala_Lumpur': 'MY', 'Asia/Kuching': 'MY', 'Asia/Brunei': 'BN', 'Asia/Singapore': 'SG',
    'Asia/Jakarta': 'ID', 'Asia/Pontianak': 'ID', 'Asia/Makassar': 'ID', 'Asia/Ujung_Pandang': 'ID', 'Asia/Jayapura': 'ID',
    'Europe/Paris': 'FR', 'Europe/Moscow': 'RU', 'Europe/London': 'GB',
    'Asia/Tashkent': 'UZ', 'Asia/Samarkand': 'UZ', 'Asia/Dushanbe': 'TJ', 'Asia/Bishkek': 'KG',
    'Asia/Almaty': 'KZ', 'Asia/Ashgabat': 'TM',
    'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Phoenix': 'US',
    'America/Los_Angeles': 'US', 'America/Anchorage': 'US', 'America/Detroit': 'US', 'Pacific/Honolulu': 'US',
    'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA', 'America/Winnipeg': 'CA',
    'America/Halifax': 'CA', 'America/St_Johns': 'CA', 'America/Regina': 'CA', 'America/Montreal': 'CA',
    'US/Eastern': 'US', 'US/Central': 'US', 'US/Mountain': 'US', 'US/Pacific': 'US', 'Canada/Eastern': 'CA',
};

export const countryFromTimeZone = (timeZone) => TIMEZONE_COUNTRIES[timeZone] || null;

export const isValidMethodKey = (key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(METHODS, key);

export const recommendMethodKey = (countryCode) => {
    const cc = (countryCode || '').toUpperCase();
    return COUNTRY_METHODS[cc] || DEFAULT_METHOD_KEY;
};

/** 0 = Standard (Shafi, Maliki, Hanbali), 1 = Hanafi */
export const recommendSchool = (countryCode) => (HANAFI_COUNTRIES.has((countryCode || '').toUpperCase()) ? 1 : 0);

/** List for the settings picker. */
export const listMethods = () =>
    Object.entries(METHODS).map(([key, m]) => ({ key, label: m.label, region: m.region, verified: !!m.verified }));

export const HIGH_LATITUDE_RULES = {
    auto: { label: 'Automatic (recommended)', description: 'Middle of the night below 48°, one-seventh of the night above' },
    middleofthenight: { label: 'Middle of the night', description: 'Fajr/Isha no further than half the night from sunset/sunrise' },
    seventhofthenight: { label: 'One-seventh of the night', description: 'Fajr/Isha within 1/7 of the night (common in UK and Scandinavia)' },
    twilightangle: { label: 'Angle-based', description: 'Night portion proportional to the twilight angle' },
};

export const isValidHighLatitudeRule = (rule) => typeof rule === 'string' && Object.prototype.hasOwnProperty.call(HIGH_LATITUDE_RULES, rule);
