#!/usr/bin/env node
/**
 * Download official prayer timetables and store them as test fixtures.
 *
 *   LONDON_PRAYER_API_KEY=xxxx node scripts/prayer-times/fetch-fixtures.mjs [year]
 *
 * Sources (all published by, or mirroring, the official authority):
 *   - JAKIM e-Solat (Malaysia)            https://www.e-solat.gov.my
 *   - Diyanet İşleri Başkanlığı (Turkey)   via https://ezanvakti.emushaf.net (Diyanet mirror)
 *   - Kemenag / Bimas Islam (Indonesia)    via https://api.myquran.com (Kemenag mirror)
 *   - London Unified Prayer Timetable      https://www.londonprayertimes.com
 *
 * Output: scripts/prayer-times/fixtures/<source>.json
 * Each day row: [date, fajr, sunrise, dhuhr, asr, maghrib, isha, asrHanafi?]
 *
 * Re-run once a year (or when an authority changes its method) and then run
 * `node scripts/prayer-times/verify.mjs` to confirm the app still matches.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'fixtures');
const YEAR = Number(process.argv[2]) || new Date().getFullYear();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, { retries = 4, delay = 2500 } = {}) {
    for (let i = 0; i <= retries; i++) {
        try {
            const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (prayer-times-fixtures)' } });
            if (res.ok) return await res.json();
            if (res.status !== 429 && res.status < 500) throw new Error(`HTTP ${res.status}`);
        } catch (e) {
            if (i === retries) throw e;
        }
        await sleep(delay * (i + 1));
    }
    throw new Error(`Failed: ${url}`);
}

const hhmm = (s) => (s || '').slice(0, 5);
// e-Solat mixes English and Malay month abbreviations (Mac, Mei, Ogos, Okt, Dis).
const MONTHS = {
    Jan: 1, Feb: 2, Mar: 3, Mac: 3, Apr: 4, May: 5, Mei: 5, Jun: 6, Jul: 7,
    Aug: 8, Ogos: 8, Sep: 9, Oct: 10, Okt: 10, Nov: 11, Dec: 12, Dis: 12,
};
const pad = (n) => String(n).padStart(2, '0');

// Reference coordinates: the city centre the authority's zone is named after.
const JAKIM_ZONES = [
    { zone: 'WLY01', city: 'Kuala Lumpur', lat: 3.1390, lng: 101.6869, tz: 'Asia/Kuala_Lumpur' },
    { zone: 'JHR02', city: 'Johor Bahru', lat: 1.4927, lng: 103.7414, tz: 'Asia/Kuala_Lumpur' },
    { zone: 'PNG01', city: 'George Town', lat: 5.4141, lng: 100.3288, tz: 'Asia/Kuala_Lumpur' },
    { zone: 'KTN01', city: 'Kota Bharu', lat: 6.1254, lng: 102.2381, tz: 'Asia/Kuala_Lumpur' },
    { zone: 'PLS01', city: 'Kangar', lat: 6.4414, lng: 100.1986, tz: 'Asia/Kuala_Lumpur' },
    { zone: 'SBH07', city: 'Kota Kinabalu', lat: 5.9804, lng: 116.0735, tz: 'Asia/Kuching' },
    { zone: 'SWK08', city: 'Kuching', lat: 1.5535, lng: 110.3593, tz: 'Asia/Kuching' },
];

const DIYANET_DISTRICTS = [
    { id: 9541, city: 'Istanbul', lat: 41.0082, lng: 28.9784 },
    { id: 9206, city: 'Ankara', lat: 39.9334, lng: 32.8597 },
    { id: 9560, city: 'Izmir', lat: 38.4237, lng: 27.1428 },
    { id: 9225, city: 'Antalya', lat: 36.8969, lng: 30.7133 },
    { id: 9419, city: 'Edirne', lat: 41.6771, lng: 26.5557 },
    { id: 9905, city: 'Trabzon', lat: 41.0027, lng: 39.7168 },
    { id: 9451, city: 'Erzurum', lat: 39.9043, lng: 41.2679 },
    { id: 9930, city: 'Van', lat: 38.5012, lng: 43.3730 },
];

const KEMENAG_CITIES = [
    { id: '1301', city: 'Jakarta', lat: -6.2088, lng: 106.8456, tz: 'Asia/Jakarta' },
    { id: '1638', city: 'Surabaya', lat: -7.2575, lng: 112.7521, tz: 'Asia/Jakarta' },
    { id: '0228', city: 'Medan', lat: 3.5952, lng: 98.6722, tz: 'Asia/Jakarta' },
    { id: '0119', city: 'Banda Aceh', lat: 5.5483, lng: 95.3238, tz: 'Asia/Jakarta' },
    { id: '2622', city: 'Makassar', lat: -5.1477, lng: 119.4327, tz: 'Asia/Makassar' },
    { id: '3329', city: 'Jayapura', lat: -2.5337, lng: 140.7181, tz: 'Asia/Jayapura' },
];
const KEMENAG_MONTHS = [1, 3, 6, 9, 11];

async function fetchJakim() {
    const locations = [];
    for (const z of JAKIM_ZONES) {
        const data = await getJson(`https://www.e-solat.gov.my/index.php?r=esolatApi/takwimsolat&period=year&zone=${z.zone}`);
        const days = (data.prayerTime || [])
            .map((d) => {
                const [dd, mon, yyyy] = d.date.split('-');
                if (Number(yyyy) !== YEAR) return null;
                return [`${yyyy}-${pad(MONTHS[mon])}-${dd}`, hhmm(d.fajr), hhmm(d.syuruk), hhmm(d.dhuhr), hhmm(d.asr), hhmm(d.maghrib), hhmm(d.isha)];
            })
            .filter(Boolean);
        const hijri = (data.prayerTime || []).map((d) => {
            const [dd, mon, yyyy] = d.date.split('-');
            return Number(yyyy) === YEAR ? [`${yyyy}-${pad(MONTHS[mon])}-${dd}`, d.hijri] : null;
        }).filter(Boolean);
        locations.push({ city: `${z.city} (${z.zone})`, lat: z.lat, lng: z.lng, timezone: z.tz, days, hijri });
        console.log(`JAKIM ${z.zone}: ${days.length} days`);
        await sleep(500);
    }
    return { source: 'JAKIM e-Solat (Malaysia)', country: 'MY', school: 0, locations };
}

async function fetchDiyanet() {
    const locations = [];
    for (const d of DIYANET_DISTRICTS) {
        const data = await getJson(`https://ezanvakti.emushaf.net/vakitler/${d.id}`);
        const days = data.map((v) => {
            const [dd, mm, yyyy] = v.MiladiTarihKisa.split('.');
            return [`${yyyy}-${mm}-${dd}`, v.Imsak, v.Gunes, v.Ogle, v.Ikindi, v.Aksam, v.Yatsi];
        });
        locations.push({ city: d.city, lat: d.lat, lng: d.lng, timezone: 'Europe/Istanbul', days });
        console.log(`Diyanet ${d.city}: ${days.length} days`);
        await sleep(500);
    }
    return { source: 'Diyanet (Turkey)', country: 'TR', school: 0, locations };
}

async function fetchKemenag() {
    const locations = [];
    for (const c of KEMENAG_CITIES) {
        const days = [];
        for (const m of KEMENAG_MONTHS) {
            const data = await getJson(`https://api.myquran.com/v2/sholat/jadwal/${c.id}/${YEAR}/${pad(m)}`);
            for (const d of data.data.jadwal) {
                days.push([d.date, d.subuh, d.terbit, d.dzuhur, d.ashar, d.maghrib, d.isya]);
            }
            await sleep(1500); // the mirror rate-limits aggressively
        }
        locations.push({ city: c.city, lat: c.lat, lng: c.lng, timezone: c.tz, days });
        console.log(`Kemenag ${c.city}: ${days.length} days`);
    }
    return { source: 'Kemenag (Indonesia)', country: 'ID', school: 0, locations };
}

/** London API returns 12-hour clock values without am/pm. */
const londonTo24 = (value, prayer) => {
    let [h, m] = value.split(':').map(Number);
    if (prayer === 'dhuhr' && h < 10) h += 12;
    if (['asr', 'asr_2', 'magrib', 'isha'].includes(prayer) && h < 12) h += 12;
    return `${pad(h)}:${pad(m)}`;
};

