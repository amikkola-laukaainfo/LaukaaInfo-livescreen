// teema.js
// Kokoaa yhteen paikat, yritykset ja tapahtumat tietyn tägin (teeman) perusteella
// Käyttää theme_taxonomy.json-hierarkiaa synonyymien laajentamiseen

// ── AI Supabase (entity_tags-hakuja varten) ──────────────────────────────────
const AI_SB_URL = 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
const AI_SB_KEY = 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
let aiSbClient = null;
if (typeof supabase !== 'undefined') {
    window.aiSb = window.aiSb || supabase.createClient(AI_SB_URL, AI_SB_KEY);
    aiSbClient = window.aiSb;
}

// ── Mixonet Supabase (projektien hakua varten) ────────────────────────────────
const MIXONET_SB_URL = 'https://btwerbixrydfalqrpnmg.supabase.co';
const MIXONET_SB_KEY = 'sb_publishable_8kDfiOTrAwvdb8ziM9XNMQ_CWc-vfat';
let mixonetClient = null;
if (typeof supabase !== 'undefined') {
    window.mixonetSb = window.mixonetSb || supabase.createClient(MIXONET_SB_URL, MIXONET_SB_KEY, {
        auth: {
            persistSession: false,
            storageKey: 'mixonet-public-anon-key'
        }
    });
    mixonetClient = window.mixonetSb;
}

// ── Lataa Mixonet-teeman konteksti ja nostot ───────────────────────────────
async function loadMixonetThemeContext(searchTag) {
    if (!mixonetClient) return;
    try {
        const tagLower = searchTag.toLowerCase();
        
        // 1. Hae teema Mixonetista (slug tai title täsmää)
        const { data: themes, error: themeErr } = await mixonetClient
            .from('opportunities')
            .select('*')
            .eq('type', 'THEME')
            .eq('status', 'published');

        if (!themeErr && themes && themes.length > 0) {
            // Etsi sopiva teema
            const theme = themes.find(t => 
                t.id === searchTag ||
                (t.slug && t.slug.toLowerCase() === tagLower) || 
                (t.title && t.title.toLowerCase() === tagLower) ||
                (t.tags && t.tags.toLowerCase().includes(tagLower))
            );

            if (theme) {
                // Päivitä sivun pääotsikko teeman nimellä (korvaa UUID:n)
                const titleEl = document.getElementById('theme-name');
                if (titleEl && theme.title) {
                    titleEl.textContent = theme.title;
                }

                // Päivitä teeman ingressi jos se on määritelty
                if (theme.description) {
                    const descEl = document.getElementById('theme-description');
                    if (descEl) {
                        descEl.textContent = theme.description;
                        descEl.style.display = 'block';
                    } else {
                        // Luo ingressi-elementti otsikon alle
                        const hero = document.querySelector('.hero-content');
                        if (hero) {
                            const p = document.createElement('p');
                            p.id = 'theme-description';
                            p.style.fontSize = '1.1rem';
                            p.style.color = 'var(--text-muted)';
                            p.style.marginTop = '1rem';
                            p.style.maxWidth = '600px';
                            p.textContent = theme.description;
                            hero.appendChild(p);
                        }
                    }
                }

                // Hae teeman relaatiot
                const { data: relations } = await mixonetClient
                    .from('entity_relations')
                    .select('*')
                    .eq('target_type', 'THEME')
                    .eq('target_id', theme.id);

                if (relations && relations.length > 0) {
                    const oppIds = relations
                        .filter(r => r.source_type === 'OPPORTUNITY' || r.source_type === 'PROJECT' || r.source_type === 'IDEA' || r.source_type === 'NEED')
                        .map(r => r.source_id);

                    if (oppIds.length > 0) {
                        // Hae eri tyyppiset asiat erikseen
                        const [projRes, ideaRes, oppRes] = await Promise.all([
                            mixonetClient.from('projects').select('id, title, description, public_settings, is_published, visibility').in('id', oppIds),
                            mixonetClient.from('ideas').select('id, title, description').in('id', oppIds),
                            mixonetClient.from('opportunities').select('id, title, description, type').in('id', oppIds)
                        ]);
                        
                        let opps = [];
                        let featuredNeedsIds = [];
                        let featuredIdeasIds = [];
                        let featuredCompanyIds = [];

                        if (projRes.data) {
                            projRes.data.forEach(p => {
                                const settings = p.public_settings || {};
                                if (p.is_published !== false && p.visibility === 'PUBLIC') {
                                    opps.push({ ...p, type: 'PROJECT', is_project_featured: true });
                                    if (settings.featured_need_id) featuredNeedsIds.push(settings.featured_need_id);
                                    if (settings.featured_idea_id) featuredIdeasIds.push(settings.featured_idea_id);
                                    if (settings.featured_company_id) featuredCompanyIds.push(settings.featured_company_id);
                                }
                            });
                        }

                        if (ideaRes.data) opps.push(...ideaRes.data.map(i => ({ ...i, type: 'IDEA' })));
                        if (oppRes.data) opps.push(...oppRes.data.map(o => ({ ...o, type: o.type })));

                        // Hae lisäksi projektin nostamat asiat, jos ne eivät jo ole listalla
                        const missingNeeds = featuredNeedsIds.filter(id => !opps.some(o => o.id === id));
                        const missingIdeas = featuredIdeasIds.filter(id => !opps.some(o => o.id === id));
                        const missingCompanies = featuredCompanyIds.filter(id => !opps.some(o => o.id === id));

                        if (missingNeeds.length > 0) {
                            const { data } = await mixonetClient.from('opportunities').select('id, title, description, type').in('id', missingNeeds);
                            if (data) opps.push(...data.map(o => ({ ...o, type: o.type })));
                        }
                        if (missingIdeas.length > 0) {
                            const { data } = await mixonetClient.from('ideas').select('id, title, description').in('id', missingIdeas);
                            if (data) opps.push(...data.map(i => ({ ...i, type: 'IDEA' })));
                        }
                        if (missingCompanies.length > 0) {
                            // Hae oikeat yritysnimet
                            const { data } = await mixonetClient.from('companies').select('id, external_id, name').or(`id.in.(${missingCompanies.join(',')}),external_id.in.(${missingCompanies.map(c => `"${c}"`).join(',')})`);
                            if (data) {
                                data.forEach(c => {
                                    opps.push({ id: c.id || c.external_id, title: c.name, type: 'COMPANY' });
                                });
                            }
                        }

                        if (opps.length > 0) {
                            const projSection = document.getElementById('mixonet-projects-section');
                            const projList = document.getElementById('mixonet-projects-list');
                            const ideasSection = document.getElementById('mixonet-ideas-section');
                            const ideasList = document.getElementById('mixonet-ideas-list');

                            const projects = opps.filter(o => o.type === 'PROJECT');
                            const ideas = opps.filter(o => o.type === 'IDEA');
                            const others = opps.filter(o => o.type !== 'PROJECT' && o.type !== 'IDEA');

                            // Renderöi projektit
                            if (projSection && projList) {
                                if (projects.length > 0) {
                                    projList.innerHTML = projects.map(p => {
                                        const desc = (p.description || '').substring(0, 120);
                                        return `
                                            <a href="projekti.html?id=${encodeURIComponent(p.id)}" class="list-item-card" style="border-left: 4px solid #6366f1;">
                                                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
                                                    <div style="font-size:0.8rem;font-weight:700;color:#6366f1;text-transform:uppercase;letter-spacing:0.5px;">
                                                        🚀 Projekti · Mixonet
                                                    </div>
                                                </div>
                                                <h3 style="margin:0 0 0.4rem 0;font-family:'Manrope',sans-serif;font-size:1.1rem;color:var(--text-main);">${p.title}</h3>
                                                ${desc ? `<p style="margin:0;font-size:0.9rem;color:var(--text-muted);">${desc}${desc.length >= 120 ? '...' : ''}</p>` : ''}
                                                <div style="margin-top:0.75rem;">
                                                    <span style="display:inline-block;padding:0.3rem 0.8rem;background:#6366f1;color:white;border-radius:50px;font-size:0.8rem;font-weight:700;">Tutustu projektiin →</span>
                                                </div>
                                            </a>
                                        `;
                                    }).join('');
                                    projSection.style.display = 'block';
                                } else {
                                    projSection.style.display = 'none';
                                }
                            }

                            // Renderöi ideat
                            if (ideasSection && ideasList) {
                                if (ideas.length > 0) {
                                    ideasList.innerHTML = ideas.map(i => {
                                        const desc = (i.summary || i.description || '').substring(0, 140);
                                        return `
                                            <a href="https://play.google.com/store/apps/details?id=com.mediazoo.mixonet&hl=fi"
                                               onclick="openMixonetIdea('${i.id}'); return false;"
                                               class="list-item-card"
                                               style="border-left: 4px solid #f59e0b; text-decoration: none; display: block; cursor: pointer;">
                                                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
                                                    <div style="font-size:0.8rem;font-weight:700;color:#d97706;text-transform:uppercase;letter-spacing:0.5px;">
                                                        💡 Idea · Mixonet-verkosto
                                                    </div>
                                                    <span style="font-size:0.75rem; background:#fef3c7; color:#b45309; padding:0.15rem 0.55rem; border-radius:50px; font-weight:600;">Ehdotus</span>
                                                </div>
                                                <h3 style="margin:0 0 0.4rem 0;font-family:'Manrope',sans-serif;font-size:1.1rem;color:var(--text-main);">${i.title}</h3>
                                                ${desc ? `<p style="margin:0;font-size:0.9rem;color:var(--text-muted);">${desc}${desc.length >= 140 ? '...' : ''}</p>` : ''}
                                                <div style="margin-top:0.75rem;">
                                                    <span style="display:inline-flex; align-items:center; gap:0.3rem; padding:0.3rem 0.8rem; background:#fef3c7; color:#92400e; border-radius:50px; font-size:0.8rem; font-weight:700;">
                                                        💡 Tutustu ideaan Mixonetissa →
                                                    </span>
                                                </div>
                                            </a>
                                        `;
                                    }).join('');
                                    ideasSection.style.display = 'block';
                                } else {
                                    ideasSection.style.display = 'none';
                                }
                            }
                        }
                    }
                }
                return; // Jos teema löytyi, emme tee fallback-hakua
            }
        }
    } catch (e) {
        console.warn('Mixonet-teeman haku epäonnistui:', e);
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
    
    // Fallback: vanha logiikka, jos teemaa ei löytynyt
    try {
        // Haetaan projektit projects-taulusta tai rpc-funktiolla jos paikka valittu
        let projects;
        let error;
        
        if (typeof placeId !== 'undefined' && placeId) {
            const res = await mixonetClient
                .rpc('get_projects_by_place', { target_place_id: placeId });
            projects = res.data;
            error = res.error;
        } else {
            const res = await mixonetClient
                .from('projects')
                .select('id, title, description, status, created_at, visibility, is_published')
                .eq('is_published', true);
            projects = res.data;
            error = res.error;
            
            if (projects) {
                projects = projects.filter(p => p.visibility === 'PUBLIC');
            }
        }

        if (error || !projects || projects.length === 0) return;

        const tagLower = searchTag.toLowerCase();
        const matched = projects.filter(p => {
            const desc = (p.description || '').toLowerCase();
            const title = (p.title || '').toLowerCase();
            return desc.includes(tagLower) || title.includes(tagLower);
        });

        if (matched.length === 0) return;

        const section = document.getElementById('mixonet-projects-section');
        const list = document.getElementById('mixonet-projects-list');
        if (!section || !list) return;

        section.style.display = 'block';
        list.innerHTML = matched.map(p => {
            const desc = (p.description || '').substring(0, 120);
            return `
                <a href="projekti.html?id=${encodeURIComponent(p.id)}" class="list-item-card" style="border-left: 3px solid #6366f1;">
                    <div style="font-size:0.8rem;font-weight:700;color:#6366f1;text-transform:uppercase;margin-bottom:0.35rem;letter-spacing:0.5px;">
                        🚀 Mixonet-projekti
                    </div>
                    <h3 style="margin:0 0 0.4rem 0;font-family:Outfit,sans-serif;font-size:1.1rem;color:var(--text-main);">${p.title}</h3>
                    ${desc ? `<p style="margin:0;font-size:0.9rem;color:var(--text-muted);">${desc}${desc.length >= 120 ? '...' : ''}</p>` : ''}
                    <div style="margin-top:0.75rem;">
                        <span style="display:inline-block;padding:0.3rem 0.8rem;background:#6366f1;color:white;border-radius:50px;font-size:0.8rem;font-weight:700;">Tutustu →</span>
                    </div>
                </a>
            `;
        }).join('');
    } catch (e) {
        console.warn('Mixonet-projektien fallback-haku epäonnistui:', e);
    }
}

// ── Apufunktio: Kerää kaikki teemaan liittyvät hakutermit taksonomiasta ──────
async function fetchRepresentativeImages(places, aiSbClient) {
    if (!places || places.length === 0 || !aiSbClient) return {};
    const placeIds = places.map(p => p.id || p.place_id).filter(id => id);
    if (placeIds.length === 0) return {};
    try {
        const { data: imagesData } = await aiSbClient
            .from('place_images')
            .select('place_id, storage_path, alt_text, caption')
            .in('place_id', placeIds)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false });
        
        const map = {};
        if (imagesData) {
            imagesData.forEach(img => {
                if (!map[img.place_id]) {
                    map[img.place_id] = img;
                }
            });
        }
        return map;
    } catch(e) {
        console.warn('Virhe kuvien haussa:', e);
        return {};
    }
}

function buildSearchTerms(taxonomy, tagParam) {
    const terms = new Set([tagParam.toLowerCase()]);

    const searchInGroups = (groups) => {
        if (!groups) return;
        for (const group of groups) {
            // Tarkista matchaako ryhmä tai sen alla oleva tagi
            const groupMatch = group.id === tagParam || group.label?.toLowerCase() === tagParam;
            
            if (group.tags) {
                for (const tag of group.tags) {
                    const tagMatch = tag.id === tagParam || tag.label?.toLowerCase() === tagParam;
                    if (tagMatch || groupMatch) {
                        terms.add(tag.id.toLowerCase());
                        terms.add(tag.label.toLowerCase());
                        (tag.synonyms || []).forEach(s => terms.add(s.toLowerCase()));
                    }
                }
            }
            if (group.groups) searchInGroups(group.groups);
        }
    };

    if (!taxonomy?.main_groups) return terms;

    for (const main of taxonomy.main_groups) {
        const mainMatch = main.id === tagParam || main.label?.toLowerCase() === tagParam;
        if (mainMatch) {
            // Pääteema osui: lisätään kaikki sen alla olevat tagit
            terms.add(main.label.toLowerCase());
            if (main.groups) {
                for (const group of main.groups) {
                    if (group.tags) {
                        for (const tag of group.tags) {
                            terms.add(tag.id.toLowerCase());
                            terms.add(tag.label.toLowerCase());
                            (tag.synonyms || []).forEach(s => terms.add(s.toLowerCase()));
                        }
                    }
                }
            }
        } else if (main.groups) {
            searchInGroups(main.groups);
        }
    }

    // Tarkista myös target_groups, seasons, features
    for (const item of [...(taxonomy.target_groups || []), ...(taxonomy.seasons || []), ...(taxonomy.features || [])]) {
        if (item.id === tagParam || item.label?.toLowerCase() === tagParam) {
            terms.add(item.id.toLowerCase());
            terms.add(item.label.toLowerCase());
            (item.synonyms || []).forEach(s => terms.add(s.toLowerCase()));
        }
    }

    return terms;
}

// ── Apufunktiot: Haku ja suodatus ─────────────────
function matchesTags(tagString, terms) {
    if (!tagString) return false;
    const tags = Array.isArray(tagString) ? tagString : tagString.split(',');
    for (const tag of tags) {
        const t = tag.trim().toLowerCase();
        if (terms.has(t)) return true;
    }
    return false;
}

function matchesTerms(text, terms) {
    if (!text) return false;
    const lower = text.toLowerCase();
    for (const term of terms) {
        if (term.length <= 3) {
            // Lyhyet termit (esim "ft", "spa"): vaadi sanarajat
            const regex = new RegExp(`\\b${term}\\b`, 'i');
            if (regex.test(text)) return true;
        } else {
            // Pidemmät termit: jos täsmää suoraan
            if (lower.includes(term)) return true;
        }
    }
    return false;
}

