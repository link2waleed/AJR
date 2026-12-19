#!/usr/bin/env node
/**
 * Builds src/data/hadiths.json, the bundled "Hadith of the Day" collection.
 *
 *   npm run build:hadiths                     # rebuild the JSON
 *   npm run build:hadiths -- --csv out.csv    # also write a review sheet
 *
 * Source: Sahih al-Bukhari and Sahih Muslim (every hadith in both is sahih),
 * English + Arabic, from github.com/fawazahmed0/hadith-api, which is released
 * into the public domain (Unlicense). The result is bundled in the app, so it
 * needs no network and keeps working even if that project goes away.
 *
 * Selection (automatic, then reviewed by the client):
 *  - only direct sayings of the Prophet ﷺ, short enough for the Home card;
 *  - no duplicates: one hadith per reference number, and the same saying
 *    reported through another chain (or in both books) is kept only once;
 *  - topics that read badly out of context on a daily card are left out;
 *  - general hadiths are scored for everyday guidance (character, worship,
 *    mercy, charity, du'a…) and the best ones kept;
 *  - a separate Ramadan set (fasting, night prayer, Laylat al-Qadr, i'tikaf),
 *    shown instead of the general set during Ramadan.
 *
 * References match sunnah.com: Bukhari by its standard number, Muslim by the
 * standard (Abdul Baqi) number plus the narration letter, e.g. "Sahih Muslim 1080c".
 *
 * To hand-pick: add hadith ids (e.g. "bukhari-2014") to EXCLUDE / INCLUDE.
 * `--pairs` prints the near-duplicates that were dropped, for checking.
 */

import { writeFileSync } from 'node:fs';

const CDN = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions';
const OUT = new URL('../src/data/hadiths.json', import.meta.url);
const GENERAL_LIMIT = 400; // over a year without a repeat, with room for removals after review
const RAMADAN_LIMIT = 150; // five Ramadans without a repeat
const MIN_SCORE = Number(process.env.MIN_SCORE || 2); // how clearly a general hadith is everyday guidance

// Hand-picked overrides after review
const EXCLUDE = new Set([
    // Context a daily card can't give (Hajj rulings, battles, marriage, rulers, trade rules, naming)
    'muslim-2934', 'bukhari-2839', 'bukhari-2971', 'bukhari-5081', 'bukhari-7222', 'muslim-3547',
    'muslim-5686', 'muslim-3903', 'muslim-3853', 'muslim-5597', 'bukhari-3509', 'muslim-412',
    // Only points back to "the previous hadith"
    'muslim-2568',
    // Same saying as one already in the list, in another translation (topic filters above catch the rest)
    'bukhari-2373', 'bukhari-1480', 'bukhari-2055', 'bukhari-5023', 'muslim-6975', 'bukhari-246',
    'bukhari-6189', 'muslim-5933', 'bukhari-1471',
]);
const INCLUDE = new Set([]);

const COLLECTIONS = {
    bukhari: { title: 'Sahih al-Bukhari', ramadanBooks: new Set([30, 31, 32, 33]) },
    muslim: { title: 'Sahih Muslim', ramadanBooks: new Set([13, 14]) },
};

