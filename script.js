window.allCompanies = window.allCompanies || [];
window.companyDataPromise = window.companyDataPromise || null;

// Safety check for i18n (LaukaaInfo-livescreen)
if (typeof i18n === 'undefined') {
    window.i18n = {
        t: (key) => key,
        getText: (obj) => {
            if (!obj) return "";
            if (typeof obj === 'string') return obj;
            return obj.fi || "";
        },
        currentLang: 'fi'
    };
}

let allRssItems = []; // Global storage for RSS content
let allKohteet = []; // Global storage for Kohdekortti entities (kohteet.json)
let allGeoEvents = []; // Global storage for event coordinates
let currentCompany = null;
let currentMediaIndex = 0;
let map = null;
let markers = null;
let isHomePage = false; // Global flag for homepage context
let userCoords = null; // Globaali sijainti
let serviceAreaLayer = null; // Layer for service area circles
let mapFilterMode = 'all'; // 'all', 'near', 'service_area'
let activeCircles = {}; // Key: companyId/slug, Value: L.circle object
let visibleCircles = {}; // Key: companyId/slug, Value: boolean
let serviceCirclePalette = [
    'hsl(24, 100%, 50%)',   // Oranssi
    'hsl(200, 100%, 40%)',  // Sininen
    'hsl(150, 80%, 40%)',   // Vihreä
    'hsl(330, 90%, 50%)',   // Vaaleanpunainen
    'hsl(270, 70%, 50%)',   // Liila
    'hsl(10, 90%, 50%)',    // Punainen
    'hsl(180, 70%, 40%)',   // Turkoosi
    'hsl(45, 100%, 45%)',   // Kulta
    'hsl(75, 90%, 40%)',    // Limenvihreä
    'hsl(300, 80%, 45%)',   // Purppura
    'hsl(15, 90%, 55%)',    // Koralli
    'hsl(220, 90%, 60%)'    // Vaaleansininen
];

const FEATURED_LINKS = [
    { name: 'Ravintolat', url: 'laukaan-ravintolat.html', icon: '🍴' },
    { name: 'Autohuollot', url: 'laukaan-autohuollot.html', icon: '🔧' },
    { name: 'Parturit & Kauneus', url: 'laukaan-parturit-ja-kauneus.html', icon: '💇' }
];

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

function normalizeForSearch(text) {
    if (!text) return "";
    return text.toString().toLowerCase()
        .replace(/[äÄàáâãäå]/g, 'a')
        .replace(/[öÖòóôõöø]/g, 'o')
        .replace(/[åÅ]/g, 'a');
}

/**
 * Korjaa Facebook-linkit WebView-yhteensopiviksi.
 * Muuntaa fb:// linkit tavallisiksi https linkeiksi, jotta WebView ei heitä erroria.
 */
function fixFacebookLink(url) {
    if (!url || typeof url !== 'string') return url;
    let fixedUrl = url.trim();
    if (fixedUrl.startsWith('fb://')) {
        fixedUrl = fixedUrl.replace('fb://group/', 'https://www.facebook.com/groups/')
                           .replace('fb://page/', 'https://www.facebook.com/')
                           .replace('fb://profile/', 'https://www.facebook.com/profile.php?id=')
                           .replace('fb://', 'https://www.facebook.com/');
        console.log("Facebook-linkki korjattu:", url, "->", fixedUrl);
    }
    return fixedUrl;
}

/**
 * Sanitoi ja standardoi URL-osoitteet.
 * Poistaa ylimääräiset merkit (kuten hakasulkeet) ja varmistaa protokollan.
 * @param {string} url - Puhdistettava URL
 * @param {boolean} isWebsite - Onko kyseessä yrityksen päänettisivu (lisää protokollan tarvittaessa)
 */
function cleanUrl(url, isWebsite = false) {
    if (!url || typeof url !== 'string' || url === '-') return '';
    
    let cleaned = url.trim();
    
    // Tunnistetaan markdown-linkki [teksti](url) ja poimitaan url
    const mdMatch = cleaned.match(/\[.*?\]\((.*?)\)/);
    if (mdMatch) {
        cleaned = mdMatch[1];
    } else {
        // Poistetaan hakasulkeet ja sulkumerkit jos ei ollut markdown-linkki
        cleaned = cleaned.replace(/[\[\]()]/g, '');
        // Poistetaan kaikki välilyönnin jälkeinen osa (esim. "www.sivu.fi (lisätietoja)")
        cleaned = cleaned.split(/\s+/)[0];
    }
    
    // Poistetaan mahdollinen loppupiste (jos linkki on esim. tekstin lopussa)
    cleaned = cleaned.replace(/\.$/, '');
    
    // Facebook-erityiskäsittely (käyttää olemassa olevaa fixFacebookLink-funktiota)
    if (cleaned.includes('facebook.com') || cleaned.startsWith('fb://')) {
        cleaned = fixFacebookLink(cleaned);
    }

    if (isWebsite && cleaned.length > 0) {
        // Varmistetaan https:// etuliite verkkosivuille, jos se puuttuu
        if (!/^https?:\/\//i.test(cleaned)) {
            cleaned = 'https://' + cleaned;
        }
    }
    
    return cleaned;
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function truncateText(text, maxLength) {
    if (!text) return '';
    text = text.trim();
    if (text.length <= maxLength) return escapeHtml(text);
    return escapeHtml(text.slice(0, maxLength).replace(/\s+$/g, '')) + '…';
}

function setHomepageOfficialHighlightsLoading() {
    const root = document.getElementById('homepage-official-highlights');
    if (root) {
        root.innerHTML = '<div class="homepage-feed-highlights__loading">Ladataan ajankohtaisia nostoja…</div>';
    }
}

function getHomepageOfficialPriority(item) {
    if (!item || !item.date || isNaN(item.date)) return 0;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const msPerDay = 24 * 60 * 60 * 1000;
    const deltaDays = Math.round((item.date.getTime() - today.getTime()) / msPerDay);

    if (item.typeClass === 'event') {
        if (deltaDays < 0) return 1;
        if (deltaDays === 0) return 5;
        if (deltaDays <= 1) return 4;
        if (deltaDays <= 3) return 3;
        if (deltaDays <= 7) return 2;
        return 1;
    }

    if (item.typeClass === 'news') {
        const ageDays = Math.round((today.getTime() - item.date.getTime()) / msPerDay);
        if (ageDays <= 0) return 5;
        if (ageDays <= 1) return 4;
        if (ageDays <= 3) return 3;
        if (ageDays <= 7) return 2;
        return 1;
    }

    return 1;
}

function getHomepageOfficialUrgencyLabel(item) {
    if (!item || !item.date || isNaN(item.date)) return '';

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const msPerDay = 24 * 60 * 60 * 1000;
    const deltaDays = Math.round((item.date.getTime() - today.getTime()) / msPerDay);

    if (item.typeClass === 'event') {
        if (deltaDays === 0) return 'Tänään';
        if (deltaDays === 1) return 'Huomenna';
        if (deltaDays <= 3) return 'Lähipäivinä';
        return '';
    }

    if (item.typeClass === 'news') {
        const ageDays = Math.round((today.getTime() - item.date.getTime()) / msPerDay);
        if (ageDays <= 1) return 'Uusin';
        if (ageDays <= 3) return 'Viimeisin';
        return '';
    }

    return '';
}

function createHomepageHighlightCard(item) {
    const title = escapeHtml(item.title || i18n.t('label_news') || 'Ajankohtaista');
    const desc = truncateText(item.description || '', 110);
    const type = escapeHtml(item.type || i18n.t('label_news'));
    const urgencyLabel = getHomepageOfficialUrgencyLabel(item);
    const urgentClass = urgencyLabel ? ' homepage-feed-highlights__card--urgent' : '';
    const href = item.link || '#';
    const img = item.imageUrl || item.image;

    const card = document.createElement('article');

    if (item.typeClass === 'event') {
        card.className = 'homepage-feed-highlights__card' + urgentClass;
        card.innerHTML = `
            <a href="${href}" target="_blank" rel="noopener noreferrer" class="homepage-feed-highlights__card-link">
                ${img ? `<div class="homepage-feed-highlights__card-media" style="background-image:url('${String(img).replace(/'/g, "\\'")}');"></div>` : ''}
                <div class="homepage-feed-highlights__card-body homepage-feed-highlights__card-body--event-text">
                    <div class="homepage-feed-highlights__event-date-badge">
                        <span class="homepage-feed-highlights__event-date-icon">📅</span>
                        <span class="homepage-feed-highlights__event-date-text">${escapeHtml(item.dateStr || '—')}</span>
                        <span class="homepage-feed-highlights__badge homepage-feed-highlights__badge--event">${type}</span>
                        ${urgencyLabel ? `<span class="homepage-feed-highlights__urgent-badge" style="margin-left:auto;">${escapeHtml(urgencyLabel)}</span>` : ''}
                    </div>
                    <h3 class="homepage-feed-highlights__card-title">${title}</h3>
                    <p class="homepage-feed-highlights__card-desc">${desc}</p>
                    <span class="homepage-feed-highlights__card-cta">Näytä koko tapahtuma »</span>
                </div>
            </a>
        `;
    } else {
        card.className = 'homepage-feed-highlights__card' + urgentClass;
        card.innerHTML = `
            <a href="${href}" target="_blank" rel="noopener noreferrer" class="homepage-feed-highlights__card-link">
                <div class="homepage-feed-highlights__card-media" style="background-image:url('${String(img || 'kuvia/syote.jpg').replace(/'/g, "\\'")}');"></div>
                <div class="homepage-feed-highlights__card-body">
                    <div class="homepage-feed-highlights__badge-row">
                        <span class="homepage-feed-highlights__badge">${type}</span>
                        ${urgencyLabel ? `<span class="homepage-feed-highlights__urgent-badge">${escapeHtml(urgencyLabel)}</span>` : ''}
                    </div>
                    <h3 class="homepage-feed-highlights__card-title">${title}</h3>
                    <p class="homepage-feed-highlights__card-desc">${desc}</p>
                    <span class="homepage-feed-highlights__card-cta">Näytä lisää »</span>
                </div>
            </a>
        `;
    }
    return card;
}

function renderHomepageOfficialHighlights() {
    const root = document.getElementById('homepage-official-highlights');
    if (!root) return;

    const items = allRssItems
        .filter(item => item.isRss && (item.typeClass === 'news' || item.typeClass === 'event'))
        .slice()
        .sort((a, b) => {
            const aPriority = getHomepageOfficialPriority(a);
            const bPriority = getHomepageOfficialPriority(b);
            if (bPriority !== aPriority) return bPriority - aPriority;

            const aTime = a.date && !isNaN(a.date) ? a.date.getTime() : 0;
            const bTime = b.date && !isNaN(b.date) ? b.date.getTime() : 0;
            return bTime - aTime;
        });

    if (!items.length) {
        root.innerHTML = '<div class="homepage-feed-highlights__empty">Ei ajankohtaisia nostoja tällä hetkellä.</div>';
        return;
    }

    const cards = document.createElement('div');
    cards.className = 'homepage-feed-highlights__cards';
    items.slice(0, 3).forEach(item => cards.appendChild(createHomepageHighlightCard(item)));

    root.innerHTML = '';
    root.appendChild(cards);

    const action = document.createElement('div');
    action.className = 'homepage-feed-highlights__footer';
    action.innerHTML = '<a href="ajankohtaista.html" class="btn-radar homepage-feed-highlights__button">Näytä lisää</a>';
    root.appendChild(action);
}



// Globaali klikkauskuuntelija Facebook-linkeille
document.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (link && link.href) {
        const url = link.href;
        if (url.startsWith('fb://')) {
            link.href = fixFacebookLink(url);
        }
    }
}, true);

const welcomeCompany = {
    id: "welcome",
    nimi: "Tervetuloa Laukaan yrityshakuun",
    mainoslause: "Mitä haluat tietää, löytää tai tehdä Laukaassa?",
    esittely: "Hae yrityksiä, tapahtumia ja tiedotteita Laukaasta. Etsi esim. parturi, kahvila, taajama Laukaassa.",
    osoite: "Laukaa",
    puhelin: "",
    email: "",
    nettisivu: "",
    karttalinkki: "",
    media: [
        { type: "image", url: "icons/icon-512.png" }
    ]
};

/** Lataa site-nav.js (Kartat & Elämykset -valikon yhteinen runko) */
function loadSiteNavScript() {
    return new Promise((resolve) => {
        if (typeof window.initSiteMapsNavigation === 'function') {
            window.initSiteMapsNavigation();
            resolve();
            return;
        }
        const ref = document.querySelector('script[src*="script."]');
        let base = '';
        let hashPart = '';
        if (ref) {
            const src = ref.getAttribute('src') || '';
            const m = src.match(/^((?:\.\.\/)*)/);
            if (m) base = m[1];
            const hm = src.match(/script\.([0-9a-f]{6,12})\.js/i);
            if (hm) hashPart = '.' + hm[1];
        } else if (/\/yritys\//i.test(window.location.pathname)) {
            base = '../';
        }
        const el = document.createElement('script');
        el.src = `${base}site-nav${hashPart}.js?v=20260522`;
        el.onload = () => {
            if (typeof window.initSiteMapsNavigation === 'function') {
                window.initSiteMapsNavigation();
            }
            resolve();
        };
        el.onerror = () => resolve();
        document.head.appendChild(el);
    });
}

/** Lataa nav-sync.js (yhteinen valikkosynkronointi kaikille sivuille) */
function loadNavSyncScript() {
    return new Promise((resolve) => {
        if (typeof window.syncNavigation === 'function') {
            window.syncNavigation();
            resolve();
            return;
        }
        const ref = document.querySelector('script[src*="script."]');
        let base = '';
        let hashPart = '';
        if (ref) {
            const src = ref.getAttribute('src') || '';
            const m = src.match(/^((?:\.\.\/)*)/);
            if (m) base = m[1];
            const hm = src.match(/script\.([0-9a-f]{6,12})\.js/i);
            if (hm) hashPart = '.' + hm[1];
        } else if (/\/yritys\//i.test(window.location.pathname)) {
            base = '../';
        }
        const el = document.createElement('script');
        el.src = `${base}nav-sync${hashPart}.js?v=20260526`;
        el.onload = () => {
            if (typeof window.syncNavigation === 'function') {
                window.syncNavigation();
            }
            resolve();
        };
        el.onerror = () => resolve();
        document.head.appendChild(el);
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    isHomePage = !!document.getElementById('home-region-select');

    // Synkronoidaan valikot ensin (korvaa desktop-nav ja sidebar sisällöt)
    await loadNavSyncScript();

    await loadSiteNavScript();

    // Sidebar Navigation Logic
    const hamburgerBtn = document.getElementById('hamburger-btn');
    const closeBtn = document.getElementById('close-sidebar-btn');
    const sidebarMenu = document.getElementById('sidebar-menu');
    const sidebarOverlay = document.getElementById('sidebar-overlay');
    const submenuToggles = document.querySelectorAll('.submenu-toggle');
    const sidebarLinks = document.querySelectorAll('.sidebar-link:not(.disabled-link)');

    function openSidebar() {
        if (sidebarMenu) sidebarMenu.classList.add('active');
        if (sidebarOverlay) sidebarOverlay.classList.add('active');
        document.body.style.overflow = 'hidden'; // Estetään taustan skrollaus
    }

    function closeSidebar() {
        if (sidebarMenu) sidebarMenu.classList.remove('active');
        if (sidebarOverlay) sidebarOverlay.classList.remove('active');
        document.body.style.overflow = ''; // Palautetaan skrollaus
    }

    if (hamburgerBtn) hamburgerBtn.addEventListener('click', openSidebar);
    if (closeBtn) closeBtn.addEventListener('click', closeSidebar);
    if (sidebarOverlay) sidebarOverlay.addEventListener('click', closeSidebar);

    // Accordion submenu functionality
    submenuToggles.forEach(toggle => {
        toggle.addEventListener('click', (e) => {
            e.preventDefault();
            const parentLi = toggle.parentElement;
            const submenu = parentLi.querySelector('.submenu');

            parentLi.classList.toggle('open');
            if (submenu) {
                submenu.classList.toggle('open');
            }
        });
    });

    // Sulje sidebar kun mitä tahansa linkkiä painetaan (tärkeää ankkurilinkeille)
    document.querySelectorAll('.sidebar-menu a').forEach(link => {
        link.addEventListener('click', (e) => {
            const href = link.getAttribute('href');
            // Jos linkki on pelkkä # tai submenu-toggle, älä sulje automaattisesti jos halutaan pitää auki
            if (href === '#' || link.classList.contains('submenu-toggle')) return;

            closeSidebar();
        });
    });

    // Tarkistetaan onko osoitteessa ankkuri ja korjataan skrollaus viiveellä (RSS-sisällön lataus siirtää sivua)
    handleInitialHashScroll();


    // Ladataan tapahtumien paikkatieto ENSIN, jotta se on käytössä kun RSS-feedit latautuvat
    await loadGeoEvents();

    // Alustetaan feedit taustalla hakuun (myös etusivulla)
    initRSSFeeds();

    // Alustetaan yritysdata dynaamisesti (Kauppa-sivu tai -valikot)
    loadCompanyData();

    // Alustetaan etusivun uudet valinnat
    if (document.getElementById('home-region-select')) {
        initHomepageSelectors();
    }

    // Alustetaan käyttäjän sijaintivalitsin (etusivulla tai jos input löytyy)
    initUserLocation();

    // Top Nav Scroll Effect
    const topNav = document.querySelector('.top-nav');
    if (topNav) {
        window.addEventListener('scroll', () => {
            if (window.scrollY > 20) {
                topNav.classList.add('scrolled');
            } else {
                topNav.classList.remove('scrolled');
            }
        });
    }
});



const MAP_CATEGORY_COLORS = {
    'Autokorjaamot': '#4a5568',
    'Elintarvike': '#f6ad55',
    'Juhlatilat': '#ed64a6',
    'Kauneus ja terveys': '#ff4d94',
    'Koti-rakennus': '#718096',
    'Majoitus': '#667eea',
    'Matkailu & Elämykset': '#00cc66',
    'Ravinto & Vapaa-aika': '#ff9900',
    'Ruokailu': '#f56565',
    'Perinnematkailu & Juhlat': '#996633',
    'Muu': '#0056b3'
};

const MAP_CATEGORY_ICONS = {
    'Autokorjaamot': '🔧',
    'Elintarvike': '🛒',
    'Juhlatilat': '🎊',
    'Kauneus ja terveys': '💄',
    'Koti-rakennus': '🏠',
    'Majoitus': '🏨',
    'Matkailu & Elämykset': '🌲',
    'Ravinto & Vapaa-aika': '🍽️',
    'Ruokailu': '🍕',
    'Perinnematkailu & Juhlat': '💒',
    'Muu': '🏢'
};

function initMap(companies) {
    if (map) return;
    if (!document.getElementById('company-map')) return;

    // Laukaa keskipiste
    map = L.map('company-map').setView([62.4128, 25.9477], 11);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    markers = L.markerClusterGroup();
    serviceAreaLayer = L.layerGroup().addTo(map);
    addMarkersToMap(companies);
    map.addLayer(markers);

    // Geolocation & Address Search Control
    const LocateControl = L.Control.extend({
        options: { position: 'topleft' },
        onAdd: function (map) {
            const container = L.DomUtil.create('div', 'leaflet-control-locate-wrapper');
            container.style.position = 'relative';
            container.style.display = 'flex';
            container.style.alignItems = 'center';

            const button = L.DomUtil.create('a', 'leaflet-control-locate leaflet-bar-part', container);
            button.innerHTML = '📍';
            button.href = '#';
            button.title = i18n.t('map_show_location');

            // Address Search (Desktop)
            const searchContainer = L.DomUtil.create('div', 'map-address-search', container);
            searchContainer.innerHTML = `
                <input type="text" placeholder="${i18n.t('placeholder_address')}" id="map-addr-input">
                <button id="map-addr-btn">${i18n.t('btn_search_short')}</button>
            `;

            L.DomEvent.on(button, 'click', function (e) {
                L.DomEvent.stopPropagation(e);
                L.DomEvent.preventDefault(e);
                map.locate({ setView: true, maxZoom: 15 });
            });

            const input = searchContainer.querySelector('#map-addr-input');
            const searchBtn = searchContainer.querySelector('#map-addr-btn');

            const handleSearch = (e) => {
                L.DomEvent.stopPropagation(e);
                const query = input.value;
                if (!query) return;

                fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + ', Laukaa')}`)
                    .then(res => res.json())
                    .then(data => {
                        if (data && data.length > 0) {
                            const result = data[0];
                            const latlng = [parseFloat(result.lat), parseFloat(result.lon)];
                            map.setView(latlng, 15);

                            if (userMarker) map.removeLayer(userMarker);
                            const userIcon = L.divIcon({
                                className: 'user-location-marker',
                                iconSize: [20, 20],
                                iconAnchor: [10, 10]
                            });
                            userMarker = L.marker(latlng, { icon: userIcon }).addTo(map);
                            userMarker.bindPopup(`${i18n.t('map_location')}: ${query}`).openPopup();
                        } else {
                            alert(i18n.t('map_address_not_found'));
                        }
                    })
                    .catch(err => console.error("Geocoding error:", err));
            };

            L.DomEvent.on(searchBtn, 'click', handleSearch);
            L.DomEvent.on(input, 'keydown', (e) => {
                if (e.key === 'Enter') handleSearch(e);
            });

            return container;
        }
    });

    map.addControl(new LocateControl());

    let userMarker;
    map.on('locationfound', function (e) {
        userCoords = e.latlng;
        // Aktivoidaan tapahtumien haku automaattisesti jos sijainti löytyy
        const rssCheckbox = document.getElementById('include-rss');
        if (rssCheckbox) rssCheckbox.checked = true;

        // Päivitetään haku nähdäksemme lähimmät heti
        filterCatalog();

        if (userMarker) map.removeLayer(userMarker);

        const userIcon = L.divIcon({
            className: 'user-location-marker',
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        });

        userMarker = L.marker(e.latlng, { icon: userIcon }).addTo(map);
        userMarker.bindPopup(i18n.t('map_you_are_here')).openPopup();
    });

    map.on('locationerror', function (e) {
        if (e.code === 1) { // PERMISSION_DENIED
            alert(i18n.t('map_location_denied'));
        } else {
            alert(i18n.t('map_location_error') + ": " + e.message);
        }
    });

    // Update sidebar when map view changes
    map.on('moveend', updateMapSidebar);

    // Zoom-level filtering for expired companies
    map.on('zoomend', function() {
        if (map.getZoom() < 15) {
            document.body.classList.add('map-zoomed-out');
        } else {
            document.body.classList.remove('map-zoomed-out');
        }
    });
    if (map.getZoom() < 15) {
        document.body.classList.add('map-zoomed-out');
    }
    
    // Inject CSS for expired markers
    if (!document.getElementById('expired-marker-css')) {
        const style = document.createElement('style');
        style.id = 'expired-marker-css';
        style.innerHTML = `
            body.map-zoomed-out .is-expired {
                display: none !important;
            }
            .custom-marker.is-expired > div {
                background-color: #cbd5e1 !important; /* Harmaa väri */
                border-color: #94a3b8 !important;
                transform: scale(0.8) rotate(-45deg) !important;
            }
        `;
        document.head.appendChild(style);
    }
}

