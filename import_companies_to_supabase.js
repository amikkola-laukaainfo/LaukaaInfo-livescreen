#!/usr/bin/env node
/**
 * import_companies_to_supabase.js (Vaihe A1 – Turvallinen kertatuonti)
 *
 * Lukee live_companies.json ja temp_companies.json -tiedostot, normalisoi
 * tunnisteet ja täydentää public.companies-taulun perustiedot, median ja
 * nostokentät ylikirjoittamatta profiling_data-, subscription_tier-, status-
 * tai entity_tags-tietoja.
 *
 * Käyttö:
 *   set SUPABASE_URL=https://duxluwyqxvbmkkjzuzkz.supabase.co
 *   set SUPABASE_SERVICE_ROLE_KEY=...
 *   node import_companies_to_supabase.js --dry-run
 *   node import_companies_to_supabase.js
 */

const fs = require('fs');
const path = require('path');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DRY_RUN = process.argv.includes('--dry-run');

const LIVE_FILE = path.join(__dirname, 'live_companies.json');
const TEMP_FILE = path.join(__dirname, 'temp_companies.json');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function loadJsonResults(filePath, label) {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw);
    const list = Array.isArray(parsed) ? parsed : (parsed.results || []);
    return list.map((item) => ({ ...item, _sourceFile: label }));
}

function normalizeCompanyId(rawId) {
    const clean = String(rawId || '').trim();
    if (!clean) return '';
    if (clean.startsWith('company-') || UUID_RE.test(clean)) return clean;
    return `company-${clean}`;
}

function stripCompanyPrefix(rawId) {
    return String(rawId || '').trim().replace(/^company-/, '');
}

function isMaskedOffDescription(desc) {
    if (!desc) return false;
    return String(desc).includes('Yritys ei ole vielä aktivoinut tai päivittänyt omaa yritysesittelyään');
}

function parseNumeric(val) {
    if (val === null || val === undefined || val === '') return null;
    const cleaned = String(val).replace(',', '.').replace(/[^0-9.-]/g, '');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : null;
}

function parseBooleanFeatured(val) {
    const s = String(val || '').toLowerCase().trim();
    return s === 'yes' || s === 'true' || s === '1' || s === 'kyllä';
}

