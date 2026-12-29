const MEDIA_BASE_URL = 'https://www.mediazoo.fi/laukaainfo-web/';

function normalizeMediaUrl(url) {
    if (!url || typeof url !== 'string') return null;
    let u = url.trim();
    if (!u || u === '-' || u === 'null' || u === 'undefined') return null;
    if (u.includes('drive.google.com')) {
        const driveMatch = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
        if (driveMatch && driveMatch[1]) {
            return `${MEDIA_BASE_URL}get_image.php?id=${driveMatch[1]}`;
        }
    }
    if (u.startsWith('http://') || u.startsWith('https://') || u.startsWith('//') || u.startsWith('data:')) {
        return u;
    }
    return `${MEDIA_BASE_URL}${u.replace(/^\/+/, '')}`;
}

function normalizeCompanyMedia(company) {
    if (!company) return company;
    if (company.logo) {
        company.logo = normalizeMediaUrl(company.logo);
    }
    if (Array.isArray(company.media)) {
        company.media.forEach(item => {
            if (item && item.url) item.url = normalizeMediaUrl(item.url);
        });
    }
    if (Array.isArray(company.images)) {
        company.images = company.images.map(img => normalizeMediaUrl(img)).filter(Boolean);
    }
    if (company.image) {
        company.image = normalizeMediaUrl(company.image);
    }
    return company;
}

function updateNetworkStatsVisibility() {
    const networkStatsSection = document.getElementById('network-stats-section');
    if (!networkStatsSection) return;
    const companiesVal = parseInt(document.getElementById('stat-companies')?.textContent || '0', 10);
    const observationsVal = parseInt(document.getElementById('stat-observations')?.textContent || '0', 10);
    const encountersVal = parseInt(document.getElementById('stat-encounters')?.textContent || '0', 10);
    const offersVal = parseInt(document.getElementById('stat-offers')?.textContent || '0', 10);
    const projectsVal = parseInt(document.getElementById('stat-projects')?.textContent || '0', 10);
    const ideasVal = parseInt(document.getElementById('stat-ideas')?.textContent || '0', 10);
    const allZero = companiesVal === 0 && observationsVal === 0 && encountersVal === 0 && offersVal === 0 && projectsVal === 0 && ideasVal === 0;
    networkStatsSection.style.display = allZero ? 'none' : 'block';
}