// Must quote the Prophet ﷺ directly
const DIRECT_SAYING = /(\(ﷺ\)|\(ﷺ\))[^.]{0,40}?\b(said|saying|says)\b/i;
const NOT_STANDALONE = /similar|same as|the same|this hadith|another chain|chain of transmitters|slight variation|transmitted|with this addition|the rest of the hadith|as above|above narration|made no mention|did not say:|narrated (by|through)|on the authority of .* through/i;
// Topics that need context a single daily card can't give
const AVOID = new RegExp([
    'jihad', 'fight', 'kill', '\\bwar', 'battle', 'slave', 'captive', 'menstru', 'sexual', 'intercourse', 'adulter',
    'fornicat', 'flog', 'stoned', 'stoning', 'amputat', 'urin', 'feces', 'stool', 'blood', 'circumcis', '\\bbeat', 'curse',
    '\\bjew', 'christian', 'polythe', 'apostat', 'slay', 'sword', 'booty', 'spoils', 'raid', 'expedition', 'naked',
    'private parts', 'semen', '\\bsex', 'lashes', 'punish', 'dog', '\\bpig', 'swine', 'wine', 'alcohol', 'kafir', 'infidel',
    'unbeliev', 'disbeliev', 'hypocrit', 'enemy', 'army', 'arrow', 'spear', 'corpse', '\\bwom[ae]n', 'husband', '\\bwi(fe|ves)',
    'mahram', 'bani israel', '\\beve\\b', 'shroud', 'dajjal', 'antichrist', 'satan', 'devil', 'magic', 'sorcer', 'snake',
    'lizard', 'idol', 'tribe', 'kiss', '\\bvow', 'expiation', 'divorce', 'inherit', 'debt', 'usury', 'interest',
    '\\bdie', '\\bdies\\b', '\\bdied', 'dying', 'death', '\\bdead', 'martyr', 'plague', 'disease', 'drown', 'grave', 'funeral', 'burn',
    // rulings on trade, marriage and dress that need a scholar's context
    'life grant', 'garment', 'suckl', 'shighar', 'wasq', 'dinar', 'trader', 'fruits', '\\boath', 'land', 'cultivat', 'foodgrain',
    'intestin', 'misbeliev', 'khuza', 'luha[iy]', 'servants as', '\\bkarm\\b', 'sunrise or sunset', 'mens[ e]', 'meanses',
    'defecat', 'lavator', 'privy', 'deceased', "fara'id", '\\bwala\\b', 'stabb', 'denies his father',
    "'azl", '\\bazl\\b', 'monthly period', 'previous hadith', 'ghazwa', "in allah's cause", 'marriage',
    'gave a horse', 'donated a horse', 'twelve muslim rulers', 'obey him', 'listen to the ruler', 'kuniya', 'kunya',
    'nabidh', 'its roots', 'graft', 'mosquito', 'lot\\.', 'prison',
].join('|'), 'i');
// Everyday guidance the client wants on the dashboard
const GOOD = [
    [/\b(best|better) (of|among|deed|thing)/i, 3], [/allah loves|beloved to allah|most beloved/i, 3],
    [/\bwhoever\b|\bhe who\b/i, 1], [/reward|forgiven|forgive|mercy|merciful/i, 2], [/paradise|jannah/i, 1],
    [/charity|sadaqa|give|generous|gift/i, 2], [/kind|gentle|smile|good (word|manners|character|deed)|character|manners/i, 3],
    [/patien|grateful|gratitude|thank/i, 2], [/pray|prayer|salat|remember(ing)? allah|dhikr|glorif|du'?a|supplicat/i, 2],
    [/neighbou?r|parent|mother|father|orphan|brother|neighbor/i, 2], [/truth|honest|trust/i, 2],
    [/qur'?an|recit/i, 2], [/heart|intention|deeds are/i, 2], [/easy|ease|moderat/i, 2], [/knowledge|learn/i, 2],
    [/fast(ing|s)?\b/i, 1], [/repent/i, 2], [/humble|humility|modest/i, 2],
];
const RAMADAN_TOPIC = /ramadan|fast|sahur|suhur|iftar|night of qadr|qadr|i'?tikaf|last ten nights|tarawih|taraweeh|pray(ed|s|ing)? at night/i;
const RAMADAN_AVOID = /jihad|fight|kill|battle|slave|intercourse|sexual|menstru|semen|wife|wives|kiss|vow|expiation|journey|travel|ashura|camel|horse|blood|cupping|\bdied?\b|death|dead/i;

const fetchEdition = async (name) => {
    const res = await fetch(`${CDN}/${name}.min.json`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    return res.json();
};

/** The Prophet's words (the quoted matn) when the Arabic has a clear quote, else the full text. */
const arabicMatn = (text) => {
    const clean = text.replace(/‏/g, '').replace(/\s+/g, ' ').trim();
    const first = clean.indexOf('"');
    const last = clean.lastIndexOf('"');
    if (first >= 0 && last > first) {
        const quoted = clean.slice(first + 1, last).trim();
        if (quoted.length >= 30) return quoted;
    }
    return clean;
};

// Typing mistakes in the source translations (checked by hand)
const SPELLING = [
    [/\bAbbis\b/g, 'Abbas'], [/\bAUah\b/g, 'Allah'], [/\bAbduUah\b/g, 'Abdullah'], [/\bAnsiri\b/g, 'Ansari'], [/\bAnsr\b/g, 'Ansar'],
    [/\bcatarrah\b/g, 'catarrh'], [/\bdecions\b/g, 'decisions'], [/\bExated\b/g, 'Exalted'], [/\bexplation\b/g, 'expiation'],
    [/\bAbu Hara?ira\b|\bAbu Huraim\b/g, 'Abu Huraira'], [/\bKhuzaIi\b/g, "Khuza'i"], [/\bMahammad\b/g, 'Muhammad'],
    [/\bMeasenger\b/g, 'Messenger'], [/\bMasriq\b/g, 'Masruq'], [/\bpenitant\b/g, 'penitent'], [/\brepotted\b/g, 'reported'],
    [/\bthein\b/g, 'them'], [/\bwno\b/g, 'who'], [/\bane\b/g, 'and'], [/\bSalid\b/g, "Sa'id"], [/\bShibab\b/g, 'Shihab'],
    [/\bretreates\b/g, 'retreats'], [/\bQar'an\b|\bQur'un\b/g, "Qur'an"], [/\bI bn juraij\b/g, 'Ibn Juraij'],
    [/\bSura Iii\b/g, 'Sura lii'], [/\bsuch-andsuch\b/g, 'such-and-such'], [/\bshowerted\b/g, 'showered'], [/\bKbudri\b/g, 'Khudri'], [/\bremind ed\b/g, 'reminded'],
    [/([a-z])- ([a-z])/g, '$1$2'], // words split across a line in print: "recita- tion"
];

// The source drops the final full stop and closing quote: "…should take a bath"
const finish = (t) => {
    const ended = t.replace(/[\s,;:]+$/, '');
    if (/[.!?]["')]*$/.test(ended)) return ended;
    return (ended.split('"').length - 1) % 2 ? `${ended}."` : `${ended}.`;
};
// The Arabic still starts with the chain of narrators ("haddathana…") when the source
// has no quote marks around the Prophet's words; those aren't shown on the daily card
const NARRATOR_CHAIN = /(^|\s)(حدثنا|حدثني|أخبرنا|أخبرني|اخبرنا|اخبرني)\s/;
const hasNarratorChain = (arabic) => NARRATOR_CHAIN.test(arabic.replace(/[\u064B-\u0652\u0670\u0640]/g, ''));

const tidyEnglish = (text) => finish(SPELLING.reduce((t, [re, to]) => t.replace(re, to), text)
    .replace(/\s+/g, ' ')
    .replace(/:(?=\S)/, ': ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim());

const score = (t) => GOOD.reduce((sum, [re, pts]) => sum + (re.test(t) ? pts : 0), 0);

// "Sahih Muslim 1080c": the source numbers narrations 1080.03 for the third under 1080
const muslimReference = (arabicnumber) => {
    const [whole, part] = String(arabicnumber ?? '').split('.');
    if (!/^\d+$/.test(whole || '')) return null;
    const sub = Number(part || 0);
    return sub > 0 && sub <= 26 ? `${whole}${String.fromCharCode(96 + sub)}` : whole;
};

// Words of the Prophet's saying, for spotting the same saying reported twice
const STOP = new Set('the and that who his him you your will with for not are was has have had this they them their from when then which there what were one any shall would allah messenger prophet said saying says reported narrated apostle upon peace him her she its into than all but out been also those these him'.split(' '));
const stem = (w) => (/^jumu'?a/.test(w) ? 'friday' : w.length > 4 ? w.replace(/(ings?|ed|es|s)$/, '') : w);
const sayingWords = (english) => {
    const at = english.search(DIRECT_SAYING);
    const saying = at >= 0 ? english.slice(at).replace(DIRECT_SAYING, '') : english;
    return new Set((saying.toLowerCase().match(/[a-z']{3,}/g) || []).map((w) => w.replace(/'/g, '')).filter((w) => !STOP.has(w)).map(stem));
};
const common = (a, b) => {
    let both = 0;
    for (const w of a) if (b.has(w)) both++;
    return both;
};
const overlap = (a, b) => common(a, b) / (a.size + b.size - common(a, b));
// The Arabic wording is shared between the books even when the English translators differ
const ARABIC_STOP = new Set('حدثنا اخبرنا حدثني اخبرني عن قال قالت رسول الله صلي عليه وسلم النبي ان من في ما لا علي الي ثم يقول وهو هو هي كان ابي ابو ابن بن رضي عنه عنها الذي التي ذلك هذا هذه'.split(' '));
const arabicWords = (arabic) => new Set((arabic
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .match(/[\u0621-\u064A]{3,}/g) || []).filter((w) => !ARABIC_STOP.has(w)));
const sameArabic = (a, b) => {
    const both = common(a, b);
    const smaller = Math.min(a.size, b.size);
    return both / (a.size + b.size - both) >= 0.5 || (smaller >= 6 && both / smaller >= 0.7);
};
const SAME_SAYING = Number(process.env.SAME_SAYING || 0.45);
// Sayings worded alike that are still different hadiths, e.g. "Whoever fasts Ramadan…",
// "Whoever prays its nights…" and "Whoever prays on Laylat al-Qadr… out of faith and hoping for reward"
const DISTINCT_TOPICS = [/\bfast/i, /qadr/i];
// …which in Arabic differ by one word: صام (fasted) / قام (stood in prayer) / القدر (al-Qadr)
const DISTINCT_ARABIC = ['صام', 'قام', 'القدر'];
const sameSaying = (a, b) => DISTINCT_TOPICS.every((re) => re.test(a.translation) === re.test(b.translation))
    && DISTINCT_ARABIC.every((w) => a.arabicWords.has(w) === b.arabicWords.has(w))
    && (overlap(a.words, b.words) >= SAME_SAYING || sameArabic(a.arabicWords, b.arabicWords));

// Small deterministic shuffle so consecutive days alternate books and topics
const seeded = (seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (list, seed) => {
    const rnd = seeded(seed);
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
};

const general = [];
const ramadan = [];
for (const [key, meta] of Object.entries(COLLECTIONS)) {
    const [eng, ara] = await Promise.all([fetchEdition(`eng-${key}`), fetchEdition(`ara-${key}`)]);
    const arabicByNumber = new Map(ara.hadiths.map((h) => [h.hadithnumber, h.text]));
    const seen = new Set();
    for (const h of eng.hadiths) {
        const id = `${key}-${h.hadithnumber}`;
        const english = tidyEnglish(h.text || '');
        const arabicFull = (arabicByNumber.get(h.hadithnumber) || '').trim();
        if (!english || !arabicFull || EXCLUDE.has(id)) continue;
        const dupKey = english.toLowerCase().replace(/\W/g, '').slice(-120);
        if (seen.has(dupKey)) continue;
        seen.add(dupKey);

        const forced = INCLUDE.has(id);
        if (!forced) {
            if (!DIRECT_SAYING.test(english) || NOT_STANDALONE.test(english)) continue;
            if (english.length < 90 || english.length > 420) continue;
        }
        const arabic = arabicMatn(arabicFull);
        if (!forced && (arabic.length > 700 || hasNarratorChain(arabic))) continue;

        // Muslim's own numbering differs from the sequential one; skip any without it
        const number = key === 'muslim' ? muslimReference(h.arabicnumber) : String(h.hadithnumber);
        if (!number) continue;
        const item = { id, source: `${meta.title} ${number}`, base: `${key}-${parseInt(number, 10)}`, translation: english, arabic };
        const isRamadan = (meta.ramadanBooks.has(h.reference?.book) || /ramadan/i.test(english)) && RAMADAN_TOPIC.test(english);

        if (isRamadan) {
            if (forced || !RAMADAN_AVOID.test(english)) ramadan.push({ ...item, score: score(english) + (/ramadan|qadr/i.test(english) ? 3 : 0) });
        } else if (forced || !AVOID.test(english)) {
            const s = score(english);
            if (forced || s >= MIN_SCORE) general.push({ ...item, score: forced ? 99 : s });
        }
    }
}

const showPairs = process.argv.includes('--pairs');
/** Best first; then one per reference number, and one per saying. */
const unique = (list, taken = new Set()) => {
    const kept = [];
    const bases = new Set(taken);
    for (const h of [...list].sort((a, b) => b.score - a.score || a.translation.length - b.translation.length)) {
        const words = sayingWords(h.translation);
        const arabicWordSet = arabicWords(h.arabic);
        if (INCLUDE.has(h.id)) { kept.push({ ...h, words, arabicWords: arabicWordSet }); bases.add(h.base); continue; }
        if (bases.has(h.base)) continue;
        const twin = kept.find((k) => sameSaying({ ...h, words, arabicWords: arabicWordSet }, k));
        if (twin) {
            if (showPairs) console.log(`  same saying: ${h.source} ≈ ${twin.source}\n    - ${h.translation.slice(0, 150)}\n    + ${twin.translation.slice(0, 150)}`);
            continue;
        }
        bases.add(h.base);
        kept.push({ ...h, words, arabicWords: arabicWordSet });
    }
    return kept;
};
const pick = (list, limit, seed, taken) => shuffle(unique(list, taken).slice(0, limit), seed);
const clean = (list) => list.map(({ score: _s, base: _b, words: _w, arabicWords: _a, ...rest }) => rest);
const ramadanPicked = pick(ramadan, RAMADAN_LIMIT, 30);
// A hadith number used in the Ramadan set is not used again in the general set
const generalPicked = pick(general, GENERAL_LIMIT, 7, new Set(ramadanPicked.map((h) => h.base)));

const result = {
    about: 'Sahih al-Bukhari and Sahih Muslim, English and Arabic. Source: github.com/fawazahmed0/hadith-api (public domain). Built by scripts/build-hadiths.mjs.',
    general: clean(generalPicked),
    ramadan: clean(ramadanPicked),
};
writeFileSync(OUT, `${JSON.stringify(result, null, 1)}\n`);
console.log(`✓ ${result.general.length} general and ${result.ramadan.length} Ramadan hadiths (from ${general.length} / ${ramadan.length} candidates) → src/data/hadiths.json`);

const csvAt = process.argv.indexOf('--csv');
if (csvAt > 0 && process.argv[csvAt + 1]) {
    const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const link = (source) => `https://sunnah.com/${source.startsWith('Sahih Muslim') ? 'muslim' : 'bukhari'}:${source.split(' ').pop()}`;
    const rows = [['set', 'id', 'source', 'sunnah.com', 'english', 'arabic', 'keep? (y/n)']];
    for (const [set, list] of [['ramadan', result.ramadan], ['general', result.general]]) {
        for (const h of list) rows.push([set, h.id, h.source, link(h.source), h.translation, h.arabic, 'y']);
    }
    writeFileSync(process.argv[csvAt + 1], `${rows.map((r) => r.map(cell).join(',')).join('\n')}\n`);
    console.log(`✓ review sheet → ${process.argv[csvAt + 1]}`);
}