document.addEventListener('DOMContentLoaded', async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const tagParam = urlParams.get('tag') || urlParams.get('theme');

    if (!tagParam) {
        document.getElementById('loading-spinner').style.display = 'none';
        document.getElementById('error-message').style.display = 'flex';
        return;
    }

    // ─── LÄHITEEMA-REITITYS ───────────────────────────────────────────────────
    // Jos place_id (tai place) on annettu URL:ssä, aktivoidaan Lähiteema-tila.
    // Tällöin käytetään get_contextual_theme_dashboard RPC:tä ja erillisiä
    // renderöintifunktioita. Vanha JSON-pohjainen hakulogiikka jatkuu alla.
    const placeIdFromUrl = urlParams.get('place_id') || urlParams.get('place');
    if (placeIdFromUrl && typeof loadContextualTheme === 'function') {
        await loadContextualTheme(tagParam, placeIdFromUrl);
        return; // Lopetetaan tähän – normaali hakulogiikka ei aja
    }
    // ─────────────────────────────────────────────────────────────────────────

    const searchTag = tagParam.toLowerCase().trim();
    
    // Aseta hero-otsikko (slug-fallback ensin, korvataan Supabasesta haetulla nimellä)
    document.getElementById('theme-name').textContent = tagParam.charAt(0).toUpperCase() + tagParam.slice(1);
    // Hae tagi Supabasesta ja päivitä otsikko suomenkielisellä nimellä
    if (aiSbClient) {
        (async () => {
            try {
                const { data: tagRow } = await aiSbClient
                    .from('tags')
                    .select('tag_id, name')
                    .or(`tag_id.eq.${searchTag},name.ilike.${searchTag}`)
                    .limit(1)
                    .single();
                if (tagRow && tagRow.name) {
                    document.getElementById('theme-name').textContent = tagRow.name;
                }
            } catch(e) { /* Jatketaan slug-otsikolla jos haku epäonnistuu */ }
        })();
    }
    
    // Aseta karttalinkki
    const mapBtn = document.getElementById('btn-map');
    if (mapBtn) {
        mapBtn.href = `karttakohteet.html?cat=${encodeURIComponent(tagParam)}`;
    }

    // Jakolinkki-toiminnallisuus (Dropdown)
    const shareBtn = document.getElementById('share-theme-btn');
    if (shareBtn) {
        const safeTag = encodeURIComponent(tagParam);
        const baseUrl = window.location.origin + window.location.pathname;
        const shareUrl = `${baseUrl}?tag=${safeTag}`;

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
                <p style="margin:0 0 0.5rem; font-size:0.8rem; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.5px;">Jaa teema</p>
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
                    a.download = `laukaainfo-qr-teema-${safeTag}.png`;
                    a.click();
                    URL.revokeObjectURL(a.href);
                });
            }
            if (!e.target.closest('#share-dropdown-panel') && !e.target.closest('#share-theme-btn')) {
                if (sharePanel) sharePanel.style.display = 'none';
            }
        });
    }

    // PhotoSwipe init
    let themeLightbox = null;
    if (window.PhotoSwipeLightbox) {
        themeLightbox = new window.PhotoSwipeLightbox({
            pswpModule: window.PhotoSwipe,
            padding: { top: 20, bottom: 20, left: 20, right: 20 }
        });
        themeLightbox.on('contentLoad', (e) => {
            const { content } = e;
            if (content.type === 'image') {
                content.image.onload = () => {
                    content.width = content.image.naturalWidth;
                    content.height = content.image.naturalHeight;
                    content.updatePosition();
                };
            }
        });
        themeLightbox.init();
    }
    
    // Yhteinen click handler (Event Delegation) kuvagallerialle
    document.addEventListener('click', (e) => {
        const target = e.target.closest('.pswp-trigger');
        if (target && themeLightbox) {
            e.preventDefault();
            e.stopPropagation(); // estä linkin avautuminen
            const src = target.getAttribute('data-src');
            const caption = target.getAttribute('data-caption') || '';
            const items = [{
                src: src,
                w: 1600,
                h: 1600,
                alt: caption
            }];
            themeLightbox.loadAndOpen(0, items);
        }
    });

    try {
        const cacheBuster = new Date().getTime();
        
        // Hae paikat, taksonomia ja yritykset (yritykset ensisijaisesti Supabasesta)
        const [placesRes, taxonomyRes] = await Promise.all([
            fetch('kohdekortit/kohteet.json?v=' + cacheBuster),
            fetch('theme_taxonomy.json?v=' + cacheBuster)
        ]);

        // Lataa taksonomia synonyymejä varten
        let taxonomy = null;
        if (taxonomyRes.ok) {
            try { taxonomy = await taxonomyRes.json(); } catch(e) {}
        }

        // Rakenna laajennetttu hakutermilista
        const searchTerms = buildSearchTerms(taxonomy, searchTag);
        console.log(`Teema "${tagParam}" – hakutermit:`, [...searchTerms]);


        let allPlaces = [];
        let allCompanies = [];
        let sbPlaces = []; // Alustetaan ennen käyttöä, korjaa ReferenceError entity_tags-haussa
        let isContextualRendered = false; // Lippu estämään ylikirjoitus
        
        if (placesRes.ok) {
            const pData = await placesRes.json();
            allPlaces = Array.isArray(pData) ? pData : (pData.results || []);
        }

        try {
            if (typeof window.loadCompanyData === 'function') {
                allCompanies = await window.loadCompanyData();
            } else {
                const rpcRes = await fetch(`${AI_SUPABASE_URL}/rest/v1/rpc/get_public_companies`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', apikey: AI_SUPABASE_ANON, Authorization: `Bearer ${AI_SUPABASE_ANON}` },
                    body: JSON.stringify({ p_business_profiles_enabled: true })
                });
                if (rpcRes.ok) {
                    const rows = await rpcRes.json();
                    if (Array.isArray(rows) && rows.length > 0) allCompanies = rows;
                }
            }
        } catch (sbCompErr) {
            console.warn('[teema.js] ⚠️ Yritysten Supabase-lataus epäonnistui:', sbCompErr);
        }

        if (!Array.isArray(allCompanies) || allCompanies.length === 0) {
            console.warn('[teema.js] ⚠️ Siirrytään live_companies.json -varapolkuun');
            const companiesRes = await fetch('live_companies.json?v=' + cacheBuster);
            if (companiesRes.ok) {
                const cData = await companiesRes.json();
                allCompanies = Array.isArray(cData) ? cData : (cData.results || []);
            }
        }
        
        // JOS place_id ON ANNETTU, KÄYTETÄÄN KONTEKSTUAALISTA HAKUA
        const placeIdParam = urlParams.get('place_id') || urlParams.get('place');
        if (placeIdParam && aiSbClient) {
            console.log("Kontekstuaalinen teemahaku: place_id=", placeIdParam);
            try {
                // 1. Hae paikan tiedot (nimeä ja tageja varten)
                const { data: placeData } = await aiSbClient
                    .from('places')
                    .select('name, canonical_name, description')
                    .eq('place_id', placeIdParam)
                    .single();
                    
                let placeName = '';
                if (placeData) {
                    placeName = placeData.name || placeData.canonical_name || '';
                    document.getElementById('theme-name').textContent = `${tagParam.charAt(0).toUpperCase() + tagParam.slice(1)} – ${placeName} lähialueella`;
                    
                    // Päivitä hero-subtitle paikan kuvauksella jos saatavilla
                    const subtitleEl = document.getElementById('theme-subtitle');
                    if (subtitleEl && placeData.description) {
                        subtitleEl.textContent = placeData.description.substring(0, 160) + (placeData.description.length > 160 ? '...' : '');
                        subtitleEl.style.display = 'block';
                    }
                }

                // 2. Hae paikan omat tagit aktiviteettilistaa varten
                const { data: placeTagData } = await aiSbClient
                    .from('entity_tags')
                    .select('tag_id')
                    .eq('entity_id', placeIdParam)
                    .eq('entity_type', 'place');

                if (placeTagData && placeTagData.length > 0) {
                    const activitiesSection = document.getElementById('place-activities-section');
                    const activitiesList = document.getElementById('place-activities-list');
                    const activitiesTitle = document.getElementById('place-activities-title');
                    
                    if (activitiesSection && activitiesList) {
                        // Sesonki: kesä (5-8) tai talvi (11-3)
                        const month = new Date().getMonth(); // 0-indexed
                        const isSummer = month >= 4 && month <= 7;
                        const isWinter = month >= 10 || month <= 2;
                        const seasonLabel = isSummer ? '☀️ Kesällä täällä voit:' : (isWinter ? '❄️ Talvella täällä voit:' : '🍂 Täällä voit:');
                        if (activitiesTitle) activitiesTitle.textContent = seasonLabel;
                        
                        // Muunna tag_id:t luettaviksi teksteiksi taksonomian avulla
                        const tagLabels = {};
                        if (taxonomy && taxonomy.main_groups) {
                            const scanForLabels = (items) => {
                                if (!items) return;
                                for (const item of items) {
                                    if (item.id) tagLabels[item.id.toLowerCase()] = item.label || item.id;
                                    if (item.tags) scanForLabels(item.tags);
                                    if (item.groups) scanForLabels(item.groups);
                                }
                            };
                            taxonomy.main_groups.forEach(m => {
                                if (m.id) tagLabels[m.id.toLowerCase()] = m.label || m.id;
                                scanForLabels(m.groups);
                            });
                            [...(taxonomy.features || []), ...(taxonomy.seasons || [])].forEach(f => {
                                if (f.id) tagLabels[f.id.toLowerCase()] = f.label || f.id;
                            });
                        }
                        
                        const pillColors = ['#0ea5e9','#22c55e','#f59e0b','#8b5cf6','#ef4444','#06b6d4','#ec4899'];
                        activitiesList.innerHTML = placeTagData.map((t, i) => {
                            const label = tagLabels[t.tag_id.toLowerCase()] || t.tag_id;
                            const color = pillColors[i % pillColors.length];
                            const tagUrl = `teema.html?tag=${encodeURIComponent(t.tag_id)}&place_id=${encodeURIComponent(placeIdParam)}`;
                            return `<a href="${tagUrl}" style="display:inline-flex;align-items:center;gap:0.4rem;padding:0.5rem 1rem;background:${color}18;color:${color};border:1.5px solid ${color}40;border-radius:50px;font-size:0.9rem;font-weight:600;text-decoration:none;transition:all 0.2s;" onmouseover="this.style.background='${color}30'" onmouseout="this.style.background='${color}18'">${label}</a>`;
                        }).join('');
                        
                        activitiesSection.style.display = 'block';
                    }
                }

                // 3. Etsitään oikea tag_id
                const tagLower = searchTag.toLowerCase();
                const { data: matchingTags } = await aiSbClient.from('tags').select('tag_id').or(`tag_id.eq.${tagLower},name.ilike.${tagLower}`).limit(1);
                let actualTagId = tagLower;
                if (matchingTags && matchingTags.length > 0) {
                    actualTagId = matchingTags[0].tag_id;
                }

                // 4. Kutsu RPC v2 lähipaikkojen ja -yritysten hakuun
                // get_contextual_theme_results_v2 lukee vain hyväksyttyä tuotantodataa:
                // actor_theme_places (Tier 1), actor_themes (Tier 2-4), place_company_relations (verified).
                const { data: contextResults, error: rpcError } = await aiSbClient.rpc('get_contextual_theme_results_v2', {
                    p_place_id: placeIdParam,
                    p_tag_id: actualTagId,
                    p_radius_km: 10
                });

                if (rpcError) throw rpcError;

                let matchedPlaceNodes = [];
                let matchedCompanies = [];

                if (contextResults) {
                    contextResults.forEach(res => {
                        // v2 lisäkentät: relevance_tier, tier_name, is_partner, partner_boost, distance_km, rank_score
                        const tierLabel = res.tier_name || res.match_reason || '';
                        const isPartner = res.is_partner || false;

                        if (res.entity_type === 'PLACE') {
                            const pDataJson = allPlaces.find(p => p.id === res.entity_id || p.place_id === res.entity_id);
                            if (pDataJson) {
                                pDataJson.match_reason = tierLabel;
                                pDataJson.is_partner = isPartner;
                                pDataJson.relevance_tier = res.relevance_tier;
                                matchedPlaceNodes.push(pDataJson);
                            } else {
                                matchedPlaceNodes.push({
                                    id: res.entity_id,
                                    name: res.entity_name,
                                    type: 'PLACE',
                                    description: '',
                                    match_reason: tierLabel,
                                    is_partner: isPartner,
                                    relevance_tier: res.relevance_tier
                                });
                            }
                        } else if (res.entity_type === 'COMPANY' || res.entity_type === 'ASSOCIATION' || res.entity_type === 'ORGANIZATION') {
                            const cDataJson = allCompanies.find(c => String(c.id) === String(res.entity_id) || `company-${c.id}` === String(res.entity_id));
                            if (cDataJson) {
                                cDataJson.match_reason = tierLabel;
                                cDataJson.is_partner = isPartner;
                                cDataJson.relevance_tier = res.relevance_tier;
                                cDataJson.entity_type = res.entity_type;
                                matchedCompanies.push(cDataJson);
                            } else {
                                matchedCompanies.push({
                                    id: res.entity_id,
                                    nimi: res.entity_name,
                                    match_reason: tierLabel,
                                    is_partner: isPartner,
                                    relevance_tier: res.relevance_tier,
                                    entity_type: res.entity_type
                                });
                            }
                        }
                    });
                }

                // 5. Renderöi Paikat
                const placesContainer = document.getElementById('places-list');
                const placesSection = document.getElementById('places-section');
                if (matchedPlaceNodes.length === 0) {
                    if (placesSection) placesSection.style.display = 'none';
                } else {
                    const imgMap = await fetchRepresentativeImages(matchedPlaceNodes, aiSbClient);
                    const storageBaseUrl = 'https://duxluwyqxvbmkkjzuzkz.supabase.co/storage/v1/object/public/';

                    const PLACES_INITIAL = 5;
                    const placeCards = matchedPlaceNodes.map(p => {
                        const url = `tietoa-paikasta.html?id=${encodeURIComponent(p.id)}`;
                        const typeTranslations = { 'LANDMARK': 'Nähtävyys', 'NATURE': 'Luontokohde', 'SERVICE': 'Palvelu', 'BUILDING': 'Rakennus', 'AREA': 'Alue', 'ROUTE': 'Reitti' };
                        const typeName = typeTranslations[p.type] || p.type || 'Paikka';
                        const desc = p.description ? p.description.substring(0, 100) + '...' : '';
                        const reasonBadge = (() => {
                            if (!p.match_reason && !p.is_partner) return '';
                            const tierColors = { 1: '#065f46', 2: '#1d4ed8', 3: '#7c3aed', 4: '#92400e' };
                            const tierBg = { 1: '#d1fae5', 2: '#dbeafe', 3: '#ede9fe', 4: '#fef3c7' };
                            const color = tierColors[p.relevance_tier] || '#0369a1';
                            const bg = tierBg[p.relevance_tier] || '#e0f2fe';
                            const partnerBadge = p.is_partner ? ' ⭐' : '';
                            return p.match_reason ? `<span style="font-size: 0.72rem; background: ${bg}; color: ${color}; padding: 2px 6px; border-radius: 4px; margin-left: 6px; font-weight: 600;">${p.match_reason}${partnerBadge}</span>` : '';
                        })();
                        
                        let imgHtml = '';
                        const imgObj = imgMap[p.id || p.place_id];
                        if (imgObj) {
                            const imgUrl = imgObj.storage_path.startsWith('http') ? imgObj.storage_path : (storageBaseUrl + imgObj.storage_path);
                            const caption = imgObj.alt_text || p.name;
                            imgHtml = `
                                <div class="pswp-trigger" data-src="${imgUrl}" data-caption="${caption}" style="aspect-ratio: 16/9; margin-bottom: 1rem; border-radius: 8px; overflow: hidden; position: relative; cursor: pointer;">
                                    <img src="${imgUrl}" alt="${caption}" style="width: 100%; height: 100%; object-fit: cover;">
                                    <div style="position: absolute; bottom: 8px; right: 8px; background: rgba(0,0,0,0.6); color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.75rem; display: flex; align-items: center; gap: 4px;">
                                        <span class="iconify" data-icon="material-symbols:zoom-in"></span> Suurenna
                                    </div>
                                </div>
                            `;
                        }

                        return `
                            <a href="${url}" class="list-item-card">
                                ${imgHtml}
                                <div style="font-size: 0.8rem; font-weight: 700; color: var(--accent); text-transform: uppercase; margin-bottom: 0.5rem; display: flex; align-items: center;">📍 ${typeName} ${reasonBadge}</div>
                                <h3 style="margin: 0 0 0.5rem 0; font-family: Outfit, sans-serif; font-size: 1.25rem; color: var(--text-main);">${p.name}</h3>
                                <p style="margin: 0 0 1rem 0; font-size: 0.95rem; color: var(--text-muted);">${desc}</p>
                                <div>
                                    <span style="display:inline-block; padding:0.4rem 0.9rem; background:var(--color-forest); color:white; border-radius:50px; font-size:0.85rem; font-weight:700;">Tutustu paikkaan →</span>
                                </div>
                            </a>
                        `;
                    });

                    const visibleCards = placeCards.slice(0, PLACES_INITIAL);
                    const hiddenCards = placeCards.slice(PLACES_INITIAL);
                    const hiddenId = 'places-extra-' + Date.now();

                    let html = visibleCards.join('');
                    if (hiddenCards.length > 0) {
                        html += `
                            <div id="${hiddenId}" style="display:none; grid-column: 1 / -1;">
                                <div style="display: grid; grid-template-columns: inherit; gap: inherit;">
                                    ${hiddenCards.join('')}
                                </div>
                            </div>
                            <div style="grid-column: 1 / -1; text-align: center; margin-top: 0.5rem;">
                                <button id="btn-places-more-${hiddenId}"
                                    onclick="(function(btn, id){
                                        var el = document.getElementById(id);
                                        var hidden = el.style.display === 'none';
                                        el.style.display = hidden ? 'block' : 'none';
                                        btn.innerHTML = hidden
                                            ? '<span style=\\'margin-right:0.4em;\\'>▲</span> Näytä vähemmän'
                                            : '<span style=\\'margin-right:0.4em;\\'>▼</span> Näytä kaikki ${hiddenCards.length} lisää';
                                    })(this, '${hiddenId}')"
                                    style="display:inline-flex; align-items:center; gap:0.5rem; padding:0.65rem 1.5rem;
                                        background:#f0fdf4; color:#166534; border:2px solid #bbf7d0;
                                        border-radius:50px; font-weight:700; font-size:0.9rem; cursor:pointer;
                                        transition:all 0.2s;">
                                    <span style="margin-right:0.4em;">▼</span> Näytä kaikki ${hiddenCards.length} lisää
                                </button>
                            </div>
                        `;
                    }
                    placesContainer.innerHTML = html;
                }

                // 6. Renderöi Yritykset (ja yhdistykset/organisaatiot v2:sta)
                const companiesContainer = document.getElementById('companies-list');
                if (matchedCompanies.length === 0) {
                    companiesContainer.innerHTML = '<p style="color: var(--text-muted);">Ei yrityksiä tällä teemalla lähialueella.</p>';
                } else {
                    // v2 antaa järjestyksen rank_score-perusteella – säilytetään se.
                    companiesContainer.innerHTML = matchedCompanies.map(c => {
                        const url = `yrityskortti.html?id=${encodeURIComponent(c.id)}`;
                        const tierColors = { 1: '#065f46', 2: '#1d4ed8', 3: '#7c3aed', 4: '#92400e' };
                        const tierBg = { 1: '#d1fae5', 2: '#dbeafe', 3: '#ede9fe', 4: '#fef3c7' };
                        const color = tierColors[c.relevance_tier] || '#0369a1';
                        const bg = tierBg[c.relevance_tier] || '#e0f2fe';
                        const partnerMark = c.is_partner ? ' ⭐' : '';
                        const reasonBadge = c.match_reason ? `<span style="font-size: 0.72rem; background: ${bg}; color: ${color}; padding: 2px 6px; border-radius: 4px; display: inline-block; margin-top: 4px; font-weight: 600;">${c.match_reason}${partnerMark}</span>` : '';
                        const tier = c.subscription_tier || 1;
                        const displayIcon = tier >= 3 ? '⭐' : (tier === 2 ? '💠' : '');
                        const entityIcon = c.entity_type === 'ASSOCIATION' ? '🤝' : c.entity_type === 'ORGANIZATION' ? '🏦' : '🏢';
                        return `
                            <a href="${url}" class="list-item-card">
                                <div class="card-header-grid">
                                    <div>
                                        <h3 style="margin: 0 0 0.25rem 0; font-size: 1.1rem; color: var(--text-main);">${entityIcon} ${c.nimi} ${displayIcon}</h3>
                                        <div style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 0.25rem;">${c.kategoria || ''}</div>
                                        ${reasonBadge}
                                    </div>
                                </div>
                            </a>
                        `;
                    }).join('');
                }

                // 7. Hae feed-julkaisut ja kohtaamiset place_id:n perusteella
                const laukaaDb = window.LaukaaSupabase || supabaseClient;
                if (laukaaDb) {
                    const localFeedItems = [];
                    
                    try {
                        // Tarjoukset place_id:n mukaan
                        const { data: placeOffers } = await laukaaDb
                            .from('offers')
                            .select('id, title, description, photo_url, created_at, place_id')
                            .eq('place_id', placeIdParam)
                            .order('created_at', { ascending: false })
                            .limit(5);
                        
                        if (placeOffers) {
                            placeOffers.forEach(offer => {
                                localFeedItems.push({
                                    id: offer.id,
                                    type: 'offer',
                                    label: '🏷️ Tarjous',
                                    color: '#f59e0b',
                                    title: offer.title || offer.description || '',
                                    description: offer.description || '',
                                    photo_url: offer.photo_url,
                                    created_at: offer.created_at,
                                    linkUrl: `kohdekortti.html?offer=${offer.id}`
                                });
                            });
                        }
                    } catch(e) { console.warn('Tarjoushaku epäonnistui:', e); }

                    try {
                        // Kohtaamiset place_id:n tai location_id:n mukaan
                        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(placeIdParam);
                        let encQuery = laukaaDb
                            .from('encounters_public')
                            .select('id, description, type, sub_category, title, image_url, created_at, location, place_id, location_id');
                        
                        if (isUuid) {
                            encQuery = encQuery.or(`location_id.eq.${placeIdParam},place_id.eq.${placeIdParam}`);
                        } else {
                            encQuery = encQuery.or(`location_id.eq.${placeIdParam},location.ilike.%${placeIdParam}%`);
                        }
                        const { data: placeEncounters } = await encQuery
                            .order('created_at', { ascending: false })
                            .limit(5);
                        
                        if (placeEncounters) {
                            const communityStyles = {
                                'MEMORY': { color: '#7c3aed', label: '📖 Muisto' },
                                'TIP': { color: '#059669', label: '💡 Vinkki' },
                                'PHOTO': { color: '#2563eb', label: '📷 Kuva' },
                                'OBSERVATION': { color: '#ea580c', label: '📍 Havainto' },
                                'QUESTION': { color: '#db2777', label: '❓ Kysymys' }
                            };
                            placeEncounters.forEach(enc => {
                                const style = communityStyles[(enc.type || '').toUpperCase()] || { color: '#10b981', label: '💬 ' + (enc.category || 'Kohtaaminen') };
                                localFeedItems.push({
                                    id: enc.id,
                                    type: 'encounter',
                                    label: style.label,
                                    color: style.color,
                                    title: enc.description || '',
                                    description: enc.location || '',
                                    photo_url: enc.image_url || enc.photo_url,
                                    created_at: enc.created_at,
                                    linkUrl: `ilmoituskortti.html?id=${enc.id}`
                                });
                            });
                        }
                    } catch(e) { console.warn('Kohtaamiset place_id-haku epäonnistui:', e); }

                    try {
                        // Seinäjulkaisut (content_contexts & posts -taulut) place_id:n perusteella
                        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                        if (placeIdParam && UUID_REGEX.test(String(placeIdParam).trim())) {
                            const { data: wallPostPlaces } = await laukaaDb
                                .from('content_contexts')
                                .select('post_id, posts(*, post_attachments(*), post_media(url, media_type))')
                                .eq('place_id', placeIdParam)
                                .not('post_id', 'is', null)
                                .limit(5);

                            if (wallPostPlaces) {
                                wallPostPlaces.forEach(row => {
                                    const post = row.posts;
                                    if (post && post.visibility !== 'code_protected' && post.status !== 'deleted') {
                                        const exp = post.expires_at || post.valid_until;
                                        if (exp && new Date(exp) < new Date()) return;
                                        const attImg = post.post_attachments && post.post_attachments.find && post.post_attachments.find(a => a.type === 'image')?.url;
                                        const mediaImg = post.post_media && post.post_media.length > 0 ? post.post_media[0].url : null;
                                        const mediaUrl = attImg || mediaImg || post.image_url || null;
                                        localFeedItems.push({
                                            id: post.id,
                                            type: 'wall_post',
                                            label: '🧱 Seinäjulkaisu',
                                            color: '#8b5cf6',
                                            title: post.title || post.content || '',
                                            description: post.author_name ? `Kirjoittanut ${post.author_name}` : '',
                                            photo_url: mediaUrl,
                                            created_at: post.created_at,
                                            linkUrl: `seina.html?post=${post.id}`
                                        });
                                    }
                                });
                            }
                        }
                    } catch(e) { console.warn('Seinäjulkaisut place_id-haku epäonnistui:', e); }

                    // Renderöi paikallinen feed
                    const localFeedSection = document.getElementById('local-feed-section');
                    const localFeedList = document.getElementById('local-feed-list');
                    if (localFeedItems.length > 0 && localFeedSection && localFeedList) {
                        localFeedItems.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
                        const localFeedTitle = document.getElementById('local-feed-title');
                        if (localFeedTitle && placeName) localFeedTitle.textContent = `Vinkit ja julkaisut – ${placeName}`;
                        
                        localFeedList.innerHTML = localFeedItems.map(item => {
                            const dateStr = item.created_at ? new Date(item.created_at).toLocaleDateString('fi-FI', { day:'numeric', month:'short' }) : '';
                            const desc = item.title ? item.title.substring(0, 100) + (item.title.length > 100 ? '...' : '') : '';
                            return `
                                <a href="${item.linkUrl}" class="card event-card" style="border-left: 4px solid ${item.color}; text-decoration: none; display: block;">
                                    <div class="card-content">
                                        <span class="badge" style="background: ${item.color};">${item.label}</span>
                                        <h3 class="card-title" style="margin: 0.5rem 0 0.25rem;">${desc}</h3>
                                        ${item.description ? `<div class="card-meta" style="font-size:0.8rem;color:var(--text-muted);">📍 ${item.description}</div>` : ''}
                                        ${dateStr ? `<div class="card-meta" style="font-size:0.75rem;color:var(--text-muted);margin-top:0.25rem;">${dateStr}</div>` : ''}
                                    </div>
                                </a>
                            `;
                        }).join('');
                        localFeedSection.style.display = 'block';
                    }
                }

                // 8. Tapahtumat – suodatetaan paikan ympäristöstä (ei piiloteta enää)
                // Tapahtumat renderöidään normaalin hakulogiikan kautta alla
                // Piilota vanha tagipohjainen encounters-section (se on place-feed:ssä nyt)
                const encountersSection = document.getElementById('encounters-section');
                if (encountersSection) encountersSection.style.display = 'none';

                document.getElementById('loading-spinner').style.display = 'none';
                document.getElementById('theme-content').style.display = 'block';

                isContextualRendered = true; // Merkitään onnistuneeksi

                // Ei palata – jatketaan tapahtumien renderöintiin alla
            } catch (err) {
                console.error("Virhe kontekstuaalisessa haussa, jatketaan normaalilla:", err);
            }
        }


        let sbAjankohtainen = []; // Tuleva: ilmoitukset, tarjoukset jne.

        if (aiSbClient) {
            try {
                // 1. Hae käypää tag_id:tä vastaava tietue tags-taulusta
                const tagLower = searchTag.toLowerCase();
                const { data: matchingTags } = await aiSbClient
                    .from('tags')
                    .select('tag_id, name')
                    .or(`tag_id.eq.${tagLower},name.ilike.${tagLower}`);

                const resolvedTagIds = (matchingTags || []).map(t => t.tag_id);

                // Laajenna hakutermien perusteella: osa termeistä voi täsmätä tag_id:hen
                for (const term of searchTerms) {
                    resolvedTagIds.push(term);
                }
                const uniqueTagIds = [...new Set(resolvedTagIds)];

                if (uniqueTagIds.length > 0) {
                    // 2. Hae sekä entity_tags- että place_tags-merkinnät Supabasesta
                    const [entityTagsRes, placeTagsRes] = await Promise.all([
                        aiSbClient
                            .from('entity_tags')
                            .select('entity_type, entity_id, tag_id')
                            .in('tag_id', uniqueTagIds),
                        aiSbClient
                            .from('place_tags')
                            .select('place_id, tag_id')
                            .in('tag_id', uniqueTagIds)
                    ]);

                    const taggedEntities = entityTagsRes.data || [];
                    const placeTagRows = placeTagsRes.data || [];

                    // Yhdistä paikkojen ID:t molemmista tauluista
                    const taggedPlaceIds = [
                        ...taggedEntities.filter(e => (e.entity_type || '').toLowerCase() === 'place').map(e => e.entity_id),
                        ...placeTagRows.map(r => r.place_id)
                    ];
                    const uniquePlaceIds = [...new Set(taggedPlaceIds.filter(Boolean))];

                    if (uniquePlaceIds.length > 0) {
                        const { data: sbPlaceData } = await aiSbClient
                            .from('places')
                            .select('place_id, name, canonical_name, type, description, municipality')
                            .in('place_id', uniquePlaceIds)
                            .or('status.eq.active,status.eq.ACTIVE,status.eq.PUBLISHED,status.eq.published,status.is.null');

                        // sbPlaces on alustettu rivillä 142 – ei ReferenceError
                        // Deduplikoi canonical_name-perusteella: sama paikka voi olla Supabasessa useampana rivinä
                        const seenCanonicals = new Set();
                        const seenNames = new Set();
                        sbPlaces = (sbPlaceData || [])
                            .map(p => ({
                                id: p.place_id,
                                name: p.name || p.canonical_name,
                                canonical_name: p.canonical_name,
                                type: p.type,
                                description: p.description,
                                municipality: p.municipality,
                                isSupabase: true,
                                source: 'place_tags'
                            }))
                            .filter(p => {
                                // Suosi ensimmäistä osumaa; muut joilla sama canonical_name tai nimi ohitetaan
                                const canonKey = (p.canonical_name || '').trim().toLowerCase();
                                const nameKey = (p.name || '').trim().toLowerCase();
                                if (canonKey && seenCanonicals.has(canonKey)) return false;
                                if (nameKey && seenNames.has(nameKey)) return false;
                                if (canonKey) seenCanonicals.add(canonKey);
                                if (nameKey) seenNames.add(nameKey);
                                return true;
                            });
                    }

                    if (taggedEntities && taggedEntities.length > 0) {
                        // Hae kohtaamiset (encounters) LaukaaLive-Supabasesta
                        const encounterIds = taggedEntities
                            .filter(e => (e.entity_type || '').toLowerCase() === 'encounter')
                            .map(e => e.entity_id);
                        
                        if (encounterIds.length > 0 && (window.LaukaaSupabase || supabaseClient)) {
                            const laukaaDb = window.LaukaaSupabase || supabaseClient;
                            try {
                                const { data: encounterData, error } = await laukaaDb
                                    .from('encounters_public')
                                    .select('*')
                                    .in('id', encounterIds)
                                    .order('created_at', { ascending: false });

                                if (!error && encounterData) {
                                    encounterData.forEach(enc => {
                                        sbAjankohtainen.push({
                                            id: enc.id,
                                            type: 'encounter',
                                            category: enc.category,
                                            description: enc.description,
                                            location_name: enc.location_name,
                                            photo_url: enc.image_url || enc.photo_url,
                                            created_at: enc.created_at,
                                            isSupabase: true
                                        });
                                    });
                                }
                            } catch(err) {
                                console.warn('Virhe haettaessa kohtaamisia LaukaaLive Supabasesta:', err);
                            }
                        }
                    }

                    // ── TEEMAN AJANKOHTAISJULKAISUT (059C – get_content_for_context RPC) ──
                    const mapAndPushPosts = (postsArray) => {
                        const seenPostIds = new Set(sbAjankohtainen.map(x => x.id));
                        (postsArray || []).filter(p => {
                            if (p.visibility === 'code_protected' || p.visibility === 'hidden') return false;
                            const st = String(p.status || '').toLowerCase();
                            if (st === 'deleted' || st === 'cleanup_pending' || st === 'rejected' || st === 'archived') return false;
                            const exp = p.expires_at || p.valid_until;
                            if (exp && new Date(exp) < new Date()) return false;
                            return true;
                        }).forEach(post => {
                            if (seenPostIds.has(post.id)) return;
                            seenPostIds.add(post.id);

                            // Määritetään tyyppi: yhteisöjulkaisut vs. yrityksen feedjulkaisut
                            const COMMUNITY_TYPES = ['MEMORY', 'TIP', 'PHOTO', 'OBSERVATION', 'QUESTION'];
                            const postTypeUpper = (post.type || '').toUpperCase();
                            const isCommunity = COMMUNITY_TYPES.includes(postTypeUpper);

                            // Liitteet: post_attachments ensisijainen, post_media toissijainen, image_url fallback
                            const attImg = post.post_attachments && post.post_attachments.find && post.post_attachments.find(a => a.type === 'image')?.url;
                            const mediaImg = post.post_media && post.post_media.length > 0 ? post.post_media[0].url : null;
                            const mediaUrl = attImg || mediaImg || post.image_url || null;

                            const pdfAtt = post.post_attachments && post.post_attachments.find && post.post_attachments.find(a => a.type === 'pdf');
                            const pubName = post.publisher_name || post.org_name || (post.organization_id && !post.organization_id.startsWith('company-') ? post.organization_id : '');

                            sbAjankohtainen.push({
                                id: post.id,
                                type: isCommunity ? postTypeUpper : 'feed_post',
                                category: isCommunity ? (post.type || 'Julkaisu') : 'Seinäjulkaisu',
                                title: post.title || '',
                                description: post.content || post.description || post.title || '',
                                location_name: post.location_name || post.place_name || '',
                                publisher_name: pubName,
                                photo_url: mediaUrl,
                                pdf_url: pdfAtt ? pdfAtt.url : null,
                                pdf_name: pdfAtt ? (pdfAtt.file_name || 'Avaa PDF') : null,
                                created_at: post.created_at,
                                isSupabase: true
                            });
                        });
                    };

                    const laukaaDb2 = window.LaukaaSupabase || supabaseClient || aiSbClient;
                    let rpcPostsSuccess = false;

                    if (aiSbClient && uniqueTagIds && uniqueTagIds.length > 0) {
                        try {
                            // 1. Rinnakkaiset RPC-kutsut jokaiselle teematagille
                            const rpcCalls = uniqueTagIds.map(tId =>
                                aiSbClient.rpc('get_content_for_context', {
                                    p_mode: 'THEME',
                                    p_tag_id: tId,
                                    p_types: ['post'],
                                    p_limit: 30
                                })
                            );
                            const rpcResponses = await Promise.all(rpcCalls);

                            // Jos yksikin kutsu epäonnistuu teknisesti, käsitellään kokonaisuus virheenä
                            const anyError = rpcResponses.some(res => res.error);
                            if (anyError) {
                                const firstErr = rpcResponses.find(res => res.error)?.error;
                                console.warn('[ThemePosts] get_content_for_context RPC-virhe, aktivoidaan tekninen varalogiikka:', firstErr);
                            } else {
                                rpcPostsSuccess = true;
                                // Deduplikoidaan kaikki RPC-tulokset content_id-avaimella
                                const rpcPostIds = new Set();
                                rpcResponses.forEach(res => {
                                    (res.data || []).forEach(row => {
                                        if (row.content_id) rpcPostIds.add(row.content_id);
                                    });
                                });

                                const postIds = Array.from(rpcPostIds);
                                // Haetaan täydelliset julkaisutiedot ja liitteet VAIN RPC:n palauttamille ID:ille
                                if (postIds.length > 0 && laukaaDb2) {
                                    try {
                                        const { data: feedData, error: feedError } = await laukaaDb2
                                            .from('posts')
                                            .select('*, post_attachments(*), post_media(url, media_type)')
                                            .in('id', postIds)
                                            .or('status.eq.APPROVED,status.eq.published,status.is.null')
                                            .or('visibility.eq.public,visibility.is.null');

                                        if (!feedError && feedData) {
                                            mapAndPushPosts(feedData);
                                        }
                                    } catch (err) {
                                        console.warn('[ThemePosts] Virhe haettaessa täysiä julkaisutietoja:', err);
                                    }
                                }
                            }
                        } catch (rpcExc) {
                            console.warn('[ThemePosts] get_content_for_context poikkeus, aktivoidaan tekninen varalogiikka:', rpcExc);
                        }
                    }

                    // 2. Haetaan julkaisut myös post_themes-taulusta (ja content_contexts)
                    if (laukaaDb2 && uniqueTagIds && uniqueTagIds.length > 0) {
                        try {
                            const { data: postThemeRows } = await laukaaDb2
                                .from('post_themes')
                                .select('post_id')
                                .in('tag_id', uniqueTagIds);

                            let allTagPostIds = (postThemeRows || []).map(r => r.post_id).filter(Boolean);
                            try {
                                const { data: ccRows } = await laukaaDb2
                                    .from('content_contexts')
                                    .select('post_id')
                                    .not('post_id', 'is', null)
                                    .in('tag_id', uniqueTagIds);
                                if (ccRows && ccRows.length > 0) {
                                    allTagPostIds.push(...ccRows.map(r => r.post_id).filter(Boolean));
                                }
                            } catch (_) {}

                            const fallbackIds = [...new Set(allTagPostIds)];
                            if (fallbackIds.length > 0) {
                                const { data: feedData, error: feedError } = await laukaaDb2
                                    .from('posts')
                                    .select('*, post_attachments(*), post_media(url, media_type)')
                                    .in('id', fallbackIds)
                                    .or('status.eq.APPROVED,status.eq.published,status.is.null')
                                    .or('visibility.eq.public,visibility.is.null')
                                    .order('created_at', { ascending: false });

                                if (!feedError && feedData) {
                                    mapAndPushPosts(feedData);
                                }
                            }
                        } catch(e) {
                            console.warn('[ThemePosts] post_themes haun poikkeus:', e);
                        }
                    }

                    // Hae offer -tarjoukset (offers-taulu)
                    if (taggedEntities && taggedEntities.length > 0) {
                        const offerEntities = taggedEntities.filter(e => e.entity_type === 'offer');
                        if (offerEntities.length > 0) {
                            try {
                                const offerIds = offerEntities.map(e => e.entity_id);
                                const laukaaDb3 = window.LaukaaSupabase || supabaseClient;
                                const { data: offersData, error: offersError } = await laukaaDb3
                                    .from('offers')
                                    .select('*')
                                    .in('id', offerIds)
                                    .order('created_at', { ascending: false });
                                if (!offersError && offersData) {
                                    offersData.forEach(offer => {
                                        sbAjankohtainen.push({
                                            id: offer.id,
                                            type: 'offer',
                                            category: 'Tarjous',
                                            description: offer.description || offer.name || '',
                                            location_name: '',
                                            photo_url: offer.photo_url || null,
                                            created_at: offer.created_at,
                                            isSupabase: true
                                        });
                                    });
                                }
                            } catch(err) {
                                console.warn('Virhe haettaessa tarjouksia LaukaaLive Supabasesta:', err);
                            }
                        }
                    }

                    // ── Suora haku encounters.tags[] -taulukosta (Android-sovellus tallentaa teemat tänne) ─────
                    const laukaaDbDirect = window.LaukaaSupabase;
                    if (laukaaDbDirect && uniqueTagIds.length > 0) {
                        try {
                            // Hae jo löydettyjen encounterien ID:t ettei tule duplikaatteja
                            const alreadyFoundIds = new Set(sbAjankohtainen.map(e => e.id));

                            // Supabase ei tue suoraa array overlap -kyselyä JS-clientillä kaikkein helpoiten;
                            // käytetään cs (contains) -operaattoria jokaiselle tagille erikseen ja
                            // yhdistetään tulokset tai haetaan kaikki ja filtteröidään JS:ssä
                            const encountersByTagsResults = await Promise.all(
                                uniqueTagIds.map(tagId =>
                                    laukaaDbDirect
                                        .from('encounters_public')
                                        .select('id, title, type, sub_category, description, location, image_url, created_at, tags, status, expires_at')
                                        .contains('tags', [tagId])
                                        .order('created_at', { ascending: false })
                                        .limit(20)
                                )
                            );

                            const now = new Date();
                            encountersByTagsResults.forEach(res => {
                                if (res.error || !res.data) return;
                                res.data.forEach(enc => {
                                    // Suodata vanhat ilmoitukset pois
                                    if (enc.expires_at && new Date(enc.expires_at) < now) return;
                                    // Älä lisää duplikaatteja
                                    if (alreadyFoundIds.has(enc.id)) return;
                                    alreadyFoundIds.add(enc.id);
                                    sbAjankohtainen.push({
                                        id: enc.id,
                                        type: 'encounter',
                                        category: enc.sub_category || enc.type || 'Ilmoitus',
                                        title: enc.title || '',
                                        description: enc.description || '',
                                        location_name: enc.location || '',
                                        photo_url: enc.image_url || enc.photo_url,
                                        created_at: enc.created_at,
                                        isSupabase: true
                                    });
                                });
                            });
                        } catch(err) {
                            console.warn('Virhe haettaessa kohtaamisia encounters.tags[]-taulukosta:', err);
                        }
                    }


                    const companyTagEntities = taggedEntities.filter(e =>
                        e.entity_type === 'company' || e.entity_type === 'COMPANY'
                    );
                    window._sbTaggedCompanyIds = companyTagEntities.map(e => String(e.entity_id));
                }
            } catch(e) {
                console.warn('AI Supabase entity_tags -haku epäonnistui:', e);
            }
        }
        
        // 1. Suodata paikat käyttäen laajennettua hakutermilista
        const matchedPlaces = allPlaces.filter(p => {
            if (matchesTags(p.tags, searchTerms)) return true;
            return matchesTerms(p.type, searchTerms) || matchesTerms(p.description, searchTerms) || matchesTerms(p.name, searchTerms);
        });

        // Tapahtumat erikseen (type === 'event')
        const matchedEvents = matchedPlaces.filter(p => (p.type || '').toLowerCase() === 'event');
        let matchedPlaceNodes = matchedPlaces.filter(p => (p.type || '').toLowerCase() !== 'event');
        
        // Lisää entity_tags-pohjaiset Supabase-paikat (ei duplikaatteja)
        // Tarkistus 1: UUID-täsmäys (existing.id === p.id)
        // Tarkistus 2: canonical_name-täsmäys (sama paikka eri UUID:lla)
        // Tarkistus 3: normalisoitu nimi-täsmäys
        sbPlaces.forEach(p => {
            const pCanon = (p.canonical_name || '').trim().toLowerCase();
            const pName  = (p.name || '').trim().toLowerCase();
            const isDupe = matchedPlaceNodes.find(existing => {
                if (existing.id === p.id || existing.id === p.place_id) return true;
                if (pCanon) {
                    const eCanon = (existing.canonical_name || '').trim().toLowerCase();
                    if (eCanon && eCanon === pCanon) return true;
                }
                if (pName) {
                    const eName = (existing.name || '').trim().toLowerCase();
                    if (eName && eName === pName) return true;
                }
                return false;
            });
            if (!isDupe) {
                matchedPlaceNodes.push(p);
            }
        });
        
        // 2. Suodata yritykset käyttäen laajennettua hakutermilista
        const matchedCompanies = allCompanies.filter(c => {
            // Täsmätään ensisijaisesti tagit tarkasti
            if (matchesTags(c.tags, searchTerms)) return true;
            // Muut kentät sallitaan, mutta ne ovat alttiita väärille osumille jos ei varovainen
            return matchesTerms(c.palvelutapa, searchTerms) ||
                   matchesTerms(c.kategoria, searchTerms);
        });

        // V4.5: Sulauteta Supabase entity_tags -pohjaiset yritykset (company_tags)
        if (window._sbTaggedCompanyIds && window._sbTaggedCompanyIds.length > 0) {
            // Kerää tuntemattomien yritysten ID:t Supabase-hakua varten
            const unknownIds = [];
            window._sbTaggedCompanyIds.forEach(sbId => {
                const alreadyIn = matchedCompanies.find(c => String(c.id) === sbId || `company-${c.id}` === sbId);
                if (!alreadyIn) {
                    const fromJson = allCompanies.find(c => String(c.id) === sbId || `company-${c.id}` === sbId);
                    if (fromJson) {
                        matchedCompanies.push({ ...fromJson, source: 'company_tags' });
                    } else {
                        // Tuntematon: lisätään väliaikainen stub ja haetaan nimi myöhemmin
                        matchedCompanies.push({ id: sbId, nimi: sbId, kategoria: '', tags: '', source: 'company_tags', _needsNameFetch: true });
                        unknownIds.push(sbId);
                    }
                }
            });
            // Hae nimet Supabasesta (companies-taulusta) tuntemattomille yrityksille
            if (unknownIds.length > 0 && aiSbClient) {
                try {
                    // Muodosta tai-lauseke: company-313 → external_id eq 'company-313' tai id eq 313
                    const orParts = unknownIds.map(sid => {
                        const numId = sid.replace(/^company-/i, '');
                        return `external_id.eq.${sid},id.eq.${numId}`;
                    }).join(',');
                    const { data: sbCompanyData } = await aiSbClient
                        .from('companies')
                        .select('id, external_id, name, nimi')
                        .or(orParts);
                    if (sbCompanyData && sbCompanyData.length > 0) {
                        sbCompanyData.forEach(c => {
                            const resolvedName = c.name || c.nimi || null;
                            if (!resolvedName) return;
                            // Päivitä jo lisätyn stub-merkinnän nimi
                            const stub = matchedCompanies.find(m =>
                                m._needsNameFetch &&
                                (String(m.id) === String(c.id) ||
                                 String(m.id) === String(c.external_id) ||
                                 `company-${c.id}` === String(m.id))
                            );
                            if (stub) {
                                stub.nimi = resolvedName;
                                delete stub._needsNameFetch;
                            }
                        });
                    }
                } catch(e) {
                    console.warn('Yrityksen nimen haku Supabasesta epäonnistui:', e);
                }
            }
        }

        // Renderöi Paikat (vain jos kontekstuaalinen haku ei jo tehnyt tätä)
        if (!isContextualRendered) {
            const placesContainer = document.getElementById('places-list');
            if (matchedPlaceNodes.length === 0) {
                placesContainer.innerHTML = '<p style="color: var(--text-muted);">Ei paikkoja tällä teemalla.</p>';
            } else {
                const imgMap = await fetchRepresentativeImages(matchedPlaceNodes, aiSbClient);
                const storageBaseUrl = 'https://duxluwyqxvbmkkjzuzkz.supabase.co/storage/v1/object/public/';

                const PLACES_INITIAL2 = 5;
                const placeCards2 = matchedPlaceNodes.map(p => {
                    const url = `tietoa-paikasta.html?id=${encodeURIComponent(p.id)}`;
                    const typeTranslations = {
                        'LANDMARK': 'Nähtävyys',
                        'NATURE': 'Luontokohde',
                        'SERVICE': 'Palvelu',
                        'BUILDING': 'Rakennus',
                        'AREA': 'Alue',
                        'ROUTE': 'Reitti'
                    };
                    const typeName = typeTranslations[p.type] || p.type || 'Paikka';
                    const desc = p.description ? p.description.substring(0, 100) + '...' : '';
                    
                    let imgHtml = '';
                    const imgObj = imgMap[p.id || p.place_id];
                    if (imgObj) {
                        const imgUrl = imgObj.storage_path.startsWith('http') ? imgObj.storage_path : (storageBaseUrl + imgObj.storage_path);
                        const caption = imgObj.alt_text || p.name;
                        imgHtml = `
                            <div class="pswp-trigger" data-src="${imgUrl}" data-caption="${caption}" style="aspect-ratio: 16/9; margin-bottom: 1rem; border-radius: 8px; overflow: hidden; position: relative; cursor: pointer;">
                                <img src="${imgUrl}" alt="${caption}" style="width: 100%; height: 100%; object-fit: cover;">
                                <div style="position: absolute; bottom: 8px; right: 8px; background: rgba(0,0,0,0.6); color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.75rem; display: flex; align-items: center; gap: 4px;">
                                    <span class="iconify" data-icon="material-symbols:zoom-in"></span> Suurenna
                                </div>
                            </div>
                        `;
                    }

                    return `
                        <a href="${url}" class="list-item-card">
                            ${imgHtml}
                            <div style="font-size: 0.8rem; font-weight: 700; color: var(--accent); text-transform: uppercase; margin-bottom: 0.5rem;">📍 ${typeName}</div>
                            <h3 style="margin: 0 0 0.5rem 0; font-family: Outfit, sans-serif; font-size: 1.25rem; color: var(--text-main);">${p.name}</h3>
                            <p style="margin: 0 0 1rem 0; font-size: 0.95rem; color: var(--text-muted);">${desc}</p>
                            <div>
                                <span style="display:inline-block; padding:0.4rem 0.9rem; background:var(--color-forest); color:white; border-radius:50px; font-size:0.85rem; font-weight:700;">Tutustu paikkaan →</span>
                            </div>
                        </a>
                    `;
                });

                const visibleCards2 = placeCards2.slice(0, PLACES_INITIAL2);
                const hiddenCards2 = placeCards2.slice(PLACES_INITIAL2);
                const hiddenId2 = 'places-extra2-' + Date.now();

                let html2 = visibleCards2.join('');
                if (hiddenCards2.length > 0) {
                    html2 += `
                        <div id="${hiddenId2}" style="display:none; grid-column: 1 / -1;">
                            <div style="display: grid; grid-template-columns: inherit; gap: inherit;">
                                ${hiddenCards2.join('')}
                            </div>
                        </div>
                        <div style="grid-column: 1 / -1; text-align: center; margin-top: 0.5rem;">
                            <button id="btn-places-more2-${hiddenId2}"
                                onclick="(function(btn, id){
                                    var el = document.getElementById(id);
                                    var hidden = el.style.display === 'none';
                                    el.style.display = hidden ? 'block' : 'none';
                                    btn.innerHTML = hidden
                                        ? '<span style=\\'margin-right:0.4em;\\'>▲</span> Näytä vähemmän'
                                        : '<span style=\\'margin-right:0.4em;\\'>▼</span> Näytä kaikki ${hiddenCards2.length} lisää';
                                })(this, '${hiddenId2}')"
                                style="display:inline-flex; align-items:center; gap:0.5rem; padding:0.65rem 1.5rem;
                                    background:#f0fdf4; color:#166534; border:2px solid #bbf7d0;
                                    border-radius:50px; font-weight:700; font-size:0.9rem; cursor:pointer;
                                    transition:all 0.2s;">
                                <span style="margin-right:0.4em;">▼</span> Näytä kaikki ${hiddenCards2.length} lisää
                            </button>
                        </div>
                    `;
                }
                placesContainer.innerHTML = html2;
            }
        } // /if (!isContextualRendered) paikat
        
        // Renderöi Yritykset (vain jos kontekstuaalinen haku ei jo tehnyt tätä)
        if (!isContextualRendered) {
            const companiesContainer = document.getElementById('companies-list');
            if (matchedCompanies.length === 0) {
                companiesContainer.innerHTML = '<p style="color: var(--text-muted);">Ei palveluita tällä teemalla.</p>';
            } else {
                matchedCompanies.sort((a,b) => {
                    const aTier = a.subscription_tier || 1;
                    const bTier = b.subscription_tier || 1;
                    return bTier - aTier;
                });

                const generateCompanyHtml = (c) => {
                    const url = `yrityskortti.html?id=${encodeURIComponent(c.id)}`;
                    const rawTags = (c.tags || '').split(',').map(t => t.trim()).filter(t => t.length > 0 && t !== '-');
                    const tagHtml = rawTags.slice(0, 3).map(t => `<span class="tag-pill">${t}</span>`).join('');
                    
                    const tier = c.subscription_tier || 1;
                    const displayIcon = tier >= 3 ? '⭐' : (tier === 2 ? '💎' : '');
                    
                    return `
                        <a href="${url}" class="list-item-card">
                            <div class="card-header-grid">
                                <div>
                                    <h3 style="margin: 0 0 0.25rem 0; font-size: 1.1rem; color: var(--text-main);">${c.nimi} ${displayIcon}</h3>
                                    <div style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 0.75rem;">${c.kategoria || ''}</div>
                                    <div>${tagHtml}</div>
                                </div>
                            </div>
                        </a>
                    `;
                };

                const visibleCompanies = matchedCompanies.slice(0, 5);
                let html = visibleCompanies.map(generateCompanyHtml).join('');
                
                if (matchedCompanies.length > 5) {
                    const moreCount = matchedCompanies.length - 5;
                    html += `
                        <div style="text-align: center; margin-top: 1rem; margin-bottom: 1rem;">
                            <button onclick="document.getElementById('more-companies').style.display='flex'; this.style.display='none';" style="background: transparent; border: 1px solid #cbd5e1; color: #475569; padding: 0.6rem 1.2rem; border-radius: 50px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 0.5rem; transition: all 0.2s;">
                                Näytä ${moreCount} muuta palvelua
                                <span class="iconify" data-icon="material-symbols:expand-more"></span>
                            </button>
                        </div>
                        <div id="more-companies" style="display: none; flex-direction: column; gap: 0;">
                            ${matchedCompanies.slice(5).map(generateCompanyHtml).join('')}
                        </div>
                    `;
                }
                
                html += `
                    <div style="background: #f8fafc; border: 1px dashed #cbd5e1; padding: 1.5rem; border-radius: 12px; margin-top: 1rem; text-align: center;">
                        <h4 style="margin: 0 0 0.5rem 0; color: #475569; font-size: 1.05rem;">Haluatko yrityksesi nousevan paremmin esiin?</h4>
                        <p style="margin: 0 0 1rem 0; font-size: 0.9rem; color: #64748b;">Päivitä yritysprofiiliin ja nouse listan kärkeen logolla ja kuvauksella varustettuna.</p>
                        <a href="kauppa.html" style="display: inline-block; padding: 0.5rem 1.25rem; background: #fff; border: 1px solid #cbd5e1; color: #0f172a; text-decoration: none; border-radius: 50px; font-size: 0.9rem; font-weight: 600;">Lue lisää profiileista</a>
                    </div>
                `;
                companiesContainer.innerHTML = html;
            }
        } // /if (!isContextualRendered) yritykset
        
        // Renderöi Kohtaamiset (Encounters)
        const encountersSection = document.getElementById('encounters-section');
        const encountersContainer = document.getElementById('encounters-list');
        
        if (sbAjankohtainen.length === 0) {
            if (encountersSection) encountersSection.style.display = 'none';
        } else {
            if (encountersSection) encountersSection.style.display = 'block';
            if (encountersContainer) {
                window._encounterMap = window._encounterMap || {};
                encountersContainer.innerHTML = sbAjankohtainen.map(enc => {
                    if (enc.id) window._encounterMap[enc.id] = enc;
                    const dateStr = enc.created_at ? new Date(enc.created_at).toLocaleDateString('fi-FI', { day:'numeric', month:'long', year:'numeric' }) : '';
                    
                    // Valitaan linkki tyypin mukaan
                    let linkUrl = null;
                    let badgeColor = '#10b981';

                    // Suomenkieliset nimet encounter-tyypeille
                    const encounterTypeLabels = {
                        'service_request': '🛠️ Palvelutarve',
                        'sell':            '💰 Myydään',
                        'give':            '🎁 Annetaan',
                        'search':          '🔍 Etsitään',
                        'local_notice':    '📢 Ilmoitus',
                        'need_help':       '🤝 Tarvitsen palvelun',
                        'offer_service':   '🔵 Tarjoan palvelua',
                        'work_and_gigs':   '💼 Työ ja toimeksiannot',
                        'community':       '❤️ Yhteisö',
                        'space_rental':    '🏠 Tilat ja kalusto',
                        'b2b_collab':      '🤝 Yhteistyöhaku',
                        'event_staff':     '🎉 Tapahtumahaku',
                        'high_value':      '💎 Arvotavarat',
                        'lost_and_found':  '🔎 Löytötavarat',
                        'event':           '📅 Tapahtuma',
                        'offer':           '🏷️ Tarjous',
                        'feed_post':       '📰 Julkaisu',
                        'other':           '💬 Ilmoitus',
                        // Yhteisöjulkaisut
                        'MEMORY':      '📖 Muisto',
                        'TIP':         '💡 Vinkki',
                        'PHOTO':       '📷 Kuva',
                        'OBSERVATION': '📍 Havainto',
                        'QUESTION':    '❓ Kysymys'
                    };
                    const encounterTypeColors = {
                        'service_request': '#3b82f6',
                        'sell':            '#eab308',
                        'give':            '#22c55e',
                        'search':          '#a855f7',
                        'local_notice':    '#ef4444',
                        'need_help':       '#22c55e',
                        'offer_service':   '#3b82f6',
                        'work_and_gigs':   '#a855f7',
                        'community':       '#ef4444',
                        'space_rental':    '#14b8a6',
                        'b2b_collab':      '#6366f1',
                        'event_staff':     '#ec4899',
                        'high_value':      '#fbbf24',
                        'event':           '#7c3aed',
                        'offer':           '#f59e0b',
                        'feed_post':       '#3b82f6',
                        'MEMORY':      '#7c3aed',
                        'TIP':         '#059669',
                        'PHOTO':       '#2563eb',
                        'OBSERVATION': '#ea580c',
                        'QUESTION':    '#db2777'
                    };

                    // Raakatekstin suomennos: käytetään type-kenttää ensin, sitten category
                    const rawType = enc.type || enc.category || 'other';
                    let badgeLabel = encounterTypeLabels[rawType]
                        || encounterTypeLabels[(rawType || '').toLowerCase()]
                        || enc.category
                        || '💬 Ilmoitus';
                    badgeColor = encounterTypeColors[rawType] || encounterTypeColors[(rawType || '').toLowerCase()] || '#10b981';

                    // Valitaan linkki tyypin mukaan — kaikki ohjataan suoraan, ei modal-popuppia
                    linkUrl = '';
                    if (enc.type === 'feed_post') {
                        linkUrl = `index.html?item=${enc.id}&feed=open`;
                    } else if (enc.type === 'offer') {
                        linkUrl = `kohdekortti.html?offer=${enc.id}`;
                    } else {
                        linkUrl = `ilmoituskortti.html?id=${enc.id}`;
                    }

                    const photoHtml = enc.photo_url ? `
                        <div style="width:100%;overflow:hidden;border-radius:8px 8px 0 0;background:#f8fafc;margin-bottom:0.75rem;display:flex;justify-content:center;align-items:center;">
                            <img src="${enc.photo_url}" alt="" style="width:100%;height:auto;max-height:500px;object-fit:contain;display:block;margin:0 auto;" loading="lazy" onerror="this.closest('div').style.display='none'">
                        </div>` : '';

                    const pdfHtml = enc.pdf_url ? `
                        <div style="margin-top:0.5rem;">
                            <span onclick="event.preventDefault(); event.stopPropagation(); window.open('${enc.pdf_url}', '_blank');" style="display:inline-flex;align-items:center;gap:4px;font-size:0.8rem;color:#7c3aed;font-weight:600;padding:3px 8px;background:#f3f0ff;border-radius:6px;border:1px solid #ddd6fe;cursor:pointer;">
                                📄 ${enc.pdf_name || 'Avaa PDF'}
                            </span>
                        </div>` : '';

                    const rawTitle = enc.title || enc.description || 'Julkaisu';
                    const displayTitle = rawTitle.substring(0, 120) + (rawTitle.length > 120 ? '...' : '');
                    const rawDesc = enc.description && enc.description !== enc.title ? enc.description.trim() : '';
                    const shortDesc = rawDesc ? rawDesc.substring(0, 120) + (rawDesc.length > 120 ? '...' : '') : '';

                    const metaParts = [
                        enc.publisher_name ? `🏢 ${enc.publisher_name}` : '',
                        enc.location_name ? `📍 ${enc.location_name}` : '',
                        dateStr ? `📅 ${dateStr}` : ''
                    ].filter(Boolean);

                    return `
                        <a href="${linkUrl}" class="list-item-card" style="border-left: 3px solid ${badgeColor};">
                            ${photoHtml}
                            <div style="font-size:0.8rem;font-weight:700;color:${badgeColor};text-transform:uppercase;margin-bottom:0.35rem;letter-spacing:0.5px;">
                                ${badgeLabel}
                            </div>
                            <h3 style="margin:0 0 0.4rem 0;font-family:Outfit,sans-serif;font-size:1.1rem;color:var(--text-main);line-height:1.35;">${displayTitle}</h3>
                            ${shortDesc ? `<p style="margin:0 0 0.5rem 0;font-size:0.9rem;color:var(--text-muted);line-height:1.5;">${shortDesc}</p>` : ''}
                            ${metaParts.length > 0 ? `<div style="font-size:0.82rem;color:var(--text-muted);margin-bottom:0.5rem;">${metaParts.join(' · ')}</div>` : ''}
                            ${pdfHtml}
                            <div style="margin-top:0.65rem;">
                                <span style="display:inline-block;padding:0.3rem 0.8rem;background:${badgeColor};color:white;border-radius:50px;font-size:0.8rem;font-weight:700;">Tutustu &rarr;</span>
                            </div>
                        </a>
                    `;
                }).join('');
            }
        }
        // Renderöi Tapahtumat – suodatettu kohteet.json:n event-tyypeistä
        const eventsContainer = document.getElementById('events-list');
        if (matchedEvents.length === 0) {
            eventsContainer.innerHTML = '<p style="color: var(--text-muted);">Ei tapahtumia tällä teemalla.</p>';
        } else {
            eventsContainer.innerHTML = matchedEvents.map(e => {
                const eventData = e.event || {};
                const dateStr = eventData.startDate ? new Date(eventData.startDate).toLocaleDateString('fi-FI', { day:'numeric', month:'long', year:'numeric' }) : '';
                const venue = eventData.venue || (e.location && e.location.municipality) || '';
                const ticketUrl = eventData.ticketUrl || '';
                const img = (e.images && e.images[0]) || '';
                const desc = (e.shortDescription || e.description || '').substring(0, 110);
                
                return `
                    <a href="tietoa-paikasta.html?id=${encodeURIComponent(e.id)}" class="list-item-card">
                        ${img ? `<div style="width:100%;overflow:hidden;border-radius:10px;margin-bottom:0.75rem;background:#f8fafc;display:flex;justify-content:center;align-items:center;"><img src="${img}" alt="${e.name}" style="width:100%;height:auto;max-height:480px;object-fit:contain;display:block;margin:0 auto;"></div>` : ''}
                        <div style="font-size:0.8rem;font-weight:700;color:#7c3aed;text-transform:uppercase;margin-bottom:0.35rem;">🎉 Tapahtuma${dateStr ? ' · ' + dateStr : ''}</div>
                        <h3 style="margin:0 0 0.4rem 0;font-family:Outfit,sans-serif;font-size:1.1rem;color:var(--text-main);">${e.name}</h3>
                        ${venue ? `<div style="font-size:0.85rem;color:var(--text-muted);margin-bottom:0.4rem;">📍 ${venue}</div>` : ''}
                        <p style="margin:0;font-size:0.9rem;color:var(--text-muted);">${desc}${desc.length >= 110 ? '...' : ''}</p>
                        ${ticketUrl ? `<div style="margin-top:0.75rem;"><span style="display:inline-block;padding:0.3rem 0.8rem;background:#7c3aed;color:white;border-radius:50px;font-size:0.8rem;font-weight:700;">Liput &rarr;</span></div>` : ''}
                    </a>
                `;
            }).join('');
        }
        
        // V2.8 Ladataan Teeman Media (Hero + Kuvat/Videot)
        // place_media on AI Supabase -kannassa (aiSbClient)
        if (aiSbClient) {
            try {
                const { data: themeData } = await aiSbClient.rpc('get_theme_dashboard', { p_tag_id: searchTag });
                let heroSet = false;
                if (themeData && themeData.media && themeData.media.length > 0) {
                    const heroMedia = themeData.media.find(m => m.usage === 'HERO' && m.media_type === 'IMAGE');
                    if (heroMedia && heroMedia.imagekit_path) {
                        const heroSection = document.getElementById('theme-hero');
                        if (heroSection) {
                            // Ylikirjoittaa HTML:n paikallisen fallback-kuvan
                            heroSection.style.backgroundImage = `url('${heroMedia.imagekit_path}')`;
                            heroSection.style.backgroundSize = 'cover';
                            heroSection.style.backgroundPosition = 'center';
                            heroSet = true;
                        }
                    }
                    
                    const galleryMedia = themeData.media.filter(m => m.id !== (themeData.media.find(m2 => m2.usage === 'HERO' && m2.media_type === 'IMAGE') || {}).id);
                    if (galleryMedia.length > 0) {
                        renderThemeGallery(galleryMedia);
                    }
                }
                // Fallback: aseta satunnainen paikallinen kuva jos ImageKit-kuvaa ei ole
                if (!heroSet && window.heroFallbackImages && window.heroFallbackImages.length > 0) {
                    const heroSection = document.getElementById('theme-hero');
                    if (heroSection) {
                        const idx = Math.floor(Math.random() * window.heroFallbackImages.length);
                        heroSection.style.backgroundImage = `url('${window.heroFallbackImages[idx]}')`;
                    }
                }
            } catch (err) {
                console.error('Virhe teemamedian latauksessa', err);
                // Fallback virhetilanteessa
                if (window.heroFallbackImages && window.heroFallbackImages.length > 0) {
                    const heroSection = document.getElementById('theme-hero');
                    if (heroSection) {
                        const idx = Math.floor(Math.random() * window.heroFallbackImages.length);
                        heroSection.style.backgroundImage = `url('${window.heroFallbackImages[idx]}')`;
                    }
                }
            }
        } else {
            // Ei Supabase-yhteyttä – aseta fallback heti
            if (window.heroFallbackImages && window.heroFallbackImages.length > 0) {
                const heroSection = document.getElementById('theme-hero');
                if (heroSection) {
                    const idx = Math.floor(Math.random() * window.heroFallbackImages.length);
                    heroSection.style.backgroundImage = `url('${window.heroFallbackImages[idx]}')`;
                }
            }
        }

      // Lataa kaikki sisältö
      document.getElementById('loading-spinner').style.display = 'none';
        document.getElementById('theme-content').style.display = 'block';

        // Lataa Mixonet-teeman tiedot ja verkosto rinnakkain (ei estä muuta renderöintiä)
        loadMixonetThemeContext(searchTag);
        loadThemeRoutes(searchTag);
        renderKnowledgeCardsForContext(searchTag, null, searchTag, null, null);

        // Piilota paikat/tapahtumat-osio jos tyhjä
        // (ei piiloteta jos kontekstuaalinen haku jo näytti tuloksia)
        const placesSection = document.getElementById('places-section');
        if (placesSection && matchedPlaceNodes.length === 0 && !isContextualRendered) {
            placesSection.style.display = 'none';
        }
        const eventsSection = document.getElementById('events-section');
        if (eventsSection && matchedEvents.length === 0) {
            eventsSection.style.display = 'none';
        }
        
    } catch (e) {
        console.error("Virhe ladattaessa teemadataa:", e);
        document.getElementById('loading-spinner').style.display = 'none';
        document.getElementById('error-message').style.display = 'flex';
    }
});