document.addEventListener('DOMContentLoaded', async () => {
    // 1. Hae ID URL:sta tai window.PLACE_CONTEXT-alustuksesta
    const urlParams = new URLSearchParams(window.location.search);
    let placeId = urlParams.get('id') || (window.PLACE_CONTEXT && window.PLACE_CONTEXT.rootPlaceId);
    const placeNameParam = urlParams.get('name') || (window.PLACE_CONTEXT && window.PLACE_CONTEXT.slug);

    if (!placeId && !placeNameParam) {
        showError();
        return;
    }

    try {
        const AI_SUPABASE_URL = 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
        const AI_SUPABASE_KEY = 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
        window.aiSb = window.aiSb || window.supabase.createClient(AI_SUPABASE_URL, AI_SUPABASE_KEY, {
            global: {
                headers: {
                    apikey: AI_SUPABASE_KEY,
                    Authorization: `Bearer ${AI_SUPABASE_KEY}`
                }
            }
        });
        const aiSb = window.aiSb;

        // 2. Hae paikan tiedot Supabasesta
        let placesData = null;
        let placeError = null;
        
        if (placeId) {
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(placeId);
            if (isUuid) {
                const res = await aiSb.from('places').select('*').or(`id.eq.${placeId},place_id.eq.${placeId}`).limit(1);
                placesData = res.data;
                placeError = res.error;
            } else {
                const rawName = placeId.replace(/["']/g, '').trim();
                const spaceName = rawName.replace(/-/g, ' ');
                
                // 1. Kokeillaan ensin tarkkaa nimen / täsmäytystä (esim. name = "Lievestuore")
                const exactRes = await aiSb.from('places').select('*')
                    .neq('status', 'deleted')
                    .neq('status', 'DELETED')
                    .or(`name.ilike.${rawName},canonical_name.ilike.${rawName},name.ilike.${spaceName},canonical_name.ilike.${spaceName},place_id.ilike.${rawName}`)
                    .limit(1);
                
                if (!exactRes.error && exactRes.data && exactRes.data.length > 0) {
                    placesData = exactRes.data;
                } else {
                    // 2. Jos tarkkaa ei löydy, kokeillaan osittaishakua
                    const wildcardRes = await aiSb.from('places').select('*')
                        .neq('status', 'deleted')
                        .neq('status', 'DELETED')
                        .or(`name.ilike.%${rawName}%,canonical_name.ilike.%${rawName}%,name.ilike.%${spaceName}%,canonical_name.ilike.%${spaceName}%`)
                        .limit(1);
                    placesData = wildcardRes.data;
                    placeError = wildcardRes.error;
                }
            }
        } else if (placeNameParam) {
            const rawParam = decodeURIComponent(placeNameParam).replace(/["']/g, '').trim();
            const spaceParam = rawParam.replace(/[_]/g, ' ').trim();
            const strippedName = spaceParam.replace(/\s+(laukaa|lievestuore|vihtavuori)$/i, '').trim();

            // 1. Kokeillaan ensin tarkkaa nimen / canonical-nimen hakua (sekä alaviivoilla että välilyönneillä)
            const exactRes = await aiSb.from('places').select('*')
                .neq('status', 'deleted')
                .neq('status', 'DELETED')
                .or(`canonical_name.ilike.${rawParam},name.ilike.${rawParam},canonical_name.ilike.${spaceParam},name.ilike.${spaceParam},name.ilike.${strippedName}`)
                .limit(1);
            
            if (!exactRes.error && exactRes.data && exactRes.data.length > 0) {
                placesData = exactRes.data;
            } else {
                // 2. Jos tarkkaa ei löydy, kokeillaan osittaishakua
                const wildcardRes = await aiSb.from('places').select('*')
                    .neq('status', 'deleted')
                    .neq('status', 'DELETED')
                    .or(`canonical_name.ilike.%${rawParam}%,name.ilike.%${rawParam}%,canonical_name.ilike.%${spaceParam}%,name.ilike.%${spaceParam}%,name.ilike.%${strippedName}%`)
                    .limit(1);
                placesData = wildcardRes.data;
                placeError = wildcardRes.error;
            }
        }

        if (placeError || !placesData || placesData.length === 0) {
            console.error('Virhe haettaessa paikkaa:', placeError);
            showError();
            return;
        }

        // Jos linkki osoitti vanhaan 'deleted'-riviin, etsitään samanniminen aktiivinen rivi
        if (placesData[0] && (placesData[0].status === 'deleted' || placesData[0].status === 'DELETED') && placesData[0].name) {
            const { data: activeReplacement } = await aiSb.from('places').select('*')
                .eq('name', placesData[0].name)
                .neq('status', 'deleted')
                .neq('status', 'DELETED')
                .limit(1);
            if (activeReplacement && activeReplacement.length > 0) {
                placesData = activeReplacement;
            }
        }
        
        const placeData = placesData[0];
        
        // Varmistetaan että placeId on aina UUID (ei slug), ennen hierarkiahakuja.
        // Jos URL:ssa oli slug (esim. ?id=lievestuore), se ei täsmää parent_place_id:hin kannassa.
        placeId = placeData.id || placeData.place_id;

        // 2.7. Place Identity Layer V1 - Yhteisen paikkakontekstin lataus (get_place_context)
        let placeNetworkContext = null;
        try {
            const placeUuid = placeData.id || placeData.place_id;
            if (typeof PlaceContext !== 'undefined' && PlaceContext.fetchContext) {
                placeNetworkContext = await PlaceContext.fetchContext(placeUuid, aiSb);
            } else {
                const { data: netData } = await aiSb.rpc('get_place_context', { p_place_id: placeUuid });
                placeNetworkContext = netData;
            }
            if (placeNetworkContext) {
                console.log('Place Identity Layer context loaded for place:', placeData.name, placeNetworkContext);
                window.activePlaceNetworkContext = placeNetworkContext;
            }
        } catch (netErr) {
            console.warn('Place Identity Layer context haku epaonnistui:', netErr);
        }

        // 2.6. Hae hierarkia: pääkohde (jos tämä on alakohde) + alakohteet (jos tämä on pääkohde)
        let parentPlace = null;
        let subPlaces = [];
        try {
            const hierarchyPromises = [];

            // Hae yläpaikka jos parent_place_id on asetettu
            if (placeData.parent_place_id) {
                hierarchyPromises.push(
                    aiSb.from('places')
                        .select('place_id, name, canonical_name, type, place_level, municipality, description, lat, lon')
                        .eq('place_id', placeData.parent_place_id)
                        .single()
                        .then(r => { if (!r.error && r.data) parentPlace = r.data; })
                );
            } else {
                hierarchyPromises.push(Promise.resolve());
            }

            // Hae alakohteet (paikat joiden parent_place_id on tämä paikka)
            // Huom: status-suodatus sallii 'ACTIVE', 'active' ja null (julkaisemattomat näkyvät silti)
            hierarchyPromises.push(
                aiSb.from('places')
                    .select('place_id, name, canonical_name, type, place_level, description, lat, lon, importance')
                    .eq('parent_place_id', placeId)
                    .or('status.eq.active,status.eq.ACTIVE,status.eq.PUBLISHED,status.eq.published,status.is.null')
                    .order('importance', { ascending: false })
                    .then(r => { if (!r.error && r.data) subPlaces = r.data; })
            );

            await Promise.all(hierarchyPromises);
        } catch (hierarchyErr) {
            console.warn('Hierarkiahaku epäonnistui:', hierarchyErr);
        }

        // 2.5. Hae AI-profilointidata (summary, themes, activities, visitor_types, faq)
        let aiProfileData = null;
        let aiFaqData = null;  // Erillinen FAQ-lähde (place_faq content_type)
        try {
            // Hae place_profile ja place_faq rinnakkain
            const [profileRes, faqRes] = await Promise.all([
                aiSb.from('organization_ai_content').select('content')
                    .eq('organization_id', placeId).eq('content_type', 'place_profile')
                    .order('created_at', { ascending: false }).limit(1).maybeSingle(),
                aiSb.from('organization_ai_content').select('content')
                    .eq('organization_id', placeId).eq('content_type', 'place_faq')
                    .order('created_at', { ascending: false }).limit(1).maybeSingle()
            ]);

            if (profileRes.data?.content) {
                try { aiProfileData = JSON.parse(profileRes.data.content); }
                catch (e) { console.error('Virhe AI-profiilin jäsentelyssä:', e); }
            }
            if (faqRes.data?.content) {
                try { aiFaqData = JSON.parse(faqRes.data.content); }
                catch (e) { console.error('Virhe AI-FAQ:n jäsentelyssä:', e); }
            }
        } catch (err) {
            console.warn('AI-dataa ei löytynyt tai tapahtui virhe:', err);
        }

        // 3. Hae kohteet, tarjoukset ja yritykset JSON-tiedostoista
        const cacheBuster = new Date().getTime();
        let kohteet = [];
        let tarjoukset = [];
        let yritykset = [];
        try {
            const [kohteetRes, tarjouksetRes] = await Promise.all([
                fetch('kohdekortit/kohteet.json?v=' + cacheBuster),
                fetch('kohdekortit/tarjoukset.json?v=' + cacheBuster)
            ]);
            
            if (kohteetRes.ok) kohteet = await kohteetRes.json();
            if (tarjouksetRes.ok) tarjoukset = await tarjouksetRes.json();
            
            const seenCompanyIds = new Set();
            let sbLoaded = false;
            try {
                let sbRows = null;
                if (typeof window.loadCompanyData === 'function') {
                    sbRows = await window.loadCompanyData();
                } else {
                    const sbUrl = window.SUPABASE_URL || 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
                    const sbKey = window.SUPABASE_ANON_KEY || 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
                    const rpcRes = await fetch(`${sbUrl}/rest/v1/rpc/get_public_companies`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', apikey: sbKey, Authorization: `Bearer ${sbKey}` },
                        body: JSON.stringify({ p_business_profiles_enabled: true })
                    });
                    if (rpcRes.ok) sbRows = await rpcRes.json();
                }
                if (Array.isArray(sbRows) && sbRows.length > 0) {
                    sbRows.forEach(c => {
                        if (c.id && !seenCompanyIds.has(c.id)) {
                            seenCompanyIds.add(c.id);
                            normalizeCompanyMedia(c);
                            yritykset.push(c);
                        }
                    });
                    sbLoaded = true;
                }
            } catch (_) {}

            if (!sbLoaded) {
                console.warn('[tietoa-paikasta.js] ⚠️ Siirrytään live_companies.json / temp_companies.json -varapolkuun');
                const [yrityksetRes, tempRes] = await Promise.all([
                    fetch('live_companies.json?v=' + cacheBuster),
                    fetch('temp_companies.json?v=' + cacheBuster)
                ]);
                if (yrityksetRes.ok) {
                    const yData = await yrityksetRes.json();
                    if (yData.results) {
                        yData.results.forEach(c => {
                            if (c.id && !seenCompanyIds.has(c.id)) {
                                seenCompanyIds.add(c.id);
                                normalizeCompanyMedia(c);
                                yritykset.push(c);
                            }
                        });
                    }
                }
                if (tempRes.ok) {
                    const tData = await tempRes.json();
                    if (tData.results) {
                        tData.results.forEach(c => {
                            if (c.id && !seenCompanyIds.has(c.id)) {
                                seenCompanyIds.add(c.id);
                                normalizeCompanyMedia(c);
                                yritykset.push(c);
                            }
                        });
                    }
                }
            }
        } catch (e) {
            console.error('Virhe JSONien latauksessa:', e);
        }
        
        // 4. Hae relaatiot Supabasesta (suorat relaatiot + tag-pohjaiset)
        // entity_tags käyttää paikan nimen slugia (esim. 'laukaa-kk'),
        // mutta placeId on Supabasen UUID/id. Lasketaan slug paikan nimen perusteella.
        const toSlug = (text) => text.toString().toLowerCase()
            .replace(/\s+/g, '-')
            .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/å/g, 'a')
            .replace(/[^\w\-]+/g, '')
            .replace(/--+/g, '-')
            .replace(/^-+|-+$/g, '');
        
        // Muodosta slug ensin paikan nimestä (Laukaa kk → laukaa-kk)
        // Fallback: käytä placeId:tä jos slug-haku ei tuota tuloksia
        const placeName = placeData.name || placeData.canonical_name || '';
        const placeSlug = toSlug(placeName);

        const [relationsResult, pcrResult, tagMatchResult, visibilityResult, actorThemePlacesResult] = await Promise.all([
            aiSb
                .from('place_relations')
                .select('entity_id, entity_type, entity_name, relation_type, relation_context, strength')
                .eq('place_id', placeId),
            aiSb
                .from('place_company_relations')
                .select('company_id, context')
                .eq('place_id', placeId)
                .then(res => res)
                .catch(() => ({ data: [] })),
            // Tag-pohjainen haku: slug ensin, UUID-fallback
            // Funktio hyväksyy molemmat – 400 tulee ajon aikaisesta virheestä (esim. companies-taulu puuttuu)
            aiSb.rpc('find_place_companies', { place_id: placeSlug, max_count: 20 })
                .then(async r => {
                    if (r.error) {
                        console.debug('[find_place_companies] slug-haku epäonnistui:', r.error?.message || r.error);
                        return { data: null };
                    }
                    if (!r.data || r.data.length === 0) {
                        // Kokeile UUID-fallback vain jos placeId on aito UUID
                        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(placeId);
                        if (isUuid) {
                            return aiSb.rpc('find_place_companies', { place_id: placeId, max_count: 20 })
                                .then(r2 => r2.error ? { data: null } : r2)
                                .catch(() => ({ data: null }));
                        }
                        return { data: null };
                    }
                    return r;
                })
                .catch(() => ({ data: null, error: 'rpc not available' })),
            // Ostettu näkyvyys: haetaan yritykset joilla on aktiivinen company_visibility tähän paikkaan
            aiSb
                .from('company_visibility')
                .select('company_id, visibility_type, priority, target_id, visibility_targets(target_type, target_id)')
                .eq('status', 'ACTIVE')
                .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`)
                .then(res => res)
                .catch(() => ({ data: null })), // Ei kaadu vaikka taulu puuttuisi
            // Toimijat (actor_theme_places): esim. Haarlan Teollisuusperintö ry
            aiSb
                .from('actor_theme_places')
                .select('actor_id, actor_type, tag_id')
                .eq('place_id', placeId)
                .then(res => res)
                .catch(() => ({ data: [] }))
        ]);
        const { data: relationsData, error: relationsError } = relationsResult;
        const { data: tagMatches } = tagMatchResult;
        const actorThemePlacesData = actorThemePlacesResult?.data || [];

        // Yhdistä place_company_relations (pcr) -relaatiot place_relations-tietoihin
        let combinedRelations = relationsData ? [...relationsData] : [];
        if (pcrResult?.data && Array.isArray(pcrResult.data)) {
            pcrResult.data.forEach(pcr => {
                const compId = String(pcr.company_id);
                if (!combinedRelations.some(r => String(r.entity_id) === compId || String(r.entity_id) === `company-${compId}`)) {
                    combinedRelations.push({
                        entity_id: compId,
                        entity_type: 'COMPANY',
                        entity_name: compId,
                        relation_type: 'LOCATED_AT',
                        relation_context: pcr.context || 'Kytketty paikkaan',
                        strength: 100
                    });
                }
            });
        }

        // Rikastetaan actor_theme_places -kytkennät (esim. Haarlan Teollisuusperintö ry)
        if (actorThemePlacesData && actorThemePlacesData.length > 0) {
            const tagIds = actorThemePlacesData.map(atp => atp.tag_id).filter(Boolean);
            if (tagIds.length > 0) {
                try {
                    const { data: tagsData } = await aiSb
                        .from('tags')
                        .select('tag_id, name, category, icon, description')
                        .in('tag_id', tagIds);
                        
                    if (tagsData && tagsData.length > 0) {
                        tagsData.forEach(tag => {
                            if (!combinedRelations.some(r => String(r.entity_id) === String(tag.tag_id))) {
                                combinedRelations.push({
                                    entity_id: tag.tag_id,
                                    entity_type: tag.category || 'ACTOR',
                                    entity_name: tag.name,
                                    relation_type: 'ACTOR_LINK',
                                    relation_context: tag.description || 'Toimija / Yhdistys',
                                    strength: 100
                                });
                            }
                        });
                    }
                } catch (tagErr) {
                    console.warn('[actor_theme_places] Virhe täydennettäessä tag-tietoja:', tagErr);
                }
            }
        }
        // Suodata näkyvyysdata tähän paikkaan liittyviin merkintöihin
        const allVisibility = visibilityResult?.data || [];
        const visibilityData = allVisibility.filter(v => {
            const vt = v.visibility_targets;
            if (!vt) return false;
            return (vt.target_type === 'PLACE' && vt.target_id === String(placeId)) ||
                   (vt.target_type === 'AREA');
        });

        // Debuggaus: tarkista parentPlace ja placeData slugit
        console.debug('[scoreCompanies] placeData.name:', placeData.name,
            '| commercial_visibility:', placeData.commercial_visibility,
            '| placeData.lat:', placeData.lat, 'lon:', placeData.lon,
            '| alue_slug:', placeData.alue_slug,
            '| parentPlace:', parentPlace?.name, 'lat:', parentPlace?.lat, 'lon:', parentPlace?.lon);
        console.debug('[scoreCompanies] yritykset count:', yritykset.length);

        // Pisteytä yritykset uuden 4-tason mallin mukaisesti
        const scoredCompanies = scoreCompanies(yritykset, placeData, combinedRelations, tagMatches || [], visibilityData, parentPlace);
        console.debug('[scoreCompanies] scoredCompanies count:', scoredCompanies.length, '| top 5:', scoredCompanies.slice(0,5).map(c => c.nimi || c.name));

        // 5. Yhdistä tiedot poistaen duplikaatit
        const allItemsMap = new Map();
        const now = new Date();
        
        [...kohteet, ...tarjoukset].forEach(item => {
            // Statussuodatus: ohitetaan luonnokset, piilotetut, arkistoidut ja poistetut
            const st = String(item.status || '').toLowerCase().trim();
            if (st === 'draft' || st === 'hidden' || st === 'rejected' || st === 'archived' || st === 'deleted' || st === 'inactive') {
                return;
            }
            const vis = String(item.visibility || '').toLowerCase().trim();
            if (vis === 'draft' || vis === 'hidden' || vis === 'private' || vis === 'archived') {
                return;
            }
            if (item.is_published === false || item.is_active === false || item.is_hidden === true) {
                return;
            }

            // Vanhentumistarkistus tapahtumille (esim. menneet lounaat/esitykset)
            if (item.event) {
                const endStr = item.event.endDate || item.event.end_date;
                const startStr = item.event.startDate || item.event.start_date;
                if (endStr && !isNaN(new Date(endStr).getTime())) {
                    if (new Date(endStr) < now) return; // Tapahtuma on jo päättynyt!
                } else if (startStr && !isNaN(new Date(startStr).getTime())) {
                    // Jos vain alkamisaika, pidetään päättyneenä 24h alkamisen jälkeen
                    if (new Date(new Date(startStr).getTime() + 24 * 3600 * 1000) < now) return;
                }
            }

            // Vanhentumistarkistus tarjouksille
            if (item.offer) {
                const untilStr = item.offer.validUntil || item.offer.valid_until;
                if (untilStr && !isNaN(new Date(untilStr).getTime())) {
                    if (new Date(untilStr) < now) return; // Tarjous on vanhentunut!
                }
            }

            // Yleinen expires_at / valid_until
            const generalExp = item.expires_at || item.valid_until;
            if (generalExp && !isNaN(new Date(generalExp).getTime())) {
                if (new Date(generalExp) < now) return;
            }

            const pId = item.place_id || item.placeId || (item.location && (item.location.place_id || item.location.placeId));
            let matches = false;
            if (pId) {
                if (Array.isArray(pId)) {
                    matches = pId.some(id => String(id) === String(placeId));
                } else {
                    matches = String(pId) === String(placeId);
                }
            }
            if (matches) {
                allItemsMap.set(String(item.id), item);
            }
        });
        
        // Hae myös Supabasen offers-taulusta tarjoukset (LaukaaLive-projekti: usswojtlvrnqtzwnffpg)
        try {
            const { data: supabaseOffers } = await window.LaukaaSupabase
                .from('offers')
                .select('*')
                .eq('place_id', String(placeId));
                
            if (supabaseOffers) {
                supabaseOffers.forEach(o => {
                    const st = String(o.status || '').toLowerCase().trim();
                    if (st === 'draft' || st === 'hidden' || st === 'rejected' || st === 'archived' || st === 'deleted' || st === 'inactive') return;
                    if (o.is_published === false || o.is_active === false) return;
                    if (o.valid_until && !isNaN(new Date(o.valid_until).getTime()) && new Date(o.valid_until) < now) return;

                    if (!allItemsMap.has(String(o.id))) {
                        allItemsMap.set(String(o.id), {
                            id: String(o.id),
                            type: (o.taxonomy && o.taxonomy.includes('Tapahtuma')) ? 'event' : 'offer',
                            name: o.name,
                            shortDescription: o.short_description || o.description,
                            image: o.image_url,
                            offer: {
                                validFrom: o.valid_from,
                                validUntil: o.valid_until
                            }
                        });
                    }
                });
            }
        } catch (e) {
            console.warn('Supabase offers haku epäonnistui:', e);
        }
        
        // Lisää kohteet, tarjoukset, toimijat ja ei-yritys relaatiot allItemsMapiin,
        // jotta ne näkyvät edelleen (esim. havainnot, tapahtumat, toimijat)
        if (combinedRelations && combinedRelations.length > 0) {
            combinedRelations.forEach(r => {
                const eId = String(r.entity_id);
                let mappedType = (r.entity_type || 'other').toLowerCase();
                if (mappedType === 'company') mappedType = 'business';
                
                if (mappedType !== 'business' && !allItemsMap.has(eId)) {
                    allItemsMap.set(eId, {
                        id: eId,
                        type: mappedType,
                        name: r.entity_name || (mappedType === 'observation' ? 'Havainto' : eId),
                        shortDescription: r.relation_context || r.relation_type,
                        logo: null,
                        images: null
                    });
                }
            });
        }
        
        let otherRelatedItems = Array.from(allItemsMap.values());

        // Suodatetaan pois Hylätyt ja Piilotetut havainnot/ilmoitukset ja rikastetaan havaintojen otsikot sekä kuvaukset
        if (otherRelatedItems.length > 0) {
            const relCandidateIds = otherRelatedItems.map(i => String(i.id)).filter(Boolean);
            if (relCandidateIds.length > 0) {
                // 1. Haetaan tiedot Supabasen observations-taulusta
                try {
                    const { data: supaObsRel } = await aiSb
                        .from('observations')
                        .select('id, status, title, description, photo_url, created_at, category, images')
                        .in('id', relCandidateIds);
                    
                    if (supaObsRel && supaObsRel.length > 0) {
                        const supaObsMap = new Map();
                        supaObsRel.forEach(s => supaObsMap.set(String(s.id), s));
                        
                        otherRelatedItems = otherRelatedItems.filter(item => {
                            const obs = supaObsMap.get(String(item.id));
                            if (obs) {
                                const st = String(obs.status || '').toLowerCase().trim();
                                if (st !== 'approved') {
                                    return false;
                                }
                                if (obs.title) {
                                    item.name = obs.title;
                                }
                                if (obs.description) {
                                    item.shortDescription = obs.description;
                                } else if (item.shortDescription === 'Käyttäjän tekemä havainto' || item.shortDescription === 'OBSERVATION') {
                                    item.shortDescription = '';
                                }
                                const photo = obs.photo_url || (Array.isArray(obs.images) && obs.images[0]);
                                if (photo) {
                                    item.image = photo;
                                    item.images = [photo];
                                }
                                if (obs.created_at) {
                                    item.createdAt = obs.created_at;
                                }
                            }
                            return true;
                        });
                    }
                } catch (relErr) {
                    console.warn('Virhe place_relations suodatuksessa:', relErr);
                }

                // 2. Jos osalta havainnoista puuttuu otsikko, haetaan Firebase-tietokannasta
                const unresolvedObs = otherRelatedItems.filter(i => i.type === 'observation' && (!i.name || i.name === 'Havainto' || i.name === i.id));
                if (unresolvedObs.length > 0 && typeof getFirebaseDbForObs === 'function') {
                    try {
                        const db = await getFirebaseDbForObs();
                        if (db) {
                            await Promise.all(unresolvedObs.map(async (item) => {
                                try {
                                    let doc = await db.collection('observations').doc(item.id).get();
                                    if (!doc.exists) {
                                        doc = await db.collection('lostItems').doc(item.id).get();
                                    }
                                    if (doc.exists) {
                                        const d = doc.data();
                                        const st = String(d.status || '').toLowerCase();
                                        if (st === 'rejected' || st === 'hidden' || st === 'invalid' || st === 'deleted') {
                                            item._rejected = true;
                                            return;
                                        }
                                        if (d.title || d.name) {
                                            item.name = d.title || d.name;
                                        }
                                        if (d.description) {
                                            item.shortDescription = d.description;
                                        } else if (item.shortDescription === 'Käyttäjän tekemä havainto' || item.shortDescription === 'OBSERVATION') {
                                            item.shortDescription = '';
                                        }
                                        const photo = d.photo_url || d.photoUrl || (Array.isArray(d.images) && d.images[0]) || d.imageUrl1;
                                        if (photo) {
                                            item.image = photo;
                                            item.images = [photo];
                                        }
                                        if (d.createdAt) {
                                            item.createdAt = d.createdAt.toDate ? d.createdAt.toDate().toISOString() : d.createdAt;
                                        }
                                    }
                                } catch (e) {}
                            }));
                            otherRelatedItems = otherRelatedItems.filter(item => !item._rejected);
                        }
                    } catch (fbErr) {
                        console.warn('Firebase havaintojen rikastus huomautus:', fbErr);
                    }
                }

                // 3. Fallback: encounters_public (LaukaaSupabase / aiSb)
                const stillUnresolved = otherRelatedItems.filter(i => i.type === 'observation' && (!i.name || i.name === 'Havainto' || i.name === i.id));
                if (stillUnresolved.length > 0) {
                    const encIds = stillUnresolved.map(i => i.id).filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
                    if (encIds.length > 0) {
                        try {
                            const encClient = window.LaukaaSupabase || aiSb;
                            const { data: encList } = await encClient.from('encounters_public').select('id, title, description, image_url, photo_url, created_at').in('id', encIds);
                            if (encList && encList.length > 0) {
                                encList.forEach(enc => {
                                    const it = stillUnresolved.find(i => String(i.id) === String(enc.id));
                                    if (it) {
                                        if (enc.title) it.name = enc.title;
                                        if (enc.description) it.shortDescription = enc.description;
                                        else if (it.shortDescription === 'Käyttäjän tekemä havainto' || it.shortDescription === 'OBSERVATION') it.shortDescription = '';
                                        const photo = enc.image_url || enc.photo_url;
                                        if (photo) {
                                            it.image = photo;
                                            it.images = [photo];
                                        }
                                        if (enc.created_at) it.createdAt = enc.created_at;
                                    }
                                });
                            }
                        } catch (e) {}
                    }
                }
            }
        }

        // Erotellaan havainnoista:
        // 1) Tuoreet havainnot (< 14 vrk), jotka näytetään "Tähän paikkaan liittyy" -osiossa heti
        // 2) Yli 2 viikkoa vanhat havainnot siirtyvät arkistoon (Viimeisimmät havainnot -haitari) eivätkä jää "Tähän paikkaan liittyy" -lohkoon
        const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
        const nowMs = Date.now();

        otherRelatedItems = otherRelatedItems.filter(item => {
            if (item.type === 'observation') {
                const rawDate = item.createdAt || item.created_at || item.timestamp;
                if (!rawDate) return false; // Ei tuoretta päivämäärää -> siirtyy arkistoon
                const itemTime = new Date(rawDate).getTime();
                if (isNaN(itemTime)) return false;
                const ageMs = nowMs - itemTime;
                // Vain 0 - 14 vrk vanhat havainnot näytetään tässä osiossa tuoreina havaintoina
                return ageMs >= 0 && ageMs <= TWO_WEEKS_MS;
            }
            return true;
        });

        const placeIdStr = String(placeId);
        let allSources = [];
        let allContents = [];
        try {
            const [srcRes, cntRes] = await Promise.all([
                aiSb.from('place_sources').select('*').eq('place_id', placeIdStr),
                aiSb.from('place_content').select('*').eq('place_id', placeIdStr)
            ]);
            if (srcRes.data) allSources = srcRes.data;
            if (cntRes.data) allContents = cntRes.data;
        } catch (e) { console.warn(e); }

        // 6. Päivitä DOM
        placeData.subPlaces = subPlaces;
        await renderPlace(placeData, otherRelatedItems, aiProfileData, aiFaqData, allSources, allContents, scoredCompanies, parentPlace, subPlaces, yritykset);

        // Ladataan kaikki rinnakkaisosiot turvallisesti siten, ettei mikään estä toisen osion toimintaa
        loadMixonetContentForPlace(placeData);
        
        loadMemoriesForPlace(placeData).catch(e => console.warn('[Memories] error:', e));
        loadMediaForPlace(placeData).catch(e => console.warn('[Media] error:', e));
        loadEncountersForPlace(placeData).catch(e => console.warn('[Encounters] error:', e));
        loadLostItemsForPlace(placeData).catch(e => console.warn('[LostItems] error:', e));
        loadRoutesForPlace(placeData).catch(e => console.warn('[Routes] error:', e));
        loadThemesForPlace(placeData).catch(e => console.warn('[Themes] error:', e));
        loadPlaceObservations(placeData).catch(e => console.warn('[Observations] error:', e));
        loadWallPostsForPlace(placeData).catch(e => console.warn('[WallPosts] error:', e));
        loadKseEventsForPlace(placeData, otherRelatedItems).catch(e => console.warn('[KseEvents] error:', e));

        // Asetetaan paikan kansikuva (places.primary_image_url) heti jos se on määritelty
        let heroSet = false;
        const primaryCoverUrl = (placeData.primary_image_url || '').trim();
        if (primaryCoverUrl) {
            const heroSection = document.getElementById('place-hero');
            if (heroSection) {
                heroSection.style.backgroundImage = `url('${primaryCoverUrl}')`;
                heroSection.style.backgroundSize = 'cover';
                heroSection.style.backgroundPosition = 'center';
                heroSet = true;
            }
        }

        // V2.8 Ladataan Paikan Media (Hero + Kuvat/Videot)
        // place_media on AI Supabase -kannassa (aiSb)
        const mediaDb = window.aiSb;
        if (mediaDb) {
            try {
                const { data: dashboardData } = await mediaDb.rpc('get_place_dashboard', { p_place_id_text: placeIdStr });
                if (dashboardData && dashboardData.media && dashboardData.media.length > 0) {
                    const heroMedia = dashboardData.media.find(m => m.usage === 'HERO' && m.media_type === 'IMAGE');
                    if (!heroSet && heroMedia && heroMedia.imagekit_path) {
                        // Ylikirjoittaa HTML:n paikallisen satunnaisen fallback-kuvan
                        const heroSection = document.getElementById('place-hero');
                        if (heroSection) {
                            heroSection.style.backgroundImage = `url('${heroMedia.imagekit_path}')`;
                            heroSection.style.backgroundSize = 'cover';
                            heroSection.style.backgroundPosition = 'center';
                            heroSet = true;
                        }
                    }
                    
                    const galleryMedia = dashboardData.media.filter(m => m.id !== (heroMedia ? heroMedia.id : null));
                    if (galleryMedia.length > 0) {
                        renderPlaceGallery(galleryMedia);
                    }
                }
                // Fallback 1: Teemakohtainen kuva Supabasesta (usage = 'THEME_FALLBACK')
                if (!heroSet && mediaDb) {
                    try {
                        const candidateTags = [];
                        if (placeData.type) {
                            const pt = placeData.type.toLowerCase();
                            candidateTags.push(pt);
                            if (pt === 'nature') candidateTags.push('luonto', 'retkeily');
                            if (pt === 'area' || pt === 'district') candidateTags.push('maaseutu', 'kyla', 'taajama');
                        }
                        if (placeData.place_type) {
                            const ppt = placeData.place_type.toLowerCase();
                            candidateTags.push(ppt);
                            if (ppt === 'kylä' || ppt === 'kyla') candidateTags.push('maaseutu', 'kyla');
                        }
                        if (placeData.name && /kylä|perukka|kulmakunta|seutu|talo/i.test(placeData.name)) {
                            candidateTags.push('maaseutu', 'kyla');
                        }
                        if (placeData.name && /ranta|järvi|uimala|laituri|satama/i.test(placeData.name)) {
                            candidateTags.push('vesistot', 'uimarannat', 'jarvi');
                        }
                        if (placeData.name && /vuori|mäki|harju|luonto|polku|laavu/i.test(placeData.name)) {
                            candidateTags.push('luonto', 'retkeily', 'nakopaikan');
                        }

                        // Haetaan paikan omat teemat theme_places -taulusta
                        const { data: tpData } = await mediaDb.from('theme_places').select('tag_id').eq('place_id', placeIdStr);
                        if (tpData && tpData.length > 0) {
                            tpData.forEach(t => { if (t.tag_id) candidateTags.push(t.tag_id.toLowerCase()); });
                        }

                        // Haetaan aktiiviset teemakuvat Supabasesta
                        const { data: themeMedia } = await mediaDb
                            .from('place_media')
                            .select('id, imagekit_path, place_media_tags(tag_id)')
                            .eq('usage', 'THEME_FALLBACK')
                            .eq('is_active', true);

                        if (themeMedia && themeMedia.length > 0) {
                            const matchedMedia = themeMedia.filter(m => {
                                const mTags = (m.place_media_tags || []).map(t => (t.tag_id || '').toLowerCase());
                                return mTags.some(mt => candidateTags.includes(mt));
                            });

                            const chosen = matchedMedia.length > 0
                                ? matchedMedia[Math.floor(Math.random() * matchedMedia.length)]
                                : themeMedia[Math.floor(Math.random() * themeMedia.length)];

                            if (chosen && chosen.imagekit_path) {
                                const heroSection = document.getElementById('place-hero');
                                if (heroSection) {
                                    heroSection.style.backgroundImage = `url('${chosen.imagekit_path}')`;
                                    heroSection.style.backgroundSize = 'cover';
                                    heroSection.style.backgroundPosition = 'center';
                                    heroSet = true;
                                }
                            }
                        }
                    } catch (e) {
                        console.warn('Virhe teemakuvan sovituksessa:', e);
                    }
                }

                // Fallback 2: Satunnainen paikallinen kuva, jos teemakuvaa ei löydetty
                if (!heroSet && window.heroFallbackImages && window.heroFallbackImages.length > 0) {
                    const heroSection = document.getElementById('place-hero');
                    if (heroSection) {
                        const idx = Math.floor(Math.random() * window.heroFallbackImages.length);
                        heroSection.style.backgroundImage = `url('${window.heroFallbackImages[idx]}')`;
                    }
                }
            } catch (err) {
                console.error('Virhe paikkamedian latauksessa', err);
                // Fallback virhetilanteessa vain jos kansikuvaa ei ole jo asetettu
                if (!heroSet && window.heroFallbackImages && window.heroFallbackImages.length > 0) {
                    const heroSection = document.getElementById('place-hero');
                    if (heroSection) {
                        const idx = Math.floor(Math.random() * window.heroFallbackImages.length);
                        heroSection.style.backgroundImage = `url('${window.heroFallbackImages[idx]}')`;
                    }
                }
            }
        } else if (!heroSet) {
            // Ei Supabase-yhteyttä – aseta fallback heti
            if (window.heroFallbackImages && window.heroFallbackImages.length > 0) {
                const heroSection = document.getElementById('place-hero');
                if (heroSection) {
                    const idx = Math.floor(Math.random() * window.heroFallbackImages.length);
                    heroSection.style.backgroundImage = `url('${window.heroFallbackImages[idx]}')`;
                }
            }
        }

    } catch (err) {
        console.error('Yllättävä virhe:', err);
        showError();
    }
});


function showError() {
    const spinner = document.getElementById('loading-spinner');
    if (spinner) spinner.style.display = 'none';

    const errEl = document.getElementById('error-message');
    if (errEl) errEl.style.display = 'block';
}

async function loadMediaForPlace(place) {
    const mediaSection = document.getElementById('media-section');
    const heroContainer = document.getElementById('place-gallery-hero');
    const thumbsContainer = document.getElementById('place-gallery-thumbnails');
    const badge = document.getElementById('media-count-badge');
    const viewAllBtn = document.getElementById('btn-view-all-images');
    const totalCountSpan = document.getElementById('gallery-total-count');

    if (!mediaSection || !heroContainer || !thumbsContainer) return;

    try {
        let { data: images, error } = await aiSb
            .from('place_images')
            .select('*')
            .eq('place_id', place.place_id)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false });


        if (error || !images || images.length === 0) return;

        mediaSection.style.display = 'block';
        if (badge) badge.textContent = images.length;

        const storageBaseUrl = 'https://duxluwyqxvbmkkjzuzkz.supabase.co/storage/v1/object/public/';

        const getImgUrl = (img) => {
            if (img.image_url) return img.image_url;
            if (!img.storage_path) return '';
            return img.storage_path.startsWith('http') ? img.storage_path : (storageBaseUrl + img.storage_path);
        };

        const galleryItems = images.map(img => {
            const url = getImgUrl(img);
            return {
                src: url,
                msrc: url,
                w: img.width || 1600,
                h: img.height || 1600,
                alt: img.alt_text || img.caption || 'Kuva paikasta',
                caption: img.caption || ''
            };
        });
        
        // Render hero (ensimmäinen kuva)
        const heroImg = images[0];
        const heroUrl = getImgUrl(heroImg);
        heroContainer.innerHTML = `<img src="${heroUrl}" alt="${heroImg.alt_text || heroImg.caption || ''}" style="width: 100%; height: 100%; object-fit: cover;" data-pswp-idx="0">`;
        
        // Render thumbnails (seuraavat 4)
        const thumbImages = images.slice(1, 5);
        thumbsContainer.innerHTML = thumbImages.map((img, idx) => {
            const url = getImgUrl(img);
            return `<div style="aspect-ratio: 1; border-radius: 8px; overflow: hidden; cursor: pointer; background: #f1f5f9;">
                <img src="${url}" alt="${img.alt_text || img.caption || ''}" style="width: 100%; height: 100%; object-fit: cover;" data-pswp-idx="${idx + 1}">
            </div>`;
        }).join('');

        if (images.length > 5) {
            viewAllBtn.style.display = 'flex';
            if (totalCountSpan) totalCountSpan.textContent = images.length;
        }

        if (window.PhotoSwipeLightbox) {
            // Rakennetaan dataSource PhotoSwipelle
            const pswpDataSource = galleryItems.map(item => ({
                src: item.src,
                width: item.w,
                height: item.h,
                alt: item.alt,
                caption: item.caption
            }));

            let lightbox = new window.PhotoSwipeLightbox({
                pswpModule: window.PhotoSwipe,
                dataSource: pswpDataSource,
                padding: { top: 20, bottom: 20, left: 20, right: 20 },
                bgOpacity: 0.9
            });

            lightbox.init();

            // Avataan oikea kuva klikattaessa
            const onClick = (e) => {
                const imgEl = e.target.tagName === 'IMG' ? e.target : e.target.querySelector('img');
                if (imgEl && imgEl.hasAttribute('data-pswp-idx')) {
                    e.preventDefault();
                    lightbox.loadAndOpen(parseInt(imgEl.getAttribute('data-pswp-idx'), 10));
                }
            };
            
            heroContainer.addEventListener('click', onClick);
            thumbsContainer.addEventListener('click', onClick);
            
            viewAllBtn.addEventListener('click', () => {
                lightbox.loadAndOpen(0);
            });
        }

    } catch (err) {
        console.error('Virhe kuvien haussa:', err);
    }
}

async function loadMemoriesForPlace(place) {
    const memoriesSection = document.getElementById('memories-section');
    const memoriesList = document.getElementById('memories-teaser-list');
    if (!memoriesSection || !memoriesList) return;

    try {
        // Hae muistot ensin (ilman nested select - entity_id on polymorfinen)
        const placeIdsSet = new Set([place.place_id, place.id].filter(Boolean));
        if (Array.isArray(place.subPlaces)) {
            place.subPlaces.forEach(sp => {
                if (sp.id) placeIdsSet.add(sp.id);
                if (sp.place_id) placeIdsSet.add(sp.place_id);
            });
        }
        const placeIds = Array.from(placeIdsSet);

        const { data: memoriesData, error: memoriesError } = await aiSb
            .from('memories')
            .select('*')
            .in('place_id', placeIds)
            .order('year', { ascending: true });

        if (memoriesError || !memoriesData || memoriesData.length === 0) {
            memoriesSection.style.display = 'none';
            return;
        }
        memoriesSection.style.display = 'block';

        // Hae lähteet erikseen
        const memoryIds = memoriesData.map(m => m.id);
        const { data: sourcesData } = await aiSb
            .from('entity_sources')
            .select('*')
            .eq('entity_type', 'MEMORY')
            .in('entity_id', memoryIds);

        // Yhdistä lähteet muistoihin
        const memories = memoriesData.map(m => ({
            ...m,
            entity_sources: (sourcesData || []).filter(s => s.entity_id === m.id)
        }));

        memoriesList.innerHTML = memories.map(mem => {
            let icon = 'material-symbols:history-edu';
            if (mem.entity_sources && mem.entity_sources.length > 0) {
                const firstSource = mem.entity_sources[0];
                if (firstSource.media_type === 'VIDEO') icon = 'material-symbols:videocam';
                else if (firstSource.media_type === 'IMAGE') icon = 'material-symbols:image';
                else if (firstSource.source === 'OSM') icon = 'material-symbols:map';
            }

            const yearText = mem.year ? mem.year : 'Historia';
            const firstSourceUrl = mem.entity_sources.length > 0 ? mem.entity_sources[0].url : null;
            const clickHandler = firstSourceUrl ? `onclick="window.open('${firstSourceUrl}', '_blank')"` : '';
            const hoverStyles = firstSourceUrl ? `onmouseover="this.style.transform='scale(1.02)'; this.style.boxShadow='0 4px 16px rgba(225,29,72,0.1)';" onmouseout="this.style.transform='scale(1)'; this.style.boxShadow='none';"` : '';
            
            return `
            <div class="memory-card" ${clickHandler} ${hoverStyles} style="background: #fff0f2; border: 1px solid #ffe4e6; padding: 1rem; border-radius: 12px; display: flex; gap: 1rem; ${firstSourceUrl ? 'cursor: pointer;' : ''} transition: transform 0.2s;">
                <div style="font-weight: 800; font-size: 1.2rem; color: #e11d48; white-space: nowrap;">${yearText}</div>
                <div style="flex: 1;">
                    <div style="font-weight: 600; color: #1e293b; margin-bottom: 0.25rem;">${mem.title}</div>
                    ${mem.description ? `<div style="font-size: 0.85rem; color: #475569; margin-bottom: 0.5rem;">${mem.description}</div>` : ''}
                    <div style="font-size: 0.85rem; color: #64748b; display: flex; align-items: center; gap: 0.25rem;">
                        <span class="iconify" data-icon="${icon}"></span> 
                        ${mem.entity_sources.length} lähdettä
                        ${firstSourceUrl ? '<span style="color: #e11d48; margin-left: 4px;">&#8594; avaa</span>' : ''}
                    </div>
                </div>
            </div>
            `;
        }).join('');

    } catch (err) {
        console.error("Virhe muistojen haussa:", err);
    }
}

// ── APUFUNKTIOT ─────────────────────────────────────────────────────────────
function haversineKm(lat1, lon1, lat2, lon2) {
    if (!lat1 || !lon1 || !lat2 || !lon2) return null;
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

const toSlugGlobal = (text) => text.toString().toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/å/g, 'a')
    .replace(/[^\w\-]+/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '');

function isCompanyFeaturedPartnerActive(c) {
    if (!c || c.is_expired) return false;
    if (String(c.featured_partner || '').toLowerCase().trim() !== 'yes') return false;
    if (c.featured_until) {
        try {
            if (new Date(c.featured_until) < new Date()) return false;
        } catch (e) {}
    }
    return true;
}

function scoreCompanies(allCompanies, place, relations, tagMatches, visibilityData = [], parentPlace = null) {
    const results = [];
    const seenIds = new Set();
    const externalFeaturedPartners = [];

    // Koostetaan näkyvyys-Set nopeaa hakua varten
    const visibilitySet = new Set((visibilityData || []).map(v => String(v.company_id)));
    const visibilityPriorityMap = {};
    (visibilityData || []).forEach(v => {
        const id = String(v.company_id);
        if (!visibilityPriorityMap[id] || v.priority > visibilityPriorityMap[id].priority) {
            visibilityPriorityMap[id] = v;
        }
    });

    // Pisteytystaulukko: uudet relation_type-arvot (007) + vanhat arvot yhteensopivuuden vuoksi
    const RELATION_SCORES = {
        // Uudet (007_add_relation_type.sql)
        LOCATED_AT:      60,
        OPERATES_AT:     55,
        SERVICE_AT:      50,
        SERVES_VISITORS: 30,
        RECOMMENDED:     20,
        NEARBY_SERVICE:  15,
        GENERAL:         10,
        // Vanhat (place_relations -taulusta)
        HEAD_OFFICE:    100,
        INSIDE_PLACE:    90,
        EVENT_LOCATION:  50,
        PHOTO_LOCATION:  40,
        SERVICE_POINT:   40,
        PARTNER:         35,
        SPONSOR:         30
    };
    const RELATION_LABELS = {
        LOCATED_AT: 'Toimii paikassa', OPERATES_AT: 'Toimii paikassa',
        SERVICE_AT: 'Palvelee paikassa', SERVES_VISITORS: 'Palvelee kävijöitä',
        NEARBY_SERVICE: 'Lähipalvelu', RECOMMENDED: 'Suositeltu',
        HEAD_OFFICE: 'Toimipaikka', INSIDE_PLACE: 'Paikassa', 
        EVENT_LOCATION: 'Tapahtumapaikka', PHOTO_LOCATION: 'Kuvauspaikka',
        SERVICE_POINT: 'Palvelupiste', PARTNER: 'Kumppani', SPONSOR: 'Sponsori'
    };
    
    // Taso 1-2: Fyysinen sijainti + Relaatiot
    for (const company of allCompanies) {
        const compId = String(company.id);
        if (seenIds.has(compId)) continue;

        let score = 0, tier = 99;
        const reasons = [];
        
        // Fyysiset osumat sallitaan vain jos paikka on kaupallisesti kiinnostava
        if (place.commercial_visibility !== false) {
            // Fyysinen: alue_slug – tarkista sekä nykyinen paikka, sen alue_slug-kenttä että yläpaikka
            const cSlug = toSlugGlobal(company.alue_slug || '');
            const pSlug = toSlugGlobal(place.name || '');
            const pCanonSlug = place.canonical_name ? toSlugGlobal(place.canonical_name) : '';
            const pAreaSlug = place.alue_slug ? toSlugGlobal(place.alue_slug) : '';
            const parentSlug = parentPlace ? toSlugGlobal(parentPlace.name || parentPlace.canonical_name || '') : '';

            function areaSlugsMatch(s1, s2) {
                if (!s1 || !s2) return false;
                if (s1 === s2) return true;
                const n = (s) => s.replace(/[\-_\s]+/g, '').replace(/kk$/, '').replace(/en$/, '').replace(/an$/, '').replace(/kirkonkyla$/, '');
                const n1 = n(s1);
                const n2 = n(s2);
                if (n1 === n2 && n1.length > 2) return true;
                if (n1.length > 3 && n2.length > 3 && (n1.startsWith(n2) || n2.startsWith(n1))) return true;
                return false;
            }

            const isExactAreaMatch = cSlug && (
                areaSlugsMatch(cSlug, pSlug) ||
                areaSlugsMatch(cSlug, pCanonSlug) ||
                areaSlugsMatch(cSlug, pAreaSlug)
            );

            const isParentAreaMatch = cSlug && parentSlug && areaSlugsMatch(cSlug, parentSlug);

            if (isExactAreaMatch) {
                score += 80; tier = 1;
                reasons.push({ type: 'AREA', label: 'Toimipaikka' });
            } else if (isParentAreaMatch) {
                score += 50; tier = Math.min(tier, 2);
                reasons.push({ type: 'AREA', label: 'Lähialueella' });
            }
            
            // Fyysinen: etäisyys
            // Lasketaan etäisyys suoraan paikkaan ja yläpaikkaan
            const cLon = company.lon || company.lng;
            if (company.lat && cLon) {
                const distToPlace = (place.lat && place.lon) ? haversineKm(Number(company.lat), Number(cLon), Number(place.lat), Number(place.lon)) : null;
                const distToParent = (parentPlace && parentPlace.lat && parentPlace.lon) ? haversineKm(Number(company.lat), Number(cLon), Number(parentPlace.lat), Number(parentPlace.lon)) : null;

                const dist = distToPlace !== null ? distToPlace : distToParent;
                const distThreshold = distToPlace !== null ? 3.5 : 5.0;

                if (dist !== null && dist < distThreshold) {
                    const distScore = Math.max(10, Math.round(70 - (dist / distThreshold) * 60));
                    score += distScore;
                    tier = Math.min(tier, 1);
                    let distLabel = dist < 1 ? `${Math.round(dist*1000)} m` : `${dist.toFixed(1).replace('.', ',')} km`;
                    reasons.push({ type: 'NEAR', label: distLabel });
                }
            }
        }
        
        // Relaatiot (place_company_relations + place_relations)
        const cleanCompId = compId.replace(/^company-/, '');
        const rel = relations.find(r => {
            const eId = String(r.entity_id);
            const cleanEId = eId.replace(/^company-/, '');
            return eId === compId || cleanEId === cleanCompId;
        });
        if (rel) {
            const pts = RELATION_SCORES[rel.relation_type] || 25;
            score += pts;
            tier = (rel.relation_type === 'HEAD_OFFICE' || rel.relation_type === 'LOCATED_AT') ? 1 : Math.min(tier, 2);
            reasons.push({ type: rel.relation_type, label: RELATION_LABELS[rel.relation_type] || rel.relation_context || rel.relation_type });
        }
        
        // Taso 2: Ostettu näkyvyys (company_visibility)
        if (visibilitySet.has(compId)) {
            const visEntry = visibilityPriorityMap[compId];
            score += 40;
            tier = Math.min(tier, 2);
            const visLabel = visEntry?.visibility_type === 'PLACE_PARTNER' ? 'Paikkakumppani' :
                             visEntry?.visibility_type === 'AREA_PARTNER'  ? 'Aluekumppani'  :
                             visEntry?.visibility_type === 'THEME_PARTNER' ? 'Teemakumppani' : 'Kumppani';
            reasons.push({ type: 'VISIBILITY', label: visLabel });
        }

        // Taso 1+: Aktiivinen kumppani (featured_partner === 'yes')
        const isFeaturedPartner = isCompanyFeaturedPartnerActive(company);
        const hasLocalConnection = (score > 0);

        if (isFeaturedPartner) {
            if (hasLocalConnection) {
                // Yritys on paikan omalla lähialueella tai sillä on suora yhteys kohteeseen
                score += 250;
                tier = 1;
                reasons.unshift({ type: 'FEATURED_PARTNER', label: 'Aktiivinen kumppani' });
                seenIds.add(compId);
                results.push({ ...company, score, tier, reasons, isFeaturedForPlace: true });
            } else {
                // Yrityksellä ei ole suoraa paikallisyhteyttä tähän kohteeseen (kumppaninosto yli aluerajojen).
                // Kerätään ehdokkaisiin, joista arvotaan satunnainen nosto paikan ja kerran mukaan.
                externalFeaturedPartners.push({ company, compId });
            }
        } else if (tier <= 99 && score > 0) {
            seenIds.add(compId);
            results.push({ ...company, score, tier, reasons });
        }
    }

    // Satunnainen kumppaninosto yli aluerajojen (kohteissa, joihin kumppanilla ei ole omaa paikallisyhteyttä):
    // Vain kaupallisesti avoimissa kohteissa (place.commercial_visibility !== false).
    // Nosto on satunnainen sekä paikan että katselukerran mukaan (n. 40 % todennäköisyys).
    // Näin sama pääkumppani ei dominoi jokaista paikkaa joka kerta, vaan tilaa jää paikan omille toimijoille.
    const EXTERNAL_FEATURED_PROBABILITY = 0.40;
    if (place.commercial_visibility !== false && externalFeaturedPartners.length > 0) {
        const roll = Math.random();
        if (roll < EXTERNAL_FEATURED_PROBABILITY) {
            // Jos ehdokkaita on useampi, valitaan satunnaisesti tai featured_orderin mukaan
            const sortedCandidates = [...externalFeaturedPartners].sort((a, b) => {
                const oa = parseInt(a.company.featured_order, 10) || 99;
                const ob = parseInt(b.company.featured_order, 10) || 99;
                return oa !== ob ? oa - ob : (Math.random() - 0.5);
            });
            const chosen = sortedCandidates[0];
            seenIds.add(chosen.compId);
            results.push({
                ...chosen.company,
                score: 250,
                tier: 1,
                reasons: [{ type: 'FEATURED_PARTNER', label: 'Aktiivinen kumppani' }],
                isFeaturedForPlace: true
            });
            console.debug(`[scoreCompanies] Pääkumppani '${chosen.company.nimi || chosen.company.name}' nostettu satunnaisesti kohteeseen '${place.name || place.canonical_name}' (arpa: ${roll.toFixed(2)} < ${EXTERNAL_FEATURED_PROBABILITY})`);
        } else {
            console.debug(`[scoreCompanies] Ei ulkoista kumppaninostoa tällä katselukerralla kohteeseen '${place.name || place.canonical_name}' (arpa: ${roll.toFixed(2)} >= ${EXTERNAL_FEATURED_PROBABILITY})`);
        }
    }
    
    // Taso 3: Semanttinen Tag Match
    if (tagMatches && Array.isArray(tagMatches) && place.commercial_visibility !== false) {
        for (const match of tagMatches) {
            const numId = String(match.company_id).replace('company-', '');
            if (seenIds.has(numId) || seenIds.has(match.company_id)) continue;
            
            const company = allCompanies.find(c => String(c.id) === numId || String(c.id) === match.company_id);
            if (!company) continue;
            
            const tagScore = Math.min(100, Math.round((match.matched_tags.length / 5) * 100));
            results.push({ 
                ...company, 
                score: tagScore, 
                tier: 3, 
                tagScore,
                matchedTags: match.matched_tags, 
                reasons: [] 
            });
            seenIds.add(numId);
        }
    }
    
    return results;
}

/**
 * Lataa paikkaan kytketyn Paikkastudion virtuaalitilan / opastaulun (jos olemassa)
 * ja näyttää interaktiivisen upotuksen tietoa-paikasta.html sivulla.
 */
async function loadVirtualSpaceForPlace(place) {
    const section = document.getElementById('virtual-space-section');
    const iframe = document.getElementById('virtual-space-iframe');
    const titleEl = document.getElementById('virtual-space-title');
    const descEl = document.getElementById('virtual-space-desc');
    const fsBtn = document.getElementById('virtual-space-fullscreen-btn');

    if (!section || !iframe) return;

    if (!place) {
        section.style.display = 'none';
        iframe.src = '';
        return;
    }

    const PAIKKASTUDIO_BASE = 'https://laukaainfo-paikkastudio.web.app';
    const STUDIO_SB_URL = 'https://iesfqckxotgsqcedvgea.supabase.co';
    const STUDIO_SB_KEY = 'sb_publishable_QYmlPFpXID_f6xhYZP9TZg_9IAvBzmT';

    const placeId = place.id || '';
    const placeCode = place.place_id || '';
    const placeName = (place.name || place.canonical_name || '').toLowerCase();

    try {
        const conds = [];
        if (placeId) conds.push(`place_id.eq.${encodeURIComponent(placeId)}`);
        if (placeCode && placeCode !== placeId) conds.push(`place_id.eq.${encodeURIComponent(placeCode)}`);

        let queryUrl = `${STUDIO_SB_URL}/rest/v1/digital_spaces?select=id,slug,title,description,place_id,cover_image_url,status,created_at,updated_at&status=eq.published&order=updated_at.desc`;
        if (conds.length > 0) {
            queryUrl += `&or=(${conds.join(',')})`;
        } else {
            section.style.display = 'none';
            return;
        }

        const resp = await fetch(queryUrl, {
            headers: {
                'apikey': STUDIO_SB_KEY,
                'Authorization': `Bearer ${STUDIO_SB_KEY}`
            }
        });

        let data = [];
        if (resp.ok) {
            data = await resp.json();
        }

        // Varahaku: jos ei suoraa ID-osumaa, mutta paikka liittyy Haarlaan
        if ((!data || data.length === 0) && placeName.includes('haarla')) {
            const fallbackResp = await fetch(
                `${STUDIO_SB_URL}/rest/v1/digital_spaces?select=id,slug,title,description,place_id,cover_image_url,status,created_at,updated_at&status=eq.published&slug=eq.haarla-konttori`,
                {
                    headers: {
                        'apikey': STUDIO_SB_KEY,
                        'Authorization': `Bearer ${STUDIO_SB_KEY}`
                    }
                }
            );
            if (fallbackResp.ok) {
                data = await fallbackResp.json();
            }
        }

        if (Array.isArray(data) && data.length > 0) {
            section.style.display = 'block';

            const tabsContainer = document.getElementById('virtual-space-tabs');

            function activateSpace(space) {
                if (titleEl) {
                    titleEl.textContent = space.title || 'Virtuaalinen tila & opastaulu';
                }
                if (descEl) {
                    descEl.textContent = space.description || 'Tutki kohteen digitaalista ympäristöä, esineitä ja arkistomateriaaleja.';
                }
                if (fsBtn) {
                    fsBtn.href = `${PAIKKASTUDIO_BASE}/space/${space.slug}`;
                }
                const targetSrc = `${PAIKKASTUDIO_BASE}/embed/${space.slug}`;
                if (iframe.src !== targetSrc) {
                    iframe.src = targetSrc;
                }

                // Päivitetään frame-containerin koko orientaation mukaan
                const frameContainer = document.getElementById('virtual-space-frame-container');
                if (frameContainer) {
                    const isPortrait = space.orientation === 'portrait';
                    if (isPortrait) {
                        // Pystysuunta: kapea ja pitkä, sopii mobiilinäytölle
                        frameContainer.style.height = '';
                        frameContainer.style.aspectRatio = '9/16';
                        frameContainer.style.maxWidth = '460px';
                        frameContainer.style.maxHeight = '85vh';
                        frameContainer.style.margin = '0 auto';
                    } else {
                        // Vaakasuunta (oletus)
                        frameContainer.style.height = '520px';
                        frameContainer.style.aspectRatio = '';
                        frameContainer.style.maxWidth = '';
                        frameContainer.style.maxHeight = '';
                        frameContainer.style.margin = '';
                    }
                }

                // Kuunnellaan iframen lähettämiä viestejä todellisesta kuvasuhteesta (toimii pystykuvilla automaattisesti)
                if (!window.__virtualSpaceMsgBound) {
                    window.__virtualSpaceMsgBound = true;
                    window.addEventListener('message', (ev) => {
                        if (!ev.data) return;
                        if (ev.data.type === 'VIRTUAL_SPACE_READY' || ev.data.type === 'VIRTUAL_SPACE_ASPECT_RATIO') {
                            const fc = document.getElementById('virtual-space-frame-container');
                            if (!fc) return;
                            const isP = ev.data.orientation === 'portrait' || (ev.data.aspectRatio && ev.data.aspectRatio < 0.95);
                            if (isP) {
                                fc.style.height = '';
                                fc.style.aspectRatio = ev.data.aspectRatio ? `${ev.data.aspectRatio}` : '9/16';
                                fc.style.maxWidth = '460px';
                                fc.style.maxHeight = '85vh';
                                fc.style.margin = '0 auto';
                            } else {
                                fc.style.height = '520px';
                                fc.style.aspectRatio = '';
                                fc.style.maxWidth = '';
                                fc.style.maxHeight = '';
                                fc.style.margin = '';
                            }
                        }
                    });
                }

                // Päivitetään välilehtien aktiivisuuskorostus
                if (tabsContainer) {
                    Array.from(tabsContainer.children).forEach((btn) => {
                        const isActive = btn.dataset.slug === space.slug;
                        btn.style.background = isActive ? '#d97706' : '#f8fafc';
                        btn.style.color = isActive ? '#ffffff' : '#475569';
                        btn.style.borderColor = isActive ? '#b45309' : '#e2e8f0';
                        btn.style.fontWeight = isActive ? '700' : '600';
                        btn.style.boxShadow = isActive ? '0 2px 6px rgba(217,119,6,0.25)' : 'none';
                    });
                }
            }

            // Jos samaan kohteeseen on kytketty useampi virtuaalitila, näytetään välilehdet/kytkimet
            if (tabsContainer) {
                if (data.length > 1) {
                    tabsContainer.style.display = 'flex';
                    tabsContainer.innerHTML = data.map((sp, idx) => `
                        <button type="button" data-slug="${sp.slug}" style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 6px 14px; border-radius: 999px; font-size: 0.8rem; font-weight: 600; cursor: pointer; border: 1px solid #e2e8f0; background: #f8fafc; color: #475569; transition: all 0.15s ease; white-space: nowrap; outline: none;" onmouseover="if(this.dataset.slug !== '${data[0].slug}'){this.style.background='#f1f5f9';}" onmouseout="if(!this.style.color.includes('255')){this.style.background='#f8fafc';}">
                            <span class="iconify" data-icon="material-symbols:view-in-ar" style="font-size: 1rem;"></span>
                            <span>${sp.title || `Virtuaalitila ${idx + 1}`}</span>
                        </button>
                    `).join('');

                    data.forEach((sp) => {
                        const btn = tabsContainer.querySelector(`[data-slug="${sp.slug}"]`);
                        if (btn) {
                            btn.addEventListener('click', () => activateSpace(sp));
                        }
                    });
                } else {
                    tabsContainer.style.display = 'none';
                    tabsContainer.innerHTML = '';
                }
            }

            // Aktivoidaan oletuksena ensimmäinen tila
            activateSpace(data[0]);
        } else {
            section.style.display = 'none';
            iframe.src = '';
        }
    } catch (err) {
        console.warn('Paikkastudio virtuaalitilan haku epäonnistui:', err);
        section.style.display = 'none';
    }
}

async function renderPlace(place, relatedItems, aiProfileData, aiFaqData, allSources = [], allContents = [], scoredCompanies = [], parentPlace = null, subPlaces = [], allCompanies = []) {
    const spinner = document.getElementById('loading-spinner');
    if (spinner) spinner.style.display = 'none';

    const errEl = document.getElementById('error-message');
    if (errEl) errEl.style.display = 'none';

    const contentEl = document.getElementById('place-content');
    if (contentEl) contentEl.style.display = 'block';

    // Perustiedot
    const nameEl = document.getElementById('place-name');
    if (nameEl) nameEl.textContent = place.name || place.canonical_name || 'Nimetön paikka';

    const typeEl = document.getElementById('place-type');
    if (typeEl) typeEl.textContent = getTypeLabel(place.type);

    const muniEl = document.getElementById('place-municipality');
    if (muniEl) muniEl.textContent = place.municipality || 'Laukaa';
    
    // Kuvaus (short_description + description / AI)
    const parts = [];
    const shortDesc = (place.short_description || '').trim();
    const fullDesc = (place.description || '').trim();
    const aiSummary = (aiProfileData && aiProfileData.summary ? aiProfileData.summary : '').trim();

    if (shortDesc) {
        parts.push(`<p class="place-short-description" style="font-size: 1.15rem; font-weight: 500; color: var(--text-main); line-height: 1.65; margin-bottom: 0.9rem;">${shortDesc}</p>`);
    }

    if (aiSummary && aiSummary !== shortDesc) {
        parts.push(`<p class="ai-summary" style="font-size: 1.02rem; color: var(--text-main); line-height: 1.7; margin-bottom: 1rem;">${aiSummary}</p>`);
    } else if (fullDesc && fullDesc !== shortDesc) {
        parts.push(`<p>${fullDesc}</p>`);
    }

    let descHtml = parts.join('');
    
    // Ylimääräinen "place_content" -kenttä
    if (place.place_content) {
        descHtml += `<div style="margin-top: 1.5rem;" class="place-content-extra">${place.place_content}</div>`;
    }

    const descEl = document.getElementById('display-description');
    if (descEl) descEl.innerHTML = descHtml;

    // Lataa Paikkastudion virtuaalitila jos kohteelle on kytketty sellainen
    loadVirtualSpaceForPlace(place);

    // Tilastot
    const effectiveCompanies = (Array.isArray(scoredCompanies) && scoredCompanies.length > 0)
        ? scoredCompanies.filter(c => c.tier <= 2)
        : relatedItems.filter(i => i.type === 'business' || i.type === 'association' || i.type === 'service');
    const others = relatedItems.filter(i => i.type !== 'business' && i.type !== 'association' && i.type !== 'service');
    
    const statCompanies = document.getElementById('stat-companies');
    const statCompaniesLabel = document.getElementById('stat-companies-label');
    const statCompaniesRow = document.getElementById('stat-companies-row') || (statCompanies ? statCompanies.closest('.place-stat-pill, .stat-row') : null);
    if (statCompanies) {
        statCompanies.textContent = effectiveCompanies.length;
        if (statCompaniesLabel) {
            const isToimijaa = statCompaniesLabel.textContent.includes('toimij');
            statCompaniesLabel.textContent = effectiveCompanies.length === 1 
                ? (isToimijaa ? 'toimija' : 'yritys') 
                : (isToimijaa ? 'toimijaa' : 'yritystä');
        }
        if (statCompaniesRow) {
            statCompaniesRow.style.display = effectiveCompanies.length > 0 ? '' : 'none';
        }
        // Näytä säde-badge kun yrityksiä löytyy
        const radiusBadge = document.getElementById('stat-radius-badge');
        if (radiusBadge) {
            radiusBadge.style.display = effectiveCompanies.length > 0 ? 'inline' : 'none';
        }
    }
    
    const statObservations = document.getElementById('stat-observations');
    const statObservationsLabel = document.getElementById('stat-observations-label');
    const statObservationsRow = document.getElementById('stat-observations-row') || (statObservations ? statObservations.closest('.place-stat-pill, .stat-row') : null);
    if (statObservations) {
        statObservations.textContent = others.length;
        if (statObservationsLabel) {
            statObservationsLabel.textContent = others.length === 1 ? 'havainto' : 'havaintoa';
        }
        if (statObservationsRow) {
            statObservationsRow.style.display = others.length > 0 ? '' : 'none';
        }
    }

    updateNetworkStatsVisibility();

    // Teemat / Liittyy teemoihin
    const themesSection = document.getElementById('themes-section');
    const themesList = document.getElementById('network-tags-list');
    if (themesSection && themesList) {
        const uniqueThemes = new Set();
        
        const normalizeTheme = (t) => {
            if (!t) return t;
            let normalized = t.trim().charAt(0).toUpperCase() + t.trim().slice(1).toLowerCase();
            // Fix known typos
            if (normalized === 'Hyvinvoinri') return 'Hyvinvointi';
            return normalized;
        };

        // Lisää AI-teemat jos olemassa
        if (aiProfileData && aiProfileData.themes && Array.isArray(aiProfileData.themes)) {
            aiProfileData.themes.forEach(t => uniqueThemes.add(normalizeTheme(t)));
        }

        // Lisää tyyppi
        if (place.type) uniqueThemes.add(normalizeTheme(getTypeLabel(place.type)));
        
        // Lisää relaatioista löytyvät
        relatedItems.forEach(i => {
            if (i.type && i.type !== 'observation' && i.type !== 'other') {
                uniqueThemes.add(normalizeTheme(getTypeLabel(i.type)));
            }
        });

        // Lisää theme_places- ja entity_tags-tauluista hyväksytyt paikan aidot teemat
        try {
            const { data: rpcThemes } = await aiSb.rpc('fetch_publishable_themes', { p_place_id: place.place_id });
            if (rpcThemes && rpcThemes.length > 0) {
                rpcThemes.forEach(tp => {
                    const tagName = tp.tag_name || tp.name || tp.tag_id;
                    if (tagName) uniqueThemes.add(normalizeTheme(tagName));
                });
            } else {
                const [tpRes, etRes] = await Promise.all([
                    aiSb.from('theme_places').select('tag_id, tags(name)').eq('place_id', place.place_id),
                    aiSb.from('entity_tags').select('tag_id, tags(name)').eq('entity_type', 'place').eq('entity_id', place.place_id)
                ]);

                if (tpRes.data && tpRes.data.length > 0) {
                    tpRes.data.forEach(tp => {
                        const tagName = tp.tags?.name || tp.tag_id;
                        if (tagName) uniqueThemes.add(normalizeTheme(tagName));
                    });
                }

                if (etRes.data && etRes.data.length > 0) {
                    etRes.data.forEach(et => {
                        const tagName = et.tags?.name || et.tag_id;
                        if (tagName) uniqueThemes.add(normalizeTheme(tagName));
                    });
                }
            }
        } catch(e) {
            console.warn('Paikan teemojen haku epäonnistui:', e);
        }
        
        const themesArray = Array.from(uniqueThemes);
        if (themesArray.length > 0) {
            themesSection.style.display = 'block';
            // Tagit toimivat linkkeinä teema-sivulle – place_id välittyy mukana kontekstuaalista hakua varten
            themesList.innerHTML = themesArray.map(t => {
                const tagSlug = encodeURIComponent(t.toLowerCase());
                // Välitetään place.place_id, jolloin teema.html tietää mistä paikasta tultiin
                const placeIdForTag = place.place_id ? `&place_id=${encodeURIComponent(place.place_id)}` : '';
                return `<a href="teema.html?tag=${tagSlug}${placeIdForTag}" class="network-tag" style="cursor:pointer; text-decoration:none;" title="${t} – ${place.name || place.canonical_name || 'tämä paikka'} lähialueella">
                    <span class="iconify" data-icon="material-symbols:tag"></span> ${t}
                </a>`;
            }).join('');
        } else {
            themesSection.style.display = 'none';
        }
    }


    // Aktiviteetit ("Mitä täällä voi tehdä?")
    const activitiesSection = document.getElementById('activities-section');
    const activitiesList = document.getElementById('activities-list');
    if (activitiesSection && activitiesList && aiProfileData && aiProfileData.activities && Array.isArray(aiProfileData.activities) && aiProfileData.activities.length > 0) {
        activitiesSection.style.display = 'block';
        
        activitiesList.innerHTML = aiProfileData.activities.map(act => {
            let icon = 'material-symbols:local-activity-outline';
            const nameLower = act.toLowerCase();
            if (nameLower.includes('uinti')) icon = 'material-symbols:pool-outline';
            if (nameLower.includes('hiihto')) icon = 'material-symbols:downhill-skiing-outline';
            if (nameLower.includes('ulkoilu') || nameLower.includes('kävely')) icon = 'material-symbols:directions-walk-outline';
            if (nameLower.includes('pyöräily')) icon = 'material-symbols:directions-bike-outline';
            if (nameLower.includes('pallopeli') || nameLower.includes('jalkapallo')) icon = 'material-symbols:sports-soccer-outline';
            if (nameLower.includes('kuntoilu')) icon = 'material-symbols:fitness-center-outline';
            if (nameLower.includes('kalastus')) icon = 'material-symbols:phishing-outline';
            if (nameLower.includes('luistelu')) icon = 'material-symbols:ice-skating-outline';

            return `
            <div class="activity-pill" onclick="openTagModal('${act}', '${icon}')" style="display: flex; align-items: center; gap: 0.5rem; background: #f1f5f9; padding: 0.6rem 1.2rem; border-radius: 50px; font-weight: 600; cursor: pointer; transition: all 0.2s; border: 1px solid transparent;" onmouseover="this.style.background='#e2e8f0'; this.style.borderColor='#cbd5e1'" onmouseout="this.style.background='#f1f5f9'; this.style.borderColor='transparent'">
                <span class="iconify" data-icon="${icon}" style="font-size: 1.2rem; color: var(--accent);"></span>
                ${act}
            </div>
            `;
        }).join('');
    }

    // Sopii erityisesti (visitor_types)
    const visitorSection = document.getElementById('visitor-types-section');
    const visitorList = document.getElementById('visitor-types-list');
    const vtData = aiProfileData?.visitor_types || place?.visitor_types;
    if (visitorSection && visitorList && Array.isArray(vtData) && vtData.length > 0) {
        visitorSection.style.display = 'block';
        const visitorIcons = {
            'Perheet': '👨\u200d👩\u200d👧', 'Lapset': '🧒', 'Nuoret': '🧑',
            'Seniorit': '👴', 'Urheilijat': '🏃', 'Retkeilijät': '🚶',
            'Pyöräilijät': '🚴', 'Valokuvaajat': '📷', 'Yritykset': '🏢',
            'Ryhmät': '👥', 'Koiranomistajat': '🐕'
        };
        visitorList.innerHTML = vtData.map(vt => {
            const icon = visitorIcons[vt] || '👤';
            return `<span style="display:inline-flex;align-items:center;gap:0.35rem;background:#f0f9ff;border:1px solid #bae6fd;border-radius:50px;padding:0.4rem 0.9rem;font-size:0.88rem;font-weight:600;color:#0369a1;">${icon} ${vt}</span>`;
        }).join('');
    }

    // UKK (FAQ) – käytä place_faq:a ensisijaisesti, fallback place_profile
    const effectiveFaq = (aiFaqData?.faq?.length > 0) ? aiFaqData.faq :
                         (aiProfileData?.faq?.length > 0) ? aiProfileData.faq : null;

    // UKK (FAQ)
    const faqSection = document.getElementById('faq-section');
    const faqList = document.getElementById('faq-list');
    if (faqSection && faqList && effectiveFaq && effectiveFaq.length > 0) {
        faqSection.style.display = 'block';
        
        faqList.innerHTML = effectiveFaq.map(faqItem => {
            const qText = faqItem.q || faqItem.question || '';
            const aText = faqItem.a || faqItem.answer || '';
            
            if (!qText && !aText) return '';
            
            return `
            <details class="service-accordion">
                <summary>
                    <span style="display: flex; align-items: center; gap: 0.5rem;">
                        <span class="iconify" data-icon="material-symbols:info-outline" style="color: var(--accent);"></span>
                        ${qText}
                    </span>
                    <span class="iconify accordion-icon" data-icon="material-symbols:expand-more"></span>
                </summary>
                <div class="service-content">
                    ${aText}
                </div>
            </details>
            `;
        }).join('');
    }

    // Aikajana (Havainnot) ladataan ja hallinnoidaan erillisessä loadPlaceObservations-funktiossa,
    // joka hakee oikeat hyväksytyt havainnot Supabasesta ja näyttää ne oletuksena suljetussa haitarissa.

    // Verkostoyhteydet ja Yritykset (4-tasomalli)
    renderCompanies(scoredCompanies, allSources, allContents, place, allCompanies);
    renderRelations(relatedItems, allSources, allContents); // Vanha renderointi jäljelle jääville (muut kuin yritykset)

    // Paikan omat lisäsisällöt (place_content ilman entity_id:tä)
    let servicesContainer = document.getElementById('place-sources-list');
    if (allContents) {
        const placeContents = allContents.filter(c => !c.entity_id || String(c.entity_id) === String(place.place_id));
        if (!servicesContainer && placeContents.length > 0) {
            const introSec = document.getElementById('intro-section');
            if (introSec && introSec.parentNode) {
                let extraSec = document.getElementById('place-extra-content-section');
                if (!extraSec) {
                    extraSec = document.createElement('section');
                    extraSec.id = 'place-extra-content-section';
                    extraSec.className = 'content-block';
                    extraSec.innerHTML = '<h2>Videot ja lisäsisällöt</h2><div id="place-sources-list" style="display:grid; gap:1rem;"></div>';
                    introSec.parentNode.insertBefore(extraSec, introSec.nextSibling);
                }
                servicesContainer = document.getElementById('place-sources-list');
            }
        }
        if (servicesContainer && placeContents.length > 0) {
            servicesContainer.innerHTML = placeContents.map(c => {
                let mediaHtml = '';
                if (c.media_url) {
                    if (c.content_type === 'VIDEO' || c.storage_provider === 'YOUTUBE' || /youtu\.be\/|youtube\.com/i.test(c.media_url)) {
                        let yid = '';
                        if (c.media_url.includes('v=')) yid = c.media_url.split('v=')[1].split('&')[0];
                        else if (c.media_url.includes('youtu.be/')) yid = c.media_url.split('youtu.be/')[1].split('?')[0];
                        else if (c.media_url.includes('/shorts/')) yid = c.media_url.split('/shorts/')[1].split('?')[0];
                        mediaHtml = yid ? `<div style="margin-top:10px;"><iframe style="width:100%; aspect-ratio: 16/9; border-radius:8px;" src="https://www.youtube.com/embed/${yid}" frameborder="0" allowfullscreen></iframe></div>` : '';
                    } else if (c.content_type === 'PHOTO') {
                        mediaHtml = `<div style="margin-top:8px;"><img src="${c.media_url}" alt="${c.title}" style="max-width:100%; border-radius:8px;"></div>`;
                    }
                }
                return `<div style="padding: 1rem; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0;">
                    <div style="font-weight: 700; color: #1e293b; margin-bottom: 0.25rem;">${c.title || ''}</div>
                    ${c.description ? `<div style="font-size: 0.85rem; color: #64748b;">${c.description}</div>` : ''}
                    ${mediaHtml}
                </div>`;
            }).join('');
        } else if (servicesContainer) {
            servicesContainer.innerHTML = '';
        }
    }

    // Kartta ja sijaintinapit
    if (place.lat && place.lon) {
        const mapSec = document.getElementById('map-section');
        if (mapSec) mapSec.style.display = 'block';
        const isAreaPage = place.type === 'AREA' || (place.type && place.type.toUpperCase() === 'AREA') || !!window.PLACE_CONTEXT || location.pathname.includes('laukaa.html') || location.pathname.includes('lievestuore.html') || location.pathname.includes('leppavesi.html') || location.pathname.includes('vihtavuori.html') || location.pathname.includes('vehnia.html');
        // Hakutilanteessa yhdistetään kaikki yritykset (allCompanies) pisteytyksen kanssa,
        // jotta hakusanaan täsmäävät yritykset löytyvät vaikka niillä score === 0
        const activeSearchQ = (new URLSearchParams(window.location.search).get('q') || new URLSearchParams(window.location.search).get('tag') || '').trim();
        let companiesForMap = scoredCompanies;
        if (activeSearchQ && Array.isArray(allCompanies) && allCompanies.length > 0) {
            // Lisätään allCompanies-listalta ne, joita ei jo ole scoredCompanies:ssa
            const scoredIds = new Set(scoredCompanies.map(c => String(c.id)));
            const extraCompanies = allCompanies
                .filter(c => !scoredIds.has(String(c.id)) && (c.lat || c.lon))
                .map(c => ({ ...c, score: 0, tier: 99, reasons: [] }));
            companiesForMap = [...scoredCompanies, ...extraCompanies];
            console.debug('[map] Hakusana "' + activeSearchQ + '" → scoredCompanies:', scoredCompanies.length, '+ extra:', extraCompanies.length, '= yhteensä:', companiesForMap.length);
        }
        initPlaceMap(place.lat, place.lon, place.name || place.canonical_name, subPlaces, companiesForMap, isAreaPage);
        
        const routeBtn = document.getElementById('btn-route');
        if (routeBtn) {
            routeBtn.setAttribute('onclick', `window.open('https://maps.google.com/?q=${place.lat},${place.lon}', '_blank')`);
        }
        
        const svBtn = document.getElementById('btn-streetview');
        if (svBtn) {
            svBtn.style.display = 'inline-flex';
            svBtn.setAttribute('onclick', `window.open('https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${place.lat},${place.lon}', '_blank')`);
        }

        // Lisätietolinkit (external_links) – haetaan places-taulusta, aiProfileData:sta tai websitestä
        let rawExternalLinks = place.external_links;
        if ((!rawExternalLinks || (Array.isArray(rawExternalLinks) && rawExternalLinks.length === 0)) && aiProfileData && aiProfileData.external_links) {
            rawExternalLinks = aiProfileData.external_links;
        }
        if (typeof rawExternalLinks === 'string') {
            try { rawExternalLinks = JSON.parse(rawExternalLinks); } catch (e) { rawExternalLinks = []; }
        }
        let externalLinks = Array.isArray(rawExternalLinks) ? rawExternalLinks : [];

        // Fallback: jos places.website on asetettu mutta ei external_links-taulukossa
        if (place.website && !externalLinks.some(l => (typeof l === 'string' ? l : l.url) === place.website)) {
            externalLinks.unshift({
                type: 'OFFICIAL',
                title: place.name || 'Virallinen verkkosivusto',
                url: place.website,
                verified: true
            });
        }

        // Yhdistetään myös place_sources-taulun lisätietolinkit (allSources)
        if (Array.isArray(allSources) && allSources.length > 0) {
            allSources
                .slice()
                .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100))
                .forEach(src => {
                    const srcUrl = (src && src.url ? String(src.url).trim() : '');
                    if (!srcUrl || !/^https?:\/\//i.test(srcUrl)) return;
                    if (!externalLinks.some(l => ((typeof l === 'string' ? l : (l.url || l.href || l.link)) || '').toLowerCase() === srcUrl.toLowerCase())) {
                        externalLinks.push({
                            type: (src.source_type || 'OTHER').toUpperCase(),
                            title: src.title || 'Lisätietoja',
                            url: srcUrl,
                            verified: true
                        });
                    }
                });
        }

        // Normalisoidaan linkit (tukee sekä merkkijonoja että olioita)
        externalLinks = externalLinks.map(l => {
            if (!l) return null;
            if (typeof l === 'string') {
                return { type: 'OFFICIAL', title: 'Verkkosivusto', url: l, verified: true };
            }
            return {
                type: (l.type || 'OFFICIAL').toUpperCase(),
                title: l.title || l.name || 'Verkkosivusto',
                url: l.url || l.href || l.link || '',
                verified: l.verified !== undefined ? l.verified : true
            };
        }).filter(l => l && l.url && /^https?:\/\//i.test(l.url));

        if (externalLinks.length > 0) {
            const typeLabels = {
                FINNA: { label: 'Kuvat ja arkistoaineistot', icon: 'material-symbols:photo-library-outline', color: '#0284c7', order: 1 },
                MUSEOVIRASTO: { label: 'Museoviraston aineistot', icon: 'material-symbols:account-balance', color: '#7c3aed', order: 2 },
                YOUTUBE: { label: 'Videot', icon: 'material-symbols:play-circle-outline', color: '#dc2626', order: 3 },
                OFFICIAL: { label: 'Viralliset verkkosivut', icon: 'material-symbols:language', color: '#0284c7', order: 4 },
                ARTICLE: { label: 'Artikkelit ja julkaisut', icon: 'material-symbols:article-outline', color: '#0f766e', order: 5 },
                CATALOG: { label: 'Tietokanta / Luettelo', icon: 'material-symbols:menu-book', color: '#7c3aed', order: 6 },
                BOOKING: { label: 'Varauspalvelu', icon: 'material-symbols:calendar-month', color: '#059669', order: 7 },
                SOCIAL: { label: 'Sosiaalinen media', icon: 'material-symbols:share', color: '#db2777', order: 8 },
                MAP: { label: 'Karttapalvelu', icon: 'material-symbols:map', color: '#d97706', order: 9 },
                EVENTS: { label: 'Tapahtumat', icon: 'material-symbols:event', color: '#dc2626', order: 10 },
                MENU: { label: 'Menu / Hinnasto', icon: 'material-symbols:restaurant-menu', color: '#65a30d', order: 11 },
                OTHER: { label: 'Muut lähteet', icon: 'material-symbols:open-in-new', color: '#475569', order: 12 },
            };

            // Renderöidään näkyvä haitariosio "Lisää tietoa tästä paikasta"
            const accSection = document.getElementById('place-sources-accordion-section');
            const accList = document.getElementById('place-sources-accordion-list');
            const accBadge = document.getElementById('place-sources-count-badge');
            const escSrc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            if (accSection && accList) {
                const grouped = new Map();
                externalLinks.forEach(link => {
                    const key = typeLabels[link.type] ? link.type : 'OTHER';
                    if (!grouped.has(key)) grouped.set(key, []);
                    grouped.get(key).push(link);
                });

                const sortedGroups = Array.from(grouped.entries()).sort((a, b) => {
                    const orderA = (typeLabels[a[0]] || typeLabels.OTHER).order;
                    const orderB = (typeLabels[b[0]] || typeLabels.OTHER).order;
                    return orderA - orderB;
                });

                accList.innerHTML = sortedGroups.map(([groupType, links]) => {
                    const meta = typeLabels[groupType] || typeLabels.OTHER;
                    const itemsHtml = links.map(link => `
                        <a href="${escSrc(link.url)}" target="_blank" rel="noopener noreferrer"
                           style="display:flex;align-items:center;gap:0.75rem;padding:0.7rem 0.9rem;border-radius:10px;border:1px solid #e2e8f0;text-decoration:none;color:#1e293b;background:#f8fafc;transition:background 0.15s;"
                           onmouseover="this.style.background='#f0f9ff'" onmouseout="this.style.background='#f8fafc'">
                            <span class="iconify" data-icon="${meta.icon}" style="font-size:1.25rem;color:${meta.color};flex-shrink:0;"></span>
                            <span style="flex:1;min-width:0;">
                                <span style="display:block;font-weight:700;font-size:0.92rem;color:#0f172a;">${escSrc(link.title)}</span>
                                <span style="display:block;font-size:0.75rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escSrc(link.url)}</span>
                            </span>
                            <span class="iconify" data-icon="material-symbols:open-in-new" style="font-size:1rem;color:#94a3b8;flex-shrink:0;"></span>
                        </a>
                    `).join('');

                    return `
                        <div>
                            <h3 style="font-size:0.85rem;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:0.04em;margin:0 0 0.5rem;display:flex;align-items:center;gap:0.4rem;">
                                <span class="iconify" data-icon="${meta.icon}" style="color:${meta.color};font-size:1rem;"></span>
                                ${escSrc(meta.label)}
                            </h3>
                            <div style="display:flex;flex-direction:column;gap:0.45rem;">
                                ${itemsHtml}
                            </div>
                        </div>
                    `;
                }).join('');

                if (accBadge) {
                    accBadge.textContent = `${externalLinks.length}`;
                    accBadge.style.display = 'inline-block';
                }
                accSection.style.display = 'block';
            }

            // Luo popup-paneeli
            const panel = document.createElement('div');
            panel.id = 'external-links-panel';
            panel.style.cssText = `
                display: none; position: fixed; z-index: 9999;
                background: #fff; border: 1px solid #e2e8f0; border-radius: 16px;
                box-shadow: 0 16px 48px rgba(0,0,0,0.2); padding: 1.25rem;
                min-width: 280px; max-width: min(360px, calc(100vw - 24px));
                animation: fadeInUp 0.18s ease;
            `;

            const linksHtml = externalLinks.map(link => {
                const meta = typeLabels[link.type] || typeLabels.OTHER;
                return `
                <a href="${link.url}" target="_blank" rel="noopener noreferrer"
                   style="display:flex;align-items:center;gap:0.75rem;padding:0.65rem 0.85rem;border-radius:10px;border:1px solid #f1f5f9;text-decoration:none;color:#1e293b;background:#f8fafc;transition:background 0.15s;margin-bottom:0.5rem;"
                   onmouseover="this.style.background='#f0f9ff'" onmouseout="this.style.background='#f8fafc'">
                    <span class="iconify" data-icon="${meta.icon}" style="font-size:1.2rem;color:${meta.color};flex-shrink:0;"></span>
                    <span style="flex:1;min-width:0;">
                        <span style="display:block;font-weight:700;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${link.title}</span>
                        <span style="display:block;font-size:0.72rem;color:#94a3b8;">${meta.label}</span>
                    </span>
                    <span class="iconify" data-icon="material-symbols:open-in-new" style="font-size:0.9rem;color:#cbd5e1;flex-shrink:0;"></span>
                </a>`;
            }).join('');

            panel.innerHTML = `
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.85rem;">
                    <p style="margin:0;font-size:0.78rem;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">🔗 Lisätietolinkit</p>
                    <button id="close-ext-links" style="background:none;border:none;cursor:pointer;color:#94a3b8;font-size:1.1rem;line-height:1;padding:2px 6px;border-radius:6px;" onmouseover="this.style.background='#f1f5f9'" onmouseout="this.style.background='none'">×</button>
                </div>
                ${linksHtml}
                <p style="margin:0.5rem 0 0;font-size:0.7rem;color:#cbd5e1;text-align:right;">Linkit tarkastettu LaukaaInfon toimesta</p>
            `;
            document.body.appendChild(panel);

            document.getElementById('close-ext-links')?.addEventListener('click', () => {
                panel.style.display = 'none';
            });
            document.addEventListener('click', (e) => {
                if (!panel.contains(e.target) && e.target.id !== 'btn-external-links') {
                    panel.style.display = 'none';
                }
            });

            // Luo nappi toimintopainikkeiden sekaan
            const svContainer = svBtn?.parentElement || document.querySelector('.action-buttons');
            if (svContainer && !document.getElementById('btn-external-links')) {
                const extBtn = document.createElement('button');
                extBtn.id = 'btn-external-links';
                extBtn.className = 'btn btn-light';
                extBtn.style.cssText = `
                    display: inline-flex; align-items: center; gap: 0.45rem;
                    padding: 0.5rem 1rem; background: #eff6ff; color: #1d4ed8;
                    border: 1.5px solid #bfdbfe; border-radius: 50px; cursor: pointer;
                    font-size: 0.82rem; font-weight: 700; transition: all 0.2s;
                    white-space: nowrap;
                `;
                const btnLabel = externalLinks.length === 1 && externalLinks[0].title ? 'Verkkosivut' : 'Lisätietoja';
                extBtn.innerHTML = `<span class="iconify" data-icon="material-symbols:link" style="font-size:1rem;"></span> ${btnLabel}`;
                extBtn.onmouseover = () => { extBtn.style.background = '#dbeafe'; extBtn.style.borderColor = '#93c5fd'; };
                extBtn.onmouseout = () => { extBtn.style.background = '#eff6ff'; extBtn.style.borderColor = '#bfdbfe'; };
                extBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const rect = extBtn.getBoundingClientRect();
                    panel.style.display = 'block';
                    const panelW = 340;
                    let left = rect.left + window.scrollX;
                    if (left + panelW > window.innerWidth - 12) left = window.innerWidth - panelW - 12;
                    panel.style.left = `${Math.max(8, left)}px`;
                    panel.style.top = `${rect.bottom + window.scrollY + 8}px`;
                });
                svContainer.appendChild(extBtn);
            }
        }
    }

    // Jakolinkki-toiminnallisuus (Dropdown)
    const shareBtn = document.getElementById('share-place-btn');
    if (shareBtn) {
        const rawName = place.canonical_name || place.name || place.place_id;
        const safeName = encodeURIComponent(rawName.replace(/\s+/g, '_'));
        const baseUrl = window.location.origin + window.location.pathname;
        const shareUrl = `${baseUrl}?name=${safeName}`;

        let sharePanel = document.getElementById('share-dropdown-panel');
        if (!sharePanel) {
            sharePanel = document.createElement('div');
            sharePanel.id = 'share-dropdown-panel';
            sharePanel.style.cssText = `
                display: none; position: absolute; z-index: 9999;
                background: #fff; border: 1px solid #e2e8f0; border-radius: 14px;
                box-shadow: 0 12px 40px rgba(0,0,0,0.2); padding: 1rem;
                min-width: 260px; flex-direction: column; gap: 0.75rem;
            `;
            sharePanel.innerHTML = `
                <p style="margin:0 0 0.5rem; font-size:0.8rem; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.5px;">Jaa kohde</p>
                <button id="share-copy-link-btn" style="display:flex; align-items:center; gap:0.75rem; width:100%; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:0.7rem 1rem; cursor:pointer; font-weight:600; font-size:0.9rem; color:#1e293b; transition:background 0.2s;">
                    <span class="iconify" data-icon="material-symbols:link" style="font-size:1.2rem; color:#0284c7;"></span>
                    Kopioi linkki
                </button>
                <button id="share-qr-btn" style="display:flex; align-items:center; gap:0.75rem; width:100%; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:0.7rem 1rem; cursor:pointer; font-weight:600; font-size:0.9rem; color:#1e293b; transition:background 0.2s;">
                    <span class="iconify" data-icon="material-symbols:qr-code" style="font-size:1.2rem; color:#7c3aed;"></span>
                    Luo QR-koodi
                </button>
                <div id="share-qr-container" style="display:none; flex-direction:column; align-items:center; gap:0.75rem; padding-top:0.5rem; border-top:1px solid #f1f5f9;">
                    <img id="share-qr-img" src="" alt="QR-koodi" style="width:160px; height:160px; border-radius:8px; border:1px solid #e2e8f0;">
                    <button id="share-qr-copy-btn" style="display:flex; align-items:center; gap:0.5rem; background:#7c3aed; color:#fff; border:none; border-radius:8px; padding:0.5rem 1.1rem; cursor:pointer; font-weight:600; font-size:0.85rem;">
                        <span class="iconify" data-icon="material-symbols:download" style="font-size:1rem;"></span>
                        Tallenna QR
                    </button>
                </div>
            `;
            document.body.appendChild(sharePanel);
        }

        shareBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isVisible = sharePanel.style.display === 'flex';
            sharePanel.style.display = isVisible ? 'none' : 'flex';
            if (!isVisible) {
                const rect = shareBtn.getBoundingClientRect();
                sharePanel.style.top = (window.scrollY + rect.bottom + 8) + 'px';
                
                // Varmista ettei mene oikeasta reunasta yli (mobiilissa)
                let leftPos = window.scrollX + rect.left;
                if (leftPos + 280 > window.innerWidth) {
                    leftPos = window.innerWidth - 290;
                }
                sharePanel.style.left = Math.max(10, leftPos) + 'px';
                
                if (window.Iconify) window.Iconify.scan(sharePanel);
            }
        });

        document.addEventListener('click', (e) => {
            if (e.target.closest('#share-copy-link-btn')) {
                navigator.clipboard.writeText(shareUrl).then(() => {
                    const btn = document.getElementById('share-copy-link-btn');
                    const orig = btn.innerHTML;
                    btn.innerHTML = '<span class="iconify" data-icon="material-symbols:check" style="font-size:1.2rem; color:#059669;"></span> Kopioitu!';
                    btn.style.borderColor = '#059669';
                    setTimeout(() => { btn.innerHTML = orig; btn.style.borderColor = ''; }, 2500);
                }).catch(() => alert('Jakolinkki: ' + shareUrl));
            }
            if (e.target.closest('#share-qr-btn')) {
                const qrContainer = document.getElementById('share-qr-container');
                const qrImg = document.getElementById('share-qr-img');
                const encoded = encodeURIComponent(shareUrl);
                qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encoded}&format=png&margin=10`;
                qrContainer.style.display = 'flex';
                document.getElementById('share-qr-btn').style.display = 'none';
            }
            if (e.target.closest('#share-qr-copy-btn')) {
                const qrImg = document.getElementById('share-qr-img');
                fetch(qrImg.src).then(res => res.blob()).then(blob => {
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `laukaainfo-qr-${safeName}.png`;
                    a.click();
                    URL.revokeObjectURL(a.href);
                });
            }
            if (!e.target.closest('#share-dropdown-panel') && !e.target.closest('#share-place-btn')) {
                if (sharePanel) sharePanel.style.display = 'none';
            }
        });
    }

    // Hierarkia: murupolku (jos alakohde) ja alakohteet (jos pääkohde)
    renderHierarchyNav(place, parentPlace);
    renderSubplaces(subPlaces, place);

    // Ladataan lähipaikat tag-pilvenä
    renderNearbyPlaces(place);
}

// ── HIERARKIA: MURUPOLKU (ALAKOHDE → YLÄPAIKKA) ────────────────────────────
function renderHierarchyNav(place, parentPlace) {
    const nav = document.getElementById('parent-navigation');
    if (!nav) return;

    if (parentPlace) {
        // Ollaan alakohteessa – näytetään linkki yläpaikkaan
        const parentName = parentPlace.name || parentPlace.canonical_name || 'Yläpaikka';
        const parentUrl = `tietoa-paikasta.html?id=${encodeURIComponent(parentPlace.place_id)}`;
        nav.style.display = 'flex';
        nav.innerHTML = `
            <a href="${parentUrl}" class="parent-nav-link">
                <span class="iconify" data-icon="material-symbols:arrow-back-rounded"></span>
                <span class="parent-nav-label">Osa aluetta:</span>
                <span class="parent-nav-name">${parentName}</span>
            </a>
        `;
    } else {
        nav.style.display = 'none';
    }
}

// ── HIERARKIA: ALAKOHTEET (PÄÄKOHDE → ALAKOHTEET) ──────────────────────────
function renderSubplaces(subPlaces, parentPlace) {
    const section = document.getElementById('subplaces-section');
    const list = document.getElementById('subplaces-list');
    if (!section || !list) return;

    if (!subPlaces || subPlaces.length === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';

    const VISIBLE_LIMIT = 4; // Haitariraja: yli tästä näytetään "Näytä kaikki"

    const compactSubplaces = subPlaces.filter(sp => sp.importance === 1);
    const mainSubplaces = subPlaces.filter(sp => sp.importance !== 1);

    // Rakentaa yhden subplace-kortin HTML:n
    function buildSubplaceCard(sp) {
        const spName = sp.name || sp.canonical_name || 'Kohde';
        const typeLabel = getPlaceLevelLabel(sp.place_level, sp.type);
        const icon = getPlaceLevelIcon(sp.place_level, sp.type);
        return `
            <div class="subplace-card" onclick="openSubplaceModal('${sp.place_id}', '${escapeForAttr(spName)}', '${escapeForAttr(sp.description || '')}', '${sp.lat || ''}', '${sp.lon || ''}', '${typeLabel}', '${icon}')">
                <span class="subplace-icon iconify" data-icon="${icon}"></span>
                <div class="subplace-info">
                    <div class="subplace-name">${spName}</div>
                    ${sp.description ? `<div class="subplace-desc">${sp.description.substring(0, 80)}${sp.description.length > 80 ? '...' : ''}</div>` : ''}
                </div>
                <span class="subplace-arrow iconify" data-icon="material-symbols:chevron-right"></span>
            </div>
        `;
    }

    let html = '';

    // Compact (importance=1) lista – näytetään aina kokonaan omana blokkina
    if (compactSubplaces.length > 0) {
        html += `<div style="display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 1.5rem; background: #f8fafc; padding: 1rem; border-radius: 12px; border: 1px solid #e2e8f0;">
            <h4 style="margin: 0 0 0.5rem 0; font-size: 0.95rem; color: #475569; font-weight: 600;">Palvelut ja kohteet</h4>
            <div style="display: flex; flex-direction: column; gap: 0.5rem;">
                ${compactSubplaces.map(sp => {
                    const spName = sp.name || sp.canonical_name || 'Kohde';
                    const icon = getPlaceLevelEmoji(sp.type);
                    return `<div style="display: flex; align-items: center; gap: 0.75rem; font-size: 0.95rem; color: #1e293b;">
                        <span style="font-size: 1.25rem;">${icon}</span>
                        <span>${spName}</span>
                    </div>`;
                }).join('')}
            </div>
        </div>`;
    }

    // Main-kortit haitarilla
    if (mainSubplaces.length > 0) {
        const visible = mainSubplaces.slice(0, VISIBLE_LIMIT);
        const hidden  = mainSubplaces.slice(VISIBLE_LIMIT);

        html += visible.map(buildSubplaceCard).join('');

        if (hidden.length > 0) {
            html += `<div class="subplaces-overflow" id="subplaces-overflow">
                ${hidden.map(buildSubplaceCard).join('')}
            </div>
            <button class="subplaces-toggle-btn" id="subplaces-toggle-btn"
                onclick="toggleSubplacesAccordion()"
                aria-expanded="false">
                <span class="toggle-icon iconify" data-icon="material-symbols:expand-more-rounded"></span>
                <span id="subplaces-toggle-label">Näytä kaikki (${mainSubplaces.length})</span>
            </button>`;
        }
    }

    list.innerHTML = html;
}

function toggleSubplacesAccordion() {
    const overflow = document.getElementById('subplaces-overflow');
    const btn      = document.getElementById('subplaces-toggle-btn');
    const label    = document.getElementById('subplaces-toggle-label');
    if (!overflow || !btn) return;

    const isOpen = overflow.classList.contains('open');
    overflow.classList.toggle('open', !isOpen);
    btn.classList.toggle('open', !isOpen);
    btn.setAttribute('aria-expanded', String(!isOpen));

    const total = btn.closest('.subplaces-list')
        ? btn.closest('.subplaces-list').querySelectorAll('.subplace-card').length
        : '';
    label.textContent = isOpen ? `Näytä kaikki (${total || ''})` : 'Näytä vähemmän';
}



function getPlaceLevelEmoji(type) {
    const emojis = {
        'BEACH': '🏊',
        'NATURE': '🌲',
        'SERVICE': 'ℹ️',
        'ROUTE': '🚶',
        'EVENT_LOCATION': '🏟️',
        'BUILDING': '🏠'
    };
    return emojis[type] || '📍';
}

function getPlaceLevelLabel(level, type) {
    const levelMap = { 'AREA': 'Alue', 'LANDMARK': 'Nähtävyys', 'SUBPLACE': 'Kohde', 'POI': 'Piste' };
    const typeMap = { 'NATURE': 'Luontokohde', 'SERVICE': 'Palvelu', 'BEACH': 'Uimaranta', 'ROUTE': 'Reitti' };
    return levelMap[level] || typeMap[type] || 'Kohde';
}

function getPlaceLevelIcon(level, type) {
    if (level === 'AREA') return 'material-symbols:map-outline';
    if (level === 'LANDMARK') return 'material-symbols:landscape-outline';
    const typeIconMap = {
        'NATURE': 'material-symbols:park-outline',
        'SERVICE': 'material-symbols:storefront-outline',
        'BEACH': 'material-symbols:beach-access-outline',
        'ROUTE': 'material-symbols:route-outline',
        'BUILDING': 'material-symbols:home-outline',
        'EVENT_LOCATION': 'material-symbols:event-outline',
    };
    return typeIconMap[type] || 'material-symbols:place-outline';
}

function escapeForAttr(str) {
    return String(str).replace(/'/g, '&#39;').replace(/"/g, '&quot;').replace(/\n/g, ' ');
}

// ── ALAKOHDE MODAL ──────────────────────────────────────────────────────────
function openSubplaceModal(placeId, name, description, lat, lon, typeLabel, icon) {
    const modal = document.getElementById('subplace-modal');
    if (!modal) return;

    document.getElementById('subplace-modal-title').textContent = name;
    document.getElementById('subplace-modal-type').textContent = typeLabel;
    document.getElementById('subplace-modal-desc').textContent = description || 'Tarkempi kuvaus ladataan...';

    const fullPageBtn = document.getElementById('subplace-modal-fullpage');
    if (fullPageBtn) {
        fullPageBtn.style.display = 'inline-flex';
        fullPageBtn.href = `tietoa-paikasta.html?id=${encodeURIComponent(placeId)}`;
    }

    const mapBtn = document.getElementById('subplace-modal-map');
    if (lat && lon) {
        mapBtn.style.display = 'inline-flex';
        mapBtn.setAttribute('onclick', `window.open('https://maps.google.com/?q=${lat},${lon}', '_blank')`);
    } else {
        mapBtn.style.display = 'none';
    }

    // Jos kuvaus on lyhyt, haetaan tarkempi kuvaus Supabasesta
    if (!description && window.aiSb) {
        aiSb.from('places').select('description').eq('place_id', placeId).single()
            .then(r => {
                if (r.data && r.data.description) {
                    document.getElementById('subplace-modal-desc').textContent = r.data.description;
                }
            });
    }

    modal.style.display = 'flex';
    requestAnimationFrame(() => {
        modal.querySelector('.subplace-modal-content').style.transform = 'translateY(0)';
    });
}

function closeSubplaceModal() {
    const modal = document.getElementById('subplace-modal');
    if (!modal) return;
    const content = modal.querySelector('.subplace-modal-content');
    content.style.transform = 'translateY(100%)';
    setTimeout(() => { modal.style.display = 'none'; }, 300);
}

// Suljetaan modal taustaa klikkaamalla
document.addEventListener('click', (e) => {
    const modal = document.getElementById('subplace-modal');
    if (modal && e.target === modal) closeSubplaceModal();
});

// ── HAVAINTO MODAL ──────────────────────────────────────────────────────────
async function getFirebaseDbForObs() {
    if (!window.firebase) {
        try {
            await loadScript('https://www.gstatic.com/firebasejs/9.22.2/firebase-app-compat.js');
            await loadScript('https://www.gstatic.com/firebasejs/9.22.2/firebase-firestore-compat.js');
        } catch (e) {
            console.warn('Firebase lataus epäonnistui:', e);
        }
    }
    if (window.firebase && !window._lfApp) {
        window._lfApp = firebase.initializeApp({
            apiKey: 'AIzaSyA6l0FosuiXh9KxFfD5Q92BCP1EWbH8LN4',
            authDomain: 'lostnfound-f0d25.firebaseapp.com',
            projectId: 'lostnfound-f0d25',
        }, 'lostnfound');
    }
    return window.firebase ? firebase.firestore(window._lfApp) : null;
}

async function openObservationModal(id, name, description) {
    const modal = document.getElementById('subplace-modal');
    if (!modal) return;

    const decodedName = name ? decodeURIComponent(name) : 'Havainto';
    const decodedDesc = description ? decodeURIComponent(description) : '';

    document.getElementById('subplace-modal-title').textContent = decodedName;
    document.getElementById('subplace-modal-type').textContent = 'HAVAINTO';
    document.getElementById('subplace-modal-desc').textContent = decodedDesc || 'Haetaan havainnon tietoja...';

    const fullPageBtn = document.getElementById('subplace-modal-fullpage');
    if (fullPageBtn) fullPageBtn.style.display = 'none';

    const mapBtn = document.getElementById('subplace-modal-map');
    if (mapBtn) mapBtn.style.display = 'none';

    modal.style.display = 'flex';
    requestAnimationFrame(() => {
        modal.querySelector('.subplace-modal-content').style.transform = 'translateY(0)';
    });

    if (!id) return;

    try {
        const db = await getFirebaseDbForObs();
        let foundData = null;

        if (db) {
            // 1. Kokeillaan Firebase observations -kokoelmasta
            try {
                const obsDoc = await db.collection('observations').doc(id).get();
                if (obsDoc && obsDoc.exists) {
                    foundData = obsDoc.data();
                }
            } catch(e) {}

            if (!foundData) {
                // 2. Kokeillaan Firebase lostItems -kokoelmasta
                try {
                    const lostDoc = await db.collection('lostItems').doc(id).get();
                    if (lostDoc && lostDoc.exists) {
                        foundData = lostDoc.data();
                    }
                } catch(e) {}
            }
        }

        if (foundData) {
            const title = foundData.title || foundData.name || decodedName;
            const categoryStr = foundData.category ? `[${foundData.category}] ` : '';
            const desc = foundData.description || foundData.area || foundData.address || '';
            const dateStr = foundData.createdAt?.toDate ? foundData.createdAt.toDate().toLocaleDateString('fi-FI') : (foundData.timestamp?.toDate ? foundData.timestamp.toDate().toLocaleDateString('fi-FI') : '');

            document.getElementById('subplace-modal-title').textContent = title;
            
            let contentHtml = '';
            if (categoryStr || dateStr) {
                contentHtml += `<div style="font-size:0.85rem; font-weight:600; color:#059669; margin-bottom:0.5rem;">${categoryStr}${dateStr ? ' • ' + dateStr : ''}</div>`;
            }
            contentHtml += `<div style="color:var(--text-main); line-height:1.5;">${desc || 'Ei tarkempaa kuvausta.'}</div>`;
            
            const imgs = foundData.imageUrls || (foundData.imageUrl1 ? [foundData.imageUrl1, foundData.imageUrl2].filter(Boolean) : []);
            if (imgs && imgs.length > 0) {
                contentHtml += `<div style="display:flex; gap:0.5rem; margin-top:0.75rem; overflow-x:auto;">${imgs.map(u => `<img src="${u}" style="max-height:160px; border-radius:8px; object-fit:cover;" />`).join('')}</div>`;
            }

            const appCtaHtml = `
                <div style="margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; display: flex; justify-content: flex-end;">
                    <a href="https://play.google.com/store/apps/details?id=fi.mediazoo.lostrefound" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:0.4rem; background:#059669; color:#fff; padding:0.5rem 1.2rem; border-radius:50px; font-size:0.85rem; font-weight:700; text-decoration:none; box-shadow:0 2px 6px rgba(5,150,105,0.2);">
                        <span class="iconify" data-icon="material-symbols:phone-iphone"></span> Avaa LostReFoundissa →
                    </a>
                </div>
            `;
            document.getElementById('subplace-modal-desc').innerHTML = contentHtml + appCtaHtml;
            return;
        }

        const fallbackCtaHtml = `
            <div style="margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; display: flex; justify-content: flex-end;">
                <a href="https://play.google.com/store/apps/details?id=fi.mediazoo.lostrefound" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:0.4rem; background:#059669; color:#fff; padding:0.5rem 1.2rem; border-radius:50px; font-size:0.85rem; font-weight:700; text-decoration:none; box-shadow:0 2px 6px rgba(5,150,105,0.2);">
                    <span class="iconify" data-icon="material-symbols:phone-iphone"></span> Avaa LostReFoundissa →
                </a>
            </div>
        `;

        if (window.aiSb) {
            const { data: obsData } = await aiSb.from('observations').select('*').eq('id', id).maybeSingle();
            if (obsData) {
                document.getElementById('subplace-modal-title').textContent = obsData.title || decodedName;
                const obsImg = obsData.photo_url || (obsData.images && obsData.images[0]);
                const imgHtml = obsImg ? `<div style="margin-top:0.75rem;"><img src="${obsImg}" style="width:100%; max-height:300px; object-fit:cover; border-radius:8px;" alt="${obsData.title || 'Kuva'}" /></div>` : '';
                const linkHtml = obsData.external_url ? `<div style="margin-top:0.75rem;"><a href="${obsData.external_url}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:0.4rem; color:#2563eb; font-weight:600; text-decoration:underline;">🌐 ${obsData.external_source || 'Avaa verkko-osoite'} →</a></div>` : '';
                document.getElementById('subplace-modal-desc').innerHTML = `<div style="color:var(--text-main); line-height:1.5;">${obsData.description || decodedDesc || 'Ei tarkempaa kuvausta.'}</div>` + imgHtml + linkHtml + fallbackCtaHtml;
                return;
            }
            const { data: postData } = await aiSb.from('posts').select('*').eq('id', id).maybeSingle();
            if (postData && postData.visibility !== 'code_protected') {
                document.getElementById('subplace-modal-title').textContent = postData.title || decodedName;
                const postImg = postData.image_url;
                const imgHtml = postImg ? `<div style="margin-top:0.75rem;"><img src="${postImg}" style="width:100%; max-height:300px; object-fit:cover; border-radius:8px;" alt="${postData.title || 'Kuva'}" /></div>` : '';
                document.getElementById('subplace-modal-desc').innerHTML = `<div style="color:var(--text-main); line-height:1.5;">${postData.description || postData.content || decodedDesc || 'Ei tarkempaa kuvausta.'}</div>` + imgHtml + fallbackCtaHtml;
                return;
            }
            const { data: encData } = await (aiSb || window.LaukaaSupabase).from('encounters_public').select('*').eq('id', id).maybeSingle();
            if (encData) {
                document.getElementById('subplace-modal-title').textContent = encData.title || decodedName;
                const encImg = encData.image_url || encData.photo_url;
                const imgHtml = encImg ? `<div style="margin-top:0.75rem;"><img src="${encImg}" style="width:100%; max-height:300px; object-fit:cover; border-radius:8px;" alt="${encData.title || 'Kuva'}" /></div>` : '';
                const linkHtml = encData.external_url ? `<div style="margin-top:0.75rem;"><a href="${encData.external_url}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:0.4rem; color:#2563eb; font-weight:600; text-decoration:underline;">🌐 ${encData.external_source || 'Avaa verkko-osoite'} →</a></div>` : '';
                document.getElementById('subplace-modal-desc').innerHTML = `<div style="color:var(--text-main); line-height:1.5;">${encData.description || decodedDesc || 'Ei tarkempaa kuvausta.'}</div>` + imgHtml + linkHtml + fallbackCtaHtml;
                return;
            }
        }
        
        // Perus-fallback
        document.getElementById('subplace-modal-desc').innerHTML = `<div style="color:var(--text-main); line-height:1.5;">${decodedDesc || 'Ei tarkempaa kuvausta.'}</div>` + fallbackCtaHtml;
    } catch (err) {
        console.warn('Virhe havainnon hakemisessa:', err);
    }
}

const TYPE_LABELS = {
    'business': 'Yritys',
    'service': 'Palvelu',
    'association': 'Yhdistys',
    'actor': 'Toimija',
    'actor_link': 'Toimija / Yhdistys',
    'event': 'Tapahtuma',
    'offer': 'Tarjous',
    'product': 'Tuote'
};
function isCompanySearchMatch(comp, searchQuery) {
    if (!searchQuery || typeof searchQuery !== 'string') return false;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return false;

    // Suomen kielen taivutusleikkuri (stemming) esim. valokuvaaja -> valokuva, valokuvaus -> valokuva
    let qStem = q;
    if (q.length > 4) {
        if (q.endsWith('aja') || q.endsWith('äjä')) qStem = q.slice(0, -3);
        else if (q.endsWith('us') || q.endsWith('ys')) qStem = q.slice(0, -2);
        else if (q.endsWith('inen')) qStem = q.slice(0, -4);
        else if (q.endsWith('sta') || q.endsWith('stä')) qStem = q.slice(0, -3);
        else if (q.endsWith('lla') || q.endsWith('llä')) qStem = q.slice(0, -3);
        else if (q.endsWith('issa') || q.endsWith('issä')) qStem = q.slice(0, -4);
    }

    const fields = [
        comp.nimi, comp.name,
        comp.mainoslause, comp.esittely, comp.description,
        comp.tags, comp.kategoria, comp.kunta, comp.municipality,
        comp.palvelutapa, comp.service_note
    ];
    if (comp._placeRelationInfo && comp._placeRelationInfo.matchedPlaceName) {
        fields.push(comp._placeRelationInfo.matchedPlaceName);
    }

    const haystack = fields.filter(Boolean).join(' ').toLowerCase();

    // 1. Suora osuma tai kantasanan osuma
    if (haystack.includes(q) || (qStem.length >= 4 && haystack.includes(qStem))) {
        return true;
    }

    // 2. Teemakohtaiset synonyymit ja toimialalaajennukset
    const THEME_SYNONYMS = {
        'autohuolto': ['huolto', 'korjaamo', 'rengas', 'autokorjaamo', 'autohuollot', 'autokorjaamot', 'autopalvelu', 'katsastus', 'ad-autohuolto'],
        'autohuollot': ['huolto', 'korjaamo', 'rengas', 'autokorjaamo', 'autohuollot', 'autokorjaamot', 'autopalvelu', 'katsastus', 'ad-autohuolto'],
        'autokorjaamo': ['huolto', 'korjaamo', 'rengas', 'autokorjaamo', 'autohuollot', 'autokorjaamot', 'autopalvelu', 'katsastus', 'ad-autohuolto'],
        'autokorjaamot': ['huolto', 'korjaamo', 'rengas', 'autokorjaamo', 'autohuollot', 'autokorjaamot', 'autopalvelu', 'katsastus', 'ad-autohuolto'],
        'kampaamo': ['parturi', 'kampaamo', 'parturi-kampaamo', 'hius', 'kampaaja', 'hiustenleikkaus'],
        'parturi': ['parturi', 'kampaamo', 'parturi-kampaamo', 'hius', 'kampaaja', 'hiustenleikkaus'],
        'ravintola': ['ravintola', 'lounas', 'ruoka', 'kahvila', 'pizzeria', 'pitsa', 'hampurilainen'],
        'lounas': ['lounas', 'lounasravintola', 'buffet', 'ruokailu', 'ravintola']
    };

    const synList = THEME_SYNONYMS[q];
    if (synList && synList.length > 0) {
        const cat = (comp.kategoria || '').toLowerCase();
        if (q.startsWith('auto') && (cat === 'autokorjaamot' || cat === 'auto ja kuljetus')) {
            if (synList.some(s => haystack.includes(s))) return true;
        }
        if (synList.some(s => haystack.includes(s))) {
            return true;
        }
    }

    return false;
}

function renderCompanies(scoredCompanies, allSources = [], allContents = [], currentPlace = null, allCompanies = []) {
    const listTier12 = document.getElementById('companies-list');
    const containerTier3 = document.getElementById('semantic-matches-container');
    const listTier3 = document.getElementById('semantic-matches-list');
    const containerTier4 = document.getElementById('premium-partners-container');
    const listTier4 = document.getElementById('premium-partners-list');
    
    const activeSearchQ = (new URLSearchParams(window.location.search).get('q') || new URLSearchParams(window.location.search).get('tag') || '').trim();
    
    let tier1and2;
    if (activeSearchQ) {
        const sourceForSearch = (Array.isArray(allCompanies) && allCompanies.length > 0) ? allCompanies : scoredCompanies;
        tier1and2 = sourceForSearch.filter(c => isCompanySearchMatch(c, activeSearchQ));
        const statCompaniesEl = document.getElementById('stat-companies');
        if (statCompaniesEl) statCompaniesEl.textContent = tier1and2.length;
        const compSection = document.getElementById('companies-section');
        if (compSection && tier1and2.length > 0) compSection.style.display = 'block';
    } else {
        tier1and2 = scoredCompanies.filter(c => c.tier <= 2).sort((a,b) => {
            const aFeatured = Boolean(a.isFeaturedForPlace || (a.reasons && a.reasons.some(r => r.type === 'FEATURED_PARTNER')));
            const bFeatured = Boolean(b.isFeaturedForPlace || (b.reasons && b.reasons.some(r => r.type === 'FEATURED_PARTNER')));
            if (aFeatured && !bFeatured) return -1;
            if (!aFeatured && bFeatured) return 1;

            if (a.tier !== b.tier) return a.tier - b.tier;

            const aIsPartner = a.reasons && a.reasons.some(r => r.type === 'VISIBILITY');
            const bIsPartner = b.reasons && b.reasons.some(r => r.type === 'VISIBILITY');
            if (aIsPartner && !bIsPartner) return -1;
            if (!aIsPartner && bIsPartner) return 1;

            const aTier = a.subscription_tier || 1;
            const bTier = b.subscription_tier || 1;
            if (aTier !== bTier) return bTier - aTier;

            const aHasExtra = allSources.some(s => String(s.entity_id) === String(a.id)) || 
                              allContents.some(c => String(c.entity_id) === String(a.id));
            const bHasExtra = allSources.some(s => String(s.entity_id) === String(b.id)) || 
                              allContents.some(c => String(c.entity_id) === String(b.id));
                              
            if (aHasExtra && !bHasExtra) return -1;
            if (!aHasExtra && bHasExtra) return 1;
            
            return b.score - a.score;
        });
    }
    const tier3 = scoredCompanies.filter(c => c.tier === 3).sort((a,b) => b.tagScore - a.tagScore).slice(0, 6); // Näytetään max 6
    const tier4 = scoredCompanies.filter(c => c.tier === 4).sort((a,b) => b.score - a.score);
    
    // Yleinen HTML generaattori korteille
    const generateCardHtml = (item, isSemantic = false) => {
        const isFeatured = Boolean(item.isFeaturedForPlace || (item.reasons && item.reasons.some(r => r.type === 'FEATURED_PARTNER')));
        const isPartner = isFeatured || (item.reasons && item.reasons.some(r => r.type === 'VISIBILITY'));
        const subTier = item.subscription_tier || 1;
        
        let linkUrl = '?id=' + item.id;
        if (String(item.id).startsWith('yritys_') || String(item.id).startsWith('company-') || item.type === 'business' || item.type === 'COMPANY' || item.nimi) {
            linkUrl = 'yrityskortti.html?id=' + item.id;
        }
        
        const displayName = item.nimi || item.name || item.id;
        const displayIcon = isFeatured ? '⭐' : (isPartner ? '⭐' : (subTier === 2 ? '💎' : ''));
        const displayTitle = `${displayName} ${displayIcon}`;
        
        let thumbUrl = normalizeMediaUrl(item.logo) || (item.images && normalizeMediaUrl(item.images[0])) || normalizeMediaUrl(item.image) || null;
        
        const itemSources = allSources.filter(s => String(s.entity_id) === String(item.id));
        const itemContents = allContents.filter(c => String(c.entity_id) === String(item.id));
        const hasExtraContent = itemSources.length > 0 || itemContents.length > 0;
        
        if (!thumbUrl) {
            const imgSource = itemSources.find(s => s.source_type === 'PHOTO' || s.source_type === 'IMAGE');
            if (imgSource) thumbUrl = normalizeMediaUrl(imgSource.url);
            else {
                const imgContent = itemContents.find(c => c.content_type === 'PHOTO' && c.media_url);
                if (imgContent) thumbUrl = normalizeMediaUrl(imgContent.media_url);
            }
        }
        
        const thumbWrapHtml = thumbUrl
            ? `<div class="card-thumb-wrap card-thumb-logo"><img src="${thumbUrl}" alt="Logo" loading="lazy" onerror="this.parentElement.style.display='none';" /></div>`
            : '';
            
        let subtitleHtml = '';
        if (isSemantic && item.matchedTags) {
            const barWidth = Math.min(100, item.tagScore || 0);
            subtitleHtml = `
                <div style="margin-top: 0.5rem;">
                    <div style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; color: #15803d; font-weight: 600; margin-bottom: 0.25rem;">
                        <span class="iconify" data-icon="material-symbols:match-case"></span> Sopii profiiliin
                    </div>
                </div>
            `;
        } else if (item.reasons && item.reasons.length > 0) {
            subtitleHtml = `
                <div style="margin-top: 0.5rem; display: flex; flex-wrap: wrap; gap: 0.5rem;">
                    ${item.reasons.map(r => `<span style="font-size: 0.75rem; font-weight: 600; padding: 0.2rem 0.6rem; border-radius: 50px; background: #e0f2fe; color: #0369a1; display:flex; align-items:center; gap:0.25rem;"><span class="iconify" data-icon="${r.type === 'AREA' ? 'material-symbols:location-on' : 'material-symbols:storefront'}"></span> ${r.label}</span>`).join('')}
                </div>
            `;
        }

        const headerHtml = `
            <div class="card-header-grid">
                <div class="card-icon-text">
                    <div class="list-icon-wrapper" style="margin:0; flex-shrink: 0; margin-top: 2px;">
                        <span class="iconify list-icon" data-icon="${isSemantic ? 'material-symbols:auto-awesome' : 'material-symbols:storefront-outline'}"></span>
                    </div>
                    <div style="flex: 1; min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                            <span style="font-weight: 700; font-size: 1.05rem; color: var(--dark-text);">${displayTitle}</span>
                        </div>
                        ${subtitleHtml}
                    </div>
                </div>
                ${thumbWrapHtml}
            </div>
        `;

        const isPlaceRelation = item.reasons && item.reasons.some(r => r.type !== 'NEAR' && r.type !== 'AREA');
        const isHighlight = isFeatured || hasExtraContent || isPlaceRelation;
        const highlightStyle = isFeatured
            ? ' background: #f0f7ff; border: 2px solid #3b82f6; box-shadow: 0 4px 14px rgba(59, 130, 246, 0.15);'
            : (isHighlight ? ' background: #f0f9ff; border-color: #bae6fd;' : '');

        if (!hasExtraContent) {
            return `<a href="${linkUrl}" class="list-item-card" style="text-decoration:none; display: block;${highlightStyle}">${headerHtml}</a>`;
        }
        
        let extraHtml = '';
        if (itemSources.length > 0) {
            extraHtml += itemSources.map(s => {
                if (s.source_type === 'YOUTUBE' || s.source_type === 'YOUTUBE_VIDEO') {
                    let yid = '';
                    if (s.url && s.url.includes('v=')) yid = s.url.split('v=')[1].split('&')[0];
                    else if (s.url && s.url.includes('youtu.be/')) yid = s.url.split('youtu.be/')[1].split('?')[0];
                    return yid ? `<div style="margin-top:10px;"><iframe style="width:100%; aspect-ratio: 16/9; border-radius:8px;" src="https://www.youtube.com/embed/${yid}" frameborder="0" allowfullscreen></iframe></div>` : `<div style="margin-top:8px;"><a href="${s.url}" target="_blank" style="color:var(--accent); font-weight:bold; text-decoration:none;">${s.title} &rarr;</a></div>`;
                } else {
                    return `<div style="margin-top:8px;"><a href="${s.url}" target="_blank" style="color:var(--accent); font-weight:bold; text-decoration:none;">${s.title} &rarr;</a></div>`;
                }
            }).join('');
        }

        if (itemContents.length > 0) {
            extraHtml += itemContents.map(c => {
                let mediaHtml = '';
                if (c.media_url) {
                    if (c.content_type === 'VIDEO' || c.storage_provider === 'YOUTUBE') {
                        let yid = '';
                        if (c.media_url.includes('v=')) yid = c.media_url.split('v=')[1].split('&')[0];
                        else if (c.media_url.includes('youtu.be/')) yid = c.media_url.split('youtu.be/')[1].split('?')[0];
                        if (yid) {
                            mediaHtml = `<div style="margin-top:10px;"><iframe style="width:100%; aspect-ratio: 16/9; border-radius:8px;" src="https://www.youtube.com/embed/${yid}" frameborder="0" allowfullscreen></iframe></div>`;
                        } else {
                            mediaHtml = `<div style="margin-top:8px;"><video src="${c.media_url}" controls style="width:100%; border-radius:8px;"></video></div>`;
                        }
                    } else if (c.content_type === 'PHOTO') {
                        mediaHtml = `<div style="margin-top:8px;"><img src="${c.media_url}" alt="${c.title}" style="max-width:100%; border-radius:8px;"></div>`;
                    } else {
                        mediaHtml = `<div style="margin-top:8px;"><a href="${c.media_url}" target="_blank" style="color:var(--accent); font-weight:bold; text-decoration:none;">Katso media &rarr;</a></div>`;
                    }
                }
                return `
                    <div style="margin-top: 15px; padding-top: 15px; border-top: 1px dashed #e2e8f0;">
                        <h4 style="margin: 0 0 5px 0; color: var(--text-main);">${c.title}</h4>
                        ${c.description ? `<p style="margin: 0 0 10px 0; font-size: 0.9rem; color: #64748b; line-height: 1.4;">${c.description}</p>` : ''}
                        ${mediaHtml}
                    </div>
                `;
            }).join('');
        }
        
        extraHtml += `<div style="margin-top: 15px;"><a href="${linkUrl}" style="display:inline-block; padding:8px 16px; background:var(--accent); color:white; border-radius:50px; text-decoration:none; font-weight:bold; font-size:0.9rem;">Siirry yrityskortille &rarr;</a></div>`;

        return `
        <details class="service-accordion list-item-card" style="padding:0; cursor:pointer; display:block; margin-bottom: 0;${highlightStyle}">
            <summary style="padding: 1.25rem; display: block; list-style: none;">
                ${headerHtml}
                <span class="iconify accordion-icon" data-icon="material-symbols:expand-more" style="font-size:1.5rem; color:var(--text-muted); margin-top: 0.5rem; display: block; text-align: right;"></span>
            </summary>
            <div class="service-content" style="padding: 0 1.25rem 1.25rem 1.25rem; border-top: 1px solid #f1f5f9; cursor:default;">
                ${extraHtml}
            </div>
        </details>`;
    };

    // Render Tier 1 & 2
    const nonCommercialNotice = document.getElementById('non-commercial-notice');
    if (listTier12) {
        if (tier1and2.length > 0) {
            if (nonCommercialNotice) nonCommercialNotice.style.display = 'none';
            const visibleTier12 = tier1and2.slice(0, 5);
            let html = visibleTier12.map(c => generateCardHtml(c, false)).join('');
            
            if (tier1and2.length > 5) {
                const moreCount = tier1and2.length - 5;
                html += `
                    <div style="text-align: center; margin-top: 1rem; margin-bottom: 1rem;">
                        <button onclick="document.getElementById('more-tier12').style.display='flex'; this.style.display='none';" style="background: transparent; border: 1px solid #cbd5e1; color: #475569; padding: 0.6rem 1.2rem; border-radius: 50px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 0.5rem; transition: all 0.2s;">
                            Näytä ${moreCount} muuta lähellä
                            <span class="iconify" data-icon="material-symbols:expand-more"></span>
                        </button>
                    </div>
                    <div id="more-tier12" style="display: none; flex-direction: column; gap: 0;">
                        ${tier1and2.slice(5).map(c => generateCardHtml(c, false)).join('')}
                    </div>
                `;
            }
            const upsellHtml = `
            <div style="background: #f8fafc; border: 1px dashed #cbd5e1; padding: 1.25rem; border-radius: 12px; margin-top: 1rem; text-align: center;">
                <h4 style="margin: 0 0 0.5rem 0; color: #475569; font-size: 0.95rem;">Onko yrityksesi tällä listalla vain perustiedoilla?</h4>
                <p style="margin: 0 0 1rem 0; font-size: 0.85rem; color: #64748b;">Päivitä yritysprofiiliin (149 €/vuosi) ja nouse listan kärkeen logolla ja kuvauksella varustettuna.</p>
                <a href="kauppa.html" style="display: inline-block; padding: 0.4rem 1rem; background: #fff; border: 1px solid #cbd5e1; color: #0f172a; text-decoration: none; border-radius: 50px; font-size: 0.85rem; font-weight: 600;">Lue lisää profiileista</a>
            </div>`;
            
            listTier12.innerHTML = html + upsellHtml;
        } else {
            if (currentPlace && currentPlace.commercial_visibility === false) {
                if (nonCommercialNotice) nonCommercialNotice.style.display = 'block';
                listTier12.innerHTML = '';
            } else {
                if (nonCommercialNotice) nonCommercialNotice.style.display = 'none';
                listTier12.innerHTML = `<div style="text-align:center; color: #64748b; padding: 2rem; background: #f9fafb; border-radius: 12px; font-size: 0.9rem;">Ei paikallisia yrityksiä tai palvelupisteitä rekisteröitynä tähän kohteeseen.</div>`;
            }
        }
    }
    
    // Render Tier 3
    if (containerTier3 && listTier3) {
        if (tier3.length > 0) {
            containerTier3.style.display = 'block';
            const visibleTier3 = tier3.slice(0, 2);
            let html = visibleTier3.map(c => generateCardHtml(c, true)).join('');
            
            if (tier3.length > 2) {
                const moreCount = tier3.length - 2;
                html += `
                    <div style="text-align: center; margin-top: 0.5rem; margin-bottom: 0.5rem;">
                        <button onclick="document.getElementById('more-tier3').style.display='flex'; this.style.display='none';" style="background: transparent; border: 1px solid #cbd5e1; color: #475569; padding: 0.6rem 1.2rem; border-radius: 50px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 0.5rem; transition: all 0.2s;">
                            Näytä ${moreCount} muuta
                            <span class="iconify" data-icon="material-symbols:expand-more"></span>
                        </button>
                    </div>
                    <div id="more-tier3" style="display: none; flex-direction: column; gap: 1rem;">
                        ${tier3.slice(2).map(c => generateCardHtml(c, true)).join('')}
                    </div>
                `;
            }
            listTier3.innerHTML = html;
        } else {
            containerTier3.style.display = 'none';
        }
    }
    
    // Render Tier 4
    if (containerTier4 && listTier4) {
        if (tier4.length > 0) {
            containerTier4.style.display = 'block';
            listTier4.innerHTML = tier4.map(c => generateCardHtml(c, false)).join('');
        } else {
            containerTier4.style.display = 'none';
        }
    }
}

function renderRelations(items, allSources = [], allContents = []) {
    const container = document.getElementById('other-relations-list');
    if (!container) return;
    
    // Jos items ovat vain ei-yrityksiä, näytetään ne eri tavalla
    if (items.length === 0) {
        return;
    }

    container.innerHTML = items.map(item => {
        const typeLabel = TYPE_LABELS[item.type] || item.type;
        
        let iconName = 'material-symbols:storefront-outline';
        if (item.type === 'event') iconName = 'material-symbols:event-outline';
        else if (item.type === 'offer') iconName = 'material-symbols:local-offer-outline';
        else if (item.type === 'association' || item.type === 'actor' || item.type === 'actor_link') iconName = 'material-symbols:groups-outline';
        
        const displayName = item.name || item.nimi || item.id;
        let linkUrl = '?id=' + item.id;
        if (String(item.id).startsWith('yritys_') || String(item.id).startsWith('company-') || item.type === 'business' || item.type === 'COMPANY' || item.nimi) {
            linkUrl = 'yrityskortti.html?id=' + item.id;
        } else if (item.type === 'observation') {
            linkUrl = '/?item=' + item.id + '&feed=open';
        } else {
            linkUrl = 'kohdekortti.html?id=' + item.id;
        }
        
        const itemSources = allSources.filter(s => String(s.entity_id) === String(item.id));
        const itemContents = allContents.filter(c => String(c.entity_id) === String(item.id));
        const hasExtraContent = itemSources.length > 0 || itemContents.length > 0;

        let thumbUrl = null;
        const imgSource = itemSources.find(s => s.source_type === 'PHOTO' || s.source_type === 'IMAGE');
        if (imgSource) thumbUrl = normalizeMediaUrl(imgSource.url);
        else {
            const imgContent = itemContents.find(c => c.content_type === 'PHOTO' && c.media_url);
            if (imgContent) thumbUrl = normalizeMediaUrl(imgContent.media_url);
        }
        
        if (!thumbUrl) {
            if (item.logo) thumbUrl = normalizeMediaUrl(item.logo);
            else if (item.images && item.images.length > 0) thumbUrl = normalizeMediaUrl(item.images[0]);
            else if (item.image) thumbUrl = normalizeMediaUrl(item.image);
        }
        
        const isLogo = String(item.id).startsWith('yritys_') || String(item.id).startsWith('company-') || item.type === 'business' || item.type === 'COMPANY' || !!item.logo;
        const thumbWrapHtml = thumbUrl
            ? `<div class="card-thumb-wrap${isLogo ? ' card-thumb-logo' : ''}"><img src="${thumbUrl}" alt="${isLogo ? 'Logo' : 'Kuva'}" loading="lazy" onerror="this.parentElement.style.display='none';" /></div>`
            : '';

        const formatDateFi = (dStr) => {
            if (!dStr) return '';
            try { return new Date(dStr).toLocaleDateString('fi-FI'); } catch(e) { return dStr; }
        };
        let dateInfoHtml = '';
        if (item.event && (item.event.startDate || item.event.endDate)) {
            const sDate = formatDateFi(item.event.startDate);
            const eDate = formatDateFi(item.event.endDate);
            if (sDate && eDate && sDate !== eDate) dateInfoHtml = `<div style="font-size: 0.85rem; color: #0369a1; margin-top: 0.3rem; display: flex; align-items: center; gap: 0.3rem;"><span class="iconify" data-icon="material-symbols:calendar-month"></span> ${sDate} - ${eDate}</div>`;
            else if (sDate) dateInfoHtml = `<div style="font-size: 0.85rem; color: #0369a1; margin-top: 0.3rem; display: flex; align-items: center; gap: 0.3rem;"><span class="iconify" data-icon="material-symbols:calendar-month"></span> ${sDate}</div>`;
        } else if (item.offer && (item.offer.validFrom || item.offer.validUntil)) {
            const fDate = formatDateFi(item.offer.validFrom);
            const uDate = formatDateFi(item.offer.validUntil);
            if (fDate && uDate) dateInfoHtml = `<div style="font-size: 0.85rem; color: #b45309; margin-top: 0.3rem; display: flex; align-items: center; gap: 0.3rem;"><span class="iconify" data-icon="material-symbols:schedule"></span> Voimassa: ${fDate} - ${uDate}</div>`;
            else if (uDate) dateInfoHtml = `<div style="font-size: 0.85rem; color: #b45309; margin-top: 0.3rem; display: flex; align-items: center; gap: 0.3rem;"><span class="iconify" data-icon="material-symbols:schedule"></span> Päättyy: ${uDate}</div>`;
            else if (fDate) dateInfoHtml = `<div style="font-size: 0.85rem; color: #b45309; margin-top: 0.3rem; display: flex; align-items: center; gap: 0.3rem;"><span class="iconify" data-icon="material-symbols:schedule"></span> Alkaa: ${fDate}</div>`;
        } else if (item.createdAt || item.created_at) {
            const cDate = formatDateFi(item.createdAt || item.created_at);
            if (cDate) {
                dateInfoHtml = `<span style="font-size: 0.75rem; color: #166534; font-weight: 600;">${cDate}</span>`;
            }
        }

        const headerHtml = `
            <div class="card-header-grid">
                <div class="card-icon-text">
                    <div class="list-icon-wrapper" style="margin:0; flex-shrink: 0; margin-top: 2px;">
                        <span class="iconify list-icon" data-icon="${iconName}"></span>
                    </div>
                    <div style="flex: 1; min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                            <span style="font-weight: 700; font-size: 1.05rem; color: var(--dark-text);">${displayName}</span>
                            <span style="font-size: 0.75rem; font-weight: 700; padding: 0.2rem 0.8rem; border-radius: 50px; background: #dcfce7; color: #166534; text-transform: uppercase; letter-spacing: 0.5px;">${typeLabel}</span>
                        </div>
                        ${dateInfoHtml}
                        ${item.shortDescription ? `<div style="font-size: 0.95rem; color: #64748b; margin-top: 0.5rem; line-height: 1.5;">${item.shortDescription}</div>` : ''}
                    </div>
                </div>
                ${thumbWrapHtml}
            </div>
        `;

        const highlightStyle = ' background: #f0f9ff; border-color: #bae6fd;';

        if (item.type === 'observation') {
            const obsTitle = (displayName && displayName !== 'Havainto' && displayName !== item.id)
                ? displayName
                : (item.title || 'Havainto');
            const cleanDesc = (item.shortDescription && item.shortDescription !== 'Käyttäjän tekemä havainto' && item.shortDescription !== 'OBSERVATION')
                ? item.shortDescription
                : '';
            return `
            <div onclick="openObservationModal('${item.id}', '${encodeURIComponent(obsTitle)}', '${encodeURIComponent(cleanDesc)}')"
                 class="list-item-card"
                 style="cursor: pointer; display: block; border-left: 4px solid #10b981; background: #f0fdf4; border-color: #bbf7d0; transition: transform 0.2s, box-shadow 0.2s;">
                <div class="card-header-grid">
                    <div class="card-icon-text">
                        <div class="list-icon-wrapper" style="background: #dcfce7; color: #15803d; margin:0; flex-shrink: 0; margin-top: 2px;">
                            <span class="iconify list-icon" data-icon="material-symbols:location-on"></span>
                        </div>
                        <div style="flex: 1; min-width: 0;">
                            <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.25rem;">
                                <span style="font-size: 0.75rem; font-weight: 700; color: #166534; text-transform: uppercase; letter-spacing: 0.5px;">✨ Uusi havainto (alle 2 vk)</span>
                                ${dateInfoHtml}
                            </div>
                            <h3 style="margin: 0 0 0.35rem; font-size: 1.08rem; font-weight: 700; color: var(--text-main); font-family: 'Manrope', sans-serif;">${obsTitle}</h3>
                            ${cleanDesc ? `<p style="margin: 0 0 0.5rem; font-size: 0.92rem; color: var(--text-muted); line-height: 1.5;">${cleanDesc}</p>` : ''}
                            <div style="margin-top: 0.5rem;">
                                <span style="font-size: 0.82rem; font-weight: 700; color: #15803d; display: inline-flex; align-items: center; gap: 0.25rem;">
                                    Katso havainto →
                                </span>
                            </div>
                        </div>
                    </div>
                    ${thumbWrapHtml}
                </div>
            </div>
            `;
        }

        if (!hasExtraContent) {
            return `<a href="${linkUrl}" class="list-item-card" style="text-decoration:none; display: block;${highlightStyle}">${headerHtml}</a>`;
        }

        let extraHtml = '';
        if (itemSources.length > 0) {
            extraHtml += itemSources.map(s => {
                if (s.source_type === 'YOUTUBE' || s.source_type === 'YOUTUBE_VIDEO') {
                    let yid = '';
                    if (s.url && s.url.includes('v=')) yid = s.url.split('v=')[1].split('&')[0];
                    else if (s.url && s.url.includes('youtu.be/')) yid = s.url.split('youtu.be/')[1].split('?')[0];
                    return yid ? `<div style="margin-top:10px;"><iframe style="width:100%; aspect-ratio: 16/9; border-radius:8px;" src="https://www.youtube.com/embed/${yid}" frameborder="0" allowfullscreen></iframe></div>` : `<div style="margin-top:8px;"><a href="${s.url}" target="_blank" style="color:var(--accent); font-weight:bold; text-decoration:none;">${s.title} &rarr;</a></div>`;
                } else {
                    return `<div style="margin-top:8px;"><a href="${s.url}" target="_blank" style="color:var(--accent); font-weight:bold; text-decoration:none;">${s.title} &rarr;</a></div>`;
                }
            }).join('');
        }

        if (itemContents.length > 0) {
            extraHtml += itemContents.map(c => {
                let mediaHtml = '';
                if (c.media_url) {
                    if (c.content_type === 'VIDEO' || c.storage_provider === 'YOUTUBE') {
                        let yid = '';
                        if (c.media_url.includes('v=')) yid = c.media_url.split('v=')[1].split('&')[0];
                        else if (c.media_url.includes('youtu.be/')) yid = c.media_url.split('youtu.be/')[1].split('?')[0];
                        if (yid) {
                            mediaHtml = `<div style="margin-top:10px;"><iframe style="width:100%; aspect-ratio: 16/9; border-radius:8px;" src="https://www.youtube.com/embed/${yid}" frameborder="0" allowfullscreen></iframe></div>`;
                        } else {
                            mediaHtml = `<div style="margin-top:8px;"><video src="${c.media_url}" controls style="width:100%; border-radius:8px;"></video></div>`;
                        }
                    } else if (c.content_type === 'PHOTO') {
                        mediaHtml = `<div style="margin-top:8px;"><img src="${c.media_url}" alt="${c.title}" style="max-width:100%; border-radius:8px;"></div>`;
                    } else {
                        mediaHtml = `<div style="margin-top:8px;"><a href="${c.media_url}" target="_blank" style="color:var(--accent); font-weight:bold; text-decoration:none;">Katso media &rarr;</a></div>`;
                    }
                }
                return `
                    <div style="margin-top: 15px; padding-top: 15px; border-top: 1px dashed #e2e8f0;">
                        <h4 style="margin: 0 0 5px 0; color: var(--text-main);">${c.title}</h4>
                        ${c.description ? `<p style="margin: 0 0 10px 0; font-size: 0.9rem; color: var(--text-muted); line-height: 1.4;">${c.description}</p>` : ''}
                        ${mediaHtml}
                    </div>
                `;
            }).join('');
        }

        if (item.type === 'observation') {
            extraHtml += `<div style="margin-top: 15px;"><button onclick="openObservationModal('${item.id}', '${encodeURIComponent(displayName)}', '${encodeURIComponent(item.shortDescription || '')}')" style="display:inline-block; padding:8px 16px; background:var(--accent); color:white; border-radius:50px; border:none; cursor:pointer; font-weight:bold; font-size:0.9rem;">Näytä tiedot &rarr;</button></div>`;
        } else {
            const btnText = (String(item.id).startsWith('yritys_') || String(item.id).startsWith('company-') || item.type === 'business' || item.type === 'COMPANY' || item.nimi) ? 'Siirry yrityskortille' : 'Siirry kohdekortille';
            extraHtml += `<div style="margin-top: 15px;"><a href="${linkUrl}" style="display:inline-block; padding:8px 16px; background:var(--accent); color:white; border-radius:50px; text-decoration:none; font-weight:bold; font-size:0.9rem;">${btnText} &rarr;</a></div>`;
        }

        return `
        <details class="service-accordion list-item-card" style="padding:0; cursor:pointer; display:block; margin-bottom: 0;${highlightStyle}">
            <summary style="padding: 1.25rem; display: block; list-style: none;">
                ${headerHtml}
                <span class="iconify accordion-icon" data-icon="material-symbols:expand-more" style="font-size:1.5rem; color:var(--text-muted); margin-top: 0.5rem; display: block; text-align: right;"></span>
            </summary>
            <div class="service-content" style="padding: 0 1.25rem 1.25rem 1.25rem; border-top: 1px solid #f1f5f9; cursor:default;">
                ${extraHtml}
            </div>
        </details>`;
    }).join('');
}

function initPlaceMap(lat, lon, name, subPlaces = [], companies = [], isAreaPage = false) {
    // Odotetaan hieman jotta display: block ehtii vaikuttaa map-containeriin
    setTimeout(() => {
        const container = document.getElementById('map');
        if (!container) return; // Turvatarkistus jos sivulla ei ole #map-elementtiä
        if (window.placeMap) { window.placeMap.remove(); }
        
        const centerLat = parseFloat(lat) || 62.2625;
        const centerLon = parseFloat(lon) || 26.2039;
        window.placeMap = L.map('map').setView([centerLat, centerLon], 13);
        const map = window.placeMap;
        
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map);

        window.mapPlacesGroup = L.layerGroup();
        window.mapCompaniesGroup = L.layerGroup();
        let placesCount = 0;
        let companiesCount = 0;

        // 1. Pääpaikan merkki
        if (lat && lon) {
            const mainMarker = L.marker([centerLat, centerLon]).bindPopup(`<b>📍 ${name}</b>`);
            window.mapPlacesGroup.addLayer(mainMarker);
            placesCount++;
        }

        // 2. Alapaikat ja muut paikat
        if (Array.isArray(subPlaces)) {
            subPlaces.forEach(sp => {
                const sLat = parseFloat(sp.lat);
                const sLon = parseFloat(sp.lon);
                if (!isNaN(sLat) && !isNaN(sLon)) {
                    const spName = sp.name || sp.canonical_name || 'Kohde';
                    const spUrl = `tietoa-paikasta.html?id=${encodeURIComponent(sp.place_id)}`;
                    const marker = L.marker([sLat, sLon])
                        .bindPopup(`<b>📍 ${spName}</b><br><a href="${spUrl}" style="color:#0056b3;font-weight:600;">Avaa kohdesivu →</a>`);
                    window.mapPlacesGroup.addLayer(marker);
                    placesCount++;
                }
            });
        }

        // Check if page was loaded with a search query parameter (e.g. ?q=Häät or ?tag=häät)
        const activeUrlParams = new URLSearchParams(window.location.search);
        const searchQuery = (activeUrlParams.get('q') || activeUrlParams.get('tag') || '').trim();
        const searchNormalized = searchQuery.toLowerCase();
        let queryMatchBounds = [];

        // Render search query notification banner above map if present
        if (searchQuery) {
            let searchNoticeEl = document.getElementById('map-search-query-notice');
            if (!searchNoticeEl) {
                searchNoticeEl = document.createElement('div');
                searchNoticeEl.id = 'map-search-query-notice';
                searchNoticeEl.style.cssText = 'background:#f0f7ff; border:1px solid #bae6fd; border-radius:10px; padding:0.6rem 1rem; margin-bottom:1rem; font-size:0.9rem; color:#0369a1; display:flex; align-items:center; justify-content:space-between; font-weight:600;';
                container.parentNode.insertBefore(searchNoticeEl, container);
            }
            const isAuto = ['autohuolto', 'autohuollot', 'autokorjaamo', 'autokorjaamot'].includes(searchNormalized);
            const extraLink = isAuto ? ` <span style="font-weight:normal; margin-left:0.5rem;">🔧 <a href="laukaan-autohuollot.html" style="color:#0369a1; text-decoration:underline;">Avaa autohuoltojen teemasivu &raquo;</a></span>` : '';
            searchNoticeEl.innerHTML = `<span>🎯 Hakusana kartalla: <strong>"${searchQuery}"</strong>${extraLink}</span> <button onclick="window.location.href=window.location.pathname" style="background:#0284c7; color:white; border:none; border-radius:6px; padding:3px 8px; font-size:0.75rem; cursor:pointer;">Poista rajaus ✖</button>`;
        }

        // 3. Yritykset (aluesivuilla kuten laukaa.html, lievestuore.html jne.)
        if (isAreaPage && Array.isArray(companies)) {
            companies.forEach(comp => {
                const cLat = parseFloat(comp.lat);
                const cLon = parseFloat(comp.lon || comp.lng);
                if (isNaN(cLat) || isNaN(cLon)) return;

                // Jos hakusana on aktiivinen: näytetään kaikki koordinaatit omaavat yritykset kartalla.
                // Jos ei hakusanaa: käytetään score-suodatusta kuten ennenkin.
                const scoreOk = comp.score > 0;
                if (!searchNormalized && !scoreOk) return;

                const cTier = comp.subscription_tier || 1;
                const compName = (comp.nimi || comp.name || '').toLowerCase();
                const compDesc = (comp.esittely || comp.description || '').toLowerCase();
                const compTags = (comp.tags || '').toLowerCase();
                const compCat = (comp.kategoria || '').toLowerCase();
                const compMunicipality = (comp.kunta || comp.municipality || '').toLowerCase();

                const isQueryMatch = Boolean(searchNormalized && isCompanySearchMatch(comp, searchQuery));
                if (searchNormalized && !isQueryMatch) return;

                const isFeatured = Boolean(comp.isFeaturedForPlace || (comp.reasons && comp.reasons.some(r => r.type === 'FEATURED_PARTNER')));

                let iconHtml, iconSize, iconAnchor;
                if (isQueryMatch) {
                    iconHtml = `<div style="width:38px;height:38px;background:linear-gradient(135deg,#8b5cf6,#6d28d9);border:2px solid white;border-radius:50%;box-shadow:0 0 14px rgba(139,92,246,0.9);display:flex;align-items:center;justify-content:center;color:white;font-size:17px;">🎯</div>`;
                    iconSize = [38, 38]; iconAnchor = [19, 19];
                    queryMatchBounds.push([cLat, cLon]);
                } else if (isFeatured) {
                    iconHtml = `<div style="width:34px;height:34px;background:linear-gradient(135deg,#1e40af,#3b82f6);border:2px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(37,99,235,0.6);display:flex;align-items:center;justify-content:center;font-size:15px;color:white;">⭐</div>`;
                    iconSize = [34, 34]; iconAnchor = [17, 17];
                } else if (cTier >= 3) {
                    iconHtml = `<div style="width:32px;height:32px;background:#e11d48;border:2px solid white;border-radius:50%;box-shadow:0 0 10px rgba(225,29,72,0.8);display:flex;align-items:center;justify-content:center;font-size:14px;">⭐</div>`;
                    iconSize = [32, 32]; iconAnchor = [16, 16];
                } else if (cTier === 2) {
                    iconHtml = `<div style="width:26px;height:26px;background:#0056b3;border:2px solid white;border-radius:50%;box-shadow:0 2px 4px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:white;font-size:11px;">🏢</div>`;
                    iconSize = [26, 26]; iconAnchor = [13, 13];
                } else {
                    iconHtml = `<div style="width:14px;height:14px;background:#94a3b8;border:2px solid white;border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,0.2);"></div>`;
                    iconSize = [14, 14]; iconAnchor = [7, 7];
                }

                const compIcon = L.divIcon({ className: '', html: iconHtml, iconSize, iconAnchor });
                const popupLabel = isQueryMatch ? '🎯 Hakutulos' : (isFeatured ? '⭐ Aktiivinen kumppani' : `Yritys ${cTier >= 2 ? '⭐' : ''}`);
                let popupHtml = `<div style="min-width:180px;">
                    <div style="font-size:0.75rem;font-weight:700;color:#64748b;margin-bottom:3px;">${popupLabel}</div>
                    <h4 style="margin:0 0 5px 0;color:#1e293b;">${comp.nimi || comp.name || ''}</h4>
                    ${comp.mainoslause ? `<p style="margin:0 0 6px;font-size:0.82rem;color:#475569;">${comp.mainoslause}</p>` : ''}
                    <a href="yrityskortti.html?id=${comp.id}" style="display:inline-block;background:#0056b3;color:white;padding:4px 10px;border-radius:15px;text-decoration:none;font-size:0.78rem;font-weight:700;">Katso yrityskortti →</a>
                </div>`;
                const marker = L.marker([cLat, cLon], { icon: compIcon }).bindPopup(popupHtml);
                window.mapCompaniesGroup.addLayer(marker);
                companiesCount++;
            });
        }

        window.mapPlacesGroup.addTo(map);
        // Näytetään yrityskerros joko aluesivuilla tai kun hakusana on aktiivinen
        if ((isAreaPage || searchNormalized) && companiesCount > 0) {
            window.mapCompaniesGroup.addTo(map);
        }

        // Päivitetään laskurit
        const placesCountEl = document.getElementById('map-count-places');
        const companiesCountEl = document.getElementById('map-count-companies');
        const allCountEl = document.getElementById('map-count-all');
        if (placesCountEl) placesCountEl.textContent = placesCount;
        if (companiesCountEl) companiesCountEl.textContent = companiesCount;
        if (allCountEl) allCountEl.textContent = placesCount + companiesCount;

        const bCompanies = document.getElementById('filter-btn-companies');
        if (bCompanies) {
            bCompanies.style.display = (isAreaPage && companiesCount > 0) ? 'inline-flex' : 'none';
        }

        // Sovitetaan näkymä kartalla oleviin kohteisiin (jos hakusana on annettu, sovita ensisijaisesti hakutuloksiin)
        if (queryMatchBounds.length > 0) {
            map.fitBounds(L.latLngBounds(queryMatchBounds), { padding: [40, 40], maxZoom: 15 });
        } else {
            const allBounds = [];
            window.mapPlacesGroup.eachLayer(l => { if (l.getLatLng) allBounds.push(l.getLatLng()); });
            if (isAreaPage && companiesCount > 0) {
                window.mapCompaniesGroup.eachLayer(l => { if (l.getLatLng) allBounds.push(l.getLatLng()); });
            }

            if (allBounds.length > 1) {
                map.fitBounds(L.latLngBounds(allBounds), { padding: [30, 30], maxZoom: 15 });
            }
        }

        // Globaali suodatusfunktio
        window.setMapFilter = function(filterMode) {
            if (!window.placeMap) return;
            const bAll = document.getElementById('filter-btn-all');
            const bPlaces = document.getElementById('filter-btn-places');
            const bCompanies = document.getElementById('filter-btn-companies');
            [bAll, bPlaces, bCompanies].forEach(b => b && b.classList.remove('active'));

            if (filterMode === 'places') {
                if (bPlaces) bPlaces.classList.add('active');
                if (!map.hasLayer(window.mapPlacesGroup)) map.addLayer(window.mapPlacesGroup);
                if (map.hasLayer(window.mapCompaniesGroup)) map.removeLayer(window.mapCompaniesGroup);
            } else if (filterMode === 'companies') {
                if (bCompanies) bCompanies.classList.add('active');
                if (map.hasLayer(window.mapPlacesGroup)) map.removeLayer(window.mapPlacesGroup);
                if (!map.hasLayer(window.mapCompaniesGroup)) map.addLayer(window.mapCompaniesGroup);
            } else {
                if (bAll) bAll.classList.add('active');
                if (!map.hasLayer(window.mapPlacesGroup)) map.addLayer(window.mapPlacesGroup);
                if (!map.hasLayer(window.mapCompaniesGroup)) map.addLayer(window.mapCompaniesGroup);
            }
        };

    }, 100);
}

function getTypeLabel(type) {
    const types = {
        'NATURE': 'Luontokohde',
        'LANDMARK': 'Nähtävyys',
        'SERVICE': 'Palvelukeskittymä',
        'BUILDING': 'Rakennus',
        'AREA': 'Alue',
        'ROUTE': 'Reitti'
    };
    return types[type] || type || 'Paikka';
}

// ==========================================================
// PAIKAN ILMOITUKSET (ENCOUNTERS)
// ==========================================================
async function loadEncountersForPlace(place) {
    if (!window.LaukaaSupabase) {
        console.warn('LaukaaSupabase (kohtaamiset) ei saatavilla. Varmista että supabase-config.js on ladattu.');
        return;
    }
    
    try {
        // Hakee ilmoitukset jotka on linkitetty location_id:llä (UUID tai slug) tai joilla on sama nimi (fallback)
        const placeName = place.name || place.canonical_name || '';
        const targetIdsSet = new Set([place.place_id, place.id].filter(Boolean));
        if (Array.isArray(place.subPlaces)) {
            place.subPlaces.forEach(sp => {
                if (sp.id) targetIdsSet.add(sp.id);
                if (sp.place_id) targetIdsSet.add(sp.place_id);
            });
        }
        const targetIds = Array.from(targetIdsSet);
        
        const encSbClient = window.LaukaaSupabase || window.aiSb;
        let query = encSbClient
            .from('encounters_public')
            .select('*');
            
        const conditions = [];
        targetIds.forEach(idVal => {
            conditions.push(`location_id.eq.${idVal}`);
            if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idVal)) {
                conditions.push(`place_id.eq.${idVal}`);
            }
        });
        if (placeName) {
            const safeName = placeName.replace(/["%,]/g, ' ').trim();
            conditions.push(`location.ilike.%${safeName}%`);
        }
        if (conditions.length > 0) {
            query = query.or(conditions.join(','));
        }
            
        const { data, error } = await query;
        
        if (error) {
            console.error('Virhe encounters haussa:', error);
        }
        
        let allItems = (data || []).map(item => ({ ...item, is_encounter: true }));
        
        // Hae myös tapahtumat, yritysjulkaisut ja tarjoukset
        const liveSb = window.LaukaaSupabase; // usswojtlvrnqtzwnffpg – Android-datan projekti
        if (window.aiSb && targetIds.length > 0) {
            try {
                // Contents-taulu (JSONB location->>place_id) – AI-projekti
                const contentsQuery = targetIds.map(idVal => `location->>place_id.eq.${idVal}`).join(',');
                const { data: contentsData } = await window.aiSb
                    .from('contents')
                    .select('*')
                    .or(contentsQuery);

                // Tarjoukset/Tapahtumat – LaukaaLive-projekti
                const offersQuery = targetIds.map(idVal => `place_id.eq.${idVal}`).join(',');
                const offersResult = liveSb
                    ? await liveSb.from('offers').select('*').or(offersQuery)
                    : { data: null };
                const offersData = offersResult.data;
                    
                if (contentsData) {
                    contentsData.forEach(item => {
                        const st = String(item.status || '').toLowerCase().trim();
                        if (st === 'draft' || st === 'hidden' || st === 'rejected' || st === 'archived' || st === 'deleted') return;
                        const exp = item.metadata?.endDate || item.expires_at;
                        if (exp && !isNaN(new Date(exp).getTime()) && new Date(exp) < new Date()) return;

                        allItems.push({
                            id: item.id,
                            type: item.type === 'EVENT' ? 'event' : item.type === 'OFFER' ? 'offer' : 'content_other',
                            title: item.name,
                            description: item.description,
                            price_info: '',
                            expires_at: item.metadata?.endDate || null,
                            url: 'tapahtumakortti.html?id=' + item.id,
                            created_at: item.created_at
                        });
                    });
                }
                
                if (offersData) {
                    offersData.forEach(item => {
                        const st = String(item.status || '').toLowerCase().trim();
                        if (st === 'draft' || st === 'hidden' || st === 'rejected' || st === 'archived' || st === 'deleted') return;
                        if (item.valid_until && !isNaN(new Date(item.valid_until).getTime()) && new Date(item.valid_until) < new Date()) return;

                        allItems.push({
                            id: item.id,
                            type: (item.taxonomy && item.taxonomy.includes('Tapahtuma')) ? 'event' : 'offer',
                            title: item.name,
                            description: item.description,
                            price_info: item.discount_value ? '-' + item.discount_value + '%' : '',
                            expires_at: item.valid_until || null,
                            url: 'tarjouskortti.html?id=' + item.id,
                            created_at: item.created_at
                        });
                    });
                }
            } catch (aiErr) {
                console.error("Virhe lisäsisällön haussa", aiErr);
            }
        }
        
        // Moderointisuodatus: Poistetaan allItems-listasta kaikki Supabasen observations-taulun rivit, joiden tila ei ole 'approved'
        const candidateItemIds = allItems.map(i => String(i.id)).filter(Boolean);
        const obsSbClient = window.aiSb || window.LaukaaSupabase;
        if (obsSbClient && candidateItemIds.length > 0) {
            try {
                const { data: supaObs } = await obsSbClient
                    .from('observations')
                    .select('id, status')
                    .in('id', candidateItemIds);
                if (supaObs && supaObs.length > 0) {
                    const notApprovedSet = new Set(
                        supaObs
                            .filter(s => String(s.status || '').toLowerCase().trim() !== 'approved')
                            .map(s => String(s.id))
                    );
                    if (notApprovedSet.size > 0) {
                        allItems = allItems.filter(i => !notApprovedSet.has(String(i.id)));
                    }
                }
            } catch (e) {
                console.warn('Virhe observations-taulun moderoinnin suodatuksessa:', e);
            }
        }

        renderEncounters(allItems);
    } catch (e) {
        console.error('Yllättävä virhe encounters haussa:', e);
    }
}

function renderEncounters(encounters) {
    const section = document.getElementById('encounters-section');
    const container = document.getElementById('encounters-list');
    if (!section || !container) return;
    
    // Suodata pois vanhentuneet jos sellaista logiikkaa on
    const now = new Date();
    const validEncounters = encounters.filter(e => {
        if (e.expires_at) {
            return new Date(e.expires_at) > now;
        }
        return true;
    });
    
    const offers = validEncounters.filter(e => e.type === 'offer');
    const activeAlerts = validEncounters.filter(e => e.type !== 'offer');
    
    const statEncounters = document.getElementById('stat-encounters');
    const statEncountersLabel = document.getElementById('stat-encounters-label');
    const statEncountersRow = document.getElementById('stat-encounters-row') || (statEncounters ? statEncounters.closest('.place-stat-pill, .stat-row') : null);
    if (statEncounters) {
        statEncounters.textContent = activeAlerts.length;
        if (statEncountersLabel && statEncountersLabel.tagName === 'SPAN') {
            statEncountersLabel.textContent = activeAlerts.length === 1 ? 'avoin ilmoitus' : 'avointa ilmoitusta';
        }
        if (statEncountersRow) {
            statEncountersRow.style.display = activeAlerts.length > 0 ? '' : 'none';
        }
    }
    
    const statOffers = document.getElementById('stat-offers');
    const statOffersLabel = document.getElementById('stat-offers-label');
    const statOffersRow = document.getElementById('stat-offers-row') || (statOffers ? statOffers.closest('.place-stat-pill, .stat-row') : null);
    if (statOffers) {
        statOffers.textContent = offers.length;
        if (statOffersLabel && statOffersLabel.tagName === 'SPAN') {
            statOffersLabel.textContent = offers.length === 1 ? 'tarjous' : 'tarjousta';
        }
        if (statOffersRow) {
            statOffersRow.style.display = offers.length > 0 ? '' : 'none';
        }
    }
    
    // Päivitä "Verkoston tilanne" -lohkon näkyvyys
    updateNetworkStatsVisibility();
    
    // Tarkistetaan aktiivisuus viikon sisällä
    const statusEl = document.getElementById('place-activity-status');
    const dotEl = document.getElementById('activity-dot');
    const textEl = document.getElementById('place-activity-text');
    
    if (statusEl && textEl && validEncounters.length > 0) {
        const latestDate = validEncounters.reduce((max, e) => {
            if (!e.created_at) return max;
            const d = new Date(e.created_at);
            return d > max ? d : max;
        }, new Date(0));
        
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        
        if (latestDate > sevenDaysAgo) {
            statusEl.style.display = 'flex';
            if (dotEl) dotEl.style.display = 'inline';
            textEl.textContent = 'Päivitetty hiljattain';
        }
    }
    
    if (validEncounters.length === 0) {
        // Piilotetaan osio jos ei ilmoituksia
        section.style.display = 'none';
        return;
    }
    
    section.style.display = 'block';
    
    const scrollBtn = document.getElementById('btn-scroll-encounters');
    if (scrollBtn) scrollBtn.style.display = 'inline-flex';
    
    // Ryhmittele tyypeittäin
    const grouped = {};
    validEncounters.forEach(e => {
        const t = e.type || 'other';
        if (!grouped[t]) grouped[t] = [];
        grouped[t].push(e);
    });
    
    // Yhteisöjulkaisutyyppit – renderöidään erillisessä lohkossa
    const COMMUNITY_POST_TYPES = ['MEMORY', 'TIP', 'PHOTO', 'OBSERVATION', 'QUESTION'];
    
    // Yhteisöjulkaisut erotellaan muista ennen renderöintiä
    const communityPosts = validEncounters.filter(e => COMMUNITY_POST_TYPES.includes(e.type));
    const regularEncounters = validEncounters.filter(e => !COMMUNITY_POST_TYPES.includes(e.type));
    
    // Mappaus nimille
    const typeLabels = {
        'service_request': 'Palvelutarpeet',
        'need_help': 'Tarvitsen palvelun',
        'sell': 'Myydään',
        'give': 'Annetaan',
        'search': 'Etsitään',
        'local_notice': 'Paikalliset ilmoitukset',
        'offer_service': 'Tarjoan palvelua',
        'work_and_gigs': 'Työ ja toimeksiannot',
        'community': 'Yhteisö',
        'space_rental': 'Tilat ja kalusto',
        'b2b_collab': 'Yhteistyöhaku',
        'event_staff': 'Tapahtumahaku',
        'high_value': 'Arvotavarat ja erikoiskohteet',
        'lost_and_found': 'Kadonnut tai löytynyt',
        'event': 'Tapahtumat',
        'offer': 'Tarjoukset',
        'feed_post': 'Yritysten ilmoitukset',
        'content_other': 'Muu sisältö',
        'other': 'Muut ilmoitukset',
        // Yhteisöjulkaisut
        'MEMORY': 'Muistot',
        'TIP': 'Vinkit',
        'PHOTO': 'Kuvat',
        'OBSERVATION': 'Havainnot',
        'QUESTION': 'Kysymykset'
    };
    
    const typeIcons = {
        'service_request': '🛠️',
        'sell': '💰',
        'give': '🎁',
        'search': '🔍',
        'local_notice': '📢',
        'event': '📅',
        'offer': '🏷️',
        'feed_post': '📰',
        'content_other': '📄',
        // Yhteisöjulkaisut
        'MEMORY': '📖',
        'TIP': '💡',
        'PHOTO': '📷',
        'OBSERVATION': '📍',
        'QUESTION': '❓'
    };
    
    // ── Säännölliset encounters: renderöidään ensin ───────────────────────────
    let html = '';
    
    // Accordion-ID counter (uniikki per sivu)
    let _accId = 0;
    
    // Rekisteröidään ilmoitukset muistiin pop-up modal -avausta varten
    window._encounterMap = window._encounterMap || {};
    validEncounters.forEach(e => { if (e.id) { e.is_encounter = true; window._encounterMap[e.id] = e; } });

    for (const [type, items] of Object.entries(grouped).filter(([t]) => !COMMUNITY_POST_TYPES.includes(t))) {
        const label = typeLabels[type] || typeLabels[(type || '').toLowerCase()] || type;
        const icon = typeIcons[type] || typeIcons[(type || '').toLowerCase()] || '🔔';
        
        // feed_post ja event saavat oman accordion-renderöinnin
        const isFeedType = (type === 'feed_post' || type === 'event');
        
        html += `<div style="margin-bottom: 1.5rem; border: 1px solid #f3f4f6; border-radius: var(--inner-radius); overflow: hidden; background: var(--card-bg);">
            <div style="padding: 1.25rem; background: #f9fafb; font-weight: 700; color: var(--dark-text); border-bottom: 1px solid #f3f4f6; display: flex; justify-content: space-between; align-items: center;">
                <span style="display: flex; align-items: center; gap: 0.5rem;">${icon} ${label}</span>
                <span style="background: var(--bg-color); color: #64748b; padding: 4px 10px; border-radius: 50px; font-size: 0.85rem;">${items.length} kpl</span>
            </div>
            <div style="padding: 0;">`;
            
        items.forEach((item, index) => {
            const isLast = index === items.length - 1;
            const borderBottom = isLast ? '' : 'border-bottom: 1px solid #f3f4f6;';
            const priceHtml = item.price_info ? `<span style="font-weight: 700; color: var(--primary-hover); font-size: 0.95rem; background: #f0fdf4; padding: 0.4rem 0.8rem; border-radius: 50px;">${item.price_info}</span>` : '';
            const linkUrl = item.url || `ilmoituskortti.html?id=${item.id}`;
            
            if (isFeedType) {
                // ── ACCORDION-KORTTI feed_post / event ──────────────────
                const accId = `feed-acc-${_accId++}`;
                const hasImage = !!item.image_url;
                const hasVideo = !!item.video_id;
                const hasLinks = !!(item.facebook_url || item.instagram_url || item.website_url || item.youtube_url);
                const hasMedia = hasImage || hasVideo || hasLinks;
                
                const dateStr = item.created_at
                    ? new Date(item.created_at).toLocaleDateString('fi-FI', { day: 'numeric', month: 'short', year: 'numeric' })
                    : '';
                const authorHtml = item.publisher_name
                    ? `<span style="font-size:0.8rem;color:#64748b;font-weight:600;">${item.publisher_name}</span>`
                    : '';
                
                // Pikkukuva otsikkopalkkiin
                const thumbHtml = hasImage
                    ? `<img src="${item.image_url}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:8px;flex-shrink:0;">`
                    : (hasVideo ? `<div style="width:48px;height:48px;background:#fee2e2;border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:1.4rem;">▶</div>` : '');
                
                // YouTube iframe tai kuva accordion-sisällössä
                let mediaContent = '';
                if (hasVideo) {
                    const ytBase = item.is_shorts ? 'https://www.youtube.com/shorts/' : 'https://www.youtube.com/embed/';
                    const aspectStyle = item.is_shorts
                        ? 'padding-top: 177%'   // 9:16 Shorts
                        : 'padding-top: 56.25%'; // 16:9 normaali
                    mediaContent += `
                        <div style="position:relative;${aspectStyle};border-radius:10px;overflow:hidden;margin-bottom:0.75rem;">
                            <iframe src="${ytBase}${item.video_id}?rel=0" 
                                style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;"
                                allowfullscreen loading="lazy" title="${item.title || 'Video'}">
                            </iframe>
                        </div>`;
                } else if (hasImage) {
                    mediaContent += `<img src="${item.image_url}" alt="${item.title || 'Kuva'}" 
                        style="width:100%;max-height:320px;object-fit:cover;border-radius:10px;margin-bottom:0.75rem;">`;
                }
                
                // Linkki-ikonirivistö
                if (hasLinks) {
                    mediaContent += `<div style="display:flex;gap:0.6rem;flex-wrap:wrap;margin-top:0.5rem;">`;
                    if (item.facebook_url)  mediaContent += `<a href="${item.facebook_url}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:0.3rem;font-size:0.82rem;background:#eff6ff;color:#1d4ed8;padding:0.35rem 0.8rem;border-radius:50px;text-decoration:none;font-weight:600;">📘 Facebook</a>`;
                    if (item.instagram_url) mediaContent += `<a href="${item.instagram_url}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:0.3rem;font-size:0.82rem;background:#fdf4ff;color:#9333ea;padding:0.35rem 0.8rem;border-radius:50px;text-decoration:none;font-weight:600;">📸 Instagram</a>`;
                    if (item.website_url)   mediaContent += `<a href="${item.website_url}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:0.3rem;font-size:0.82rem;background:#f0fdf4;color:#16a34a;padding:0.35rem 0.8rem;border-radius:50px;text-decoration:none;font-weight:600;">🌐 Verkkosivu</a>`;
                    if (item.youtube_url && !hasVideo) mediaContent += `<a href="${item.youtube_url}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:0.3rem;font-size:0.82rem;background:#fef2f2;color:#dc2626;padding:0.35rem 0.8rem;border-radius:50px;text-decoration:none;font-weight:600;">▶ YouTube</a>`;
                    mediaContent += `</div>`;
                }
                
                html += `
                <div style="${borderBottom}">
                    <!-- accordion otsikko -->
                    <div onclick="(function(el){var c=document.getElementById('${accId}');if(!c)return;var open=c.style.maxHeight&&c.style.maxHeight!=='0px';c.style.maxHeight=open?'0px':c.scrollHeight+'px';c.style.opacity=open?'0':'1';var arr=el.querySelector('.acc-arrow');if(arr)arr.style.transform=open?'rotate(0deg)':'rotate(180deg)';})(this)"
                        style="display:flex;align-items:flex-start;gap:0.85rem;padding:1.1rem 1.25rem;cursor:pointer;transition:background 0.2s;"
                        onmouseover="this.style.background='#f9fafb'" onmouseout="this.style.background='transparent'">
                        ${thumbHtml}
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:700;color:var(--dark-text);font-size:1rem;margin-bottom:0.2rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.title)}</div>
                            <div style="font-size:0.88rem;color:#64748b;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(item.description || '')}</div>
                            <div style="margin-top:0.4rem;display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                                ${authorHtml}
                                ${dateStr ? `<span style="font-size:0.75rem;color:#94a3b8;">${dateStr}</span>` : ''}
                                ${item.is_promoted ? `<span style="font-size:0.72rem;background:#fef9c3;color:#92400e;padding:2px 7px;border-radius:50px;font-weight:700;">⭐ Nostettu</span>` : ''}
                            </div>
                        </div>
                        <span class="acc-arrow" style="flex-shrink:0;font-size:1rem;color:#94a3b8;transition:transform 0.25s;transform:rotate(0deg);">▼</span>
                    </div>
                    <!-- accordion sisältö -->
                    <div id="${accId}" style="max-height:0;opacity:0;overflow:hidden;transition:max-height 0.35s ease,opacity 0.25s ease;">
                        <div style="padding:0 1.25rem 1.25rem;">
                            ${item.description ? `<div style="font-size:0.9rem;color:#334155;line-height:1.6;margin-bottom:0.75rem;whitespace-pre-line;">${escapeHtml(item.description)}</div>` : ''}
                            ${mediaContent}
                            <a href="${linkUrl}" style="display:inline-flex;align-items:center;gap:0.4rem;margin-top:0.75rem;font-size:0.85rem;color:var(--primary);text-decoration:none;font-weight:700;">
                                Avaa koko julkaisu seinällä →
                            </a>
                        </div>
                    </div>
                </div>`;
                
            } else {
                // ── NORMAALI RIVI muille tyypeille -> suora linkki ilmoituskortti.html ───────
                html += `<a href="ilmoituskortti.html?id=${item.id}" style="display: block; padding: 1.25rem; cursor: pointer; text-decoration: none; color: inherit; ${borderBottom} transition: background 0.2s;" onmouseover="this.style.background='#f9fafb'" onmouseout="this.style.background='transparent'">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem;">
                    <div>
                        <div style="font-weight: 700; color: var(--dark-text); font-size: 1.05rem; margin-bottom: 0.4rem;">${item.title}</div>
                        <div style="font-size: 0.95rem; color: #64748b; line-height: 1.5;">${(item.description || '').substring(0, 150)}${(item.description && item.description.length > 150) ? '...' : ''}</div>
                    </div>
                    ${priceHtml}
                </div>
            </a>`;
            }
        });
        
        html += `</div></div>`;
    }
    
    container.innerHTML = html;
    
    // ── Yhteisöjulkaisut: lisätään säännöllisten encounters PÄÄLLE (alkuun) ──
    if (communityPosts.length > 0) {
        const communityGrouped = {};
        communityPosts.forEach(p => {
            if (!communityGrouped[p.type]) communityGrouped[p.type] = [];
            communityGrouped[p.type].push(p);
        });
        
        let communityHtml = '';
        for (const [type, items] of Object.entries(communityGrouped)) {
            const label = typeLabels[type] || type;
            const icon = typeIcons[type] || '✏️';
            
            // Tyyppikohtaiset visuaaliset tyylit
            const styleMap = {
                'MEMORY':      { border: '#a78bfa', bg: '#f5f3ff', headerBg: '#ede9fe', headerColor: '#5b21b6' },
                'TIP':         { border: '#34d399', bg: '#f0fdf9', headerBg: '#d1fae5', headerColor: '#065f46' },
                'PHOTO':       { border: '#60a5fa', bg: '#eff6ff', headerBg: '#dbeafe', headerColor: '#1e40af' },
                'OBSERVATION': { border: '#fb923c', bg: '#fff7ed', headerBg: '#fed7aa', headerColor: '#9a3412' },
                'QUESTION':    { border: '#f472b6', bg: '#fdf2f8', headerBg: '#fce7f3', headerColor: '#9d174d' }
            };
            const s = styleMap[type] || { border: '#94a3b8', bg: '#f8fafc', headerBg: '#f1f5f9', headerColor: '#334155' };
            
            communityHtml += `<div style="margin-bottom: 1.5rem; border: 1px solid ${s.border}; border-radius: var(--inner-radius); overflow: hidden; background: ${s.bg};">
                <div style="padding: 1.25rem; background: ${s.headerBg}; font-weight: 700; color: ${s.headerColor}; border-bottom: 1px solid ${s.border}; display: flex; justify-content: space-between; align-items: center;">
                    <span style="display: flex; align-items: center; gap: 0.5rem;">${icon} ${label}</span>
                    <span style="background: white; color: ${s.headerColor}; padding: 4px 10px; border-radius: 50px; font-size: 0.85rem;">${items.length} kpl</span>
                </div>
                <div>`;
            
            items.forEach((item, idx) => {
                const isLast = idx === items.length - 1;
                const border = isLast ? '' : `border-bottom: 1px solid ${s.border};`;
                const dateStr = item.created_at ? new Date(item.created_at).toLocaleDateString('fi-FI', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
                const authorHtml = item.publisher_name ? `<span style="font-size: 0.8rem; color: ${s.headerColor}; font-weight: 600;">— ${item.publisher_name}</span>` : '';
                const imgHtml = item.image_url ? `<img src="${item.image_url}" alt="" style="width: 100%; max-height: 200px; object-fit: cover; border-radius: 8px; margin-top: 0.75rem;">` : '';
                
                communityHtml += `<a href="${item.url}" style="display: block; padding: 1.25rem; text-decoration: none; color: inherit; ${border} transition: background 0.2s;" onmouseover="this.style.background='rgba(0,0,0,0.02)'" onmouseout="this.style.background='transparent'">
                    <div style="font-weight: 700; color: ${s.headerColor}; font-size: 1rem; margin-bottom: 0.4rem; font-style: ${type === 'MEMORY' ? 'italic' : 'normal'};">${item.title}</div>
                    <div style="font-size: 0.95rem; color: #374151; line-height: 1.6; margin-bottom: 0.5rem;">${(item.description || '').substring(0, 200)}${(item.description || '').length > 200 ? '...' : ''}</div>
                    ${imgHtml}
                    <div style="margin-top: 0.5rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.25rem;">
                        ${authorHtml}
                        ${dateStr ? `<span style="font-size: 0.8rem; color: #94a3b8;">${dateStr}</span>` : ''}
                    </div>
                </a>`;
            });
            
            communityHtml += '</div></div>';
        }
        
        container.insertAdjacentHTML('afterbegin', communityHtml);
    }
}

// ==========================================================
// LOSTNFOUND: FIREBASE FIRESTORE -HAU (kadonneet/löydetyt)
// ==========================================================
async function loadLostItemsForPlace(place) {
    const targetPlaceIds = [...new Set([place.place_id, place.id].filter(Boolean))];
    if (targetPlaceIds.length === 0) return;
    
    try {
        // Firebase SDK ladataan dynaamisesti jos ei vielä ladattu
        if (!window.firebase) {
            await loadScript('https://www.gstatic.com/firebasejs/9.22.2/firebase-app-compat.js');
            await loadScript('https://www.gstatic.com/firebasejs/9.22.2/firebase-firestore-compat.js');
        }
        
        // Alusta Firebase jos ei vielä alustettu
        if (!window._lfApp) {
            window._lfApp = firebase.initializeApp({
                apiKey: 'AIzaSyA6l0FosuiXh9KxFfD5Q92BCP1EWbH8LN4',
                authDomain: 'lostnfound-f0d25.firebaseapp.com',
                projectId: 'lostnfound-f0d25',
            }, 'lostnfound');
        }
        
        const db = firebase.firestore(window._lfApp);
        
        const rawDocs = [];
        for (const pid of targetPlaceIds) {
            try {
                const snap1 = await db.collection('lostItems').where('placeId', '==', pid).limit(50).get();
                if (!snap1.empty) snap1.docs.forEach(d => { d._sourceCol = 'lostItems'; rawDocs.push(d); });
            } catch(e) {}
        }
        
        if (rawDocs.length === 0) return;
        
        // Poista duplikaatit ID:n perusteella
        const seenDocIds = new Set();
        const uniqueDocs = [];
        rawDocs.forEach(doc => {
            if (!seenDocIds.has(doc.id)) {
                seenDocIds.add(doc.id);
                uniqueDocs.push(doc);
            }
        });
        
        // 1. Suodata pois ne, joilla Firebasen oma tila on rejected, hidden jne.
        const activeDocs = uniqueDocs.filter(doc => {
            const st = String(doc.data().status || '').toLowerCase();
            if (st === 'rejected' || st === 'hidden' || st === 'invalid' || st === 'archived' || st === 'deleted') {
                return false;
            }
            return true;
        });
        
        if (activeDocs.length === 0) return;

        // 2. Suodatetaan pois Supabasessa hylätyt (rejected) tai piilotetut (hidden) moderointi-overridet
        let filteredDocs = activeDocs;
        const candidateIds = activeDocs.map(d => String(d.id));
        const sbClient = window.aiSb || window.LaukaaSupabase;
        if (sbClient && candidateIds.length > 0) {
            try {
                const { data: supaObs } = await sbClient
                    .from('observations')
                    .select('id, status')
                    .in('id', candidateIds);
                
                if (supaObs && supaObs.length > 0) {
                    const supaStatusMap = new Map();
                    supaObs.forEach(s => supaStatusMap.set(String(s.id), String(s.status).toLowerCase()));
                    filteredDocs = activeDocs.filter(d => {
                        const supaStatus = supaStatusMap.get(String(d.id));
                        if (supaStatus) {
                            // Jos Supabasessa on asetettu tila (esim. 'rejected' tai 'hidden'), sallitaan VAIN 'approved'
                            return supaStatus === 'approved';
                        }
                        return true;
                    });
                }
            } catch (e) {
                console.warn('Virhe Supabase-overriden tarkistuksessa lostItemsille:', e);
            }
        }

        if (filteredDocs.length === 0) return;
        
        const sortedByDate = [...filteredDocs].sort((a, b) => {
            const dA = a.data();
            const dB = b.data();
            const tA = dA.timestamp?.toMillis?.() || dA.createdAt?.toMillis?.() || 0;
            const tB = dB.timestamp?.toMillis?.() || dB.createdAt?.toMillis?.() || 0;
            return tB - tA;
        });
        
        // Kaikki dokumentit ovat nyt lostItems-kokoelmasta (observations-kokoelma
        // näytetään omassa #timeline-section-osiossa loadPlaceObservations-funktion kautta).
        const allMappedItems = sortedByDate.map(doc => {
            const d = doc.data();
            const timestampVal = d.timestamp?.toDate?.() || d.createdAt?.toDate?.() || null;
            const img = d.imageUrl1 || d.photo_url || (Array.isArray(d.images) && d.images.length > 0 ? d.images[0] : null) || null;
            const desc = d.description || '';
            const rawTitle = d.title || 'Ilmoitus';
            const isLost = d.category === 'LOST' || d.category === 'lost' || d.type === 'LOST' || d.type === 'lost';
            return {
                id: doc.id,
                isObservation: false,
                type: 'lost_and_found',
                badgeLabel: isLost ? 'Kadonnut' : 'Löytynyt',
                category: d.category || null,
                tags: Array.isArray(d.tags) ? d.tags : [],
                title: (isLost ? '🔍 Kadonnut: ' : '🔍 Löytynyt: ') + rawTitle,
                rawTitle: rawTitle,
                description: desc,
                created_at: timestampVal ? timestampVal.toISOString() : null,
                url: `https://lostnfound-f0d25.web.app/item/${doc.id}`,
                imageUrl: img,
                icon: '🔍'
            };
        });

        const obsItems = []; // Tyhjä – havainnot näytetään #timeline-section-osiossa
        const lostItems = allMappedItems;

        const container = document.getElementById('encounters-list');
        const section = document.getElementById('encounters-section');
        if (!container || allMappedItems.length === 0) return;
        
        section.style.display = 'block';
        
        // Nostetaan myös scroll-painike näkyviin, jos on ilmoituksia
        const scrollBtn = document.getElementById('btn-scroll-encounters');
        if (scrollBtn) scrollBtn.style.display = 'inline-flex';

        function renderGroupBlock(items) {
            if (items.length === 0) return '';
            
            // Kaikki kohteet ovat nyt kadonnut/löytynyt-tyyppisiä
            const cfg = {
                borderColor: '#fde68a',
                bgColor: '#fffbeb',
                headerBg: '#fef9c3',
                headerColor: '#92400e',
                badgeBg: '#fef3c7',
                badgeColor: '#92400e',
                hoverBg: '#fef9c3',
                arrowColor: '#92400e',
                btnBg: '#f59e0b',
                btnShadow: 'rgba(245, 158, 11, 0.2)',
                icon: '🔍',
                label: 'Kadonnut & Löydetty (LostReFound)',
                prefixId: 'lost-acc'
            };

            let blockHtml = `<div style="margin-bottom: 1.5rem; border: 1px solid ${cfg.borderColor}; border-radius: var(--inner-radius); overflow: hidden; background: ${cfg.bgColor};">
                <div style="padding: 1.25rem; background: ${cfg.headerBg}; font-weight: 700; color: ${cfg.headerColor}; border-bottom: 1px solid ${cfg.borderColor}; display: flex; justify-content: space-between; align-items: center;">
                    <span style="display: flex; align-items: center; gap: 0.5rem;">${cfg.icon} ${cfg.label}</span>
                    <span style="background: ${cfg.badgeBg}; color: ${cfg.badgeColor}; padding: 4px 10px; border-radius: 50px; font-size: 0.85rem; font-weight: 700;">${items.length} kpl</span>
                </div>
                <div>`;

            items.forEach((item, index) => {
                const isLast = index === items.length - 1;
                const borderBottom = isLast ? '' : `border-bottom: 1px solid ${cfg.borderColor};`;
                const accId = `${cfg.prefixId}-${index}`;
                const hasImage = !!item.imageUrl;

                const dateStr = item.created_at
                    ? new Date(item.created_at).toLocaleDateString('fi-FI', { day: 'numeric', month: 'short', year: 'numeric' })
                    : '';

                const thumbHtml = hasImage
                    ? `<img src="${item.imageUrl}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:8px;flex-shrink:0;">`
                    : `<div style="width:48px;height:48px;background:${cfg.badgeBg};border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:1.4rem;">${item.icon || cfg.icon}</div>`;

                let mediaContent = '';
                if (hasImage) {
                    mediaContent += `<img src="${item.imageUrl}" alt="${item.title}" style="width:100%;max-height:320px;object-fit:cover;border-radius:10px;margin-bottom:0.75rem;">`;
                }

                let badgesHtml = '';
                if (item.category) {
                    badgesHtml += `<span style="font-size:0.75rem;background:${cfg.badgeBg};color:${cfg.badgeColor};border:1px solid ${cfg.borderColor};border-radius:50px;padding:2px 8px;font-weight:600;">${item.category}</span>`;
                }
                if (item.tags && item.tags.length > 0) {
                    badgesHtml += item.tags.slice(0, 4).map(t => `<span style="font-size:0.72rem;background:rgba(255,255,255,0.7);color:#475569;border-radius:50px;padding:2px 7px;">#${t}</span>`).join('');
                }

                blockHtml += `
                <div style="${borderBottom}">
                    <div onclick="(function(el){var c=document.getElementById('${accId}');var open=c.style.maxHeight&&c.style.maxHeight!=='0px';c.style.maxHeight=open?'0px':c.scrollHeight+'px';c.style.opacity=open?'0':'1';el.querySelector('.acc-arrow').style.transform=open?'rotate(0deg)':'rotate(180deg)';})(this)"
                        style="display:flex;align-items:flex-start;gap:0.85rem;padding:1.1rem 1.25rem;cursor:pointer;transition:background 0.2s;"
                        onmouseover="this.style.background='${cfg.hoverBg}'" onmouseout="this.style.background='transparent'">
                        ${thumbHtml}
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:700;color:#1e293b;font-size:1rem;margin-bottom:0.2rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${item.title}</div>
                            <div style="font-size:0.88rem;color:#64748b;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${item.description || ''}</div>
                            <div style="margin-top:0.4rem;display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                                ${dateStr ? `<span style="font-size:0.75rem;color:#94a3b8;">${dateStr}</span>` : ''}
                                ${badgesHtml}
                            </div>
                        </div>
                        <span class="acc-arrow" style="flex-shrink:0;font-size:1rem;color:${cfg.arrowColor};transition:transform 0.25s;transform:rotate(0deg);">▼</span>
                    </div>
                    
                    <div id="${accId}" style="max-height:0;opacity:0;overflow:hidden;transition:max-height 0.35s ease,opacity 0.25s ease;">
                        <div style="padding:0 1.25rem 1.25rem;">
                            ${mediaContent}
                            <div style="font-size: 0.95rem; color: #1e293b; line-height: 1.6; margin-bottom: 1rem; white-space: pre-wrap;">${item.description || ''}</div>
                            <a href="${item.url}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:0.4rem;background:${cfg.btnBg};color:#fff;padding:0.5rem 1.2rem;border-radius:50px;font-size:0.9rem;text-decoration:none;font-weight:700;box-shadow:0 2px 4px ${cfg.btnShadow};">
                                Avaa LostReFoundissa →
                            </a>
                        </div>
                    </div>
                </div>`;
            });

            blockHtml += `</div></div>`;
            return blockHtml;
        }

        const combinedHtml = lostItems.length > 0 ? renderGroupBlock(lostItems) : '';
        
        container.insertAdjacentHTML('beforeend', combinedHtml);
        
        // Päivitetään myös tilastolaskuri
        const statEncounters = document.getElementById('stat-encounters');
        if (statEncounters) {
            const current = parseInt(statEncounters.textContent) || 0;
            const total = current + allMappedItems.length;
            statEncounters.textContent = total;
            const statEncountersRow = document.getElementById('stat-encounters-row') || statEncounters.closest('.place-stat-pill, .stat-row');
            if (statEncountersRow) {
                statEncountersRow.style.display = total > 0 ? '' : 'none';
            }
        }
        
    } catch (err) {
        console.warn('Lostnfound-haku epäonnistui:', err);
    }
}

function loadScript(src) {
    return new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
    });
}

// �"?�"? L�"HIPAIKKOJEN LOGIIKKA (TAG CLOUD) �"?�"?
function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function renderNearbyPlaces(currentPlace) {
    if (!currentPlace.lat || !currentPlace.lon) return;
    const container = document.getElementById('nearby-places-section');
    const list = document.getElementById('nearby-places-list');
    if (!container || !list) return;

    const sb = window.aiSb;
    if (!sb) return;

    try {
        const { data: places, error } = await sb
            .from('places')
            .select('place_id, name, canonical_name, type, lat, lon')
            .not('lat', 'is', null)
            .not('lon', 'is', null);

        if (error || !places) return;

        let nearby = places.map(p => {
            if (p.place_id === currentPlace.place_id) return null;
            const dist = haversineMeters(currentPlace.lat, currentPlace.lon, p.lat, p.lon);
            return { ...p, dist };
        }).filter(p => p !== null && p.dist <= 5000);

        nearby.sort((a, b) => a.dist - b.dist);
        nearby = nearby.slice(0, 5);

        if (nearby.length > 0) {
            container.style.display = 'block';
            list.innerHTML = nearby.map(p => {
                const distText = p.dist < 1000
                    ? Math.round(p.dist) + ' m'
                    : (p.dist / 1000).toFixed(1).replace('.', ',') + ' km';

                let tagClass = 'tag-medium';
                if (p.dist < 300) tagClass = 'tag-large';
                else if (p.dist > 1000) tagClass = 'tag-small';

                // Näytetään oikea nimi (p.name) hashtagina, mutta linkitetään aina UUID:llä (place_id)
                const displayName = p.name || p.canonical_name;
                const targetId = p.place_id || p.id || (p.canonical_name || p.name).replace(/\s+/g, '_');

                return `<a href="tietoa-paikasta.html?id=${encodeURIComponent(targetId)}" class="nearby-tag ${tagClass}">${displayName} <span class="dist">\u00b7 ${distText}</span></a>`;
            }).join('');
        }
    } catch (e) {
        console.warn('Nearby places error:', e);
    }
}

// ==========================================
// TAG ACTION MODAL (AI Activities & Themes)
// ==========================================

let currentActiveTag = '';

function openTagModal(tagName, iconName) {
    currentActiveTag = tagName;
    console.log("Ohjataan teemasivulle:", tagName);
    const searchTag = (tagName || '').toLowerCase().trim();
    const isInDist = window.location.pathname.includes('/dist/') || window.location.hostname === 'laukaainfo.fi';
    const distPrefix = isInDist ? '../' : './';
    // Välitetään place_id mukana kontekstuaalista teemahakua varten (sama kuin network-tag-linkeissä)
    const currentUrlParams = new URLSearchParams(window.location.search);
    const currentPlaceId = currentUrlParams.get('id');
    const placeContext = currentPlaceId ? `&place_id=${encodeURIComponent(currentPlaceId)}` : '';
    window.location.href = `${distPrefix}teema.html?tag=${encodeURIComponent(searchTag)}${placeContext}`;
}

function closeTagModal() {
    // Deprecated
}

function actionFilterLocal() {}
function actionSearchGlobal() {}
function actionReportEncounter() {}

// ============================================================
// MIXONET-INTEGRAATIO: Julkiset projektit ja ideat
// Noutaa entity_relations-pohjaiset paikkasuhteet Mixonetista
// ja näyttää vain julkisen sisällön LaukaaInfossa.
//
// Näkyvyysperiaate (isPubliclyVisible):
//   COMPANY  → aina julkinen (yrityskortti on jo julkinen)
//   PROJECT  → vain jos is_published = true AND visibility = 'PUBLIC'
//   IDEA     → vain jos is_public = true
//   USER     → EI KOSKAAN oletuksena (tietosuoja)
//   muu      → ei näytetä
// ============================================================

async function loadMixonetContentForPlace(placeData) {
    console.log('[Mixonet] Initializing loadMixonetContentForPlace with data:', placeData);
    const MIXONET_SB_URL = 'https://btwerbixrydfalqrpnmg.supabase.co';
    const MIXONET_SB_KEY = 'sb_publishable_8kDfiOTrAwvdb8ziM9XNMQ_CWc-vfat';

    const projectsSection   = document.getElementById('mixonet-projects-section');
    const projectsList      = document.getElementById('mixonet-projects-list');
    const projectsContainer = document.getElementById('mixonet-projects-container');
    const ideasSection      = document.getElementById('mixonet-ideas-section');
    const ideasList         = document.getElementById('mixonet-ideas-list');
    const ideasContainer    = document.getElementById('mixonet-ideas-container');

    // Jos mitään säiliötä ei löydy, ei voi renderöidä
    if (!projectsSection && !projectsList && !projectsContainer) {
        console.warn('[Mixonet] No project containers found in DOM');
        return;
    }

    // Etsi Supabase createClient -funktio turvallisesti
    let mixonetClient = window.mixonetSb;
    if (!mixonetClient) {
        let createFn = null;
        if (window.supabase && typeof window.supabase.createClient === 'function') {
            createFn = window.supabase.createClient.bind(window.supabase);
        } else if (typeof supabase !== 'undefined' && typeof supabase.createClient === 'function') {
            createFn = supabase.createClient.bind(supabase);
        }

        if (createFn) {
            try {
                mixonetClient = createFn(MIXONET_SB_URL, MIXONET_SB_KEY, {
                    auth: { persistSession: false, storageKey: 'mixonet-livescreen-anon' },
                    global: {
                        headers: {
                            apikey: MIXONET_SB_KEY,
                            Authorization: `Bearer ${MIXONET_SB_KEY}`
                        }
                    }
                });
                window.mixonetSb = mixonetClient;
            } catch (e) {
                console.error('[Mixonet] Client creation error:', e);
            }
        }
    }

    if (!mixonetClient) {
        console.warn('[Mixonet] Supabase createClient not available; fallbacking to REST fetch');
    }

    const placeId = placeData ? (placeData.place_id || placeData.id) : null;
    const placeName = placeData ? (placeData.name || placeData.canonical_name || '').trim() : '';
    if (!placeId && !placeName) {
        console.warn('[Mixonet] Missing placeId and placeName');
        return;
    }

    try {
        const mixonetPlaceId = placeData ? placeData.mixonet_place_id : null;
        const placeIdFilterSet = new Set([placeId, mixonetPlaceId].filter(Boolean));
        if (placeData && placeData.parent_place_id) {
            placeIdFilterSet.add(placeData.parent_place_id);
        }
        if (placeData && Array.isArray(placeData.subPlaces)) {
            placeData.subPlaces.forEach(sp => {
                if (sp.id) placeIdFilterSet.add(sp.id);
                if (sp.place_id) placeIdFilterSet.add(sp.place_id);
                if (sp.mixonet_place_id) placeIdFilterSet.add(sp.mixonet_place_id);
            });
        }
        const placeIdFilter = Array.from(placeIdFilterSet);

        console.log('[Mixonet] Querying Mixonet Supabase for placeId:', placeId, 'mixonetPlaceId:', mixonetPlaceId, 'placeName:', placeName, 'placeIdFilter:', placeIdFilter);

        let directProjectsRes = { data: [] };
        let customProjectsRes = { data: [] };
        let rpcRelationsResList = [];
        let directRelRes = { data: [] };

        if (mixonetClient) {
            const rpcPromises = placeIdFilter.map(id =>
                mixonetClient.rpc('get_entities_by_place', { target_place_id: id, min_weight: 0 })
                    .then(r => r)
                    .catch(err => ({ data: null, error: err }))
            );

            const queries = [
                placeIdFilter.length > 0
                    ? mixonetClient.from('projects').select('id, title, description, cover_image_url, is_published, visibility, status').in('place_id', placeIdFilter)
                    : Promise.resolve({ data: [] }),
                placeName
                    ? mixonetClient.from('projects').select('id, title, description, cover_image_url, is_published, visibility, status').ilike('place_custom', `%${placeName}%`)
                    : Promise.resolve({ data: [] }),
                Promise.all(rpcPromises),
                mixonetClient.from('entity_relations')
                    .select('source_id, source_type, relation_type, target_id, target_type')
                    .eq('target_type', 'PLACE')
                    .in('target_id', placeIdFilter)
            ];

            const [dp, cp, rpcList, drel] = await Promise.all(queries);
            directProjectsRes = dp || { data: [] };
            customProjectsRes = cp || { data: [] };
            rpcRelationsResList = rpcList || [];
            directRelRes = drel || { data: [] };
        } else {
            // Suora REST-haku jos Supabase-kirjasto ei ole saatavilla
            const headers = {
                'apikey': MIXONET_SB_KEY,
                'Authorization': `Bearer ${MIXONET_SB_KEY}`
            };
            const inFilter = placeIdFilter.map(id => `eq.${encodeURIComponent(id)}`).join(',');
            const relUrl = `${MIXONET_SB_URL}/rest/v1/entity_relations?select=source_id,source_type,relation_type,target_id,target_type&target_type=eq.PLACE&target_id=in.(${placeIdFilter.map(encodeURIComponent).join(',')})`;
            try {
                const rRes = await fetch(relUrl, { headers });
                if (rRes.ok) {
                    const rData = await rRes.json();
                    directRelRes = { data: rData };
                }
            } catch (e) {
                console.warn('[Mixonet] REST fetch error:', e);
            }
        }

        const rpcRelations = rpcRelationsResList
            .flatMap(res => (res && !res.error && res.data) ? res.data : []);
        const tableRelations = directRelRes && !directRelRes.error ? (directRelRes.data || []) : [];

        // Yhdistetään RPC ja suora taulukysely relaatioista
        const relationsMap = new Map();
        rpcRelations.forEach(r => relationsMap.set(`${r.source_type}:${r.source_id}:${r.relation_type || ''}`, r));
        tableRelations.forEach(r => relationsMap.set(`${r.source_type}:${r.source_id}:${r.relation_type || ''}`, r));
        const relations = Array.from(relationsMap.values());

        console.log('[Mixonet] Found relations for place:', relations);

        // Näkyvyyssuodatin – USER ei koskaan julkinen
        function isPubliclyVisible(sourceType) {
            if (sourceType === 'USER')    return false;
            if (sourceType === 'COMPANY') return true;
            if (sourceType === 'PROJECT') return true;
            if (sourceType === 'IDEA')    return true;
            return false;
        }

        // Kohdistetaan projektit: LOCATED_IN, LOCATED_AT, RELATES_TO, OPERATES_IN, PRIMARY_PLACE
        const allowedProjectRelTypes = ['LOCATED_IN', 'LOCATED_AT', 'RELATES_TO', 'OPERATES_IN', 'PRIMARY_PLACE'];
        const projectIdsFromRel = relations
            .filter(r => (r.source_type === 'PROJECT' || r.target_type === 'PROJECT') &&
                isPubliclyVisible(r.source_type === 'PROJECT' ? r.source_type : r.target_type) &&
                (!r.relation_type || allowedProjectRelTypes.includes((r.relation_type || '').toUpperCase())))
            .map(r => r.source_type === 'PROJECT' ? r.source_id : r.target_id)
            .filter(Boolean);

        const ideaIdsFromRel = relations
            .filter(r => r.source_type === 'IDEA' && isPubliclyVisible(r.source_type))
            .map(r => r.source_id);

        console.log('[Mixonet] Relation project IDs:', projectIdsFromRel, 'Idea IDs:', ideaIdsFromRel);
        let relProjectsRes = { data: [] };
        let relIdeasRes = { data: [] };

        if (mixonetClient) {
            const [rp, ri] = await Promise.all([
                projectIdsFromRel.length > 0
                    ? mixonetClient.from('projects')
                        .select('id, title, description, cover_image_url, is_published, visibility, status')
                        .in('id', projectIdsFromRel)
                    : Promise.resolve({ data: [] }),
                ideaIdsFromRel.length > 0
                    ? mixonetClient.from('ideas')
                        .select('id, title, summary, description, why_interesting, challenge, is_published, visibility, status')
                        .in('id', ideaIdsFromRel)
                    : Promise.resolve({ data: [] })
            ]);
            relProjectsRes = rp || { data: [] };
            relIdeasRes = ri || { data: [] };
        } else if (projectIdsFromRel.length > 0) {
            const headers = {
                'apikey': MIXONET_SB_KEY,
                'Authorization': `Bearer ${MIXONET_SB_KEY}`
            };
            const pUrl = `${MIXONET_SB_URL}/rest/v1/projects?select=id,title,description,cover_image_url,is_published,visibility,status&id=in.(${projectIdsFromRel.join(',')})`;
            try {
                const pRes = await fetch(pUrl, { headers });
                if (pRes.ok) {
                    relProjectsRes = { data: await pRes.json() };
                }
            } catch (e) {
                console.warn('[Mixonet] REST projects fetch error:', e);
            }
        }

        // Yhdistetään kaikki löydetyt projektit (poistetaan duplikaatit ID:n perusteella)
        const combinedProjectsMap = new Map();
        (directProjectsRes.data || []).forEach(p => combinedProjectsMap.set(String(p.id), p));
        (customProjectsRes.data || []).forEach(p => combinedProjectsMap.set(String(p.id), p));
        (relProjectsRes.data || []).forEach(p => combinedProjectsMap.set(String(p.id), p));
        const allProjects = Array.from(combinedProjectsMap.values());

        const combinedIdeasMap = new Map();
        (relIdeasRes.data || []).forEach(i => combinedIdeasMap.set(String(i.id), i));
        const allIdeas = Array.from(combinedIdeasMap.values());

        // 4. Suodata julkisuuden mukaan
        const publicProjects = allProjects
            .filter(p => p.is_published !== false && (p.visibility === 'PUBLIC' || p.visibility === 'NETWORK' || !p.visibility));

        const publicIdeas = allIdeas
            .filter(i => i.is_published !== false && (i.visibility === 'PUBLIC' || i.visibility === 'NETWORK' || !i.visibility));

        // 5. Renderöi projektit (ensisijaisesti pääosioon #mixonet-projects-section, ettei tule tuplana)
        if (publicProjects.length > 0) {
            const projectsHtml = publicProjects.map(project => {
                const desc = (project.description || '').substring(0, 130);
                const coverStyle = project.cover_image_url
                    ? `background-image: url('${project.cover_image_url}'); background-size: cover; background-position: center;`
                    : 'background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);';
                return `
                    <a href="projekti.html?id=${encodeURIComponent(project.id)}"
                       class="list-item-card"
                       style="border-left: 4px solid #6366f1; text-decoration: none; display: block;">
                        ${project.cover_image_url ? `
                        <div style="height: 120px; border-radius: 8px; overflow: hidden; margin-bottom: 0.75rem; ${coverStyle}"></div>
                        ` : ''}
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.3rem;">
                            <div style="font-size: 0.8rem; font-weight: 700; color: #6366f1; text-transform: uppercase; letter-spacing: 0.5px;">
                                🚀 Projekti · Mixonet
                            </div>
                        </div>
                        <h3 style="margin: 0 0 0.4rem; font-family: 'Manrope', sans-serif; font-size: 1.15rem; color: var(--text-main); font-weight: 700;">${project.title}</h3>
                        ${desc ? `<p style="margin: 0; font-size: 0.9rem; color: var(--text-muted);">${desc}${desc.length >= 130 ? '…' : ''}</p>` : ''}
                        <div style="margin-top: 0.75rem;">
                            <span style="display: inline-block; padding: 0.3rem 0.8rem; background: #6366f1; color: white; border-radius: 50px; font-size: 0.8rem; font-weight: 700;">Tutustu projektiin →</span>
                        </div>
                    </a>
                `;
            }).join('');

            if (projectsSection && projectsList) {
                projectsList.innerHTML = projectsHtml;
                projectsSection.style.display = 'block';
                if (projectsContainer) projectsContainer.style.display = 'none';
            } else if (projectsContainer) {
                projectsContainer.innerHTML = `
                    <h3 style="font-size: 1.1rem; color: var(--text-main); margin-bottom: 1rem; display: flex; align-items: center; gap: 0.5rem; font-family: 'Manrope', sans-serif;">
                        <span class="iconify" data-icon="material-symbols:rocket-launch-outline" style="color: #6366f1;"></span> Projektit täällä
                    </h3>
                    <div style="display: flex; flex-direction: column; gap: 1rem;">${projectsHtml}</div>
                `;
                projectsContainer.style.display = 'block';
            }

            const nonCommercialNotice = document.getElementById('non-commercial-notice');
            if (nonCommercialNotice) {
                nonCommercialNotice.style.display = 'none';
            }

            const statProjects = document.getElementById('stat-projects');
            const statProjectsLabel = document.getElementById('stat-projects-label');
            const statProjectsRow = document.getElementById('stat-projects-row');
            if (statProjects && statProjectsRow) {
                statProjects.textContent = publicProjects.length;
                if (statProjectsLabel) {
                    statProjectsLabel.textContent = publicProjects.length === 1 ? 'projekti' : 'projektia';
                }
                statProjectsRow.style.display = 'flex';
            }
        }

        // 6. Renderöi ideat
        if (publicIdeas.length > 0) {
            ideasList.innerHTML = publicIdeas.map(idea => {
                const desc = (idea.summary || idea.description || '').substring(0, 150);
                const why = idea.why_interesting ? `<div style="margin-top: 0.5rem; font-size: 0.85rem; color: #78350f; background: #fef3c7; padding: 0.4rem 0.75rem; border-radius: 8px;">✨ <strong>Miksi hyvä:</strong> ${idea.why_interesting.substring(0, 110)}</div>` : '';
                return `
                    <a href="https://play.google.com/store/apps/details?id=com.mediazoo.mixonet&hl=fi"
                       onclick="openMixonetIdea('${idea.id}'); return false;"
                       class="list-item-card"
                       style="border-left: 4px solid #f59e0b; text-decoration: none; display: block; cursor: pointer;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
                            <div style="font-size: 0.8rem; font-weight: 700; color: #d97706; text-transform: uppercase; letter-spacing: 0.5px;">
                                💡 Idea · Mixonet-verkosto
                            </div>
                            <span style="font-size: 0.75rem; background: #fef3c7; color: #b45309; padding: 0.2rem 0.6rem; border-radius: 50px; font-weight: 600;">Ehdotus</span>
                        </div>
                        <h3 style="margin: 0 0 0.4rem; font-family: 'Manrope', sans-serif; font-size: 1.15rem; color: var(--text-main); font-weight: 700;">${idea.title}</h3>
                        ${desc ? `<p style="margin: 0; font-size: 0.92rem; color: var(--text-muted); line-height: 1.5;">${desc}${desc.length >= 150 ? '…' : ''}</p>` : ''}
                        ${why}
                        <div style="margin-top: 0.85rem;">
                            <span style="display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.9rem; background: #fef3c7; color: #92400e; border-radius: 50px; font-size: 0.82rem; font-weight: 700;">
                                💡 Tutustu ideaan Mixonetissa →
                            </span>
                        </div>
                    </a>
                `;
            }).join('');
            ideasSection.style.display = 'block';

            const statIdeas = document.getElementById('stat-ideas');
            const statIdeasLabel = document.getElementById('stat-ideas-label');
            const statIdeasRow = document.getElementById('stat-ideas-row');
            if (statIdeas && statIdeasRow) {
                statIdeas.textContent = publicIdeas.length;
                if (statIdeasLabel) {
                    statIdeasLabel.textContent = publicIdeas.length === 1 ? 'idea' : 'ideaa';
                }
                statIdeasRow.style.display = 'flex';
            }
        }

        updateNetworkStatsVisibility();

    } catch (err) {
        // Mixonet-integraatio ei estä muuta sivun toimintaa
        console.warn('[Mixonet] Paikkahaun virhe:', err);
    }
}

// Deeplink- tai Google Play -avaus idealle
function openMixonetIdea(ideaId) {
    const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.mediazoo.mixonet&hl=fi';
    const isAndroid = /android/i.test(navigator.userAgent);
    if (isAndroid) {
        const intentUrl = `intent://idea/${encodeURIComponent(ideaId)}#Intent;scheme=mixonet;package=com.mediazoo.mixonet;S.browser_fallback_url=${encodeURIComponent(playStoreUrl)};end`;
        window.location.href = intentUrl;
    } else {
        window.open(playStoreUrl, '_blank', 'noopener');
    }
}
window.openMixonetIdea = openMixonetIdea;

// Fallback: haetaan suoraan entity_relations-taulusta jos RPC ei ole vielä asennettu
async function loadMixonetContentFallback(mixonetClient, placeId, projectsSection, projectsList, ideasSection, ideasList) {
    try {
        const { data: relations, error } = await mixonetClient
            .from('entity_relations')
            .select('source_type, source_id, relation_type')
            .eq('target_type', 'PLACE')
            .eq('target_id', placeId);

        if (error || !relations || relations.length === 0) {
            console.info('[Mixonet] Ei paikkayhteyksiä entity_relations-taulussa place_id:lle:', placeId);
            return;
        }

        const projectIds = relations.filter(r => r.source_type === 'PROJECT').map(r => r.source_id);
        const ideaIds    = relations.filter(r => r.source_type === 'IDEA').map(r => r.source_id);

        const [projectsResult, ideasResult] = await Promise.all([
            projectIds.length > 0
                ? mixonetClient.from('projects')
                    .select('id, title, description, cover_image_url, is_published, visibility')
                    .in('id', projectIds)
                : Promise.resolve({ data: [] }),
            ideaIds.length > 0
                ? mixonetClient.from('ideas')
                    .select('id, title, summary, description, why_interesting, is_published, visibility')
                    .in('id', ideaIds)
                : Promise.resolve({ data: [] })
        ]);

        const publicProjects = (projectsResult.data || [])
            .filter(p => p.is_published !== false && (p.visibility === 'PUBLIC' || p.visibility === 'NETWORK'));
        const publicIdeas = (ideasResult.data || [])
            .filter(i => i.is_published !== false && (i.visibility === 'PUBLIC' || i.visibility === 'NETWORK' || !i.visibility));

        if (publicProjects.length > 0) {
            projectsList.innerHTML = publicProjects.map(p => `
                <a href="projekti.html?id=${encodeURIComponent(p.id)}" class="list-item-card" style="border-left: 4px solid #6366f1; text-decoration: none; display: block;">
                    <div style="font-size: 0.8rem; font-weight: 700; color: #6366f1; text-transform: uppercase; margin-bottom: 0.3rem;">🚀 Projekti · Mixonet</div>
                    <h3 style="margin: 0 0 0.4rem; font-family: 'Manrope', sans-serif; font-size: 1.15rem; color: var(--text-main); font-weight: 700;">${p.title}</h3>
                    ${p.description ? `<p style="margin: 0; font-size: 0.9rem; color: var(--text-muted);">${p.description.substring(0, 120)}…</p>` : ''}
                    <div style="margin-top: 0.75rem;"><span style="display: inline-block; padding: 0.3rem 0.8rem; background: #6366f1; color: white; border-radius: 50px; font-size: 0.8rem; font-weight: 700;">Tutustu projektiin →</span></div>
                </a>
            `).join('');
            projectsSection.style.display = 'block';
        }

        if (publicIdeas.length > 0) {
            ideasList.innerHTML = publicIdeas.map(i => {
                const desc = (i.summary || i.description || '').substring(0, 150);
                const why = i.why_interesting ? `<div style="margin-top: 0.5rem; font-size: 0.85rem; color: #78350f; background: #fef3c7; padding: 0.4rem 0.75rem; border-radius: 8px;">✨ <strong>Miksi hyvä:</strong> ${i.why_interesting.substring(0, 110)}</div>` : '';
                return `
                    <a href="https://play.google.com/store/apps/details?id=com.mediazoo.mixonet&hl=fi"
                       onclick="openMixonetIdea('${i.id}'); return false;"
                       class="list-item-card"
                       style="border-left: 4px solid #f59e0b; text-decoration: none; display: block; cursor: pointer;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
                            <div style="font-size: 0.8rem; font-weight: 700; color: #d97706; text-transform: uppercase; letter-spacing: 0.5px;">💡 Idea · Mixonet-verkosto</div>
                            <span style="font-size: 0.75rem; background: #fef3c7; color: #b45309; padding: 0.2rem 0.6rem; border-radius: 50px; font-weight: 600;">Ehdotus</span>
                        </div>
                        <h3 style="margin: 0 0 0.4rem; font-family: 'Manrope', sans-serif; font-size: 1.15rem; color: var(--text-main); font-weight: 700;">${i.title}</h3>
                        ${desc ? `<p style="margin: 0; font-size: 0.92rem; color: var(--text-muted); line-height: 1.5;">${desc}${desc.length >= 150 ? '…' : ''}</p>` : ''}
                        ${why}
                        <div style="margin-top: 0.85rem;">
                            <span style="display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.9rem; background: #fef3c7; color: #92400e; border-radius: 50px; font-size: 0.82rem; font-weight: 700;">
                                💡 Tutustu ideaan Mixonetissa →
                            </span>
                        </div>
                    </a>
                `;
            }).join('');
            ideasSection.style.display = 'block';
        }
    } catch (err) {
        console.warn('[Mixonet] Fallback-haku epäonnistui:', err);
    }
}

// ── REITTILOGIIKKA (059A – get_content_for_context RPC) ──
async function loadRoutesForPlace(place) {
    const routesContainer = document.getElementById('routes-list-container');
    const routesList = document.getElementById('routes-list');
    if (!routesContainer || !routesList) return;

    try {
        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        let placeUuid = null;
        if (place && place.id && UUID_REGEX.test(String(place.id).trim())) {
            placeUuid = String(place.id).trim();
        } else if (place && place.place_id && UUID_REGEX.test(String(place.place_id).trim())) {
            placeUuid = String(place.place_id).trim();
        }

        // 1. Jos kelvollista paikka-UUID:tä ei ole, älä suorita fallback-hakua
        if (!placeUuid) {
            console.warn('[Routes] Kelvollista paikka-UUID-tunnistetta ei löytynyt, ohitetaan reittihaku.');
            routesContainer.style.display = 'none';
            return;
        }

        let routes = [];
        let rpcSuccess = false;

        // 2. Ensisijainen: suora haku routes-taulusta (myos private-reitit nakyvat lukolla)
        {
            const { data: directR, error: directErr2 } = await window.aiSb
                .from('routes')
                .select('id, place_id, title, description, visibility, access_type, category, distance_meters')
                .eq('place_id', placeUuid)
                .not('visibility', 'eq', 'deleted')
                .not('visibility', 'eq', 'archived');

            if (!directErr2 && directR && directR.length > 0) {
                rpcSuccess = true;
                routes = directR;
            } else if (directErr2) {
                console.warn('[Routes] Suora routes-haku epaonnistui:', directErr2);
            }
        }

        // 2b. Jos place_id-haku tyhjaa, kokeile content_contexts-liitostaulua
        if (!rpcSuccess || routes.length === 0) {
            try {
                const { data: jData2 } = await window.aiSb
                    .from('content_contexts')
                    .select('route_id, routes!inner(id, place_id, title, description, visibility, access_type, category, distance_meters)')
                    .eq('place_id', placeUuid)
                    .not('route_id', 'is', null);
                if (jData2 && jData2.length > 0) {
                    const jRoutes = jData2.map(j => j.routes).filter(Boolean);
                    const rMap = new Map(routes.map(r => [r.id, r]));
                    jRoutes.forEach(r => { if (!rMap.has(r.id)) rMap.set(r.id, r); });
                    routes = Array.from(rMap.values());
                    if (routes.length > 0) rpcSuccess = true;
                }
            } catch (e) {
                // content_contexts optional fallback
            }
        }

        // 2c. Varalogiikka: get_content_for_context RPC (jos suora haku epaonnistui)
        if (!rpcSuccess) {
            try {
                const { data: rpcData, error: rpcErr } = await window.aiSb.rpc('get_content_for_context', {
                    p_mode: 'PLACE',
                    p_place_id: placeUuid,
                    p_types: ['route'],
                    p_limit: 20
                });
                if (!rpcErr && rpcData) {
                    rpcSuccess = true;
                    const rpcRoutes = rpcData.map(r => ({
                        id: r.content_id,
                        title: r.title,
                        description: r.description,
                        visibility: 'public',
                        access_type: null,
                        category: 'Reitti',
                        distance_meters: null
                    }));
                    const rMap2 = new Map(routes.map(r => [r.id, r]));
                    rpcRoutes.forEach(r => { if (!rMap2.has(r.id)) rMap2.set(r.id, r); });
                    routes = Array.from(rMap2.values());
                } else if (rpcErr) {
                    console.warn('[Routes] get_content_for_context RPC-virhe:', rpcErr);
                }
            } catch (rpcExc) {
                console.warn('[Routes] get_content_for_context poikkeus:', rpcExc);
            }
        }

        // 4. Renderöinti (säilytetty 1:1 ennallaan)
        if (routes && routes.length > 0) {
            routesContainer.style.display = 'block';
            
            routesList.innerHTML = routes.map(r => {
                const isPrivate = r.visibility === 'private';
                const distStr = r.distance_meters ? `${(r.distance_meters / 1000).toFixed(1).replace('.', ',')} km` : '';
                const categoryStr = r.category || 'Reitti';
                
                let iconHtml = isPrivate 
                    ? '<span class="iconify" data-icon="material-symbols:lock" style="color: #e11d48; font-size: 1.2rem;"></span>' 
                    : '<span class="iconify" data-icon="material-symbols:directions-walk" style="color: #059669; font-size: 1.2rem;"></span>';

                let metaStr = isPrivate 
                    ? `${distStr ? distStr + ' &middot; ' : ''}Suojattu elämyspolku`
                    : `${distStr ? distStr + ' &middot; ' : ''}${categoryStr}`;

                return `
                <a href="reitti.html?id=${r.id}" style="text-decoration: none; color: inherit; display: block; border-left: 3px solid ${isPrivate ? '#e11d48' : '#059669'}; background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); padding: 1rem; transition: transform 0.2s, box-shadow 0.2s;" onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='0 4px 12px rgba(0,0,0,0.1)';" onmouseout="this.style.transform='none'; this.style.boxShadow='0 1px 3px rgba(0,0,0,0.05)';">
                    <div style="display: flex; gap: 1rem; align-items: flex-start;">
                        <div style="background: ${isPrivate ? '#fff1f2' : '#ecfdf5'}; padding: 0.6rem; border-radius: 50%;">
                            ${iconHtml}
                        </div>
                        <div style="flex: 1;">
                            <h4 style="margin: 0 0 0.2rem 0; font-family: 'Manrope', sans-serif; font-size: 1.05rem; color: #1e293b;">${r.title}</h4>
                            <div style="font-size: 0.85rem; font-weight: 700; color: #64748b; margin-bottom: 0.3rem;">${metaStr}</div>
                            ${r.description ? `<p style="margin: 0; font-size: 0.9rem; color: #475569; line-height: 1.4;">${r.description}</p>` : ''}
                            ${isPrivate ? '<div style="margin-top: 0.5rem; display: inline-block; font-size: 0.8rem; font-weight: 700; color: #e11d48; background: #ffe4e6; padding: 0.2rem 0.6rem; border-radius: 50px;">Avaa koodilla &rarr;</div>' : '<div style="margin-top: 0.5rem; display: inline-block; font-size: 0.8rem; font-weight: 700; color: #059669;">Tutustu reittiin &rarr;</div>'}
                        </div>
                    </div>
                </a>`;
            }).join('');
        } else {
            routesContainer.style.display = 'none';
        }
    } catch (e) {
        console.warn('Poikkeus ladattaessa reittejä:', e);
    }
}

function renderPlaceGallery(media) {
    const contentArea = document.getElementById('place-content');
    if (!contentArea) return;
    
    // Create section
    const section = document.createElement('section');
    section.className = 'content-section';
    section.style.cssText = 'padding: 4rem 1.5rem; background: #fff; border-top: 1px solid #eaeaea;';
    
    const container = document.createElement('div');
    container.className = 'section-container';
    container.style.cssText = 'max-width: 1200px; margin: 0 auto;';
    
    container.innerHTML = `<h2 class="section-title" style="margin-bottom: 2rem; font-size: 1.8rem; color: var(--color-forest);">Paikan media</h2>`;
    
    const grid = document.createElement('div');
    grid.style.cssText = 'display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1.5rem;';
    
    media.forEach(item => {
        const card = document.createElement('div');
        card.style.cssText = 'border-radius: 12px; overflow: hidden; background: #f8fafc; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); position: relative; aspect-ratio: 16/9;';
        
        if (item.media_type === 'IMAGE') {
            card.innerHTML = `<img src="${item.imagekit_path}" alt="${item.title || 'Paikkakuva'}" style="width: 100%; height: 100%; object-fit: cover;" loading="lazy">`;
        } else if (item.media_type === 'YOUTUBE' && item.youtube_id) {
            card.innerHTML = `
                <img src="https://img.youtube.com/vi/${item.youtube_id}/mqdefault.jpg" alt="YouTube video" style="width: 100%; height: 100%; object-fit: cover;">
                <div style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.3); pointer-events: none;">
                    <div style="width: 48px; height: 48px; background: red; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white;">
                        ▶
                    </div>
                </div>
            `;
            card.style.cursor = 'pointer';
            card.onclick = () => window.open(`https://www.youtube.com/watch?v=${item.youtube_id}`, '_blank');
        }
        grid.appendChild(card);
    });
    
    container.appendChild(grid);
    section.appendChild(container);
    
    // Insert after hero
    const hero = document.getElementById('place-hero');
    if (hero && hero.nextSibling) {
        contentArea.insertBefore(section, hero.nextSibling);
    } else {
        contentArea.appendChild(section);
    }
}

/* ==========================================================================
   LaukaaInfo V4 – Paikan näkökulmat / teemat (2-suuntainen silmukka)
   ========================================================================== */
async function loadThemesForPlace(placeData) {
    if (!placeData || !window.aiSb) return;
    const container = document.getElementById('place-themes-v4-list');
    const section = document.getElementById('place-themes-v4-section');
    if (!container || !section) return;

    const safeHtml = (str) => String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    try {
        const placeId = placeData.place_id;

        // 1. Hae place_tags liitokset Supabasesta
        let { data: tagRows, error } = await window.aiSb
            .from('place_tags')
            .select('tag_id, tags(tag_id, name)')
            .eq('place_id', placeId);

        let tags = [];
        if (!error && tagRows && tagRows.length > 0) {
            tags = tagRows.map(r => ({
                tag_id: r.tags?.tag_id || r.tag_id,
                name: r.tags?.name || r.tag_id
            }));
        } else {
            // Fallback: entity_tags
            const { data: entityTagRows } = await window.aiSb
                .from('entity_tags')
                .select('tag_id, tags(tag_id, name)')
                .eq('entity_id', placeId)
                .eq('entity_type', 'place');
            if (entityTagRows) {
                tags = entityTagRows.map(r => ({
                    tag_id: r.tags?.tag_id || r.tag_id,
                    name: r.tags?.name || r.tag_id
                }));
            }
        }

        if (tags.length === 0) {
            section.style.display = 'none';
            return;
        }

        const colors = ['#059669', '#0284c7', '#d97706', '#7c3aed', '#db2777', '#0891b2'];
        container.innerHTML = tags.map((t, idx) => {
            const color = colors[idx % colors.length];
            const url = `teema.html?tag=${encodeURIComponent(t.tag_id)}&place_id=${encodeURIComponent(placeId)}`;
            const name = t.name || t.tag_id;
            return `
                <a href="${url}" style="display:inline-flex;align-items:center;gap:0.4rem;padding:0.55rem 1.1rem;background:${color}12;color:${color};border:1.5px solid ${color}35;border-radius:50px;font-size:0.92rem;font-weight:700;text-decoration:none;transition:all 0.2s;"
                   onmouseover="this.style.background='${color}25';this.style.transform='translateY(-2px)';"
                   onmouseout="this.style.background='${color}12';this.style.transform='none';">
                    🌲 ${safeHtml(name)}
                </a>
            `;
        }).join('');

        section.style.display = 'block';
    } catch (e) {
        console.warn('Virhe paikan teemojen haussa:', e);
    }
}

// ── KSE-tapahtumat paikkakohtaisesti ──────────────────────────────────────────
/**
 * Hakee Keski-Suomi Events REST API:sta tapahtumat ja näyttää ne paikkasivulla.
 * Max 2 tapahtumaa näkyvillä suoraan, loput haitarin alla.
 * Suodatus:
 *  - Koordinaattietäisyys max 500m (jos molemmilla on koordinaatit, yli 500m hylätään AINA).
 *  - Nimimatching sallittu vain jos koordinaatit puuttuvat, ja vaatii tarkan nimen (ei geneerisiä kuntanimiä).
 *  - Aikakoodi muotoillaan selkeäksi suomenkieliseksi päiväksi ja kellonajaksi (esim. ke 2.12. klo 16:00–18:00).
 *  - Jos paikan lähellä on tapahtumia ja paikalle on myös kohdekortti, kohdekortti yhdistetään listaan
 *    erikoistyylisenä kohdenostona ja piilotetaan vanhasta listasta tuplamuotoilun estämiseksi.
 */
async function loadKseEventsForPlace(place, otherRelatedItems = []) {
    const KSE_URL = 'https://keskisuomievents.fi/api/v1/event/?text=laukaa&start=today&sort=start_time&include=location&page_size=100';
    const MAX_DISTANCE_M = 500; // Maksimi säde paikkasivulle

    function haversineM(lat1, lon1, lat2, lon2) {
        const R = 6371000;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    // Selkeä suomenkielinen aikaformaatti: "ke 2.12. klo 16:00" tai "ke 2.12. klo 16:00–18:00"
    function formatKseTimeFi(startIso, endIso) {
        if (!startIso) return '';
        try {
            const startDate = new Date(startIso);
            if (isNaN(startDate.getTime())) return '';
            const days = ['su', 'ma', 'ti', 'ke', 'to', 'pe', 'la'];
            const day = days[startDate.getDay()];
            const d = startDate.getDate();
            const m = startDate.getMonth() + 1;
            const sh = String(startDate.getHours()).padStart(2, '0');
            const smin = String(startDate.getMinutes()).padStart(2, '0');
            let label = `${day} ${d}.${m}. klo ${sh}:${smin}`;
            if (endIso) {
                const endDate = new Date(endIso);
                if (!isNaN(endDate.getTime())) {
                    const eh = String(endDate.getHours()).padStart(2, '0');
                    const emin = String(endDate.getMinutes()).padStart(2, '0');
                    if (startDate.toDateString() === endDate.toDateString()) {
                        label = `${day} ${d}.${m}. klo ${sh}:${smin}–${eh}:${emin}`;
                    }
                }
            }
            return label;
        } catch (_) {
            return '';
        }
    }

    try {
        const res = await fetch(KSE_URL, { headers: { 'Accept': 'application/json' } });
        if (!res.ok) return;
        const json = await res.json();
        const data = json.data || [];

        // Siivotaan paikan nimestä kuntasanat ("laukaa", "laukaan") ja välimerkit
        const rawPlaceName = (place.name || place.canonical_name || '').trim();
        const cleanPlaceName = rawPlaceName.toLowerCase()
            .replace(/\b(laukaan?|kirkonkylä|kunta|alue)\b/gi, '')
            .replace(/[^a-z\u00e4\u00f6\u00e50-9\s]/gi, ' ')
            .trim();

        const hasPlaceCoords = (place.lat != null && place.lon != null && !isNaN(place.lat) && !isNaN(place.lon));
        const matched = [];

        for (const item of data) {
            if (item.super_event_type === 'recurring') continue;
            const location = item.location;
            if (!location) continue;

            const locNameRaw = (typeof location.name === 'object'
                ? (location.name.fi || '') : (location.name || '')).trim();
            const locNameLc = locNameRaw.toLowerCase();

            const streetRaw = (typeof location.street_address === 'object'
                ? (location.street_address.fi || '') : (location.street_address || '')).trim().toLowerCase();

            const coords = location.position && location.position.coordinates;
            const evLon = (coords && coords[0] != null && !isNaN(coords[0])) ? coords[0] : null;
            const evLat = (coords && coords[1] != null && !isNaN(coords[1])) ? coords[1] : null;
            const hasEventCoords = (evLat != null && evLon != null);

            let isMatch = false;

            if (hasPlaceCoords && hasEventCoords) {
                // 1. Koordinaattivertailu: tapahtuman TÄYTYY olla alle 500m säteellä
                const distM = haversineM(place.lat, place.lon, evLat, evLon);
                if (distM <= MAX_DISTANCE_M) {
                    isMatch = true;
                } else {
                    // Jos etäisyys on yli 500m, hylätään AINA (ei sallita nimiosumaa 5 km päästä!)
                    continue;
                }
            } else if (!hasEventCoords || !hasPlaceCoords) {
                // 2. Vain jos koordinaatteja EI ole käytettävissä, käytetään tarkkaa nimivertailua
                if (cleanPlaceName.length >= 4) {
                    const fullLocText = `${locNameLc} ${streetRaw}`;
                    if (fullLocText.includes(cleanPlaceName)) {
                        isMatch = true;
                    }
                }
            }

            if (!isMatch) continue;

            // Otsikko
            const title = (typeof item.name === 'object'
                ? (item.name.fi || '') : (item.name || '')).trim();
            if (!title) continue;

            // Selkeä suomenkielinen aika (ei koodina!)
            const timeLabel = formatKseTimeFi(item.start_time, item.end_time);

            const rawId = item.id || item['@id'] || '';
            const cleanId = rawId.split('/').filter(Boolean).pop()?.split(':').pop() || '';
            const url = cleanId ? `https://keskisuomievents.fi/home/event/${cleanId}` : 'https://keskisuomievents.fi/home';

            matched.push({ isKohdekortti: false, title, timeLabel, locName: locNameRaw, url, startTime: item.start_time || '' });
        }

        // Tarkistetaan paikan omat kohdekortit (kohteet.json & tarjoukset.json)
        const kohdekorttiItems = (otherRelatedItems || []).filter(item => {
            const isCompany = String(item.id).startsWith('yritys_') || String(item.id).startsWith('company-') || item.type === 'business' || item.type === 'COMPANY' || item.type === 'association' || item.type === 'actor' || item.nimi;
            return !isCompany && (item.type === 'event' || item.type === 'offer' || item.type === 'target' || !item.nimi);
        });

        // Jos tapahtumia EI ole paikan lähellä:
        // Pidetään kohdekortti ennallaan omalla näyttävällä esitystavallaan (#other-relations-list).
        if (matched.length === 0) {
            return;
        }

        // Jos tapahtumia LÖYTYY:
        // Yhdistetään kohdekortit listaan korostettuina ilmoituksina ja piilotetaan #other-relations-list tuplien estämiseksi.
        const kohdeEntries = kohdekorttiItems.map(k => {
            let img = k.image || (k.images && k.images[0]) || null;
            if (img && typeof normalizeMediaUrl === 'function') img = normalizeMediaUrl(img);
            let timeText = '';
            if (k.event?.startDate) timeText = formatKseTimeFi(k.event.startDate, k.event.endDate);
            else if (k.offer?.validUntil) timeText = `Voimassa ${new Date(k.offer.validUntil).toLocaleDateString('fi-FI')} asti`;

            const url = k.offer ? `kohdekortti.html?offer=${encodeURIComponent(k.id)}` : `kohdekortti.html?id=${encodeURIComponent(k.id)}`;
            return {
                isKohdekortti: true,
                title: k.name || k.title || k.id,
                timeLabel: timeText,
                locName: place.name || '',
                url: url,
                image: img,
                description: k.description || '',
                startTime: k.event?.startDate || k.offer?.validUntil || ''
            };
        });

        if (kohdekorttiItems.length > 0) {
            const otherRelContainer = document.getElementById('other-relations-list');
            if (otherRelContainer) otherRelContainer.style.display = 'none';
        }

        // Yhdistetään ja järjestetään aikajärjestykseen
        const allEvents = [...kohdeEntries, ...matched];
        allEvents.sort((a, b) => {
            const ta = a.startTime ? new Date(a.startTime).getTime() : 0;
            const tb = b.startTime ? new Date(b.startTime).getTime() : 0;
            if (ta && tb) return ta - tb;
            if (ta) return -1;
            if (tb) return 1;
            return 0;
        });

        let container = document.getElementById('place-kse-events');
        if (!container) {
            const actSec = document.getElementById('activities-section') || document.getElementById('services-main-section');
            if (actSec) {
                const wrapper = document.createElement('section');
                wrapper.id = 'place-kse-events';
                wrapper.className = 'content-block';
                actSec.insertAdjacentElement('afterend', wrapper);
                container = wrapper;
            } else {
                const target = document.getElementById('encounters-section') || document.getElementById('place-content');
                if (!target) return;
                const wrapper = document.createElement('section');
                wrapper.id = 'place-kse-events';
                wrapper.className = 'content-block';
                target.insertAdjacentElement('beforebegin', wrapper);
                container = wrapper;
            }
        }
        container.style.display = 'block';

        const SHOW_INITIALLY = 2;
        const hiddenCount = allEvents.length - SHOW_INITIALLY;
        let expanded = false;

        function buildHtml() {
            const visible = expanded ? allEvents : allEvents.slice(0, SHOW_INITIALLY);
            const rows = visible.map(ev => {
                if (ev.isKohdekortti) {
                    // Korostettu kohdekortti-ilmoitus kuvan kanssa
                    return `
                    <a href="${ev.url}"
                       style="display:flex;align-items:center;gap:0.75rem;padding:0.75rem;margin:0.4rem 0;text-decoration:none;color:#1e293b;background:#fdf4ff;border:1px solid #f0abfc;border-radius:10px;transition:background 0.15s;"
                       onmouseover="this.style.background='#fae8ff'" onmouseout="this.style.background='#fdf4ff'">
                        ${ev.image ? `<img src="${ev.image}" alt="" style="width:48px;height:48px;border-radius:8px;object-fit:cover;flex-shrink:0;">` : `<span style="font-size:1.5rem;flex-shrink:0;">⭐</span>`}
                        <span style="flex:1;min-width:0;">
                            <span style="display:inline-block;font-size:0.68rem;font-weight:700;color:#9333ea;background:#f3e8ff;padding:0.12rem 0.4rem;border-radius:4px;margin-bottom:0.15rem;letter-spacing:0.04em;">KOHDENOSTO</span>
                            <span style="display:block;font-weight:700;font-size:0.95rem;color:#1e293b;line-height:1.25;">${ev.title}</span>
                            ${ev.timeLabel ? `<span style="display:block;font-size:0.8rem;color:#7c3aed;margin-top:0.15rem;font-weight:600;">${ev.timeLabel}</span>` : ''}
                        </span>
                        <span style="font-size:0.85rem;color:#9333ea;font-weight:700;flex-shrink:0;align-self:center;">Lue lisää LaukaaInfo.fi ↗</span>
                    </a>`;
                }

                // Tavallinen KSE-tapahtumarivi
                return `
                <a href="${ev.url}" target="_blank" rel="noopener noreferrer"
                   style="display:flex;align-items:flex-start;gap:0.75rem;padding:0.65rem 0;text-decoration:none;color:#1e293b;border-bottom:1px solid #f1f5f9;">
                    <span style="font-size:1.3rem;line-height:1;flex-shrink:0;">🎟️</span>
                    <span style="flex:1;min-width:0;">
                        <span style="display:block;font-weight:600;font-size:0.95rem;">${ev.title}</span>
                        ${ev.timeLabel ? `<span style="display:block;font-size:0.8rem;color:#0284c7;margin-top:0.1rem;font-weight:600;">${ev.timeLabel}</span>` : ''}
                        ${ev.locName ? `<span style="display:block;font-size:0.78rem;color:#94a3b8;">📍 ${ev.locName}</span>` : ''}
                    </span>
                    <span style="font-size:0.9rem;color:#94a3b8;flex-shrink:0;align-self:center;">↗</span>
                </a>`;
            }).join('');

            const toggleBtn = hiddenCount > 0 ? `
                <button id="kse-events-toggle"
                    style="display:flex;align-items:center;gap:0.4rem;background:none;border:none;cursor:pointer;padding:0.5rem 0;font-size:0.85rem;color:#0284c7;font-weight:600;">
                    ${expanded ? '▲ Näytä vähemmän' : '▼ Näytä lisää tapahtumia (+' + hiddenCount + ')'}
                </button>` : '';

            // Jos tapahtumia paikassa <= 5, tarjotaan linkki yleiselle tapahtumasivulle
            const allEventsLink = allEvents.length <= 5 ? `
                <div style="margin-top:0.5rem;padding-top:0.5rem;">
                    <a href="https://keskisuomievents.fi/home" target="_blank" rel="noopener noreferrer"
                       style="display:inline-flex;align-items:center;gap:0.35rem;font-size:0.85rem;font-weight:600;color:#0284c7;text-decoration:none;">
                        Kaikki Laukaan tapahtumat <span style="font-size:0.9rem;">&rarr;</span>
                    </a>
                </div>` : '';

            return `
                <h2 style="display:flex;align-items:center;gap:0.5rem;margin:0 0 0.8rem 0;font-family:'Manrope',sans-serif;font-size:1.25rem;font-weight:700;color:var(--text-main);">
                    <span class="iconify" data-icon="material-symbols:event-outline" style="color:#0284c7;"></span>
                    Tapahtumat lähellä
                </h2>
                <div id="kse-events-list">${rows}</div>
                ${toggleBtn}
                ${allEventsLink}`;
        }

        container.innerHTML = buildHtml();
        container.addEventListener('click', e => {
            if (e.target.closest('#kse-events-toggle')) {
                expanded = !expanded;
                container.innerHTML = buildHtml();
            }
        });

    } catch (e) {
        console.warn('[KseEvents] error:', e);
    }
}

// ── Paikan havainnot (LostReFound / Supabase observations) ────────────────────
async function loadPlaceObservations(placeInput) {
    const section = document.getElementById('timeline-section');
    const list = document.getElementById('timeline-list');
    if (!section || !list || !window.aiSb) return;

    try {
        let placeIds = [];
        if (typeof placeInput === 'object' && placeInput !== null) {
            if (Array.isArray(placeInput)) {
                placeIds = placeInput;
            } else {
                // Havainnot kohdistuvat VAIN tähän nimenomaiseen paikkaan
                // (jos kohdistettu Haarlan rantaan, näkyy vain siellä; jos Lievestuoreelle, ei kohdistu alihierarkiaan)
                if (placeInput.id) placeIds.push(placeInput.id);
                if (placeInput.place_id) placeIds.push(placeInput.place_id);
            }
        } else if (placeInput) {
            placeIds.push(placeInput);
        }
        placeIds = [...new Set(placeIds.filter(Boolean))];
        if (placeIds.length === 0) return;

        const { data: obs, error } = await window.aiSb
            .from('observations')
            .select('id, title, description, photo_url, external_url, external_source, created_at, category')
            .in('place_id', placeIds)
            .eq('status', 'approved')
            .order('created_at', { ascending: false })
            .limit(10);

        if (error || !obs || obs.length === 0) {
            section.style.display = 'block';
            const badge = document.getElementById('timeline-count-badge');
            if (badge) badge.style.display = 'none';
            list.innerHTML = `
                <div style="background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 1.5rem; text-align: center; margin-top: 0.5rem;">
                    <span class="iconify" data-icon="material-symbols:add-location-alt-outline" style="font-size: 2.2rem; color: #0284c7; margin-bottom: 0.5rem; display: inline-block;"></span>
                    <p style="margin: 0; color: #334155; font-size: 0.95rem; font-weight: 600;">Tälle paikalle ei ole vielä ilmoitettu havaintoja.</p>
                    <p style="margin: 0.35rem 0 1rem; color: #64748b; font-size: 0.88rem;">Huomasitko jotain luonnossa tai reitillä? Lisää ensimmäinen havainto!</p>
                    <button class="btn btn-primary" onclick="openLostrefoundModal()" style="display: inline-flex; align-items: center; gap: 0.5rem; margin: 0 auto; padding: 0.65rem 1.25rem; font-size: 0.9rem; font-weight: 700; border-radius: 10px; background: #0284c7; color: #fff; border: none; cursor: pointer; box-shadow: 0 4px 12px rgba(2,132,199,0.25);">
                        <span class="iconify" data-icon="material-symbols:add-location-alt-outline"></span> Ilmoita havainto
                    </button>
                </div>
            `;
            return;
        }

        // Päivitetään haitarin lukumäärä-badge
        const badge = document.getElementById('timeline-count-badge');
        if (badge) {
            badge.textContent = `${obs.length} kpl`;
            badge.style.display = 'inline-block';
        }

        // Päivitetään myös pääsivun tilastolaskuri
        const statObs = document.getElementById('stat-observations');
        if (statObs) {
            const cur = parseInt(statObs.textContent, 10) || 0;
            const finalCount = Math.max(cur, obs.length);
            statObs.textContent = finalCount;
            const statObsLabel = document.getElementById('stat-observations-label');
            if (statObsLabel) {
                statObsLabel.textContent = finalCount === 1 ? 'havainto' : 'havaintoa';
            }
        }

        const safeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        list.innerHTML = obs.map(o => {
            const dateStr = o.created_at
                ? new Date(o.created_at).toLocaleDateString('fi-FI')
                : '';
            const photoHtml = o.photo_url
                ? `<div style="width:100%;border-radius:10px;margin-bottom:0.75rem;background:#f8fafc;overflow:hidden;display:flex;justify-content:center;align-items:center;">
                       <img src="${o.photo_url}" alt="${safeHtml(o.title)}" style="width:100%;height:auto;max-height:500px;object-fit:contain;border-radius:10px;display:block;margin:0 auto;" loading="lazy"
                           onerror="this.closest('div').style.display='none'">
                   </div>`
                : '';
            const srcBadge = o.external_source
                ? (o.external_source === 'facebook'
                    ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#dbeafe;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">📘 Facebook</span>`
                    : o.external_source === 'instagram'
                    ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#fce7f3;color:#be185d;border:1px solid #fbcfe8;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">📷 Instagram</span>`
                    : `<span style="display:inline-flex;align-items:center;gap:3px;background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">🔗 ${safeHtml(o.external_source)}</span>`)
                : '';
            const linkHtml = o.external_url
                ? `<a href="${o.external_url}" target="_blank" rel="noopener noreferrer"
                       style="display:inline-flex;align-items:center;gap:4px;font-size:0.83rem;color:#2563eb;font-weight:600;text-decoration:none;margin-top:0.4rem;"
                       onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">
                       🔗 Avaa linkki
                   </a>`
                : '';
            return `
                <div style="background:#fff;border-radius:12px;border:1px solid #e2e8f0;box-shadow:0 2px 8px rgba(0,0,0,0.05);padding:1.1rem 1.25rem;margin-bottom:0.75rem;border-left:3px solid #059669;cursor:pointer;"
                     onclick="openObservationModal('${o.id}', '${encodeURIComponent(o.title || 'Havainto')}', '${encodeURIComponent(o.description || '')}')">
                    ${photoHtml}
                    <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.4rem;">
                        ${srcBadge}
                        ${o.category ? `<span style="font-size:0.75rem;background:#f0fdf4;color:#16a34a;border:1px solid #bbf7d0;border-radius:50px;padding:2px 8px;font-weight:600;">${safeHtml(o.category)}</span>` : ''}
                        ${dateStr ? `<span style="font-size:0.75rem;color:#94a3b8;">${dateStr}</span>` : ''}
                    </div>
                    <div style="font-weight:700;color:#1e293b;font-size:1rem;margin-bottom:0.3rem;">${safeHtml(o.title)}</div>
                    ${o.description ? `<div style="font-size:0.88rem;color:#475569;line-height:1.5;">${safeHtml(o.description.substring(0, 220))}</div>` : ''}
                    ${linkHtml}
                </div>`;
        }).join('');

        section.style.display = 'block';

    } catch (e) {
        console.warn('loadPlaceObservations virhe:', e);
    }
}

/**
 * Hakee paikan seinäjulkaisut post_places- ja posts-tauluista.
 * Strategia sama kuin Android fetchPlaceWallPosts:
 *   1. post_places.place_id = UUID → hae post_id:t → hae posts
 *   2. posts.place_id = UUID (suora haku)
 *   3. Nimipohjaiset ilike-haut post_places:sta (vanhat julkaisut)
 *   4. Fallback: posts.place_id nimihaku
 * Näyttää osion vain jos julkaisuja löytyy.
 */
async function loadWallPostsForPlace(placeData) {
    let section = document.getElementById('wall-posts-section');
    let list = document.getElementById('wall-posts-list');
    
    // Alustetaan osio dynaamisesti tarvittaessa (esim. taajamasivut ilman valmista DOM-säiliötä)
    if (!section) {
        const placeContent = document.getElementById('place-content') || document.querySelector('.page-container .left-col') || document.body;
        if (placeContent) {
            section = document.createElement('section');
            section.id = 'wall-posts-section';
            section.className = 'place-section-wrap alt content-block';
            section.style.display = 'none';
            section.innerHTML = `
                <div class="place-section">
                    <h2 style="display:flex;align-items:center;gap:.5rem">
                        <span class="iconify" style="color:#7c3aed" data-icon="material-symbols:campaign-outline"></span>
                        Ajankohtaista täällä &amp; alueella
                    </h2>
                    <p style="color:var(--text-muted,#64748b);font-size:.95rem;margin-bottom:1rem">
                        Seinäjulkaisut ja ilmoitukset tähän paikkaan ja alueeseen liittyen.
                        <a href="seina.html" style="color:var(--color-forest,#0056b3);font-weight:600;text-decoration:none" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">→ Avaa koko seinä</a>
                    </p>
                    <div id="wall-posts-list" style="display:flex;flex-direction:column;gap:1rem"></div>
                </div>
            `;
            placeContent.appendChild(section);
            list = section.querySelector('#wall-posts-list');
        }
    }
    if (!section || !list) return;

    const aiSb = window.aiSb;
    if (!aiSb) return;

    const safeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    try {
        let posts = [];
        const seenIds = new Set();

        const addPost = (p, matchedPlaceId) => {
            if (!p || !p.id || seenIds.has(p.id)) return;
            
            // 1. Statussuodatus: luonnos (draft), piilotettu (hidden), poistettu, hylätty, arkistoitu
            const st = (p.status || '').toLowerCase().trim();
            if (st === 'draft' || st === 'hidden' || st === 'cleanup_pending' || st === 'deleted' || 
                st === 'rejected' || st === 'archived' || st === 'inactive' || st === 'pending') {
                return;
            }

            // 2. Näkyvyys: ainoastaan public tai approved sallitaan
            const vis = (p.visibility || '').toLowerCase().trim();
            if (vis && vis !== 'public' && vis !== 'approved') {
                return;
            }
            if (vis === 'draft' || vis === 'hidden' || vis === 'private' || vis === 'code_protected' || vis === 'archived') {
                return;
            }

            // 3. Boolean-liput
            if (p.is_published === false || p.is_active === false || p.is_hidden === true) {
                return;
            }

            // 4. Vanhentuminen
            const exp = p.expires_at || p.valid_until;
            if (exp && !isNaN(new Date(exp).getTime()) && new Date(exp) < new Date()) {
                return;
            }

            seenIds.add(p.id);
            posts.push({ ...p, _matched_place_id: matchedPlaceId || p.place_id || null });
        };

        // 1. Kerätään kelvolliset paikka- ja alipaikka-UUID:t
        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const placeNameByUuid = new Map();

        const primaryUuid = (placeData.id && UUID_REGEX.test(String(placeData.id).trim()))
            ? String(placeData.id).trim()
            : ((placeData.place_id && UUID_REGEX.test(String(placeData.place_id).trim())) ? String(placeData.place_id).trim() : null);

        if (primaryUuid) {
            placeNameByUuid.set(primaryUuid, placeData.name || placeData.canonical_name || null);
        }

        if (Array.isArray(placeData.subPlaces)) {
            placeData.subPlaces.forEach(sp => {
                const spUuid = (sp.id && UUID_REGEX.test(String(sp.id).trim()))
                    ? String(sp.id).trim()
                    : ((sp.place_id && UUID_REGEX.test(String(sp.place_id).trim())) ? String(sp.place_id).trim() : null);
                if (spUuid && !placeNameByUuid.has(spUuid)) {
                    placeNameByUuid.set(spUuid, sp.name || sp.canonical_name || null);
                }
            });
        }

        const validPlaceUuids = Array.from(placeNameByUuid.keys());

        // Jos kelvollista paikka-UUID:tä ei ole, älä suorita fallback-hakua
        if (validPlaceUuids.length === 0) {
            console.warn('[WallPosts] Kelvollista paikka-UUID-tunnistetta ei löytynyt, ohitetaan seinäjulkaisut.');
            section.style.display = 'none';
            return;
        }

        let rpcSuccess = false;
        const rpcItemMap = new Map(); // content_id -> { content_id, context_place_id }

        // 2. Ensisijainen haku: get_content_for_context RPC kaikille paikoille ja alipaikoille rinnakkain
        try {
            const rpcCalls = validPlaceUuids.map(pUuid =>
                aiSb.rpc('get_content_for_context', {
                    p_mode: 'PLACE',
                    p_place_id: pUuid,
                    p_types: ['post'],
                    p_limit: 30
                })
            );
            const rpcResponses = await Promise.all(rpcCalls);

            const anyError = rpcResponses.some(res => res.error);
            if (anyError) {
                const firstErr = rpcResponses.find(res => res.error)?.error;
                console.warn('[WallPosts] get_content_for_context RPC-virhe, aktivoidaan tekninen varalogiikka:', firstErr);
            } else {
                rpcSuccess = true;
                // Yhdistetään tulokset säilyttäen täsmällisin kontekstipaikka ja deduplikointi
                rpcResponses.forEach((res, idx) => {
                    const queryUuid = validPlaceUuids[idx];
                    (res.data || []).forEach(row => {
                        if (!rpcItemMap.has(row.content_id)) {
                            rpcItemMap.set(row.content_id, {
                                content_id: row.content_id,
                                context_place_id: row.context_place_id || queryUuid
                            });
                        }
                    });
                });

                // Haetaan täydelliset julkaisutiedot ja liitteet vain RPC:n palauttamille ID:ille
                const postIds = Array.from(rpcItemMap.keys());
                if (postIds.length > 0) {
                    try {
                        const { data: pData, error: pErr } = await aiSb
                            .from('posts')
                            .select('*, post_attachments(*), post_media(url, media_type)')
                            .in('id', postIds);

                        if (pErr) {
                            console.warn('[WallPosts] Virhe haettaessa julkaisujen täysiä tietoja:', pErr);
                        } else if (pData) {
                            pData.forEach(p => {
                                const rpcMeta = rpcItemMap.get(p.id);
                                addPost(p, rpcMeta?.context_place_id);
                            });
                        }
                    } catch (fetchExc) {
                        console.warn('[WallPosts] Poikkeus julkaisujen lisähaussa:', fetchExc);
                    }
                }
            }
        } catch (rpcExc) {
            console.warn('[WallPosts] get_content_for_context poikkeus, aktivoidaan tekninen varalogiikka:', rpcExc);
        }

        // 3. Suora haku post_places- ja posts-tauluista (varmistaa että kaikki paikkaan liitetyt julkaisut näkyvät)
        try {
            // A) post_places -relaatiohaku
            const { data: ppRows, error: ppErr } = await aiSb
                .from('post_places')
                .select('post_id, place_id')
                .in('place_id', validPlaceUuids)
                .limit(100);

            if (ppErr) console.debug('[WallPosts] post_places haku:', ppErr.message);

            let placePostIds = (ppRows || []).map(r => r.post_id).filter(Boolean);

            // B) Suora haku posts.place_id
            try {
                const { data: directRows } = await aiSb
                    .from('posts')
                    .select('id, place_id')
                    .in('place_id', validPlaceUuids)
                    .limit(100);
                if (directRows && directRows.length > 0) {
                    placePostIds.push(...directRows.map(r => r.id).filter(Boolean));
                }
            } catch (_) {}

            // C) Fallback content_contexts
            try {
                const { data: ccRows } = await aiSb
                    .from('content_contexts')
                    .select('post_id, place_id')
                    .not('post_id', 'is', null)
                    .in('place_id', validPlaceUuids)
                    .limit(100);
                if (ccRows && ccRows.length > 0) {
                    placePostIds.push(...ccRows.map(r => r.post_id).filter(Boolean));
                }
            } catch (_) {}

            const uniquePIds = [...new Set(placePostIds)];
            if (uniquePIds.length > 0) {
                const { data: pData } = await aiSb
                    .from('posts')
                    .select('*, post_attachments(*), post_media(url, media_type)')
                    .in('id', uniquePIds)
                    .or('visibility.eq.public,visibility.eq.PUBLIC,visibility.is.null')
                    .order('created_at', { ascending: false });

                (pData || []).forEach(p => {
                    const match = (ppRows || []).find(r => r.post_id === p.id);
                    addPost(p, match?.place_id || p.place_id);
                });
            }
        } catch (e) {
            console.debug('[WallPosts] Suoran haun poikkeus:', e?.message);
        }

        if (posts.length === 0) {
            section.style.display = 'none';
            return;
        }

        // Järjestä: kiinnitetyt ensin, sitten uusimmat
        posts.sort((a, b) => {
            const aPinned = a.is_pinned && a.pinned_until && new Date(a.pinned_until) > new Date();
            const bPinned = b.is_pinned && b.pinned_until && new Date(b.pinned_until) > new Date();
            if (aPinned && !bPinned) return -1;
            if (!aPinned && bPinned) return 1;
            return new Date(b.published_at || b.created_at) - new Date(a.published_at || a.created_at);
        });

        const typeEmoji = { announcement: '📢', news: '📰', event: '📅', offer: '🏷️', notice: '📣', article: '📖', story: '📖', video: '🎥', INFO: '📖', knowledge: '📖' };
        const typeFi   = { announcement: 'Ilmoitus', news: 'Uutinen', event: 'Tapahtuma', offer: 'Tarjous', notice: 'Ilmoitus', article: 'Tietokortti', story: 'Tarina', video: 'Video', INFO: 'Tietokortti', knowledge: 'Tietokortti' };
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

        const isKnowledgeCardPost = (p) =>
            p.type === 'INFO' || p.type === 'knowledge' || p.type === 'article' || Boolean(p.template_type);

        const renderWallPostCard = (p) => {
            const isPinned = p.is_pinned && p.pinned_until && new Date(p.pinned_until) > new Date();
            const postDate = (p.published_at || p.created_at) ? new Date(p.published_at || p.created_at) : null;
            const dateStr = postDate ? postDate.toLocaleDateString('fi-FI') : '';
            const isNew = postDate && postDate > sevenDaysAgo;
            const emoji = typeEmoji[p.type] || '📝';
            const typeLabel = typeFi[p.type] || p.type || '';
            // Android käyttää description-kenttää, livescreen content-kenttää
            const bodyText = (p.description || p.content || '').substring(0, 200);

            const orgName = p.publisher_name || p.org_name;
            const orgHtml = orgName
                ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#f8fafc;color:#334155;border:1px solid #cbd5e1;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">🏢 ${safeHtml(orgName)}</span>`
                : '';

            const rawPlace = p._matched_place_id || p.place_id || null;
            let displayPlace = rawPlace;
            if (displayPlace && displayPlace.length > 20 && displayPlace.includes('-')) {
                displayPlace = placeNameByUuid.get(displayPlace) || placeData.name || placeData.canonical_name || displayPlace;
            }
            const placeHtml = displayPlace
                ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">📍 ${safeHtml(displayPlace)}</span>`
                : '';

            const newBadgeHtml = isNew
                ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#dc2626;color:#fff;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:800;">🆕 Uusi</span>`
                : '';

            // Kuva: post_attachments (uusi), post_media (livescreen) tai image_url (Android)
            const attImg = p.post_attachments && p.post_attachments.find && p.post_attachments.find(a => a.type === 'image')?.url;
            const mediaImg = p.post_media && p.post_media.find && p.post_media.find(m => m.media_type === 'image')?.url;
            const imgUrl = attImg || mediaImg || p.image_url || null;

            const placeMuni = String(placeData?.municipality || '').trim().toLowerCase();
            const isExternalPlace = Boolean(placeMuni && placeMuni !== 'laukaa');

            let cardTargetUrl = '';
            let cardTargetText = '';
            if (isKnowledgeCardPost(p)) {
                const _tPlace = placeData?.canonical_name || placeData?.name || '';
                const _tTheme = p.tag_id || (Array.isArray(p.tags) ? p.tags[0] : p.tags) || '';
                cardTargetUrl = isExternalPlace
                    ? `https://gotolocal.net/tietokortti/${encodeURIComponent(p.id)}`
                    : `tietokortti.html?id=${encodeURIComponent(p.id)}&place=${encodeURIComponent(_tPlace)}&theme=${encodeURIComponent(_tTheme)}`;
                cardTargetText = '📖 Lue koko tietokortti →';
            } else if (p.type === 'event') {
                cardTargetUrl = isExternalPlace
                    ? `https://gotolocal.net/kohde/${encodeURIComponent(p.id)}`
                    : `kohdekortti.html?id=${encodeURIComponent(p.id)}`;
                cardTargetText = 'Avaa tapahtumakortti →';
            } else if (p.type === 'offer') {
                cardTargetUrl = isExternalPlace
                    ? `https://gotolocal.net/kohde/${encodeURIComponent(p.id)}`
                    : `kohdekortti.html?offer=${encodeURIComponent(p.id)}`;
                cardTargetText = 'Avaa tarjouskortti →';
            } else if (p.type === 'notice' || p.type === 'feed' || p.type === 'pikkuilmoitus' || p.type === 'video') {
                cardTargetUrl = `index.html?item=${encodeURIComponent(p.id)}&feed=open`;
                cardTargetText = 'Lue ilmoitus →';
            } else {
                cardTargetUrl = `seina.html?post=${encodeURIComponent(p.id)}`;
                cardTargetText = 'Lue julkaisu seinällä →';
            }

            const imgHtml = imgUrl ? `
                <div style="width:100%;border-radius:10px;margin-bottom:0.75rem;background:#f8fafc;overflow:hidden;display:flex;justify-content:center;align-items:center;">
                    ${cardTargetUrl ? `<a href="${cardTargetUrl}" style="display:block;width:100%;text-decoration:none;">` : ''}
                    <img src="${imgUrl}" alt="${safeHtml(p.title || '')}" style="width:100%;height:auto;max-height:560px;object-fit:contain;border-radius:10px;display:block;margin:0 auto;" loading="lazy"
                         onerror="this.closest('div').style.display='none'">
                    ${cardTargetUrl ? `</a>` : ''}
                </div>` : '';

            const pdf = p.post_attachments && p.post_attachments.find && p.post_attachments.find(a => a.type === 'pdf');
            const pdfHtml = pdf ? `
                <a href="${pdf.url}" target="_blank" rel="noopener noreferrer"
                   style="display:inline-flex;align-items:center;gap:4px;font-size:0.82rem;color:#7c3aed;font-weight:600;text-decoration:none;margin-top:0.5rem;padding:4px 10px;background:#f3f0ff;border-radius:6px;border:1px solid #ddd6fe;"
                   onmouseover="this.style.background='#ede9fe'" onmouseout="this.style.background='#f3f0ff'">
                    📄 ${pdf.file_name || 'Avaa PDF'}
                </a>` : '';

            const borderColor = isPinned ? '#f59e0b' : (isNew ? '#dc2626' : '#7c3aed');
            const bgColor = isPinned ? '#fffbeb' : (isNew ? '#fff5f5' : '#fff');

            const titleHtml = cardTargetUrl
                ? `<a href="${cardTargetUrl}" style="text-decoration:none;color:inherit;"><div style="font-weight:700;color:#1e293b;font-size:1.05rem;margin-bottom:0.3rem;" onmouseover="this.style.color='#7c3aed'" onmouseout="this.style.color='#1e293b'">${safeHtml(p.title || '')}</div></a>`
                : `<div style="font-weight:700;color:#1e293b;font-size:1.05rem;margin-bottom:0.3rem;">${safeHtml(p.title || '')}</div>`;

            const linkActionHtml = cardTargetUrl ? `
                <div style="margin-top:0.75rem;padding-top:0.5rem;border-top:1px dashed #e2e8f0;display:flex;justify-content:flex-end;">
                    <a href="${cardTargetUrl}" style="display:inline-flex;align-items:center;gap:4px;font-size:0.82rem;color:#7c3aed;font-weight:700;text-decoration:none;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">
                        ${cardTargetText}
                    </a>
                </div>` : '';

            return `
                <div style="background:${bgColor};border-radius:14px;border:1px solid #e2e8f0;box-shadow:0 2px 8px rgba(0,0,0,0.05);padding:1.1rem 1.25rem;border-left:3px solid ${borderColor};">
                    ${imgHtml}
                    <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.4rem;">
                        <span style="display:inline-flex;align-items:center;gap:3px;background:#f3f0ff;color:#7c3aed;border:1px solid #ddd6fe;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">${emoji} ${typeLabel}</span>
                        ${orgHtml}
                        ${newBadgeHtml}
                        ${isPinned ? '<span style="display:inline-flex;align-items:center;gap:3px;background:#fef3c7;color:#92400e;border:1px solid #fde68a;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">📌 Kiinnitetty</span>' : ''}
                        ${placeHtml}
                        ${dateStr ? `<span style="font-size:0.75rem;color:#94a3b8;">${dateStr}</span>` : ''}
                    </div>
                    ${titleHtml}
                    ${bodyText ? `<div style="font-size:0.88rem;color:#475569;line-height:1.5;">${safeHtml(bodyText)}${(p.description || p.content || '').length > 200 ? '...' : ''}</div>` : ''}
                    ${pdfHtml}
                    ${linkActionHtml}
                </div>`;
        };

        // Oletuksena näytetään enintään 2 uusinta tietokorttia (+ mahdolliset muut julkaisut, max 10);
        // vanhemmat tietokortit kootaan avattavaan haitariin.
        const visiblePosts = [];
        const accordionKnowledgePosts = [];
        let knowledgeShown = 0;

        for (const p of posts) {
            if (isKnowledgeCardPost(p)) {
                if (knowledgeShown < 2) {
                    visiblePosts.push(p);
                    knowledgeShown++;
                } else if (accordionKnowledgePosts.length < 20) {
                    accordionKnowledgePosts.push(p);
                }
            } else if (visiblePosts.length < 10) {
                visiblePosts.push(p);
            }
        }

        const accordionHtml = accordionKnowledgePosts.length > 0 ? `
            <details style="margin-top:0.25rem;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:0.75rem 1rem;">
                <summary style="cursor:pointer;font-weight:700;font-size:0.9rem;color:#5b21b6;list-style:none;display:flex;align-items:center;justify-content:space-between;user-select:none;">
                    <span>📖 Näytä muut tietokortit (${accordionKnowledgePosts.length} kpl)</span>
                    <span style="font-size:0.8rem;color:#7c3aed;">Avaa / sulje ▾</span>
                </summary>
                <div style="display:flex;flex-direction:column;gap:1rem;margin-top:0.9rem;">
                    ${accordionKnowledgePosts.map(renderWallPostCard).join('')}
                </div>
            </details>` : '';

        list.innerHTML = visiblePosts.map(renderWallPostCard).join('') + accordionHtml;

        section.style.display = 'block';

    } catch (e) {
        console.warn('[loadWallPostsForPlace] virhe:', e);
        section.style.display = 'none';
    }
}
