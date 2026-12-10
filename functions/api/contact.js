const reply = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function onRequestPost({ request, env }) {
  if (!env.RESEND_API_KEY || !env.CONTACT_TO) {
    return reply({ ok: false, error: "Email is not set up yet." }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, error: "Invalid request." }, 400);
  }

  if (body.website) return reply({ ok: true });

  const category = String(body.category || "General feedback").trim().slice(0, 100);
  const message = String(body.message || "").trim().slice(0, 4000);
  const email = String(body.email || "").trim().slice(0, 200);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (!message) return reply({ ok: false, error: "Please write a message." }, 400);
  if (email && !validEmail) return reply({ ok: false, error: "Please check your email address." }, 400);

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.CONTACT_FROM || "Indlela2Tech <onboarding@resend.dev>",
      to: [env.CONTACT_TO],
      ...(validEmail ? { reply_to: email } : {}),
      subject: `Indlela2Tech: ${category}`.replace(/[\r\n]/g, " "),
      text: `Category: ${category}\nFrom: ${validEmail ? email : "Anonymous"}\n\n${message}`,
      html: `<p><b>Category:</b> ${esc(category)}<br><b>From:</b> ${validEmail ? esc(email) : "Anonymous"}</p><p>${esc(message).replace(/\n/g, "<br>")}</p>`,
    }),
  });

  return res.ok
    ? reply({ ok: true })
    : reply({ ok: false, error: "Could not send. Please try again later." }, 502);
}
