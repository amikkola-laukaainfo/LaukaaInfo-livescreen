(function () {
    /**
     * LaukaaInfo Yrityskortti Logic
     * Handles detailed company view.
     */

    function slugify(text) {
        if (!text) return "";
        return text.toString().toLowerCase().trim()
            .replace(/\s+/g, '-')
            .replace(/[äÄàáâãäå]/g, 'a')
            .replace(/[öÖòóôõöø]/g, 'o')
            .replace(/[åÅ]/g, 'a')
            .replace(/[^\w-]/g, '')
            .replace(/--+/g, '-')
            .replace(/^-+/, '')
            .replace(/-+$/, '');
    }

    /**
     * Pienentää fonttia, kunnes teksti mahtuu elementtiin.
     */
    function fitText(element, minFontSize = 12) {
        if (!element) return;
        
        // Luetaan nykyinen fonttikoko (tai käytetään oletusta jos ei asetettu)
        let fontSize = parseFloat(window.getComputedStyle(element).fontSize);
        
        // Vähennetään px kerrallaan kunnes mahtuu tai tullaan minimiin
        // scrollWidth > offsetWidth kertoo ylivuodosta
        let safety = 0;
        while (element.scrollWidth > element.offsetWidth && fontSize > minFontSize && safety < 100) {
            fontSize -= 1;
            element.style.fontSize = fontSize + "px";
            safety++;
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        const params = new URLSearchParams(window.location.search);
        let companyId = params.get('id');

        // Jos ei olla dynaamisessa URLissa, kokeillaan päätellä ID tiedostonimestä (staattiset premium-sivut)
        if (!companyId) {
            const path = window.location.pathname;
            const fileName = path.split('/').pop();
            if (fileName && fileName.endsWith('.html') && fileName !== 'yrityskortti.html' && fileName !== 'index.html') {
                companyId = fileName.replace('.html', '');
                console.log("Päätelty yritys-ID tiedostonimestä:", companyId);
            }
        }

        if (!companyId) {
            // Estetään redirect jos ollaan selvästi kehitysympäristössä tai testitilassa
            if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') return;
            window.location.href = 'index.html';
            return;
        }

        loadCompanyDetails(companyId);
    });

    // --- ON/OFF: Näkyvyysasetukset (settings.json) ---
    // settings.json haetaan kerran, tulokset välimuistiin sessio-storageen
    async function loadSiteSettings() {
        try {
            const cached = sessionStorage.getItem('laukaainfo_site_settings');
            if (cached) return JSON.parse(cached);
            const prefix = window.location.pathname.includes('/yritys/') ? '../' : './';
            const res = await fetch(prefix + 'settings.json?t=' + Date.now());
            if (!res.ok) return { business_profiles_enabled: true };
            const data = await res.json();
            sessionStorage.setItem('laukaainfo_site_settings', JSON.stringify(data));
            return data;
        } catch (e) {
            return { business_profiles_enabled: true };
        }
    }

    /** Perustietonäkyvyys (OFF-tila): nimi, osoite, sijainti ja kunnioittava aktivointikehote.
     *  EI poista yritystä paikkatietoverkostosta – sijainti ja etäisyyslaskenta säilyvät. */
    function renderBasicVisibilityCompanyCard(company) {
        document.getElementById('loading-overlay').style.display = 'none';
        document.getElementById('card-content').style.display = 'block';

        document.title = `${company.nimi} – LaukaaInfo`;

        // 1. Moderni 2.0 kansiokuva ja otsikkoalue (#bc-cover-photo)
        const coverPhoto = document.getElementById('bc-cover-photo');
        if (coverPhoto) {
            coverPhoto.style.display = 'flex';
            coverPhoto.style.background = 'linear-gradient(135deg, #1e293b 0%, #334155 100%)';
            coverPhoto.style.backgroundImage = 'linear-gradient(135deg, #1e293b 0%, #334155 100%)';
            coverPhoto.classList.remove('has-photo');
        }

        // Vanha 1.0 fallback jos olemassa
        const header = document.querySelector('.card-header');
        if (header) {
            header.style.background = 'linear-gradient(135deg, #1e293b 0%, #334155 100%)';
            header.style.color = '#ffffff';
            header.classList.remove('has-gallery');
        }

        // 2. Yrityksen nimi ja kategoria
        const nameEl = document.getElementById('display-name');
        if (nameEl) nameEl.textContent = company.nimi;

        const catEl = document.getElementById('display-category');
        if (catEl) catEl.textContent = (company.kategoria || 'Yritys') + ' • Perustiedot';

        // 3. Osoitetiedot sekä otsikkoon (#display-address-short) että sivupalkkiin (#display-address)
        const fullAddress = company.osoite || 'Laukaa';
        const parts = fullAddress.split(',');
        const displayAddressShort = document.getElementById('display-address-short');
        if (displayAddressShort) {
            displayAddressShort.textContent = parts[0].trim();
        }
        const displayPostalCity = document.getElementById('display-postal-city');
        if (displayPostalCity) {
            if (parts.length > 1) {
                displayPostalCity.textContent = parts[1].trim();
                displayPostalCity.style.display = 'block';
            } else {
                displayPostalCity.style.display = 'none';
            }
        }
        const addrFull = document.getElementById('display-address');
        if (addrFull) addrFull.textContent = fullAddress;

        // 4. Toimintopainikkeet: pidetään vain reitti (Google Maps / etäisyys)
        const actRoute = document.getElementById('act-route');
        if (actRoute) {
            const query = encodeURIComponent(`${company.nimi}, ${company.osoite || 'Laukaa'}`);
            actRoute.href = `https://www.google.com/maps/search/?api=1&query=${query}`;
            actRoute.style.display = 'flex';
        }
        ['act-call', 'act-web', 'act-wa'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = 'none';
        });

        // 5. TÄRKEIN: Arvokas ja asiallinen aktivointi-ilmoitus ETUSIVU-välilehdelle (#tab-business-card)
        const tabBc = document.getElementById('tab-business-card');
        if (tabBc) {
            const oldFront = document.getElementById('basic-visibility-notice-front');
            if (oldFront) oldFront.remove();

            const noticeBox = document.createElement('div');
            noticeBox.id = 'basic-visibility-notice-front';
            noticeBox.className = 'bc-block';
            noticeBox.style.cssText = 'background:#f8fafc; border:2px solid #cbd5e1; border-left:6px solid #0284c7; border-radius:18px; padding:1.25rem 1.5rem; margin:1.25rem 0; text-align:left; box-shadow:0 4px 12px rgba(0,0,0,0.05);';
            noticeBox.innerHTML = `
                <div style="display:flex; align-items:center; gap:8px; font-weight:800; color:#0f172a; margin-bottom:8px; font-size:1.1rem; font-family:'Outfit', sans-serif;">
                    <span>ℹ️ Yrityksen perustiedot</span>
                </div>
                <p style="margin:0 0 12px; color:#475569; font-size:0.95rem; line-height:1.6;">
                    Yritys ei ole vielä aktivoinut tai päivittänyt omaa yritysesittelyään LaukaaInfossa.
                    Yrityksen perustiedot ja sijainti ovat saatavilla, mutta tarkemmat palvelu- ja yhteystiedot eivät ole yrityksen ylläpitämässä esittelyssä.
                </p>
                <div style="border-top:1px dashed #cbd5e1; padding-top:12px; margin-top:10px; display:flex; flex-direction:column; gap:8px;">
                    <span style="font-size:0.85rem; color:#64748b; font-weight:600;">Oletko tämän yrityksen edustaja?</span>
                    <a href="lisaa-yritys.html" style="display:inline-block; padding:10px 20px; background:#0284c7; color:#fff; text-decoration:none; font-weight:700; font-size:0.9rem; border-radius:10px; width:fit-content; box-shadow:0 2px 6px rgba(2,132,199,0.3);">
                        Ota yritysesittely käyttöön tai päivitä tiedot &rarr;
                    </a>
                </div>
            `;
            tabBc.prepend(noticeBox);
        }

        // 6. Ilmoitus myös Tiedot-välilehdelle (.info-panel)
        const infoPanel = document.querySelector('.info-panel');
        if (infoPanel) {
            const oldSide = document.getElementById('basic-visibility-notice-sidebar');
            if (oldSide) oldSide.remove();

            const sideNotice = document.createElement('div');
            sideNotice.id = 'basic-visibility-notice-sidebar';
            sideNotice.style.cssText = 'margin-top:1rem;padding:1rem 1.25rem;background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:16px;font-size:0.88rem;color:#475569;line-height:1.6;';
            sideNotice.innerHTML = `
                <p style="margin:0 0 0.5rem;font-weight:700;color:#334155;">
                    ℹ️ Yritys ei ole vielä aktivoinut yritysesittelyään.
                </p>
                <p style="margin:0 0 10px;font-size:0.82rem;color:#64748b;">
                    Yrityksen perustiedot ovat saatavilla, mutta tarkemmat palvelu- ja yhteystiedot eivät ole yrityksen ylläpitämässä esittelyssä.
                </p>
                <a href="lisaa-yritys.html" style="color:#0284c7;font-weight:700;text-decoration:underline;font-size:0.85rem;">
                    Ota esittely käyttöön tai päivitä tiedot &rarr;
                </a>
            `;
            infoPanel.appendChild(sideNotice);
        }

        // 7. Piilotetaan kaupalliset ja mainosmaiset lohkot
        [
            'logo-container', 'gallery-container', 'phone-item', 'email-item',
            'google-reviews-item', 'service-methods-item',
            'service-area-confirmation', 'card-map',
            'promotional-links-section', 'video-section', 'social-links',
            'website-item', 'display-rating-stars', 'display-headline',
            'bc-status-banner', 'bc-news-block', 'company-self-service-block',
            'company-encounters-box', 'bc-capabilities', 'bc-intro-block',
            'bc-ai-summary-block', 'bc-tips-section', 'bc-media-gallery',
            'google-reviews-card'
        ].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = 'none';
        });

        const descEl = document.getElementById('display-description');
        if (descEl) {
            descEl.textContent = '';
            const descWrap = descEl.closest('.description-block') || descEl.parentElement;
            if (descWrap) descWrap.style.display = 'none';
        }

        const socialIcons = document.getElementById('social-icons');
        if (socialIcons) socialIcons.innerHTML = '';

        // 8. Etäisyyslaskenta (paikkatietoverkosto säilyy)
        if (navigator.geolocation && company.lat && company.lng) {
            navigator.geolocation.getCurrentPosition(pos => {
                try {
                    const R = 6371;
                    const dLat = (company.lat - pos.coords.latitude) * Math.PI / 180;
                    const dLon = (company.lng - pos.coords.longitude) * Math.PI / 180;
                    const a = Math.sin(dLat/2)*Math.sin(dLat/2)
                        + Math.cos(pos.coords.latitude*Math.PI/180)*Math.cos(company.lat*Math.PI/180)
                        * Math.sin(dLon/2)*Math.sin(dLon/2);
                    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
                    const dist = R * c;
                    const distText = dist < 1 ? `${Math.round(dist*1000)} m` : `${dist.toFixed(1)} km`;
                    const addrShort = document.getElementById('display-address-short');
                    const addrFull = document.getElementById('display-address');
                    const addressContainer = addrShort ? addrShort.parentElement : (addrFull ? addrFull.parentElement : null);
                    let distElem = document.getElementById('display-distance');
                    if (!distElem && addressContainer) {
                        distElem = document.createElement('div');
                        distElem.id = 'display-distance';
                        distElem.className = 'distance-badge';
                        distElem.style.cssText = 'display:inline-block; margin-top:6px; font-weight:700; color:#38bdf8; font-size:0.85rem;';
                        addressContainer.appendChild(distElem);
                    }
                    if (distElem) distElem.innerHTML = `🚗 Etäisyys: ${distText}`;
                } catch(e) {}
            }, () => {});
        }

        // Skaalataan otsikko
        setTimeout(() => fitText(document.getElementById('display-name'), 16), 50);
    }

    async function loadCompanyDetails(id) {
        try {
            // Ladataan asetukset (settings.json) rinnakkain yritystietojen kanssa
            const siteSettingsPromise = loadSiteSettings();

            // Käytetään palvelimen proxyä, joka hoitaa CORS-ongelmat ja datan muunnoksen
            // Haetaan vain kyseisen yrityksen tiedot (Security & Performance)
            const dataSourceUrl = 'https://gotolocal.net/api/companies';
            let actualId = id;

            // Jos ID ei ala "company-", etsitään oikea ID "Slim"-datasta
            if (!id.startsWith('company-')) {
                let allSlim = [];
                const slimCached = sessionStorage.getItem('laukaainfo_companies_slim');
                const slimTime = sessionStorage.getItem('laukaainfo_companies_slim_time');
                
                if (slimCached && slimTime && (Date.now() - parseInt(slimTime) < 1800000)) {
                    allSlim = JSON.parse(slimCached);
                    if (!Array.isArray(allSlim)) allSlim = allSlim.results || [];
                } else {
                    try {
                        const slimRes = await fetch(`${dataSourceUrl}?t=${Date.now()}`);
                        if (!slimRes.ok) throw new Error('HTTP Error: ' + slimRes.status);
                        const slimJson = await slimRes.json();
                        allSlim = Array.isArray(slimJson) ? slimJson : (slimJson.results || []);
                        sessionStorage.setItem('laukaainfo_companies_slim', JSON.stringify(slimJson));
                        sessionStorage.setItem('laukaainfo_companies_slim_time', Date.now().toString());
                    } catch (e) {
                        console.warn('Verkkovirhe tai 429 rajapinnassa (Slim), käytetään varadataa', e);
                        const isDist = window.location.pathname.includes('/yritys/');
                        const prefix = isDist ? '../' : './';
                        const localRes = await fetch(prefix + 'companies_data.json');
                        const localJson = await localRes.json();
                        allSlim = Array.isArray(localJson) ? localJson : (localJson.results || []);
                    }
                }

                const match = allSlim.find(c => slugify(c.nimi) === id);
                if (match) {
                    actualId = match.id;
                } else {
                    document.getElementById('loading-overlay').innerHTML = '<h2>Yritystä ei löytynyt.</h2><a href="index.html">Takaisin hakuun</a>';
                    return;
                }
            }

            // Haetaan valitun yrityksen täydet tiedot
            let json = null;
            const fullCached = sessionStorage.getItem('laukaainfo_full_' + actualId);
            
            if (fullCached) {
                const parsed = JSON.parse(fullCached);
                json = Array.isArray(parsed) ? parsed : (parsed.results || [parsed]);
                if (!Array.isArray(json)) json = [json];
            } else {
                try {
                    const response = await fetch(`${dataSourceUrl}?id=${encodeURIComponent(actualId)}&t=${Date.now()}`);
                    if (!response.ok) throw new Error('HTTP Error: ' + response.status);
                    json = await response.json();
                } catch(e) {
                    console.warn('Verkkovirhe tai 429 rajapinnassa (Full), käytetään varadataa', e);
                    const isDist = window.location.pathname.includes('/yritys/');
                    const prefix = isDist ? '../' : './';
                    const localRes = await fetch(prefix + 'companies_data.json');
                    const localJson = await localRes.json();
                    const allLocal = Array.isArray(localJson) ? localJson : (localJson.results || []);
                    const matchF = allLocal.find(c => c.id === actualId);
                    if (matchF) {
                        json = matchF;
                    } else {
                        throw e; // Jos tääkään ei onnistu, heitetään virhe jotta näkyy "Ei löytynyt"
                    }
                }
                
                let storeVal = Array.isArray(json) ? json[0] : (json.results ? json.results[0] : json);
                sessionStorage.setItem('laukaainfo_full_' + actualId, JSON.stringify(storeVal));
            }
            
            const companies = Array.isArray(json) ? json : (json.results || []);

            // Ladataan yksittäisen yrityksen rikastusdata paikallisesta profiling/enriched-data-clean.json -tiedostosta
            try {
                let enrichedResults = null;
                const cleanId = String(actualId).replace('company-', '');

                if (!enrichedResults) {
                    try {
                        const isDist = window.location.pathname.includes('/yritys/');
                        const prefix = isDist ? '../' : './';
                        const localEnrichedRes = await fetch(prefix + 'profiling/enriched-data-clean.json?t=' + Date.now());
                        if (localEnrichedRes.ok) {
                            const fullJson = await localEnrichedRes.json();
                            const fullList = Array.isArray(fullJson) ? fullJson : (fullJson.companies || fullJson.results || []);
                            const matchItem = fullList.find(c => 
                                String(c.id) === String(actualId) || 
                                String(c.id) === cleanId ||
                                (c.results && (String(c.results.companyId) === String(actualId) || String(c.results.companyId) === cleanId))
                            );
                            if (matchItem) {
                                enrichedResults = matchItem.results || matchItem;
                                if (matchItem.website && !enrichedResults.website) {
                                    enrichedResults.website = matchItem.website;
                                }
                            }
                        }
                    } catch (e2) {
                        console.warn('Paikallisen rikastusdatan fallback epäonnistui:', e2);
                    }
                }

                if (enrichedResults) {
                    companies.forEach(company => {
                        company.enrichedData = enrichedResults;
                        // Jos yritykseltä puuttuu kotisivu, täydennetään se suoraan rikastusdatasta!
                        const enrichedWeb = enrichedResults.website || (enrichedResults.contacts && enrichedResults.contacts.contactPage);
                        if ((!company.nettisivu || company.nettisivu === '-' || company.nettisivu.trim() === '') && enrichedWeb) {
                            company.nettisivu = enrichedWeb;
                        }
                        // Täydennetään myös puuttuva sähköposti ja puhelin jos löytyy
                        if ((!company.sahkoposti || company.sahkoposti === '-' || company.sahkoposti.trim() === '') && enrichedResults.contacts?.email) {
                            company.sahkoposti = enrichedResults.contacts.email;
                        }
                        if ((!company.puhelin || company.puhelin === '-' || company.puhelin.trim() === '') && enrichedResults.contacts?.phone) {
                            company.puhelin = enrichedResults.contacts.phone;
                        }
                    });
                }
            } catch (e) {
                console.warn('Virhe ladattaessa rikastusdataa:', e);
            }
            // ------------------------------------------

            // Normalize URLs
            const baseUrl = dataSourceUrl.substring(0, dataSourceUrl.lastIndexOf('/') + 1);

            function normalizeGoogleDriveUrl(url) {
                if (!url || typeof url !== 'string') return url;
                const match = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
                if (match && url.includes('drive.google.com')) {
                    return 'https://drive.google.com/thumbnail?id=' + match[1] + '&sz=w1200';
                }
                return url;
            }

            companies.forEach(company => {
                if (company.logo) {
                    company.logo = normalizeGoogleDriveUrl(company.logo);
                }
                if (company.media) {
                    company.media.forEach(item => {
                        if (item.url) item.url = normalizeGoogleDriveUrl(item.url);
                        if (item.url && !item.url.startsWith('http') && !item.url.startsWith('//')) {
                            item.url = baseUrl + item.url;
                        }
                    });
                }
                if (company.logo && !company.logo.startsWith('http') && !company.logo.startsWith('//') && company.logo !== '-') {
                    company.logo = baseUrl + company.logo;
                }
                if (company.rss) {
                    if (company.rss.includes('mediazoo.fi') && (company.rss.includes('/blog/feed') || company.rss.endsWith('/feed'))) {
                        company.rss = 'https://mediazoo.fi/blog/feed/';
                    }
                }
            });

            // Etsitään yritys (vaikka pitäisi olla ainoa tulos, varmistetaan ID-muotoilu)
            const company = companies[0];

            if (!company) {
                document.getElementById('loading-overlay').innerHTML = '<h2>Yritystä ei löytynyt.</h2><a href="index.html">Takaisin hakuun</a>';
                return;
            }

            // Haetaan mahdolliset hero-kuva ja logo Supabase company_visuals -taulusta
            try {
                const rawCompId = String(company.id || companyId || '').trim();
                const cleanNumId = rawCompId.replace(/^company-/, '');
                const candidateIds = Array.from(new Set([rawCompId, cleanNumId, `company-${cleanNumId}`])).filter(Boolean);
                if (candidateIds.length > 0) {
                    const sbUrl = 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
                    const sbKey = 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
                    const inFilter = candidateIds.map(v => encodeURIComponent(v)).join(',');
                    const visRes = await fetch(`${sbUrl}/rest/v1/company_visuals?company_id=in.(${inFilter})&select=hero_image_url,logo_url&limit=1`, {
                        headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` }
                    });
                    if (visRes.ok) {
                        const visRows = await visRes.json();
                        const vis = Array.isArray(visRows) && visRows[0] ? visRows[0] : null;
                        if (vis) {
                            if (vis.logo_url) company.logo = normalizeGoogleDriveUrl(vis.logo_url);
                            if (vis.hero_image_url) {
                                const heroUrl = normalizeGoogleDriveUrl(vis.hero_image_url);
                                company.hero_image_url = heroUrl;
                                company.media = Array.isArray(company.media) ? company.media : [];
                                if (!company.media.some(m => m && m.url === heroUrl)) {
                                    company.media.unshift({ type: 'image', url: heroUrl });
                                }
                            }
                        }
                    }
                }
            } catch (visErr) {
                console.warn('company_visuals haku ohitettiin:', visErr);
            }

            // Odotetaan asetukset valmiiksi ja välitetään renderCompanyDetails-funktiolle
            const siteSettings = await siteSettingsPromise;
            renderCompanyDetails(company, siteSettings);
        } catch (error) {
            console.error('Virhe ladattaessa yrityksen tietoja:', error);
            document.getElementById('loading-overlay').innerHTML = '<h2>Virhe ladattaessa tietoja. Tarkista PHP-tiedostot.</h2>';
        }
    }

    /** Vanhentunut ilmainen yritys: nimi, osoite ja nettiosoite (jos annettu) */
    function renderExpiredCompanyCard(company) {
        document.getElementById('loading-overlay').style.display = 'none';
        document.getElementById('card-content').style.display = 'block';

        const cardContent = document.getElementById('card-content');
        if (cardContent) cardContent.classList.add('expired-card');

        document.title = `${company.nimi} – LaukaaInfo`;

        const header = document.querySelector('.card-header');
        if (header) {
            header.style.background = '#e2e8f0';
            header.style.color = '#334155';
            header.classList.remove('has-gallery');
        }

        const nameEl = document.getElementById('display-name');
        if (nameEl && !document.getElementById('expired-notice')) {
            const alert = document.createElement('div');
            alert.id = 'expired-notice';
            alert.style.cssText = 'background:#fff3cd;color:#856404;padding:10px;border-radius:8px;margin-bottom:15px;text-align:center;font-weight:bold;border:1px solid #ffeeba;';
            alert.textContent = '⚠️ Yrityksen ilmainen näkyvyys on päättynyt. Näytetään vain nimi, osoite ja kotisivu (jos annettu).';
            nameEl.parentElement.insertBefore(alert, nameEl);
        }

        document.getElementById('display-name').textContent = company.nimi;
        document.getElementById('display-category').textContent = company.kategoria || '';

        const headlineEl = document.getElementById('display-headline');
        if (headlineEl) {
            headlineEl.textContent = '';
            headlineEl.style.display = 'none';
        }

        const descEl = document.getElementById('display-description');
        if (descEl) {
            descEl.textContent = '';
            const descWrap = descEl.closest('.description-block') || descEl.parentElement;
            if (descWrap) descWrap.style.display = 'none';
        }

        const addrElExpired = document.getElementById('display-address');
        if (addrElExpired) addrElExpired.textContent = company.osoite || 'Laukaa';

        const distEl = document.getElementById('display-distance');
        if (distEl) distEl.remove();

        [
            'logo-container',
            'gallery-container',
            'phone-item',
            'google-reviews-item',
            'service-methods-item',
            'service-area-confirmation',
            'card-map',
            'promotional-links-section',
            'video-section',
            'social-links'
        ].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = 'none';
        });

        const socialIcons = document.getElementById('social-icons');
        if (socialIcons) socialIcons.innerHTML = '';

        const logoContainer = document.getElementById('logo-container');
        if (logoContainer) logoContainer.style.display = 'none';

        const mapContainer = document.getElementById('card-map');
        if (mapContainer) mapContainer.innerHTML = '';

        const websiteItem = document.getElementById('website-item');
        const nettisivu = (company.nettisivu || company.website || '').trim();
        if (websiteItem && nettisivu && nettisivu !== '-') {
            const webLink = document.getElementById('display-website');
            if (webLink && typeof cleanUrl === 'function') {
                const sanitizedUrl = cleanUrl(nettisivu, true);
                const displayUrl = sanitizedUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
                webLink.textContent = displayUrl.length > 25 ? 'www-kotisivulinkki' : displayUrl;
                webLink.href = sanitizedUrl;
                webLink.target = '_blank';
                webLink.rel = 'noopener noreferrer';
                websiteItem.style.display = 'flex';
                setTimeout(() => {
                    if (typeof fitText === 'function') fitText(webLink, 10);
                }, 50);
            }
        } else if (websiteItem) {
            websiteItem.style.display = 'none';
        }

        const infoPanel = document.querySelector('.info-panel');
        if (infoPanel && !document.getElementById('expired-renew-cta')) {
            const cta = document.createElement('div');
            cta.id = 'expired-renew-cta';
            cta.style.cssText = 'margin-top:1.5rem;padding:1.25rem;background:#f0f7ff;border:2px solid #bae6fd;border-radius:16px;text-align:center;';
            cta.innerHTML = `
                <p style="margin:0 0 1rem;color:#334155;line-height:1.5;font-size:0.95rem;">
                    Haluatko palauttaa yrityksen näkyvyyden sivustolla? Valitse sopiva paketti ja lähetä tiedot uudelleen.
                </p>
                <a href="lisaa-yritys.html" class="btn-radar" style="display:inline-block;text-decoration:none;">
                    Palauta näkyvyys – valitse paketti
                </a>
            `;
            infoPanel.appendChild(cta);
        }
    }

    /** Tunnistaa maksulliset yritykset (Mediazoo, Vuonteen Helmi jne.) jotka pidetään aina ON-tilassa */
    function isPaidProfile(company) {
        if (!company) return false;
        if (company.tyyppi === 'maksu' || company.tyyppi === 'paid' || company.is_paid === true || company.account_tier === 'paid') return true;
        const id = String(company.id || '').replace('company-', '');
        if (id === '2' || id === '276') return true;
        const nimi = (company.nimi || company.name || '').toLowerCase();
        if (nimi.includes('mediazoo') || nimi.includes('vuonteen helmi')) return true;
        return false;
    }

    function renderCompanyDetails(company, siteSettings) {
        // --- ON/OFF näkyvyyslogiikka (2 tasoa) ---
        // Taso 1: palvelun yleiskytkin (settings.json -> business_profiles_enabled)
        // Taso 2: yrityskohtainen tila (company.visibility_status === 'OFF')
        // TÄRKEÄÄ: Maksu-profiilit (Mediazoo, Vuonteen Helmi jne.) EIVÄT KOSKAAN mene piiloon, vaikka laittaa OFF!
        const settings = siteSettings || { business_profiles_enabled: true };
        const isPaid = isPaidProfile(company);
        const isBasicVisibility = !isPaid && (
            (settings.business_profiles_enabled === false)
            || (company.visibility_status === 'OFF')
            || (company.is_expired === true)
        );

        if (isBasicVisibility) {
            renderBasicVisibilityCompanyCard(company);
            return;
        }

        if (company.is_expired) {
            renderExpiredCompanyCard(company);
            return;
        }

        document.getElementById('loading-overlay').style.display = 'none';
        document.getElementById('card-content').style.display = 'block';

        const rawId = String(company.id).replace('company-', '');
        document.title = `${company.nimi} – LaukaaInfo`;
        document.getElementById('display-name').textContent = company.nimi;
        document.getElementById('display-category').textContent = company.kategoria;
        // Split description on @@ separator: first part = slogan, second part = full description
        // @@ can appear in either mainoslause or esittely field
        const esittely = company.esittely || '';
        const mainoslause = company.mainoslause || '';

        let slogan = '';
        let fullContent = esittely || mainoslause;

        // Extract slogan: text before the first @@
        if (fullContent.includes('@@')) {
            slogan = fullContent.split('@@')[0].trim();
        } else {
            slogan = mainoslause || (esittely.length > 100 ? esittely.substring(0, 100) + '...' : esittely);
        }

        // Description: full content with all @@ removed and hashtags stripped
        const description = fullContent.replaceAll('@@', '').replace(/#[a-zA-Z0-9åäöÅÄÖ]+/g, '').replace(/\s\s+/g, ' ').trim();

        // display-headline was removed in the 2.0 redesign — slogan is now shown in #bc-short-intro
        const headlineEl = document.getElementById('display-headline');
        if (headlineEl) headlineEl.textContent = slogan;
        const descEl = document.getElementById('display-description');
        if (descEl) descEl.textContent = description;
        const addrEl = document.getElementById('display-address');
        if (addrEl) addrEl.textContent = company.osoite || 'Laukaa';

        // Service methods (palvelutapa)
        const tags = (company.tags || '').split(',').map(t => t.trim().toLowerCase());
        const pvtapa = (company.palvelutapa || '').split(',').map(t => t.trim().toLowerCase());
        const combinedTags = [...new Set([...tags, ...pvtapa])];
        
        let serviceIcons = '';
        let serviceTexts = [];
        
        if (combinedTags.includes('toimipiste')) {
            serviceIcons += '🏢 ';
            serviceTexts.push('Toimipiste');
        }
        if (combinedTags.includes('kotikaynti') || combinedTags.includes('kotikäynti')) {
            serviceIcons += '🏠 ';
            serviceTexts.push('Kotikäynti');
        }
        if (combinedTags.includes('etapalvelu') || combinedTags.includes('etäpalvelu')) {
            serviceIcons += '💻 ';
            serviceTexts.push('Etäpalvelu');
        }
        if (combinedTags.includes('toimitus')) {
            serviceIcons += '🚚 ';
            serviceTexts.push('Toimitus');
        }

        if (serviceIcons) {
            document.getElementById('display-name').innerHTML = `${company.nimi} <span style="font-size: 1.2rem; margin-left:10px; font-weight:normal;">${serviceIcons}</span>`;
        }
        
        if (company.service_mode === 'SERVICE_AREA') {
            const badgeHtml = '<span class="service-area-badge">🟠 PALVELEE ALUEELLA</span>';
            document.getElementById('display-name').innerHTML += badgeHtml;
        }

        // Add Palvelutapa row to info panel
        if (serviceTexts.length > 0) {
            const infoPanel = document.querySelector('.info-panel');
            const websiteItem = document.getElementById('website-item');
            
            let serviceItem = document.getElementById('service-methods-item');
            if (!serviceItem) {
                serviceItem = document.createElement('div');
                serviceItem.id = 'service-methods-item';
                serviceItem.className = 'contact-item';
                serviceItem.innerHTML = `
                    <div>
                        <span>Palvelutapa</span>
                        <strong id="display-service-methods"></strong>
                    </div>
                `;
                // Insert after website item
                if (websiteItem) {
                    websiteItem.after(serviceItem);
                } else {
                    // Fallback insertion
                    const socialLinks = document.getElementById('social-links');
                    if (socialLinks) infoPanel.insertBefore(serviceItem, socialLinks);
                }
            }
            document.getElementById('display-service-methods').textContent = serviceTexts.join(', ');
        }

        // Service Area Confirmation (Mobile Service)
        if (company.service_mode === 'SERVICE_AREA') {
            const infoPanel = document.querySelector('.info-panel');
            let confDiv = document.getElementById('service-area-confirmation');
            if (!confDiv) {
                confDiv = document.createElement('div');
                confDiv.id = 'service-area-confirmation';
                confDiv.style.background = '#f0fff4';
                confDiv.style.border = '1px solid #c6f6d5';
                confDiv.style.borderRadius = '8px';
                confDiv.style.padding = '12px';
                confDiv.style.marginTop = '15px';
                confDiv.style.display = 'flex';
                confDiv.style.flexDirection = 'column';
                confDiv.style.gap = '4px';

                confDiv.innerHTML = `
                    <div style="color: #2f855a; font-weight: bold; display: flex; align-items: center; gap: 8px;">
                        <span style="font-size: 1.2rem;">✔</span> Palvelee myös tällä alueella
                    </div>
                    <div style="font-size: 0.9rem; color: #276749; display: flex; align-items: center; gap: 8px;">
                        <span>🚗</span> Liikkuva palvelu
                    </div>
                    ${company.service_note ? `<div style="font-size: 0.85rem; color: #666; font-style: italic; margin-top: 6px; padding-top: 6px; border-top: 1px dotted #ccc;">${company.service_note}</div>` : ''}
                `;
                infoPanel.appendChild(confDiv);
            }
        }

        // Distance Calculation
        const storedCoords = localStorage.getItem('userCoords');
        if (storedCoords && company.lat && company.lon) {
            try {
                const userCoords = JSON.parse(storedCoords);
                const dist = getHaversineDistance(
                    userCoords.lat,
                    userCoords.lng,
                    parseFloat(company.lat),
                    parseFloat(company.lon)
                );
                const distText = dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`;

                // Add distance badge — attach to the compact address in the new 2.0 header
                const addrShort = document.getElementById('display-address-short');
                const addrFull = document.getElementById('display-address');
                const addressContainer = addrShort ? addrShort.parentElement : (addrFull ? addrFull.parentElement : null);
                let distElem = document.getElementById('display-distance');
                if (!distElem && addressContainer) {
                    distElem = document.createElement('div');
                    distElem.id = 'display-distance';
                    distElem.className = 'distance-badge';
                    addressContainer.appendChild(distElem);
                }
                if (distElem) distElem.innerHTML = `🚗 Etäisyys: ${distText}`;
            } catch (e) { console.error("Error calculating distance", e); }
        }

        // Logo
        const logoImg = document.getElementById('display-logo');
        const logoContainer = document.getElementById('logo-container');
        
        // Reset styles in case of re-render
        logoImg.style.opacity = '1';
        logoImg.style.filter = 'none';
        const existingNoLogo = logoContainer.querySelector('.no-logo-text');
        if (existingNoLogo) existingNoLogo.remove();

        if (company.logo && company.logo !== '-') {
            logoImg.src = company.logo;
            logoContainer.style.display = 'flex';
        } else if (company.media && company.media.length > 0) {
            // Fallback to first image if no logo defined
            logoImg.src = company.media[0].url;
            logoContainer.style.display = 'flex';
        } else {
            // No logo and no media
            logoImg.src = 'logo.png';
            logoImg.style.opacity = '0.15';
            logoImg.style.filter = 'grayscale(1)';
            
            const noLogoText = document.createElement('div');
            noLogoText.className = 'no-logo-text';
            noLogoText.style.cssText = 'position:absolute; bottom:15px; width:100%; text-align:center; font-size:0.8rem; color:#94a3b8; font-weight:700; text-transform:uppercase; letter-spacing:1px; left:0;';
            noLogoText.textContent = 'Ei logoa';
            logoContainer.appendChild(noLogoText);
            
            logoContainer.style.display = 'flex';
        }

        // Social Media & Contact links
        const phoneItem = document.getElementById('phone-item');
        if (company.puhelin && company.puhelin !== '-') {
            const phoneLink = document.getElementById('display-phone');
            phoneLink.textContent = company.puhelin;
            phoneLink.href = `tel:${company.puhelin}`;
            phoneItem.style.display = 'flex';
        } else {
            phoneItem.style.display = 'none';
        }

        const websiteItem = document.getElementById('website-item');
        const activeWebsite = (company.nettisivu || company.website || (company.enrichedData && (company.enrichedData.website || (company.enrichedData.contacts && company.enrichedData.contacts.contactPage))) || '').trim();
        if (activeWebsite && activeWebsite !== '-') {
            const webLink = document.getElementById('display-website');
            const sanitizedUrl = cleanUrl(activeWebsite, true);
            const displayUrl = sanitizedUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''); // Siivotaan protokolla ja loppuslash
            
            if (displayUrl.length > 25) {
                webLink.textContent = 'www-kotisivulinkki';
            } else {
                webLink.textContent = displayUrl;
            }
            
            webLink.href = sanitizedUrl;
            websiteItem.style.display = 'flex';
            
            // Skaalataan vielä varmuuden vuoksi, jos labelikin on liian pitkä kapeilla näytöillä
            setTimeout(() => fitText(webLink, 10), 50);
        } else {
            websiteItem.style.display = 'none';
        }

        // Google Reviews Link
        if (company.google_reviews_url) {
            const infoPanel = document.querySelector('.info-panel');
            let reviewsItem = document.getElementById('google-reviews-item');
            if (!reviewsItem) {
                reviewsItem = document.createElement('div');
                reviewsItem.id = 'google-reviews-item';
                reviewsItem.className = 'contact-item';
                reviewsItem.innerHTML = `
                    <div>
                        <span>Google Arviot</span>
                        <a id="display-reviews" href="${company.google_reviews_url}" target="_blank" rel="noopener noreferrer" style="color:#f4b400; font-weight:bold;">
                            ⭐ Lue ja jätä arvio
                        </a>
                    </div>
                `;
                // Insert after website item or before social icons
                if (websiteItem) {
                    websiteItem.after(reviewsItem);
                } else {
                    const socialLinks = document.getElementById('social-links');
                    if (socialLinks) infoPanel.insertBefore(reviewsItem, socialLinks);
                }
            } else {
                const reviewsLink = reviewsItem.querySelector('#display-reviews');
                reviewsLink.href = company.google_reviews_url;
            }
        }

        // Skaalataan otsikko sopivaksi
        const titleEl = document.getElementById('display-name');
        setTimeout(() => fitText(titleEl, 16), 50);

        // Uudelleenskaalaus kun ikkunaa muutetaan
        window.addEventListener('resize', () => {
            fitText(titleEl, 16);
            if (company.nettisivu && company.nettisivu !== '-') {
                fitText(document.getElementById('display-website'), 10);
            }
        });

        // Social Icons Section
        const socialIcons = document.getElementById('social-icons');
        if (socialIcons) {
            socialIcons.innerHTML = '';

            // Brand SVG icons – proper logos with brand colors
            const socialMap = {
                facebook: {
                    label: 'Facebook',
                    color: '#1877F2',
                    svg: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="#1877F2" d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97h-1.513c-1.491 0-1.956.93-1.956 1.886v2.269h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/></svg>`
                },
                instagram: {
                    label: 'Instagram',
                    svg: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="ig-grad" cx="30%" cy="107%" r="150%"><stop offset="0%" stop-color="#fdf497"/><stop offset="5%" stop-color="#fdf497"/><stop offset="45%" stop-color="#fd5949"/><stop offset="60%" stop-color="#d6249f"/><stop offset="90%" stop-color="#285AEB"/></radialGradient></defs><path fill="url(#ig-grad)" d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/></svg>`
                },
                linkedin: {
                    label: 'LinkedIn',
                    svg: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="#0A66C2" d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>`
                },
                tiktok: {
                    label: 'TikTok',
                    svg: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path fill="#000000" d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.32 6.32 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.19 8.19 0 004.79 1.53V6.75a4.85 4.85 0 01-1.02-.06z"/></svg>`
                }
            };

            Object.entries(socialMap).forEach(([key, info]) => {
                let val = cleanUrl(company[key] || '');
                if (val && val !== '-') {

                    const a = document.createElement('a');
                    a.href = val;
                    a.target = '_blank';
                    a.rel = 'noopener noreferrer';
                    a.title = info.label;
                    a.style.cssText = 'display:inline-flex; align-items:center; text-decoration:none;';
                    a.innerHTML = `<span style="display:inline-flex; width:32px; height:32px; align-items:center; justify-content:center;">${info.svg}</span>`;
                    socialIcons.appendChild(a);
                    
                    // Merkitään, että tämä some-linkki on jo olemassa
                    company[`has_${key}`] = true;
                }
            });

            // Lisätään puuttuvat some-linkit rikastusdatasta
            if (company.enrichedData && Array.isArray(company.enrichedData.socialLinks)) {
                company.enrichedData.socialLinks.forEach(linkObj => {
                    if (!linkObj || !linkObj.url || !linkObj.platform) return;
                    let platform = linkObj.platform.toLowerCase();
                    if (platform === 'fb') platform = 'facebook';
                    if (platform === 'ig') platform = 'instagram';
                    
                    // Varmistetaan url-muotoilu ja poistetaan mahdolliset virheelliset merkit alusta
                    let url = cleanUrl(linkObj.url.replace(/^\[/, '').split('"')[0].split(']')[0]);
                    
                    if (socialMap[platform] && !company[`has_${platform}`] && url) {
                        const info = socialMap[platform];
                        const a = document.createElement('a');
                        a.href = url;
                        a.target = '_blank';
                        a.rel = 'noopener noreferrer';
                        a.title = info.label;
                        a.style.cssText = 'display:inline-flex; align-items:center; text-decoration:none;';
                        a.innerHTML = `<span style="display:inline-flex; width:32px; height:32px; align-items:center; justify-content:center;">${info.svg}</span>`;
                        socialIcons.appendChild(a);
                        company[`has_${platform}`] = true;
                    }
                });
            }

            // Shared helper: block landline numbers (35814... / 014...) from WhatsApp
            function buildWhatsAppHref(rawWaField, fallbackPhone) {
                const waVal = (rawWaField || '').trim();
                const isDisabled = !waVal || waVal === '-' || waVal === 'false' || waVal === '0';
                const isLandlineDigits = (digits) => /^((00)?35814|014)/.test(digits || '');

                if (!isDisabled) {
                    if (waVal.startsWith('http')) {
                        const urlDigits = waVal.replace(/[^0-9]/g, '');
                        return isLandlineDigits(urlDigits) ? '' : waVal;
                    }
                    const rawNum = waVal === 'true' ? (fallbackPhone || '') : waVal;
                    const waNum = rawNum.replace(/[^0-9]/g, '');
                    return (waNum && !isLandlineDigits(waNum)) ? `https://wa.me/${waNum}` : '';
                }
                if (fallbackPhone && fallbackPhone !== '-') {
                    const waNum = fallbackPhone.replace(/[^0-9]/g, '');
                    return (waNum && !isLandlineDigits(waNum)) ? `https://wa.me/${waNum}` : '';
                }
                return '';
            }

            // WhatsApp: field can be a phone number, 'true', or a full wa.me URL
            const waField = (company.whatsapp || '').trim();
            if (waField && waField !== '-' && waField !== 'false' && waField !== '0') {
                const wa = document.createElement('a');
                const waHref = buildWhatsAppHref(waField, company.puhelin);

                if (waHref) {
                    wa.href = waHref;
                    wa.target = '_blank';
                    wa.rel = 'noopener noreferrer';
                    wa.title = 'WhatsApp';
                    wa.style.cssText = 'font-size: 1.5rem; text-decoration: none; margin-right: 0.5rem; display:inline-flex; align-items:center;';
                    wa.innerHTML = `<svg viewBox="0 0 24 24" width="28" height="28" fill="#25D366" xmlns="http://www.w3.org/2000/svg" style="vertical-align:middle"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.52 14.16c-.23.65-1.35 1.27-1.84 1.33-.48.06-.93.21-3.18-.66-2.69-1.05-4.41-3.82-4.54-4-.13-.18-1.07-1.42-1.07-2.71s.68-1.92.92-2.18c.24-.26.52-.33.69-.33l.5.01c.16 0 .38-.06.59.45.23.54.77 1.87.84 2 .07.14.11.3.02.48-.09.17-.13.28-.26.43l-.39.44c-.13.13-.26.27-.11.53.15.26.66 1.09 1.42 1.77.97.87 1.79 1.14 2.05 1.27.26.13.41.11.56-.07.16-.18.67-.79.85-1.06.18-.27.35-.22.59-.13.24.09 1.52.72 1.78.85.26.13.43.2.5.3.06.11.06.63-.17 1.28z"/></svg>`;
                    socialIcons.appendChild(wa);
                }
            }

            // Share Button
            const shareBtn = document.createElement('button');
            shareBtn.title = 'Jaa yrityskortti';
            shareBtn.style.cssText = 'background:none; border:none; padding:0; cursor:pointer; display:inline-flex; align-items:center; color: var(--primary-blue);';
            shareBtn.innerHTML = `
                <span style="display:inline-flex; width:32px; height:32px; align-items:center; justify-content:center; background:var(--light-blue); border-radius:50%; margin-left: 0.5rem;">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                        <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/>
                    </svg>
                </span>
            `;
            const handleShareClick = (btnElement) => {
                const urlObj = new URL(window.location.href);
                const activeTabBtn = document.querySelector('.tab-btn.active');
                if (activeTabBtn) {
                    urlObj.searchParams.set('tab', activeTabBtn.id.replace('btn-', ''));
                }
                const shareUrl = urlObj.toString();

                const shareData = {
                    title: document.title,
                    text: slogan || description,
                    url: shareUrl
                };

                if (navigator.share) {
                    navigator.share(shareData).catch(err => console.log('Error sharing:', err));
                } else {
                    // Fallback: Copy to clipboard
                    navigator.clipboard.writeText(shareUrl).then(() => {
                        const originalHtml = btnElement.innerHTML;
                        if (btnElement.tagName === 'A') {
                            btnElement.innerHTML = `<span><span class="iconify" data-icon="material-symbols-light:check-circle-outline" style="color:green;"></span></span><strong style="color:green;">Kopioitu!</strong>`;
                        } else {
                            btnElement.innerHTML = '<span style="font-size:0.7rem; color:green; margin-left:0.5rem;">Kopioitu!</span>';
                        }
                        setTimeout(() => { btnElement.innerHTML = originalHtml; }, 2000);
                    }).catch(err => console.error('Could not copy text: ', err));
                }
            };

            shareBtn.onclick = () => handleShareClick(shareBtn);
            socialIcons.appendChild(shareBtn);

            // Lisätään Jaa-nappi myös Käyntikortti-välilehdelle (actions-grid)
            const bcActionsGrid = document.querySelector('#tab-business-card .actions-grid');
            if (bcActionsGrid) {
                const bcShare = document.createElement('a');
                bcShare.href = '#';
                bcShare.className = 'action-card';
                bcShare.innerHTML = `<span><span class="iconify" data-icon="material-symbols-light:share-outline"></span></span><strong>Jaa sivu</strong>`;
                bcShare.onclick = (e) => {
                    e.preventDefault();
                    handleShareClick(bcShare);
                };
                bcActionsGrid.appendChild(bcShare);
            }

            // Lisätään Jaa-nappi myös Lisätiedot-välilehdelle (ai-header)
            const aiHeader = document.querySelector('.ai-header');
            if (aiHeader) {
                const aiShare = shareBtn.cloneNode(true);
                aiShare.onclick = () => handleShareClick(aiShare);
                aiShare.style.marginLeft = 'auto';
                aiShare.style.marginRight = '10px';
                
                // Varmistetaan että header on flexbox
                aiHeader.style.display = 'flex';
                aiHeader.style.alignItems = 'center';
                aiHeader.appendChild(aiShare);
            }
        }

        // --- RIKASTUSDATA: Ajanvaraus ja Ota yhteyttä ---
        const actGrid = document.querySelector('.actions-grid');
        const infoPanel = document.querySelector('.info-panel');
        
        const cleanEnrichedUrl = (url) => {
            if (!url) return '';
            return cleanUrl(url.replace(/^\[/, '').split('"')[0].split(']')[0], true);
        };

        if (company.enrichedData) {
            // 1. Ajanvaraus
            const booking = company.enrichedData.booking;
            if (booking && booking.found && booking.url) {
                const bUrl = cleanEnrichedUrl(booking.url);
                if (bUrl) {
                    // Lisätään quick action gridiin, jos mahdollista
                    if (actGrid) {
                        const actBooking = document.createElement('a');
                        actBooking.href = bUrl;
                        actBooking.target = '_blank';
                        actBooking.rel = 'noopener noreferrer';
                        actBooking.className = 'action-card';
                        actBooking.innerHTML = `<span><span class="iconify" data-icon="material-symbols-light:calendar-month-outline"></span></span><strong>Ajanvaraus</strong>`;
                        actGrid.appendChild(actBooking);
                    }
                    
                    // Lisätään info paneeliin
                    if (infoPanel) {
                        const bookingItem = document.createElement('div');
                        bookingItem.className = 'contact-item';
                        bookingItem.innerHTML = `
                            <div>
                                <span>Ajanvaraus</span>
                                <a href="${bUrl}" target="_blank" rel="noopener noreferrer" style="color:#059669; font-weight:bold;">
                                    📅 Varaa aika tästä
                                </a>
                            </div>
                        `;
                        const firstChild = infoPanel.firstChild;
                        if (firstChild) {
                            infoPanel.insertBefore(bookingItem, firstChild);
                        } else {
                            infoPanel.appendChild(bookingItem);
                        }
                    }
                }
            }

            // 2. Ota yhteyttä (Yhteyslomake / Sähköposti)
            const contacts = company.enrichedData.contacts;
            let contactLinkUrl = '';
            
            // Priorisoidaan contactPage sähköpostin yli
            if (contacts && contacts.contactPage && contacts.contactPage !== '-') {
                contactLinkUrl = cleanEnrichedUrl(contacts.contactPage);
            } else if (company.contact_url && company.contact_url !== '-') {
                contactLinkUrl = cleanEnrichedUrl(company.contact_url);
            } else if (contacts && contacts.email && contacts.email !== '-' && !contacts.email.includes('Ei löytynyt')) {
                // Käytetään mailtoa vain jos käyttäjä hyväksyy, mutta aiemman kommentin perusteella
                // sähköposteja haluttiin poistaa. Tehdään kuitenkin fallback, että jos ei ole contactPagea
                // ja haluttiin "email logo, jos mukana on sähköposti", lisätään silti.
                // Ohjeen mukaan korostetaan yhteyslomake-linkkiä.
                contactLinkUrl = `mailto:${contacts.email.trim()}`;
            }

            if (contactLinkUrl) {
                if (actGrid) {
                    const actContact = document.createElement('a');
                    actContact.href = contactLinkUrl;
                    if (!contactLinkUrl.startsWith('mailto:')) {
                        actContact.target = '_blank';
                        actContact.rel = 'noopener noreferrer';
                    }
                    actContact.className = 'action-card';
                    actContact.innerHTML = `<span><span class="iconify" data-icon="material-symbols-light:mail-outline"></span></span><strong>Ota yhteyttä</strong>`;
                    actGrid.appendChild(actContact);
                }
                
                if (infoPanel) {
                    const contactItem = document.createElement('div');
                    contactItem.className = 'contact-item';
                    contactItem.innerHTML = `
                        <div>
                            <span>Ota yhteyttä</span>
                            <a href="${contactLinkUrl}" ${!contactLinkUrl.startsWith('mailto:') ? 'target="_blank" rel="noopener noreferrer"' : ''} style="color:var(--primary-blue); font-weight:bold;">
                                ✉️ ${contactLinkUrl.startsWith('mailto:') ? 'Lähetä sähköpostia' : 'Siirry yhteyslomakkeelle'}
                            </a>
                        </div>
                    `;
                    // Lisätään ennen sosiaalisia linkkejä
                    const socialLinksContainer = document.getElementById('social-links');
                    if (socialLinksContainer) {
                        infoPanel.insertBefore(contactItem, socialLinksContainer);
                    } else {
                        infoPanel.appendChild(contactItem);
                    }
                }
            }
        }

        // --- UUSI: Suosittelemme lähistöllä (Sidebar) ---
        // Haetaan suositukset joko suoraan tai enrichedDatan kautta
        const aiSeoData = company.ai_and_seo 
            || (company.enrichedData && company.enrichedData.ai_and_seo) 
            || window.__LAUKAAINFO_AI_SEO__ 
            || null;

        if (aiSeoData && aiSeoData.nearby_recommendations && aiSeoData.nearby_recommendations.length > 0) {
            const recommendationsDiv = document.createElement('div');
            recommendationsDiv.className = 'contact-item nearby-recommendations';
            recommendationsDiv.style.cssText = 'margin-top: 1.5rem; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 1.2rem; display: flex; flex-direction: column; gap: 0.8rem;';
            
            let html = `
                <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom: 0.5rem;">
                    <span class="iconify" data-icon="material-symbols-light:location-on-outline" style="font-size: 1.4rem; color: #f59e0b;"></span>
                    <h3 style="margin:0; font-size: 1.1rem; color: #1e293b;">Suosittelemme lähistöllä</h3>
                </div>
            `;
            
            aiSeoData.nearby_recommendations.forEach(rec => {
                // Rakennetaan linkki, jos id löytyy (käytetään puhdasta nimeä tms.)
                const linkHref = rec.company_id ? (window.location.pathname.includes('/yritys/') ? `../yritys/${rec.company_id.replace('company-', '')}.html` : `yrityskortti.html?id=${rec.company_id.replace('company-', '')}`) : '#';
                
                html += `
                    <div style="background: white; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0.8rem; transition: transform 0.2s ease, box-shadow 0.2s ease;">
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.3rem;">
                            ${rec.company_id ? `<a href="${linkHref}" style="font-weight: 700; color: var(--primary-blue); text-decoration: none; font-size: 0.95rem;">${rec.name}</a>` : `<span style="font-weight: 700; color: #334155; font-size: 0.95rem;">${rec.name}</span>`}
                            ${rec.distance_km ? `<span style="font-size: 0.75rem; color: #64748b; background: #f1f5f9; padding: 2px 6px; border-radius: 4px;">${rec.distance_km} km</span>` : ''}
                        </div>
                        <div style="font-size: 0.85rem; color: #475569; margin-bottom: 0.4rem;">${rec.reason}</div>
                        ${rec.type ? `<span style="font-size: 0.75rem; font-weight: 600; color: #059669; background: #dcfce7; padding: 2px 8px; border-radius: 50px;">${rec.type}</span>` : ''}
                    </div>
                `;
            });
            
            recommendationsDiv.innerHTML = html;
            
            if (infoPanel) {
                // Lisätään ennen karttaa tai lopuksi
                const cardMap = document.getElementById('card-map');
                if (cardMap) {
                    infoPanel.insertBefore(recommendationsDiv, cardMap);
                } else {
                    infoPanel.appendChild(recommendationsDiv);
                }
            }
        }

        // Promotional Links & Coupon
        const adSection = document.getElementById('promotional-links-section');
        const adList = document.getElementById('ad-links-list');
        const couponDisplay = document.getElementById('coupon-display');
        const couponText = document.getElementById('coupon-text');

        // Check for text coupon (tarjous or coupon field)
        const couponVal = company.tarjous || company.coupon || '';
        if (couponVal && couponVal !== '-' && couponVal !== 'ei' && couponVal !== 'null') {
            adSection.style.display = 'block';
            couponDisplay.style.display = 'block';
            couponText.textContent = couponVal;
        }

        if (company.mainoslinkit && company.mainoslinkit.length > 0) {
            let links = [];
            try {
                // If it's a string (from CSV), parse it
                links = typeof company.mainoslinkit === 'string' ? JSON.parse(company.mainoslinkit) : company.mainoslinkit;
            } catch (e) { console.error("Error parsing mainoslinkit", e); }

            if (links.length > 0) {
                adSection.style.display = 'block';
                adList.innerHTML = '';
                links.forEach(url => {
                    const a = document.createElement('a');
                    a.href = url;
                    a.target = '_blank';
                    a.className = 'btn-primary';
                    a.style.cssText = 'background: #d2691e; padding: 0.6rem 1.2rem; font-size: 0.9rem;';
                    a.textContent = '📲 Katso tarjous';
                });
            }
        }
        
        // Laukaa-syöte direct link
        if (rawId) {
            adSection.style.display = 'block';
            const a = document.createElement('a');
            a.href = `https://laukaainfo.fi/?feed=open&rowid=${rawId}`;
            a.target = '_blank';
            a.className = 'btn-primary';
            a.style.cssText = 'background: #ff9900; padding: 0.6rem 1.2rem; font-size: 0.9rem; border: none;';
            a.textContent = '📱 Laukaa-syöte';
            adList.appendChild(a);
        }

        // Media Gallery (Images & Videos)
        const galleryContainer = document.getElementById('gallery-container');
        const mainImage = document.getElementById('main-image');
        const thumbnails = document.getElementById('image-thumbnails');

        // Helper to extract YouTube ID
        const getYouTubeId = (url) => {
            if (!url) return null;
            const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
            const match = url.match(regExp);
            return (match && match[2].length === 11) ? match[2] : null;
        };

        const allMedia = company.media || [];
        const renderMedia = (media) => {
            if (media.type === 'video') {
                mainImage.innerHTML = `<iframe src="${media.url}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen style="width:100%; height:100%; border-radius: 20px;"></iframe>`;
            } else {
                mainImage.innerHTML = `<img src="${media.url}" alt="${company.nimi}" style="width:100%; height:100%; object-fit: cover; border-radius: 20px;">`;
            }
        };

        if (allMedia.length > 0) {
            renderMedia(allMedia[0]);
            galleryContainer.style.display = 'block';
            
            // Hide the blue stripe in the header if gallery exists
            const header = document.querySelector('.card-header');
            if (header) header.classList.add('has-gallery');

            if (allMedia.length > 1) {
                thumbnails.innerHTML = '';
                allMedia.forEach(m => {
                    const thumbWrapper = document.createElement('div');
                    thumbWrapper.className = 'thumb-wrapper';
                    thumbWrapper.style.cssText = 'position: relative; cursor: pointer; flex-shrink: 0;';
                    
                    if (m.type === 'video') {
                        const ytId = getYouTubeId(m.url);
                        const ytThumb = ytId ? `https://img.youtube.com/vi/${ytId}/mqdefault.jpg` : null;
                        
                        if (ytThumb) {
                            thumbWrapper.innerHTML = `
                                <img src="${ytThumb}" style="width: 120px; height: 90px; object-fit: cover; border-radius: 12px; border: 2px solid transparent;">
                                <div style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: white; font-size: 1.8rem; text-shadow: 0 0 10px rgba(0,0,0,0.5);">
                                    <i class="fas fa-play-circle"></i>
                                </div>
                            `;
                        } else {
                            thumbWrapper.innerHTML = `
                                <div style="width: 120px; height: 90px; background: #000; border-radius: 12px; display: flex; align-items: center; justify-content: center; color: white; font-size: 2rem;">
                                    <i class="fas fa-play-circle"></i>
                                </div>
                            `;
                        }
                    } else {
                        thumbWrapper.innerHTML = `<img src="${m.url}" style="width: 120px; height: 90px; object-fit: cover; border-radius: 12px; border: 2px solid transparent;">`;
                    }
                    
                    thumbWrapper.onclick = () => renderMedia(m);
                    thumbnails.appendChild(thumbWrapper);
                });
            }
        } else {
            mainImage.innerHTML = `
                <div class="image-placeholder">
                    <img src="logo.png" alt="Ei kuvaa">
                    <div class="placeholder-text">Yrityksen ilmaisprofiilissa ei ole kuvia</div>
                </div>
            `;
            galleryContainer.style.display = 'block';
            thumbnails.innerHTML = '';
        }

        // Hide legacy video section as it's now integrated
        const videoSection = document.getElementById('video-section');
        if (videoSection) videoSection.style.display = 'none';

        // Map & Link
        const mapContainer = document.getElementById('card-map');
        if (company.lat && company.lon && mapContainer) {
            mapContainer.innerHTML = ''; // Clear previous map
            const map = L.map('card-map').setView([company.lat, company.lon], 15);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '&copy; OpenStreetMap'
            }).addTo(map);
            // Tunnistetaan pakettityyppi (Pro tai Premium)
            const pkgValue = (company.package || company.paketti || company.taso || company.tyyppi || company.type || '').toLowerCase();
            const isPro = pkgValue.includes('pro');
            const isPremiumPkg = pkgValue.includes('premium') || pkgValue.includes('maksu') || pkgValue.includes('paid');

            let iconHtml = '';
            let iconClass = 'custom-marker';
            let iconSize = [24, 24];

            if (isPremiumPkg) {
                iconHtml = `
                    <div class="premium-marker-inner pulsing-premium">
                        <div class="marker-dot"></div>
                    </div>
                `;
                iconClass = 'premium-leaflet-marker';
                iconSize = [26, 26];
            } else if (isPro) {
                iconHtml = `
                    <div class="pro-marker-inner pulsing-pro">
                        <div class="marker-dot"></div>
                    </div>
                `;
                iconClass = 'pro-leaflet-marker';
                iconSize = [26, 26];
            } else {
                // Oletusmarkerin väri kategorian mukaan
                const catColor = (typeof categoryColors !== 'undefined' && categoryColors[company.kategoria]) ? categoryColors[company.kategoria] : '#0056b3';
                iconHtml = `
                    <div style="
                        background-color: ${catColor};
                        width: 20px;
                        height: 20px;
                        border-radius: 50% 50% 50% 0;
                        transform: rotate(-45deg);
                        border: 2px solid white;
                        box-shadow: 0 2px 5px rgba(0,0,0,0.3);
                    "></div>
                `;
            }

            const icon = L.divIcon({
                html: iconHtml,
                className: iconClass,
                iconSize: iconSize,
                iconAnchor: [iconSize[0]/2, iconSize[1]],
                popupAnchor: [0, -iconSize[1]]
            });

            L.marker([company.lat, company.lon], { icon: icon }).addTo(map).bindPopup(company.nimi).openPopup();

            // Varmistetaan, että kartta latautuu oikein asettamalla ResizeObserver
            // Tämä pakottaa Leafletin päivittämään koon heti kun säiliön koko muuttuu
            const resizeObserver = new ResizeObserver(() => {
                map.invalidateSize(true);
            });
            resizeObserver.observe(mapContainer);

            requestAnimationFrame(() => {
                map.invalidateSize(true);
            });

            setTimeout(() => {
                map.invalidateSize(true);
            }, 100);

            setTimeout(() => {
                map.invalidateSize(true);
            }, 500);

            // Pidetään myös varalta viiveellä yksi päivitys animointien varalta
            setTimeout(() => map.invalidateSize(true), 1000);
            
            // Tallennetaan map-instanssi globaaliin muuttujaan jotta siihen päästään käsiksi välilehtiä vaihdettaessa
            window.companyMapInstance = map;

            document.getElementById('google-maps-link').href = `https://www.google.com/maps?q=${company.lat},${company.lon}`;
        } else {
            // Fallback for missing coordinates: use karttalinkki or search by name + address
            const mapsLink = document.getElementById('google-maps-link');
            if (company.karttalinkki && company.karttalinkki !== '-') {
                mapsLink.href = company.karttalinkki;
            } else {
                const query = encodeURIComponent(`${company.nimi}, ${company.osoite || 'Laukaa'}`);
                mapsLink.href = `https://www.google.com/maps/search/?api=1&query=${query}`;
            }
        }

        // ImageKit Promotional Images - checks if image exists and adds as link
        const timestamp = new Date().getTime();

        [1, 2].forEach(index => {
            const baseUrl = `https://ik.imagekit.io/vowzx8znjs/mediazoo/offers/${rawId}_${index}`;

            const tryLoad = (extension) => {
                const imagekitUrl = `${baseUrl}.${extension}?updatedAt=${timestamp}&tr=w-1200,f-auto,q-auto`;
                const tempImg = new Image();
                tempImg.onload = () => {
                    // Image found! Add a link button to ad-links-list
                    if (adList) {
                        adSection.style.display = 'block';
                        const a = document.createElement('a');
                        a.href = imagekitUrl;
                        a.target = '_blank';
                        a.className = 'btn-primary';
                        // Gradient style for offer buttons
                        a.style.cssText = 'background: linear-gradient(135deg, #ff9900 0%, #ff5500 100%); padding: 0.8rem 1.5rem; font-size: 1rem; border: none; box-shadow: 0 4px 15px rgba(255, 85, 0, 0.3); color: white; display: inline-flex; align-items: center; gap: 8px;';
                        a.innerHTML = `<span>🔖</span> Katso tarjouskuva ${index}`;
                        adList.appendChild(a);
                    }
                };
                tempImg.onerror = () => {
                    if (extension === 'png') {
                        tryLoad('jpg'); // Fallback to jpg
                    }
                };
                tempImg.src = imagekitUrl;
            };

            tryLoad('png');
        });

        // RSS Feed / Ajankohtaista logic
        if (company.rss && company.rss !== '-' && company.rss !== '') {
            loadRSS(company.rss);
        }

        // Mobile contact bar (floating, bottom of screen on mobile)
        const mobileBar = document.getElementById('mobile-contact-bar');
        if (mobileBar) {
            mobileBar.innerHTML = '';
            let hasBarActions = false;

            if (company.puhelin && company.puhelin !== '-') {
                const phoneNum = company.puhelin.replace(/[^0-9+]/g, '');
                mobileBar.innerHTML += `<a href="tel:${phoneNum}" style="flex:1;background:#28a745;color:white;padding:12px 10px;border-radius:12px;text-align:center;text-decoration:none;font-weight:700;font-size:0.9rem;">📞 Soita</a>`;
                hasBarActions = true;
            }

            const waBarRaw = (company.whatsapp || company.puhelin || '').replace(/[^0-9]/g, '');
            const waBarHref = (waBarRaw && !/^((00)?35814|014)/.test(waBarRaw)) ? `https://wa.me/${waBarRaw}` : '';
            if (waBarHref) {
                mobileBar.innerHTML += `<a href="${waBarHref}" target="_blank" style="flex:1;background:#25D366;color:white;padding:12px 10px;border-radius:12px;text-align:center;text-decoration:none;font-weight:700;font-size:0.9rem;">💬 WhatsApp</a>`;
                hasBarActions = true;
            }

            const web = company.nettisivu || company.website || '';
            if (web && web !== '-') {
                const webUrl = web.startsWith('http') ? web : `http://${web}`;
                mobileBar.innerHTML += `<a href="${webUrl}" target="_blank" style="flex:1;background:#0056b3;color:white;padding:12px 10px;border-radius:12px;text-align:center;text-decoration:none;font-weight:700;font-size:0.9rem;">🌐 Sivut</a>`;
                hasBarActions = true;
            }

            // Show only on mobile
            if (hasBarActions) {
                const updateBarVisibility = () => {
                    mobileBar.style.display = window.innerWidth <= 768 ? 'flex' : 'none';
                };
                updateBarVisibility();
                window.addEventListener('resize', updateBarVisibility);
            }
        }

        // Suositukset / Recommendations
        loadRecommendations(company);

        // SEO JSON-LD -injektointi
        injectJSONLD(company);

        // --- LAUKAAINFO 2.0 DIGITAL BUSINESS CARD LOGIC ---

        // 1. Tab Switching Setup
        const btnBc = document.getElementById('btn-tab-business-card');
        const btnEp = document.getElementById('btn-tab-extended-profile');
        const btnAi = document.getElementById('btn-tab-ai-info');
        const btnPlaces = document.getElementById('btn-tab-places');
        const tabBc = document.getElementById('tab-business-card');
        const tabEp = document.getElementById('tab-extended-profile');
        const tabAi = document.getElementById('tab-ai-info');
        const tabPlaces = document.getElementById('tab-places');

        if (btnBc && btnEp && tabBc && tabEp) {
            const urlTabParams = new URLSearchParams(window.location.search);
            const activeTabParam = urlTabParams.get('tab');
            
            btnBc.classList.remove('active');
            btnEp.classList.remove('active');
            if (btnAi) btnAi.classList.remove('active');
            if (btnPlaces) btnPlaces.classList.remove('active');
            tabBc.style.display = 'none';
            tabEp.style.display = 'none';
            if (tabAi) tabAi.style.display = 'none';
            if (tabPlaces) tabPlaces.style.display = 'none';

            if (activeTabParam === 'tab-extended-profile') {
                btnEp.classList.add('active');
                tabEp.style.display = 'block';
            } else if (activeTabParam === 'tab-ai-info' && btnAi) {
                btnAi.classList.add('active');
                tabAi.style.display = 'block';
            } else if (activeTabParam === 'tab-places' && btnPlaces) {
                btnPlaces.classList.add('active');
                tabPlaces.style.display = 'block';
                loadRelatedPlaces(company.id);
            } else {
                btnBc.classList.add('active');
                tabBc.style.display = 'flex';
            }

            btnBc.onclick = (e) => {
                e.preventDefault();
                btnBc.classList.add('active');
                btnEp.classList.remove('active');
                if (btnAi) btnAi.classList.remove('active');
                if (btnPlaces) btnPlaces.classList.remove('active');
                tabBc.style.display = 'flex';
                tabEp.style.display = 'none';
                if (tabAi) tabAi.style.display = 'none';
                if (tabPlaces) tabPlaces.style.display = 'none';
                
                const url = new URL(window.location);
                url.searchParams.delete('tab');
                window.history.replaceState({}, '', url);
                
                if (window.companyMapInstance) {
                    setTimeout(() => window.companyMapInstance.invalidateSize(true), 50);
                }
            };
            btnEp.onclick = (e) => {
                e.preventDefault();
                btnEp.classList.add('active');
                btnBc.classList.remove('active');
                if (btnAi) btnAi.classList.remove('active');
                if (btnPlaces) btnPlaces.classList.remove('active');
                tabBc.style.display = 'none';
                tabEp.style.display = 'block';
                if (tabAi) tabAi.style.display = 'none';
                if (tabPlaces) tabPlaces.style.display = 'none';
                
                const url = new URL(window.location);
                url.searchParams.set('tab', 'tab-extended-profile');
                window.history.replaceState({}, '', url);
                
                if (window.companyMapInstance) {
                    setTimeout(() => window.companyMapInstance.invalidateSize(true), 50);
                }
            };
            if (btnAi) {
                btnAi.onclick = (e) => {
                    e.preventDefault();
                    btnAi.classList.add('active');
                    btnBc.classList.remove('active');
                    btnEp.classList.remove('active');
                    if (btnPlaces) btnPlaces.classList.remove('active');
                    tabBc.style.display = 'none';
                    tabEp.style.display = 'none';
                    if (tabAi) tabAi.style.display = 'block';
                    if (tabPlaces) tabPlaces.style.display = 'none';
                    
                    const url = new URL(window.location);
                    url.searchParams.set('tab', 'tab-ai-info');
                    window.history.replaceState({}, '', url);
                };
            }
            if (btnPlaces && tabPlaces) {
                let placesLoaded = false;
                btnPlaces.onclick = (e) => {
                    e.preventDefault();
                    btnPlaces.classList.add('active');
                    btnBc.classList.remove('active');
                    btnEp.classList.remove('active');
                    if (btnAi) btnAi.classList.remove('active');
                    tabBc.style.display = 'none';
                    tabEp.style.display = 'none';
                    if (tabAi) tabAi.style.display = 'none';
                    tabPlaces.style.display = 'block';
                    
                    const url = new URL(window.location);
                    url.searchParams.set('tab', 'tab-places');
                    window.history.replaceState({}, '', url);

                    if (!placesLoaded) {
                        placesLoaded = true;
                        loadRelatedPlaces(company.id);
                    }
                };
            }
        }

        // 2. Cover Banner
        const coverPhoto = document.getElementById('bc-cover-photo');
        if (coverPhoto) {
            coverPhoto.style.display = 'flex';
            if (company.media && company.media.length > 0) {
                coverPhoto.style.backgroundImage = `url('${company.media[0].url}')`;
                coverPhoto.classList.add('has-photo');
            } else {
                coverPhoto.style.backgroundImage = 'linear-gradient(135deg, #4caf50 0%, #2e7d32 100%)';
                coverPhoto.classList.remove('has-photo');
            }
        }

        // 3. Shortened Address & Mock High-Quality Rating in Modern Header Banner
        const displayAddressShort = document.getElementById('display-address-short');
        const displayPostalCity = document.getElementById('display-postal-city');
        if (displayAddressShort) {
            const fullAddress = company.osoite || 'Laukaa';
            const parts = fullAddress.split(',');
            displayAddressShort.textContent = parts[0].trim();
            if (displayPostalCity) {
                if (parts.length > 1) {
                    displayPostalCity.textContent = parts[1].trim();
                    displayPostalCity.style.display = 'block';
                } else {
                    displayPostalCity.style.display = 'none';
                }
            }
        }

        const ratingStars = document.getElementById('display-rating-stars');
        if (ratingStars) {
            if (company.google_reviews_url && company.google_reviews_url !== '-') {
                ratingStars.style.display = 'inline-flex';
                ratingStars.href = company.google_reviews_url;
            } else {
                ratingStars.style.display = 'none';
            }
        }

        // 4. Quick Action Grid Bindings
        const actCall = document.getElementById('act-call');
        const actRoute = document.getElementById('act-route');
        const actWeb = document.getElementById('act-web');
        const actWa = document.getElementById('act-wa');

        if (actCall) {
            if (company.puhelin && company.puhelin !== '-') {
                actCall.href = `tel:${company.puhelin.replace(/[^0-9+]/g, '')}`;
                actCall.style.display = 'flex';
            } else {
                actCall.style.display = 'none';
            }
        }

        if (actWa) {
            const waField = (company.whatsapp || '').trim();
            const isLandlineDigits = (digits) => /^((00)?35814|014)/.test(digits || '');
            let waHref = '';
            if (waField && waField !== '-' && waField !== 'false' && waField !== '0') {
                if (waField.startsWith('http')) {
                    const urlDigits = waField.replace(/[^0-9]/g, '');
                    if (!isLandlineDigits(urlDigits)) waHref = waField;
                } else if (waField === 'true') {
                    const waNum = (company.puhelin || '').replace(/[^0-9]/g, '');
                    if (waNum && !isLandlineDigits(waNum)) waHref = `https://wa.me/${waNum}`;
                } else {
                    const waNum = waField.replace(/[^0-9]/g, '');
                    if (waNum && !isLandlineDigits(waNum)) waHref = `https://wa.me/${waNum}`;
                }
            } else if (company.puhelin && company.puhelin !== '-') {
                const waNum = company.puhelin.replace(/[^0-9]/g, '');
                if (waNum && !isLandlineDigits(waNum)) waHref = `https://wa.me/${waNum}`;
            }

            if (waHref) {
                actWa.href = waHref;
                actWa.style.display = 'flex';
            } else {
                actWa.style.display = 'none';
            }
        }

        if (actRoute) {
            if (company.lat && company.lon) {
                actRoute.href = `https://www.google.com/maps?q=${company.lat},${company.lon}`;
            } else if (company.karttalinkki && company.karttalinkki !== '-') {
                actRoute.href = company.karttalinkki;
            } else {
                const query = encodeURIComponent(`${company.nimi}, ${company.osoite || 'Laukaa'}`);
                actRoute.href = `https://www.google.com/maps/search/?api=1&query=${query}`;
            }
        }

        if (actWeb) {
            const actWebUrl = (company.nettisivu || company.website || (company.enrichedData && (company.enrichedData.website || (company.enrichedData.contacts && company.enrichedData.contacts.contactPage))) || '').trim();
            if (actWebUrl && actWebUrl !== '-') {
                actWeb.href = cleanUrl(actWebUrl, true);
                actWeb.style.display = 'flex';
            } else {
                actWeb.style.display = 'none';
            }
        }

        // 5. Dynamic Capability Badges
        const capBlock = document.getElementById('bc-capabilities');
        const capList = document.getElementById('bc-capabilities-list');
        if (capBlock && capList) {
            const rawTags = (company.tags || '').split(',').map(t => t.trim()).filter(t => t.length > 0 && t !== '-');
            const rawPalvelu = (company.palvelutapa || '').split(',').map(t => t.trim()).filter(t => t.length > 0 && t !== '-');
            const allBadges = [...new Set([...rawTags, ...rawPalvelu])];

            if (allBadges.length > 0) {
                capList.innerHTML = '';
                allBadges.forEach(badge => {
                    const span = document.createElement('span');
                    span.className = 'cap-badge';
                    let emoji = '⚡';
                    const bLower = badge.toLowerCase();
                    if (bLower.includes('ruoka') || bLower.includes('ravintola') || bLower.includes('kahvila')) emoji = '🍴';
                    else if (bLower.includes('mökk') || bLower.includes('majoit')) emoji = '🏡';
                    else if (bLower.includes('auto') || bLower.includes('huolto') || bLower.includes('renka')) emoji = '🚗';
                    else if (bLower.includes('kauneus') || bLower.includes('kampa') || bLower.includes('partur')) emoji = '✂';
                    else if (bLower.includes('terveys') || bLower.includes('hiero') || bLower.includes('lääk')) emoji = '⚕';
                    else if (bLower.includes('toimipiste')) emoji = '🏢';
                    else if (bLower.includes('kotikäynti')) emoji = '🏠';
                    else if (bLower.includes('etäpalvelu')) emoji = '💻';
                    else if (bLower.includes('toimitus')) emoji = '🚚';
                    
                    span.innerHTML = `<span>${emoji}</span> ${badge}`;
                    span.style.cursor = 'pointer';
                    span.dataset.tag = badge;
                    capList.appendChild(span);
                });

                // Single delegated click listener on the container
                capList.addEventListener('click', function(e) {
                    const badge = e.target.closest('.cap-badge');
                    if (badge && badge.dataset.tag) {
                        window.openTagModal(badge.dataset.tag);
                    }
                });

                capBlock.style.display = 'block';
            } else {
                capBlock.style.display = 'none';
            }
        }

        // 6. Short Slogan / Slogan Intro block
        const introBlock = document.getElementById('bc-intro-block');
        const shortIntro = document.getElementById('bc-short-intro');
        if (introBlock && shortIntro) {
            if (slogan) {
                shortIntro.textContent = `”${slogan}”`;
                introBlock.style.display = 'block';
            } else {
                introBlock.style.display = 'none';
            }
        }

        // 7. Status announcement banner (Yrittäjän päivitys)
        const bcStatusBanner = document.getElementById('bc-status-banner');
        const bcStatusText = document.getElementById('bc-status-text');
        if (bcStatusBanner && bcStatusText) {
            const statusMsg = company.status || company.ilmoitus || company.announcement;
            if (statusMsg && statusMsg !== '-') {
                bcStatusText.textContent = statusMsg;
                bcStatusBanner.style.display = 'block';
            } else {
                bcStatusBanner.style.display = 'none';
            }
        }

        // 8. Ajankohtaista news block (Yrittäjän päivitys)
        const bcNewsBlock = document.getElementById('bc-news-block');
        const bcNewsTitle = document.getElementById('bc-news-title');
        const bcNewsDate = document.getElementById('bc-news-date');
        const bcNewsText = document.getElementById('bc-news-text');
        const bcNewsLink = document.getElementById('bc-news-link');
        
        if (bcNewsBlock && bcNewsTitle && bcNewsDate && bcNewsText && bcNewsLink) {
            if (company.news_title && company.news_title !== '-') {
                bcNewsTitle.textContent = company.news_title;
                bcNewsDate.textContent = company.news_date || '';
                bcNewsText.textContent = company.news_text || '';
                if (company.news_link && company.news_link !== '-') {
                    bcNewsLink.href = company.news_link;
                    bcNewsLink.style.display = 'inline-flex';
                } else {
                    bcNewsLink.style.display = 'none';
                }
                bcNewsBlock.style.display = 'block';
            } else {
                bcNewsBlock.style.display = 'none';
            }
        }

        // 9. QR code generation
        const qrImg = document.getElementById('bc-qr-code');
        const printQrImg = document.getElementById('print-qr-image');
        const downloadQrLink = document.getElementById('btn-download-qr');
        
        if (qrImg) {
            const currentUrl = window.location.href;
            const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(currentUrl)}`;
            qrImg.src = qrApiUrl;
            if (printQrImg) {
                printQrImg.src = qrApiUrl;
            }
            if (downloadQrLink) {
                downloadQrLink.href = qrApiUrl;
                downloadQrLink.target = '_blank';
            }
            
            const printCardLink = document.getElementById('print-card-link');
            if (printCardLink) {
                printCardLink.href = currentUrl;
                printCardLink.textContent = "Yrityskortti-linkki";
            }
        }

        // 10. Jaa digitaalinen käyntikortti Button
        const btnShare = document.getElementById('btn-share-link');
        if (btnShare) {
            btnShare.onclick = async (e) => {
                e.preventDefault();
                if (navigator.share) {
                    try {
                        await navigator.share({
                            title: `${company.nimi} – Digitaalinen Käyntikortti`,
                            text: `Tutustu yritykseen ${company.nimi} LaukaaInfo-palvelussa!`,
                            url: window.location.href
                        });
                    } catch (err) {
                        console.log('Share failed/cancelled:', err);
                    }
                } else {
                    try {
                        await navigator.clipboard.writeText(window.location.href);
                        const originalText = btnShare.innerHTML;
                        btnShare.innerHTML = '<span>✔</span> Kopioitu leikepöydälle!';
                        btnShare.style.backgroundColor = '#16a34a';
                        btnShare.style.color = 'white';
                        setTimeout(() => {
                            btnShare.innerHTML = originalText;
                            btnShare.style.backgroundColor = '';
                            btnShare.style.color = '';
                        }, 2000);
                    } catch (err) {
                        alert('Kopioi linkki: ' + window.location.href);
                    }
                }
            };
        }

        // 11. Tallenna yhteystiedot vCard Button
        const btnSaveContact = document.getElementById('btn-save-contact');
        if (btnSaveContact) {
            btnSaveContact.onclick = (e) => {
                e.preventDefault();
                const vcard = [
                    'BEGIN:VCARD',
                    'VERSION:3.0',
                    `FN:${company.nimi}`,
                    `ORG:${company.nimi}`,
                    `TITLE:${company.kategoria || ''}`,
                    company.puhelin && company.puhelin !== '-' ? `TEL;TYPE=WORK,VOICE:${company.puhelin}` : '',
                    company.osoite && company.osoite !== '-' ? `ADR;TYPE=WORK:;;${company.osoite};;;;` : '',
                    company.nettisivu && company.nettisivu !== '-' ? `URL;TYPE=WORK:${cleanUrl(company.nettisivu, true)}` : '',
                    `NOTE:LaukaaInfo Digitaalinen Käyntikortti - ${slogan || ''}`,
                    'END:VCARD'
                ].filter(line => line.length > 0).join('\r\n');

                const blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${slugify(company.nimi)}.vcf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            };
        }

        // 12. Tulosta PDF-esite Button & print template setup
        const printLogo = document.getElementById('print-logo');
        const printName = document.getElementById('print-name');
        const printCategory = document.getElementById('print-category');
        const printPhone = document.getElementById('print-phone');
        const printPhoneRow = document.getElementById('print-phone-row');
        const printAddress = document.getElementById('print-address');
        const printAddressRow = document.getElementById('print-address-row');
        const printWebsite = document.getElementById('print-website');
        const printWebsiteRow = document.getElementById('print-website-row');
        const printIntro = document.getElementById('print-intro');
        const printIntroRow = document.getElementById('print-intro-row');

        if (printName) printName.textContent = company.nimi;
        if (printCategory) printCategory.textContent = company.kategoria;
        
        if (printPhone) {
            if (company.puhelin && company.puhelin !== '-') {
                printPhone.textContent = company.puhelin;
                printPhoneRow.style.display = 'block';
            } else {
                printPhoneRow.style.display = 'none';
            }
        }
        if (printAddress) {
            if (company.osoite && company.osoite !== '-') {
                printAddress.textContent = company.osoite;
                printAddressRow.style.display = 'block';
            } else {
                printAddressRow.style.display = 'none';
            }
        }
        if (printWebsite) {
            if (company.nettisivu && company.nettisivu !== '-') {
                const websiteUrl = cleanUrl(company.nettisivu, true);
                printWebsite.textContent = company.nettisivu;
                printWebsite.href = websiteUrl;
                printWebsiteRow.style.display = 'block';
            } else {
                printWebsiteRow.style.display = 'none';
            }
        }
        if (printIntro) {
            if (slogan) {
                printIntro.textContent = `"${slogan}"`;
                printIntroRow.style.display = 'block';
            } else {
                printIntroRow.style.display = 'none';
            }
        }
        if (printLogo) {
            if (company.logo && company.logo !== '-') {
                printLogo.src = company.logo;
                printLogo.style.display = 'block';
            } else if (company.media && company.media.length > 0) {
                printLogo.src = company.media[0].url;
                printLogo.style.display = 'block';
            } else {
                printLogo.style.display = 'none';
            }
        }

        const btnPrint = document.getElementById('btn-print-pdf');
        if (btnPrint) {
            btnPrint.onclick = (e) => {
                e.preventDefault();
                window.print();
            };
        }

        // 13. Pienet Vinkit
        loadYritysVinkit(company.id);

        // 14. AI & SEO -lisädata (ai_and_seo)
        // Ensin yritetään renderöidä jo tiedossa olevalla datalla (esim. window.__LAUKAAINFO_AI_SEO__)
        renderAiAndSeo(company);
        // Jos ai_and_seo puuttuu company-objektista (dynaaminen sivu), haetaan se profilointitiedostoista
        if (!company.ai_and_seo && !(company.enrichedData && company.enrichedData.ai_and_seo) && !window.__LAUKAAINFO_AI_SEO__) {
            loadAiAndSeoFromProfiling(company.id).then(aiSeo => {
                if (aiSeo) {
                    company.ai_and_seo = aiSeo;
                    renderAiAndSeo(company);
                }
            });
        }
        loadAiContentFromSupabase(company.id);

        // 15. Kohtaamiset integraatio
        renderKohtaamisetForYritys(company);

        // 16. Liittyvät paikat integraatio
        renderRelatedPlacesForYritys(company.id);

        // 17. Lähipaikat tag-pilvi
        renderNearbyPlacesForCompany(company.id);

        // 18. Julkaisut Supabase posts-taulusta (organization_id-kytkentä)
        // organization_id = rawId (ilman "company-"-etuliitettä)
        loadOrgPosts(rawId, company.nimi);
    }

    async function renderKohtaamisetForYritys(company) {
        if (typeof fetchEncounters !== 'function' || typeof categories === 'undefined') return;
        try {
            const allEncounters = await fetchEncounters();
            
            // 1. Yrityksen omat ilmoitukset (täsmäävä company_id)
            const ownEncounters = allEncounters.filter(ad => ad.company_id === company.id || ad.company_id === String(company.id).replace('company-', ''));
            
            if (ownEncounters.length > 0) {
                const box = document.getElementById('company-encounters-box');
                const list = document.getElementById('company-encounters-list');
                const btnAdd = document.getElementById('btn-add-encounter');
                if (box && list) {
                    list.innerHTML = '';
                    ownEncounters.forEach(ad => {
                        const cat = categories[ad.type] || categories['need_help'];
                        const linkBase = window.location.pathname.includes('/yritys/') ? '../' : '';
                        list.innerHTML += `<a href="${linkBase}ilmoituskortti.html?id=${ad.id}" style="display:block;text-decoration:none;color:inherit;background:#f8fafc;border-radius:12px;padding:1rem;border-left:4px solid ${cat.color};transition:background 0.2s;margin-bottom:0.75rem;">
                            <div style="font-size:0.75rem;font-weight:800;text-transform:uppercase;color:${cat.color};margin-bottom:0.3rem;">${cat.icon} ${cat.title}</div>
                            <h3 style="font-size:1.05rem;color:var(--secondary-blue);margin:0 0 0.4rem 0;">${ad.title}</h3>
                            <div style="font-size:0.85rem;font-weight:600;color:var(--dark-text);">${ad.price_info || ''}</div>
                        </a>`;
                    });
                    if (btnAdd) {
                        btnAdd.style.display = 'none'; // Ilmoitukset tehdään sovelluksessa
                    }
                    box.style.display = 'block';
                }
            } else {
                // Piilotetaan boxi jos ei ilmoituksia, mutta pidetään lisäysnappula näkyvillä omistajalle?
                // Yleisölle piilotetaan.
                const box = document.getElementById('company-encounters-box');
                if (box) box.style.display = 'none';
            }

            // 2. Lähistön ilmoitukset (Aiempien tapojen mukaan)
            const coNameLower = (company.nimi || '').toLowerCase();
            const coCityLower = (company.osoite || '').toLowerCase();
            const related = allEncounters.filter(function(ad) {
                // Ohitetaan omat ilmoitukset
                if (ad.company_id === company.id || ad.company_id === String(company.id).replace('company-', '')) return false;

                var loc = (ad.location || '').toLowerCase();
                var desc = (ad.description || '').toLowerCase();
                var title = (ad.title || '').toLowerCase();
                return desc.includes(coNameLower) || title.includes(coNameLower) ||
                       (coCityLower && loc.length > 3 && coCityLower.includes(loc));
            }).slice(0, 5);
            
            if (related.length > 0) {
                var container = document.getElementById('tab-business-card');
                if (!container) return;
                
                // Katsotaan onko jo lisätty, jos ei niin luodaan.
                let box = document.getElementById('related-encounters-box');
                if (!box) {
                    box = document.createElement('div');
                    box.id = 'related-encounters-box';
                    box.className = 'bc-block';
                    box.style.marginTop = '1.5rem';
                    container.appendChild(box);
                }
                
                const linkBase = window.location.pathname.includes('/yritys/') ? '../' : '';
                var cardsHtml = '';
                related.forEach(function(ad) {
                    var cat = categories[ad.type] || categories['need_help'];
                    cardsHtml += '<a href="' + linkBase + 'ilmoituskortti.html?id=' + ad.id + '" style="display:block;text-decoration:none;color:inherit;background:#f8fafc;border-radius:12px;padding:1rem;border-left:4px solid ' + cat.color + ';transition:background 0.2s;margin-bottom:0.75rem;">'
                        + '<div style="font-size:0.75rem;font-weight:800;text-transform:uppercase;color:' + cat.color + ';margin-bottom:0.3rem;">' + cat.icon + ' ' + cat.title + '</div>'
                        + '<h3 style="font-size:1.05rem;color:var(--secondary-blue);margin:0 0 0.4rem 0;">' + ad.title + '</h3>'
                        + '<div style="font-size:0.85rem;font-weight:600;color:var(--dark-text);">' + (ad.price_info || '') + '</div>'
                        + '</a>';
                });
                box.innerHTML = '<h2 style="font-size:1.3rem;color:var(--secondary-blue);margin-top:0;margin-bottom:0.75rem;">Katso myös alueen ilmoituksia</h2>'
                    + '<p style="font-size:0.9rem;color:var(--light-text);margin-bottom:1rem;">Esimerkkejä paikallisista ilmoituksista ja toiveista:</p>'
                    + cardsHtml
                    + '<a href="kohtaamiset.html" style="display:block;text-align:center;color:var(--primary-blue);font-weight:700;margin-top:1rem;text-decoration:none;">Katso kaikkia ilmoituksia &raquo;</a>';
            }
        } catch(e) {
            console.error('Kohtaamiset error:', e);
        }
    }

    /**
     * loadOrgPosts — Lataa ja renderöi organisaation omat julkaisut Supabase posts-taulusta.
     * Kytkeytyy organization_id-kenttään (= rawId, ilman "company-"-etuliitettä).
     * Lisää #org-posts-section -osion card-content:n sisälle.
     *
     * @param {string} orgId  - Organisaation ID (rawId)
     * @param {string} orgName - Näytettävä nimi otsikossa
     */
    async function loadOrgPosts(orgId, orgName) {
        if (!orgId) return;

        // Käytetään window.aiSb (LaukaaInfo Supabase), tai window.LaukaaSupabase varmuuskopio
        const sb = window.aiSb || window.LaukaaSupabase;
        if (!sb) {
            console.warn('[loadOrgPosts] Supabase-client ei saatavilla');
            return;
        }

        try {
            const cleanOrgId = String(orgId).replace(/^company-/, '');
            const idSet = new Set([String(orgId), cleanOrgId, `company-${cleanOrgId}`].filter(Boolean));
            if (orgName && String(orgName).trim()) {
                try {
                    const { data: matchedPlaces } = await sb
                        .from('places')
                        .select('id')
                        .ilike('name', String(orgName).trim())
                        .limit(10);
                    if (Array.isArray(matchedPlaces)) {
                        matchedPlaces.forEach(pl => {
                            if (pl && pl.id) idSet.add(String(pl.id));
                        });
                    }
                } catch (_) {}
            }
            const candidateIds = Array.from(idSet);
            const inList = candidateIds.join(',');

            // Haetaan enintään 10 viimeisintä julkista julkaisua (organization_id, target_id tai place_id)
            const { data: posts, error } = await sb
                .from('posts')
                .select(`
                    id,
                    title,
                    description,
                    content,
                    type,
                    visibility,
                    status,
                    created_at,
                    expires_at,
                    event_start_at,
                    image_url,
                    studio_meta,
                    content_contexts (
                        place_id,
                        tag_id,
                        relation
                    )
                `)
                .or(`organization_id.eq.${cleanOrgId},target_id.in.(${inList}),place_id.in.(${inList})`)
                .neq('status', 'deleted')
                .neq('status', 'archived')
                .neq('status', 'cleanup_pending')
                .order('created_at', { ascending: false })
                .limit(10);

            if (error) {
                console.warn('[loadOrgPosts] Supabase virhe:', error.message);
                return;
            }

            // Haetaan myös hyväksytyt kohdekorttipäivitykset (pending_places)
            let approvedPlaces = [];
            try {
                const uuidOnlyIds = candidateIds.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id)));
                let ppQuery = sb
                    .from('pending_places')
                    .select('id, name, short_description, hero_image_url, updated_at, created_at, status, place_id')
                    .eq('status', 'approved')
                    .order('updated_at', { ascending: false })
                    .limit(3);
                if (uuidOnlyIds.length > 0 && orgName && String(orgName).trim()) {
                    ppQuery = ppQuery.or(`place_id.in.(${uuidOnlyIds.join(',')}),name.ilike.${String(orgName).trim().replace(/,/g, '')}`);
                } else if (uuidOnlyIds.length > 0) {
                    ppQuery = ppQuery.in('place_id', uuidOnlyIds);
                } else if (orgName && String(orgName).trim()) {
                    ppQuery = ppQuery.ilike('name', String(orgName).trim());
                } else {
                    ppQuery = null;
                }
                if (ppQuery) {
                    const { data: ppRows } = await ppQuery;
                    if (Array.isArray(ppRows)) approvedPlaces = ppRows;
                }
            } catch (_) {}

            if ((!posts || posts.length === 0) && approvedPlaces.length === 0) return;

            // --- Renderöinti ---
            const cardContent = document.getElementById('card-content');
            if (!cardContent) return;

            // Vältetään duplikaatit (esim. rapid re-render)
            if (document.getElementById('org-posts-section')) return;

            const typeEmoji = {
                event:        '📅',
                announcement: '📣',
                news:         '📰',
                offer:        '🏷️',
                request:      '🙏',
                project:      '🚀',
                general:      '📌'
            };

            const linkBase = window.location.pathname.includes('/yritys/') ? '../' : '';
            const now = new Date();

            const ONE_DAY_MS = 24 * 60 * 60 * 1000;
            const isPlacePost = (p) => {
                const t = String(p?.type || '').toLowerCase();
                return t === 'place' || t === 'kohdekortti' || Boolean(p?.studio_meta && p.studio_meta.pending_place_id);
            };

            const cardsHtml = (posts || []).map(p => {
                let isExpired = p.expires_at && new Date(p.expires_at) < now;
                if (!isExpired && (p.type === 'event' || p.event_end_at || p.event_start_at)) {
                    const end = p.event_end_at || p.event_start_at;
                    if (end) {
                        const d = new Date(end);
                        if (!isNaN(d.getTime())) {
                            if (typeof end === 'string' && !end.includes('T') && !end.includes(':')) d.setHours(23, 59, 59, 999);
                            if (now.getTime() > d.getTime() + ONE_DAY_MS) isExpired = true;
                        }
                    }
                }
                if (!isExpired && (p.type === 'offer' || p.offer_end_at)) {
                    if (p.offer_end_at) {
                        const d = new Date(p.offer_end_at);
                        if (!isNaN(d.getTime())) {
                            d.setHours(23, 59, 59, 999);
                            if (now.getTime() > d.getTime() + ONE_DAY_MS) isExpired = true;
                        }
                    }
                }
                if (isExpired) return ''; // Ohita vanhentuneet

                const emoji = typeEmoji[p.type] || '📌';
                const title = p.title || '';
                const rawText = p.description || p.content || '';
                const excerpt = rawText ? rawText.replace(/<[^>]+>/g, '').substring(0, 140) : '';
                const metaImgs = Array.isArray(p.studio_meta && p.studio_meta.images) ? p.studio_meta.images : [];
                const postImgs = [...new Set([p.image_url, ...metaImgs].filter(Boolean))];
                const safeJsonImgs = JSON.stringify(postImgs).replace(/"/g, '&quot;');
                const safeTitleAttr = String(title).replace(/"/g, '&quot;');
                const sliderHtml = postImgs.length > 0
                    ? `<div style="display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;margin:0.5rem 0;padding-bottom:4px;">
                        ${postImgs.map((u, imgIdx) => `<img src="${u}" alt="${safeTitleAttr}" loading="lazy" onclick="event.preventDefault();event.stopPropagation();window.openOrgPostLightbox(${safeJsonImgs},${imgIdx},'${safeTitleAttr.replace(/'/g, "\\'")}');" style="height:150px;width:${postImgs.length > 1 ? '220px' : '100%'};max-width:100%;object-fit:cover;border-radius:10px;flex-shrink:0;scroll-snap-align:start;border:1px solid #e2e8f0;cursor:zoom-in;" />`).join('')}
                       </div>`
                    : '';
                const dateStr = p.event_start_at
                    ? new Date(p.event_start_at).toLocaleDateString('fi-FI', { day: 'numeric', month: 'long' })
                    : new Date(p.created_at).toLocaleDateString('fi-FI', { day: 'numeric', month: 'short' });

                const placeIds = [...new Set((p.content_contexts || []).map(c => c.place_id).filter(Boolean))];
                const tagIds = [...new Set((p.content_contexts || []).map(c => c.tag_id).filter(Boolean))];

                const placeTags = placeIds.length > 0
                    ? `<div style="font-size:0.75rem;color:#64748b;margin-top:0.4rem;">📍 ${placeIds.length} paikkaa</div>`
                    : '';
                const themeTags = tagIds
                    .map(t => `<span style="display:inline-block;font-size:0.7rem;background:#f0fdf4;color:#166534;border:1px solid #bbf7d0;border-radius:50px;padding:1px 7px;margin:0 2px;">${t}</span>`)
                    .join('');

                const visibilityNote = p.visibility === 'link'
                    ? '<span style="font-size:0.7rem;background:#fef3c7;color:#92400e;border-radius:50px;padding:1px 7px;margin-left:4px;">🔒 Rajattu</span>'
                    : '';

                const isPlace = isPlacePost(p);
                const targetHref = isPlace
                    ? `${linkBase}kohdekortti.html?id=${encodeURIComponent((p.studio_meta && p.studio_meta.pending_place_id) || p.place_id || p.id)}`
                    : `${linkBase}seina.html?post=${p.id}`;
                const typeBadgeLabel = isPlace ? '📍 Kohdekortti · Päivitetty' : `${emoji} ${p.type || 'julkaisu'}`;

                return `
                    <a href="${targetHref}"
                       style="display:block;text-decoration:none;color:inherit;
                              background:#f8fafc;border-radius:12px;padding:0.9rem 1rem;
                              border-left:4px solid #059669;transition:background 0.15s;
                              margin-bottom:0.6rem;"
                       onmouseover="this.style.background='#f0fdf4'"
                       onmouseout="this.style.background='#f8fafc'">
                        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
                            <div style="font-size:0.75rem;font-weight:800;text-transform:uppercase;
                                        color:#059669;margin-bottom:0.3rem;letter-spacing:0.3px;">
                                ${typeBadgeLabel}${visibilityNote}
                            </div>
                            <div style="font-size:0.72rem;color:#94a3b8;white-space:nowrap;">${dateStr}</div>
                        </div>
                        <div style="font-weight:700;color:#1e293b;font-size:1rem;margin-bottom:0.3rem;
                                    font-family:'Outfit','Inter',sans-serif;">${title}</div>
                        ${sliderHtml}
                        ${excerpt ? `<div style="font-size:0.85rem;color:#475569;line-height:1.4;">${excerpt}${rawText.length > 140 ? '…' : ''}</div>` : ''}
                        ${placeTags}
                        ${themeTags ? `<div style="margin-top:0.4rem;">${themeTags}</div>` : ''}
                    </a>`;
            }).filter(h => h.length > 0).join('');

            const hasPlacePost = (posts || []).some(isPlacePost);
            const placeCardsHtml = (!hasPlacePost && approvedPlaces.length > 0)
                ? approvedPlaces.map(pp => {
                    const ppDate = new Date(pp.updated_at || pp.created_at).toLocaleDateString('fi-FI', { day: 'numeric', month: 'short' });
                    const ppImg = pp.hero_image_url
                        ? `<img src="${pp.hero_image_url}" alt="${String(pp.name || '').replace(/"/g, '&quot;')}" loading="lazy" style="height:150px;width:100%;object-fit:cover;border-radius:10px;margin:0.5rem 0;border:1px solid #e2e8f0;" />`
                        : '';
                    const ppDesc = pp.short_description ? String(pp.short_description).slice(0, 140) : 'Tutustu päivitettyyn kohdekorttiin, aukioloaikoihin ja kuviin.';
                    return `
                        <a href="${linkBase}kohdekortti.html?id=${encodeURIComponent(pp.id)}"
                           style="display:block;text-decoration:none;color:inherit;
                                  background:#f8fafc;border-radius:12px;padding:0.9rem 1rem;
                                  border-left:4px solid #0284c7;transition:background 0.15s;
                                  margin-bottom:0.6rem;"
                           onmouseover="this.style.background='#f0f9ff'"
                           onmouseout="this.style.background='#f8fafc'">
                            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
                                <div style="font-size:0.75rem;font-weight:800;text-transform:uppercase;
                                            color:#0284c7;margin-bottom:0.3rem;letter-spacing:0.3px;">
                                    📍 Kohdekortti · Päivitetty esittely
                                </div>
                                <div style="font-size:0.72rem;color:#94a3b8;white-space:nowrap;">${ppDate}</div>
                            </div>
                            <div style="font-weight:700;color:#1e293b;font-size:1rem;margin-bottom:0.3rem;
                                        font-family:'Outfit','Inter',sans-serif;">${pp.name || orgName}</div>
                            ${ppImg}
                            <div style="font-size:0.85rem;color:#475569;line-height:1.4;">${ppDesc} →</div>
                        </a>`;
                }).join('')
                : '';

            const allCardsHtml = `${placeCardsHtml}${cardsHtml}`;
            if (!allCardsHtml) return;

            const section = document.createElement('div');
            section.id = 'org-posts-section';
            section.style.cssText = 'margin-top:1.75rem;padding:1.25rem 1rem 0.5rem;background:#fff;border-top:1px solid #e2e8f0;';
            section.innerHTML = `
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;">
                    <h2 style="margin:0;font-size:1.2rem;color:#1e293b;font-family:'Outfit','Inter',sans-serif;">
                        📣 Julkaisut
                    </h2>
                    <a href="${linkBase}seina.html?org=${encodeURIComponent(orgId)}"
                       style="font-size:0.85rem;color:#059669;font-weight:600;text-decoration:none;">
                        Kaikki →
                    </a>
                </div>
                ${allCardsHtml}
            `;

            cardContent.appendChild(section);

            if (!window.openOrgPostLightbox) {
                window.openOrgPostLightbox = function (imgs, startIdx, titleText) {
                    if (!Array.isArray(imgs) || imgs.length === 0) return;
                    let idx = startIdx || 0;
                    let scale = 1;

                    let overlay = document.getElementById('org-post-lightbox');
                    if (overlay) overlay.remove();

                    overlay = document.createElement('div');
                    overlay.id = 'org-post-lightbox';
                    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,0.96);display:flex;flex-direction:column;';

                    overlay.innerHTML = `
                        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;color:#fff;border-bottom:1px solid rgba(255,255,255,0.12);">
                            <div id="org-lb-title" style="font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:12px;"></div>
                            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                                <button id="org-lb-zout" type="button" style="padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.1);color:#fff;font-weight:700;cursor:pointer;">−</button>
                                <span id="org-lb-zval" style="font-size:12px;font-family:monospace;min-width:44px;text-align:center;">100%</span>
                                <button id="org-lb-zin" type="button" style="padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.1);color:#fff;font-weight:700;cursor:pointer;">+</button>
                                <button id="org-lb-close" type="button" style="padding:6px 12px;border-radius:999px;border:0;background:rgba(255,255,255,0.2);color:#fff;font-weight:700;cursor:pointer;">✕</button>
                            </div>
                        </div>
                        <div id="org-lb-stage" style="position:relative;flex:1;overflow:auto;display:flex;align-items:center;justify-content:center;padding:16px;touch-action:pinch-zoom pan-x pan-y;">
                            <img id="org-lb-img" src="" alt="" style="max-width:100%;max-height:100%;object-fit:contain;transform-origin:center center;transition:transform 0.15s ease;touch-action:pinch-zoom;user-select:none;" />
                            <button id="org-lb-prev" type="button" style="display:none;position:fixed;left:12px;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:999px;border:0;background:rgba(255,255,255,0.2);color:#fff;font-size:20px;cursor:pointer;">‹</button>
                            <button id="org-lb-next" type="button" style="display:none;position:fixed;right:12px;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:999px;border:0;background:rgba(255,255,255,0.2);color:#fff;font-size:20px;cursor:pointer;">›</button>
                        </div>
                    `;
                    document.body.appendChild(overlay);

                    const imgEl = overlay.querySelector('#org-lb-img');
                    const titleEl = overlay.querySelector('#org-lb-title');
                    const zValEl = overlay.querySelector('#org-lb-zval');
                    const prevBtn = overlay.querySelector('#org-lb-prev');
                    const nextBtn = overlay.querySelector('#org-lb-next');

                    function render() {
                        const safe = ((idx % imgs.length) + imgs.length) % imgs.length;
                        idx = safe;
                        imgEl.src = imgs[safe];
                        imgEl.style.transform = 'scale(' + scale + ')';
                        zValEl.textContent = Math.round(scale * 100) + '%';
                        titleEl.textContent = (titleText || '') + (imgs.length > 1 ? ' (' + (safe + 1) + '/' + imgs.length + ')' : '');
                        prevBtn.style.display = imgs.length > 1 ? 'block' : 'none';
                        nextBtn.style.display = imgs.length > 1 ? 'block' : 'none';
                    }

                    overlay.querySelector('#org-lb-close').onclick = function () { overlay.remove(); };
                    overlay.querySelector('#org-lb-stage').onclick = function (ev) {
                        if (ev.target === this) overlay.remove();
                    };
                    overlay.querySelector('#org-lb-zin').onclick = function () {
                        scale = Math.min(4, +(scale + 0.5).toFixed(2));
                        render();
                    };
                    overlay.querySelector('#org-lb-zout').onclick = function () {
                        scale = Math.max(1, +(scale - 0.5).toFixed(2));
                        render();
                    };
                    imgEl.ondblclick = function () {
                        scale = scale > 1 ? 1 : 2;
                        render();
                    };
                    prevBtn.onclick = function (ev) {
                        ev.stopPropagation();
                        scale = 1;
                        idx--;
                        render();
                    };
                    nextBtn.onclick = function (ev) {
                        ev.stopPropagation();
                        scale = 1;
                        idx++;
                        render();
                    };

                    render();
                };
            }

        } catch (err) {
            console.warn('[loadOrgPosts] Virhe:', err);
        }
    }

    async function renderRelatedPlacesForYritys(companyId) {
        try {
            const rawId = String(companyId).replace('company-', '');
            const PAIKKA_URL = 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
            const PAIKKA_KEY = 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
            const HEADERS = { 'apikey': PAIKKA_KEY, 'Authorization': 'Bearer ' + PAIKKA_KEY, 'Accept': 'application/json' };

            // Vaihe 1: hae relaatiot (ilman joinia - FK puuttuu)
            const relRes = await fetch(
                PAIKKA_URL + '/rest/v1/place_company_relations?select=place_id,context&company_id=eq.' + rawId,
                { headers: HEADERS }
            );
            if (!relRes.ok) { console.warn('Related places rel fetch failed:', relRes.status); return; }
            const relations = await relRes.json();
            if (!relations || relations.length === 0) return;

            // Vaihe 2: hae paikkojen tiedot place_id:llä
            const placeIds = relations.map(function(r) { return r.place_id; }).join(',');
            const placeRes = await fetch(
                PAIKKA_URL + '/rest/v1/places?select=place_id,name,canonical_name,type,municipality&place_id=in.(' + placeIds + ')',
                { headers: HEADERS }
            );
            if (!placeRes.ok) { console.warn('Related places place fetch failed:', placeRes.status); return; }
            const places = await placeRes.json();

            const placeMap = {};
            (places || []).forEach(function(p) { placeMap[p.place_id] = p; });

            const section = document.getElementById('bc-related-places-section');
            const list = document.getElementById('bc-related-places-list');
            if (!section || !list) return;

            list.innerHTML = '';
            const linkBase = window.location.pathname.includes('/yritys/') ? '../' : '';

            relations.forEach(function(rel) {
                const place = placeMap[rel.place_id];
                if (!place) return;
                const placeName = place.name || place.canonical_name || 'Tuntematon paikka';
                const contextInfo = rel.context ? '<div style="font-size: 0.85rem; color: #4b5563; margin-top: 4px;">' + rel.context + '</div>' : '';
                list.innerHTML += '<a href="' + linkBase + 'tietoa-paikasta.html?id=' + rel.place_id + '" style="display:block; text-decoration:none; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:12px; padding:12px; color:inherit; transition:background 0.2s;">'
                    + '<div style="font-weight: 700; color: #065f46; font-size: 1.05rem;">' + placeName + '</div>'
                    + '<div style="font-size: 0.75rem; text-transform: uppercase; color: #059669; font-weight: 800; margin-top: 2px;">' + (place.type || 'Paikka') + ' • ' + (place.municipality || 'Laukaa') + '</div>'
                    + contextInfo + '</a>';
            });

            if (list.innerHTML.trim() !== '') section.style.display = 'block';
        } catch(e) {
            console.error('Related places error:', e);
        }
    }

    /**
     * Lataa yrityskohtaiset vinkit vinkit/yritysvinkit.json -tiedostosta
     */
    async function loadYritysVinkit(companyId) {
        try {
            const rawId = String(companyId).replace('company-', '');
            const resp = await fetch('vinkit/yritysvinkit.json?v=' + Date.now());
            if (!resp.ok) return;
            const data = await resp.json();
            
            // Kokeillaan löytää vinkit joko "company-XXX" tai "XXX" avaimella
            let vinkitData = data[companyId] || data[rawId] || null;
            
            const section = document.getElementById('bc-tips-section');
            const list = document.getElementById('bc-tips-list');
            const header = document.getElementById('bc-tips-header');
            
            if (!vinkitData || !vinkitData.vinkit || vinkitData.vinkit.length === 0) {
                if (section) section.style.display = 'none';
                return;
            }
            
            if (header && vinkitData.otsikko) {
                header.innerHTML = `💡 ${vinkitData.otsikko}`;
            }
            
            if (list) {
                list.innerHTML = '';
                vinkitData.vinkit.forEach(vinkki => {
                    const a = document.createElement('a');
                    a.href = vinkki.linkki;
                    a.className = 'bc-tip-item';
                    
                    // Sisäiset linkit avautuu samassa, ulkoiset uudessa välilehdessä
                    if (vinkki.tyyppi === 'ulkoinen') {
                        a.target = '_blank';
                        a.rel = 'noopener noreferrer';
                    }
                    
                    const badgeHtml = vinkki.badge ? `<span class="bc-tip-badge">${vinkki.badge}</span>` : '';
                    
                    a.innerHTML = `
                        <div class="bc-tip-icon">${vinkki.ikoni || '💡'}</div>
                        <div class="bc-tip-content">
                            <div class="bc-tip-title">${vinkki.nimi} ${badgeHtml}</div>
                            <p class="bc-tip-desc">${vinkki.kuvaus}</p>
                        </div>
                        <div class="bc-tip-arrow">
                            <span class="iconify" data-icon="material-symbols-light:arrow-forward-ios"></span>
                        </div>
                    `;
                    list.appendChild(a);
                });
            }
            
            if (section) {
                section.style.display = 'block';
            }
        } catch(e) {
            console.warn('Virhe ladattaessa yritysvinkkejä:', e);
        }
    }

    /**
     * Injektoi yrityksen tiedot JSON-LD Schema (LocalBusiness) -muodossa sivun headiin.
     */
    function injectJSONLD(company) {
        try {
            // Poistetaan vanhat JSON-LD -scriptit (estää duplikaatit)
            ['company-jsonld', 'company-faq-jsonld'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.remove();
            });

            // Puhdistetaan kuvausteksti
            const esittely = company.esittely || '';
            const mainoslause = company.mainoslause || '';
            const fullContent = esittely || mainoslause;
            const baseDescription = fullContent.replaceAll('@@', '').replace(/#[a-zA-Z0-9åäöÅÄÖ]+/g, '').replace(/\s\s+/g, ' ').trim();

            // AI-yhteenveto (ai_and_seo) käytetään ensisijaisena kuvauksena jos saatavilla
            const aiSeo = company.ai_and_seo || (company.enrichedData && company.enrichedData.ai_and_seo) || null;
            const description = (aiSeo && aiSeo.ai_summary) ? aiSeo.ai_summary : (baseDescription || (company.nimi + ' - Laukaan yritys.'));

            const schema = {
                "@context": "https://schema.org",
                "@type": "LocalBusiness",
                "@id": `https://laukaainfo.fi/yrityskortti.html?id=${company.id}`,
                "name": company.nimi,
                "description": description,
                "address": {
                    "@type": "PostalAddress",
                    "streetAddress": company.osoite || 'Laukaa',
                    "addressLocality": "Laukaa",
                    "addressCountry": "FI"
                }
            };

            if (company.puhelin && company.puhelin !== '-') {
                schema.telephone = company.puhelin;
            }
            if (company.nettisivu && company.nettisivu !== '-') {
                let webUrl = company.nettisivu.trim();
                if (!webUrl.startsWith('http')) webUrl = 'https://' + webUrl;
                schema.url = webUrl;
            }
            if (company.logo && company.logo !== '-') {
                schema.logo = company.logo;
            } else if (company.media && company.media.length > 0 && company.media[0].url) {
                schema.logo = company.media[0].url;
            }
            if (company.lat && company.lon) {
                schema.geo = {
                    "@type": "GeoCoordinates",
                    "latitude": parseFloat(company.lat),
                    "longitude": parseFloat(company.lon)
                };
            }

            // Palvelualueet (areaServed) ai_and_seo:sta
            if (aiSeo && aiSeo.service_areas_text && aiSeo.service_areas_text.length > 0) {
                schema.areaServed = aiSeo.service_areas_text;
            }

            // Sosiaaliset mediat (sameAs)
            const sameAs = [];
            ['facebook', 'instagram', 'linkedin', 'tiktok'].forEach(key => {
                let val = company[key] || '';
                if (val && val !== '-') {
                    val = val.trim();
                    if (!val.startsWith('http')) val = 'https://' + val;
                    sameAs.push(val);
                }
            });
            if (sameAs.length > 0) schema.sameAs = sameAs;

            const script = document.createElement('script');
            script.id = 'company-jsonld';
            script.type = 'application/ld+json';
            script.text = JSON.stringify(schema, null, 2);
            document.head.appendChild(script);

            // FAQ Schema (erillinen FAQPage -schema, jos FAQ-dataa on)
            if (aiSeo && aiSeo.faq && aiSeo.faq.length > 0) {
                const faqSchema = {
                    "@context": "https://schema.org",
                    "@type": "FAQPage",
                    "mainEntity": aiSeo.faq.map(item => ({
                        "@type": "Question",
                        "name": item.question,
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": item.answer
                        }
                    }))
                };
                const faqScript = document.createElement('script');
                faqScript.id = 'company-faq-jsonld';
                faqScript.type = 'application/ld+json';
                faqScript.text = JSON.stringify(faqSchema, null, 2);
                document.head.appendChild(faqScript);
            }

            console.log('✓ Injektoitu JSON-LD -skeema yritykselle:', company.nimi, aiSeo ? '(+ ai_and_seo)' : '');
        } catch (e) {
            console.error('Virhe JSON-LD -injektoinnissa:', e);
        }
    }

    /**
     * Hakee yksittäisen yrityksen ai_and_seo-datan profilointitiedostoista (profiling/*.json).
     * Käytetään dynaamisilla sivuilla, joissa window.__LAUKAAINFO_AI_SEO__ ei ole asetettu.
     * @param {string} companyId - esim. "company-2" tai "2"
     * @returns {Promise<object|null>}
     */
    async function loadAiAndSeoFromProfiling(companyId) {
        const isDist = window.location.pathname.includes('/yritys/');
        const prefix = isDist ? '../' : './';
        const id = String(companyId);
        const idWithPrefix = id.startsWith('company-') ? id : 'company-' + id;

        // 1. Ensisijaisesti Supabasen get_public_companies -RPC (tai window.allCompanies)
        try {
            if (Array.isArray(window.allCompanies)) {
                const memHit = window.allCompanies.find(c => String(c.id) === idWithPrefix || String(c.id) === id);
                if (memHit && memHit.profiling && memHit.profiling.ai_and_seo) {
                    return memHit.profiling.ai_and_seo;
                }
            }
            const sbUrl = window.SUPABASE_URL || 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
            const sbKey = window.SUPABASE_ANON_KEY || 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
            const rpcRes = await fetch(`${sbUrl}/rest/v1/rpc/get_public_companies`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', apikey: sbKey, Authorization: `Bearer ${sbKey}` },
                body: JSON.stringify({ p_business_profiles_enabled: true })
            });
            if (rpcRes.ok) {
                const rows = await rpcRes.json();
                const hit = Array.isArray(rows)
                    ? rows.find(r => String(r.id) === idWithPrefix || String(r.id) === id)
                    : null;
                if (hit && hit.profiling_data && hit.profiling_data.ai_and_seo) {
                    console.log('[AI&SEO] Löydetty Supabasesta (get_public_companies):', idWithPrefix);
                    return hit.profiling_data.ai_and_seo;
                }
            }
        } catch (sbErr) {
            console.warn('[AI&SEO] Supabase-haku epäonnistui, kokeillaan JSON-varapolkua:', sbErr);
        }

        try {
            // 2. Varapolku: company_profiling_data.json
            const cpRes = await fetch(prefix + 'company_profiling_data.json?t=' + Date.now());
            if (cpRes.ok) {
                const cpData = await cpRes.json();
                const profiles = cpData.profiles || cpData;
                const hit = profiles[idWithPrefix] || profiles[id] || null;
                if (hit && hit.ai_and_seo) {
                    console.log('[AI&SEO] ⚠️ Varapolku company_profiling_data.json:', idWithPrefix);
                    return hit.ai_and_seo;
                }
            }
        } catch (e) {
            console.warn('[AI&SEO] company_profiling_data.json haku epäonnistui:', e);
        }

        try {
            // 2. Jos ei löydy, käydään läpi moduloidut profiling/*.json -tiedostot
            const metaRes = await fetch(prefix + 'profiling/metadata.json?t=' + Date.now());
            if (!metaRes.ok) return null;
            const meta = await metaRes.json();
            const files = meta.files || [];

            for (const file of files) {
                const fRes = await fetch(prefix + 'profiling/' + file + '?t=' + Date.now());
                if (!fRes.ok) continue;
                const fData = await fRes.json();
                const hit = fData[idWithPrefix] || fData[id] || null;
                if (hit && hit.ai_and_seo) {
                    console.log('[AI&SEO] Löydetty profiling/' + file + ':', idWithPrefix);
                    return hit.ai_and_seo;
                }
            }
        } catch (e) {
            console.warn('[AI&SEO] Profilointitiedostojen haku epäonnistui:', e);
        }

        return null;
    }

    /**
     * Renderöi AI & SEO -lisädata näkyväksi yrityskorttiin:
     * - AI-yhteenveto -> digitaalinen käyntikortti -välilehti
     * - FAQ -> laaja esittelyprofiili -välilehti
     * - Kohderyhmät / palvelualueet -> sivun meta description
     * - Tekoälykooste -välilehti
     */
    function renderAiAndSeo(company) {
        // ai_and_seo voi tulla joko suoraan company-objektista, enrichedDatan kautta,
        // tai staattisille premium-sivuille generate_premium.js:n injektoimana window-muuttujana
        const aiSeo = company.ai_and_seo
            || (company.enrichedData && company.enrichedData.ai_and_seo)
            || window.__LAUKAAINFO_AI_SEO__
            || null;
        if (!aiSeo) {
            // Ei piiloteta tabia – Supabase saattaa silti ladata siihen sisältöä
            return;
        }

        // 1. AI-yhteenveto digitaaliseen käyntikorttiin (bc-ai-summary-block)
        const aiSummaryBlock = document.getElementById('bc-ai-summary-block');
        const aiSummaryText = document.getElementById('bc-ai-summary-text');
        if (aiSummaryBlock && aiSummaryText && aiSeo.ai_summary) {
            aiSummaryText.textContent = aiSeo.ai_summary;
            aiSummaryBlock.style.display = 'block';
        }

        // --- Lisätiedot-välilehti (Tab 3) ---

        // Kooste / yhteenveto
        const aiSummaryFull = document.getElementById('display-ai-summary-full');
        const aiSummaryFullSection = document.getElementById('ai-summary-full-section');
        if (aiSummaryFull && aiSeo.ai_summary) {
            aiSummaryFull.textContent = aiSeo.ai_summary;
            if (aiSummaryFullSection) aiSummaryFullSection.style.display = 'block';
        }

        // Kohderyhmät
        const aiTargetAudienceSection = document.getElementById('ai-target-audience-section');
        const aiTargetAudience = document.getElementById('display-ai-target-audience');
        if (aiTargetAudienceSection && aiTargetAudience && aiSeo.target_audiences && aiSeo.target_audiences.length > 0) {
            aiTargetAudienceSection.style.display = 'block';
            aiTargetAudience.innerHTML = '<ul style="margin:0; padding-left:20px; line-height:1.9; color:#475569;">' +
                aiSeo.target_audiences.map(item => `<li>${item}</li>`).join('') +
                '</ul>';
        }

        // Palvelualueet
        const aiServiceAreasSection = document.getElementById('ai-service-areas-section');
        const aiServiceAreas = document.getElementById('display-ai-service-areas');
        if (aiServiceAreasSection && aiServiceAreas && aiSeo.service_areas_text && aiSeo.service_areas_text.length > 0) {
            aiServiceAreasSection.style.display = 'block';
            aiServiceAreas.innerHTML = aiSeo.service_areas_text.map(area =>
                `<span style="background:#f0fdf4; color:#166534; padding:5px 14px; border-radius:50px; font-size:0.9rem; font-weight:600; border:1px solid #bbf7d0;">📍 ${area}</span>`
            ).join('');
        }

        // Avainsanat
        const aiKeywordsSection = document.getElementById('ai-keywords-section');
        const aiKeywords = document.getElementById('display-ai-keywords');
        if (aiKeywordsSection && aiKeywords && aiSeo.keywords && aiSeo.keywords.length > 0) {
            aiKeywordsSection.style.display = 'block';
            aiKeywords.innerHTML = aiSeo.keywords.map(kw =>
                `<span style="background:var(--light-blue); color:var(--secondary-blue); padding:5px 12px; border-radius:50px; font-size:0.9rem; font-weight:600; border:1px solid #bae6fd;">#${kw}</span>`
            ).join('');
        }

        // Paikallinen konteksti, tarina ja tägit
        const aiLocalCtxSection = document.getElementById('ai-local-context-section');
        const aiLocalCtx = document.getElementById('display-ai-local-context');
        if (aiLocalCtxSection && aiLocalCtx && aiSeo) {
            const lc = aiSeo.local_context || {};
            const hasLandmarks = lc.nearby_landmarks && lc.nearby_landmarks.length > 0;
            const hasText = lc.text_description;
            const hasStory = lc.local_story;
            const hasAtmosphere = aiSeo.atmosphere_tags && aiSeo.atmosphere_tags.length > 0;
            const hasValues = aiSeo.values_tags && aiSeo.values_tags.length > 0;

            if (hasLandmarks || hasText || hasStory || hasAtmosphere || hasValues) {
                aiLocalCtxSection.style.display = 'block';
                let html = '';

                // 1. Paikallinen tarina (Local Story) korostetusti
                if (hasStory) {
                    html += `<div style="margin-bottom: 1.5rem; padding-bottom: 1.5rem; border-bottom: 1px solid #e2e8f0;">
                                <h4 style="font-size: 1rem; color: #0f172a; margin: 0 0 0.5rem 0; display:flex; align-items:center; gap:0.4rem;">
                                    <span class="iconify" data-icon="material-symbols-light:history-edu-outline" style="color:var(--primary-blue);"></span> Paikallinen tarina
                                </h4>
                                <p style="margin:0; color:#334155; line-height:1.7; font-style: italic;">"${lc.local_story}"</p>
                             </div>`;
                }

                // 2. Sijainti ja maamerkit
                if (hasText) html += `<p style="margin:0 0 1rem; color:#475569; line-height:1.7;">${lc.text_description}</p>`;
                if (hasLandmarks) {
                    html += '<div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:1.5rem;">' +
                        lc.nearby_landmarks.map(lm =>
                            `<span style="background:#fef9c3; color:#854d0e; padding:4px 12px; border-radius:50px; font-size:0.85rem; font-weight:600; border:1px solid #fde68a;">📍 ${lm}</span>`
                        ).join('') + '</div>';
                }

                // 3. Tägit (Tunnelma & Arvot)
                if (hasAtmosphere || hasValues) {
                    html += `<div style="display:flex; flex-direction:column; gap:0.8rem; margin-top: 1rem; padding-top: 1rem; border-top: 1px solid #e2e8f0;">`;
                    
                    if (hasAtmosphere) {
                        html += `<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                                    <span style="font-size:0.85rem; color:#64748b; font-weight:bold; margin-right:4px;">Tunnelma:</span>` +
                            aiSeo.atmosphere_tags.map(tag =>
                                `<span style="background:#f3e8ff; color:#6b21a8; padding:3px 10px; border-radius:4px; font-size:0.8rem; font-weight:600; border:1px solid #e9d5ff;">🎭 ${tag}</span>`
                            ).join('') + `</div>`;
                    }
                    
                    if (hasValues) {
                        html += `<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                                    <span style="font-size:0.85rem; color:#64748b; font-weight:bold; margin-right:4px;">Arvot:</span>` +
                            aiSeo.values_tags.map(tag =>
                                `<span style="background:#dcfce7; color:#166534; padding:3px 10px; border-radius:4px; font-size:0.8rem; font-weight:600; border:1px solid #bbf7d0;">🌿 ${tag}</span>`
                            ).join('') + `</div>`;
                    }
                    
                    html += `</div>`;
                }

                aiLocalCtx.innerHTML = html;
            }
        }

        // FAQ Lisätiedot-välilehdellä
        const aiFaqSection = document.getElementById('ai-faq-section');
        const aiFaqList = document.getElementById('display-ai-faq');
        if (aiFaqSection && aiFaqList && aiSeo.faq && aiSeo.faq.length > 0) {
            aiFaqSection.style.display = 'block';
            aiFaqList.innerHTML = '';
            aiSeo.faq.forEach((item, i) => {
                const details = document.createElement('details');
                details.className = 'bc-faq-item';
                if (i === 0) details.open = true;
                details.innerHTML = `
                    <summary class="bc-faq-question">
                        <span class="bc-faq-icon"><span class="iconify" data-icon="material-symbols-light:help-outline" style="font-size:1.2em;"></span></span>
                        ${item.question}
                    </summary>
                    <div class="bc-faq-answer">${item.answer}</div>
                `;
                aiFaqList.appendChild(details);
            });
        }

        // 2. FAQ myös laajaan esittelyprofiiliin (bc-faq-section)
        const faqSection = document.getElementById('bc-faq-section');
        if (faqSection && aiSeo.faq && aiSeo.faq.length > 0) {
            faqSection.style.display = 'block';
            const faqList = faqSection.querySelector('.bc-faq-list');
            if (faqList) {
                faqList.innerHTML = '';
                aiSeo.faq.forEach((item, i) => {
                    const details = document.createElement('details');
                    details.className = 'bc-faq-item';
                    if (i === 0) details.open = true;
                    details.innerHTML = `
                        <summary class="bc-faq-question">
                            <span class="bc-faq-icon"><span class="iconify" data-icon="material-symbols-light:help-outline" style="font-size:1.2em;"></span></span>
                            ${item.question}
                        </summary>
                        <div class="bc-faq-answer">${item.answer}</div>
                    `;
                    faqList.appendChild(details);
                });
            }
        }


        // 3. Päivitetään meta description hakukoneoptimoinnin parantamiseksi
        if (aiSeo.ai_summary) {
            let metaDesc = document.querySelector('meta[name="description"]');
            if (!metaDesc) {
                metaDesc = document.createElement('meta');
                metaDesc.name = 'description';
                document.head.appendChild(metaDesc);
            }
            metaDesc.content = aiSeo.ai_summary;
        }
    }

    /**
     * Lataa ja näyttää suositukset yritykselle perustuen paired_with_by_context -logiikkaan.
     */
    async function loadRecommendations(currentCompany) {
        const section = document.getElementById('recommendations-section');
        const container = document.getElementById('recommendations-container');
        if (!section || !container) return;

        try {
            console.log('--- loadRecommendations ---');
            console.log('currentCompany:', currentCompany);
            console.log('currentCompany.id:', currentCompany.id);

            const isDist = window.location.pathname.includes('/yritys/');
            const prefix = isDist ? '../' : './';
            
            // Haetaan kaikki yritykset ja niiden profilointidata
            const companiesRes = await fetch(prefix + 'companies_data.json?t=' + Date.now());
            if (!companiesRes.ok) return;
            const allCompanies = await companiesRes.json();
            
            const metadataRes = await fetch(prefix + 'profiling/metadata.json?t=' + Date.now());
            if (!metadataRes.ok) return;
            const metadata = await metadataRes.json();
            
            let allProfiling = {};
            const profPromises = metadata.files.map(file => 
                fetch(prefix + 'profiling/' + file + '?t=' + Date.now()).then(r => r.ok ? r.json() : {})
            );
            const profilesArray = await Promise.all(profPromises);
            profilesArray.forEach(p => Object.assign(allProfiling, p));

            console.log('Kaikki profilointidata ladattu:', Object.keys(allProfiling).length, 'kohdetta');
            
            let currentProfiling = allProfiling[currentCompany.id];
            
            if (!currentProfiling) {
                console.warn('Profilointidataa ei löytynyt yritykselle ID:llä:', currentCompany.id);
                
                // Kokeillaan etsiä:
                // 1. ID ilman "company-" etuliitettä tai sen kanssa
                // 2. Nimen perusteella (esim. tertta vs company-270)
                const targetId = String(currentCompany.id).replace('company-', '');
                
                const altId = Object.keys(allProfiling).find(id => {
                    const cleanId = id.replace('company-', '');
                    if (cleanId === targetId) return true;

                    const p = allProfiling[id];
                    const pNimi = (p.name || p.core?.nimi || '').toLowerCase().trim();
                    const cNimi = (currentCompany.nimi || '').toLowerCase().trim();
                    return pNimi === cNimi || slugify(pNimi) === slugify(cNimi);
                });
                
                if (altId) {
                    console.log('Löytyi vaihtoehtoinen ID profiloinnista:', altId);
                    currentProfiling = allProfiling[altId];
                }
            }

            if (!currentProfiling || !currentProfiling.paired_with_by_context) {
                console.log('Ei paired_with_by_context dataa yritykselle:', currentCompany.id);
                return;
            }

            const getCap = (c, prof) => {
                if (!prof || !prof.categories) return 0;
                // Etsitään kapasiteettia eri kategorioista
                const cats = ['events_and_celebrations', 'business_events', 'funerals_and_memorials'];
                for (const cat of cats) {
                    const data = prof.categories[cat];
                    if (data && (data.capacity_max > 0 || data.seated_capacity > 0)) return data.capacity_max || data.seated_capacity;
                }
                return 0;
            };

            const currentCap = getCap(currentCompany, currentProfiling);
            const recommendations = [];

            const pairedWith = currentProfiling.paired_with_by_context || {};
            const contexts = Object.keys(pairedWith);
            
            console.log('Etsitään suosituksia yritykselle:', currentCompany.nimi, 'Kontekstit:', contexts);

            contexts.forEach(ctx => {
                const pairs = pairedWith[ctx];
                if (!Array.isArray(pairs)) return;

                pairs.forEach(pair => {
                    const pairText = typeof pair === 'string' ? pair : (pair.label ? i18n.getText(pair.label) : '');
                    if (!pairText && typeof pair !== 'object') return;

                    const matches = allCompanies.filter(c => {
                        if (c.id === currentCompany.id) return false;
                        
                        // Fix: Ensure we check both raw ID and 'company-' prefixed ID
                        const cId = String(c.id).startsWith('company-') ? c.id : `company-${c.id}`;
                        const cProf = allProfiling[cId] || allProfiling[c.id];

                        // 1. Täsmäys objekti-määrityksillä (intent_code tai taxonomy_group)
                        if (typeof pair === 'object') {
                            if (pair.intent_code && cProf?.core?.intent_codes?.includes(pair.intent_code)) return true;
                            if (pair.taxonomy_group && cProf?.core?.taxonomy_group === pair.taxonomy_group) return true;
                        }

                        // 2. Täsmäys tekstipohjaisesti (tagit, kategoria, nimi tai sub_context)
                        if (pairText) {
                            const pt = pairText.toLowerCase();
                            const combined = `${c.tags || ''},${c.kategoria || ''},${c.nimi || ''}`.toLowerCase();
                            if (combined.includes(pt)) return true;
                            
                            if (cProf?.core?.sub_contexts) {
                                const subs = Array.isArray(cProf.core.sub_contexts) ? cProf.core.sub_contexts : Object.values(cProf.core.sub_contexts).flat();
                                if (subs.some(sc => sc.toLowerCase().includes(pt))) return true;
                            }
                            
                            if (cProf?.core?.intent_codes?.some(ic => ic.toLowerCase().includes(pt))) return true;
                        }
                        return false;
                    });

                    // Poimitaan muutama satunnainen osuma per pari-määritys
                    // Suodatetaan kapasiteettikohteet pois, jos nykyinen yritys on palvelu
                    const filtered = matches.filter(c => {
                        if (currentCap === 0) {
                            const mProf = allProfiling[c.id];
                            if (getCap(c, mProf) > 0) return false;
                        }
                        return true;
                    });

                    if (filtered.length > 0) {
                        console.log(`Löytyi ${filtered.length} osumaa parille:`, pairText || pair);
                    }

                    const shuffled = filtered.sort(() => 0.5 - Math.random());
                    shuffled.slice(0, 2).forEach(c => {
                        if (!recommendations.find(r => r.id === c.id)) {
                            recommendations.push(c);
                        }
                    });
                });
            });

            console.log('Suositukset yhteensä:', recommendations.length);

            if (recommendations.length > 0) {
                section.style.display = 'block';
                container.innerHTML = '';
                
                // Näytetään max 6 suositusta
                recommendations.slice(0, 6).forEach(rec => {
                    const card = document.createElement('a');
                    card.href = `yrityskortti.html?id=${rec.id}`;
                    card.className = 'recommendation-card';
                    
                    // Siivotaan kuvaus
                    let desc = rec.esittely || '';
                    if (desc.includes('@@')) desc = desc.split('@@')[0];
                    desc = desc.replace(/#[a-zA-Z0-9åäöÅÄÖ]+/g, '').substring(0, 100).trim() + '...';

                    card.innerHTML = `
                        <div class="rec-category">${rec.kategoria}</div>
                        <h4>${rec.nimi}</h4>
                        <p>${desc}</p>
                        <div class="rec-cta">Lue lisää &raquo;</div>
                    `;
                    container.appendChild(card);
                });
            }
        } catch (err) {
            console.warn('Virhe suositusten latauksessa:', err);
        }
    }

    async function loadRSS(url) {
        const container = document.getElementById('rss-section');
        const itemsContainer = document.getElementById('rss-items-container');
        const dropdown = document.getElementById('rss-dropdown');
        const moreSection = document.getElementById('rss-more-section');
        const toggleBtn = document.getElementById('rss-toggle-btn');

        if (!container || !itemsContainer) return;

        let targetUrl = url;
        if (targetUrl.includes('mediazoo.fi') && (targetUrl.includes('/blog/feed') || targetUrl.endsWith('/feed'))) {
            targetUrl = 'https://mediazoo.fi/blog/feed/';
        }

        try {
            console.log('Fetching RSS from:', targetUrl);
            let items = [];

            const proxyEndpoints = [
                `https://gotolocal.net/api/rss-proxy?url=${encodeURIComponent(targetUrl)}`,
                `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`,
                `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(targetUrl)}&t=${Date.now()}`
            ];

            for (const endpoint of proxyEndpoints) {
                try {
                    const res = await fetch(endpoint);
                    if (!res.ok) continue;

                    if (endpoint.includes('rss2json')) {
                        const json = await res.json();
                        if (json.status === 'ok' && json.items && json.items.length > 0) {
                            items = json.items.map(it => ({
                                title: it.title,
                                link: it.link,
                                pubDate: it.pubDate,
                                content: it.description || it.content || ''
                            }));
                            break;
                        }
                    } else {
                        let xmlText = '';
                        if (endpoint.includes('allorigins.win')) {
                            const aj = await res.json();
                            xmlText = aj.contents || '';
                        } else {
                            xmlText = await res.text();
                        }

                        if (xmlText && (xmlText.includes('<rss') || xmlText.includes('<feed') || xmlText.includes('<channel'))) {
                            const parser = new DOMParser();
                            const xml = parser.parseFromString(xmlText, 'text/xml');
                            if (!xml.querySelector('parsererror')) {
                                const xmlItems = xml.querySelectorAll('item, entry');
                                if (xmlItems.length > 0) {
                                    items = Array.from(xmlItems).map(node => {
                                        const title = (node.querySelector('title')?.textContent || '').trim();
                                        const link = node.querySelector('link')?.textContent || node.querySelector('link')?.getAttribute('href') || '#';
                                        const pubDate = node.querySelector('pubDate')?.textContent || node.querySelector('published')?.textContent || node.querySelector('dc\\:date')?.textContent || '';
                                        const desc = node.querySelector('content\\:encoded')?.textContent || node.querySelector('description')?.textContent || node.querySelector('summary')?.textContent || '';
                                        return { title, link, pubDate, content: desc };
                                    });
                                    break;
                                }
                            }
                        }
                    }
                } catch (e) {
                    console.warn('RSS Proxy yritys epäonnistui:', endpoint, e);
                }
            }

            console.log('RSS ladattu, kohteita:', items.length);

            if (items.length > 0) {
                // If Käyntikortti news is not explicitly set by the entrepreneur, use the latest RSS item!
                const bcNewsBlock = document.getElementById('bc-news-block');
                const bcNewsTitle = document.getElementById('bc-news-title');
                const bcNewsDate = document.getElementById('bc-news-date');
                const bcNewsText = document.getElementById('bc-news-text');
                const bcNewsLink = document.getElementById('bc-news-link');
                
                if (bcNewsBlock && bcNewsBlock.style.display === 'none') {
                    const firstItem = items[0];
                    const date = new Date(firstItem.pubDate);
                    const dateStr = !isNaN(date.getTime()) ? date.toLocaleDateString('fi-FI') : '';
                    const snippet = cleanRSSContent(firstItem.content || '').substring(0, 160) + '...';
                    
                    if (bcNewsTitle) bcNewsTitle.textContent = firstItem.title;
                    if (bcNewsDate) bcNewsDate.textContent = dateStr ? `📅 ${dateStr}` : '';
                    if (bcNewsText) bcNewsText.textContent = snippet;
                    if (bcNewsLink) {
                        bcNewsLink.href = firstItem.link;
                        bcNewsLink.style.display = 'inline-flex';
                    }
                    bcNewsBlock.style.display = 'block';
                }

                container.style.display = 'block';
                itemsContainer.innerHTML = '';
                if (dropdown) dropdown.innerHTML = '';

                // Show top 2 items with snippets
                const topItems = items.slice(0, 2);
                topItems.forEach(item => {
                    const date = new Date(item.pubDate);
                    const dateStr = !isNaN(date.getTime()) ? date.toLocaleDateString('fi-FI') : '';
                    const snippet = cleanRSSContent(item.content || '').substring(0, 160) + '...';

                    const itemHtml = `
                        <div class="rss-item">
                            ${dateStr ? `<span class="rss-date">📅 ${dateStr}</span>` : ''}
                            <h4><a href="${item.link}" target="_blank">${item.title}</a></h4>
                            <div class="rss-snippet">${snippet}</div>
                            <a href="${item.link}" target="_blank" style="color:var(--primary-blue); font-size:0.9rem; font-weight:600; text-decoration:none;">Lue koko uutinen →</a>
                        </div>
                    `;
                    itemsContainer.insertAdjacentHTML('beforeend', itemHtml);
                });

                // Rest of the items in a dropdown
                if (items.length > 2 && dropdown && moreSection && toggleBtn) {
                    const otherItems = items.slice(2, 10); // Limit to 10 total items
                    otherItems.forEach(item => {
                        const a = document.createElement('a');
                        a.href = item.link;
                        a.target = '_blank';
                        a.className = 'rss-dropdown-item';
                        a.textContent = `▶ ${item.title}`;
                        dropdown.appendChild(a);
                    });
                    moreSection.style.display = 'block';

                    toggleBtn.onclick = () => {
                        const isOpen = dropdown.classList.toggle('open');
                        const arrow = toggleBtn.querySelector('.arrow');
                        if (arrow) arrow.textContent = isOpen ? '▲' : '▼';
                        toggleBtn.innerHTML = isOpen ? `Pienennä uutiset <span class="arrow">▲</span>` : `Näytä muut uutiset (n. ${otherItems.length}) <span class="arrow">▼</span>`;
                    };
                }
            }
        } catch (error) {
            console.error('Error loading RSS feed:', error);
        }
    }

    function cleanRSSContent(html) {
        // Simple HTML strip
        const tmp = document.createElement("DIV");
        tmp.innerHTML = html;
        let text = tmp.textContent || tmp.innerText || "";
        // Remove multiple spaces/newlines
        return text.replace(/\s+/g, ' ').trim();
    }

    function getHaversineDistance(lat1, lon1, lat2, lon2) {
        const R = 6371; // Radius of the earth in km
        const dLat = deg2rad(lat2 - lat1);
        const dLon = deg2rad(lon2 - lon1);
        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }

    function deg2rad(deg) {
        return deg * (Math.PI / 180);
    }

    // Modal logic for clicking tags
    window.openTagModal = async function(tag) {
        console.log("Ohjataan teemasivulle:", tag);
        const searchTag = (tag || '').toLowerCase().trim();
        const isInDist = window.location.pathname.includes('/dist/') || window.location.hostname === 'laukaainfo.fi';
        const distPrefix = isInDist ? '../' : './';
        window.location.href = `${distPrefix}teema.html?tag=${encodeURIComponent(searchTag)}`;
    };
})();

