import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import SubjectInputs from './SubjectInputs';
import { Compass, Send, RotateCcw, Building2, GraduationCap } from 'lucide-react';

const PROVINCES = ['', 'Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'Northern Cape', 'North West', 'Western Cape'];
const MATHS_VARIANTS = ['Mathematics', 'Mathematical Literacy', 'Technical Mathematics'];
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'are', 'was', 'but', 'not', 'you', 'have', 'has', 'what', 'how', 'can', 'about', 'like', 'want', 'would', 'into', 'from', 'your', 'they', 'them', 'who', 'why', 'when', 'where', 'will', 'just', 'really', 'something', 'some', 'any', 'all', 'too', 'very', 'also', 'get', 'good', 'lot', 'more', 'much', 'been', 'does', 'did', 'dont', 'enjoy', 'interested', 'curious', 'good']);

const GREETING = {
  role: 'assistant',
  content: "Hi! Tell me about yourself in your own words: what you enjoy, what you're curious about, what you're good at. I'll suggest courses from this site and we can talk it through. Please don't share personal details like your name or phone number.",
};

const inputStyle = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '8px', border: '2px solid #111111', color: '#111111', background: '#ffffff', fontSize: '15px' };
const labelStyle = { display: 'block', fontSize: '14px', fontWeight: 700, marginBottom: '6px', color: '#111111' };

function words(text) {
  return (text.toLowerCase().match(/[a-z]+/g) || []).filter((w) => w.length > 2 && !STOP.has(w));
}

