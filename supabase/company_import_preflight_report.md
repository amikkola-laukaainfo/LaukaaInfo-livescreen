# Yritystietojen Supabase-siirron ennakkotarkistusraportti (Vaihe A1)

Tämä raportti dokumentoi Vaiheen A1 ennakkotarkistukset ennen [20261223_company_public_fields.sql](file:///D:/Sovelluskehitys/LaukaaInfo-livescreen/LaukaaInfo-livescreen/supabase/20261223_company_public_fields.sql) -migraation ajamista ja [import_companies_to_supabase.js](file:///D:/Sovelluskehitys/LaukaaInfo-livescreen/LaukaaInfo-livescreen/import_companies_to_supabase.js) -kertatuontia.

---

## 1. Nykyiset ja lisättävät sarakkeet (`public.companies`)

**Nykyiset sarakkeet (`2026-12-23\LaukaaInfo\schema.sql`):**
`id`, `name`, `nimi`, `status`, `osoite`, `puhelin`, `email`, `nettisivu`, `lat`, `lon`, `kategoria`, `alue_slug`, `esittely`, `mainoslause`, `logo_url`, `subscription_tier`, `some_links`, `source_id`, `source_hash`, `source_updated_at`, `last_synced_at`, `created_at`, `updated_at`, `profiling_data`.

**Lisättävät sarakkeet (`20261223_company_public_fields.sql`):**
- `media JSONB NOT NULL DEFAULT '[]'::jsonb`
- `kunta_slug TEXT DEFAULT 'laukaa'`
- `featured_partner BOOLEAN NOT NULL DEFAULT FALSE`
- `featured_order INTEGER`
- `featured_until TIMESTAMPTZ`
- `karusellipaino INTEGER NOT NULL DEFAULT 0`
- `valid_until TIMESTAMPTZ`
- `palvelutapa TEXT`

**Tarkistetut JSON-avaimet (`profiling_data.core.service_area`):**
- Todellinen rakenne `profiles.json`:ssa on `{ mode: "LOCAL" | "SERVICE_AREA" | "TOIMIPISTE" | ..., radius_km: number, regions: string[], note: string }`.
- Julkinen sivusto (`alue.js`, `script.js`, `modal.js`) käyttää `service_mode === 'SERVICE_AREA'`, `service_radius` ja `service_note`. Yhteensopivuusmuunnos `profiling_data.core.service_area` → `{ service_mode, service_radius, service_note }` tehdään Vaiheen B `loadCompanyData()`-lukukerroksessa.

---

## 2. RLS-tarkastuksen tulokset ja ehdotus

`2026-12-23\LaukaaInfo\schema.sql`:stä varmistetut todelliset politiikat:
- **`public.companies`:**
  - `companies_public_all`: `FOR ALL` (oletus), rooli `PUBLIC` (`USING (true) WITH CHECK (true)`) → **tällä hetkellä sekä `anon` että `authenticated` voivat tehdä myös `INSERT`/`UPDATE`/`DELETE`-operaatioita!**
  - `companies_auth_write`: `FOR ALL` (oletus), `USING (auth.role() = 'authenticated')`.
- **`public.entity_tags`:**
  - `Kaikki saavat lukea entity_tags` & `entity_tags_select_public`: `FOR SELECT`, `PUBLIC` (`USING (true)`).
  - `Anon voi lisätä entity_tags` (`FOR INSERT TO anon`), `Anon voi poistaa entity_tags` (`FOR DELETE TO anon`).
  - `Autentikoituneet voivat hallita entity_tags` (`FOR ALL TO authenticated`).

**Ehdotus Vaiheeseen B/C (ei ajeta vielä A1:ssä):**
1. Poistetaan `companies_public_all` ja korvataan se julkisella **`get_public_companies()`** (`SECURITY DEFINER`) -RPC:llä tai `companies_public`-näkymällä, joka:
   - palauttaa vain `status = 'active'` -rivit
   - toteuttaa 2-tasoisen ON/OFF-näkyvyyden palvelinpuolella niin, että `OFF`-tilassa olevien ei-maksullisten yritysten `puhelin`, `email`, `nettisivu`, `some_links` ja `media` palautetaan tyhjinä/piilotettuina.
2. `companies`-taulun suorat kirjoitukset rajataan vain `admin`/`moderator` (`upsert_company_profile` / `deactivate_company_profile`) ja `service_role`-rooleille.

---

## 3. Lähdeaineiston ja ID-ristiriitojen analyysi

Paikallisen analyysin tulokset:
- `live_companies.json`: **286** yritystä (`0` OFF-peitettyä tekstiä).
- `temp_companies.json`: **281** yritystä, joista **277** on päällekkäisiä `live_companies.json`:n kanssa ja **4** on vain `temp_companies.json`:ssa.
- Kaikki ID:t ovat muodossa `company-<numero>`.
- **Ristiriitasääntö:** jos kannassa on jo yritys samalla ID:llä mutta eri nimellä, tuontiskripti **ei** ylikirjoita sitä vaan kirjaa sen `conflicts`-listalle manuaalista tarkistusta varten.

---

## 4. Testausohjeet ja palautussuunnitelma

**Testaus (paikallisesti ennen ajoa):**
1. Aja `20261223_company_public_fields.sql` Supabasen SQL Editorissa.
2. Aja ensin kuiva-ajo ilman tietokantamuutoksia:
   `node import_companies_to_supabase.js --dry-run`
3. Aseta `SUPABASE_SERVICE_ROLE_KEY` vain paikalliseen terminaaliin ja aja:
   `node import_companies_to_supabase.js`
4. Tarkista konsolin raportti (uudet, täydennetyt, ohitetut, ristiriidat, virheet) sekä pistokokeella `companies`-taulu Supabasesta (`profiling_data` ja `subscription_tier` säilyneet ennallaan).

**Palautussuunnitelma (Rollback):**
- Skeemamuutos lisää vain uusia sarakkeita oletusarvoilla, eikä muuta olemassa olevia rivejä. Tarvittaessa sarakkeet voidaan poistaa `ALTER TABLE public.companies DROP COLUMN IF EXISTS ...`-lauseilla.
- Koska `import_companies_to_supabase.js` täydentää olemassa olevilla riveillä vain tyhjiä kenttiä eikä koske `profiling_data`-, `subscription_tier`-, `status`- tai `entity_tags`-tietoihin, olemassa oleva data ei katoa.