// AI Content Loader for Supabase (Tab 3: Lisätiedot)
const AI_SUPABASE_URL = 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
const AI_SUPABASE_KEY = 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
let aiSupabaseClient = null;

async function loadAiContentFromSupabase(companyId) {
    if (!aiSupabaseClient && typeof supabase !== 'undefined') {
        aiSupabaseClient = supabase.createClient(AI_SUPABASE_URL, AI_SUPABASE_KEY);
    }

    if (!aiSupabaseClient) {
        console.warn("Supabase ei ole alustettu AI-sisällölle.");
        const spinner = document.getElementById('ai-loading-spinner');
        if (spinner) spinner.innerHTML = "Järjestelmävirhe: Tietokantayhteyttä ei löydy.";
        return;
    }

    const container = document.getElementById('ai-dynamic-content-container');
    const spinner = document.getElementById('ai-loading-spinner');
    if (!container) return;

    try {
        const cleanId = String(companyId).replace('company-', '');
        const prefixedId = 'company-' + cleanId;
        
        // Haetaan data uudesta AI-sisällölle omistetusta projektista
        const { data, error } = await aiSupabaseClient
            .from('organization_ai_content')
            .select('*')
            .in('organization_id', [cleanId, prefixedId, companyId])
            .eq('status', 'published')
            .order('version_number', { ascending: false });

        if (error) throw error;
        
        if (spinner) spinner.style.display = 'none';

        if (!data || data.length === 0) {
            // Ei Supabase-dataa – poistetaan spinner mutta säilytetään muu sisältö
            if (spinner) spinner.remove();
            return;
        }

        // Group by content type to get the latest version only for each type,
        // BUT allow multiple expert articles and search FAQs
        const latestContent = {};
        const multipleContentList = [];
        
        for (const item of data) {
            if (['expert_article', 'search_faq'].includes(item.content_type)) {
                multipleContentList.push(item);
            } else if (!latestContent[item.content_type]) {
                latestContent[item.content_type] = item;
            }
        }

        let html = '';

        // Renderöintilogiikka eri tyypeille
        const renderers = {
            'summary': (item) => `
                <div class="description-section" style="margin-bottom: 2.5rem;">
                    <h2 style="display: flex; align-items: center; gap: 0.5rem;">
                        <span class="iconify" data-icon="material-symbols-light:auto-awesome" style="font-size: 1.2em; color: var(--primary-blue);"></span>
                        Yrityksen kuvaus
                    </h2>
                    <div style="font-size: 1.1rem; line-height: 1.8; color: #2d3748; background: white; padding: 2rem; border-radius: 20px; box-shadow: 0 6px 30px rgba(0,0,0,0.06); border-left: 4px solid var(--primary-blue); white-space: pre-wrap;">${item.content}</div>
                </div>
            `,
            'faq': (item) => {
                let parsed = [];
                try { parsed = JSON.parse(item.content); } catch (e) { return renderers['default'](item, 'Usein kysytyt kysymykset'); }
                if (!Array.isArray(parsed)) return renderers['default'](item, 'Usein kysytyt kysymykset');
                
                const faqHtml = parsed.map(f => `
                    <details style="background: #f8fafc; padding: 1rem 1.5rem; border-radius: 12px; margin-bottom: 0.5rem; border: 1px solid #e2e8f0; cursor: pointer;">
                        <summary style="font-weight: 600; color: #0f172a; outline: none; display: flex; justify-content: space-between; align-items: center;">
                            ${f.q}
                        </summary>
                        <p style="margin-top: 1rem; color: #475569; line-height: 1.6;">${f.a}</p>
                    </details>
                `).join('');
                
                return `
                <div class="description-section" style="margin-bottom: 2.5rem;">
                    <h2 style="display: flex; align-items: center; gap: 0.5rem;">
                        <span class="iconify" data-icon="material-symbols-light:help-outline" style="font-size: 1.2em; color: var(--primary-blue);"></span>
                        Usein kysytyt kysymykset
                    </h2>
                    <div style="background: white; padding: 2rem; border-radius: 20px; box-shadow: 0 6px 30px rgba(0,0,0,0.06);">${faqHtml}</div>
                </div>
                `;
            },
            'seo': (item) => renderers['default'](item, 'Hakukoneoptimointiteksti', 'material-symbols-light:travel-explore'),
            'google_business': (item) => renderers['default'](item, 'Google Yritys -kuvaus', 'material-symbols-light:storefront'),
            'ai_profile': (item) => renderers['default'](item, 'Tekoäly-hakuprofiili', 'material-symbols-light:robot'),
            'expert_article': (item) => `
                <div class="description-section" style="margin-bottom: 2.5rem;">
                    <h2 style="display: flex; align-items: center; gap: 0.5rem;">
                        <span class="iconify" data-icon="material-symbols-light:auto-awesome" style="font-size: 1.2em; color: var(--primary-blue);"></span>
                        ${item.topic || 'Asiantuntija-artikkeli'}
                    </h2>
                    <div style="background: white; padding: 2rem; border-radius: 20px; box-shadow: 0 6px 30px rgba(0,0,0,0.06);">
                        ${item.question ? `<h3 style="margin-top: 0; margin-bottom: 1rem; color: #0f172a;">${item.question}</h3>` : ''}
                        <div style="white-space: pre-wrap; line-height: 1.8; color: #2d3748;">${item.answer || item.content}</div>
                    </div>
                </div>
            `,
            'search_faq': (item) => `
                <div class="description-section" style="margin-bottom: 2.5rem;">
                    <h2 style="display: flex; align-items: center; gap: 0.5rem;">
                        <span class="iconify" data-icon="material-symbols-light:help-outline" style="font-size: 1.2em; color: var(--primary-blue);"></span>
                        Hyödyllistä tietoa${item.topic ? ': ' + item.topic : ''}
                    </h2>
                    <div style="background: white; padding: 2rem; border-radius: 20px; box-shadow: 0 6px 30px rgba(0,0,0,0.06);">
                        <h3 style="margin-top: 0; margin-bottom: 1rem; color: #0f172a;">${item.question || item.title || 'Kysymys'}</h3>
                        <div style="white-space: pre-wrap; line-height: 1.8; color: #2d3748;">${item.answer || item.content}</div>
                    </div>
                </div>
            `,
            'default': (item, defaultTitle, icon = 'material-symbols-light:info-outline') => `
                <div class="description-section" style="margin-bottom: 2.5rem;">
                    <h2 style="display: flex; align-items: center; gap: 0.5rem;">
                        <span class="iconify" data-icon="${icon}" style="font-size: 1.2em; color: var(--primary-blue);"></span>
                        ${item.title || defaultTitle || item.content_type}
                    </h2>
                    <div style="background: white; padding: 2rem; border-radius: 20px; box-shadow: 0 6px 30px rgba(0,0,0,0.06); white-space: pre-wrap; line-height: 1.8; color: #2d3748;">${item.content}</div>
                </div>
            `
        };

        // Renderöidään halutussa järjestyksessä
        const order = ['summary', 'seo', 'faq', 'google_business', 'ai_profile'];
        const rendered = new Set();
        
        for (const type of order) {
            if (latestContent[type]) {
                const renderer = renderers[type] || renderers['default'];
                html += renderer(latestContent[type]);
                rendered.add(type);
                
                // Päivitetään yhteenveto myös käyntikortti-tabiin
                if (type === 'summary') {
                    const aiSummaryBlock = document.getElementById('bc-ai-summary-block');
                    const aiSummaryText = document.getElementById('bc-ai-summary-text');
                    if (aiSummaryBlock && aiSummaryText) {
                        aiSummaryText.textContent = latestContent[type].content;
                        aiSummaryBlock.style.display = 'block';
                    }
                }
            }
        }
        
        // Renderöidään loput
        for (const type in latestContent) {
            if (!rendered.has(type) && type !== 'meta_description' && type !== 'schema') {
                const renderer = renderers['default'];
                html += renderer(latestContent[type]);
            }
        }
        
        // Renderöidään useat asiantuntijasisällöt (esim. expert_article ja search_faq)
        for (const item of multipleContentList) {
            const renderer = renderers[item.content_type] || renderers['default'];
            html += renderer(item);
        }
        
        // Inject schema jos löytyy
        if (latestContent['schema']) {
            const script = document.createElement('script');
            script.type = 'application/ld+json';
            script.textContent = latestContent['schema'].content;
            document.head.appendChild(script);
        }
        
        // Inject meta description jos löytyy
        if (latestContent['meta_description']) {
            let metaDesc = document.querySelector('meta[name="description"]');
            if (metaDesc) {
                metaDesc.setAttribute('content', latestContent['meta_description'].content);
            } else {
                metaDesc = document.createElement('meta');
                metaDesc.name = 'description';
                metaDesc.content = latestContent['meta_description'].content;
                document.head.appendChild(metaDesc);
            }
        }

        // Lisätään Supabase-sisältö containerin alkuun (prepend) jotta
        // renderAiAndSeo()-funktion täyttämät elementit jäävät näkyviin perään
        if (html) {
            const supabaseDiv = document.createElement('div');
            supabaseDiv.innerHTML = html;
            container.prepend(supabaseDiv);
        }
        
        // Varmista että Lisätiedot-tab näkyy valikossa jos siinä on sisältöä
        if (html) {
            const aiTabBtn = document.getElementById('btn-tab-ai-info');
            if (aiTabBtn) aiTabBtn.style.display = 'inline-flex';
        }

    } catch (e) {
        console.error("Virhe AI-sisällön latauksessa:", e);
        if (spinner) spinner.innerHTML = "Virhe tietojen latauksessa.";
    }
}