// ── TIETOKORTTI-LOGIIKKA TEEMOILLE (Artikkeli-esitteet) ──
async function renderKnowledgeCardsForContext(tagId, placeId, tagName, placeName, altPlaceId) {
    const section = document.getElementById('knowledge-cards-section');
    const list = document.getElementById('knowledge-cards-list');
    const countBadge = document.getElementById('knowledge-cards-count');
    if (!section || !list) return;

    try {
        const db = window.LaukaaSupabase || aiSbClient;
        if (!db) return;

        const catSlug = String(tagId || tagName || '').toLowerCase().trim();

        async function resolveGoToLocalTargetsForPosts(client, postList, fallbackPlaceId) {
            const goToLocalIds = new Set();
            if (!client || !Array.isArray(postList) || postList.length === 0) return goToLocalIds;

            const postIds = Array.from(new Set(postList.map(p => p && p.id).filter(Boolean)));
            const pubByPost = new Map();
            try {
                if (postIds.length > 0) {
                    const { data: pubRows } = await client
                        .from('content_publications')
                        .select('content_id, site_id, is_primary')
                        .eq('content_kind', 'POST')
                        .eq('status', 'PUBLISHED')
                        .in('content_id', postIds);
                    (pubRows || []).forEach(r => {
                        const list = pubByPost.get(r.content_id) || [];
                        list.push(r);
                        pubByPost.set(r.content_id, list);
                    });
                }
            } catch (e) { console.debug('content_publications check:', e); }

            const placeById = new Map();
            try {
                const { data: allPlaces } = await client
                    .from('places')
                    .select('id, place_id, municipality, parent_place_id')
                    .limit(2000);
                (allPlaces || []).forEach(pl => {
                    if (pl.id) placeById.set(String(pl.id).toLowerCase(), pl);
                    if (pl.place_id) placeById.set(String(pl.place_id).toLowerCase(), pl);
                });
            } catch (e) { console.debug('places municipality check:', e); }

            const resolveMuni = (pRef) => {
                let curKey = String(pRef || '').trim().toLowerCase();
                const visited = new Set();
                for (let i = 0; i < 6 && curKey; i++) {
                    if (visited.has(curKey)) break;
                    visited.add(curKey);
                    const pl = placeById.get(curKey);
                    if (!pl) break;
                    if (pl.municipality && String(pl.municipality).trim()) {
                        return String(pl.municipality).trim().toLowerCase();
                    }
                    curKey = pl.parent_place_id ? String(pl.parent_place_id).trim().toLowerCase() : '';
                }
                return '';
            };

            postList.forEach(p => {
                if (!p || !p.id) return;
                const pubs = pubByPost.get(p.id) || [];
                if (pubs.length > 0) {
                    const primary = pubs.find(x => x.is_primary);
                    if (primary) {
                        if (primary.site_id === 'GOTOLOCAL') goToLocalIds.add(p.id);
                        return;
                    }
                    if (pubs.some(x => x.site_id === 'GOTOLOCAL') && !pubs.some(x => x.site_id === 'LAUKAAINFO')) {
                        goToLocalIds.add(p.id);
                        return;
                    }
                }
                const muni = resolveMuni(p.place_id || fallbackPlaceId);
                if (muni && muni !== 'laukaa') {
                    goToLocalIds.add(p.id);
                }
            });

            return goToLocalIds;
        }

        // Selvitetään validi paikka-UUID
        let validPlaceUuid = null;
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (placeId && uuidRegex.test(placeId)) {
            validPlaceUuid = placeId;
        } else if (altPlaceId && uuidRegex.test(altPlaceId)) {
            validPlaceUuid = altPlaceId;
        }

        let posts = [];

        // 1. Kokeillaan uutta teemakategoria-RPC:tä (get_content_for_theme_category)
        try {
            const { data: rpcPosts, error: rpcErr } = await db.rpc('get_content_for_theme_category', {
                p_category_slug: catSlug,
                p_place_id: validPlaceUuid,
                p_limit: 30
            });
            if (!rpcErr && rpcPosts && rpcPosts.length > 0) {
                posts = rpcPosts;
            }
        } catch (rpcEx) {
            console.debug('get_content_for_theme_category fallback:', rpcEx);
        }

        // 2. Jos RPC ei palauttanut (tai kategoria ei vielä kategoriapuussa), käytetään suoraa kyselyä
        if (posts.length === 0) {
            let query = db
                .from('posts')
                .select('id, title, description, content, image_url, place_id, target_id, target_type, type, link, website_url, publisher_name, tags, created_at, published_at')
                .in('type', ['INFO', 'knowledge', 'article']);

            const placeConds = [];
            if (validPlaceUuid) {
                placeConds.push(`place_id.eq.${validPlaceUuid}`);
                placeConds.push(`target_id.eq.${validPlaceUuid}`);
            }

            if (catSlug) {
                query = query.contains('tags', [catSlug]);
            }
            if (placeConds.length > 0) {
                query = query.or(placeConds.join(','));
            }

            const { data: fetchedPosts } = await query
                .or('status.eq.published,status.eq.APPROVED,status.is.null')
                .order('created_at', { ascending: false })
                .limit(20);

            if (fetchedPosts && fetchedPosts.length > 0) {
                posts = fetchedPosts;
            }
        }

        // 3. Renderöidään alikategoriapillerit (jos teemalla on alikategorioita)
        try {
            const { data: parentCat } = await db
                .from('theme_categories')
                .select('id, slug, name')
                .eq('slug', catSlug)
                .maybeSingle();

            const existingBar = document.getElementById('knowledge-subcategories-bar');
            if (parentCat) {
                const { data: subcats } = await db
                    .from('theme_categories')
                    .select('slug, name, icon')
                    .eq('parent_id', parentCat.id)
                    .order('sort_order', { ascending: true });

                if (subcats && subcats.length > 0) {
                    let barEl = existingBar;
                    if (!barEl) {
                        barEl = document.createElement('div');
                        barEl.id = 'knowledge-subcategories-bar';
                        barEl.style.cssText = 'display:flex; flex-wrap:wrap; gap:0.5rem; margin-bottom:1.25rem;';
                        list.parentNode.insertBefore(barEl, list);
                    }
                    const placeParamStr = placeName ? `&place=${encodeURIComponent(placeName)}` : (validPlaceUuid ? `&place=${encodeURIComponent(validPlaceUuid)}` : '');
                    barEl.innerHTML = `
                        <a href="teema.html?theme=${encodeURIComponent(catSlug)}${placeParamStr}" 
                           style="display:inline-flex; align-items:center; gap:0.35rem; padding:0.35rem 0.85rem; border-radius:9999px; font-size:0.85rem; font-weight:700; text-decoration:none; background:var(--primary); color:white; box-shadow:0 1px 3px rgba(0,0,0,0.1);">
                            Kaikki
                        </a>
                    ` + subcats.map(sc => `
                        <a href="teema.html?theme=${encodeURIComponent(sc.slug)}${placeParamStr}" 
                           style="display:inline-flex; align-items:center; gap:0.35rem; padding:0.35rem 0.85rem; border-radius:9999px; font-size:0.85rem; font-weight:600; text-decoration:none; background:white; color:var(--text-main); border:1px solid #e2e8f0; transition:all 0.15s;"
                           onmouseover="this.style.borderColor='var(--primary)';this.style.color='var(--primary)'"
                           onmouseout="this.style.borderColor='#e2e8f0';this.style.color='var(--text-main)'">
                            <span class="iconify" data-icon="${sc.icon || 'material-symbols:label-outline'}"></span>
                            ${sc.name}
                        </a>
                    `).join('');
                    if (window.Iconify) window.Iconify.scan(barEl);
                    barEl.style.display = 'flex';
                } else if (existingBar) {
                    existingBar.style.display = 'none';
                }
            } else if (existingBar) {
                existingBar.style.display = 'none';
            }
        } catch (scErr) {
            console.debug('Alikategorioiden haku:', scErr);
        }

        // 4. Renderöidään kortit
        if (posts && posts.length > 0) {
            const goToLocalPostIds = await resolveGoToLocalTargetsForPosts(db, posts, validPlaceUuid || placeId);
            if (countBadge) countBadge.textContent = posts.length;
            list.innerHTML = posts.map(post => {
                const title = post.title || 'Nimetön tietokortti';
                const lead = post.description || '';
                
                // Määritetään sisältöpohja
                let tType = (post.target_type || post.type || 'Yleistieto').toUpperCase();
                if (post.link) {
                    try {
                        const parsed = JSON.parse(post.link);
                        if (parsed && parsed.template_type) tType = String(parsed.template_type).toUpperCase();
                    } catch (_) {}
                }
                const templateLabelMap = {
                    'GENERAL': 'Yleistieto',
                    'GUIDE': 'Opas / Reittiohje',
                    'HISTORY': 'Historia / Perintö',
                    'INTRO': 'Kohteen esittely',
                    'STORY': 'Tarina / Muistelu'
                };
                const template = post.matched_category_name || templateLabelMap[tType] || 'Tietokortti';

                const dateStr = post.published_at || post.created_at
                    ? new Date(post.published_at || post.created_at).toLocaleDateString('fi-FI')
                    : '';
                const imgHtml = post.image_url
                    ? `<img src="${encodeURI(post.image_url)}" alt="${title.replace(/"/g, '&quot;')}" style="width:100%; height:160px; object-fit:cover; display:block;" onerror="this.style.display='none'">`
                    : '';

                const cardUrl = goToLocalPostIds.has(post.id)
                    ? `https://gotolocal.net/tietokortti/${encodeURIComponent(post.id)}`
                    : `tietokortti.html?id=${encodeURIComponent(post.id)}&place=${encodeURIComponent(placeId || altPlaceId || '')}&theme=${encodeURIComponent(tagId || '')}`;

                return `
                    <a href="${cardUrl}" class="list-item-card" style="display:flex; flex-direction:column; background:white; border-radius:12px; border:1px solid #e2e8f0; overflow:hidden; text-decoration:none; color:inherit; box-shadow:0 2px 6px rgba(0,0,0,0.04); transition:transform 0.2s, box-shadow 0.2s;" onmouseover="this.style.transform='translateY(-2px)';this.style.boxShadow='0 8px 20px rgba(0,0,0,0.08)'" onmouseout="this.style.transform='none';this.style.boxShadow='0 2px 6px rgba(0,0,0,0.04)'">
                        ${imgHtml}
                        <div style="padding:1.15rem; flex:1; display:flex; flex-direction:column;">
                            <div style="display:flex; align-items:center; gap:0.4rem; margin-bottom:0.4rem; flex-wrap:wrap;">
                                <span style="font-size:0.75rem; font-weight:800; color:var(--primary); text-transform:uppercase; background:var(--primary-light); padding:2px 8px; border-radius:50px;">
                                    📖 ${template}
                                </span>
                                ${post.publisher_name ? `<span style="font-size:0.75rem; color:var(--text-light);">${post.publisher_name}</span>` : ''}
                            </div>
                            <h3 style="margin:0 0 0.45rem 0; font-family:Outfit,sans-serif; font-size:1.15rem; font-weight:700; color:var(--text-main); line-height:1.35;">
                                ${title}
                            </h3>
                            ${lead ? `
                                <p style="margin:0 0 0.9rem 0; font-size:0.88rem; color:var(--text-muted); line-height:1.5; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden;">
                                    ${lead}
                                </p>` : ''}
                            <div style="margin-top:auto; display:flex; align-items:center; justify-content:space-between; padding-top:0.6rem; border-top:1px solid #f1f5f9;">
                                <span style="font-size:0.8rem; color:var(--text-light); font-weight:500;">
                                    ${dateStr}
                                </span>
                                <span style="display:inline-flex; align-items:center; gap:0.25rem; font-size:0.85rem; font-weight:700; color:var(--primary);">
                                    Lue tietokortti →
                                </span>
                            </div>
                        </div>
                    </a>
                `;
            }).join('');
            section.style.display = 'block';
        } else {
            section.style.display = 'none';
        }
    } catch (err) {
        console.warn('Virhe ladattaessa tietokortteja:', err);
        section.style.display = 'none';
    }
}