async function fetchLondon() {
    const key = process.env.LONDON_PRAYER_API_KEY;
    if (!key) {
        console.warn('LONDON_PRAYER_API_KEY not set — skipping London');
        return null;
    }
    const names = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const days = [];
    for (const month of names) {
        const data = await getJson(`https://www.londonprayertimes.com/api/times/?format=json&key=${key}&year=${YEAR}&month=${month}`);
        for (const [date, t] of Object.entries(data.times)) {
            days.push([
                date,
                londonTo24(t.fajr, 'fajr'),
                londonTo24(t.sunrise, 'sunrise'),
                londonTo24(t.dhuhr, 'dhuhr'),
                londonTo24(t.asr, 'asr'),
                londonTo24(t.magrib, 'magrib'),
                londonTo24(t.isha, 'isha'),
                londonTo24(t.asr_2, 'asr_2'),
            ]);
        }
        await sleep(400);
    }
    console.log(`London: ${days.length} days`);
    return {
        source: 'London Unified Prayer Timetable',
        country: 'GB',
        school: 0,
        locations: [{ city: 'London', lat: 51.5074, lng: -0.1278, timezone: 'Europe/London', days }],
    };
}

mkdirSync(outDir, { recursive: true });
const jobs = { jakim: fetchJakim, diyanet: fetchDiyanet, kemenag: fetchKemenag, london: fetchLondon };
const only = process.argv[3];
for (const [name, fn] of Object.entries(jobs)) {
    if (only && only !== name) continue;
    try {
        const fixture = await fn();
        if (!fixture) continue;
        fixture.year = YEAR;
        fixture.fetchedAt = new Date().toISOString();
        writeFileSync(join(outDir, `${name}.json`), JSON.stringify(fixture));
    } catch (e) {
        console.error(`${name} failed:`, e.message);
        process.exitCode = 1;
    }
}