/**
 * Hakee yrityksen kytketyt paikat Supabasesta (place_company_relations -> places)
 * ja renderöi ne "Paikat"-välilehdelle.
 * @param {string} companyId - Yrityksen ID esim. "company-2"
 */
window.loadRelatedPlaces = async function(companyId) {
    const loadingEl = document.getElementById('places-loading');
    const listEl = document.getElementById('places-list');
    const emptyEl = document.getElementById('places-empty');

    if (!loadingEl || !listEl || !emptyEl) return;

    if (!aiSupabaseClient && typeof supabase !== 'undefined') {
        aiSupabaseClient = supabase.createClient(AI_SUPABASE_URL, AI_SUPABASE_KEY);
    }
    
    const sb = aiSupabaseClient;
    if (!sb) {
        if (loadingEl) loadingEl.innerHTML = '<p style="color:#ef4444;">Supabase (AI) ei ole alustettu.</p>';
        return;
    }

    try {
        const { data: relations, error } = await sb
            .from('place_company_relations')
            .select('place_id, context')
            .eq('company_id', companyId);

        if (error) throw error;

        if (!relations || relations.length === 0) {
            loadingEl.style.display = 'none';
            emptyEl.style.display = 'block';
            return;
        }

        const placeIds = relations.map(r => r.place_id);
        const { data: places, error: placesError } = await sb
            .from('places')
            .select('place_id, canonical_name, name, type, municipality, lat, lon')
            .in('place_id', placeIds);

        if (placesError) throw placesError;

        const contextMap = {};
        relations.forEach(r => { contextMap[r.place_id] = r.context; });

        const typeLabels = {
            'NATURE': 'Luontokohde',
            'LANDMARK': 'Nähtävyys',
            'SERVICE': 'Palvelukeskittymä',
            'BUILDING': 'Rakennus',
            'AREA': 'Alue',
            'ROUTE': 'Reitti'
        };

        const isDist = window.location.pathname.includes('/yritys/');
        const prefix = isDist ? '../' : './';

        let html = `
            <h2 style="font-family:'Outfit',sans-serif;font-size:1.8rem;font-weight:700;color:#003366;margin-bottom:1.5rem;display:flex;align-items:center;gap:0.75rem;">
                <span class="iconify" data-icon="material-symbols-light:location-on-outline" style="font-size:1.2em;color:#0056b3;"></span>
                Kytketyt paikat (${places ? places.length : 0})
            </h2>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:1.5rem;">
        `;

        (places || []).forEach(place => {
            const label = typeLabels[place.type] || place.type || 'Paikka';
            const context = contextMap[place.place_id] || '';
            const name = place.name || place.canonical_name || 'Nimetön paikka';
            const muni = place.municipality || 'Laukaa';
            const placeUrl = `${prefix}tietoa-paikasta.html?id=${encodeURIComponent(place.place_id)}`;

            html += `
                <a href="${placeUrl}" style="text-decoration:none;display:block;background:white;border-radius:20px;box-shadow:0 6px 30px rgba(0,0,0,0.06);overflow:hidden;transition:transform 0.2s,box-shadow 0.2s;border:1px solid #e2e8f0;"
                   onmouseover="this.style.transform='translateY(-4px)';this.style.boxShadow='0 12px 40px rgba(0,0,0,0.12)';"
                   onmouseout="this.style.transform='';this.style.boxShadow='0 6px 30px rgba(0,0,0,0.06)';">
                    <div style="background:linear-gradient(135deg,#10b981,#059669);height:6px;"></div>
                    <div style="padding:1.5rem;">
                        <span style="display:inline-block;background:#ecfdf5;color:#059669;padding:0.3rem 0.9rem;border-radius:50px;font-size:0.8rem;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:0.75rem;">${label}</span>
                        <h3 style="font-family:'Outfit',sans-serif;font-size:1.25rem;font-weight:700;color:#003366;margin:0 0 0.5rem;">${name}</h3>
                        <div style="font-size:0.9rem;color:#64748b;display:flex;align-items:center;gap:0.4rem;margin-bottom:${context ? '0.75rem' : '0'};">
                            <span class="iconify" data-icon="material-symbols-light:location-on-outline" style="font-size:1.1em;"></span>
                            ${muni}
                        </div>
                        ${context ? `<p style="font-size:0.9rem;color:#4a5568;line-height:1.5;margin:0;padding-top:0.75rem;border-top:1px solid #f1f5f9;">${context}</p>` : ''}
                    </div>
                </a>
            `;
        });

        html += '</div>';

        loadingEl.style.display = 'none';
        listEl.innerHTML = html;
        listEl.style.display = 'block';

        if (window.Iconify) window.Iconify.scan(listEl);

    } catch (err) {
        console.error('Virhe paikkojen latauksessa:', err);
        if (loadingEl) loadingEl.innerHTML = '<p style="color:#ef4444;">Virhe paikkojen latauksessa.</p>';
    }
};

