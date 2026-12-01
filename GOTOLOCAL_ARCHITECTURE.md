# GOTOLOCAL.NET – Paikkaverkon arkkitehtuuri ja LaukaaInfon asteittainen siirtymä

Tämä dokumentti lukitsee `gotolocal.net`-paikkaverkon ja `laukaainfo.fi`-palvelun välisen arkkitehtuurin, nykyisen Supabase-tietomallin roolit, tietoiset rajaukset sekä Phase 1 -prototyypin tekniset vaatimukset ilman tietokantamigraatioita tai rinnakkaisia tietokantoja.

---

## 1. Neljä perusperiaatetta

1. **Yksi paikkatietokanta, monta käyttöliittymää**
   - Nykyinen Supabase (`duxluwyqxvbmkkjzuzkz.supabase.co`) toimii yhteisenä paikka- ja sisältöytimenä.
   - `gotolocal.net`, `laukaainfo.fi`, `LaukaaInfo-livescreen`, `LAUKAAINFO-Discovery studio`, `Wonderin`, `LostReFound` ja `Mixonet` käyttävät samaa paikkamallia.
2. **`place_id` ei koskaan vaihdu domainin mukana**
   - Paikan identiteetti on pysyvä `places`-taulun UUID (`id` / `place_id`) + `parent_place_id`-hierarkia. Domain, URL tai sovellus ei määrittele paikan identiteettiä.
3. **Sisältöä ei kopioida, vaan se jaetaan eri näkymiin**
   - Sama tietokortti (`posts`) voi näkyä sekä `gotolocal.net/place/...`-näkymässä että `laukaainfo.fi`-näkymässä ja `Wonderin`-reiteillä.
4. **Käyttöliittymä määrittelee kontekstin, ei tietokanta**
   - `gotolocal.net` voi selata koko paikkahierarkiaa (`Suomi → Keski-Suomi → Laukaa → Lievestuore → Haarlan ranta`).
   - `laukaainfo.fi` rajaa näkymän Laukaan alipuuhun (`place_id` + `descendants`) ja toimii paikallisena brändi-ikkunana.

---

## 2. Nykyisten Supabase-taulujen ja RPC:iden kartoitus (lähdekoodista varmennettu)

### Taulut ja näkymät

| Taulu / näkymä | Havaitut keskeiset kentät lähdekoodissa | Tuleva rooli |
| --- | --- | --- |
| `places` | `id`, `place_id`, `name`, `canonical_name`, `type`, `place_type`, `place_level`, `municipality`, `description`, `parent_place_id`, `lat`, `lon`, `tier`, `importance`, `status` | **Jaettu ydin:** paikat ja hierarkia |
| `tags` | `tag_id`, `name`, `category` | **Jaettu ydin:** teemat ja luokittelu |
| `theme_categories` | `id`, `slug`, `name`, `icon`, `parent_id`, `sort_order` | **Jaettu ydin:** teemojen kategoriapuu |
| `theme_places` | `place_id`, `tag_id` | **Jaettu ydin:** teemojen kytkentä paikkoihin |
| `posts` | `id`, `title`, `content`, `visibility`, `status`, `place_id`, `tags`, liitokset `post_attachments`, `post_media` | **Jaettu ydin:** tietokortit ja julkaisut |
| `post_themes` | `post_id`, `tag_id` | **Jaettu ydin:** julkaisujen teemat |
| `post_places` | `post_id`, `place_id` | **Jaettu ydin:** julkaisujen paikkasidokset |
| `content_contexts` | `route_id`, `tag_id` (käytössä mm. `teema.js`:ssä reittikonteksteissa) | **Jaettu ydin:** sisällön kontekstointi |
| `place_company_relations` | `company_id`, `place_id`, `context`, `confidence`, `verified`, `company_name` | **Jaettu toimijamalli:** paikan ja yrityksen suhde |
| `place_relations` | `entity_id`, `entity_type`, `entity_name`, `relation_type`, `relation_context`, `strength` | **Jaettu verkosto:** entiteettien väliset suhteet |
| `encounters` / `encounters_public` / `offers` | Kohtaamiset, havainnot ja tarjoukset | **Paikallinen / sovelluskohtainen** (LaukaaInfo / LostReFound) |
| `routes` | `id`, `place_id`, `title`, `description`, `visibility`, `category`, `distance_meters` | **Wonderin:** reitit ja elämykset |
| `projects`, `project_actors`, `entity_relations`, `mixonet_needs`, `opportunities`, `ideas` | Mixonet-projektidata | **Mixonet:** paikallinen toiminta ja projektit |

### Havaittu FK-huomio: `places.id` vs `places.place_id`

Nykyisessä lähdekoodissa esiintyy kaksi viittaustapaa:
- `placeContext.js` vertaa `parent_place_id`:tä kenttään `places.id` (UUID).
- `tietoa-paikasta.js` vertaa `parent_place_id`:tä kenttään `places.place_id` (`.eq('place_id', placeData.parent_place_id)` ja `.eq('parent_place_id', placeId)`).

