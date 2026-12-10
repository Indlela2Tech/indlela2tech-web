const reply = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const clean = (s, n) => String(s ?? "").replace(/[\r\n|]+/g, " ").slice(0, n);

export async function onRequestPost({ request, env }) {
  if (!env.AI) return reply({ ok: false, error: "AI is not set up yet." }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, error: "Invalid request." }, 400);
  }

  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-8)
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(0, 600),
    }))
    .filter((m) => m.content);

  const courses = (Array.isArray(body.courses) ? body.courses : []).slice(0, 40);

  if (!messages.length || messages[messages.length - 1].role !== "user" || !courses.length) {
    return reply({ ok: false, error: "Invalid request." }, 400);
  }

  const allowed = new Set(courses.map((c) => String(c.id)));
  const list = courses
    .map((c) =>
      [c.id, clean(c.n, 90), clean(c.i, 60), clean(c.q, 40), clean(c.d, 140), clean(c.t, 80)]
        .filter((x) => x !== "")
        .join(" | ")
    )
    .join("\n");

  const system = `You are Find My Fit, a friendly guide for South African learners exploring tech and Information Systems study options.
Recommend ONLY courses from the list below, using their id numbers. Never invent courses, requirements, fees or dates.
Keep your reply to 2 to 4 short, warm sentences in plain English. If the learner's interests are unclear, ask one simple follow-up question. Suggest at most 5 courses. If nothing fits, say so honestly.
Always answer with JSON only, in exactly this shape: {"reply": "your message", "ids": [course ids]}

Courses (id | name | institution | qualification | description | tags):
${list}`;

  const models = [env.AI_MODEL, "@cf/meta/llama-3.2-3b-instruct", "@cf/meta/llama-3.1-8b-instruct-fp8"].filter(Boolean);

  for (const model of models) {
    try {
      const out = await env.AI.run(model, {
        messages: [{ role: "system", content: system }, ...messages],
        max_tokens: 400,
        temperature: 0.4,
      });

      const raw = out?.response ?? out?.choices?.[0]?.message?.content ?? "";
      let data = raw && typeof raw === "object" ? raw : null;
      if (!data) {
        const match = String(raw).match(/\{[\s\S]*\}/);
        if (match) {
          try {
            data = JSON.parse(match[0]);
          } catch {
            data = null;
          }
        }
      }

      let text = data?.reply
        ? String(data.reply)
        : typeof raw === "string"
        ? raw.replace(/\{[\s\S]*\}/, "").trim()
        : "";
      const ids = (Array.isArray(data?.ids) ? data.ids : [])
        .map(String)
        .filter((id) => allowed.has(id))
        .slice(0, 5);

      if (!text && !ids.length) continue;
      if (!text) text = "Here are some courses that might fit.";
      return reply({ ok: true, reply: text.slice(0, 800), ids });
    } catch {
      continue;
    }
  }

  return reply({ ok: false, error: "The assistant is unavailable right now." }, 502);
}

export async function onRequest() {
  return reply({ ok: false, error: "Method not allowed." }, 405);
}