function addMarkersToMap(companies, forceShowAll = false) {
    if (markers) markers.clearLayers();
    
    // Alustetaan palvelualue-layer tarvittaessa (jos alue.js ehti ensin)
    if (!serviceAreaLayer && map) {
        serviceAreaLayer = L.layerGroup().addTo(map);
    }
    if (serviceAreaLayer) serviceAreaLayer.clearLayers();
    
    const bounds = [];
    let validMarkers = 0;

    // Filter companies if a map filter is active.
    // Huom: filterCatalog on jo suodattanut 'companies'-parametrin haun/tagin mukaan JA
    // matchesRegion-korjauksella SERVICE_AREA-yritykset pääsevät läpi service_area-tilassa.
    // Siksi käytetään 'companies'-parametria suoraan — hakusuodatus säilyy mukana.
    let displayCompanies = [...companies];
    if (mapFilterMode === 'service_area') {
        // "Alueella" = lähellä olevat (10km, jos sijainti tiedossa) + palvelualueyritykset
        // Molemmat ryhmät tulevat jo hakusuodatetusta 'companies'-listasta
        const serviceAreaCompanies = companies.filter(c => c.service_mode === 'SERVICE_AREA');
        if (userCoords) {
            const nearbyCompanies = companies.filter(c => {
                if (!c.lat || !(c.lon || c.lng)) return false;
                const dist = getHaversineDistance(userCoords.lat, userCoords.lng || userCoords.lon, parseFloat(c.lat), parseFloat(c.lon || c.lng));
                return dist < 10;
            });
            // Yhdistetään lähellä olevat ja palvelualueyritykset (poistetaan duplikaatit id:n perusteella)
            const combined = [...nearbyCompanies];
            serviceAreaCompanies.forEach(sa => {
                if (!combined.find(c => c.id === sa.id)) combined.push(sa);
            });
            displayCompanies = combined;
        } else {
            displayCompanies = serviceAreaCompanies;
        }
    } else if (mapFilterMode === 'near' && userCoords) {
        // "Lähellä": suodatetaan hakusuodatetusta 'companies'-listasta 10km säde
        displayCompanies = companies.filter(c => {
            if (!c.lat || !(c.lon || c.lng)) return false;
            const dist = getHaversineDistance(userCoords.lat, userCoords.lng || userCoords.lon, parseFloat(c.lat), parseFloat(c.lon || c.lng));
            return dist < 10; // Show within 10km when filtered by "Near"
        });
    }

    // Save globally so map events (e.g. pan/zoom) use the filtered list for the sidebar
    window.currentMapCompanies = displayCompanies;

    displayCompanies.forEach(company => {
        const lat = parseFloat(company.lat);
        const lon = parseFloat(company.lon || company.lng);

        if (!isNaN(lat) && !isNaN(lon)) {
            validMarkers++;
            
            let markerHtml = '';
            let popupContent = '';
            let isPro = false;
            let isPremiumPkg = false;
            
            if (company.isPlace) {
                // Paikan merkki
                markerHtml = `
                    <div style="
                        background-color: #10b981;
                        width: 24px;
                        height: 24px;
                        border-radius: 50%;
                        border: 2px solid white;
                        box-shadow: 0 2px 5px rgba(0,0,0,0.3);
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        font-size: 14px;
                    ">📍</div>
                `;
                
                const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
                const cardUrl = `tietoa-paikasta.html?id=${company.id}`;
                
                popupContent = `
                    <div style="font-family: 'Outfit', sans-serif; min-width: 150px;">
                        <span class="news-badge event" style="font-size: 0.7rem; margin-bottom: 5px; display: inline-block; background-color:#d1fae5; color:#065f46;">PAIKKA</span>
                        <h4 style="margin: 0 0 5px 0; color: #047857;">${company.nimi}</h4>
                        <div style="font-size: 0.8rem; margin-bottom: 8px; color: #666;">${company.kategoria || ''}</div>
                        <div style="display: flex; flex-direction: column; gap: 5px;">
                            <a href="${cardUrl}" style="
                                display: block;
                                background: #10b981;
                                color: white;
                                text-decoration: none;
                                text-align: center;
                                padding: 6px 10px;
                                border-radius: 4px;
                                cursor: pointer;
                                width: 100%;
                                font-size: 0.8rem;
                                box-sizing: border-box;
                            ">Tutustu paikkaan</a>
                            <a href="${mapsUrl}" target="_blank" style="
                                display: block;
                                background: #28a745;
                                color: white;
                                text-decoration: none;
                                text-align: center;
                                padding: 6px 10px;
                                border-radius: 4px;
                                cursor: pointer;
                                width: 100%;
                                font-size: 0.8rem;
                                box-sizing: border-box;
                            ">🚗 ${i18n.t('btn_directions')}</a>
                        </div>
                    </div>
                `;
            } else if (company.isRss) {
                // Tapahtuman merkki
                markerHtml = `
                    <div style="
                        background-color: #ff9900;
                        width: 24px;
                        height: 24px;
                        border-radius: 50%;
                        border: 2px solid white;
                        box-shadow: 0 2px 5px rgba(0,0,0,0.3);
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        font-size: 14px;
                    ">🎉</div>
                `;
                
                const routeUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
                
                popupContent = `
                    <div style="font-family: 'Outfit', sans-serif; min-width: 180px;">
                        <span class="news-badge event" style="font-size: 0.7rem; margin-bottom: 5px; display: inline-block;">${i18n.t('label_event').toUpperCase()}</span>
                        <h4 style="margin: 0 0 5px 0; color: #cc7a00;">${company.title}</h4>
                        <div style="font-size: 0.8rem; margin-bottom: 8px; color: #666;">📅 ${company.dateStr}</div>
                        <div style="display: flex; flex-direction: column; gap: 5px;">
                            <a href="${company.link}" target="_blank" style="
                                display: block;
                                background: #cc7a00;
                                color: white;
                                text-decoration: none;
                                text-align: center;
                                padding: 6px 10px;
                                border-radius: 4px;
                                cursor: pointer;
                                width: 100%;
                                font-size: 0.8rem;
                                box-sizing: border-box;
                            ">${i18n.t('btn_read_more_rss')}</a>
                            <a href="${routeUrl}" target="_blank" style="
                                display: block;
                                background: #28a745;
                                color: white;
                                text-decoration: none;
                                text-align: center;
                                padding: 6px 10px;
                                border-radius: 4px;
                                cursor: pointer;
                                width: 100%;
                                font-size: 0.8rem;
                                box-sizing: border-box;
                            ">🚗 ${i18n.t('btn_directions')}</a>
                        </div>
                    </div>
                `;
            } else {
                // Yrityksen merkki
                const pkgStr = (company.package || company.paketti || '').toLowerCase();
                const typeStr = (company.tyyppi || company.type || '').toLowerCase();
                isPro = pkgStr.includes('pro') || typeStr.includes('pro');
                isPremiumPkg = pkgStr.includes('premium') || typeStr.includes('premium');
                
                const baseColor = MAP_CATEGORY_COLORS[company.kategoria] || '#0056b3';
                const markerColor = isPro ? '#ffd700' : (isPremiumPkg ? '#ff4d4d' : baseColor);
                const markerSize = (isPro || isPremiumPkg) ? '26px' : '20px';

                if (isPremiumPkg) {
                    markerHtml = `
                        <div class="premium-marker-inner pulsing-premium">
                            <div class="marker-dot"></div>
                        </div>
                    `;
                } else if (isPro) {
                    markerHtml = `
                        <div class="pro-marker-inner pulsing-pro">
                            <div class="marker-dot"></div>
                        </div>
                    `;
                } else {
                    markerHtml = `
                        <div style="
                            background-color: ${markerColor};
                            width: ${markerSize};
                            height: ${markerSize};
                            border-radius: 50% 50% 50% 0;
                            transform: rotate(-45deg);
                            border: 2px solid white;
                            box-shadow: 0 2px 5px rgba(0,0,0,0.3);
                        "></div>
                    `;
                }

                // Draw service area circle
                if (company.service_radius || company.service_mode === 'SERVICE_AREA') {
                    const radiusVal = parseFloat(company.service_radius);
                    const slug = slugify(company.nimi);
                    if (!isNaN(radiusVal) && radiusVal > 0) {
                        const radius = radiusVal * 1000;
                        
                        // Generoidaan väri nimen perusteella
                        const colorIndex = Math.abs(getHash(company.nimi)) % serviceCirclePalette.length;
                        const circleColor = serviceCirclePalette[colorIndex];
                        
                        const circle = L.circle([lat, lon], {
                            color: circleColor,
                            fillColor: circleColor,
                            fillOpacity: 0.15,
                            radius: radius,
                            weight: 2,
                            interactive: false
                        });
                        
                        activeCircles[slug] = circle;
                        // Oletuksena PIILOSSA (muutos pyynnöstä)
                        if (visibleCircles[slug] === true) {
                            circle.addTo(serviceAreaLayer);
                        } else {
                            visibleCircles[slug] = false;
                        }
                    }
                }


                const mapsUrl = company.karttalinkki && company.karttalinkki !== '-' 
                    ? company.karttalinkki 
                    : `https://www.google.com/maps?q=${company.lat},${company.lon}`;

                const isPremium = company.tyyppi === 'maksu' || company.tyyppi === 'paid';
                const isInDist = window.location.pathname.includes('/dist/') || 
                                 window.location.hostname === 'laukaainfo.fi' || 
                                 window.location.hostname.includes('github.io');
                const distPrefix = isInDist ? '' : 'dist/';
                
                const cardUrl = isPremium 
                    ? `${distPrefix}yritys/${slugify(company.nimi)}.html`
                    : `yrityskortti.html?id=${slugify(company.nimi)}${localStorage.getItem('selectedRegion') && localStorage.getItem('selectedRegion') !== 'all' ? `&region=${localStorage.getItem('selectedRegion')}` : ''}`;

                popupContent = `
                    <div style="font-family: 'Outfit', sans-serif; min-width: 150px;">
                        <h4 style="margin: 0 0 5px 0; color: #0056b3;">${company.nimi}</h4>
                        <div style="font-size: 0.8rem; margin-bottom: 8px; color: #666; display: flex; align-items: center; gap: 5px; flex-wrap: wrap;">
                            ${company.kategoria}
                            ${(company.service_mode === 'SERVICE_AREA' || (company.service_radius && parseFloat(company.service_radius) > 0)) ? `<span class="service-area-badge" style="background: #e65100; color: #ffffff; padding: 1px 6px; border-radius: 10px; font-size: 0.65rem; border: 1px solid #bf4500; font-weight: bold;">🟠 ${i18n.t('label_serves_area')}</span>` : ''}
                            ${(function() {
                                let icons = '';
                                const combined = `${company.tags || ''},${company.palvelutapa || ''}`.toLowerCase();
                                if (combined.includes('toimipiste')) icons += '🏢';
                                if (combined.includes('kotikaynti') || combined.includes('kotikäynti')) icons += '🏠';
                                if (combined.includes('etapalvelu') || combined.includes('etäpalvelu')) icons += '💻';
                                if (combined.includes('toimitus')) icons += '🚚';
                                return icons ? `<span style="margin-left:5px;">${icons}</span>` : '';
                            })()}
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 5px;">
                            <a href="${cardUrl}" style="
                                display: block;
                                background: #0056b3;
                                color: white;
                                text-decoration: none;
                                text-align: center;
                                padding: 6px 10px;
                                border-radius: 4px;
                                cursor: pointer;
                                width: 100%;
                                font-size: 0.8rem;
                                box-sizing: border-box;
                            ">${i18n.t('btn_view_details')}</a>
                            <a href="${mapsUrl}" target="_blank" style="
                                display: block;
                                background: #28a745;
                                color: white;
                                text-decoration: none;
                                text-align: center;
                                padding: 6px 10px;
                                border-radius: 4px;
                                cursor: pointer;
                                width: 100%;
                                font-size: 0.8rem;
                                box-sizing: border-box;
                            ">📍 ${i18n.t('btn_google_maps')}</a>
                        </div>
                    </div>
                `;
            }

            const icon = L.divIcon({
                html: markerHtml,
                className: `custom-marker ${isPro ? 'is-pro' : ''} ${isPremiumPkg ? 'is-premium' : ''} ${company.is_expired ? 'is-expired' : ''}`,
                iconSize: [30, 30],
                iconAnchor: [15, 30],
                popupAnchor: [0, -30]
            });

            const marker = L.marker([lat, lon], { icon: icon });
            
            // Integrate New Media Modal
            marker.on('click', function(e) {
                if (window.LkiModal && typeof LkiModal.open === 'function') {
                    // Slight delay to prevent immediate closing if Leaflet handles clicks weirdly
                    setTimeout(() => LkiModal.open(company), 50);
                }
            });

            marker.bindPopup(popupContent);
            markers.addLayer(marker);
            bounds.push([lat, lon]);
        }
    });

    console.log(`Kartta: Lisätty ${validMarkers} markeria ${companies.length} yrityksestä.`);
    
    // Päivitetään sivupalkki
    updateMapSidebar(displayCompanies);

    const regionCoords = JSON.parse(localStorage.getItem('regionCoords'));
    const selectedRegion = localStorage.getItem('selectedRegion');
    const urlParams = new URLSearchParams(window.location.search);
    const regionParam = urlParams.get('region');
    const isAll = (selectedRegion === 'all') || (regionParam === 'all');

    if (isAll) {
        // Show full Laukaa area for 'all' region without focusing on a single marker.
        map.setView([62.4128, 25.9477], 11);
    } else if (selectedRegion === 'koko-laukaa' && regionCoords) {
        // Koko Laukaa -näkymä on aina koko Laukaan laajuinen, riippumatta tuloksista
        map.setView([regionCoords.lat, regionCoords.lon], 10);
    } else if (selectedRegion && selectedRegion !== 'all' && regionCoords) {
        // Ensisijaisesti keskitys valittuun taajamaan
        map.setView([regionCoords.lat, regionCoords.lon], 13);

        // Jos on tuloksia, voidaan hieman hienosäätää jos ne ovat LÄHELLÄ valittua keskipistettä
        // Tämä estää sen, että kaukana olevat premium-yritykset vetävät kameran pois taajamasta
        const localBounds = bounds.filter(b => {
            const d = getHaversineDistance(regionCoords.lat, regionCoords.lon, b[0], b[1]);
            return d < 5; // KARTTAKESKITYS: Vain 5km säteellä olevat vaikuttavat zoomiin
        });

        if (localBounds.length > 0) {
            const latLngs = localBounds.map(b => L.latLng(b[0], b[1]));
            // Lisätään aina taajaman oma keskipiste rajoihin, niin kamera ei karkaa liian kauas
            latLngs.push(L.latLng(regionCoords.lat, regionCoords.lon));
            const b = L.latLngBounds(latLngs);
            map.fitBounds(b.pad(0.3));
            // Suojataan liian kauas tai liian lähelle menolta
            if (map.getZoom() < 12) map.setZoom(12);
            if (map.getZoom() > 15) map.setZoom(15);
        } else {
            // Jos ei ole osumia 5km säteellä, pidetään kamera tiukasti keskipisteessä
            map.setView([regionCoords.lat, regionCoords.lon], 13);
        }
    } else if (bounds.length > 0) {
        map.fitBounds(bounds, { padding: [50, 50] });
    } else {
        // Oletusnäkymä jos ei tuloksia eikä aluetta
        map.setView([62.4128, 25.9477], 11);
    }
}

function selectFromMap(companyId) {
    const company = allCompanies.find(c => c.id === companyId);
    if (company) {
        updateSpotlight(company);

        // Korostetaan katalogissa
        document.querySelectorAll('.catalog-item').forEach(el => {
            // Huom: ID-täsmäys on varmempi jos koodissa on useita saman nimisiä
            if (el.onclick.toString().includes(company.id) || el.textContent.includes(company.nimi)) {
                el.classList.add('active');
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } else {
                el.classList.remove('active');
            }
        });

        // Skrollataan spotlightiin
        document.getElementById('company-spotlight').scrollIntoView({ behavior: 'smooth' });
    }
}

/**
 * Alustaa kaikki RSS-syötteet.
 */
function initRSSFeeds() {
    const feedPromises = [
        fetchRSSFeed('https://www.laukaa.fi/asukkaat/kategoria/uutiset/feed/', document.getElementById('news-container'), i18n.t('rss_no_news'), 'utf-8'),
        fetchRSSFeed('https://laukaa.oncloudos.com/cgi/DREQUEST.PHP?page=rss/meetingitems&show=30', document.getElementById('decisions-container'), i18n.t('rss_no_decisions'), 'iso-8859-1'),
        fetchRSSFeed('https://visitlaukaa.fi/evofeed', document.getElementById('events-container'), i18n.t('rss_no_events'), 'utf-8'),
        fetchRSSFeed('https://laukaa.trimblefeedback.com/eFeedback/API/Feed/rss', document.getElementById('feedback-container'), i18n.t('rss_no_feedback'), 'utf-8')
    ];

    setHomepageOfficialHighlightsLoading();
    Promise.allSettled(feedPromises).then(renderHomepageOfficialHighlights);

    // Ladataan Lievestuoreen Blogger-syöte taustalla hakua varten
    fetchLievestuoreItems();
}

/**
 * Ladataan tapahtumien geo-tiedot JSON-tiedostosta.
 */
async function loadGeoEvents() {
    try {
        const response = await fetch('tapahtumat_geo.json');
        if (!response.ok) throw new Error('Tapahtumien paikkatietoja ei löytynyt.');
        allGeoEvents = await response.json();
        console.log('Geo-tapahtumat ladattu:', allGeoEvents.length);
    } catch (error) {
        console.warn('Virhe geo-tapahtumien latauksessa:', error);
    }
}

/**
 * Hakee Lievestuoreen Blogger-uutiset taustalla hakua varten (ei renderöi näytölle).
 */
function fetchLievestuoreItems() {
    const blogId = '7148270853674792022';
    const script = document.createElement('script');
    script.src = `https://www.blogger.com/feeds/${blogId}/posts/default?alt=json-in-script&callback=storeLievestuoreItems&max-results=20`;
    script.onerror = () => console.warn('Lievestuoreen Blogger-syötteen haku epäonnistui.');
    document.body.appendChild(script);
}

/**
 * Tallentaa Lievestuoreen Blogger-uutiset globaaliin RSS-muistiin.
 */
window.storeLievestuoreItems = function(data) {
    if (!data || !data.feed || !data.feed.entry) return;
    
    data.feed.entry.forEach(entry => {
        const title = entry.title.$t;
        const link = entry.link.find(l => l.rel === 'alternate').href;
        const dateStr = entry.published.$t;
        const date = new Date(dateStr);
        
        // Pick first image
        let imageUrl = '';
        if (entry.content && entry.content.$t) {
            const imgMatch = entry.content.$t.match(/<img[^>]+src="([^">]+)"/);
            if (imgMatch) imageUrl = imgMatch[1];
        }
        
        const item = {
            title,
            link,
            date,
            dateStr: date.toLocaleDateString(i18n.currentLang === 'fi' ? 'fi-FI' : 'en-GB'),
            imageUrl,
            description: (entry.summary ? entry.summary.$t : (entry.content ? entry.content.$t.replace(/<[^>]*>/g, '').substring(0, 120) : '')),
            type: i18n.t('label_news'),
            typeClass: 'news',
            isRss: true
        };
        
        if (!allRssItems.find(i => i.link === item.link)) {
            allRssItems.push(item);
        }
    });

    console.log('Lievestuoreen uutiset tallennettu hakuun:', data.feed.entry.length);
};


/**
 * Hakee LaukaaInfon omat kohdekortti-tapahtumat Supabasesta (posts-taulu)
 * ja fallbackina kohdekortit/kohteet.json -tiedostosta.
 */
async function loadKohdekortitEvents() {
    const kohdeEvents = [];
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const days = ['su', 'ma', 'ti', 'ke', 'to', 'pe', 'la'];
    const formatEventDate = (d, endD) => {
        if (!d || isNaN(d.getTime())) return '';
        const day = days[d.getDay()];
        const dateStr = `${day} ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
        const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
        const timeStr = hasTime ? ` klo ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
        return `${dateStr}${timeStr}`;
    };

    // 1. Supabase posts -taulu (ensisijaisesti client, toissijaisesti REST)
    try {
        let posts = [];
        if (window.LaukaaSupabase) {
            const { data, error } = await window.LaukaaSupabase
                .from('posts')
                .select('id, target_id, title, description, content, image_url, event_start_at, event_end_at, publisher_name, municipality, status, visibility')
                .eq('type', 'event')
                .in('status', ['published', 'APPROVED'])
                .eq('visibility', 'public')
                .not('event_start_at', 'is', null);
            if (!error && Array.isArray(data)) posts = data;
        }

        if (posts.length === 0) {
            const sbUrl = window.SUPABASE_URL || 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
            const sbKey = window.SUPABASE_ANON_KEY || 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
            const res = await fetch(`${sbUrl}/rest/v1/posts?type=eq.event&status=in.(published,APPROVED)&visibility=eq.public&event_start_at=not.is.null&select=id,target_id,title,description,content,image_url,event_start_at,event_end_at,publisher_name,municipality`, {
                headers: { 'apikey': sbKey, 'Authorization': `Bearer ${sbKey}` }
            });
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data)) posts = data;
            }
        }

        for (const p of posts) {
            if (!p.event_start_at) continue;
            const d = new Date(p.event_start_at);
            if (isNaN(d.getTime())) continue;

            const endD = p.event_end_at ? new Date(p.event_end_at) : null;
            const compareDate = (endD && !isNaN(endD.getTime())) ? endD : d;
            if (compareDate < todayStart) continue;

            let desc = (p.description || p.content || '').replace(/<[^>]*>/g, ' ').trim();
            if (desc.length > 140) desc = desc.substring(0, 140) + '...';

            kohdeEvents.push({
                title: p.title || 'Tapahtuma',
                link: `kohdekortti.html?id=${encodeURIComponent(p.target_id || p.id)}`,
                date: d,
                dateStr: formatEventDate(d, endD),
                imageUrl: p.image_url || '',
                description: desc,
                type: 'LaukaaInfo',
                typeClass: 'event',
                isKohdekortti: true,
                isRss: false
            });
        }
    } catch (e) {
        console.warn('Virhe Supabase-tapahtumien latauksessa:', e);
    }

    // 2. Fallback JSON (kohdekortit/kohteet.json)
    try {
        const res = await fetch('kohdekortit/kohteet.json');
        if (res.ok) {
            const list = await res.json();
            if (Array.isArray(list)) {
                for (const k of list) {
                    if (k.type !== 'event' || !k.event?.startDate) continue;
                    const cleanName = (k.name || '').trim().toLowerCase();
                    if (kohdeEvents.some(ke => ke.title.trim().toLowerCase() === cleanName)) continue;

                    const d = new Date(k.event.startDate);
                    if (isNaN(d.getTime())) continue;

                    const endD = k.event.endDate ? new Date(k.event.endDate) : null;
                    const compareDate = (endD && !isNaN(endD.getTime())) ? endD : d;
                    if (compareDate < todayStart) continue;

                    let desc = (k.shortDescription || k.description || '').replace(/<[^>]*>/g, ' ').trim();
                    if (desc.length > 140) desc = desc.substring(0, 140) + '...';

                    const img = (Array.isArray(k.images) && k.images[0]) || '';
                    kohdeEvents.push({
                        title: k.name || 'Tapahtuma',
                        link: `kohdekortti.html?id=${encodeURIComponent(k.id)}`,
                        date: d,
                        dateStr: formatEventDate(d, endD),
                        imageUrl: img,
                        description: desc,
                        type: 'LaukaaInfo',
                        typeClass: 'event',
                        isKohdekortti: true,
                        isRss: false
                    });
                }
            }
        }
    } catch (_) {}

    return kohdeEvents;
}