function parseTimestamp(val) {
    const s = String(val || '').trim();
    if (!s) return null;
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(s)) {
        const [d, m, y] = s.split('.');
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T23:59:59Z`;
    }
    const dt = new Date(s);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function normalizeMedia(c) {
    if (Array.isArray(c.media) && c.media.length > 0) {
        return c.media
            .filter((m) => m && m.url)
            .map((m) => ({
                type: m.type === 'video' ? 'video' : 'image',
                url: String(m.url).trim(),
            }));
    }
    if (Array.isArray(c.images) && c.images.length > 0) {
        return c.images
            .filter((u) => typeof u === 'string' && u.trim())
            .map((u) => ({ type: 'image', url: u.trim() }));
    }
    return [];
}

function buildSomeLinks(c, existingSomeLinks) {
    const base = existingSomeLinks && typeof existingSomeLinks === 'object' ? { ...existingSomeLinks } : {};
    const keys = ['facebook', 'instagram', 'linkedin', 'tiktok', 'whatsapp', 'mainoslinkit', 'rss', 'google_reviews_url'];
    for (const k of keys) {
        if (c[k] && String(c[k]).trim()) {
            base[k] = String(c[k]).trim();
        }
    }
    return base;
}

async function fetchExistingCompanies() {
    const url = `${SUPABASE_URL}/rest/v1/companies?select=id,name,nimi,osoite,puhelin,email,nettisivu,lat,lon,kategoria,alue_slug,kunta_slug,esittely,mainoslause,logo_url,media,some_links,featured_partner,featured_order,featured_until,karusellipaino,valid_until,palvelutapa,subscription_tier,status&limit=5000`;
    const res = await fetch(url, {
        headers: {
            apikey: SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
        },
    });
    if (!res.ok) throw new Error(`Haku epäonnistui (${res.status}): ${await res.text()}`);
    return await res.json();
}

async function upsertRow(row, isExisting) {
    if (DRY_RUN) return;
    if (isExisting) {
        const { id, ...patch } = row;
        const res = await fetch(`${SUPABASE_URL}/rest/v1/companies?id=eq.${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: {
                apikey: SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
                'Content-Type': 'application/json',
                Prefer: 'return=minimal',
            },
            body: JSON.stringify(patch),
        });
        if (!res.ok) throw new Error(`PATCH epäonnistui (${res.status}): ${await res.text()}`);
    } else {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/companies`, {
            method: 'POST',
            headers: {
                apikey: SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
                'Content-Type': 'application/json',
                Prefer: 'return=minimal',
            },
            body: JSON.stringify(row),
        });
        if (!res.ok) throw new Error(`INSERT epäonnistui (${res.status}): ${await res.text()}`);
    }
}

async function main() {
    if (!DRY_RUN && !SERVICE_ROLE_KEY) {
        console.error('❌ Aseta SUPABASE_SERVICE_ROLE_KEY ympäristömuuttujaan tai aja --dry-run.');
        process.exit(1);
    }

    const liveList = loadJsonResults(LIVE_FILE, 'live_companies.json');
    const tempList = loadJsonResults(TEMP_FILE, 'temp_companies.json');

    // Yhdistetään lähteet: live_companies.json ensisijaisena, temp_companies.json täydentää puuttuvat
    const mergedMap = new Map();
    const conflicts = [];

    for (const item of [...liveList, ...tempList]) {
        const cid = normalizeCompanyId(item.id);
        if (!cid) continue;
        if (!mergedMap.has(cid)) {
            mergedMap.set(cid, item);
        } else {
            const prev = mergedMap.get(cid);
            const prevName = String(prev.nimi || prev.name || '').trim();
            const currName = String(item.nimi || item.name || '').trim();
            if (prevName && currName && prevName.toLowerCase() !== currName.toLowerCase()) {
                conflicts.push({
                    id: cid,
                    reason: `Eri nimi lähteissä: "${prevName}" (${prev._sourceFile}) vs "${currName}" (${item._sourceFile})`,
                });
            }
        }
    }

    const existingRows = SERVICE_ROLE_KEY ? await fetchExistingCompanies() : [];
    const existingById = new Map(existingRows.map((r) => [String(r.id), r]));

    const report = {
        totalSource: mergedMap.size,
        inserted: 0,
        updated: 0,
        skippedMaskedOrConflict: 0,
        conflicts,
        errors: [],
    };

    for (const [cid, src] of mergedMap.entries()) {
        const unprefixed = stripCompanyPrefix(cid);
        const existing = existingById.get(cid) || existingById.get(unprefixed);

        if (!existing && existingById.has(unprefixed)) {
            conflicts.push({ id: cid, reason: `Paljas ID "${unprefixed}" löytyi kannasta ilman etuliitettä.` });
        }

        const targetId = existing ? existing.id : cid;
        const srcName = String(src.nimi || src.name || '').trim();
        if (!srcName) {
            report.skippedMaskedOrConflict++;
            continue;
        }

        // Tarkistetaan nimiristiriita kannan ja lähteen välillä
        if (existing) {
            const dbName = String(existing.nimi || existing.name || '').trim();
            if (dbName && dbName.toLowerCase() !== srcName.toLowerCase()) {
                report.conflicts.push({
                    id: targetId,
                    reason: `Nimiristiriita: kannassa "${dbName}" vs lähde "${srcName}". Ohitettu automaattinen ylikirjoitus.`,
                });
                report.skippedMaskedOrConflict++;
                continue;
            }
        }

        const srcDesc = String(src.esittely || src.description || '').trim();
        const masked = src.visibility_status === 'OFF' || isMaskedOffDescription(srcDesc);
        const srcMedia = masked ? [] : normalizeMedia(src);

        // Täytetään vain tyhjät tai puuttuvat julkiset kentät, ei ylikirjoiteta uudempia
        const row = existing
            ? {
                  id: targetId,
                  osoite: existing.osoite || src.osoite || null,
                  puhelin: existing.puhelin || (masked ? null : src.puhelin || null),
                  email: existing.email || (masked ? null : src.email || null),
                  nettisivu: existing.nettisivu || (masked ? null : src.nettisivu || null),
                  lat: existing.lat ?? parseNumeric(src.lat),
                  lon: existing.lon ?? parseNumeric(src.lon || src.lng),
                  kategoria: existing.kategoria || src.kategoria || null,
                  alue_slug: existing.alue_slug || (src.alue_slug ? String(src.alue_slug).toLowerCase() : null),
                  kunta_slug: existing.kunta_slug || (src.kunta_slug ? String(src.kunta_slug).toLowerCase() : 'laukaa'),
                  esittely: existing.esittely || (masked ? null : srcDesc || null),
                  mainoslause: existing.mainoslause || (src.mainoslause && !isMaskedOffDescription(src.mainoslause) ? src.mainoslause : null),
                  logo_url: existing.logo_url || (masked ? null : src.logo || null),
                  media: Array.isArray(existing.media) && existing.media.length > 0 ? existing.media : srcMedia,
                  some_links: buildSomeLinks(masked ? {} : src, existing.some_links),
                  featured_partner: existing.featured_partner || parseBooleanFeatured(src.featured_partner),
                  featured_order: existing.featured_order ?? (src.featured_order ? parseInt(src.featured_order, 10) || null : null),
                  featured_until: existing.featured_until || parseTimestamp(src.featured_until),
                  karusellipaino: existing.karusellipaino !== 0 ? existing.karusellipaino : (parseInt(src.karusellipaino, 10) || 0),
                  valid_until: existing.valid_until || parseTimestamp(src.voimassaolo_loppuu),
                  palvelutapa: existing.palvelutapa || src.palvelutapa || null,
              }
            : {
                  id: targetId,
                  name: srcName,
                  nimi: srcName,
                  status: 'active',
                  osoite: src.osoite || null,
                  puhelin: masked ? null : src.puhelin || null,
                  email: masked ? null : src.email || null,
                  nettisivu: masked ? null : src.nettisivu || null,
                  lat: parseNumeric(src.lat),
                  lon: parseNumeric(src.lon || src.lng),
                  kategoria: src.kategoria || null,
                  alue_slug: src.alue_slug ? String(src.alue_slug).toLowerCase() : null,
                  kunta_slug: src.kunta_slug ? String(src.kunta_slug).toLowerCase() : 'laukaa',
                  esittely: masked ? null : srcDesc || null,
                  mainoslause: src.mainoslause && !isMaskedOffDescription(src.mainoslause) ? src.mainoslause : null,
                  logo_url: masked ? null : src.logo || null,
                  media: srcMedia,
                  some_links: buildSomeLinks(masked ? {} : src, {}),
                  featured_partner: parseBooleanFeatured(src.featured_partner),
                  featured_order: src.featured_order ? parseInt(src.featured_order, 10) || null : null,
                  featured_until: parseTimestamp(src.featured_until),
                  karusellipaino: parseInt(src.karusellipaino, 10) || 0,
                  valid_until: parseTimestamp(src.voimassaolo_loppuu),
                  palvelutapa: src.palvelutapa || null,
                  subscription_tier: 1,
              };

        try {
            await upsertRow(row, Boolean(existing));
            if (existing) report.updated++;
            else report.inserted++;
        } catch (err) {
            report.errors.push({ id: targetId, message: err.message });
        }
    }

    console.log(`\n=== Tuontiraportti (${DRY_RUN ? 'DRY-RUN' : 'LIVE'}) ===`);
    console.log(`Lähteessä yhteensä: ${report.totalSource}`);
    console.log(`Uudet lisätyt:      ${report.inserted}`);
    console.log(`Täydennetyt:        ${report.updated}`);
    console.log(`Ohitetut:           ${report.skippedMaskedOrConflict}`);
    console.log(`Ristiriidat:        ${report.conflicts.length}`);
    console.log(`Virheet:            ${report.errors.length}`);
    if (report.conflicts.length > 0) {
        console.log('\nRistiriidat:');
        report.conflicts.slice(0, 20).forEach((c) => console.log(` - ${c.id}: ${c.reason}`));
    }
    if (report.errors.length > 0) {
        console.log('\nVirheet:');
        report.errors.slice(0, 10).forEach((e) => console.log(` - ${e.id}: ${e.message}`));
    }
}

main().catch((err) => {
    console.error('Kriittinen virhe:', err);
    process.exit(1);
});