**Phase 1 -sääntö:** Hierarkia- ja alipaikkahaku tarkistaa molemmat (`p.id === ref || p.place_id === ref`), jotta breadcrumb ja alipaikat eivät jää tyhjiksi kummankaan historiallisen viittaustavan takia.

### Havaitut RPC-funktiot

- **Yleiseen paikkamalliin soveltuvat (neutraalit):**
  - `get_place_context(p_place_id)` (`placeContext.js`, `tietoa-paikasta.js`)
  - `get_resolved_service_context(...)` (`contextResolver.js`)
  - `get_content_for_context(p_mode, p_tag_id, p_types)` (`teema.js`)
  - `get_contextual_theme_dashboard(p_tag_id, p_place_id)` (`teema.js`)
  - `get_smart_related_themes(p_tag_id, p_place_id, p_limit)` (`teema.js`)
  - `find_place_companies(place_id, max_count)` (`tietoa-paikasta.js`)
  - `get_route_with_access(...)` (`reitti-kehitys.js`)
- **LaukaaInfo-kohtaiset:**
  - `get_laukaa_dashboard(...)` (`dashboardController.js`) – jää LaukaaInfo-kohtaiseksi koontinäkymäksi.

---

## 3. Domainien ja sovellusten vastuut

| Palvelu / sovellus | Rooli kokonaisuudessa | Suhde yhteiseen ytimeen |
| --- | --- | --- |
| **`gotolocal.net`** | Yleinen paikkaverkko ja paikkaselain | Lukee kaikkia `places`-, `tags`-, `theme_places`-, `posts`- ja `post_themes`-tietoja kontekstilla |
| **`laukaainfo.fi`** | Laukaan paikallinen käyttöliittymä (mini-rooli) | Rajaa näkymän Laukaan `place_id`-alipuuhun + paikalliset ilmoitukset/havainnot |
| **`LaukaaInfo-livescreen`** | Paikallinen infonäyttö ja etusivunostot | Näyttää Laukaan ajankohtaiset nostot, kohtaamiset ja kohteet |
| **`LAUKAAINFO-Discovery studio`** | Mediazoon yhteinen tietokorttien tuotantotyökalu | Tuottaa `posts`- ja `post_themes`-sisältöä kohteille `laukaainfo`, `gotolocal`, `wonderin` jne. |
| **`Wonderin`** | Reitit, äänipisteet ja elämykset | Käyttää `places` + `routes` + `content_contexts` |
| **`LostReFound`** | Kiertotalous ja löytötavarat | Käyttää `places` + omia ilmoituksiaan |
| **`Mixonet`** | Toiminta, tarpeet ja projektit | Käyttää `places` + `projects` / `entity_relations` |

---

## 4. Tunnisteiden yhteensopivuus (`gotolocals` → `gotolocal`)

- `Discovery Studio`:n ensisijainen julkaisukohdetunniste on **`gotolocal`** (`gotolocal.net`).
- Vanha tunniste `gotolocals` normalisoidaan automaattisesti latauksen yhteydessä (`LocalStorageAdapter`), jotta aiemmat paikalliset kortit ja viittaukset säilyvät toimivina ilman migraatiota.

---

## 5. Tietoiset rajaukset, julkaisulogiikka ja tietoturva (Phase 1)

### A. URL-slug ja törmäyksenhallinta
- URL-slug (`/place/:slug`) on käyttöliittymätunniste, mutta paikka ratkaistaan aina lopulta pysyvän UUID:n (`id` / `place_id`) avulla.
- Jos kaksi paikkaa tuottaa saman slugin, prototyyppi **ei valitse ensimmäistä sattumanvaraisesti**, vaan näyttää selkeän täsmennysnäkymän (törmäyksen purku UUID:llä).

### B. `is_publicly_displayable()` -julkaisulogiikka

| Sisällön `visibility` & `status` | Näytetään Gotolocalissa | Perustelu |
| --- | --- | --- |
| `visibility = public` ja `status = published` | **Kyllä** | Varsinainen julkaistu sisältö |
| `visibility = public` (tai legacy `null`) ja `status = APPROVED` | **Kyllä** | Hyväksytty legacy-/Discovery Studio -sisältö |
| `status = draft` / `idea` / `rejected` / `archived` | **Ei** | Julkaisematon tai hylätty |
| `visibility = private` / `unlisted` / `code_protected` | **Ei** | Yksityinen tai rajattu sisältö |
| `visibility = null` ja `status = null` | **Ei** (ellei erikseen sallita legacy-lipulla) | Estää vahingossa julkaisemattomien rivien vuotamisen |