/**
 * Yleiskäyttöinen RSS-haku merkistötuella ja kuvan poiminnalla.
 */
async function fetchRSSFeed(url, container, emptyMessage, encoding = 'utf-8') {
    // Determine type based on URL or container
    const isEvent = url.includes('evofeed');
    const typeLabel = isEvent ? i18n.t('label_event') : i18n.t('label_news');
    const typeClass = isEvent ? 'event' : 'news';

    // Proxies: ensisijaisesti oma Cloudflare Worker -proxy (CORS-turvallinen)
    const proxies = [
        `https://gotolocal.net/api/rss-proxy?url=${encodeURIComponent(url)}&encoding=${encoding}`,
        `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`,
        `https://thingproxy.freeboard.io/fetch/${url}`
    ];

    let lastError = null;

    for (const proxyUrl of proxies) {
        try {
            console.log(`Yritetään hakea RSS: ${url} käyttäen proxya: ${proxyUrl}`);
            const response = await fetch(proxyUrl);
            if (!response.ok) throw new Error(`HTTP virhe: ${response.status}`);

            const buffer = await response.arrayBuffer();

            // TÄRKEÄÄ: Jos käytetään omaa proxy.php:tä tai Cloudflare Workeria, se on jo kääntänyt sisällön UTF-8:ksi.
            // Jos käytetään muita proxyja, TextDecoder käyttää alkuperäistä encoding-parametria.
            const decoding = (proxyUrl.includes('proxy.php') || proxyUrl.includes('/api/rss-proxy')) ? 'utf-8' : encoding;
            const decoder = new TextDecoder(decoding);
            let text = decoder.decode(buffer);

            // Jos proxy on allorigins (/get), sisältö on kääritty JSONiin
            if (proxyUrl.includes('allorigins.win/get')) {
                try {
                    const jsonRes = JSON.parse(text);
                    if (jsonRes.contents) {
                        text = jsonRes.contents;
                    }
                } catch (e) {
                    console.warn('Allorigins JSON parsimisvirhe:', e);
                }
            }

            const parser = new DOMParser();
            const xml = parser.parseFromString(text, 'text/xml');

            // Jos XML-parsinta palauttaa virheen, jatketaan seuraavaan proxyyn
            if (xml.querySelector('parsererror')) {
                console.warn(`Parsintavirhe proxyn ${proxyUrl} kanssa, kokeillaan seuraavaa.`);
                continue;
            }

            const items = xml.querySelectorAll('item').length > 0 ? xml.querySelectorAll('item') : xml.querySelectorAll('entry');
            if (container) container.innerHTML = '';

            if (items.length === 0) {
                if (container) container.innerHTML = `<p>${emptyMessage}</p>`;
                return;
            }

            const parsedItems = [];
            const seenTitles = new Set();
            const now = new Date();
            const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const title = (item.querySelector('title')?.textContent || i18n.t('rss_no_title')).trim();
                const link = item.querySelector('link')?.textContent || item.querySelector('link')?.getAttribute('href') || '#';

                let dateObj = null;

                // Erityiskäsittely visitlaukaa.fi/evofeed -syötteelle, jossa tapahtuman aika on sisältötekstissä
                if (url.includes('evofeed')) {
                    const descText = item.querySelector('description')?.textContent || item.querySelector('content\\:encoded')?.textContent || '';
                    
                    // 1. Keski-Suomi Events / evofeed -muoto: "Ajankohta: 17.11.2026 11:00–18:00" tai "5.11.2026 12:00–9.12.2026 17:00"
                    const ajankohtaMatch = descText.match(/Ajankohta:<\/strong>\s*(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/i) ||
                                           descText.match(/Ajankohta:\s*(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/i);
                    if (ajankohtaMatch) {
                        const day = parseInt(ajankohtaMatch[1], 10);
                        const month = parseInt(ajankohtaMatch[2], 10) - 1;
                        const year = parseInt(ajankohtaMatch[3], 10);
                        const hour = ajankohtaMatch[4] ? parseInt(ajankohtaMatch[4], 10) : 0;
                        const minute = ajankohtaMatch[5] ? parseInt(ajankohtaMatch[5], 10) : 0;
                        dateObj = new Date(year, month, day, hour, minute);
                    }

                    // 2. Vanhempi muoto: "START: ..., 12 marras 2026 12:00:00"
                    if (!dateObj) {
                        const startMatch = descText.match(/START:\s*[^,]*,\s*(\d{1,2})\s*([a-zäö]{3,6})\s*(\d{4})\s*(\d{2}:\d{2}:\d{2})/i);
                        if (startMatch) {
                            const day = parseInt(startMatch[1]);
                            const monthStr = startMatch[2].toLowerCase();
                            const year = parseInt(startMatch[3]);
                            const time = startMatch[4];
                            const months = {
                                'tammi': 0, 'helmi': 1, 'maali': 2, 'huhti': 3, 'touko': 4, 'kesä': 5,
                                'heinä': 6, 'elo': 7, 'syys': 8, 'loka': 9, 'marras': 10, 'joulu': 11
                            };
                            let monthIdx = -1;
                            for (const key in months) {
                                if (monthStr.startsWith(key)) { monthIdx = months[key]; break; }
                            }
                            if (monthIdx !== -1) {
                                const [h, m, s] = time.split(':').map(Number);
                                dateObj = new Date(year, monthIdx, day, h, m, s);
                            }
                        }
                    }
                }

                // Jos ei evofeed-erikoisaikaa, käytetään normaaleja tageja
                if (!dateObj) {
                    const dateNode = item.querySelector('pubDate') || item.querySelector('published') || item.querySelector('updated') || item.querySelector('dc\\:date');
                    if (dateNode) {
                        try {
                            dateObj = new Date(dateNode.textContent);
                        } catch (e) {
                            dateObj = null;
                        }
                    }
                }

                // Tapahtumien suodatus: näytetään vain tulevat (tai tämän päivän) tapahtumat
                // Tehdään tämä globaalisti isEvent-perusteella, jotta myös haku suodattaa vanhat
                if (isEvent && dateObj && !isNaN(dateObj)) {
                    if (dateObj < todayStart) continue;
                }

                // Estetään tuplat (vasta suodatuksen jälkeen)
                const dedupeKey = title.toLowerCase();
                if (seenTitles.has(dedupeKey)) continue;
                seenTitles.add(dedupeKey);

                let imageUrl = '';
                const enclosure = item.querySelector('enclosure');
                const mediaContent = item.querySelector('media\\:content, content') || item.getElementsByTagName('media:content')[0] || item.getElementsByTagName('content')[0];
                const mediaThumb = item.querySelector('media\\:thumbnail, thumbnail') || item.getElementsByTagName('media:thumbnail')[0] || item.getElementsByTagName('thumbnail')[0];
                if (enclosure && enclosure.getAttribute('type')?.includes('image')) {
                    imageUrl = enclosure.getAttribute('url');
                } else if (mediaContent && mediaContent.getAttribute('url')) {
                    imageUrl = mediaContent.getAttribute('url');
                } else if (mediaThumb && mediaThumb.getAttribute('url')) {
                    imageUrl = mediaThumb.getAttribute('url');
                } else {
                    const desc = item.querySelector('description')?.textContent || item.querySelector('content')?.textContent || '';
                    const imgMatch = desc.match(/<img[^>]+src=["']([^"'>]+)["']/i);
                    if (imgMatch) imageUrl = imgMatch[1];
                }

                const descriptionNode = item.querySelector('description') || item.querySelector('summary') || item.querySelector('content');
                let description = descriptionNode ? descriptionNode.textContent : '';
                description = description.replace(/<[^>]*>/g, ' ').trim();
                if (url.includes('evofeed')) {
                    description = description.replace(/START:.*END:.*(?= )/g, '').trim();
                    description = description.replace(/^Ajankohta:[^P]*Paikka:[^\s]+\s*/i, '').trim();
                }
                description = description.substring(0, 120) + (description.length > 120 ? '...' : '');

                let formattedDateStr = '';
                if (dateObj && !isNaN(dateObj)) {
                    if (isEvent) {
                        const days = ['su', 'ma', 'ti', 'ke', 'to', 'pe', 'la'];
                        const day = days[dateObj.getDay()];
                        const timeStr = (dateObj.getHours() || dateObj.getMinutes())
                            ? ` klo ${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}`
                            : '';
                        formattedDateStr = `${day} ${dateObj.getDate()}.${dateObj.getMonth() + 1}.${dateObj.getFullYear()}${timeStr}`;
                    } else {
                        formattedDateStr = dateObj.toLocaleDateString(i18n.currentLang === 'fi' ? 'fi-FI' : 'en-GB');
                    }
                }

                const rssItem = {
                    title,
                    link,
                    date: dateObj,
                    imageUrl,
                    description,
                    dateStr: formattedDateStr,
                    type: typeLabel,
                    typeClass: typeClass,
                    isRss: true
                };

                parsedItems.push(rssItem);

                // Add to global storage for search, avoid duplicates
                if (!allRssItems.find(i => i.link === rssItem.link)) {
                    // Yritetään mäpätä paikkatieto jos se löytyy
                    if (isEvent) {
                        // 1. Ensisijaisesti täsmällinen URL- tai nimi-mätsäys
                        let geo = allGeoEvents.find(ge => ge.url === rssItem.link || ge.nimi === rssItem.title);
                        
                        // 2. Toissijaisesti hieman joustavampi nimi-mätsäys (ilman välilyöntejä ja pienellä kirjoitettuna)
                        if (!geo && rssItem.title) {
                            const normalize = (s) => (s || "").toLowerCase().replace(/[^a-z0-9äö]/g, "").trim();
                            const normalizedTitle = normalize(rssItem.title);
                            geo = allGeoEvents.find(ge => normalize(ge.nimi) === normalizedTitle);
                        }
                        
                        if (geo) {
                            rssItem.lat = geo.lat;
                            rssItem.lon = geo.lng; // Normalisoidaan 'lon' muotoon kuten yrityksillä
                            rssItem.paikka = geo.paikka;
                        }
                    }
                    
                    allRssItems.push(rssItem);
                    // Update search results if RSS checkbox is active
                    if (document.getElementById('include-rss')?.checked) {
                        filterCatalog(!isHomePage);
                    }
                }
            }

            // Jos kyseessä on tapahtumasyöte, haetaan ja miksataan mukaan myös LaukaaInfon omat kohdekortit
            if (isEvent) {
                try {
                    const kohdeEvents = await loadKohdekortitEvents();
                    if (kohdeEvents.length > 0) {
                        for (const ke of kohdeEvents) {
                            const dedupeK = ke.title.toLowerCase().trim();
                            if (!seenTitles.has(dedupeK)) {
                                seenTitles.add(dedupeK);
                                parsedItems.push(ke);
                                if (!allRssItems.find(i => i.link === ke.link)) {
                                    allRssItems.push(ke);
                                }
                            }
                        }
                    }
                } catch (e) {
                    console.warn('Kohdekorttien sekoitus tapahtumiin epäonnistui:', e);
                }
            }

            // After parsing ALL items, we can handle the display if container exists
            if (!container) return; // Background collection only

            // Järjestetään tapahtumat päivämäärän mukaan (lähin ensin)
            if (container?.id === 'events-container' || isEvent) {
                parsedItems.sort((a, b) => {
                    const aValid = a.date && !isNaN(a.date);
                    const bValid = b.date && !isNaN(b.date);

                    if (!aValid && !bValid) return 0;
                    if (!aValid) return 1;
                    if (!bValid) return -1;

                    return a.date.getTime() - b.date.getTime();
                });
            }

            const limit = (container?.id === 'events-container') ? 30 : 5;
            const finalItems = parsedItems.slice(0, limit);

            for (const item of finalItems) {
                const rssElement = document.createElement('div');
                const isEventItem = isEvent;
                rssElement.className = isEventItem ? 'rss-item rss-item--event' : 'rss-item';

                let analysisLink = '';
                // Jos kyseessä on päätöksenteko ja otsikko täsmää helmikuun 2026 kunnanhallitukseen
                if (container?.id === 'decisions-container') {
                    const titleLower = item.title.toLowerCase();
                    if (titleLower.includes('kunnanhallitus') && (titleLower.includes('helmikuu 2026') || titleLower.includes('23.2.2026'))) {
                        analysisLink = `
                            <div style="margin-top: 10px;">
                                <a href="asiahaku.html?cat=kunnanhallitus&issue=2026-02" class="btn-primary" style="font-size: 0.85rem; padding: 6px 14px; background: #28a745; display: inline-flex; align-items: center; gap: 6px;">
                                    <span>🔍</span> ${i18n.t('btn_ai_analysis')}
                                </a>
                            </div>`;
                    } else if (titleLower.includes('kunnanvaltuusto') && (titleLower.includes('maaliskuu 2026') || titleLower.includes('2.3.2026'))) {
                        analysisLink = `
                            <div style="margin-top: 10px;">
                                <a href="asiahaku.html?cat=kunnanvaltuusto&issue=2026-03-v" class="btn-primary" style="font-size: 0.85rem; padding: 6px 14px; background: #28a745; display: inline-flex; align-items: center; gap: 6px;">
                                    <span>🔍</span> ${i18n.t('btn_ai_analysis')}
                                </a>
                            </div>`;
                    }
                }

                if (isEventItem) {
                    // Tapahtumakortti: visitlaukaa.fi RSS-syötteestä tai LaukaaInfon kohdekortti
                    const isKohde = !!item.isKohdekortti;
                    const badgeText = isKohde ? 'LaukaaInfo' : item.type;
                    const badgeStyle = isKohde ? 'background: #7c3aed; color: #fff;' : '';
                    const linkTarget = isKohde ? '' : 'target="_blank" rel="noopener noreferrer"';
                    const moreText = isKohde ? 'Lue lisää LaukaaInfo.fi →' : 'Lue lisää VisitLaukaa.fi →';

                    rssElement.innerHTML = `
                        ${item.imageUrl ? `<img src="${item.imageUrl}" class="rss-item-image rss-event-image" loading="lazy" alt="${item.title}">` : ''}
                        <div class="rss-event-date-badge">
                            <span class="rss-event-date-icon">📅</span>
                            <span class="rss-event-date-text">${item.dateStr || '—'}</span>
                            <span class="news-badge event" ${badgeStyle ? `style="${badgeStyle}"` : ''}>${badgeText}</span>
                        </div>
                        <h3 class="rss-event-title"><a href="${item.link}" ${linkTarget}>${item.title}</a></h3>
                        ${item.description ? `<p class="rss-event-desc">${item.description}</p>` : ''}
                        <a href="${item.link}" ${linkTarget} class="rss-event-link">${moreText}</a>
                    `;
                } else {
                    rssElement.innerHTML = `
                        ${item.imageUrl ? `<img src="${item.imageUrl}" class="rss-item-image" loading="lazy">` : ''}
                        <div class="rss-meta"><span class="date">📅 ${item.dateStr}</span> <span class="news-badge ${item.typeClass}">${item.type}</span></div>
                        <h3><a href="${item.link}" target="_blank">${item.title}</a></h3>
                        <p class="description">${item.description}</p>
                        ${analysisLink}
                    `;
                }
                if (container) container.appendChild(rssElement);
            }

            // Jos tapahtumia on enemmän kuin limit, tarjotaan painike loppujen avaamiseen
            if (container?.id === 'events-container' && parsedItems.length > limit) {
                const moreCount = parsedItems.length - limit;
                const moreBtn = document.createElement('button');
                moreBtn.id = 'more-events-btn';
                moreBtn.className = 'btn-radar';
                moreBtn.style.cssText = 'width: 100%; margin-top: 1rem; padding: 0.65rem 1rem; background: #fff7ed; border: 1.5px solid #fed7aa; color: #c2410c; font-weight: 700; border-radius: 10px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 0.5rem;';
                moreBtn.innerHTML = `<span>▼</span> <span>Näytä lisää tapahtumia (+${moreCount})</span>`;
                moreBtn.onclick = () => {
                    const extraItems = parsedItems.slice(limit);
                    for (const item of extraItems) {
                        const rssElement = document.createElement('div');
                        rssElement.className = 'rss-item rss-item--event';
                        const isKohde = !!item.isKohdekortti;
                        const badgeText = isKohde ? 'LaukaaInfo' : item.type;
                        const badgeStyle = isKohde ? 'background: #7c3aed; color: #fff;' : '';
                        const linkTarget = isKohde ? '' : 'target="_blank" rel="noopener noreferrer"';
                        const moreText = isKohde ? 'Lue lisää LaukaaInfo.fi →' : 'Lue lisää VisitLaukaa.fi →';

                        rssElement.innerHTML = `
                            ${item.imageUrl ? `<img src="${item.imageUrl}" class="rss-item-image rss-event-image" loading="lazy" alt="${item.title}">` : ''}
                            <div class="rss-event-date-badge">
                                <span class="rss-event-date-icon">📅</span>
                                <span class="rss-event-date-text">${item.dateStr || '—'}</span>
                                <span class="news-badge event" ${badgeStyle ? `style="${badgeStyle}"` : ''}>${badgeText}</span>
                            </div>
                            <h3 class="rss-event-title"><a href="${item.link}" ${linkTarget}>${item.title}</a></h3>
                            ${item.description ? `<p class="rss-event-desc">${item.description}</p>` : ''}
                            <a href="${item.link}" ${linkTarget} class="rss-event-link">${moreText}</a>
                        `;
                        container.insertBefore(rssElement, moreBtn);
                    }
                    moreBtn.remove();
                };
                container.appendChild(moreBtn);
            }
            return; // Onnistui!
        } catch (error) {
            console.warn(`Proxy ${proxyUrl} epäonnistui:`, error);
            lastError = error;
        }
    }

    console.error(`Kaikki RSS-haut epäonnistuivat: ${url}`, lastError);
    if (container) {
        container.innerHTML = `<p>${i18n.t('error_rss_cors')}</p>`;
    }
}

/**
 * Korjaa skrollauspositiota jos sivulle tultaessa on ankkurilinkki (#-loppuinen URL).
 * RSS-syötteet ja muut dynaamiset sisällöt siirtävät sivun elementtejä latautuessaan,
 * joten alkuperäinen selain-skrollaus osuu usein väärään kohtaan.
 */
function handleInitialHashScroll() {
    let hash = window.location.hash;
    // Tuki alias-nimelle
    if (hash === '#palveluverkosto') hash = '#service-needs';
    
    if (hash && hash.length > 1) {
        // Odotetaan että RSS-feedit ovat todennäköisesti latautuneet (tai ainakin yritys alkanut)
        setTimeout(() => {
            const element = document.querySelector(hash);
            if (element) {
                element.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }, 1500); // 1.5 sekunnin viive yleensä riittää RSS-renderöintiin
    }
}

/**
 * Yritysdata ja katalogi (keskitetty Supabase-lataus + JSON-varapolku)
 */
function mapSupabaseCompanyToFrontend(row, mediaBaseUrl) {
    const pd = (row.profiling_data && typeof row.profiling_data === 'object') ? row.profiling_data : {};
    const some = (row.some_links && typeof row.some_links === 'object') ? row.some_links : {};
    const serviceArea = (pd.core && pd.core.service_area && typeof pd.core.service_area === 'object')
        ? pd.core.service_area
        : {};

    const rawMedia = Array.isArray(row.media) ? row.media : [];
    const media = rawMedia
        .filter(m => m && m.url)
        .map(m => {
            let url = String(m.url);
            if (!url.startsWith('http') && !url.startsWith('//')) {
                url = mediaBaseUrl + url;
            }
            return { type: m.type === 'video' ? 'video' : 'image', url };
        });

    let logo = row.logo_url ? String(row.logo_url) : '';
    if (logo && !logo.startsWith('http') && !logo.startsWith('//') && logo !== '-') {
        logo = mediaBaseUrl + logo;
    }

    const images = media.filter(m => m.type === 'image').map(m => m.url);
    const videos = media.filter(m => m.type === 'video').map(m => m.url);

    const isPaid = Boolean(row.is_paid) || (row.subscription_tier >= 2);
    const isExpired = Boolean(row.is_expired);
    const isActiveProfile = row.is_active_profile !== false;
    const pkg = isPaid ? 'maksu' : (isActiveProfile && !isExpired ? 'perus' : 'perustiedot');
    const tyyppi = isPaid ? 'maksu' : (isActiveProfile && !isExpired ? 'ilmainen' : 'perustiedot');

    const mappedMode = serviceArea.mode === 'SERVICE_AREA'
        ? 'SERVICE_AREA'
        : (serviceArea.mode === 'TOIMIPISTE' ? 'LOCAL' : (serviceArea.mode || 'LOCAL'));

    const latStr = row.lat != null ? String(row.lat) : '';
    const lonStr = row.lon != null ? String(row.lon) : '';

    const companyObj = {
        id: String(row.id),
        nimi: row.nimi || 'Nimetön',
        name: row.nimi || 'Nimetön',
        category: row.kategoria || 'Muu',
        kategoria: row.kategoria || 'Muu',
        package: pkg,
        tyyppi: tyyppi,
        subscription_tier: row.subscription_tier || 1,
        mainoslause: row.mainoslause || '',
        esittely: row.esittely || '',
        description: row.esittely || '',
        osoite: row.osoite || '',
        puhelin: row.puhelin || '',
        email: row.email || '',
        nettisivu: row.nettisivu || '',
        karttalinkki: (latStr && lonStr) ? `https://www.google.com/maps?q=${latStr},${lonStr}` : '',
        lat: latStr,
        lon: lonStr,
        location: { lat: latStr, lng: lonStr },
        media,
        images,
        videos,
        logo,
        facebook: some.facebook || '',
        instagram: some.instagram || '',
        linkedin: some.linkedin || '',
        tiktok: some.tiktok || '',
        whatsapp: some.whatsapp || '',
        mainoslinkit: some.mainoslinkit || '',
        rss: some.rss || '',
        google_reviews_url: some.google_reviews_url || '',
        karusellipaino: typeof row.karusellipaino === 'number' ? row.karusellipaino : 0,
        is_expired: isExpired,
        visibility_status: row.visibility_status || (isActiveProfile ? 'ON' : 'OFF'),
        is_paid: isPaid,
        is_active_profile: isActiveProfile,
        tags: (row.tags || '').toLowerCase(),
        palvelutapa: row.palvelutapa || '',
        alue_slug: (row.alue_slug || '').toLowerCase(),
        kunta_slug: (row.kunta_slug || 'laukaa').toLowerCase(),
        service_mode: mappedMode,
        service_radius: serviceArea.radius_km != null && serviceArea.radius_km > 0 ? String(serviceArea.radius_km) : '',
        service_note: serviceArea.note || '',
        featured_partner: row.featured_partner ? 'yes' : '',
        featured_order: row.featured_order != null ? String(row.featured_order) : '',
        featured_until: row.featured_until || ''
    };

    if (Object.keys(pd).length > 0) {
        companyObj.profiling = {
            name: companyObj.nimi,
            visibility_status: companyObj.visibility_status,
            tags: row.tags || pd.tags || '',
            quick_facts: pd.quick_facts || [],
            tips_title: pd.tips_title,
            tips: pd.tips,
            core: pd.core || {},
            capabilities: pd.capabilities || {},
            categories: pd.categories || {},
            ai_and_seo: pd.ai_and_seo,
            mixonet: pd.mixonet,
            meta: pd.meta
        };
    }

    return companyObj;
}

async function loadCompanyData() {
    window.loadCompanyData = loadCompanyData; // Ensure it's globally accessible
    if (window.companyDataPromise) {
        return window.companyDataPromise;
    }

    window.companyDataPromise = (async () => {
        const sbUrl = window.SUPABASE_URL || 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
        const sbKey = window.SUPABASE_ANON_KEY || 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
        const mediaBaseUrl = 'https://www.mediazoo.fi/laukaainfo-web/';
        const CACHE_KEY = 'laukaainfo_companies_sb_v1';
        const CACHE_TIME_KEY = 'laukaainfo_companies_sb_v1_time';

        try {
            let companiesList = null;
            const cached = sessionStorage.getItem(CACHE_KEY);
            const cacheTime = sessionStorage.getItem(CACHE_TIME_KEY);

            if (cached && cacheTime && (Date.now() - parseInt(cacheTime, 10) < 1800000)) {
                try {
                    const parsed = JSON.parse(cached);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        companiesList = parsed;
                        console.log('[loadCompanyData] Käytetään välimuistia (' + companiesList.length + ' yritystä)');
                    }
                } catch (e) {
                    console.warn('[loadCompanyData] Välimuistin parsiminen epäonnistui:', e);
                }
            }

            if (!companiesList) {
                let businessProfilesEnabled = true;
                try {
                    const isSubdir = window.location.pathname.includes('/yritys/');
                    const prefix = isSubdir ? '../' : './';
                    const settingsRes = await fetch(prefix + 'settings.json?t=' + Date.now());
                    if (settingsRes.ok) {
                        const sJson = await settingsRes.json();
                        if (typeof sJson.business_profiles_enabled === 'boolean') {
                            businessProfilesEnabled = sJson.business_profiles_enabled;
                        }
                    }
                } catch (_) {}

                try {
                    const rpcRes = await fetch(`${sbUrl}/rest/v1/rpc/get_public_companies`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            apikey: sbKey,
                            Authorization: `Bearer ${sbKey}`
                        },
                        body: JSON.stringify({
                            p_business_profiles_enabled: businessProfilesEnabled
                        })
                    });
                    if (!rpcRes.ok) throw new Error(`Supabase RPC HTTP ${rpcRes.status}`);
                    const rows = await rpcRes.json();
                    if (!Array.isArray(rows) || rows.length === 0) {
                        throw new Error('Supabase palautti tyhjän yrityslistan');
                    }
                    companiesList = rows.map(r => mapSupabaseCompanyToFrontend(r, mediaBaseUrl));
                    try {
                        sessionStorage.setItem(CACHE_KEY, JSON.stringify(companiesList));
                        sessionStorage.setItem(CACHE_TIME_KEY, Date.now().toString());
                    } catch (_) {}
                    console.log('[loadCompanyData] Ladattu Supabasesta (get_public_companies):', companiesList.length);
                } catch (sbErr) {
                    console.warn('[loadCompanyData] ⚠️ Supabase-lataus epäonnistui, siirrytään JSON-varapolkuun:', sbErr?.message || sbErr);
                    const isSubdir = window.location.pathname.includes('/yritys/');
                    const prefix = isSubdir ? '../' : './';
                    let fallbackJson = null;
                    try {
                        const localRes = await fetch(prefix + 'companies_data.json');
                        if (localRes.ok) fallbackJson = await localRes.json();
                    } catch (_) {}
                    if (!fallbackJson) {
                        try {
                            const liveRes = await fetch(prefix + 'live_companies.json');
                            if (liveRes.ok) fallbackJson = await liveRes.json();
                        } catch (_) {}
                    }
                    if (fallbackJson) {
                        const rawArr = Array.isArray(fallbackJson) ? fallbackJson : (fallbackJson.results || []);
                        rawArr.forEach(company => {
                            if (company.media) {
                                company.media.forEach(item => {
                                    if (item.url && !item.url.startsWith('http') && !item.url.startsWith('//')) {
                                        item.url = mediaBaseUrl + item.url;
                                    }
                                });
                            }
                            if (company.logo && !company.logo.startsWith('http') && !company.logo.startsWith('//') && company.logo !== '-') {
                                company.logo = mediaBaseUrl + company.logo;
                            }
                            company.tags = (company.tags || '').toLowerCase();
                            company.alue_slug = (company.alue_slug || '').toLowerCase();
                            company.kunta_slug = (company.kunta_slug || '').toLowerCase();
                        });
                        companiesList = rawArr;
                        console.warn('[loadCompanyData] ⚠️ Käytetään JSON-varadataa (' + companiesList.length + ' yritystä)');
                    }
                }
            }

            if (!companiesList) {
                console.error('[loadCompanyData] Yritystietoja ei saatu ladattua mistään lähteestä.');
                window.allCompanies = [];
                return [];
            }

            window.allCompanies = companiesList;

            // Hae lisätiedot haulle (rowid-pohjainen)
            try {
                let searchExtras = null;
                try {
                    const extrasRes = await fetch('https://gotolocal.net/api/search-extras?t=' + Date.now());
                    if (extrasRes.ok) {
                        searchExtras = await extrasRes.json();
                    } else {
                        throw new Error('Palvelin ei vastannut ok');
                    }
                } catch(e) {
                    const isSubdir = window.location.pathname.includes('/yritys/');
                    const prefix = isSubdir ? '../' : './';
                    try {
                        const localRes = await fetch(prefix + 'laukaainfo-web/search_extras.json');
                        if (localRes.ok) {
                            searchExtras = await localRes.json();
                        }
                    } catch (e2) {}
                }

                if (searchExtras) {
                    window.allCompanies.forEach(company => {
                        const rowId = (company.id || '').toString().replace('company-', '');
                        if (searchExtras[rowId]) {
                            company.searchExtraInfo = searchExtras[rowId].toLowerCase();
                        }
                    });
                    console.log(i18n.t('log_extras_loaded'));
                }
            } catch (e) {
                console.warn('Hakulisätietojen lataus epäonnistui:', e);
            }

            // Hae tarkempi yritysprofilointi
            try {
                const isSubdir = window.location.pathname.includes('/yritys/');
                const prefix = isSubdir ? '../' : './';
                // Hae tarkempi yritysprofilointi (modularisoitu)
                const profilingRes = await fetch(prefix + 'profiling/metadata.json?t=' + Date.now());
                if (profilingRes.ok) {
                    const metadata = await profilingRes.json();
                    if (metadata && metadata.files) {
                        // Ladataan kaikki sektoritiedostot rinnakkain
                        const fetchPromises = metadata.files.map(file => 
                            fetch(prefix + 'profiling/' + file + '?t=' + Date.now()).then(r => r.ok ? r.json() : {})
                        );
                        
                        const sectorDataArray = await Promise.all(fetchPromises);
                        const combinedProfiles = {};
                        
                        sectorDataArray.forEach(sectorProfiles => {
                            Object.assign(combinedProfiles, sectorProfiles);
                        });

                        window.allCompanies.forEach(company => {
                            if (!company.profiling && combinedProfiles[company.id]) {
                                company.profiling = combinedProfiles[company.id];
                            }
                        });
                        
                        // Tallennetaan myös metadata graafia varten
                        window.profilingMetadata = metadata;
                        
                        console.log(i18n.t('log_profiling_loaded') + ` (${metadata.files.length} sektoria)`);
                    }
                } else {
                    // Fallback jos metadataa ei löydy (ehkä vanha build)
                    const oldRes = await fetch(prefix + 'company_profiling_data.json?t=' + Date.now());
                    if (oldRes.ok) {
                        const profilingData = await oldRes.json();
                        if (profilingData && profilingData.profiles) {
                            window.allCompanies.forEach(company => {
                                if (!company.profiling && profilingData.profiles[company.id]) {
                                    company.profiling = profilingData.profiles[company.id];
                                }
                            });
                            console.log(i18n.t('log_profiling_loaded') + ' (legacy fallback)');
                        }
                    }
                }
            } catch (e) {
                console.warn('Yritysprofiloinnin lataus epäonnistui:', e);
            }

            // Hae kohdekortit (entities) hakuehdotuksia varten
            try {
                const isSubdir = window.location.pathname.includes('/yritys/');
                const prefix = isSubdir ? '../' : './';
                const kohteetRes = await fetch(prefix + 'kohdekortit/kohteet.json?t=' + Date.now());
                if (kohteetRes.ok) {
                    allKohteet = await kohteetRes.json();
                    console.log('Kohdekortit ladattu:', allKohteet.length);
                }
            } catch (e) {
                console.warn('Kohdekorttien lataus epäonnistui:', e);
            }

            initCompanyCatalog();
            initMap(window.allCompanies);
            initCategories(window.allCompanies);
            initShareGenerator(window.allCompanies);

            // URL-parametrin (haku) tarkistus
            const queryParams = new URLSearchParams(window.location.search);
            const urlParam = queryParams.get('haku') || queryParams.get('yritys') || queryParams.get('open');
            const freeQuery = queryParams.get('q');
            const hashParam = window.location.hash;

            let searchKeyword = urlParam;
            if (!searchKeyword && hashParam && hashParam.startsWith('#haku-')) {
                searchKeyword = hashParam.replace('#haku-', '').replace(/-/g, ' ');
            }

            const freeSearchInput = document.getElementById('company-search');
            if (freeQuery && freeSearchInput) {
                console.log('Vapaa tekstihaku URL-parametrista (?q=):', freeQuery);
                freeSearchInput.value = freeQuery;
                const searchBtn = document.getElementById('search-btn');
                if (searchBtn) {
                    searchBtn.click();
                } else {
                    filterCatalog();
                }
                updateSpotlight(welcomeCompany);
                setTimeout(() => {
                    const searchSection = document.getElementById('kauppa-search');
                    if (searchSection) searchSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 300);
            } else {
                let selectedCompany = null;
                if (searchKeyword) {
                    const lowerKeyword = searchKeyword.toLowerCase().trim();
                    selectedCompany = window.allCompanies.find(c => {
                        if (!c.nimi) return false;
                        const name = c.nimi.toLowerCase();
                        const slug = slugify(c.nimi);
                        const k_slug = slugify(lowerKeyword);
                        return name === lowerKeyword || slug === lowerKeyword || slug === k_slug || name.includes(lowerKeyword);
                    });
                }

                if (selectedCompany) {
                    updateSpotlight(selectedCompany);
                    const openParam = queryParams.get('open');
                    if (openParam && window.LkiModal) {
                        setTimeout(() => {
                            if (map && selectedCompany.lat && selectedCompany.lon) {
                                map.setView([selectedCompany.lat, selectedCompany.lon], 15);
                            }
                            window.LkiModal.open(selectedCompany);
                        }, 1200);
                    }
                    const searchInput = document.getElementById('company-search');
                    if (searchInput) {
                        searchInput.value = selectedCompany.nimi;
                        filterCatalog();
                        document.querySelectorAll('.catalog-item').forEach(el => {
                            if (el.querySelector('h4').textContent === selectedCompany.nimi) {
                                el.classList.add('active');
                                setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }), 500);
                            }
                        });
                    }
                    if (!openParam) {
                        setTimeout(() => {
                            const spotlight = document.getElementById('company-spotlight');
                            if (spotlight) spotlight.scrollIntoView({ behavior: 'smooth' });
                        }, 800);
                    }
                } else {
                    updateSpotlight(welcomeCompany);
                }
            }
            return allCompanies;
        } catch (error) {
            console.error('Virhe yritysdatan latauksessa:', error);
            // Don't append to body in all pages, only if we are in a context where it's useful
            if (document.getElementById('catalog-list') || document.getElementById('palvelu-container')) {
                errorBanner.style = "background:red;color:white;padding:1rem;position:fixed;bottom:0;left:0;right:0;z-index:9999;";
                errorBanner.textContent = i18n.t('error_load_failed_network');
                document.body.appendChild(errorBanner);
            }
            return [];
        }
    })();

    return companyDataPromise;
}



