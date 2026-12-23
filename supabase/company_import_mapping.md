# Yritystietojen kenttäkartoitus ja omistajuus (Vaihe A1)

Tämä dokumentti määrittelee kenttäkohtaiset säännöt siirryttäessä CSV / `get_companies.php` / `live_companies.json` / `temp_companies.json` -pohjaisesta yrityslistasta Supabase-pohjaiseen `public.companies`-mastertauluun.

---

## 1. Omistajuusperiaatteet

| Tietoryhmä | Ensisijainen omistaja | Tallennuspaikka | Sääntö tuonnissa (`import_companies_to_supabase.js`) |
| --- | --- | --- | --- |
| **Perustiedot** | `companies` (aluksi CSV-kertatuonti, jatkossa Profilointieditori) | `public.companies` | Täytetään vain, jos kannan sarake on tyhjä (`NULL`/tyhjä). |
| **Laaja profilointidata** | `LAUKAAINFO-profilointi` (`upsert_company_profile`) | `public.companies.profiling_data` | **Ei kosketa** kertatuonnissa. |
| **Maksutaso** | `VisibilityAdminTab` / hallinta | `public.companies.subscription_tier` | **Ei kosketa** olemassa olevilla riveillä (uudelle riville oletus `1`). |
| **Tila & näkyvyys** | Hallinta (`status`) + Profilointi (`profiling_data.visibility_status`) | `companies.status` + `profiling_data` | **Ei kosketa** olemassa olevilla riveillä. |
| **Tunnisteet** | Yhteinen tunnistekerros | `public.entity_tags` (`entity_type='COMPANY'`) | **Ei kosketa** kertatuonnissa. |
| **Media & nostot** | CSV-kertatuonti → jatkossa Profilointieditori | `companies.media`, `featured_*`, `karusellipaino` | Säilytetään alkuperäinen järjestys ja URL-tiedot. |

---

## 2. Kenttäkohtainen kartoitus

| Lähdekenttä (CSV / JSON) | `public.companies`-kohde | Muunnossääntö |
| --- | --- | --- |
| `id` | `id` | Normalisoidaan `company-<id>` (UUID:t sellaisenaan). |
| `nimi` / `name` | `nimi`, `name` | Jos kannassa on jo eri nimi samalla ID:llä, raportoidaan ristiriita eikä ylikirjoiteta. |
| `osoite`, `puhelin`, `email`, `nettisivu` | `osoite`, `puhelin`, `email`, `nettisivu` | OFF-tilan peitettyjä tietoja ei tuoda. |
| `lat`, `lon` / `lng` | `lat`, `lon` | Pilkut muunnetaan pisteiksi (`numeric`). |
| `kategoria`, `alue_slug` | `kategoria`, `alue_slug` | `alue_slug` normalisoidaan pienellä. |
| `kunta_slug` | `kunta_slug` | Oletus `'laukaa'`. |
| `esittely` / `description`, `mainoslause` | `esittely`, `mainoslause` | Geneeristä OFF-ilmoitustekstiä ei tuoda kantaan. |
| `logo` | `logo_url` | Säilytetään alkuperäinen URL / `get_image.php?id=...`. |
| `media`, `images`, `videos` | `media` (`JSONB`) | Säilytetään `[{"type":"image"\|"video","url":"..."}]`-muodossa alkuperäisessä järjestyksessä. |
| `facebook`, `instagram`, `linkedin`, `tiktok`, `whatsapp`, `mainoslinkit`, `rss`, `google_reviews_url` | `some_links` (`JSONB`) | Yhdistetään olemassa olevaan `some_links`-objektiin. |
| `featured_partner`, `featured_order`, `featured_until` | `featured_partner`, `featured_order`, `featured_until` | `'yes'` → `true`; päivämäärät `TIMESTAMPTZ`:ksi. |
| `karusellipaino` | `karusellipaino` | Kokonaisluku (`0` oletus). |
| `voimassaolo_loppuu` | `valid_until` | `DD.MM.YYYY` → ISO-aikaleima (`TIMESTAMPTZ`). |
| `palvelutapa` | `palvelutapa` | Tekstilista sellaisenaan. |
| `package`, `tyyppi`, `is_expired` | *Ei omaa saraketta* | Johdetaan lukukerroksessa `subscription_tier`-, `status`- ja `valid_until`-kentistä. |
| `service_mode`, `service_radius`, `service_note` | *Ei omaa saraketta* | Jo olemassa `profiling_data.core.service_area`:ssa (`mode`, `radius_km`, `note`); muunnetaan yhteensopivaksi lukukerroksessa (`TOIMIPISTE` / `LOCAL`, `SERVICE_AREA`). |

