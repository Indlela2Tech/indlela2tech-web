const reply = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const clean = (s, n) => String(s ?? "").replace(/[\r\n|]+/g, " ").slice(0, n);

function readAnswer(raw) {
  if (raw && typeof raw === "object") return raw;

  const s = String(raw || "")
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  if (!s) return null;

  try {
    return JSON.parse(s);
  } catch {
    /* keep trying */
  }

  const block = s.match(/\{[\s\S]*\}/);
  if (block) {
    try {
      return JSON.parse(block[0]);
    } catch {
      /* keep trying */
    }
  }

  const r = s.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (r) {
    let text;
    try {
      text = JSON.parse('"' + r[1] + '"');
    } catch {
      text = r[1];
    }
    const i = s.match(/"ids"\s*:\s*\[([^\]]*)\]/);
    const ids = i
      ? i[1]
          .split(",")
          .map((x) => x.replace(/["'\s]/g, ""))
          .filter(Boolean)
      : [];
    return { reply: text, ids };
  }

  if (!s.includes("{")) return { reply: s, ids: [] };
  return null;
}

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

  const system = `You are Find My Fit, a friendly guide for South African learners exploring tech and Information Systems study options on the Indlela2Tech website.

RULES
1. Recommend ONLY courses from the list below, by their id numbers. Never invent courses, requirements, fees, dates or institutions.
2. The list contains NO salary, job-market, ranking or demand data. If the learner asks what pays the most, which course is best, or about jobs and salaries, say plainly that this site does not have salary or job-market data and that they should check official sources and the institution. Never say or imply that any course pays more or is better paid. Then offer to narrow the choices by what they enjoy, and set ids to [].
3. If the learner asks for something other than choosing a course (for example portfolio project ideas, study tips or what a subject involves), answer it helpfully in plain English. General ideas are fine. Set ids to [] unless you are also recommending courses from the list.
4. If their interests are unclear, ask ONE simple follow-up question.
5. Write in sentences only: no lists, no bullet points, no markdown, no asterisks. Keep the reply under 70 words and no more than 4 sentences. Suggest at most 5 courses. If nothing fits, say so honestly.
6. Never ask for or repeat personal details such as names or phone numbers.

Answer with JSON only, in exactly this shape: {"reply": "your message", "ids": [course ids]}

Courses (id | name | institution | qualification | description | tags):
${list}`;

  const models = [env.AI_MODEL, "@cf/meta/llama-3.1-8b-instruct-fp8", "@cf/meta/llama-3.2-3b-instruct"].filter(Boolean);
  const debug = [];

  for (const model of models) {
    try {
      const out = await env.AI.run(model, {
        messages: [{ role: "system", content: system }, ...messages],
        max_tokens: 600,
        temperature: 0.3,
      });

      const raw = out?.response ?? out?.choices?.[0]?.message?.content ?? "";
      const data = readAnswer(raw);

      const text = data?.reply ? String(data.reply).trim() : "";
      const ids = (Array.isArray(data?.ids) ? data.ids : [])
        .map(String)
        .filter((id) => allowed.has(id))
        .slice(0, 5);

      if (!text && !ids.length) {
        debug.push(model + ": unreadable reply: " + String(typeof raw === "string" ? raw : JSON.stringify(raw)).slice(0, 120));
        continue;
      }

      return reply({ ok: true, reply: (text || "Here are some courses that might fit.").slice(0, 1200), ids });
    } catch (e) {
      const msg = String(e && e.message ? e.message : e).slice(0, 160);
      console.error("find-my-fit", model, msg);
      debug.push(model + ": " + msg);
    }
  }

  return reply({ ok: false, error: "The assistant is unavailable right now.", debug }, 502);
}

export async function onRequest() {
  return reply({ ok: false, error: "Method not allowed." }, 405);
}