let activeSuggestionIndex = -1;
let filteredSuggestions = [];

function initCompanyCatalog() {
    const searchInput = document.getElementById('company-search');
    const categorySelect = document.getElementById('category-filter');
    const suggestionsList = document.getElementById('search-suggestions');

    // Jos ollaan sivulla jossa ei ole hakukenttiä, lopetetaan
    if (!searchInput) return;

    const categories = [...new Set(allCompanies.map(c => c.kategoria))].sort();
    if (categorySelect) {
        categories.forEach(cat => {
            const option = document.createElement('option');
            option.value = cat;
            option.textContent = cat;
            categorySelect.appendChild(option);
        });
    }

    searchInput.addEventListener('input', () => {
        filterCatalog(!isHomePage); // On homepage, only update map, don't render list while typing
        showSuggestions();
    });

    searchInput.addEventListener('keydown', handleSearchKeydown);

    const rssToggle = document.getElementById('include-rss');
    if (rssToggle) {
        rssToggle.addEventListener('change', () => {
            filterCatalog();
        });
    }

    if (categorySelect) {
        categorySelect.addEventListener('change', () => {
            filterCatalog();
        });
    }

    const serviceMethodSelect = document.getElementById('service-method-select');
    if (serviceMethodSelect) {
        serviceMethodSelect.addEventListener('change', () => {
            filterCatalog();
        });
    }

    const searchBtn = document.getElementById('search-btn');
    if (searchBtn) {
        searchBtn.addEventListener('click', () => {
            const query = searchInput.value.trim();
            if (tryRedirectToRegion(query)) return;
            
            if (filteredSuggestions && filteredSuggestions.length > 0) {
                selectSuggestion(filteredSuggestions[0]);
            } else if (isHomePage && query.length > 0) {
                // On homepage, redirect to results page for free-text search
                window.location.href = `koko-laukaa.html?q=${encodeURIComponent(query)}`;
            } else {
                filterCatalog();
            }
        });
    }

    const mapSearchInput = document.getElementById('map-local-search');
    if (mapSearchInput) {
        mapSearchInput.addEventListener('input', () => {
            filterMapMarkers(mapSearchInput.value);
        });
    }

    // Piilotetaan ehdotukset kun klikataan muualle
    document.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !suggestionsList.contains(e.target)) {
            suggestionsList.style.display = 'none';
        }
    });

    if (!isHomePage) {
        renderCatalog(allCompanies);
    } else {
        initRegionFilter();
    }
}

function initRegionFilter() {
    const regionSelect = document.getElementById('region-select');
    if (!regionSelect) return;

    const villageCoords = {
        'laukaa': { lat: 62.41407, lon: 25.95194 },
        'leppavesi': { lat: 62.326386, lon: 25.840924 },
        'lievestuore': { lat: 62.2625, lon: 26.2039 },
        'vehnia': { lat: 62.4381, lon: 25.6825 },
        'vihtavuori': { lat: 62.370563, lon: 25.902297 }
    };

    // Restore from URL first, then localStorage (case-insensitive)
    const params = new URLSearchParams(window.location.search);
    const urlRegion = params.get('region');
    const rawSavedRegion = urlRegion || localStorage.getItem('selectedRegion') || 'all';
    const savedRegion = rawSavedRegion.toLowerCase();

    if (villageCoords[savedRegion] || savedRegion === 'all') {
        regionSelect.value = savedRegion;
        if (savedRegion !== 'all') {
            localStorage.setItem('regionCoords', JSON.stringify(villageCoords[savedRegion]));
            localStorage.setItem('selectedRegion', savedRegion);
        }
    }

    regionSelect.addEventListener('change', () => {
        const val = regionSelect.value;
        const url = new URL(window.location.href);

        localStorage.setItem('selectedRegion', val);

        if (val === 'all') {
            localStorage.removeItem('regionCoords');
            url.searchParams.delete('region');
        } else {
            localStorage.setItem('regionCoords', JSON.stringify(villageCoords[val]));
            url.searchParams.set('region', val);
        }

        // Päivitä URL ilman sivun latausta
        window.history.pushState({}, '', url);

        // Päivitä haku ja kartta heti kun alue muuttuu
        filterCatalog();

        // Päivitä myös kategoriat (linkit), jotta niissä säilyy uusi alue
        if (typeof allCompanies !== 'undefined' && allCompanies.length > 0) {
            initCategories(allCompanies);
        }
    });

    // Sync when user navigates back/forward
    window.addEventListener('popstate', () => {
        const currentParams = new URLSearchParams(window.location.search);
        const newReg = currentParams.get('region') || 'all';
        regionSelect.value = newReg;
        localStorage.setItem('selectedRegion', newReg);
        if (newReg === 'all') {
            localStorage.removeItem('regionCoords');
        } else if (villageCoords[newReg]) {
            localStorage.setItem('regionCoords', JSON.stringify(villageCoords[newReg]));
        }
        filterCatalog();
        if (typeof allCompanies !== 'undefined' && allCompanies.length > 0) {
            initCategories(allCompanies);
        }
    });
}

function initHomepageSelectors() {
    const regionSelect = document.getElementById('home-region-select');
    const categoryWrapper = document.getElementById('home-category-wrapper');
    const categorySelect = document.getElementById('home-category-select');

    if (!regionSelect || !categorySelect) return;

    regionSelect.addEventListener('change', () => {
        const region = regionSelect.value;
        if (region) {
            // Näytetään kategoriavalikko
            categoryWrapper.classList.add('visible');
            
            // Jos valittiin "Koko Laukaa", asetetaan se myös localSorageen (jos halutaan synkata)
            if (region === 'koko-laukaa') {
                localStorage.setItem('selectedRegion', 'all');
            } else {
                localStorage.setItem('selectedRegion', region);
            }
        }
    });

    categorySelect.addEventListener('change', () => {
        const region = regionSelect.value;
        const category = categorySelect.value;

        if (region && category) {
            let targetUrl = '';
            
            if (region === 'koko-laukaa') {
                targetUrl = category === 'all' ? 'koko-laukaa.html' : `kategoria.html?cat=${encodeURIComponent(category)}&region=all`;
            } else {
                // Laukaa kk, Leppävesi jne. -sivut
                const pageMap = {
                    'laukaa': 'laukaa.html',
                    'leppavesi': 'leppavesi.html',
                    'lievestuore': 'lievestuore.html',
                    'vehnia': 'vehnia.html',
                    'vihtavuori': 'vihtavuori.html'
                };
                
                const page = pageMap[region] || 'koko-laukaa.html';
                targetUrl = category === 'all' ? page : `${page}?tag=${encodeURIComponent(category.toLowerCase())}`;
            }

            if (targetUrl) {
                window.location.href = targetUrl;
            }
        }
    });
}

/**
 * Alustaa käyttäjän manuaalisen sijaintivalinnan ja paikannuksen.
 */