// Varmistetaan että funktio näkyy globaalisti vaikka koodi olisi kääritty
window.loadRelatedPlaces = loadRelatedPlaces;

// ── LÄHIPAIKKOJEN LOGIIKKA (TAG CLOUD) ──
function _haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function renderNearbyPlacesForCompany(companyId) {
    const container = document.getElementById('nearby-places-section');
    const list = document.getElementById('nearby-places-list');
    if (!container || !list) return;

    // Alusta supabase-client tarvittaessa
    if (!aiSupabaseClient && typeof supabase !== 'undefined') {
        aiSupabaseClient = supabase.createClient(AI_SUPABASE_URL, AI_SUPABASE_KEY);
    }
    const sb = aiSupabaseClient;
    if (!sb) return;

    try {
        const prefixedId = 'company-' + String(companyId).replace('company-', '');
        const isDist = window.location.pathname.includes('/yritys/');
        const prefix = isDist ? '../' : './';

        // Hae yrityksen kytketty paikka ensisijaisesti place_company_relations-taulusta (fallback place_relations)
        let { data: pcrRows } = await sb
            .from('place_company_relations')
            .select('place_id, relation_type, verified, confidence')
            .eq('company_id', prefixedId)
            .limit(20);

        let linkedPlaceId = null;
        if (pcrRows && pcrRows.length > 0) {
            const sorted = [...pcrRows].sort((a, b) => {
                const score = (r) =>
                    (r.verified ? 1000 : 0) +
                    (r.relation_type === 'LOCATED_AT' ? 500 : r.relation_type === 'SERVICE_AREA' ? 100 : 0) +
                    (Number(r.confidence) || 0);
                return score(b) - score(a);
            });
            linkedPlaceId = sorted[0].place_id;
        } else {
            const legacyRes = await sb
                .from('place_relations')
                .select('place_id')
                .eq('entity_id', prefixedId)
                .eq('entity_type', 'COMPANY')
                .limit(1);
            if (legacyRes.data && legacyRes.data.length > 0) {
                linkedPlaceId = legacyRes.data[0].place_id;
            }
        }

        if (!linkedPlaceId) return;

        // Hae kytketyn paikan koordinaatit
        const { data: linkedPlaces } = await sb
            .from('places')
            .select('lat, lon')
            .eq('place_id', linkedPlaceId)
            .limit(1);

        if (!linkedPlaces || linkedPlaces.length === 0 || !linkedPlaces[0].lat) return;
        const { lat: originLat, lon: originLon } = linkedPlaces[0];

        // Hae kaikki paikat koordinaatteineen
        const { data: allPlaces } = await sb
            .from('places')
            .select('place_id, name, canonical_name, type, lat, lon')
            .or('status.eq.active,status.eq.ACTIVE,status.is.null')
            .not('lat', 'is', null)
            .not('lon', 'is', null);

        if (!allPlaces) return;

        // Laske etäisyydet, suodata alle 5km ja ota 5 lähintä
        let nearby = allPlaces
            .filter(p => p.place_id !== linkedPlaceId)
            .map(p => ({ ...p, dist: _haversineMeters(originLat, originLon, p.lat, p.lon) }))
            .filter(p => p.dist <= 5000)
            .sort((a, b) => a.dist - b.dist)
            .slice(0, 5);

        if (nearby.length === 0) return;

        container.style.display = 'block';
        list.innerHTML = nearby.map(p => {
            const distText = p.dist < 1000
                ? Math.round(p.dist) + ' m'
                : (p.dist / 1000).toFixed(1).replace('.', ',') + ' km';

            let tagClass = 'tag-medium';
            if (p.dist < 300) tagClass = 'tag-large';
            else if (p.dist > 1000) tagClass = 'tag-small';

            // Näytetään oikea nimi (p.name) hashtagina, mutta linkitetään ensisijaisesti UUID:llä
            const displayName = p.name || p.canonical_name;
            const hashName = displayName.replace(/\s+/g, '');
            const targetId = p.place_id || p.id || (p.canonical_name || p.name).replace(/\s+/g, '_');

            return `<a href="${prefix}tietoa-paikasta.html?id=${encodeURIComponent(targetId)}" class="nearby-tag ${tagClass}">
                #${hashName} <span class="dist">· ${distText}</span>
            </a>`;
        }).join('');

    } catch (e) {
        console.warn('Nearby places (company) error:', e);
    }
}
