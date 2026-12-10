const MODEL = "@cf/meta/m2m100-1.2b";

const NAMES = {
  af: "afrikaans",
  zu: "zulu",
  xh: "xhosa",
  ns: "northern sotho",
  ss: "swati",
  tn: "tswana",
  st: "sotho",
  ts: "tsonga",
  ve: "venda",
  nr: "ndebele",
};

const out = (data, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });

async function translate(env, text, lang) {
  const attempts = [];
  const tries = [
    { src: "en", tgt: lang },
    { src: "english", tgt: NAMES[lang] },
  ];
  for (const t of tries) {
    try {
      const r = await env.AI.run(MODEL, { text, source_lang: t.src, target_lang: t.tgt });
      const got = String(r?.translated_text ?? "").trim();
      if (got && got.toLowerCase() !== text.toLowerCase()) {
        return { ok: true, via: t.src + " > " + t.tgt, text: got };
      }
      attempts.push(t.tgt + ": empty or unchanged");
    } catch (e) {
      attempts.push(t.tgt + ": " + String(e && e.message ? e.message : e).slice(0, 120));
    }
  }
  return { ok: false, attempts };
}

export async function onRequestGet({ request, env }) {
  if (!env.AI) return out({ error: "AI binding is missing." }, 500);

  const url = new URL(request.url);
  const text = (url.searchParams.get("text") || "").slice(0, 400);
  const lang = url.searchParams.get("lang") || "all";

  if (!text) return out({ error: "Use ?text=Hello&lang=all" }, 400);

  const targets = lang === "all" ? Object.keys(NAMES) : [lang];
  if (targets.some((l) => !NAMES[l])) {
    return out({ error: "Unknown lang. Use one of: " + Object.keys(NAMES).join(", ") + " or all" }, 400);
  }

  const results = {};
  await Promise.all(
    targets.map(async (l) => {
      results[l] = await translate(env, text, l);
    })
  );
  return out({ source: text, results });
}
