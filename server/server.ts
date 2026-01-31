import 'dotenv/config';
import express from 'express';
import OpenAI from 'openai';
import { validateChatRequest, validatePlanRequest } from './validators.ts';

const app = express();
app.use(express.json());

const port = process.env.PORT || 3001;

const apiKey = process.env.OPENAI_API_KEY || process.env.API_KEY;
if (!apiKey && process.env.NODE_ENV !== 'test') {
  console.warn('Warning: OPENAI_API_KEY not set. Set it before starting the server.');
}

// Use a mock deterministic client during tests to avoid real OpenAI calls.
let client: any;
if (process.env.NODE_ENV === 'test') {
  client = {
    chat: {
      completions: {
        // Support both non-streaming and streaming calls in tests.
        create: async ({ messages, stream }: any) => {
          const lastUser = messages && messages.length ? messages[messages.length - 1].content : '';

          // Clarifying question
          if (/ask exactly one concise clarifying question|clarifying question|Follow-up check/i.test(messages[0]?.content || '')) {
            if (stream) {
              async function* gen() {
                yield { choices: [{ delta: { content: 'Did you complete the small action? (Yes/No/Partially)' } }] };
              }
              return gen();
            }
            return { choices: [{ message: { content: 'Did you complete the small action? (Yes/No/Partially)' } }] };
          }

          // Decision JSON
          if (/Decide whether the action should be marked/i.test(lastUser)) {
            const json = JSON.stringify({ status: 'completed', reason: 'User indicated completion in follow-up.' });
            if (stream) {
              async function* gen() {
                // split the JSON into two chunks
                const half = Math.ceil(json.length / 2);
                yield { choices: [{ delta: { content: json.slice(0, half) } }] };
                yield { choices: [{ delta: { content: json.slice(half) } }] };
              }
              return gen();
            }
            return { choices: [{ message: { content: json } }] };
          }

          // Default mock summary
          const content = 'Summary: This is a mock summary.\nOptions:\n  A) Try option A: Do A.\n  B) Try option B: Do B.\nRecommended small action (<=10 min):\n  - Do a 5-minute breathing exercise.';
          if (stream) {
            async function* gen() {
              const parts = [content.slice(0, 30), content.slice(30, 80), content.slice(80)];
              for (const p of parts) {
                yield { choices: [{ delta: { content: p } }] };
              }
            }
            return gen();
          }
          return { choices: [{ message: { content } }] };
        }
      }
    }
  };
} else {
  client = new OpenAI({ apiKey });
}

app.post('/api/chat', async (req, res) => {
  try {
    if (!apiKey) {
      console.error('Chat endpoint called but OPENAI_API_KEY is not configured.');
      return res.status(500).json({ error: 'Server misconfiguration: OPENAI_API_KEY not set' });
    }

    const validation = validateChatRequest(req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: 'Invalid request', details: validation.error });
    }
    const { userMessage, history, context } = validation.value as any;

    const formattingInstruction = `\nPlease follow this exact output structure (plain text):\nSummary: (1-2 lines)\nOptions: (optional)\n  - If you have two distinct alternatives, list them as: A) Phrase: explanation and B) Phrase: explanation (each option must be formatted as 'phrase: one or two sentences explanation').\n  - If you have exactly one option, return a single line prefixed with 'Option: ' followed by 'Phrase: explanation'.\n  - If you have no alternatives, omit the Options section entirely.\nRecommended small action (<=10 min):\n  - Provide a single, concrete action the user can complete within ten minutes. Do NOT prefix this action with numbering (no leading '1.' or 'A)').\n\nImportant: The assistant must NOT include numbered list indices such as '1.' or '2.' anywhere in the response, and must NOT emit markdown heading markers like '###'. Remove any such markers before returning output.\n\nKeep language concise and actionable.\n`;

    const clarifyingInstruction = `\nYou are a coach: ask exactly one concise clarifying question about the user's request or context. Do NOT provide advice, options, or actions — only the single question.\nKeep the question focused and short.\n`;

    const systemContent = `${context?.systemInstruction || ''}\n${(req.body as any)?.clarifyOnly ? clarifyingInstruction : formattingInstruction}`;

    const messages = [
      { role: 'system', content: systemContent },
      ...(history || []).map((h: any) => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content })),
      { role: 'user', content: userMessage }
    ];

    let streamRequested = (req.body as any)?.stream ?? true;
    // In test mode, only enable streaming if the request explicitly sets `stream: true`.
    if (process.env.NODE_ENV === 'test') streamRequested = !!(req.body as any)?.stream;
    if (streamRequested) {
      try {
        const stream = await client.chat.completions.create({ model: 'gpt-4o-mini', messages, temperature: 0.8, stream: true });

        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        });

        let closed = false;
        req.on('close', () => { closed = true; });

        try {
          for await (const part of stream) {
            if (closed) break;
            const chunk = (part?.choices && part.choices[0] && (part.choices[0].delta?.content || part.choices[0].message?.content)) || part?.delta?.content || '';
            if (chunk) {
              res.write(`data: ${chunk.replace(/\n/g, '\\n')}\n\n`);
            }
          }
          if (!closed) {
            res.write('event: done\ndata: [DONE]\n\n');
            res.end();
          }
          return;
        } catch (streamErr) {
          console.error('Error while streaming to client:', streamErr);
        }
      } catch (apiErrStream) {
        console.error('OpenAI streaming error on /api/chat:', apiErrStream);
      }
    }

    let resp;
    try {
      resp = await client.chat.completions.create({ model: 'gpt-4o-mini', messages, temperature: 0.8 });
    } catch (apiErr) {
      console.error('OpenAI API error on /api/chat:', apiErr);
      const details = apiErr?.response?.data || apiErr?.message || String(apiErr);
      return res.status(502).json({ error: 'OpenAI API error', details });
    }

    let text = resp.choices?.[0]?.message?.content || '';
    // Server-side sanitization: remove numeric list indices and markdown heading markers
    try {
      text = String(text).replace(/\b\d+\.\s*/g, '').replace(/###/g, '').trim();
    } catch (e) {
      // ignore sanitization errors and fall back to original text
    }
    res.json({ text, streamed: !!streamRequested });
  } catch (err: any) {
    console.error('Chat endpoint error:', err);
    res.status(500).json({ error: err?.message || String(err) });
  }
});