// ── REITTILOGIIKKA TEEMOILLE (059C – get_content_for_context RPC) ──
async function loadThemeRoutes(themeName) {
    if (!aiSbClient) return;

    try {
        // 1. Haetaan tietokannan varsinainen tags.tag_id (ei pelkkä teemanimi)
        let resolvedTagId = null;
        if (themeName) {
            const raw = String(themeName).trim();
            try {
                const { data: tagRow } = await aiSbClient
                    .from('tags')
                    .select('tag_id')
                    .or(`tag_id.eq.${raw},name.ilike.${raw}`)
                    .limit(1)
                    .maybeSingle();

                if (tagRow && tagRow.tag_id) {
                    resolvedTagId = tagRow.tag_id;
                }
            } catch (tagErr) {
                console.debug('[ThemeRoutes] Tagin validointivirhe:', tagErr?.message);
            }
            if (!resolvedTagId && raw) {
                resolvedTagId = raw;
            }
        }

        if (!resolvedTagId) {
            console.warn('[ThemeRoutes] Kelvollista tag_id-tunnistetta ei löytynyt, ohitetaan reittihaku.');
            return;
        }

        let routes = [];
        let rpcSuccess = false;

        // 2. Ensisijainen haku: get_content_for_context RPC
        try {
            const { data: rpcData, error: rpcErr } = await aiSbClient.rpc('get_content_for_context', {
                p_mode: 'THEME',
                p_tag_id: resolvedTagId,
                p_types: ['route'],
                p_limit: 20
            });

            if (rpcErr) {
                console.warn('[ThemeRoutes] get_content_for_context RPC-virhe, aktivoidaan tekninen varalogiikka:', rpcErr);
            } else {
                rpcSuccess = true;
                // RPC on ensisijainen totuus: jos tulosjoukko on tyhjä, osiota ei näytetä
                routes = (rpcData || []).map(r => ({
                    id: r.content_id,
                    title: r.title,
                    description: r.description,
                    visibility: 'public',
                    category: 'Reitti',
                    distance_meters: null
                }));
            }
        } catch (rpcExc) {
            console.warn('[ThemeRoutes] get_content_for_context poikkeus, aktivoidaan tekninen varalogiikka:', rpcExc);
        }

        // 3. Tekninen varalogiikka (sallitaan VAIN jos RPC epäonnistui tekniseen virheeseen)
        // Huom: ei palauteta mielivaltaista category-merkkijonovertailua, rajataan vain julkisiin
        if (!rpcSuccess) {
            const { data: directRoutes } = await aiSbClient
                .from('routes')
                .select('id, place_id, title, description, visibility, category, distance_meters')
                .eq('theme_id', resolvedTagId)
                .or('visibility.eq.public,visibility.eq.PUBLIC,visibility.is.null');

            let junctionRoutes = [];
            try {
                const { data: jData } = await aiSbClient
                    .from('content_contexts')
                    .select('route_id, routes!inner(id, place_id, title, description, visibility, category, distance_meters)')
                    .eq('tag_id', resolvedTagId)
                    .not('route_id', 'is', null)
                    .or('routes.visibility.eq.public,routes.visibility.eq.PUBLIC,routes.visibility.is.null');
                if (jData) {
                    junctionRoutes = jData.map(j => j.routes).filter(Boolean);
                }
            } catch (e) {}

            const routeMap = new Map();
            (directRoutes || []).forEach(r => routeMap.set(r.id, r));
            junctionRoutes.forEach(r => routeMap.set(r.id, r));
            routes = Array.from(routeMap.values());
        }

        if (!routes || routes.length === 0) return;

        // 4. Renderöinti (säilytetty 1:1 ennallaan)
        let routesSection = document.getElementById('routes-section');
        if (!routesSection) {
            const placesSection = document.getElementById('places-section');
            if (placesSection) {
                const sectionHtml = `
                <section id="routes-section" class="container" style="margin-top: 3rem;">
                    <h2 class="section-title"><span class="iconify" data-icon="material-symbols:directions-walk"></span> Kokemuspolut</h2>
                    <p style="color: var(--text-muted); margin-bottom: 1.5rem;">Koe ${themeName} reiteillä ja elämyspoluilla.</p>
                    <div id="theme-routes-list" style="display: flex; flex-direction: column; gap: 1rem;"></div>
                    <a href="#" style="display: inline-block; margin-top: 1.5rem; font-weight: 600; color: #059669; text-decoration: none;">Näytä kaikki &rarr;</a>
                </section>`;
                placesSection.insertAdjacentHTML('beforebegin', sectionHtml);
                routesSection = document.getElementById('routes-section');
            }
        }

        const routesList = document.getElementById('theme-routes-list');
        if (routesList) {
            routesList.innerHTML = routes.map(r => {
                const isPrivate = r.visibility === 'private';
                const distStr = r.distance_meters ? `${(r.distance_meters / 1000).toFixed(1).replace('.', ',')} km` : '';
                return `
                <a href="reitti.html?id=${r.id}" style="text-decoration: none; color: inherit; display: block; background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); padding: 1rem; transition: transform 0.2s; border-left: 3px solid ${isPrivate ? '#e11d48' : '#059669'};" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='none'">
                    <div style="font-weight: 700; color: #1e293b; margin-bottom: 0.25rem;">${isPrivate ? '🔒 ' : ''}${r.title}</div>
                    <div style="font-size: 0.85rem; color: #64748b;">${distStr ? distStr + ' &middot; ' : ''}${r.category || 'Reitti'}</div>
                </a>`;
            }).join('');
        }

    } catch(e) {
        console.warn('Reittien lataus teemasivulla epäonnistui', e);
    }
}