function initUserLocation() {
    const locationInput = document.getElementById('user-location-input');
    const locateMeBtn = document.getElementById('locate-me-btn');
    const statusEl = document.getElementById('location-status');

    if (!locationInput && !statusEl) return;

    // Palauta tallennettu sijainti
    const savedName = localStorage.getItem('userLocationName');
    const savedCoordsRaw = localStorage.getItem('userCoords');

    if (savedCoordsRaw) {
        try {
            window.userCoords = JSON.parse(savedCoordsRaw);
        } catch(e) {}
    }

    if (savedName && locationInput) {
        locationInput.value = savedName;
    }
    if (savedName && statusEl) {
        statusEl.textContent = `${i18n.t('status_location_set')}: ${savedName}`;
    }

    if (locationInput) {
        locationInput.addEventListener('change', async () => {
            const query = locationInput.value.trim();
            if (!query) {
                localStorage.removeItem('userLocationName');
                if (statusEl) statusEl.textContent = i18n.t('status_location_not_set');
                return;
            }

            if (statusEl) statusEl.textContent = i18n.t('status_fetching_coords');

            try {
                // Taajamatarkistus (nopea)
                const villageCoords = {
                    'laukaa': { lat: 62.41407, lon: 25.95194 },
                    'leppavesi': { lat: 62.326386, lon: 25.840924 },
                    'lievestuore': { lat: 62.2625, lon: 26.2039 },
                    'vehnia': { lat: 62.4381, lon: 25.6825 },
                    'vihtavuori': { lat: 62.370563, lon: 25.902297 }
                };

                const lowerQuery = query.toLowerCase();
                if (villageCoords[lowerQuery]) {
                    const coords = villageCoords[lowerQuery];
                    const coordsObj = { lat: coords.lat, lng: coords.lon };
                    localStorage.setItem('userCoords', JSON.stringify(coordsObj));
                    localStorage.setItem('userLocationName', query);
                    window.userCoords = coordsObj;
                    if (statusEl) statusEl.textContent = `${i18n.t('status_location_set')}: ${query}`;
                    if (typeof filterCatalog === 'function') filterCatalog();
                    return;
                }

                // Nominatim haku
                const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + ', Laukaa')}`);
                const data = await res.json();

                if (data && data.length > 0) {
                    const result = data[0];
                    const coordsObj = { lat: parseFloat(result.lat), lng: parseFloat(result.lon) };
                    localStorage.setItem('userCoords', JSON.stringify(coordsObj));
                    localStorage.setItem('userLocationName', query);
                    window.userCoords = coordsObj;
                    if (statusEl) statusEl.textContent = `${i18n.t('status_location_set')}: ${query}`;
                    if (typeof filterCatalog === 'function') filterCatalog();
                } else {
                    if (statusEl) statusEl.textContent = i18n.t('status_address_not_found_precise');
                }
            } catch (err) {
                console.error("Geocoding error:", err);
                if (statusEl) statusEl.textContent = i18n.t('status_search_error');
            }
        });
    }

    if (locateMeBtn) {
        locateMeBtn.addEventListener('click', () => {
            if (statusEl) statusEl.textContent = i18n.t('status_locating');
            
            if (!navigator.geolocation) {
                if (statusEl) statusEl.textContent = i18n.t('status_geo_unsupported');
                return;
            }

            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                    localStorage.setItem('userCoords', JSON.stringify(coords));
                    localStorage.setItem('userLocationName', 'Nykyinen sijainti');
                    window.userCoords = coords;
                    if (locationInput) locationInput.value = i18n.currentLang === 'fi' ? 'Nykyinen sijainti' : 'Current location';
                    if (statusEl) statusEl.textContent = i18n.t('status_location_updated');
                    if (typeof filterCatalog === 'function') filterCatalog();
                },
                (err) => {
                    console.warn("Geolocation error:", err);
                    if (statusEl) statusEl.textContent = i18n.t('status_geo_failed');
                }
            );
        });
    }
}


function filterCatalog(renderList = true) {
    const searchEl = document.getElementById('company-search');
    if (!searchEl) return;

    const queryParams = new URLSearchParams(window.location.search);
    const urlTag = queryParams.get('tag') || queryParams.get('q') || '';
    const urlCat = queryParams.get('cat') || '';
    
    const searchTerm = (searchEl.value || urlTag || '').toLowerCase().trim();
    const categoryEl = document.getElementById('category-filter');
    const category = categoryEl ? (categoryEl.value !== 'all' ? categoryEl.value : (urlCat || 'all')) : (urlCat || 'all');

    const serviceMethodEl = document.getElementById('service-method-select');
    const serviceMethod = serviceMethodEl ? serviceMethodEl.value : 'all';

    const regionCoords = JSON.parse(localStorage.getItem('regionCoords'));
    const selectedRegion = localStorage.getItem('selectedRegion');
    const isKokoLaukaa = selectedRegion === 'koko-laukaa';

    const matches = allCompanies.map(company => {
        const name = (company.nimi || '').toLowerCase();
        const tagline = (company.mainoslause || '').toLowerCase();
        const desc = (company.esittely || '').toLowerCase();
        const searchableDesc = desc;
        const cat = (company.kategoria || '').toLowerCase();

        let score = 0;
        if (name.includes(searchTerm)) score += 100;
        if (tagline.includes(searchTerm)) score += 50;

        // Only search description for longer terms to avoid noise
        if (searchTerm.length > 1 && searchableDesc.includes(searchTerm)) score += 10;

        // Tag search logic (replaces hashtag parsing)
        const profilingIntents = company.profiling?.core?.intent_codes?.join(',') || '';
        const profilingSubContexts = company.profiling?.core?.sub_contexts?.join(',') || '';
        const combinedTags = normalizeForSearch(`${company.tags || ''},${company.palvelutapa || ''},${company.kategoria || ''},${profilingIntents},${profilingSubContexts}`);
        const normalizedSearch = normalizeForSearch(searchTerm);
        if (searchTerm.length > 1 && combinedTags) {
            const tags = combinedTags.split(',').map(t => t.trim());
            if (tags.some(tag => tag.includes(normalizedSearch))) {
                score += 120; // High priority for tag and service method matches
            }
        }

        // Exact prefix match in name gets a boost
        if (name.startsWith(searchTerm)) score += 150;

        // Mediazoo-korostus hakusanoilla: media, valokuvaus, video, videotuotanto
        const isMediazoo = (company.id === 'company-2' || (company.nimi && company.nimi.toLowerCase() === 'mediazoo'));
        if (isMediazoo && searchTerm.length > 1) {
            const mzKeywords = ['media', 'valokuva', 'video', 'kuvaus', 'kotisivu'];
            if (mzKeywords.some(kw => normalizedSearch.includes(kw) || kw.includes(normalizedSearch))) {
                score += 500; // Nousee hakutulosten ehdottomaan krkeen
            }
        }

        // "Viimeinen lisä": lisätietojen (rowid pohjalta) osuma antaa pienen buustin
        if (searchTerm.length > 1 && company.searchExtraInfo) {
            const normalizedExtraInfo = normalizeForSearch(company.searchExtraInfo);
            const searchWords = normalizedSearch.split(/\s+/).filter(w => w.length > 1);
            if (searchWords.length > 0 && searchWords.every(word => normalizedExtraInfo.includes(word))) {
                score += 25; // Annamme hieman isomman painoarvon, jotta nousee paremmin tuloksiin
            }
        }

        let matchesServiceMethod = true;
        if (serviceMethod !== 'all') {
            matchesServiceMethod = combinedTags.includes(serviceMethod);
        }

        // Treat empty search as a match-all if a region or category is selected
        if (searchTerm.length === 0 && (selectedRegion !== 'all' || category !== 'all' || serviceMethod !== 'all')) {
            score = 1;
        }

        const matchesCategory = category === 'all' || company.kategoria === category;
        
        // Yhtenäinen premium-määritys
        const isPremium = company.tyyppi === 'paid' || company.tyyppi === 'maksu' || company.taso === 'premium';

        // Regional filtering & Distance calculation
        let matchesRegion = true;
        
        // Ensisijainen vertailupiste etäisyydelle: käyttäjän GPS. Toissijainen: valittu alue.
        const refLat = userCoords ? userCoords.lat : (regionCoords ? regionCoords.lat : null);
        const refLon = userCoords ? userCoords.lng : (regionCoords ? regionCoords.lon : null);

        if (refLat && refLon && company.lat && company.lon) {
            const dist = getHaversineDistance(refLat, refLon, parseFloat(company.lat), parseFloat(company.lon));
            company.distanceText = dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`;
            company.distanceValue = dist;

            // Aluesuodatus (vain jos ei ole premium eika "Koko Laukaa" -näkymä)
            if (selectedRegion && selectedRegion !== 'all' && !isKokoLaukaa && !isPremium) {
                if (mapFilterMode === 'service_area' && company.service_mode === 'SERVICE_AREA') {
                    // Alueella-tilassa: palvelualueyritykset läpäisevät aina aluesuodatuksen
                    matchesRegion = true;
                } else if (mapFilterMode === 'near' && dist < 10) {
                    // Lähellä-tilassa: 10km säteellä olevat ovat aina mukana
                    matchesRegion = true;
                } else {
                    matchesRegion = dist <= 13;
                }
            }
        } else {
            company.distanceText = null;
            company.distanceValue = null;
            if (selectedRegion && selectedRegion !== 'all' && !isKokoLaukaa && !isPremium) {
                // SERVICE_AREA-yritykset ilman koordinaatteja pääsevät läpi service_area-tilassa
                if (mapFilterMode === 'service_area' && company.service_mode === 'SERVICE_AREA') {
                    matchesRegion = true;
                } else {
                    matchesRegion = false;
                }
            }
        }

        return { company, score, matchesCategory, matchesRegion, matchesServiceMethod, isPremium };
    }).filter(m => m.score > 0 && ((m.matchesCategory && m.matchesRegion && m.matchesServiceMethod) || m.score >= 25));

    // Sort: Premium first, then by score, then by distance (if available), then alphabetically
    matches.sort((a, b) => {
        if (a.isPremium && !b.isPremium) return -1;

        if (b.score !== a.score) return b.score - a.score;

        if (a.company.distanceValue !== null && b.company.distanceValue !== null) {
            return a.company.distanceValue - b.company.distanceValue;
        }

        // Use priority_score as a tie-breaker before alphabetical sorting
        const prioA = a.company.profiling?.core?.priority_score || 0;
        const prioB = b.company.profiling?.core?.priority_score || 0;
        if (prioB !== prioA) return prioB - prioA;

        return (a.company.nimi || '').localeCompare(b.company.nimi || '', 'fi');
    });

    const filtered = matches.map(m => m.company);

    // RSS Hybrid Search
    const includeRss = document.getElementById('include-rss')?.checked;
    const includeLievestuore = document.getElementById('include-lievestuore')?.checked;
    const villages = [
        { id: 'laukaa', name: 'Laukaa kk' },
        { id: 'leppavesi', name: 'Leppävesi' },
        { id: 'lievestuore', name: 'Lievestuore' },
        { id: 'vehnia', name: 'Vehniä' },
        { id: 'vihtavuori', name: 'Vihtavuori' }
    ];
    const regionMatches = searchTerm.length > 1 ? villages.filter(v =>
        v.name.toLowerCase().includes(searchTerm) || v.id.includes(searchTerm)
    ).map(v => ({ ...v, isRegion: true })) : [];

    let combinedResults = [...regionMatches, ...filtered];

    // RSS Hybrid Search
    // Sallitaan tapahtumien haku ilman hakusanaa, jos sijainti (userCoords) on tiedossa
    if (includeRss && (searchTerm.length > 0 || userCoords)) {
        let rssMatches = allRssItems.filter(item => {
            // Jos hakusana puuttuu, näytetään vain ne tapahtumat joilla on koordinaatit
            if (searchTerm.length === 0) return (item.lat && item.lon);
            
            const titleMatch = item.title.toLowerCase().includes(searchTerm);
            const descMatch = (item.description && item.description.toLowerCase().includes(searchTerm));
            
            // Priorisoidaan nimen alkuosan täsmäävyyttä (boost) if needed elsewhere, 
            // mutta tässä palautetaan true jos jompikumpi täsmää.
            return titleMatch || descMatch;
        });

        // Lisätään score dynaamisesti (boostataan nimen alkuosan täsmäävyyttä)
        rssMatches.forEach(item => {
            const title = (item.title || "").toLowerCase();
            item.score = 0;
            if (title.startsWith(searchTerm)) item.score += 200; // Korkea priority
            else if (title.includes(searchTerm)) item.score += 100;
        });
        
        // Järjestetään RSS-osumat (jos on useita)
        rssMatches.sort((a, b) => b.score - a.score);

        // Lasketaan etäisyys RSS-tapahtumille jos mahdollista
        const refLat = userCoords ? userCoords.lat : (regionCoords ? regionCoords.lat : null);
        const refLon = userCoords ? userCoords.lng : (regionCoords ? regionCoords.lon : null);

        if (refLat && refLon) {
            rssMatches.forEach(item => {
                if (item.lat && item.lon) {
                    const dist = getHaversineDistance(refLat, refLon, parseFloat(item.lat), parseFloat(item.lon));
                    item.distanceValue = dist;
                    item.distanceText = dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`;
                }
            });
            // Järjestetään tapahtumat etäisyyden mukaan
            rssMatches.sort((a, b) => (a.distanceValue || 999) - (b.distanceValue || 999));
            
            // Merkitään lähin tapahtuma jos se on riittävän lähellä (esim. < 50km)
            if (rssMatches.length > 0 && rssMatches[0].distanceValue < 50) {
                rssMatches[0].isNearest = true;
            }
        }

        combinedResults = [...combinedResults, ...rssMatches];
    }

    filteredSuggestions = filtered.slice(0, 8); // Keep suggestions mainly business-centric or extend later

    // On the homepage, hide results if search is empty AND no user coordinates are found
    if (isHomePage && searchTerm.length === 0 && !userCoords) {
        renderCatalog([]);
    } else if (renderList) {
        if (combinedResults.length === 0 && searchTerm.length > 0) {
            const list = document.getElementById('company-list');
            if (list) {
                list.innerHTML = `
                    <div class="no-results" style="grid-column: 1 / -1; text-align: center; padding: 4rem 2rem; background: #f8fafc; border-radius: 20px; border: 2px dashed #e2e8f0;">
                        <span style="font-size: 3rem; display: block; margin-bottom: 1rem;">🔍</span>
                        <h3 style="color: var(--primary-blue); font-size: 1.5rem; margin-bottom: 0.5rem;">0 tulosta löytyi hakusanalla "${searchTerm}"</h3>
                        <p style="color: #64748b;">Kokeile toista hakusanaa tai selaa toimialoja ylävalikosta.</p>
                    </div>
                `;
            }
        } else {
            renderCatalog(combinedResults);
        }
    }

    // Päivitetään myös kartta vastaamaan filtteriä
    // Näytetään merkkejä jos: ei olla etusivulla TAI on hakusana TAI on käyttäjän sijainti
    if (map && markers && (!isHomePage || searchTerm.length > 0 || userCoords)) {
        // Suodatetaan vain ne kohteet joilla on koordinaatit
        const mapItems = combinedResults.filter(item => (item.lat && (item.lon || item.lng)));
        addMarkersToMap(mapItems, searchTerm.length > 0);
    }
}

function filterMapMarkers(term) {
    const searchTerm = (term || '').toLowerCase().trim();
    if (searchTerm.length === 0) {
        addMarkersToMap(allCompanies);
        return;
    }

    const matches = allCompanies.filter(company => {
        const name = (company.nimi || '').toLowerCase();
        const cat = (company.kategoria || '').toLowerCase();
        const tags = (company.tags || '').toLowerCase();
        const ptapa = (company.palvelutapa || '').toLowerCase();
        return name.includes(searchTerm) || cat.includes(searchTerm) || tags.includes(searchTerm) || ptapa.includes(searchTerm);
    });

    if (map && markers) {
        addMarkersToMap(matches, searchTerm.length > 0);
    }
}

function initCategories(companies) {
    const categories = [...new Set(companies.map(c => c.kategoria))].sort();

    renderNavCategories(categories);
    populateHomeCategorySelect(categories);
}

function populateHomeCategorySelect(categories) {
    const homeCatSelect = document.getElementById('home-category-select');
    if (!homeCatSelect) return;

    homeCatSelect.innerHTML = '<option value="" disabled selected>Valitse toimiala (tai kaikki)...</option><option value="all">Kaikki toimialat</option>';
    
    categories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat;
        option.textContent = cat;
        homeCatSelect.appendChild(option);
    });
}

function renderNavCategories(categories) {
    const navFeatured = document.getElementById("nav-featured");
    const sidebarFeatured = document.getElementById('sidebar-featured');
    const navMenu = document.getElementById("nav-categories");
    const sidebarMenu = document.getElementById('sidebar-categories');

    // Populate Featured Menu (Suosituimmat)
    const featuredHtml = FEATURED_LINKS.map(link => `
        <li><a href="${link.url}" style="font-weight: 600; color: var(--primary-blue);">${link.icon} ${link.name}</a></li>
    `).join('');

    if (navFeatured) navFeatured.innerHTML = featuredHtml;
    if (sidebarFeatured) sidebarFeatured.innerHTML = featuredHtml.replace(/style="[^"]*"/g, 'class="sidebar-link"');

    // Populate Regular Categories
    const headerHtml = `<li><span style="display: block; padding: 0.5rem 1rem; font-size: 0.8em; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--primary-blue); opacity: 0.7; cursor: default; border-bottom: 1px solid rgba(0,0,0,0.05); margin-bottom: 0.2rem;">Koko Laukaa</span></li>`;

    const categoriesHtml = categories.map(cat => `
        <li><a href="kategoria.html?cat=${encodeURIComponent(cat)}&region=all">${cat}</a></li>
    `).join('');

    if (navMenu) navMenu.innerHTML = headerHtml + categoriesHtml;
    if (sidebarMenu) {
        sidebarMenu.innerHTML = headerHtml + categories.map(cat => `
            <li><a href="kategoria.html?cat=${encodeURIComponent(cat)}&region=all" class="sidebar-link">${cat}</a></li>
        `).join('');
    }
}



function showSuggestions() {
    const suggestionsList = document.getElementById('search-suggestions');
    const searchInput = document.getElementById('company-search');
    if (!searchInput) return;

    const searchTerm = searchInput.value.trim().toLowerCase();
    if (searchTerm.length < 1) {
        suggestionsList.style.display = 'none';
        return;
    }

    const villages = [
        { id: 'laukaa', name: 'Laukaa kk' },
        { id: 'leppavesi', name: 'Leppävesi' },
        { id: 'lievestuore', name: 'Lievestuore' },
        { id: 'vehnia', name: 'Vehniä' },
        { id: 'vihtavuori', name: 'Vihtavuori' }
    ];

    let suggestions = [];

    // 1. Check for Region matches
    const regionMatches = villages.filter(v => v.name.toLowerCase().includes(searchTerm) || v.id.includes(searchTerm));
    regionMatches.forEach(v => {
        suggestions.push({ type: 'region', id: v.id, name: v.name });
    });

    // Determine current region context for categories/tags
    // If user typed a region name already, use that as context
    const contextRegion = villages.find(v => searchTerm.includes(v.name.toLowerCase()) || searchTerm.includes(v.id));
    const companiesInContext = contextRegion
        ? allCompanies.filter(c => (c.alue_slug || '').toLowerCase() === contextRegion.id)
        : allCompanies;

    // 2. Collect Categories and Tags from context
    const categories = [...new Set(companiesInContext.map(c => c.kategoria))].filter(Boolean);
    const rawTags = companiesInContext.flatMap(c => {
        const profilingSubContexts = c.profiling?.core?.sub_contexts || [];
        const combined = `${c.tags || ''},${c.palvelutapa || ''},${profilingSubContexts.join(',')}`;
        return combined.split(',').map(t => t.trim()).filter(Boolean);
    });

    const tags = [...new Set(rawTags)]
        .map(t => (t.toLowerCase() === 'catering' ? 'pitopalvelu' : t))
        .filter(t => !isTechnicalOrRawCodeTag(t));

    // 3. Match Categories
    const catMatches = categories
        .filter(c => c.toLowerCase().includes(searchTerm))
        .map(c => ({ type: 'category', name: c, region: contextRegion?.id }));

    // 4. Match Tags (from live data)
    const tagMatches = tags
        .filter(t => !isTechnicalOrRawCodeTag(t) && t.toLowerCase().includes(searchTerm))
        .map(t => ({ type: 'tag', name: t, region: contextRegion?.id }));

    let mixedCatTags = [...catMatches, ...tagMatches];

    // 4b. Match Pre-defined Tags (from search_tags.js)
    if (typeof SEARCH_TAG_LIST !== 'undefined') {
        const preDefinedMatches = SEARCH_TAG_LIST
            .filter(t => !isTechnicalOrRawCodeTag(t.term) && t.term.toLowerCase().includes(searchTerm))
            .map(t => ({ type: 'tag', name: t.term, category: t.category }));
        
        // Add unique matches only
        preDefinedMatches.forEach(pm => {
            if (!mixedCatTags.find(m => m.name.toLowerCase() === pm.name.toLowerCase())) {
                mixedCatTags.push(pm);
            }
        });
    }

    // Merge and alphabetize categories and tags
    mixedCatTags = mixedCatTags.sort((a, b) => a.name.localeCompare(b.name, 'fi'));
    suggestions = [...suggestions, ...mixedCatTags];

    // 5. Match Businesses (only if term is longer or no other major matches)
    if (searchTerm.length >= 2) {
        const busMatches = allCompanies
            .filter(c => {
                const name = (c.nimi || '').toLowerCase();
                const extra = (c.searchExtraInfo || '').toLowerCase();
                const tags = (c.tags || '').toLowerCase();
                const ptapa = (c.palvelutapa || '').toLowerCase();
                const profilingSub = (c.profiling?.core?.sub_contexts || []).join(',').toLowerCase();
                
                return name.includes(searchTerm) || 
                       extra.includes(searchTerm) || 
                       tags.includes(searchTerm) || 
                       ptapa.includes(searchTerm) ||
                       profilingSub.includes(searchTerm);
            })
            .map(c => ({ type: 'business', company: c }))
            .slice(0, 5);
        suggestions = [...suggestions, ...busMatches];
    }

    // 6. Match Kohdekortit entities
    if (searchTerm.length >= 2 && allKohteet.length > 0) {
        const kohdeMatches = allKohteet
            .filter(k => {
                const name = (k.name || '').toLowerCase();
                const shortDesc = (k.shortDescription || '').toLowerCase();
                const tags = (k.tags || []).join(' ').toLowerCase();
                const taxonomy = (k.taxonomy || []).join(' ').toLowerCase();
                return name.includes(searchTerm) ||
                       shortDesc.includes(searchTerm) ||
                       tags.includes(searchTerm) ||
                       taxonomy.includes(searchTerm);
            })
            .map(k => ({ type: 'kohde', entity: k }))
            .slice(0, 3);
        suggestions = [...suggestions, ...kohdeMatches];
    }

    // 7. Match RSS if checkbox is checked
    const includeRss = document.getElementById('include-rss')?.checked;
    if (includeRss && searchTerm.length > 0) {
        const rssMatches = allRssItems.filter(item =>
            item.title.toLowerCase().includes(searchTerm) ||
            (item.description && item.description.toLowerCase().includes(searchTerm))
        ).map(item => ({ ...item, type: 'rss' }));
        suggestions = [...suggestions, ...rssMatches.slice(0, 3)];
    }

    filteredSuggestions = suggestions.slice(0, 10);

    if (filteredSuggestions.length === 0) {
        suggestionsList.style.display = 'none';
        return;
    }

    suggestionsList.innerHTML = '';
    activeSuggestionIndex = -1;

    filteredSuggestions.forEach((item, index) => {
        const li = document.createElement('li');
        let html = '';
        let label = '';
        let badge = '';

        if (item.type === 'region') {
            label = item.name;
            badge = '<span class="suggestion-region">Alue</span>';
        } else if (item.type === 'category') {
            const count = allCompanies.filter(c => c.kategoria === item.name).length;
            label = `${item.name} (${count} kpl)`;
            badge = `<span class="suggestion-cat">Kategoria${item.region ? ' (' + item.region + ')' : ''}</span>`;
        } else if (item.type === 'tag') {
            const count = allCompanies.filter(c => {
                const companyTags = (c.tags || '').toLowerCase();
                // Split ONLY by comma or semicolon to preserve multi-word tags
                const tagList = companyTags.split(/[,;]+/).map(t => t.trim());
                return tagList.includes(item.name.toLowerCase());
            }).length;
            label = `#${item.name} (${count} kpl)`;
            badge = `<span class="suggestion-tag">Palvelutyyppi${item.region ? ' (' + item.region + ')' : ''}</span>`;
        } else if (item.type === 'business') {
            label = item.company.nimi;
            badge = `<span class="suggestion-cat">${item.company.kategoria}</span>`;
        } else if (item.type === 'kohde') {
            const typeLabels = { event: '📅 Tapahtuma', association: '🤝 Yhdistys', service: '🔧 Palvelu', nature: '🌲 Luonto', place: '📍 Paikka' };
            const typeLabel = typeLabels[item.entity.type] || '📌 Kohde';
            label = item.entity.name;
            badge = `<span class="suggestion-kohde">${typeLabel}</span>`;
        } else if (item.type === 'rss') {
            label = item.title;
            badge = `<span class="suggestion-tag">${item.type}</span>`;
        }

        // Highlight
        const regex = new RegExp(`(${searchTerm})`, 'gi');
        const highlightedLabel = label.replace(regex, '<mark>$1</mark>');

        li.innerHTML = `<div class="search-suggestion-main"><span class="search-suggestion-label">${highlightedLabel}</span>${badge}</div>`;
        li.onclick = (e) => {
            // If user clicked a tag pill, don't trigger the main li click
            if (e.target.classList.contains('suggestion-tag-pill')) return;
            selectSuggestion(item);
        };

        if (item.type === 'region') {
            const regionCompanies = allCompanies.filter(c => (c.alue_slug || '').toLowerCase() === item.id);
            const regionTags = [...new Set(regionCompanies.flatMap(c => {
                const combined = `${c.tags || ''},${c.palvelutapa || ''}`;
                return combined.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
            }))].slice(0, 3);

            if (regionTags.length > 0) {
                const tagCont = document.createElement('div');
                tagCont.className = 'suggestion-tags-container';
                regionTags.forEach(tag => {
                    const tagPill = document.createElement('span');
                    tagPill.className = 'suggestion-tag-pill';
                    tagPill.textContent = tag;
                    tagPill.onclick = (e) => {
                        e.stopPropagation();
                        selectSuggestion({ type: 'tag', name: tag, region: item.id });
                    };
                    tagCont.appendChild(tagPill);
                });
                li.appendChild(tagCont);
            }
        }

        suggestionsList.appendChild(li);
    });

    suggestionsList.style.display = 'block';
}

function handleSearchKeydown(e) {
    const suggestionsList = document.getElementById('search-suggestions');
    if (!suggestionsList || suggestionsList.style.display === 'none') return;
    const items = suggestionsList.querySelectorAll('li');

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeSuggestionIndex = (activeSuggestionIndex + 1) % items.length;
        updateActiveSuggestion(items);
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeSuggestionIndex = (activeSuggestionIndex - 1 + items.length) % items.length;
        updateActiveSuggestion(items);
    } else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeSuggestionIndex > -1) {
            selectSuggestion(filteredSuggestions[activeSuggestionIndex]);
        } else {
            const query = (document.getElementById('company-search')?.value || '').trim();
            if (tryRedirectToRegion(query)) return;
            
            if (filteredSuggestions && filteredSuggestions.length > 0) {
                selectSuggestion(filteredSuggestions[0]);
            } else if (isHomePage && query.length > 0) {
                // On homepage, redirect to results page for free-text search
                window.location.href = `koko-laukaa.html?q=${encodeURIComponent(query)}`;
            } else if (typeof filterCatalog === 'function') {
                filterCatalog();
            }
        }
    } else if (e.key === 'Escape') {
        suggestionsList.style.display = 'none';
    }
}