app.post('/api/chat/stream', async (req, res) => {
  try {
    if (!apiKey) {
      console.error('Chat stream endpoint called but OPENAI_API_KEY is not configured.');
      return res.status(500).json({ error: 'Server misconfiguration: OPENAI_API_KEY not set' });
    }
    const validation = validateChatRequest(req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: 'Invalid request', details: validation.error });
    }
    const { userMessage, history, context } = validation.value as any;

    const systemContent = `${context?.systemInstruction || ''}\n`;
    const messages = [
      { role: 'system', content: systemContent },
      ...(history || []).map((h: any) => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content })),
      { role: 'user', content: userMessage }
    ];

    let resp;
    try {
      resp = await client.chat.completions.create({ model: 'gpt-4o-mini', messages, temperature: 0.8 });
    } catch (apiErr) {
      console.error('OpenAI API error on /api/chat/stream:', apiErr);
      const details = apiErr?.response?.data || apiErr?.message || String(apiErr);
      return res.status(502).json({ error: 'OpenAI API error', details });
    }

    const text = resp.choices?.[0]?.message?.content || '';

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });

    const chunkSize = 60;
    for (let i = 0; i < text.length; i += chunkSize) {
      const chunk = text.slice(i, i + chunkSize);
      res.write(`data: ${chunk.replace(/\n/g, '\\n')}\n\n`);
      await new Promise(r => setTimeout(r, 20));
    }
    res.write('event: done\ndata: [DONE]\n\n');
    res.end();
  } catch (err: any) {
    console.error('Chat stream endpoint error:', err);
    res.status(500).json({ error: err?.message || String(err) });
  }
});

app.post('/api/plan', async (req, res) => {
  try {
    const validation = validatePlanRequest(req.body);
    if (!validation.ok) {
      return res.status(400).json({ error: 'Invalid request', details: validation.error });
    }
    const { history, systemInstruction } = validation.value as any;
    const transcript = (history || []).map((m: any) => `${m.role}: ${m.content}`).join('\n');
    const prompt = `Based on the following coaching conversation, extract 3-5 concrete, actionable steps the user should take next. Return a JSON object exactly like {"actions": ["step1", "step2"]} and nothing else.\n\nCONVERSATION:\n${transcript}`;

    const resp = await client.chat.completions.create({ model: 'gpt-4o-mini', messages: [ { role: 'system', content: systemInstruction || '' }, { role: 'user', content: prompt } ], temperature: 0.2 });

    const text = resp.choices?.[0]?.message?.content || '';
    let actions: string[] = [];
    try {
      const parsed = JSON.parse(text);
      actions = parsed.actions || [];
    } catch (e) {
      const m = text.match(/\{[\s\S]*\}/);
      if (m) {
        try { const parsed2 = JSON.parse(m[0]); actions = parsed2.actions || []; } catch (_) { actions = []; }
      }
    }

    res.json({ actions });
  } catch (err: any) {
    console.error('Plan endpoint error:', err?.message || err);
    res.status(500).json({ error: err?.message || String(err) });
  }
});

// Helpful root route for quick debugging in dev
app.get('/', (req, res) => {
  res.type('text/html').send(`<html><body><h2>Lumina OpenAI Proxy</h2><p>This server provides API endpoints for the Lumina frontend.</p><ul><li><a href=\"/api/chat\">POST /api/chat</a> (JSON)</li><li><a href=\"/api/plan\">POST /api/plan</a> (JSON)</li></ul><p>Frontend dev server should run at <a href=\"http://localhost:3000\">http://localhost:3000</a>.</p></body></html>`);
});

export default app;