function renderThemeGallery(media) {
    const contentArea = document.getElementById('theme-content');
    if (!contentArea) return;
    
    // Create section
    const section = document.createElement('section');
    section.className = 'content-section';
    section.style.cssText = 'padding: 4rem 1.5rem; background: #fff; border-top: 1px solid #eaeaea;';
    
    const container = document.createElement('div');
    container.className = 'section-container';
    container.style.cssText = 'max-width: 1200px; margin: 0 auto;';
    
    container.innerHTML = `<h2 class="section-title" style="margin-bottom: 2rem; font-size: 1.8rem; color: var(--color-forest);">Teemaan liittyvä media</h2>`;
    
    const grid = document.createElement('div');
    grid.style.cssText = 'display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1.5rem;';
    
    media.forEach(item => {
        const card = document.createElement('div');
        card.style.cssText = 'border-radius: 12px; overflow: hidden; background: #f8fafc; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); position: relative; aspect-ratio: 16/9;';
        
        if (item.media_type === 'IMAGE') {
            card.innerHTML = `<img src="${item.imagekit_path}" alt="${item.title || 'Teemakuva'}" style="width: 100%; height: 100%; object-fit: cover;" loading="lazy">`;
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
    const hero = document.getElementById('theme-hero');
    if (hero && hero.nextSibling) {
        contentArea.insertBefore(section, hero.nextSibling);
    } else {
        contentArea.appendChild(section);
    }
}

// =============================================================================
// LÄHITEEMA – Kontekstuaalinen teemafunktio (V3.8)
// Käytetään kun URL:ssa on ?tag=X&place_id=Y
// Hakee datan suoraan get_contextual_theme_dashboard RPC:stä.
// Normaali loadNormalTheme() (vanha DOMContentLoaded-logiikka) pysyy koskemattomana.
// =============================================================================
async function loadContextualTheme(tagParam, placeId) {
    const safeHtml = (str) => String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Näytä latausikoni heti
    const spinner = document.getElementById('loading-spinner');
    const content = document.getElementById('theme-content');
    if (spinner) spinner.style.display = 'flex';
    if (content) content.style.display = 'none';

    try {
        if (!aiSbClient) throw new Error('Supabase-client ei saatavilla');

        // 1. Hae paikan nimi ja todellinen UUID otsikkoa ja kyselyjä varten
        let placeName = placeId;
        let resolvedPlaceId = placeId;
        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        try {
            let placeQuery = aiSbClient.from('places').select('id, place_id, name, canonical_name');
            if (UUID_REGEX.test(String(placeId).trim())) {
                placeQuery = placeQuery.or(`place_id.eq.${placeId},id.eq.${placeId}`);
            } else {
                placeQuery = placeQuery.or(`canonical_name.ilike.${placeId},name.ilike.${placeId}`);
            }
            const { data: placeRow } = await placeQuery.limit(1).maybeSingle();
            if (placeRow) {
                resolvedPlaceId = placeRow.place_id || placeRow.id || placeId;
                placeName = placeRow.name || placeRow.canonical_name || placeId;
            }
        } catch(e) { console.debug('Paikkatunnisteen selvitys epäonnistui:', e); }

        // 2. Selvitä todellinen tag_id (slug voi erota näyttönimestä)
        const tagLower = tagParam.toLowerCase().trim();
        let actualTagId = tagLower;
        let tagDisplayName = tagParam.replace(/--+/g, ' & ').replace(/-/g, ' ');
        tagDisplayName = tagDisplayName.charAt(0).toUpperCase() + tagDisplayName.slice(1);
        try {
            const { data: tagRow } = await aiSbClient
                .from('tags')
                .select('tag_id, name')
                .or(`tag_id.eq.${tagLower},name.ilike.${tagLower}`)
                .limit(1)
                .single();
            if (tagRow) {
                actualTagId = tagRow.tag_id;
                tagDisplayName = tagRow.name || tagDisplayName;
            }
        } catch(e) { /* Jatketaan tagParam:lla */ }

        // 3. Päivitä otsikko muotoon "Paikka · Teema" heti
        const themeNameEl = document.getElementById('theme-name');
        if (themeNameEl) themeNameEl.textContent = `${placeName} · ${tagDisplayName}`;

        // 3b. Lisää paikkaan takaisin -linkki (breadcrumb) otsikon yläpuolelle
        const heroContent = document.querySelector('.hero-content');
        if (heroContent && !document.getElementById('ctx-place-backlink')) {
            const backLink = document.createElement('a');
            backLink.id = 'ctx-place-backlink';
            backLink.href = `tietoa-paikasta.html?id=${encodeURIComponent(resolvedPlaceId || placeId)}`;
            backLink.style.cssText = 'display:inline-flex;align-items:center;gap:0.35rem;font-size:0.9rem;font-weight:600;color:rgba(255,255,255,0.85);text-decoration:none;margin-bottom:0.5rem;transition:color 0.2s;';
            backLink.onmouseover = () => backLink.style.color = '#fff';
            backLink.onmouseout = () => backLink.style.color = 'rgba(255,255,255,0.85)';
            backLink.innerHTML = `← ${safeHtml(placeName)}`;
            heroContent.insertBefore(backLink, heroContent.firstChild);
        }

        // 4. Kutsu kontekstuaalista RPC:tä
        let dashboard = null;
        try {
            const { data: dbData, error: rpcError } = await aiSbClient.rpc(
                'get_contextual_theme_dashboard',
                { p_tag_id: actualTagId, p_place_id: resolvedPlaceId }
            );
            if (!rpcError && dbData) dashboard = dbData;
        } catch(rpcEx) {
            console.warn('get_contextual_theme_dashboard epäonnistui:', rpcEx);
        }

        // 5. Renderöi Hero-kuva
        const media = dashboard?.media || [];
        const heroImg = media.find(m => m.media_type === 'IMAGE' && m.usage === 'HERO')
            || media.find(m => m.media_type === 'IMAGE');
        if (heroImg?.imagekit_path) {
            const heroSection = document.getElementById('place-hero') || document.querySelector('.hero-section');
            if (heroSection) {
                heroSection.style.backgroundImage = `url('${heroImg.imagekit_path}')`;
                heroSection.style.backgroundSize = 'cover';
                heroSection.style.backgroundPosition = 'center';
            }
        }

        // 6. Aseta kuvailuteksti ja linkki koko Laukaan teemaan
        const subtitleEl = document.getElementById('theme-subtitle');
        if (subtitleEl) {
            subtitleEl.innerHTML = `Tutustu teemaan ${safeHtml(tagDisplayName.toLowerCase())} alueella ${safeHtml(placeName)}. <a href="teema.html?tag=${encodeURIComponent(tagParam)}" style="color:#fff;text-decoration:underline;font-weight:700;margin-left:6px;">Katso kaikki kohteet koko Laukaassa →</a>`;
            subtitleEl.style.display = 'block';
        }

        // 6b. Renderöi TIETOKORTIT (Artikkeli-esitteet)
        await renderKnowledgeCardsForContext(actualTagId, resolvedPlaceId, tagDisplayName, placeName, placeId);

        // 7. Renderöi KOHTEET
        // RPC palauttaa sub_places (tai places). Jos suoria alikohteita ei ole, haetaan rinnakkaiset teemakohteet theme_places-taulusta.
        let places = dashboard?.sub_places || dashboard?.places || [];
        const placesSection = document.getElementById('places-section');
        const placesList = document.getElementById('places-list');
        const placesTitle = document.getElementById('places-section-title');

        if (places.length === 0) {
            try {
                const { data: tpRows } = await aiSbClient
                    .from('theme_places')
                    .select('place_id, places(id, place_id, name, canonical_name, type, description)')
                    .eq('tag_id', actualTagId)
                    .neq('place_id', placeId)
                    .limit(16);

                if (tpRows && tpRows.length > 0) {
                    places = tpRows
                        .map(r => r.places)
                        .filter(Boolean);
                    if (placesTitle) {
                        placesTitle.textContent = `Muut teeman kohteet Laukaassa (${places.length})`;
                    }
                }
            } catch (fbErr) {
                console.warn('Fallback teemakohteille epäonnistui:', fbErr);
            }
        }

        if (placesList) {
            if (places.length === 0) {
                if (placesSection) placesSection.style.display = 'none';
            } else {
                placesList.innerHTML = places.map(p => {
                    const displayName = p.canonical_name || p.name || p.place_id || '';
                    const desc = p.description ? p.description.substring(0, 100) + '...' : '';
                    const typeLabel = { LANDMARK: 'Nähtävyys', NATURE: 'Luontokohde', SERVICE: 'Palvelu', BUILDING: 'Rakennus', AREA: 'Alue', ATTRACTION: 'Nähtävyys' }[p.type] || p.type || 'Paikka';
                    const ctx = p.theme_context || {};
                    const ctxBadge = (ctx.media > 0 || ctx.observations > 0)
                        ? `<span style="font-size:0.75rem;background:#e0f2fe;color:#0369a1;padding:2px 8px;border-radius:50px;margin-left:6px;">${ctx.media > 0 ? '📷 '+ctx.media : ''}${ctx.media > 0 && ctx.observations > 0 ? ' · ' : ''}${ctx.observations > 0 ? '👁 '+ctx.observations : ''}</span>`
                        : '';
                    return `
                        <a href="tietoa-paikasta.html?id=${encodeURIComponent(p.id || p.place_id)}" class="list-item-card">
                            <div style="font-size:0.8rem;font-weight:700;color:var(--accent);text-transform:uppercase;margin-bottom:0.35rem;">📍 ${safeHtml(typeLabel)}${ctxBadge}</div>
                            <h3 style="margin:0 0 0.4rem 0;font-family:Outfit,sans-serif;font-size:1.15rem;color:var(--text-main);">${safeHtml(displayName)}</h3>
                            ${desc ? `<p style="margin:0 0 0.75rem 0;font-size:0.9rem;color:var(--text-muted);">${safeHtml(desc)}</p>` : ''}
                            <span style="display:inline-block;padding:0.35rem 0.9rem;background:var(--color-forest);color:white;border-radius:50px;font-size:0.82rem;font-weight:700;">Tutustu paikkaan →</span>
                        </a>`;
                }).join('');
                if (placesSection) placesSection.style.display = 'block';
            }
        }

        // 7.5 Renderöi TOIMIJAT (Yritykset/Toimijat)
        const companiesSection = document.getElementById('companies-section');
        const companiesList = document.getElementById('companies-list');
        const actors = dashboard?.actors || [];
        if (actors.length > 0) {
            if (companiesList) {
                companiesList.innerHTML = actors.map(actor => {
                    const displayName = actor.name || actor.actor_id || 'Yritys';
                    return `
                        <div style="background:#f8fafc;border-radius:10px;padding:1rem 1.25rem;border-left:3px solid #f59e0b;display:flex;align-items:center;gap:0.75rem;">
                            <span style="font-size:1.5rem;">🏢</span>
                            <span style="font-weight:700;color:#1e293b;font-size:1.1rem;">${safeHtml(displayName)}</span>
                        </div>`;
                }).join('');
                if (companiesSection) companiesSection.style.display = 'block';
            }
        } else {
            if (companiesSection) companiesSection.style.display = 'none';
        }

        // 7.6 TAPAHTUMAT
        const eventsSection = document.getElementById('events-section');
        const eventsList = document.getElementById('events-list');
        const events = dashboard?.events || [];
        if (events.length > 0 && eventsList) {
            eventsList.innerHTML = events.map(e => `
                <div class="list-item-card">
                    <div style="font-size:0.8rem;font-weight:700;color:#7c3aed;text-transform:uppercase;margin-bottom:0.35rem;">🎉 Tapahtuma</div>
                    <h3 style="margin:0 0 0.4rem 0;font-family:Outfit,sans-serif;font-size:1.1rem;color:var(--text-main);">${safeHtml(e.title || e.name || '')}</h3>
                    ${e.description ? `<p style="margin:0;font-size:0.9rem;color:var(--text-muted);">${safeHtml(e.description.substring(0, 110))}</p>` : ''}
                </div>`).join('');
            if (eventsSection) eventsSection.style.display = 'block';
        } else {
            if (eventsSection) eventsSection.style.display = 'none';
        }

        // 8. Renderöi HAVAINNOT (kuva + linkki mukana)
        const observations = dashboard?.observations || [];
        if (observations.length > 0) {
            let obsSection = document.getElementById('ctx-observations-section');
            if (!obsSection && content) {
                obsSection = document.createElement('section');
                obsSection.id = 'ctx-observations-section';
                obsSection.style.cssText = 'padding:2rem 1.5rem;border-top:1px solid #eaeaea;';
                obsSection.innerHTML = `
                    <div style="max-width:1200px;margin:0 auto;">
                        <h2 style="font-size:1.4rem;font-weight:800;color:var(--color-forest);margin-bottom:1rem;display:flex;align-items:center;gap:0.5rem;">
                            <span style="font-size:1.3rem;">👁</span> Yhteisön havainnot
                        </h2>
                        <div id="ctx-observations-list" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:1rem;"></div>
                    </div>`;
                content.appendChild(obsSection);
            }
            const obsList = document.getElementById('ctx-observations-list');
            if (obsList) {
                obsList.innerHTML = observations.map(obs => {
                    const dateStr = obs.created_at
                        ? new Date(obs.created_at).toLocaleDateString('fi-FI')
                        : (obs.year || '');
                    const photoHtml = obs.photo_url
                        ? `<div style="width:100%;overflow:hidden;border-radius:8px 8px 0 0;background:#f8fafc;display:flex;justify-content:center;align-items:center;">
                               <img src="${obs.photo_url}" alt="${safeHtml(obs.title)}" style="width:100%;height:auto;max-height:500px;object-fit:contain;display:block;margin:0 auto;" loading="lazy" onerror="this.closest('div').style.display='none'">
                           </div>`
                        : '';
                    const srcLabel = obs.external_source
                        ? (obs.external_source === 'facebook'
                            ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#dbeafe;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">📘 Facebook</span>`
                            : obs.external_source === 'instagram'
                            ? `<span style="display:inline-flex;align-items:center;gap:3px;background:#fce7f3;color:#be185d;border:1px solid #fbcfe8;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">📷 Instagram</span>`
                            : `<span style="display:inline-flex;align-items:center;gap:3px;background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:50px;padding:2px 8px;font-size:0.72rem;font-weight:700;">🔗 ${safeHtml(obs.external_source)}</span>`)
                        : '';
                    const linkHtml = obs.external_url
                        ? `<a href="${obs.external_url}" target="_blank" rel="noopener noreferrer"
                               style="display:inline-flex;align-items:center;gap:4px;font-size:0.82rem;color:#2563eb;font-weight:600;text-decoration:none;margin-top:0.5rem;"
                               onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">
                               🔗 Avaa linkki
                           </a>`
                        : '';
                    return `
                        <div style="background:#fff;border-radius:12px;border:1px solid #e2e8f0;box-shadow:0 2px 8px rgba(0,0,0,0.06);overflow:hidden;display:flex;flex-direction:column;">
                            ${photoHtml}
                            <div style="padding:1rem;flex:1;display:flex;flex-direction:column;gap:0.35rem;border-left:3px solid #7c3aed;">
                                <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                                    ${srcLabel}
                                    ${dateStr ? `<span style="font-size:0.75rem;color:#94a3b8;">${dateStr}</span>` : ''}
                                </div>
                                <div style="font-weight:700;color:#1e293b;font-size:0.98rem;">${safeHtml(obs.title)}</div>
                                ${obs.description ? `<div style="font-size:0.88rem;color:var(--text-muted);line-height:1.5;">${safeHtml(obs.description.substring(0, 200))}</div>` : ''}
                                ${linkHtml}
                            </div>
                        </div>`;
                }).join('');
                obsSection.style.display = 'block';
            }
        }

        // 8.5 Renderöi SEINÄJULKAISUT (Paikka × Teema)
        try {
            // Etsitään julkaisut, jotka kytkeytyvät tähän paikkaan JA tähän teemaan
            let themePostIds = [];
            try {
                const { data: ptRows } = await aiSbClient
                    .from('post_themes')
                    .select('post_id')
                    .or(`tag_id.eq.${actualTagId},tag_id.ilike.%${actualTagId}%`);
                if (ptRows && ptRows.length > 0) {
                    themePostIds = ptRows.map(r => r.post_id).filter(Boolean);
                }
            } catch (e) { console.debug('post_themes haku epäonnistui:', e); }

            let placePostIds = [];
            try {
                let ppQuery = aiSbClient.from('post_places').select('post_id');
                if (resolvedPlaceId && resolvedPlaceId !== placeId) {
                    ppQuery = ppQuery.or(`place_id.eq.${resolvedPlaceId},place_id.eq.${placeId}`);
                } else {
                    ppQuery = ppQuery.eq('place_id', placeId);
                }
                const { data: ppRows } = await ppQuery;
                if (ppRows && ppRows.length > 0) {
                    placePostIds = ppRows.map(r => r.post_id).filter(Boolean);
                }
            } catch (e) { console.debug('post_places haku epäonnistui:', e); }

            // Haetaan julkiset aktiiviset julkaisut
            const { data: matchedPosts } = await aiSbClient
                .from('posts')
                .select('*, post_attachments(*), post_media(url, media_type)')
                .or('visibility.eq.public,visibility.is.null')
                .or('status.eq.published,status.eq.APPROVED,status.is.null')
                .order('created_at', { ascending: false })
                .limit(40);

            const filteredPosts = (matchedPosts || []).filter(post => {
                const pId = String(post.place_id || '').toLowerCase();
                const targetPId = String(placeId || '').toLowerCase();
                const resPId = String(resolvedPlaceId || '').toLowerCase();
                const isThisPlace = (pId && (pId === targetPId || pId === resPId || pId.includes(targetPId))) || placePostIds.includes(post.id);
                if (!isThisPlace) return false;

                const hasTheme = themePostIds.includes(post.id) ||
                    (Array.isArray(post.tags) && post.tags.some(t => String(t).toLowerCase() === actualTagId)) ||
                    (typeof post.tags === 'string' && post.tags.toLowerCase().includes(actualTagId));
                return hasTheme;
            });

            if (filteredPosts.length > 0) {
                let wallSection = document.getElementById('ctx-wallposts-section');
                if (!wallSection && content) {
                    wallSection = document.createElement('section');
                    wallSection.id = 'ctx-wallposts-section';
                    wallSection.style.cssText = 'padding:2rem 1.5rem;border-top:1px solid #eaeaea;background:#faf5ff;';
                    wallSection.innerHTML = `
                        <div style="max-width:1200px;margin:0 auto;">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1.25rem;flex-wrap:wrap;gap:0.5rem;">
                                <h2 style="font-size:1.35rem;font-weight:800;color:#6b21a8;margin:0;display:flex;align-items:center;gap:0.5rem;">
                                    <span>🧱</span> Seinäjulkaisut – ${safeHtml(placeName)} (${safeHtml(tagDisplayName)})
                                </h2>
                                <a href="seina.html" style="font-size:0.85rem;font-weight:700;color:#7c3aed;text-decoration:none;">
                                    Avaa Laukaan Seinä →
                                </a>
                            </div>
                            <div id="ctx-wallposts-list" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:1rem;"></div>
                        </div>`;
                    content.appendChild(wallSection);
                }
                const wallList = document.getElementById('ctx-wallposts-list');
                if (wallList) {
                    let ctxPlaceMuni = '';
                    try {
                        const { data: ctxPl } = await aiSbClient
                            .from('places')
                            .select('municipality')
                            .or(`place_id.eq.${resolvedPlaceId},id.eq.${resolvedPlaceId}`)
                            .limit(1)
                            .maybeSingle();
                        ctxPlaceMuni = ctxPl?.municipality ? String(ctxPl.municipality).trim().toLowerCase() : '';
                    } catch (_) {}
                    const isExternalPlace = Boolean(ctxPlaceMuni && ctxPlaceMuni !== 'laukaa');

                    wallList.innerHTML = filteredPosts.map(post => {
                        const dateStr = post.created_at ? new Date(post.created_at).toLocaleDateString('fi-FI') : '';
                        const attImg = post.post_attachments && post.post_attachments.find && post.post_attachments.find(a => a.type === 'image')?.url;
                        const mediaImg = post.post_media && post.post_media.length > 0 ? post.post_media[0].url : null;
                        const photoUrl = attImg || mediaImg || post.image_url || null;
                        const pubName = post.publisher_name || post.author_name || post.org_name || 'LaukaaInfo';

                        let linkTarget = `seina.html?post=${encodeURIComponent(post.id)}`;
                        let linkText = 'Lue koko julkaisu seinällä →';
                        if (post.type === 'INFO' || post.type === 'knowledge' || post.type === 'article' || post.template_type) {
                            linkTarget = isExternalPlace
                                ? `https://gotolocal.net/tietokortti/${encodeURIComponent(post.id)}`
                                : `tietokortti.html?id=${encodeURIComponent(post.id)}&place=${encodeURIComponent(placeId || '')}&theme=${encodeURIComponent(actualTagId || '')}`;
                            linkText = '📖 Lue koko tietokortti →';
                        } else if (post.type === 'event') {
                            linkTarget = isExternalPlace
                                ? `https://gotolocal.net/kohde/${encodeURIComponent(post.id)}`
                                : `kohdekortti.html?id=${encodeURIComponent(post.id)}`;
                            linkText = 'Avaa tapahtumakortti →';
                        } else if (post.type === 'offer') {
                            linkTarget = isExternalPlace
                                ? `https://gotolocal.net/kohde/${encodeURIComponent(post.id)}`
                                : `kohdekortti.html?offer=${encodeURIComponent(post.id)}`;
                            linkText = 'Avaa tarjouskortti →';
                        } else if (post.type === 'notice' || post.type === 'feed' || post.type === 'pikkuilmoitus') {
                            linkTarget = `index.html?item=${encodeURIComponent(post.id)}&feed=open`;
                            linkText = 'Lue ilmoitus →';
                        }

                        const photoHtml = photoUrl
                            ? `<div style="width:100%;overflow:hidden;border-radius:10px 10px 0 0;background:#f8fafc;display:flex;justify-content:center;align-items:center;">
                                   <a href="${linkTarget}" style="display:block;width:100%;text-decoration:none;">
                                       <img src="${photoUrl}" alt="${safeHtml(post.title)}" style="width:100%;height:auto;max-height:560px;object-fit:contain;display:block;margin:0 auto;" loading="lazy">
                                   </a>
                               </div>`
                            : '';
                        return `
                            <div style="background:#fff;border-radius:12px;border:1px solid #e9d5ff;box-shadow:0 2px 8px rgba(107,33,168,0.06);overflow:hidden;display:flex;flex-direction:column;">
                                ${photoHtml}
                                <div style="padding:1rem;flex:1;display:flex;flex-direction:column;gap:0.4rem;border-left:4px solid #9333ea;">
                                    <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.75rem;color:#7e22ce;font-weight:700;">
                                        <span>📢 ${safeHtml(pubName)}</span>
                                        ${dateStr ? `<span style="color:#94a3b8;font-weight:normal;">${dateStr}</span>` : ''}
                                    </div>
                                    <h3 style="font-weight:800;color:#1e293b;font-size:1.05rem;margin:0;">
                                        <a href="${linkTarget}" style="color:inherit;text-decoration:none;" onmouseover="this.style.color='#7c3aed'" onmouseout="this.style.color='inherit'">${safeHtml(post.title || '')}</a>
                                    </h3>
                                    ${post.content || post.description ? `<p style="font-size:0.88rem;color:#475569;line-height:1.5;margin:0;">${safeHtml((post.content || post.description || '').substring(0, 160))}${(post.content || post.description || '').length > 160 ? '...' : ''}</p>` : ''}
                                    <div style="margin-top:auto;padding-top:0.6rem;">
                                        <a href="${linkTarget}"
                                           style="display:inline-flex;align-items:center;gap:4px;font-size:0.82rem;color:#7c3aed;font-weight:700;text-decoration:none;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">
                                            ${linkText}
                                        </a>
                                    </div>
                                </div>
                            </div>`;
                    }).join('');
                    wallSection.style.display = 'block';
                }
            }
        } catch (postErr) {
            console.warn('Kontekstuaalisten seinäjulkaisujen haku epäonnistui:', postErr);
        }

        // 9. Renderöi MEDIAGALLERIA (IMAGE + YOUTUBE, pl. HERO)
        const galleryMedia = media.filter(m => !(
            m.media_type === 'IMAGE' && m.usage === 'HERO'
        ));
        if (galleryMedia.length > 0) {
            renderThemeGallery(galleryMedia);
        }

        // 10. Piilota encounters-section joka näyttäisi vanhaa dataa
        const encountersSec = document.getElementById('encounters-section');
        if (encountersSec) encountersSec.style.display = 'none';

        // 11. Renderöi ÄLYKKÄÄT SUOSITELLUT TEEMAT ("Muita näkökulmia", ei nollatuloksia)
        await renderSmartRelatedThemes(tagParam, placeId);

    } catch (err) {
        console.error('loadContextualTheme epäonnistui:', err);
        // Näytä virheilmoitus
        const errorEl = document.getElementById('error-message');
        if (errorEl) {
            errorEl.innerHTML += `<p style="font-size:0.9rem;color:#ef4444;margin-top:0.5rem;">Lähiteeman lataus epäonnistui: ${err.message || err}</p>`;
            errorEl.style.display = 'flex';
        }
    } finally {
        if (spinner) spinner.style.display = 'none';
        if (content) content.style.display = 'block';
    }
}

// ── Älykkäät suositellut teemat ("Muita näkökulmia", ei nollatuloksia) ────────
async function renderSmartRelatedThemes(tagId, placeId) {
    if (!aiSbClient) return;
    try {
        const safeHtml = (str) => String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        let relatedThemes = [];

        // 1. Kokeillaan Supabasen get_smart_related_themes RPC:tä
        try {
            const { data, error } = await aiSbClient.rpc('get_smart_related_themes', {
                p_tag_id: tagId,
                p_place_id: placeId || null,
                p_limit: 8
            });
            if (!error && Array.isArray(data) && data.length > 0) {
                relatedThemes = data.filter(t => (t.places_count > 0 || t.actors_count > 0));
            }
        } catch (rpcEx) {
            console.warn('get_smart_related_themes RPC ei vielä saatavilla:', rpcEx);
        }

        // 2. Fallback: haetaan suoraan theme_places-taulusta samojen kohteiden rinnakkaisteemat
        if (relatedThemes.length === 0) {
            try {
                const { data: myPlaces } = await aiSbClient.from('theme_places').select('place_id').eq('tag_id', tagId);
                const placeIds = (myPlaces || []).map(r => r.place_id);
                if (placeIds.length > 0) {
                    const { data: coData } = await aiSbClient.from('theme_places').select('tag_id, tags(name, category)').in('place_id', placeIds).neq('tag_id', tagId);
                    const counts = {};
                    (coData || []).forEach(r => {
                        const tid = r.tag_id;
                        const name = r.tags?.name || tid;
                        counts[tid] = counts[tid] || { tag_id: tid, name: name, places_count: 0 };
                        counts[tid].places_count++;
                    });
                    relatedThemes = Object.values(counts)
                        .sort((a, b) => b.places_count - a.places_count)
                        .slice(0, 8);
                }
            } catch (fbEx) {
                console.warn('Fallback rinnakkaisteemoille epäonnistui:', fbEx);
            }
        }

        if (relatedThemes.length === 0) return;

        const content = document.getElementById('theme-content');
        let section = document.getElementById('smart-related-themes-section');
        if (!section && content) {
            section = document.createElement('section');
            section.id = 'smart-related-themes-section';
            section.style.cssText = 'padding:2.5rem 1.5rem; background:#f8fafc; border-top:1px solid #e2e8f0; margin-top:2rem;';
            section.innerHTML = `
                <div style="max-width:1200px; margin:0 auto;">
                    <h2 style="font-size:1.3rem; font-weight:800; color:var(--color-forest); margin-bottom:0.5rem; display:flex; align-items:center; gap:0.5rem;">
                        <span>🔗</span> Muita näkökulmia
                    </h2>
                    <p style="font-size:0.9rem; color:var(--text-muted); margin-bottom:1.25rem;">
                        Tutustu muihin aihepiireihin ja näkökulmiin koko Laukaan alueella:
                    </p>
                    <div id="smart-related-themes-chips" style="display:flex; flex-wrap:wrap; gap:0.6rem;"></div>
                </div>`;
            content.appendChild(section);
        }

        const chipsContainer = document.getElementById('smart-related-themes-chips');
        if (chipsContainer) {
            chipsContainer.innerHTML = relatedThemes.map(t => {
                // Linkki avaa kyseisen teeman yleisen sivun (ilman place_id -rajausta),
                // jolloin suluissa näkyvät kohteet ovat oikeasti nähtävillä eikä käyttäjä päädy tyhjälle sivulle!
                const url = `teema.html?tag=${encodeURIComponent(t.tag_id)}`;
                const countBadge = t.places_count > 0 ? `<span style="font-size:0.75rem; opacity:0.7; margin-left:4px;">(${t.places_count})</span>` : '';
                return `
                    <a href="${url}" style="display:inline-flex; align-items:center; padding:6px 14px; background:#fff; border:1px solid #cbd5e1; border-radius:50px; text-decoration:none; color:#1e293b; font-weight:600; font-size:0.9rem; box-shadow:0 1px 3px rgba(0,0,0,0.05); transition:all 0.15s ease;"
                       onmouseover="this.style.background='#f1f5f9'; this.style.borderColor='#94a3b8'; this.style.transform='translateY(-1px)';"
                       onmouseout="this.style.background='#fff'; this.style.borderColor='#cbd5e1'; this.style.transform='none';">
                        <span>🏷️</span>
                        <span style="margin-left:6px;">${safeHtml(t.name || t.tag_id)}</span>
                        ${countBadge}
                    </a>`;
            }).join('');
        }
    } catch (e) {
        console.warn('renderSmartRelatedThemes error:', e);
    }
}

