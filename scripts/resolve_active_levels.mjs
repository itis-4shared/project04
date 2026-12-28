const CANONICAL_ORDER = ['N5', 'N4', 'N3', 'N2', 'N1'];
const VALID_LEVELS = new Set(CANONICAL_ORDER);
const DEFAULT_FALLBACK = ['N5', 'N3'];

function normalizeAndSort(list) {
  const unique = new Set();
  for (const item of list) {
    const upper = String(item ?? '').trim().toUpperCase();
    if (VALID_LEVELS.has(upper)) {
      unique.add(upper);
    }
  }
  return CANONICAL_ORDER.filter((lvl) => unique.has(lvl));
}

async function resolveActiveLevels() {
  const inputLevels = (process.env.INPUT_LEVELS ?? '').trim();
  if (inputLevels) {
    const parsed = normalizeAndSort(inputLevels.split(/[\s,]+/));
    if (parsed.length > 0) {
      console.error(`[resolve_active_levels] Using manual override: ${parsed.join(', ')}`);
      return parsed;
    }
    console.error(
      `[resolve_active_levels] Manual override "${inputLevels}" had no valid levels; falling back.`
    );
  }

  const supabaseUrl = (
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const supabaseKey = (
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    console.error(
      `[resolve_active_levels] Missing Supabase env vars; using default fallback: ${DEFAULT_FALLBACK.join(', ')}`
    );
    return DEFAULT_FALLBACK;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/active_levels?select=level`, {
      method: 'GET',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const rows = await res.json();
    const resolved = normalizeAndSort(
      Array.isArray(rows) ? rows.map((row) => row?.level) : []
    );
    if (resolved.length > 0) {
      console.error(
        `[resolve_active_levels] Resolved from Supabase active_levels: ${resolved.join(', ')}`
      );
      return resolved;
    }
    console.error(
      `[resolve_active_levels] active_levels table is empty; using default fallback: ${DEFAULT_FALLBACK.join(', ')}`
    );
    return DEFAULT_FALLBACK;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(
      `[resolve_active_levels] Query failed (${msg}); using default fallback: ${DEFAULT_FALLBACK.join(', ')}`
    );
    return DEFAULT_FALLBACK;
  } finally {
    clearTimeout(timer);
  }
}

resolveActiveLevels()
  .then((levels) => {
    process.stdout.write(levels.join(' '));
  })
  .catch((err) => {
    console.error(`[resolve_active_levels] Unexpected error: ${err}`);
    process.stdout.write(DEFAULT_FALLBACK.join(' '));
  });