function updateActiveSuggestion(items) {
    items.forEach((item, index) => {
        item.classList.toggle('selected', index === activeSuggestionIndex);
        if (index === activeSuggestionIndex) {
            item.scrollIntoView({ block: 'nearest' });
        }
    });
}

function selectSuggestion(item) {
    const searchInput = document.getElementById('company-search');
    const suggestionsList = document.getElementById('search-suggestions');
    if (suggestionsList) suggestionsList.style.display = 'none';

    if (item.type === 'region') {
        window.location.href = `${item.id}.html`;
    } else if (item.type === 'category') {
        // Pakotetaan kategoriat koko Laukaa näkymään (region=all)
        window.location.href = `kategoria.html?cat=${encodeURIComponent(item.name)}&region=all`;
    } else if (item.type === 'tag') {
        // Tags stay within region context
        let region = item.region || localStorage.getItem('selectedRegion');
        if (isHomePage && !item.region) {
            window.location.href = `koko-laukaa.html?tag=${encodeURIComponent(item.name.toLowerCase())}`;
        } else {
            region = region || 'laukaa';
            window.location.href = `${region}.html?tag=${encodeURIComponent(item.name.toLowerCase())}`;
        }
    } else if (item.type === 'business') {
        if (searchInput) searchInput.value = item.company.nimi;
        const region = localStorage.getItem('selectedRegion');
        const regionParam = (region && region !== 'all') ? `&region=${region}` : '';
        const isPaid = item.company.tyyppi === 'maksu' || item.company.tyyppi === 'paid';
        
        const isInDist = window.location.pathname.includes('/dist/') || 
                         window.location.hostname === 'laukaainfo.fi' || 
                         window.location.hostname.includes('github.io');
        const distPrefix = isInDist ? '' : 'dist/';
        
        const cardUrl = isPaid 
            ? `${distPrefix}yritys/${slugify(item.company.nimi)}.html` 
            : `yrityskortti.html?id=${slugify(item.company.nimi)}${regionParam}`;
            
        window.location.href = cardUrl;
    } else if (item.type === 'kohde') {
        window.location.href = `kohdekortti.html?id=${encodeURIComponent(item.entity.id)}`;
    } else if (item.type === 'rss') {
        window.open(item.link, '_blank');
    }
}

function tryRedirectToRegion(query) {
    if (!query || query.length < 3) return false;
    const villages = ['lievestuore', 'laukaa', 'vihtavuori', 'leppavesi', 'vehnia'];
    const parts = query.toLowerCase().split(' ').map(p => p.trim());

    const foundVillage = villages.find(v => parts.includes(v));
    if (foundVillage) {
        // Redir to area page (HTML format)
        const remainingQuery = parts.filter(p => p !== foundVillage).join('-').trim();
        let targetUrl = `/${foundVillage}.html`;
        if (remainingQuery) {
            targetUrl += `?tag=${encodeURIComponent(remainingQuery)}`;
        }
        window.location.href = targetUrl;
        return true;
    }
    return false;
}

function renderCatalog(companies) {
    const list = document.getElementById('catalog-list');
    if (!list) return; // Katalogi ei ole näkyvissä tällä sivulla

    list.innerHTML = '';
    const searchTerm = document.getElementById('company-search')?.value.trim();

    if (companies.length === 0) {
        if (isHomePage && (!searchTerm || searchTerm.length === 0)) {
            // Keep it empty so CSS :empty hides it
            return;
        }
        list.innerHTML = '<p style="padding: 1rem; opacity: 0.6;">Ei löytynyt osumia.</p>';
        return;
    }
    companies.forEach(itemData => {
        const item = document.createElement('div');
        item.className = 'catalog-item';

        if (itemData.isRegion) {
            item.classList.add('region-result');
            item.innerHTML = `
                <span class="news-badge region" style="background: var(--primary-blue); color: white;">Alue</span>
                <h4>${itemData.name}</h4>
                <div style="font-size: 0.85rem; margin-top: 5px;">Siirry alueen sivulle ↗</div>
            `;
            item.onclick = () => {
                window.location.href = `${itemData.id}.html`;
            };
        } else if (itemData.isRss) {
            // RSS Item Rendering
            item.classList.add('rss-result');
            if (itemData.isNearest) item.classList.add('is-nearest');
            
            const nearestBadge = itemData.isNearest ? '<span class="nearest-badge">⭐ Lähin tapahtuma</span>' : '';
            const distHtml = itemData.distanceText ? `<span class="dist-badge">🚗 ${itemData.distanceText}</span>` : '';
            const routeLink = (itemData.lat && itemData.lon) ? `<div style="font-size: 0.8rem; margin-top: 5px; color: #28a745;">📍 Katso reitti tapahtumapaikalle</div>` : '';

            item.innerHTML = `
                <div class="catalog-item-header">
                    <span class="news-badge ${itemData.typeClass}">${itemData.type}</span>
                    ${distHtml}
                </div>
                ${nearestBadge}
                <h4>${itemData.title}</h4>
                <div style="font-size: 0.8rem; opacity: 0.7; margin-top: 5px;">📅 ${itemData.dateStr}</div>
                ${routeLink}
            `;
            item.onclick = () => {
                window.open(itemData.link, '_blank');
            };
        } else {
            // Business Item Rendering
            const company = itemData;
            const hasSpotlight = document.getElementById('company-spotlight');

            if (currentCompany && currentCompany.id === company.id) item.classList.add('active');

            // Find matching tags / palvelutapa for display in the catalog
            let displayedCat = company.kategoria;
            let serviceIcons = '';
            
            const tags = (company.tags || '').split(',').map(t => t.trim().toLowerCase());
            const pvtapa = (company.palvelutapa || '').split(',').map(t => t.trim().toLowerCase());
            const combinedTags = [...new Set([...tags, ...pvtapa])];

            if (combinedTags.length > 0) {
                // Add icons based on tags / palvelutapa
                if (combinedTags.includes('toimipiste')) serviceIcons += '<span class="service-icon" title="Toimipiste">🏢</span>';
                if (combinedTags.includes('kotikaynti') || combinedTags.includes('kotikäynti')) serviceIcons += '<span class="service-icon" title="Kotikäynti">🏠</span>';
                if (combinedTags.includes('etapalvelu') || combinedTags.includes('etäpalvelu')) serviceIcons += '<span class="service-icon" title="Etäpalvelu">💻</span>';
                if (combinedTags.includes('toimitus')) serviceIcons += '<span class="service-icon" title="Toimitus">🚚</span>';
                
                const lowerSearch = searchTerm ? searchTerm.toLowerCase() : '';
                if (lowerSearch.length > 1) {
                    const matchedTags = combinedTags.filter(t => t.includes(lowerSearch) && t !== '');
                    if (matchedTags.length > 0) {
                        displayedCat += ` - ${matchedTags.join(', ')}`;
                    }
                }
            }

            const distHtml = company.distanceText ? `<span class="dist-badge">🚗 ${company.distanceText}</span>` : '';
            item.innerHTML = `
                <div class="catalog-item-header">
                    <h4>${company.nimi} <span style="margin-left:5px; font-weight:normal;">${serviceIcons}</span></h4>
                    ${distHtml}
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <span class="cat-tag">${displayedCat}</span>
                    ${company.service_mode === 'SERVICE_AREA' ? '<span class="service-area-badge" style="background: #e65100; color: #ffffff; padding: 1px 6px; border-radius: 10px; font-size: 0.65rem; border: 1px solid #bf4500; font-weight: bold; display: inline-block;">🟠 PALVELEE ALUEELLA</span>' : ''}
                </div>
            `;

            item.onclick = () => {
                if (hasSpotlight) {
                    document.querySelectorAll('.catalog-item').forEach(el => el.classList.remove('active'));
                    item.classList.add('active');
                    updateSpotlight(company);
                } else {
                    // No spotlight (likely homepage), go to details page
                    const region = localStorage.getItem('selectedRegion');
                    const regionParam = (region && region !== 'all') ? `&region=${region}` : '';
                    const isPaid = company.tyyppi === 'maksu' || company.tyyppi === 'paid';
                    
                    const isInDist = window.location.pathname.includes('/dist/') || 
                                     window.location.hostname === 'laukaainfo.fi' || 
                                     window.location.hostname.includes('github.io');
                    const distPrefix = isInDist ? '' : 'dist/';
                    
                    const cardUrl = `yrityskortti.html?id=${slugify(company.nimi)}${regionParam}`;
                        
                    window.location.href = cardUrl;
                }
            };
        }
        list.appendChild(item);
    });
}

/**
 * Spotlight ja Slider
 */
async function updateSpotlight(company) {
    if (!company) return;
    console.log('Päivitetään spotlight:', company.nimi, 'Mediaa:', company.media ? company.media.length : 0);
    currentCompany = company;
    currentMediaIndex = 0;

    const nameEl = document.getElementById('spotlight-name');
    const taglineEl = document.getElementById('spotlight-tagline');
    const descEl = document.getElementById('spotlight-desc');
    const detailsEl = document.getElementById('spotlight-details');

    // Alustava renderöinti niillä tiedoilla mitä meillä on
    if (nameEl) nameEl.textContent = company.nimi;
    if (taglineEl) taglineEl.textContent = company.mainoslause;
    if (descEl) descEl.textContent = company.esittely || company.mainoslause;
    
    renderSpotlightDetails(company, detailsEl);

    // Jos data on vajaata (Slim), haetaan täydet tiedot taustalla
    const isSlim = !company.puhelin && !company.email && (!company.media || company.media.length <= 1);
    if (isSlim && company.id && company.id !== 'welcome') {
        try {
            const dataSourceUrl = 'https://gotolocal.net/api/companies';
            let fullData = null;
            const fullCached = sessionStorage.getItem('laukaainfo_full_' + company.id);
            
            if (fullCached) {
                fullData = JSON.parse(fullCached);
            } else {
                try {
                    const response = await fetch(`${dataSourceUrl}?id=${encodeURIComponent(company.id)}&t=${Date.now()}`);
                    if (!response.ok) throw new Error('HTTP Error ' + response.status);
                    const data = await response.json();
                    if (data.results && data.results[0]) {
                        fullData = data.results[0];
                    }
                } catch(e) {
                    console.warn('Lisätietojen haku APIsta epäonnistui (429), ladataan varadata.', e);
                    const isSubdir = window.location.pathname.includes('/yritys/');
                    const prefix = isSubdir ? '../' : './';
                    const localRes = await fetch(prefix + 'companies_data.json');
                    const localJson = await localRes.json();
                    const allLocal = Array.isArray(localJson) ? localJson : (localJson.results || []);
                    fullData = allLocal.find(c => c.id === company.id);
                }
                
                if (fullData) {
                    sessionStorage.setItem('laukaainfo_full_' + company.id, JSON.stringify(fullData));
                }
            }
            
            if (fullData) {
                // Normalisoidaan URL:t (kuten init-vaiheessa)
                const baseUrl = dataSourceUrl.substring(0, dataSourceUrl.lastIndexOf('/') + 1);
                if (fullData.media) {
                    fullData.media.forEach(item => {
                        if (item.url && !item.url.startsWith('http') && !item.url.startsWith('//')) {
                            item.url = baseUrl + item.url;
                        }
                    });
                }
                
                // Päivitetään yrityksen objekti
                Object.assign(company, fullData);
                
                // Päivitetään UI uudelleen
                if (descEl) descEl.textContent = company.esittely || company.mainoslause;
                renderSpotlightDetails(company, detailsEl);
                
                // Päivitetään myös toiminnot (esim. nettisivunappi saattaa ilmestyä)
                const actionsEl = document.getElementById('spotlight-actions');
                if (actionsEl) renderSpotlightActions(company, actionsEl);
            }
        } catch (e) {
            console.error("Virhe Spotlight-lisätietojen latauksessa:", e);
        }
    } else {
        const actionsEl = document.getElementById('spotlight-actions');
        if (actionsEl) renderSpotlightActions(company, actionsEl);
    }

    // Aina lopuksi piirretään media ja Slider
    renderMedia(0);
    renderSliderNav();
    preloadCompanyMedia(company);
}

function renderSpotlightDetails(company, detailsEl) {
    if (!detailsEl) return;
    
    let waysMarkup = '';
    const ways = (company.palvelutapa || '').split(',').map(t => t.trim().toLowerCase());
    const combinedWays = [...new Set([...(company.tags || '').split(',').map(t => t.trim().toLowerCase()), ...ways])];
    
    let waysIcons = '';
    let waysLabels = [];
    if (combinedWays.includes('toimipiste')) { waysIcons += '🏢 '; waysLabels.push('Toimipiste'); }
    if (combinedWays.includes('kotikaynti') || combinedWays.includes('kotikäynti')) { waysIcons += '🏠 '; waysLabels.push('Kotikäynti'); }
    if (combinedWays.includes('etapalvelu') || combinedWays.includes('etäpalvelu')) { waysIcons += '💻 '; waysLabels.push('Etäpalvelu'); }
    if (combinedWays.includes('toimitus')) { waysIcons += '🚚 '; waysLabels.push('Toimitus'); }

    if (waysIcons) {
        waysMarkup = `<div style="margin-top:8px; padding-top:8px; border-top:1px solid rgba(0,0,0,0.05); font-weight:500;">
            <span title="${waysLabels.join(', ')}">${waysIcons}</span> 
            <span style="font-size:0.9em; opacity:0.8;">${waysLabels.join(', ')}</span>
        </div>`;
    }

    // Expired companies: show only address, suppress contact details
    if (company.is_expired) {
        detailsEl.innerHTML = `
            <div>📍 ${company.osoite || 'Laukaa'}</div>
            <div style="color:#94a3b8; font-size:0.85em; font-style:italic; margin-top:6px;">⚠️ Tiedot voivat olla vanhentuneita</div>
        `;
        return;
    }

    detailsEl.innerHTML = `
        <div>📍 ${company.osoite || 'Laukaa'}</div>
        <div>📞 ${company.puhelin || '-'}</div>
        <div>📧 ${company.email || '-'}</div>
        ${waysMarkup}
    `;
}

function renderSpotlightActions(company, actionsEl) {
    if (!actionsEl) return;

    // Expired companies: suppress all action buttons (no phone, website, social)
    if (company.is_expired) {
        actionsEl.innerHTML = `
            <a href="lisaa-yritys.html" class="btn-primary" style="background: #e2e8f0; color: #475569; font-size: 0.85rem; text-align:center;">
                🔄 Uudista yritystiedot
            </a>`;
        return;
    }
    
    let actionButtons = '';
    
    if (company.nettisivu) {
        const sanitizedUrl = cleanUrl(company.nettisivu, true);
        if (sanitizedUrl) {
            actionButtons += `<a href="${sanitizedUrl}" target="_blank" class="btn-primary">🌐 Kotisivut</a>`;
        }
    }
    
    if (company.karttalinkki) {
        // Fix: Use company properties correctly
        const lat = company.lat;
        const lon = company.lon || company.lng;
        const mapsUrl = company.karttalinkki && company.karttalinkki !== '-' 
            ? company.karttalinkki 
            : (lat && lon ? `https://www.google.com/maps?q=${lat},${lon}` : null);

        if (mapsUrl) {
            actionButtons += `<a href="${mapsUrl}" target="_blank" class="btn-primary" style="background: #28a745;">📍 Kartta</a>`;
        }
    }
    
    actionsEl.innerHTML = actionButtons || '<p style="color:#666; font-style:italic;">Ei lisätietoja saatavilla.</p>';
}

/**
 * Esiladataan yrityksen kaikki kuvat taustalla
 */
function preloadCompanyMedia(company) {
    if (!company.media || company.media.length <= 1) return;

    console.log('Aloitetaan median esilataus yritykselle:', company.nimi);

    // Käydään läpi kaikki media paitsi ensimmäinen (joka ladataan heti)
    company.media.forEach((item, index) => {
        if (index === 0) return;

        if (item.type === 'image') {
            const img = new Image();
            img.src = item.url;
            img.onload = () => console.log('Esiladattu kuva:', item.url);
            img.onerror = () => console.warn('Esilataus epäonnistui:', item.url);
        }
    });
}

function renderMedia(index) {
    const container = document.getElementById('spotlight-media');
    if (!container) return; // Guard for missing element

    let mediaList = currentCompany.media || [];
    console.log('Piirretään media indeksiin:', index, 'Medialistasta:', mediaList);

    let isFallback = false;
    if (mediaList.length === 0) {
        mediaList = [{ type: 'image', url: 'icons/icon-512.png' }];
        isFallback = true;
    }

    const item = mediaList[index];
    if (item.type === 'video') {
        container.innerHTML = `<iframe src="${item.url}" allowfullscreen></iframe>`;
    } else {
        // Show loading state
        container.innerHTML = '<div class="placeholder-media">Ladataan kuvaa...</div>';

        const img = new Image();
        console.log('Ladataan kuvaa osoitteesta:', item.url);

        // Lisätään JS-tason aikakatkaisu (45 sekuntia)
        const loadTimeout = setTimeout(() => {
            if (!img.complete || img.naturalWidth === 0) {
                console.warn('Kuvan lataus aikakatkaistiin (45s):', item.url);
                img.src = ""; // Pysäytetään lataus
                container.innerHTML = `<div class="placeholder-media">Kuvan lataus kestää liian kauan tiedoston koosta tai palvelimesta johtuen<br><small style="font-size:0.75em; opacity: 0.7;">Varmista tieoston oikeudet Drivessa.</small></div>`;
            }
        }, 45000);

        // Tapahtumankuuntelijat AINA ennen src-asetusta
        img.onload = () => {
            clearTimeout(loadTimeout);
            console.log('Kuva ladattu onnistuneesti:', item.url, 'Koko:', img.width, 'x', img.height);
            container.innerHTML = '';
            container.appendChild(img);
        };

        img.onerror = () => {
            clearTimeout(loadTimeout);
            console.error('Kuvan lataus epäonnistui:', item.url);
            console.warn('Varmista, että PHP-välityspalvelin (get_image.php) toimii ja Drive-tiedosto on julkinen.');
            container.innerHTML = `<div class="placeholder-media">Kuvaa ei voitu ladata<br><small style="font-size:0.7em">${item.url}</small></div>`;
        };

        // Asetetaan tyylit ja lopuksi lataus käyntiin
        img.alt = currentCompany.nimi;

        if (currentCompany.id === 'welcome' || isFallback) {
            img.style.objectFit = 'contain';
            img.style.backgroundColor = 'white';
            img.style.padding = '20px';
            img.style.width = '100%';
            img.style.height = '100%';
        }

        img.src = item.url;
    }
}

function renderSliderNav() {
    const nav = document.getElementById('slider-nav');
    if (!nav) return; // Guard for missing element

    const mediaList = currentCompany.media || [];
    nav.innerHTML = '';

    if (mediaList.length <= 1) return;

    mediaList.forEach((_, index) => {
        const dot = document.createElement('div');
        dot.className = `slider-dot ${index === currentMediaIndex ? 'active' : ''}`;
        dot.onclick = () => {
            currentMediaIndex = index;
            renderMedia(index);
            updateSliderDots();
        };
        nav.appendChild(dot);
    });
}

function updateSliderDots() {
    document.querySelectorAll('.slider-dot').forEach((dot, index) => {
        dot.classList.toggle('active', index === currentMediaIndex);
    });
}

// PWA Install Logic
let deferredPrompt;
const installBtn = document.getElementById('pwa-install-btn');

window.addEventListener('beforeinstallprompt', (e) => {
    // Estetään oletusikkuna, jotta voimme näyttää oman nappimme
    e.preventDefault();
    deferredPrompt = e;
    // Näytetään asennusnappi
    if (installBtn) {
        installBtn.style.display = 'inline-block';
    }
});

if (installBtn) {
    installBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            console.log(`Käyttäjä valitsi: ${outcome}`);
            deferredPrompt = null;
            installBtn.style.display = 'none';
        }
    });
}

function getHaversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // km
    const dLat = deg2rad(lat2 - lat1);
    const dLon = deg2rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function deg2rad(deg) {
    return deg * (Math.PI / 180);
}

/**
 * PWA Service Worker Registration & Update Management
 */
function initPWAUpdates() {
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            // Check if we are in a subdirectory (like /logica/ or /yritys/)
            const isSubDir = window.location.pathname.includes('/logica/') || window.location.pathname.includes('/yritys/');
            const swPath = isSubDir ? '../sw.js' : 'sw.js';

            navigator.serviceWorker.register(swPath).then(reg => {
                console.log('Service Worker rekisteröity');

                // Tarkista päivitykset
                reg.addEventListener('updatefound', () => {
                    const newWorker = reg.installing;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            showUpdateBanner();
                        }
                    });
                });
            }).catch(err => console.error('Service Worker virhe:', err));
        });

        // Kuuntele ohjaimen vaihtumista (uusi SW ottaa vallan)
        let refreshing = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!refreshing) {
                window.location.reload();
                refreshing = true;
            }
        });
    }
}

function showUpdateBanner() {
    // Luodaan banneri jos sitä ei vielä ole
    if (document.getElementById('sw-update-banner')) return;

    const banner = document.createElement('div');
    banner.id = 'sw-update-banner';
    banner.className = 'sw-update-banner';
    banner.innerHTML = `
        <span>Uusi versio saatavilla!</span>
        <button class="btn-refresh" onclick="prepareUpdate()">Päivitä nyt</button>
    `;
    document.body.appendChild(banner);

    // Aktivoidaan animaatio viiveellä
    setTimeout(() => banner.classList.add('active'), 100);
}

window.prepareUpdate = function() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistration().then(reg => {
            if (reg && reg.waiting) {
                reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            } else {
                // Varatoimenpide jos waiting-tilaa ei löydy
                window.location.reload();
            }
        });
    }
};

// Alustetaan PWA-päivitykset
initPWAUpdates();

/**
 * Jakolinkki generaattorin alustus
 */