### C. Julkaisukohdesuodatus (Phase 2 – toteutettu `studio_meta.publication_targets`-kentällä)
- `posts`-taulussa on jo `studio_meta` JSONB-sarake (varmennettu Supabasesta ilman migraatiota).
- `Discovery Studio` (`LaukaaInfoPostsAdapter` / `SupabasePublishAdapter`) tallentaa julkaisukohteet kenttään `posts.studio_meta.publication_targets`.
- `gotolocal-prototype` lukee `studio_meta.publication_targets`-taulukon (`extractPublicationTargets`) ja suodattaa sisällöt `isVisibleForContext()`-funktiolla:
  - Jos julkaisulla on `studio_meta.publication_targets`, näytetään se vain määritellyissä kohteissa (`gotolocal`, `laukaainfo`, `wonderin`, jne.; vanha `gotolocals` normalisoidaan muotoon `gotolocal`).
  - Legacy-julkaisut ilman `studio_meta.publication_targets`-kenttää säilyvät yhteensopivina tilassa *"Gotolocal + yleiset"*, ja tilassa *"Vain Gotolocal-kohdennetut"* näytetään vain eksplisiittisesti `gotolocal`-kohteeseen julkaistut kortit.

### D. Read-only ja tietoturva
- Prototyyppi käyttää selaimessa **vain** Supabasen `anon`/publishable-avainta (ei koskaan `service_role`-avainta).
- Prototyyppi ei tee yhtään kirjoitusta (`INSERT`, `UPDATE`, `DELETE`) Supabaseen eikä vaadi kirjautumista.
- Samalla varmistetaan, etteivät RLS-säännöt paljasta yksityisiä tai julkaisemattomia `posts`-rivejä julkisille kyselyille.

---

## 6. Prototyypin tekninen toteutusmalli

### Tietovirta

```
URL (/place/:slug)
  → placeResolver (slug → UUID + törmäystarkistus)
    → placeHierarchy (ancestors + children via parent_place_id)
    → placeThemes (theme_places + tags)
    → placeContent (posts + post_places + post_themes + is_publicly_displayable)
    → laukaainfoLink (suora linkki LaukaaInfo-näkymään)
  → placePageRenderer
```

### Toteutuksen vastuut

| Moduuli / funktio | Vastuu |
| --- | --- |
| `placeResolver` | Slug-normalisointi, haku `places`-taulusta ja törmäysten tunnistus |
| `placeHierarchy` | Yläpaikkaketju (breadcrumb) ja alipaikat `parent_place_id`:n avulla |
| `placeThemes` | Paikan teemojen haku (`theme_places` + `tags`) |
| `placeContent` | Julkisten sisältöjen ja niiden teemojen haku (`is_publicly_displayable`) |
| `laukaaInfoLink` | Linkin muodostaminen `laukaainfo.fi/tietoa-paikasta.html?id=...` |
| `placePageRenderer` | Pelkästään lukeva käyttöliittymä |

---

## 7. URL- ja navigointiperiaate

- Phase 1 käyttää tasaista muotoa `/place/:slug` (esim. `/place/lievestuore`, `/place/laukaa`, `/place/haarlan-ranta`).
- Hierarkia (`Suomi / Keski-Suomi / Laukaa / Lievestuore`) näytetään sivulla breadcrumbina, jotta hierarkiamuutokset eivät riko URL-osoitteita.

---

## 8. Phase 1 hyväksymiskriteerit

| Testi | Odotettu tulos |
| --- | --- |
| `/place/lievestuore` | Oikea paikka, breadcrumb, teemat ja julkaistut sisällöt |
| `/place/laukaa` | Oikea paikka + alipaikat |
| Tuntematon slug | Selkeä 404 / ei löytynyt -näkymä |
| Slug-törmäys (useampi samanniminen paikka) | Täsmennysnäkymä UUID-valinnalla, ei satunnaista valintaa |
| Yläpaikka puuttuu | Sivun renderöinti ei kaadu |
| Paikalla ei ole teemoja / sisältöjä | Selkeä tyhjä tila |
| Sisältö on `draft` tai `private` | Ei näy (`is_publicly_displayable`) |
| Paikka kuuluu Laukaaseen | `laukaaInfoLink` muodostuu pysyvällä tunnisteella |
| Supabase ei vastaa | Virhetila näkyy hallitusti |

---

## 9. Vaiheiden välinen päätöspiste & etenemispolku

1. **Phase 0 – Arkkitehtuurin lukitus** (tämä dokumentti)
2. **Phase 1 – Place Engine & Local Views** (`gotolocal-prototype`, read-only)
3. **Phase 1.1 – Discovery Studio** (`gotolocal` + `gotolocals`-yhteensopivuus)
4. **Phase 2 – Sisältöjen julkaisukohteet** (päätetään vasta Phase 1:n arvioinnin jälkeen)
5. **Phase 3 – LaukaaInfo Local** (kevyt paikallinen näkymä)
6. **Phase 4 – Gotolocal Explorer** (laajempi haku, kartta ja teemat)
7. **Phase 5 – Alueiden laajentaminen** (uudet kunnat samaan paikkamalliin)
