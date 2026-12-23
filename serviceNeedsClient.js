/**
 * serviceNeedsClient.js
 *
 * Lukee tilannehaut (service_needs -> steps -> options -> option_tags)
 * sekä hakutulokset (search_service_needs RPC) suoraan LaukaaInfon Supabasesta.
 * Pitää paikallisen needs_config.js:n fallbackina verkkokatkosten varalta.
 */
(function (global) {
    'use strict';

    const SB_URL = global.SUPABASE_URL || 'https://duxluwyqxvbmkkjzuzkz.supabase.co';
    const SB_KEY = global.SUPABASE_ANON_KEY || 'sb_publishable_HgfWyipuSO7gvsVUR1smNQ_aXox2OPu';

    let cachedNeedsPromise = null;

    function mergeWithFallback(supabaseNeeds, fallbackConfig) {
        const merged = fallbackConfig ? { ...fallbackConfig } : {};
        for (const row of supabaseNeeds) {
            if (!row || !row.slug) continue;
            const existing = merged[row.slug] || {};
            const existingStepsByKey = {};
            (existing.steps || []).forEach((s) => {
                existingStepsByKey[s.id] = s;
            });

            const steps = (row.service_need_steps || [])
                .filter((s) => s.is_active !== false)
                .sort((a, b) => (a.step_order || 0) - (b.step_order || 0))
                .map((stepRow) => {
                    const exStep = existingStepsByKey[stepRow.step_key] || {};
                    const exOptsByKey = {};
                    (exStep.options || []).forEach((o) => {
                        exOptsByKey[o.id] = o;
                    });

                    const options = (stepRow.service_need_options || [])
                        .filter((o) => o.is_active !== false)
                        .sort((a, b) => (a.option_order || 0) - (b.option_order || 0))
                        .map((optRow) => {
                            const exOpt = exOptsByKey[optRow.option_key] || {};
                            const dbTagIds = (optRow.service_need_option_tags || []).map((t) => t.tag_id);
                            const tags = dbTagIds.length > 0
                                ? dbTagIds
                                : (optRow.source_tags && optRow.source_tags.length > 0 ? optRow.source_tags : (exOpt.tags || []));
                            return {
                                ...exOpt,
                                id: optRow.option_key,
                                label: {
                                    fi: optRow.label_fi || (exOpt.label && exOpt.label.fi) || optRow.option_key,
                                    en: optRow.label_en || (exOpt.label && exOpt.label.en) || optRow.label_fi || optRow.option_key,
                                },
                                tags,
                                intent_codes: (optRow.source_intents && optRow.source_intents.length > 0)
                                    ? optRow.source_intents
                                    : (exOpt.intent_codes || []),
                                resolution_status: optRow.resolution_status,
                            };
                        });

                    return {
                        ...exStep,
                        id: stepRow.step_key,
                        question: {
                            fi: stepRow.question_fi || (exStep.question && exStep.question.fi) || '',
                            en: stepRow.question_en || (exStep.question && exStep.question.en) || stepRow.question_fi || '',
                        },
                        multiple: Boolean(stepRow.is_multiple),
                        hide_results: Boolean(stepRow.hide_results),
                        options,
                    };
                });

            merged[row.slug] = {
                ...existing,
                title: {
                    fi: row.title_fi || (existing.title && existing.title.fi) || row.slug,
                    en: row.title_en || (existing.title && existing.title.en) || row.title_fi || row.slug,
                },
                icon: row.icon || existing.icon || '✨',
                description: {
                    fi: row.description_fi || (existing.description && existing.description.fi) || '',
                    en: row.description_en || (existing.description && existing.description.en) || row.description_fi || '',
                },
                steps: steps.length > 0 ? steps : (existing.steps || []),
            };
        }
        return merged;
    }

    async function loadServiceNeedsFromSupabase(contextId = 'laukaainfo') {
        if (cachedNeedsPromise) return cachedNeedsPromise;
        cachedNeedsPromise = (async () => {
            const fallback = global.NEEDS_CONFIG || (typeof NEEDS_CONFIG !== 'undefined' ? NEEDS_CONFIG : {});
            try {
                const select = encodeURIComponent(
                    'slug,title_fi,title_en,description_fi,description_en,icon,sort_order,is_active,' +
                    'service_need_steps(step_key,question_fi,question_en,is_multiple,hide_results,step_order,is_active,' +
                    'service_need_options(option_key,label_fi,label_en,option_order,is_active,resolution_status,source_tags,source_intents,' +
                    'service_need_option_tags(tag_id,is_primary,weight)))'
                );
                const url = `${SB_URL}/rest/v1/service_needs?service_context_id=eq.${encodeURIComponent(contextId)}&is_active=eq.true&order=sort_order.asc&select=${select}`;
                const res = await fetch(url, {
                    headers: {
                        apikey: SB_KEY,
                        Authorization: `Bearer ${SB_KEY}`,
                    },
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const rows = await res.json();
                if (!Array.isArray(rows) || rows.length === 0) return fallback;
                const merged = mergeWithFallback(rows, fallback);
                global.NEEDS_CONFIG = merged;
                return merged;
            } catch (err) {
                console.warn('serviceNeedsClient: käytetään paikallista needs_config.js varadataa:', err);
                return fallback;
            }
        })();
        return cachedNeedsPromise;
    }

    async function searchServiceNeedsRpc({
        contextId = 'laukaainfo',
        tagIds = [],
        placeId = null,
        query = null,
        limit = 40,
    } = {}) {
        try {
            const res = await fetch(`${SB_URL}/rest/v1/rpc/search_service_needs`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: SB_KEY,
                    Authorization: `Bearer ${SB_KEY}`,
                },
                body: JSON.stringify({
                    p_service_context_id: contextId,
                    p_tag_ids: tagIds,
                    p_place_id: placeId,
                    p_query: query,
                    p_limit: limit,
                }),
            });
            if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
            const data = await res.json();
            return Array.isArray(data) ? data : [];
        } catch (err) {
            console.warn('serviceNeedsClient.searchServiceNeedsRpc epäonnistui:', err);
            return [];
        }
    }

    global.ServiceNeedsClient = {
        loadServiceNeedsFromSupabase,
        searchServiceNeedsRpc,
    };
})(window);