function initShareGenerator(companies) {
    const typeSelect = document.getElementById('share-type');
    const targetInput = document.getElementById('share-target-input');
    const targetSelect = document.getElementById('share-target-select');
    const targetSubSelect = document.getElementById('share-target-subselect');
    const targetLabel = document.getElementById('share-target-label');
    const resultUrl = document.getElementById('share-result-url');
    const copyBtn = document.getElementById('copy-share-btn');
    const qrBtn = document.getElementById('show-qr-btn');
    const qrContainer = document.getElementById('qrcode-container');
    const datalist = document.getElementById('generator-business-list');
    const refInput = document.getElementById('share-ref-input');

    if (!typeSelect || !targetInput) return;

    let feedAdvertisers = [];
    async function fetchFeedAdvertisers() {
        try {
            const res = await fetch('https://docs.google.com/spreadsheets/d/e/2PACX-1vSV1-67oQMZmF0talwT6HXNg01NP0YA5XCNpKJsrTQ2RHQNQhEL6dySYicrfM1pnIU6Z41UqpzQdtdz/pub?output=csv');
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const csvText = await res.text();
            const lines = csvText.split(/\r?\n/);
            const list = [];
            for (let i = 1; i < lines.length; i++) {
                const line = lines[i].trim();
                if (!line) continue;
                const parts = line.split(',');
                if (parts.length >= 2) {
                    const id = parts[0].trim();
                    const name = parts[1].trim();
                    if (id && name) {
                        list.push({ id, name });
                    }
                }
            }
            if (!list.some(a => a.id === '99')) {
                list.unshift({ id: '99', name: 'LaukaaInfo' });
            }
            feedAdvertisers = list;
        } catch (err) {
            console.warn('Error loading feed advertisers, using fallback:', err);
            feedAdvertisers = [
                { id: '99', name: 'LaukaaInfo' },
                { id: '2', name: 'Mediazoo' },
                { id: '3', name: 'TyyniHoivaSuomi' },
                { id: '313', name: 'Kädenjälki ry' }
            ];
        }
        if (typeSelect.value === 'feed' && targetSubSelect) {
            targetSubSelect.innerHTML = '<option value="all">Kaikki ilmoittajat (Kaikki)</option>' +
                feedAdvertisers.map(a => '<option value="' + a.id + '">' + a.name + '</option>').join('');
            updateUrl();
        }
    }
    fetchFeedAdvertisers();

    datalist.innerHTML = '';
    companies.forEach(c => {
        if (c.nimi) {
            const option = document.createElement('option');
            option.value = c.nimi;
            datalist.appendChild(option);
        }
    });

    const regions = [
        { id: 'laukaa', name: 'Laukaa kk' },
        { id: 'leppavesi', name: 'Leppavesi' },
        { id: 'lievestuore', name: 'Lievestuore' },
        { id: 'vehnia', name: 'Vehnia' },
        { id: 'vihtavuori', name: 'Vihtavuori' }
    ];

    const feedTypes = [
        { id: 'all', name: 'Kaikki' },
        { id: 'event', name: 'Tapahtumat' },
        { id: 'notice', name: 'Ilmoitukset' },
        { id: 'offer', name: 'Tarjoukset' },
        { id: 'community', name: 'Yritykset ja Yhteisot' },
        { id: 'story', name: 'Tarinat' },
        { id: 'video', name: 'Videot' }
    ];

    const categories = [...new Set(companies.map(c => c.kategoria))].filter(Boolean).sort();

    function updateUrl() {
        const type = typeSelect.value;
        const textVal = targetInput.value.trim();
        const selVal = targetSelect.value;
        const subSelVal = targetSubSelect ? targetSubSelect.value : '';
        const refVal = refInput ? slugify(refInput.value.trim().substring(0, 60)) : '';
        const baseUrl = window.location.origin + window.location.pathname.replace('/index.html', '/');
        let generated = baseUrl;
        qrContainer.style.display = 'none';
        if (type === 'yritys') {
            const found = companies.find(c => c.nimi.toLowerCase() === textVal.toLowerCase());
            if (found) {
                generated = baseUrl + 'yrityskortti.html?id=' + slugify(found.nimi);
            } else if (textVal) {
                generated = baseUrl + '?haku=' + encodeURIComponent(textVal);
            }
        } else if (type === 'haku') {
            if (textVal) { generated = baseUrl + '?q=' + encodeURIComponent(textVal); }
        } else if (type === 'kategoria') {
            generated = baseUrl + 'kategoria.html?cat=' + encodeURIComponent(selVal) + '&region=all';
        } else if (type === 'taajama') {
            generated = baseUrl + selVal + '.html';
            if (subSelVal && subSelVal !== 'all') { generated += '?cat=' + encodeURIComponent(subSelVal); }
        } else if (type === 'feed') {
            let params = [];
            if (selVal && selVal !== 'all') {
                const filterMap = { event:'tapahtumat', notice:'ilmoitukset', offer:'tarjoukset', community:'yritykset', story:'tarinat', video:'videot' };
                params.push('filter=' + (filterMap[selVal] || selVal));
            }
            if (subSelVal && subSelVal !== 'all') {
                params.push('rowid=' + encodeURIComponent(subSelVal));
            }
            params.push('feed=open');
            generated = baseUrl + '?' + params.join('&');
        } else if (type === 'section-search') {
            generated = baseUrl + '#search-section';
        } else if (type === 'section-services') {
            const cardVal = targetSelect ? targetSelect.value : 'all';
            if (cardVal && cardVal !== 'all') {
                generated = baseUrl + '#card-' + cardVal;
            } else {
                generated = baseUrl + '#palveluverkosto';
            }
        } else if (type === 'section-experiences') {
            generated = baseUrl + '#experiences-section';
        }
        // Lisää tunniste (&ref=) jos käyttäjä on kirjoittanut sen
        if (refVal) {
            generated += (generated.includes('?') ? '&' : '?') + 'ref=' + refVal;
        }
        resultUrl.value = generated;
    }

    typeSelect.addEventListener('change', () => {
        const type = typeSelect.value;
        targetInput.style.display = 'none';
        targetSelect.style.display = 'none';
        if (targetSubSelect) targetSubSelect.style.display = 'none';
        targetInput.disabled = false;
        if (type === 'yritys') {
            targetLabel.textContent = 'Yrityksen nimi';
            targetInput.style.display = 'block';
            targetInput.placeholder = 'Kirjoita nimi ja valitse listasta...';
            targetInput.value = '';
            targetInput.setAttribute('list', 'generator-business-list');
        } else if (type === 'haku') {
            targetLabel.textContent = 'Hakusana';
            targetInput.style.display = 'block';
            targetInput.placeholder = 'esim. tapahtuma tai pizza';
            targetInput.value = '';
            targetInput.removeAttribute('list');
        } else if (type === 'kategoria') {
            targetLabel.textContent = 'Valitse kategoria';
            targetSelect.style.display = 'block';
            targetSelect.innerHTML = categories.map(c => '<option value="' + c + '">' + c + '</option>').join('');
        } else if (type === 'taajama') {
            targetLabel.textContent = 'Valitse taajama ja lisasuodatus';
            targetSelect.style.display = 'block';
            targetSelect.innerHTML = regions.map(r => '<option value="' + r.id + '">' + r.name + '</option>').join('');
            if (targetSubSelect) {
                targetSubSelect.style.display = 'block';
                targetSubSelect.innerHTML = '<option value="all">Kaikki toimialat</option>' +
                    categories.map(c => '<option value="' + c + '">' + c + '</option>').join('');
            }
        } else if (type === 'feed') {
            targetLabel.textContent = 'Valitse julkaisutyyppi ja ilmoittaja';
            targetSelect.style.display = 'block';
            targetSelect.innerHTML = feedTypes.map(ft => '<option value="' + ft.id + '">' + ft.name + '</option>').join('');
            if (targetSubSelect) {
                targetSubSelect.style.display = 'block';
                targetSubSelect.innerHTML = '<option value="all">Kaikki ilmoittajat (Kaikki)</option>' +
                    feedAdvertisers.map(a => '<option value="' + a.id + '">' + a.name + '</option>').join('');
            }
        } else if (type === 'section-services') {
            targetLabel.textContent = 'Valitse palveluverkoston kohde';
            targetSelect.style.display = 'block';
            targetSelect.innerHTML = [
                { id: 'all', name: 'Koko palveluverkosto' },
                { id: 'haat', name: 'Häät' },
                { id: 'yritysjuhlat', name: 'Yritysjuhlat' },
                { id: 'yritystilaisuudet', name: 'Yritystilaisuudet' },
                { id: 'syntymapaivat', name: 'Syntymäpäivät' },
                { id: 'muutto', name: 'Muutto' },
                { id: 'remontti', name: 'Remontti & Talon huolto' },
                { id: 'mokkipalvelut', name: 'Mökkipalvelut' },
                { id: 'hautajaiset', name: 'Hautajaiset' },
                { id: 'yrityksen-perustaminen', name: 'Yrityksen perustaminen' },
                { id: 'yrityksen-kehittaminen', name: 'Yrityksen kehittäminen' },
                { id: 'vakituinen-palvelukumppani', name: 'Palvelukumppani' },
                { id: 'kiinteistopalvelut', name: 'Taloyhtiö & Kiinteistöpalvelut' },
                { id: 'paivystavat-palvelut', name: 'Päivystävät palvelut' },
                { id: 'terveys-ja-hyvinvointi', name: 'Terveys ja hyvinvointi' },
                { id: 'liikunta-ja-vapaaaika', name: 'Liikunta ja vapaa-aika' },
                { id: 'elaimet', name: 'Eläimet ja lemmikit' },
                { id: 'lapset-ja-perhe', name: 'Lapset ja perhe' },
                { id: 'autohuollot', name: 'Autohuollot' }
            ].map(s => '<option value="' + s.id + '">' + s.name + '</option>').join('');
        } else if (type.startsWith('section-')) {
            targetLabel.textContent = 'Linkki koko etusivun lohkoon';
            targetInput.style.display = 'block';
            targetInput.value = 'Koko etusivu';
            targetInput.disabled = true;
        }
        updateUrl();
    });

    targetInput.addEventListener('input', updateUrl);
    targetSelect.addEventListener('change', updateUrl);
    if (targetSubSelect) targetSubSelect.addEventListener('change', updateUrl);
    if (refInput) refInput.addEventListener('input', updateUrl);

    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(resultUrl.value).then(() => {
            const origText = copyBtn.textContent;
            copyBtn.textContent = 'Kopioitu!';
            copyBtn.style.background = '#28a745';
            setTimeout(() => { copyBtn.textContent = origText; copyBtn.style.background = ''; }, 2000);
        });
    });

    qrBtn.addEventListener('click', () => {
        qrContainer.innerHTML = '';
        qrContainer.style.display = 'flex';
        qrContainer.style.alignItems = 'flex-start';
        qrContainer.style.gap = '8px';
        if (typeof QRCode !== 'undefined') {
            const qrWrapper = document.createElement('div');
            qrWrapper.style.position = 'relative';
            qrContainer.appendChild(qrWrapper);

            new QRCode(qrWrapper, { text: resultUrl.value, width: 200, height: 200, colorDark: "#003366", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.H });

            // Lisää kopioi-nappi QR:n jälkeen pienellä viiveellä (canvas renderöityy async)
            setTimeout(() => {
                const canvas = qrWrapper.querySelector('canvas');
                if (!canvas) return;

                const copyQrBtn = document.createElement('button');
                copyQrBtn.className = 'qr-copy-btn';
                copyQrBtn.title = 'Kopioi QR-koodi leikepöydälle';
                copyQrBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
                qrContainer.appendChild(copyQrBtn);

                copyQrBtn.addEventListener('click', () => {
                    canvas.toBlob(blob => {
                        if (!blob) return;
                        try {
                            const item = new ClipboardItem({ 'image/png': blob });
                            navigator.clipboard.write([item]).then(() => {
                                copyQrBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#28a745" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
                                setTimeout(() => {
                                    copyQrBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
                                }, 2000);
                            }).catch(() => {
                                copyQrBtn.title = 'Kopiointi ei onnistunut (selain ei tue)';
                            });
                        } catch(e) {
                            copyQrBtn.title = 'Kopiointia ei tueta tässä selaimessa';
                        }
                    }, 'image/png');
                });
            }, 100);

            qrContainer.title = "";
        } else {
            qrContainer.innerHTML = 'QR-koodi ei saatavilla.';
        }
    });

    typeSelect.dispatchEvent(new Event('change'));
}

// --- Map Interaction & Sidebar Helpers ---

function getHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0;
    }
    return hash;
}

function updateMapSidebar(companies) {
    const onMapList  = document.getElementById('service-areas-on-map-list');
    const offMapList = document.getElementById('service-areas-off-map-list');
    const toggleBtn  = document.getElementById('service-sidebar-toggle');
    const badge      = document.getElementById('service-count-badge');

    if (!onMapList || !offMapList || !map) return;

    // Jos funktiota kutsutaan kartan moveend-tapahtumalla, companies on Event-objekti
    if (!Array.isArray(companies)) {
        companies = window.currentMapCompanies || allCompanies;
    }

    // Järjestetään etäisyyden mukaan jos sijaintikoordinaatit löytyvät
    const regionCoords = JSON.parse(localStorage.getItem('regionCoords'));
    if (regionCoords && regionCoords.lat && regionCoords.lon) {
        companies = [...companies].sort((a, b) => {
            const distA = getHaversineDistance(regionCoords.lat, regionCoords.lon, parseFloat(a.lat), parseFloat(a.lon || a.lng));
            const distB = getHaversineDistance(regionCoords.lat, regionCoords.lon, parseFloat(b.lat), parseFloat(b.lon || b.lng));
            return distA - distB;
        });
    }

    onMapList.innerHTML  = '';
    offMapList.innerHTML = '';

    const bounds = map.getBounds();
    let onMapCount  = 0;
    let offMapCount = 0;

    // SVG Icons
    const eyeOpenSvg   = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
    const eyeClosedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
    const locateSvg    = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"></polygon></svg>`;

    companies.forEach(company => {
        const lat = parseFloat(company.lat);
        const lon = parseFloat(company.lon || company.lng);
        if (isNaN(lat) || isNaN(lon)) return;

        // Sisällytetään sidebar-listaan jos:
        // 1. On palvelualueyritys (service_radius tai SERVICE_AREA)
        // 2. On haku päällä ja yritys on ruudun ulkopuolella (off-map)
        const hasRadius = (company.service_radius && company.service_radius.trim() !== '')
                       || company.service_mode === 'SERVICE_AREA'
                       || company.service_mode === 'onsite';
        
        const isOnMap = bounds.contains([lat, lon]);
        
        // Jos ei ole palvelualueyritys ja haku ei ole päällä, sitä ei näytetä sivupalkissa ollenkaan
        if (!hasRadius && !isSearchActive()) return;

        const slug = slugify(company.nimi);
        const colorIdx  = Math.abs(getHash(company.nimi)) % serviceCirclePalette.length;
        const circleColor = serviceCirclePalette[colorIdx];
        const isVisible = visibleCircles[slug] !== false;

        const li = document.createElement('li');
        li.className = 'sidebar-item';
        li.innerHTML = `
            <div class="sidebar-item-info" onclick="locateOnMap(${lat}, ${lon}, '${slug}')">
                <span class="sidebar-item-name" style="border-left: 4px solid ${circleColor}; padding-left: 8px;">${company.nimi}</span>
                <span class="sidebar-item-cat">${company.kategoria}</span>
            </div>
            <div class="sidebar-actions">
                <button class="action-btn toggle-btn ${isVisible ? 'active-circle' : 'inactive-circle'}"
                        onclick="toggleServiceCircle('${slug}', this)" title="Näytä/piilota palvelualue">
                    ${isVisible ? eyeOpenSvg : eyeClosedSvg}
                </button>
                ${!isOnMap ? `<button class="action-btn locate-btn" onclick="locateOnMap(${lat}, ${lon}, '${slug}')" title="Siirry kartalla">${locateSvg}</button>` : ''}
            </div>
        `;

        if (isOnMap) {
            onMapList.appendChild(li);
            onMapCount++;
        } else {
            offMapList.appendChild(li);
            offMapCount++;
        }
    });

    if (onMapCount  === 0) onMapList.innerHTML  = '<li class="empty-msg">Ei kohteita näkymässä</li>';
    if (offMapCount === 0) offMapList.innerHTML = '<li class="empty-msg">Kaikki näkyvissä</li>';

    // Päivitä toggle-painike
    const totalServices = onMapCount + offMapCount;
    if (toggleBtn) {
        console.log('[Sidebar] Päivitetään toggle-painike. Kohteita:', totalServices);
        toggleBtn.style.display = totalServices > 0 ? 'flex' : 'none';
        if (badge) badge.innerText = totalServices;

        // "Aktivoidaan" sivupalkki jos on uusia off-map tuloksia haun aikana
        if (offMapCount > 0 && !sidebarIsOpen() && isSearchActive()) {
            toggleBtn.classList.add('pulse-highlight');
            // Vaihtoehtoisesti voidaan avata se suoraan, jos halutaan vahvempi efekti:
            // toggleServiceSidebar();
        } else {
            toggleBtn.classList.remove('pulse-highlight');
        }
    }
}

// Apufunktiot tilan tarkistukseen
function sidebarIsOpen() {
    return document.getElementById('map-sidebar')?.classList.contains('open');
}
function isSearchActive() {
    return (document.getElementById('company-search')?.value || '').trim().length > 0;
}

/**
 * Avaa/sulkee kartan sivupalkin
 */
function toggleServiceSidebar() {
    const sidebar = document.getElementById('map-sidebar');
    console.log('[Sidebar] Toggle painettu. Sidebar löytyi:', !!sidebar);
    if (sidebar) {
        sidebar.classList.toggle('open');
    }
}



function toggleServiceCircle(slug, btnElement) {
    const circle = activeCircles[slug];
    if (!circle || !serviceAreaLayer) return;

    const eyeOpenSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
    const eyeClosedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;

    // If passed directly via the onclick 'this' we can do targeted DOM updates without rebuilding whole list
    if (serviceAreaLayer.hasLayer(circle)) {
        serviceAreaLayer.removeLayer(circle);
        visibleCircles[slug] = false;
        if (btnElement) {
            btnElement.classList.remove('active-circle');
            btnElement.classList.add('inactive-circle');
            btnElement.innerHTML = eyeClosedSvg;
            return; // Quick exit on targeted update
        }
    } else {
        circle.addTo(serviceAreaLayer);
        visibleCircles[slug] = true;
        if (btnElement) {
            btnElement.classList.remove('inactive-circle');
            btnElement.classList.add('active-circle');
            btnElement.innerHTML = eyeOpenSvg;
            return; // Quick exit on targeted update
        }
    }
    
    // Fallback logic if we just have slug
    if (typeof filterCatalog === 'function') {
        filterCatalog(false);
    } else {
        updateMapSidebar(window.currentMapCompanies || allCompanies); 
    }
}

function locateOnMap(lat, lon, companyId) {
    if (!map) return;
    map.setView([lat, lon], 14);
    
    // Etsi marker ja avaa popup
    markers.eachLayer(marker => {
        const mLat = marker.getLatLng() ? marker.getLatLng().lat : null;
        const mLon = marker.getLatLng() ? marker.getLatLng().lng : null;
        if (mLat === null) return;
        
        // Pieni toleranssi liukuluvuille
        if (Math.abs(mLat - lat) < 0.0001 && Math.abs(mLon - lon) < 0.0001) {
            marker.openPopup();
        }
    });
}

/* ==========================================================================
   LaukaaInfo V4 – Yleishaku & Näkökulmat
   ========================================================================== */

let v4ActiveThemesCache = [];

function isTechnicalOrRawCodeTag(term) {
    if (!term || typeof term !== 'string') return true;
    const t = term.trim();
    if (t.length < 2) return true;
    if (t.includes('_')) return true;
    if (/^(BIZ|OPT|EVT|INTENT|CAPABILITY|ROLE)[-_]/i.test(t)) return true;
    if (t.toLowerCase() === 'catering') return true;
    if (/^[A-Z0-9_-]{4,}$/.test(t) && !['LVI', 'IT', 'LKI', 'Y-TUNNUS', 'GPS'].includes(t)) return true;
    // Suodatetaan pois ASCII-only-slugit jotka ovat suomalaisten sanojen url-versioita
    // (esim. 'kasityot', 'kasityo', 'luonto' – merkä jos sana voisi sisältää ä/ö/å mutta ei sisällä)
    // Tunnistaminen: vain a-z-kirjaimia (ei numeroita, ei erikoismerkkejä), 5+ merkkiä,
    // ja slug näyttää suomenkieliseltä sanalta mutta ei sisällä ä/ö → todennäköisesti duplikaatti-slug
    if (/^[a-z]{5,}$/.test(t)) {
        // Poikkeukset: lyhyet yleissanat jotka ovat ok myös ilman ääkkösiä
        const allowedAscii = ['luonto', 'urheilu', 'talvi', 'kesä', 'historia', 'matkailu', 'kulttuuri', 'liikunta', 'hyvinvointi', 'yritykset', 'palvelut', 'yhteiso'];
        if (!allowedAscii.includes(t.toLowerCase())) return true;
    }
    return false;
}

function formatThemeName(t) {
    if (!t) return '';
    const rawId = (t.tag_id || t.id || '').toString();
    const rawName = (t.name || t.term || '').toString();
    
    if (rawId === 'BIZ_CATERING' || rawId.toLowerCase() === 'catering' || rawName.toLowerCase() === 'catering') {
        return 'Pitopalvelu';
    }
    if (rawName && !isTechnicalOrRawCodeTag(rawName)) {
        return rawName;
    }
    if (rawId && !isTechnicalOrRawCodeTag(rawId)) {
        return rawId;
    }
    return '';
}

async function initV4Themes() {
    const container = document.getElementById('v4-themes-list');
    if (!container) return;

    try {
        const AI_SB_URL = 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
        const AI_SB_KEY = 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
        if (typeof window.supabase !== 'undefined') {
            window.aiSb = window.aiSb || window.supabase.createClient(AI_SB_URL, AI_SB_KEY);
        }

        let themes = [];
        if (window.aiSb) {
            const { data, error } = await window.aiSb.rpc('get_active_themes_with_counts');
            if (!error && data) themes = data;
        }

        if (!themes || themes.length === 0) {
            if (window.aiSb) {
                const { data } = await window.aiSb.from('tags').select('tag_id, name');
                if (data) themes = data.map(t => ({ ...t, places_count: 1, media_count: 0, observations_count: 0 }));
            }
        }

        v4ActiveThemesCache = themes;

        const activeThemes = themes.filter(t => {
            const name = formatThemeName(t);
            return name && !isTechnicalOrRawCodeTag(name) && ((t.places_count || 0) > 0 || (t.media_count || 0) > 0);
        });

        // Deduplikointi: jos sama sana on kahdesti (yksi ääntiöillä, yksi ASCII-slug),
        // poistetaan se jolla ei ole ääntiöitä (ä/ö/å) jos toinen versio on olemassa
        const normalizeForDedup = (s) => s.toLowerCase()
            .replace(/ä/g,'a').replace(/ö/g,'o').replace(/å/g,'a')
            .replace(/[^a-z0-9]/g,'');
        const seenNorm = new Map();
        const dedupedThemes = [];
        activeThemes.forEach(t => {
            const name = formatThemeName(t);
            const norm = normalizeForDedup(name);
            if (seenNorm.has(norm)) {
                // Pidä se jolla on ääntiöitä (parempi nimi)
                const existing = seenNorm.get(norm);
                const existingName = formatThemeName(existing);
                const hasAakkos = (s) => /[äöåÄÖÅ]/.test(s);
                if (!hasAakkos(existingName) && hasAakkos(name)) {
                    // Vaihda parempaan
                    seenNorm.set(norm, t);
                    const idx = dedupedThemes.indexOf(existing);
                    if (idx !== -1) dedupedThemes.splice(idx, 1, t);
                }
                // else: pidetään nykyinen, ohitetaan uusi
            } else {
                seenNorm.set(norm, t);
                dedupedThemes.push(t);
            }
        });

        if (dedupedThemes.length === 0) {
            container.innerHTML = '<span style="color:#94a3b8;font-size:0.85rem;">Ei vielä julkisia näkökulmia.</span>';
            return;
        }

        // Satunnaista ja näytä enintään 8 pilleriä
        const shuffled = dedupedThemes.sort(() => Math.random() - 0.5).slice(0, 8);

        container.innerHTML = shuffled.map(t => {
            const name = formatThemeName(t);
            return `<a href="teema.html?tag=${encodeURIComponent(t.tag_id)}" class="btn-outline">
                ${escapeHtml(name)}
            </a>`;
        }).join('');

    } catch (e) {
        console.warn('initV4Themes epäonnistui:', e);
        if (container) container.innerHTML = '<span style="color:#94a3b8;font-size:0.85rem;">Näkökulmien lataus epäonnistui.</span>';
    }
}