function searchable(c) {
  return [c.name, c.description, c.qualification_type, c.pathway_note, c.institution?.name, ...(c.career_tags || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function passes(course, { province, aps, subjects }) {
  if (province && course.institution?.province !== province) return false;

  if (aps && course.minimum_aps !== null && course.minimum_aps !== undefined) {
    if (Number(aps) < course.minimum_aps) return false;
  }

  if (subjects.length > 0 && course.subject_requirement && course.subject_requirement.length > 0) {
    const meets = (req) => {
      const s = subjects.find((x) => x.subjectName.toLowerCase() === req.subject_name.toLowerCase());
      return s && s.percentage >= req.minimum_percentage;
    };
    const mathsReqs = course.subject_requirement.filter((r) => MATHS_VARIANTS.includes(r.subject_name));
    const otherReqs = course.subject_requirement.filter((r) => !MATHS_VARIANTS.includes(r.subject_name));
    if (!otherReqs.every(meets)) return false;
    if (mathsReqs.length > 0 && !mathsReqs.some(meets)) return false;
  }
  return true;
}

function compact(c) {
  return {
    id: c.course_id,
    n: c.name,
    i: c.institution?.name || '',
    q: c.qualification_type || '',
    d: (c.description || '').slice(0, 140),
    t: (c.career_tags || []).join(', ').slice(0, 80),
  };
}

function CourseCard({ course }) {
  return (
    <div style={{ border: '2px solid #111111', borderRadius: '12px', padding: '12px 14px', marginTop: '8px', background: '#ffffff', textAlign: 'left' }}>
      <Link to={'/course/' + course.course_id} style={{ textDecoration: 'none' }}>
        <h3 style={{ margin: '0 0 4px 0', color: '#111111', fontSize: '16px' }}>{course.name}</h3>
      </Link>
      <p style={{ margin: 0, fontSize: '13px', color: '#555555', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <Building2 size={14} strokeWidth={2} /> {course.institution?.name}
        <span>&middot;</span>
        <GraduationCap size={14} strokeWidth={2} /> {course.qualification_type}
      </p>
    </div>
  );
}

export default function FindMyFit() {
  const [courses, setCourses] = useState([]);
  const [loadError, setLoadError] = useState(false);
  const [messages, setMessages] = useState([GREETING]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [province, setProvince] = useState('');
  const [aps, setAps] = useState('');
  const [subjects, setSubjects] = useState([]);
  const endRef = useRef(null);

  useEffect(() => {
    let alive = true;
    supabase
      .from('course')
      .select('*, institution(name, province), subject_requirement(subject_name, minimum_percentage)')
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setLoadError(true);
        else setCourses(data || []);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (messages.length > 1 && endRef.current) endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const byId = useMemo(() => new Map(courses.map((c) => [String(c.course_id), c])), [courses]);

  async function send(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    const next = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setLoading(true);

    const eligible = courses.filter((c) => passes(c, { province, aps, subjects }));
    const keywords = [...new Set(words(next.filter((m) => m.role === 'user').map((m) => m.content).join(' ')))];
    const scored = eligible
      .map((c) => {
        const hay = searchable(c);
        return { c, s: keywords.filter((k) => hay.includes(k)).length };
      })
      .sort((a, b) => b.s - a.s);
    const candidates = scored.slice(0, 30).map((x) => x.c);
    const keywordIds = scored.filter((x) => x.s > 0).slice(0, 5).map((x) => String(x.c.course_id));

    let result = null;
    if (candidates.length && navigator.onLine !== false) {
      try {
        const res = await fetch('/api/find-my-fit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: next.slice(-8).map(({ role, content }) => ({ role, content })),
            courses: candidates.map(compact),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) result = { content: data.reply, ids: data.ids || [] };
      } catch (err) {
        /* fall back to keyword matches below */
      }
    }

    if (!result) {
      if (!candidates.length) {
        result = { content: "I couldn't find a course on this site that fits your marks and province. Try widening them, or browse all courses.", ids: [] };
      } else if (keywordIds.length) {
        result = { content: "I can't reach the assistant right now, so here are matches based on your words.", ids: keywordIds };
      } else {
        result = { content: "I can't reach the assistant right now. Tell me a little more about what you enjoy and I'll look again.", ids: [] };
      }
    }

    setMessages([...next, { role: 'assistant', content: result.content, ids: result.ids }]);
    setLoading(false);
  }

  function reset() {
    setMessages([GREETING]);
    setInput('');
  }

  return (
    <div style={{ maxWidth: '720px', margin: '0 auto', padding: '20px 0' }}>
      <h1 style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
        <Compass size={26} strokeWidth={2} /> Find My Fit
      </h1>
      <p style={{ color: '#111111', marginBottom: '18px' }}>
        Chat about what you enjoy. Suggestions come only from courses entered on this site.
      </p>

      <details style={{ border: '2px solid #111111', borderRadius: '12px', padding: '10px 14px', marginBottom: '16px', textAlign: 'left' }}>
        <summary style={{ fontWeight: 700, cursor: 'pointer' }}>Add your marks and province (optional)</summary>
        <div style={{ marginTop: '14px', display: 'grid', gap: '14px' }}>
          <div>
            <label style={labelStyle}>Province</label>
            <select value={province} onChange={(e) => setProvince(e.target.value)} style={inputStyle}>
              {PROVINCES.map((p) => <option key={p} value={p}>{p || 'Any province'}</option>)}
            </select>
          </div>
          <div>
            <label style={labelStyle}>Overall APS score</label>
            <input type="number" min="0" max="49" value={aps} onChange={(e) => setAps(e.target.value)} placeholder="e.g. 32" style={inputStyle} />
          </div>
          <SubjectInputs subjects={subjects} onChange={setSubjects} />
        </div>
      </details>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {messages.map((m, i) => (
          <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '92%', textAlign: 'left' }}>
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '14px',
                border: '2px solid #111111',
                background: m.role === 'user' ? '#FFEE00' : '#ffffff',
                color: '#111111',
                fontSize: '15px',
                lineHeight: 1.5,
                overflowWrap: 'anywhere',
              }}
            >
              {m.content}
            </div>
            {(m.ids || []).map((id) => (byId.get(String(id)) ? <CourseCard key={id} course={byId.get(String(id))} /> : null))}
          </div>
        ))}
        {loading && (
          <div style={{ alignSelf: 'flex-start', padding: '10px 14px', border: '2px solid #111111', borderRadius: '14px', fontSize: '15px' }}>
            Thinking...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {loadError && (
        <p style={{ fontSize: '13px', color: '#a33' }}>Courses could not be loaded. Check your connection and refresh.</p>
      )}

      <form onSubmit={send} style={{ display: 'flex', gap: '12px', alignItems: 'flex-end', marginTop: '16px' }}>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) send(e);
          }}
          placeholder="e.g. I love solving puzzles and I'm curious how apps are made..."
          rows={2}
          style={{ ...inputStyle, resize: 'none', fontFamily: 'inherit', flex: 1, minWidth: 0 }}
        />
        <button
          type="submit"
          disabled={!input.trim() || loading || courses.length === 0}
          className="btn-primary"
          aria-label="Send"
          style={{
            flexShrink: 0,
            width: '48px',
            height: '48px',
            padding: 0,
            marginRight: '6px',
            marginBottom: '6px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Send size={20} strokeWidth={2} />
        </button>
      </form>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginTop: '12px', flexWrap: 'wrap' }}>
        <p style={{ fontSize: '12px', color: '#555555', textAlign: 'left', margin: 0, flex: '1 1 200px' }}>
          Based only on information entered on this site. Always confirm with the institution.
        </p>
        <button
          type="button"
          onClick={reset}
          style={{ flexShrink: 0, whiteSpace: 'nowrap', background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: '#111111', padding: '4px 0' }}
        >
          <RotateCcw size={14} strokeWidth={2} /> Start over
        </button>
      </div>
    </div>
  );
}