async function initV4Places() {
    const container = document.getElementById('v4-places-list');
    if (!container) return;

    try {
        const AI_SB_URL = 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
        const AI_SB_KEY = 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';
        if (typeof window.supabase !== 'undefined') {
            window.aiSb = window.aiSb || window.supabase.createClient(AI_SB_URL, AI_SB_KEY);
        }

        let places = [];
        if (window.aiSb) {
            const { data } = await window.aiSb
                .from('places')
                .select('place_id, name')
                .or('status.eq.active,status.eq.ACTIVE,status.eq.PUBLISHED,status.eq.published,status.is.null')
                .limit(200);
            if (data) places = data;
        }

        if (places.length === 0) {
            // Fallback: staattiset paikat
            container.innerHTML = `
                <a href="tietoa-paikasta.html?id=vihtavuori" class="btn-outline">Vihtavuori</a>
                <a href="tietoa-paikasta.html?id=hyyppaavuori" class="btn-outline">Hyyppäävuori</a>
                <a href="tietoa-paikasta.html?id=haarla" class="btn-outline">Haarla</a>`;
            return;
        }

        // Satunnaista ja näytä 6 paikkaa
        const shuffled = places.sort(() => Math.random() - 0.5).slice(0, 6);

        container.innerHTML = shuffled.map(p => {
            const name = p.name || p.place_id;
            return `<a href="tietoa-paikasta.html?id=${encodeURIComponent(p.place_id)}" class="btn-outline">
                ${escapeHtml(name)}
            </a>`;
        }).join('');

    } catch (e) {
        console.warn('initV4Places epäonnistui:', e);
    }
}

function initV4GlobalSearch() {
    if (window.__smartSearchActive) return;
    const input = document.getElementById('v4-global-search');
    const dropdown = document.getElementById('v4-search-dropdown');
    if (!input || !dropdown) return;

    let debounceTimer = null;

    input.addEventListener('input', (e) => {
        const query = e.target.value.trim();
        clearTimeout(debounceTimer);

        if (query.length < 2) {
            dropdown.style.display = 'none';
            dropdown.innerHTML = '';
            return;
        }

        debounceTimer = setTimeout(() => {
            performV4Search(query, dropdown);
        }, 200);
    });

    document.addEventListener('click', (e) => {
        if (!input.contains(e.target) && !dropdown.contains(e.target)) {
            dropdown.style.display = 'none';
        }
    });

    input.addEventListener('focus', () => {
        if (input.value.trim().length >= 2) {
            dropdown.style.display = 'block';
        }
    });
}

async function performV4Search(query, dropdown) {
    const q = query.toLowerCase();
    const qNorm = normalizeForSearch(q);

    const MAIN_AREAS = [
        { name: 'Lievestuore', type: 'Taajama · Laukaa', url: 'lievestuore.html', keywords: ['lievestuore', 'lievestuoreen', 'lievestuoreella'] },
        { name: 'Laukaan kirkonkylä', type: 'Keskus · Laukaa', url: 'laukaa.html', keywords: ['laukaa', 'kirkonkylä', 'kk', 'keskusta'] },
        { name: 'Leppävesi', type: 'Taajama · Laukaa', url: 'leppavesi.html', keywords: ['leppavesi', 'leppävesi', 'leppäveden'] },
        { name: 'Vihtavuori', type: 'Taajama · Laukaa', url: 'vihtavuori.html', keywords: ['vihtavuori', 'vihtavuoren'] },
        { name: 'Vehniä', type: 'Kylä · Laukaa', url: 'vehnia.html', keywords: ['vehnia', 'vehniä', 'vehniän'] },
        { name: 'Koko Laukaa', type: 'Kunta', url: 'koko-laukaa.html', keywords: ['koko laukaa', 'koko'] }
    ];

    const matchedAreas = MAIN_AREAS.filter(a =>
        a.name.toLowerCase().includes(q) ||
        a.keywords.some(kw => kw.includes(q) || q.includes(kw))
    );

    const matchedThemes = (v4ActiveThemesCache || []).filter(t => {
        const name = formatThemeName(t);
        if (!name || isTechnicalOrRawCodeTag(name)) return false;
        const nameLower = name.toLowerCase();
        return nameLower.includes(q) || normalizeForSearch(nameLower).includes(qNorm);
    }).slice(0, 3);

    let matchedPlaces = [];
    try {
        if (window.aiSb) {
            const { data } = await window.aiSb.from('places')
                .select('place_id, name, canonical_name, type')
                .or(`name.ilike."%${q}%",canonical_name.ilike."%${q}%"`)
                .limit(4);
            if (data) matchedPlaces = data;

            // Hae paikkojen theme_places-kytkökset V2 kaksoisakselin mukaisesti
            if (matchedPlaces.length > 0) {
                const placeIds = matchedPlaces.map(p => p.place_id);
                const { data: tpData } = await window.aiSb.from('theme_places')
                    .select('place_id, tag_id, tags(name)')
                    .in('place_id', placeIds);
                if (tpData) {
                    matchedPlaces.forEach(p => {
                        p.genuineThemes = tpData
                            .filter(tp => tp.place_id === p.place_id)
                            .map(tp => tp.tags?.name || tp.tag_id)
                            .slice(0, 3);
                    });
                }
            }
        }
    } catch (e) {
        console.warn('V4 haku paikoista epäonnistui:', e);
    }

    let matchedCompanies = [];
    if (window.allCompanies && window.allCompanies.length > 0) {
        matchedCompanies = window.allCompanies.filter(c => {
            const name = (c.nimi || c.name || '').toLowerCase();
            const cat = (c.kategoria || '').toLowerCase();
            return name.includes(q) || cat.includes(q) || normalizeForSearch(name).includes(qNorm);
        }).slice(0, 3);
    }

    let matchedEncounters = [];
    try {
        const searchSb = window.LaukaaSupabase || window.aiSb;
        if (searchSb) {
            const { data: encData } = await searchSb.from('encounters_public')
                .select('id, title, type, location, price_info')
                .or(`title.ilike."%${q}%",description.ilike."%${q}%",location.ilike."%${q}%"`)
                .limit(3);
            if (encData) matchedEncounters = encData;
        }
    } catch (e) {
        console.warn('V4 haku kohtaamisista epäonnistui:', e);
    }

    let html = '';

    if (matchedAreas.length > 0) {
        html += `<div style="font-size: 0.75rem; font-weight: 700; color: #0056b3; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.4rem;">Taajamat & Alueet</div>`;
        matchedAreas.forEach(a => {
            html += `
                <a href="${a.url}" style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0.75rem; border-radius: 6px; text-decoration: none; color: #0056b3; font-size: 0.95rem; font-weight: 600; background: #f0f7ff; margin-bottom: 4px;" onmouseover="this.style.background='#e0f2fe';" onmouseout="this.style.background='#f0f7ff';">
                    <span>${escapeHtml(a.name)}</span>
                    <span style="font-size: 0.75rem; background: #0056b3; color: white; padding: 0.2rem 0.6rem; border-radius: 6px; font-weight: 600;">${escapeHtml(a.type)}</span>
                </a>
            `;
        });
        html += `<div style="height: 1px; background: #f1f5f9; margin: 0.5rem 0;"></div>`;
    }

    if (matchedPlaces.length > 0) {
        html += `<div style="font-size: 0.75rem; font-weight: 700; color: #0284c7; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.4rem;">Paikat & Kohteet</div>`;
        matchedPlaces.forEach(p => {
            const themesBadge = (p.genuineThemes && p.genuineThemes.length > 0)
                ? `<div style="font-size: 0.76rem; color: #0284c7; font-weight: 500; margin-top: 2px;">${escapeHtml(p.genuineThemes.join(' · '))}</div>`
                : '';
            html += `
                <a href="tietoa-paikasta.html?id=${encodeURIComponent(p.place_id)}" style="display: block; padding: 0.5rem 0.75rem; border-radius: 6px; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 600;" onmouseover="this.style.background='#f1f5f9';" onmouseout="this.style.background='transparent';">
                    <div>${escapeHtml(p.name || p.canonical_name)}</div>
                    ${themesBadge}
                </a>
            `;
        });
        html += `<div style="height: 1px; background: #f1f5f9; margin: 0.5rem 0;"></div>`;
    }

    if (matchedThemes.length > 0) {
        html += `<div style="font-size: 0.75rem; font-weight: 700; color: #059669; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.4rem;">Näkökulmat</div>`;
        matchedThemes.forEach(t => {
            const displayName = formatThemeName(t) || t.name || t.tag_id;
            const count = (t.places_count && t.places_count > 0)
                ? t.places_count
                : (window.allCompanies ? window.allCompanies.filter(c => (c.tags || '').toLowerCase().includes((t.tag_id || t.name || '').toLowerCase())).length : 0);
            const countBadge = count > 0 ? `<span style="font-size: 0.8rem; color: #64748b;">${count}</span>` : '';
            html += `
                <a href="teema.html?tag=${encodeURIComponent(t.tag_id)}" style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0.75rem; border-radius: 6px; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 600;" onmouseover="this.style.background='#f1f5f9';" onmouseout="this.style.background='transparent';">
                    <span>${escapeHtml(displayName)}</span>
                    ${countBadge}
                </a>
            `;
        });
        html += `<div style="height: 1px; background: #f1f5f9; margin: 0.5rem 0;"></div>`;
    }

    if (matchedEncounters.length > 0) {
        html += `<div style="font-size: 0.75rem; font-weight: 700; color: #a855f7; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.4rem;">Kohtaamiset & Ilmoitukset</div>`;
        matchedEncounters.forEach(e => {
            html += `
                <a href="kohtaamiset.html?id=${encodeURIComponent(e.id)}" style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0.75rem; border-radius: 6px; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 600;" onmouseover="this.style.background='#f1f5f9';" onmouseout="this.style.background='transparent';">
                    <div>
                        <span>${escapeHtml(e.title)}</span>
                        ${e.location ? `<span style="display: block; font-size: 0.76rem; color: #64748b; font-weight: 500;">${escapeHtml(e.location)}</span>` : ''}
                    </div>
                    ${e.price_info ? `<span style="font-size: 0.8rem; color: #a855f7; font-weight: 700;">${escapeHtml(e.price_info)}</span>` : ''}
                </a>
            `;
        });
        html += `<div style="height: 1px; background: #f1f5f9; margin: 0.5rem 0;"></div>`;
    }

    if (matchedCompanies.length > 0) {
        html += `<div style="font-size: 0.75rem; font-weight: 700; color: #d97706; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.4rem;">Palvelut & Yritykset</div>`;
        matchedCompanies.forEach(c => {
            const isPaid = c.tyyppi === 'maksu' || c.tyyppi === 'paid';
            const isInDist = window.location.pathname.includes('/dist/') || window.location.hostname === 'laukaainfo.fi' || window.location.hostname.includes('github.io');
            const distPrefix = isInDist ? '' : 'dist/';
            const region = localStorage.getItem('selectedRegion');
            const regionParam = (region && region !== 'all') ? `&region=${region}` : '';
            const cardUrl = isPaid 
                ? `${distPrefix}yritys/${slugify(c.nimi || c.name)}.html` 
                : `yrityskortti.html?id=${slugify(c.nimi || c.name)}${regionParam}`;

            html += `
                <a href="${cardUrl}" style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0.75rem; border-radius: 6px; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 600;" onmouseover="this.style.background='#f1f5f9';" onmouseout="this.style.background='transparent';">
                    <span>${escapeHtml(c.nimi || c.name)}</span>
                    <span style="font-size: 0.8rem; color: #64748b;">${escapeHtml(c.kategoria || '')}</span>
                </a>
            `;
        });
        html += `<div style="height: 1px; background: #f1f5f9; margin: 0.5rem 0;"></div>`;
    }

    if (html === '') {
        html = `<div style="padding: 0.75rem; text-align: center; color: #94a3b8; font-size: 0.9rem;">Ei hakutuloksia hakusanalla "${escapeHtml(query)}"</div>`;
    } else {
        html += `
            <a href="javascript:void(0)" onclick="openV4SearchModal('${escapeHtml(query).replace(/'/g, "\\'")}')" style="display: block; padding: 0.6rem 0.75rem; text-align: center; font-weight: 700; color: #3b82f6; text-decoration: none; font-size: 0.9rem; border-top: 1px solid #e2e8f0; margin-top: 0.5rem;" onmouseover="this.style.background='#eff6ff';" onmouseout="this.style.background='transparent';">
                Näytä kaikki hakutulokset →
            </a>
        `;
    }

    dropdown.innerHTML = html;
    dropdown.style.display = 'block';
}

async function openV4SearchModal(query) {
    const modal = document.getElementById('v4-search-modal');
    const queryEl = document.getElementById('v4-modal-query');
    const resultsContainer = document.getElementById('v4-modal-results');
    const dropdown = document.getElementById('v4-search-dropdown');

    if (!modal || !resultsContainer) return;

    if (dropdown) dropdown.style.display = 'none';

    queryEl.textContent = query;
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    const closeBtn = modal.querySelector('button');
    if (closeBtn && !closeBtn.dataset.bound) {
        closeBtn.dataset.bound = "true";
        const oldClick = closeBtn.onclick;
        closeBtn.onclick = function(e) {
            if (oldClick) oldClick.call(this, e);
            document.body.style.overflow = '';
        };
    }
    
    modal.onclick = function(e) {
        if (e.target === modal) {
            modal.style.display = 'none';
            document.body.style.overflow = '';
        }
    };

    resultsContainer.innerHTML = '<div style="text-align: center; color: #94a3b8; padding: 2rem 0;">Ladataan tuloksia...</div>';

    const q = query.toLowerCase();
    const qNorm = normalizeForSearch(q);

    const matchedThemes = (v4ActiveThemesCache || []).filter(t => {
        const name = formatThemeName(t);
        if (!name || isTechnicalOrRawCodeTag(name)) return false;
        const nameLower = name.toLowerCase();
        return nameLower.includes(q) || normalizeForSearch(nameLower).includes(qNorm);
    });

    let matchedPlaces = [];
    try {
        if (window.aiSb) {
            const { data } = await window.aiSb.from('places')
                .select('place_id, name, canonical_name, municipality, type')
                .or(`name.ilike."%${q}%",canonical_name.ilike."%${q}%"`)
                .limit(50);
            if (data) matchedPlaces = data;

            if (matchedPlaces.length > 0) {
                const placeIds = matchedPlaces.map(p => p.place_id);
                const { data: tpData } = await window.aiSb.from('theme_places')
                    .select('place_id, tag_id, tags(name)')
                    .in('place_id', placeIds);
                if (tpData) {
                    matchedPlaces.forEach(p => {
                        p.genuineThemes = tpData
                            .filter(tp => tp.place_id === p.place_id)
                            .map(tp => tp.tags?.name || tp.tag_id);
                    });
                }
            }
        }
    } catch (e) {
        console.warn('V4 modal haku paikoista epäonnistui:', e);
    }

    let matchedEncounters = [];
    try {
        const searchSb = window.LaukaaSupabase || window.aiSb;
        if (searchSb) {
            const { data: encData } = await searchSb.from('encounters_public')
                .select('id, title, type, location, price_info, tags')
                .or(`title.ilike."%${q}%",description.ilike."%${q}%",location.ilike."%${q}%"`)
                .limit(20);
            if (encData) matchedEncounters = encData;
        }
    } catch (e) {
        console.warn('V4 modal haku kohtaamisista epäonnistui:', e);
    }

    let matchedCompanies = [];
    if (window.allCompanies && window.allCompanies.length > 0) {
        matchedCompanies = window.allCompanies.filter(c => {
            const name = (c.nimi || c.name || '').toLowerCase();
            const cat = (c.kategoria || '').toLowerCase();
            return name.includes(q) || cat.includes(q) || normalizeForSearch(name).includes(qNorm);
        });
    }

    let html = '';

    if (matchedThemes.length > 0) {
        html += `<div>
            <h3 style="font-size: 0.85rem; font-weight: 700; color: #059669; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.5rem;">Näkökulmat (${matchedThemes.length})</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.75rem;">`;
        matchedThemes.forEach(t => {
            const displayName = formatThemeName(t) || t.name || t.tag_id;
            const count = (t.places_count && t.places_count > 0)
                ? t.places_count
                : (window.allCompanies ? window.allCompanies.filter(c => (c.tags || '').toLowerCase().includes((t.tag_id || t.name || '').toLowerCase())).length : 0);
            const countBadge = count > 0 ? `<span style="font-size: 0.8rem; color: #64748b; font-weight: 500;">${count}</span>` : '';
            html += `
                <a href="teema.html?tag=${encodeURIComponent(t.tag_id)}" style="display: flex; justify-content: space-between; align-items: center; padding: 0.75rem 1rem; border-radius: 8px; border: 1px solid #e2e8f0; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 600; background: #f8fafc; transition: all 0.2s;" onmouseover="this.style.borderColor='#059669'; this.style.background='white';" onmouseout="this.style.borderColor='#e2e8f0'; this.style.background='#f8fafc';">
                    <span>${escapeHtml(displayName)}</span>
                    ${countBadge}
                </a>
            `;
        });
        html += `</div></div>`;
    }

    if (matchedPlaces.length > 0) {
        html += `<div>
            <h3 style="font-size: 0.85rem; font-weight: 700; color: #0284c7; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.5rem; margin-top: 1.5rem;">Paikat (${matchedPlaces.length})</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 0.75rem;">`;
        matchedPlaces.forEach(p => {
            const subtitle = [p.type, p.municipality].filter(Boolean).join(' · ');
            const themesBadge = (p.genuineThemes && p.genuineThemes.length > 0)
                ? `<div style="font-size: 0.76rem; color: #0284c7; font-weight: 500; margin-top: 3px;">${escapeHtml(p.genuineThemes.join(' · '))}</div>`
                : '';
            html += `
                <a href="tietoa-paikasta.html?id=${encodeURIComponent(p.place_id)}" style="display: block; padding: 0.75rem 1rem; border-radius: 8px; border: 1px solid #e2e8f0; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 600; background: #f8fafc; transition: all 0.2s;" onmouseover="this.style.borderColor='#0284c7'; this.style.background='white';" onmouseout="this.style.borderColor='#e2e8f0'; this.style.background='#f8fafc';">
                    <div style="margin-bottom: 0.15rem;">${escapeHtml(p.name || p.canonical_name)}</div>
                    ${subtitle ? `<div style="font-size: 0.75rem; color: #64748b; font-weight: 500;">${escapeHtml(subtitle)}</div>` : ''}
                    ${themesBadge}
                </a>
            `;
        });
        html += `</div></div>`;
    }

    if (matchedEncounters.length > 0) {
        html += `<div>
            <h3 style="font-size: 0.85rem; font-weight: 700; color: #a855f7; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.5rem; margin-top: 1.5rem;">Kohtaamiset & Ilmoitukset (${matchedEncounters.length})</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 0.75rem;">`;
        matchedEncounters.forEach(e => {
            html += `
                <a href="kohtaamiset.html?id=${encodeURIComponent(e.id)}" style="display: block; padding: 0.75rem 1rem; border-radius: 8px; border: 1px solid #e2e8f0; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 600; background: #f8fafc; transition: all 0.2s;" onmouseover="this.style.borderColor='#a855f7'; this.style.background='white';" onmouseout="this.style.borderColor='#e2e8f0'; this.style.background='#f8fafc';">
                    <div style="margin-bottom: 0.15rem;">${escapeHtml(e.title)}</div>
                    <div style="font-size: 0.75rem; color: #64748b; font-weight: 500;">${escapeHtml(e.location || 'Koko Laukaa')}${e.price_info ? ` · ${escapeHtml(e.price_info)}` : ''}</div>
                </a>
            `;
        });
        html += `</div></div>`;
    }

    if (matchedCompanies.length > 0) {
        html += `<div>
            <h3 style="font-size: 0.85rem; font-weight: 700; color: #d97706; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.5rem; margin-top: 1.5rem;">Palvelut & Yritykset (${matchedCompanies.length})</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 0.75rem;">`;
        matchedCompanies.forEach(c => {
            const isPaid = c.tyyppi === 'maksu' || c.tyyppi === 'paid';
            const isInDist = window.location.pathname.includes('/dist/') || window.location.hostname === 'laukaainfo.fi' || window.location.hostname.includes('github.io');
            const distPrefix = isInDist ? '' : 'dist/';
            const region = localStorage.getItem('selectedRegion');
            const regionParam = (region && region !== 'all') ? `&region=${region}` : '';
            const cardUrl = isPaid 
                ? `${distPrefix}yritys/${slugify(c.nimi || c.name)}.html` 
                : `yrityskortti.html?id=${slugify(c.nimi || c.name)}${regionParam}`;

            html += `
                <a href="${cardUrl}" style="display: block; padding: 0.75rem 1rem; border-radius: 8px; border: 1px solid #e2e8f0; text-decoration: none; color: #1e293b; font-size: 0.95rem; font-weight: 700; background: #f8fafc; transition: all 0.2s;" onmouseover="this.style.borderColor='#d97706'; this.style.background='white';" onmouseout="this.style.borderColor='#e2e8f0'; this.style.background='#f8fafc';">
                    <div style="margin-bottom: 0.15rem;">${escapeHtml(c.nimi || c.name)}</div>
                    <div style="font-size: 0.75rem; color: #64748b; font-weight: 500;">${escapeHtml(c.kategoria || '')}</div>
                </a>
            `;
        });
        html += `</div></div>`;
    }

    if (html === '') {
        html = `<div style="text-align: center; color: #94a3b8; padding: 2rem 0; font-size: 1.1rem;">Ei hakutuloksia hakusanalla "${escapeHtml(query)}"</div>`;
    }

    resultsContainer.innerHTML = html;
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        initV4Themes();
        initV4Places();
        initV4GlobalSearch();
    });
} else {
    initV4Themes();
    initV4Places();
    initV4GlobalSearch();
}

// ============================================================
// LaukaaInfo & LiveScreen Privacy-First Kävijäseuranta (Supabase)
// ============================================================
(function() {
    if (typeof window === 'undefined') return;
    if (window.__laukaainfo_analytics_loaded) return;
    window.__laukaainfo_analytics_loaded = true;

    try {
        var isBot = /bot|googlebot|crawler|spider|robot|crawling|lighthouse|headless/i.test(navigator.userAgent);
        var sessKey = 'lz_sid';
        var sid = sessionStorage.getItem(sessKey);
        if (!sid) {
            sid = 'li-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 9);
            sessionStorage.setItem(sessKey, sid);
        }

        var currentPath = window.location.pathname || '/';
        if (window.location.hash && window.location.hash.length > 1) {
            currentPath += window.location.hash;
        }

        var data = {
            site_id: 'laukaainfo',
            page_path: currentPath,
            event_type: 'pageview',
            referrer: document.referrer || null,
            device_type: /(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(navigator.userAgent)
                ? 'tablet'
                : /Mobile|Android|iPhone/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
            browser: navigator.userAgent.substring(0, 80),
            is_bot: isBot,
            session_id: sid
        };

        fetch('https://empwrvdanosyvbudjaqa.supabase.co/rest/v1/traffic_events', {
            method: 'POST',
            headers: {
                'apikey': 'sb_publishable_WgjcAGJJvNoIl2as_4heMw_a_I2TBnJ',
                'Authorization': 'Bearer sb_publishable_WgjcAGJJvNoIl2as_4heMw_a_I2TBnJ',
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
            },
            body: JSON.stringify(data),
            keepalive: true
        }).catch(function() {});
    } catch (e) {}
})();

