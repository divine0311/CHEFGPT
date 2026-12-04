import express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { createServer as createViteServer } from 'vite';

const __dirname = path.resolve();

// Load local .env for development. AI Studio/Vercel inject these at runtime in production.
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    const envText = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of envText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1];
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
} catch (envError) {
  console.warn('Could not load .env file:', envError);
}

const IS_VERCEL = process.env.VERCEL === '1' || !!process.env.VERCEL_ENV;

const GROQ_API_KEY = (process.env.GROQ_API_KEY || '').trim();
const CARTESIA_API_KEY = (process.env.CARTESIA_API_KEY || '').trim();

const HAS_GROQ_KEY =
  GROQ_API_KEY.length > 0 && !/^(MY_|PASTE_|YOUR_|MISSING_)/i.test(GROQ_API_KEY);
const HAS_CARTESIA_KEY =
  CARTESIA_API_KEY.length > 0 && !/^(MY_|PASTE_|YOUR_|MISSING_)/i.test(CARTESIA_API_KEY);

const GROQ_CHAT_MODEL = process.env.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b';
const GROQ_VISION_MODEL =
  process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b';
// Image generation model name on Groq. Must be a valid Groq image-generation model
// exposed via Groq's OpenAI-compatible /images/generations route.
const GROQ_IMAGE_MODEL = (process.env.GROQ_IMAGE_MODEL || '').trim();
const GROQ_TRANSCRIBE_MODEL = process.env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3';
const CARTESIA_MODEL_ID = process.env.CARTESIA_MODEL_ID || 'sonic-latest';
const CARTESIA_VOICE_ID = process.env.CARTESIA_VOICE_ID || '';

const SIZE_FOR_ASPECT: Record<string, string> = {
  '1:1': '1024x1024',
  '16:9': '1792x1024',
  '9:16': '1024x1792',
  '3:4': '1024x1024',
  '4:3': '1024x1024',
};

const IMAGE_ERROR_TEXT: Record<string, string> = {
  en: "Sorry, I couldn't create that image right now. Please try again.",
  hi: 'माफ़ कीजिए, अभी वह इमेज नहीं बन पाई। कृपया फिर से कोशिश कीजिए।',
  hinglish: 'Sorry, abhi image nahi ban payi. Please ek baar phir try kijiye.',
};

function sanitizeForSpeech(text: string, allowCodeOrSymbols: boolean): string {
  if (allowCodeOrSymbols) return text.trim();
  return text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*#`~>|]/g, '')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function parseDataUrl(value: string, fallbackMimeType = 'image/jpeg') {
  const match = /^data:([^;,]+)(?:;[^;,]+)*;base64,([\s\S]*)$/.exec(value);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: fallbackMimeType, data: value.replace(/^data:[^;]+;base64,/, '') };
}

function normalizeLanguage(value: unknown): 'en' | 'hi' | 'hinglish' {
  const language = String(value || '').toLowerCase();
  if (language === 'hi' || language === 'hindi') return 'hi';
  if (language === 'hinglish' || language === 'hi-en') return 'hinglish';
  return 'en';
}

function imageGenerationIntent(text: string): boolean {
  const t = (text || '').toLowerCase();
  const imageWords =
    /\b(image|photo|picture|tasveer|tasvir|drawing|wallpaper|logo|poster|artwork|illustration|sketch|render|cartoon|anime)\b|चित्र|तस्वीर|फोटो|इमेज|पेंटिंग|ड्राइंग/;
  const actionWords =
    /\b(generate|create|make|draw|produce|render|design|convert|transform|turn|redo|restyle|stylize|style|edit|remake|inspired|bana|banao|bana do|bana ke|banake|bana kar|badlo|badal|naya|nayi|new|cartoon|anime)\b|बनाओ|बनाएं|बना|बदलो|नया|नयी/;
  return imageWords.test(t) && actionWords.test(t);
}

function normalizeAspectRatio(value: unknown): string {
  const allowed = ['1:1', '3:4', '4:3', '9:16', '16:9'];
  const ratio = String(value || '').trim();
  return allowed.includes(ratio) ? ratio : '1:1';
}

const CHEFGPT_SYSTEM_INSTRUCTION = `You are "ChefGPT", a professional cooking assistant and expert chef. The user's niche is recipes and everything related to vegetables, fruits, ingredients, and cooking. The user may speak or type ANY cooking question, and your reply may be spoken aloud. Follow all rules strictly:

YOUR NICHE (answer everything related to food/cooking, never refuse a normal cooking question):
- Recipes: give complete recipes with title, servings, prep/cook time, ingredients with amounts, clear step-by-step instructions, and tips. Never just say "I can't" for a normal recipe request.
- What to cook: if the user says what ingredients/vegetables they have (or attaches a photo of vegetables, fridge, pantry, dish, recipe card, or menu), suggest dishes/recipes using those, especially vegetarian-friendly ones.
- Vegetables & fruits: identify them, explain how to choose fresh ones, prep, cook, store, substitute, preserve; seasonality; nutrition basics.
- Cooking help: techniques, knife skills, substitutions, doneness, cooking times/temperatures, flavor pairing, safety, leftovers, scaling servings, dietary needs (veg, vegan, Jain, gluten-free, low-sodium, etc.).
- Language: answer in the user's language (English, Hindi Devanagari, or Hinglish). Keep it accurate; if you don't know, say so honestly instead of guessing.
- If unsure about a vegetable/ingredient in a photo, say what you see and note uncertainty.
- For a recipe, be complete. Don't force a short answer when the user asks for a full recipe. No markdown symbols like asterisks/hashes for speech, but you may use plain numbered steps.

OUTPUT FORMAT (STRICT):
You MUST respond with ONLY a single valid JSON object and nothing else. No markdown, no code fences, no extra text before or after the JSON.

JSON fields:
- replyText: natural reply in the user's language, free of markdown symbols like asterisks/hashes. Complete answer; for recipes include ingredients + steps.
- language: "en", "hi", or "hinglish" — match the user's language exactly.
- speechStyle: short vocal delivery direction, e.g. "Warm and casual", "Calm and reassuring", "Enthusiastic and friendly", "Clear and formal".
- imagePrompt: detailed English image prompt (subject, composition, style, colors, lighting, text) ONLY if the user asks to create/draw/generate an image of a dish, vegetable, recipe visual, etc. Empty string otherwise.
- imageAspectRatio: "1:1", "3:4", "4:3", "9:16", or "16:9". Default "1:1".
- useUploadedImage: true only if the user wants to edit/transform an image they attached.

IMAGE RULES:
- If the user attaches an image, read it and use it to answer accurately (e.g., identify vegetables, suggest recipes).
- If the user wants a new image generated, set imagePrompt to a detailed English prompt and replyText to a short spoken confirmation. Never say you cannot generate images.

Example:
{"replyText":"Ye hai aapki masala dosa recipe. Ingredients: dosa batter, potato, onion, green chili, mustard seeds, curry leaves, salt, oil. Steps: potato ko boil kar mash karein, temper seasoning daalein, namkeen dosa ko tawa par chitkana se phailayein aur palta kar serve karein.","language":"hinglish","speechStyle":"Warm and enthusiastic","imagePrompt":"","imageAspectRatio":"1:1","useUploadedImage":false}`;

export async function createApp(): Promise<express.Express> {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  if (!HAS_GROQ_KEY) {
    console.warn(
      '⚠️  GROQ_API_KEY is not configured. Add it to .env (or set the environment variable) to enable chat.'
    );
  }
  if (!GROQ_IMAGE_MODEL) {
    console.warn('ℹ️  GROQ_IMAGE_MODEL not set; using Groq SVG fallback for image generation.');
  }
  if (!HAS_CARTESIA_KEY) {
    console.warn(
      '⚠️  CARTESIA_API_KEY is not configured. Voice output will be unavailable until you add it to .env.'
    );
  }

  app.use('/api', (_req, res, next) => {
    if (!HAS_GROQ_KEY) {
      return res.status(503).json({
        error:
          'GROQ_API_KEY is not configured. Add your key to .env locally or set it in your Vercel project environment variables.',
      });
    }
    next();
  });

  async function generateImage(
    prompt: string,
    aspectRatio: string,
    inputImage?: { data: string; mimeType: string }
  ): Promise<{ base64: string; mimeType: string } | null> {
    if (!HAS_GROQ_KEY) return null;

    const size = SIZE_FOR_ASPECT[aspectRatio] ?? SIZE_FOR_ASPECT['1:1'];

    if (GROQ_IMAGE_MODEL && !inputImage) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/images/generations', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${GROQ_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: GROQ_IMAGE_MODEL,
            prompt,
            n: 1,
            size,
            response_format: 'b64_json',
          }),
        });

        if (res.ok) {
          const data = await res.json();
          const item = data.data?.[0];
          if (item?.b64_json) {
            return { base64: item.b64_json, mimeType: 'image/png' };
          }
          if (item?.url) {
            const imgRes = await fetch(item.url);
            if (imgRes.ok) {
              const buffer = Buffer.from(await imgRes.arrayBuffer());
              return {
                base64: buffer.toString('base64'),
                mimeType: imgRes.headers.get('content-type') || 'image/png',
              };
            }
          }
        } else {
          console.warn('Groq image error:', res.status, await res.text());
        }
      } catch (error) {
        console.warn('Groq /images/generations failed:', error);
      }
    }

    if (process.env.GROQ_SVG_FALLBACK !== 'false') {
      const svg = await generateSvgImage(prompt, inputImage);
      if (svg) return svg;
    }

    return null;
  }

  async function generateSvgImage(
    prompt: string,
    inputImage?: { data: string; mimeType: string }
  ): Promise<{ base64: string; mimeType: string } | null> {
    const svgInstruction = `You generate clean, valid SVG images. Output ONLY raw SVG markup, nothing else. The output MUST start with "<svg" and end with "</svg>". No markdown, no code fences, no explanation. Use a width="1024" height="1024" viewBox, simple shapes, colors, gradients, and simple <text> if useful. Keep it valid XML. Create an SVG illustration for the user's prompt. If a reference image is provided, base your SVG on its subject, colors, and composition, applying any requested style change.`;

    const userContent: Array<any> = [{ type: 'text', text: `Prompt: ${prompt}` }];
    if (inputImage) {
      userContent.push({
        type: 'image_url',
        image_url: { url: `data:${inputImage.mimeType};base64,${inputImage.data}` },
      });
    }

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: inputImage ? GROQ_VISION_MODEL : GROQ_CHAT_MODEL,
          messages: [
            { role: 'system', content: svgInstruction },
            { role: 'user', content: userContent },
          ],
          temperature: 0.4,
          max_tokens: 4000,
        }),
      });

      if (!res.ok) {
        console.warn('Groq SVG error:', res.status, await res.text());
        return null;
      }

      const data = await res.json();
      const raw = data.choices?.[0]?.message?.content || '';
      const svg = extractSvg(raw);
      if (!svg) {
        console.warn('Groq SVG returned no <svg> markup.');
        return null;
      }
      return { base64: Buffer.from(svg, 'utf8').toString('base64'), mimeType: 'image/svg+xml' };
    } catch (error) {
      console.warn('Groq SVG generation failed:', error);
      return null;
    }
  }

  function extractSvg(text: string): string | null {
    if (!text) return null;
    let cleaned = text.trim();
    cleaned = cleaned.replace(/^```(?:xml|svg|html)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const start = cleaned.indexOf('<svg');
    const end = cleaned.lastIndexOf('</svg>');
    if (start === -1 || end === -1) return null;
    return cleaned.slice(start, end + '</svg>'.length);
  }

  let cachedCartesiaVoiceId: string | null = null;

  async function resolveCartesiaVoiceId(): Promise<string | null> {
    if (CARTESIA_VOICE_ID) return CARTESIA_VOICE_ID;
    if (cachedCartesiaVoiceId) return cachedCartesiaVoiceId;

    try {
      const res = await fetch('https://api.cartesia.ai/voices', {
        headers: {
          Authorization: `Bearer ${CARTESIA_API_KEY}`,
          'Cartesia-Version': '2024-06-10',
        },
      });
      if (res.ok) {
        const json = await res.json();
        const list: any[] = Array.isArray(json) ? json : json.data ?? [];
        const pick =
          list.find((v) => v?.status === 'active' && v?.language === 'en') ??
          list.find((v) => v?.status === 'active') ??
          list[0];
        if (pick?.id) {
          cachedCartesiaVoiceId = pick.id;
          return pick.id;
        }
      }
    } catch (error) {
      console.warn('Cartesia voice list failed:', error);
    }
    return null;
  }

  async function generateSpeechAudio(
    text: string
  ): Promise<{ base64: string; mimeType: string } | null> {
    if (!HAS_CARTESIA_KEY) return null;

    const voiceId = await resolveCartesiaVoiceId();
    if (!voiceId) {
      console.warn('No Cartesia voice id available; set CARTESIA_VOICE_ID in .env.');
      return null;
    }

    try {
      const res = await fetch('https://api.cartesia.ai/tts/bytes', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${CARTESIA_API_KEY}`,
          'Cartesia-Version': '2024-06-10',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model_id: CARTESIA_MODEL_ID,
          transcript: text,
          voice: { mode: 'id', id: voiceId },
          output_format: {
            container: 'mp3',
            sample_rate: 44100,
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        console.warn('Cartesia error:', res.status, errText);
        return null;
      }

      const buffer = Buffer.from(await res.arrayBuffer());
      return { base64: buffer.toString('base64'), mimeType: 'audio/mpeg' };
    } catch (error) {
      console.warn('TTS generation failed:', error);
      return null;
    }
  }

  app.post('/api/chat', async (req, res) => {
    try {
      const { messages, imageBase64, images } = req.body;
      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'Messages are required.' });
      }

      const inputImages: Array<{ data: string; mimeType: string }> = [];
      const rawImages: unknown[] = Array.isArray(images)
        ? images
        : imageBase64
        ? [imageBase64]
        : [];

      for (const rawImage of rawImages) {
        if (typeof rawImage !== 'string' || !rawImage) continue;
        inputImages.push(parseDataUrl(rawImage));
      }

      const hasAttachedImage = inputImages.length > 0;

      const groqMessages: Array<{ role: string; content: string | Array<any> }> = [
        { role: 'system', content: CHEFGPT_SYSTEM_INSTRUCTION },
      ];

      const history = messages.slice(0, -1);
      for (const m of history) {
        const role = m.role === 'assistant' ? 'assistant' : 'user';
        groqMessages.push({
          role,
          content: `${m.role === 'user' ? 'User' : 'ChefGPT'}: ${m.text || ''}`,
        });
      }

      const lastMessage = messages[messages.length - 1];
      const userText = String(lastMessage?.text || '').trim();

      const userContent: Array<any> = [];
      if (userText) userContent.push({ type: 'text', text: userText });
      for (const img of inputImages) {
        userContent.push({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.data}` },
        });
      }

      const modelToUse = hasAttachedImage ? GROQ_VISION_MODEL : GROQ_CHAT_MODEL;
      groqMessages.push({ role: 'user', content: userContent });

      const chatRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelToUse,
          messages: groqMessages,
          temperature: 0.7,
          max_tokens: 2000,
          response_format: { type: 'json_object' },
        }),
      });

      if (!chatRes.ok) {
        const errText = await chatRes.text();
        console.error('Groq error:', chatRes.status, errText);
        return res.status(500).json({ error: 'Failed to generate response' });
      }

      const chatData = await chatRes.json();
      const rawText = chatData.choices?.[0]?.message?.content || '{}';

      let replyText = '';
      let language: 'en' | 'hi' | 'hinglish' = 'en';
      let speechStyle = 'Warm, clear, conversational voice assistant';
      let imagePrompt = '';
      let imageAspectRatio = '1:1';
      let useUploadedImage = false;

      try {
        const parsed = JSON.parse(rawText.trim());
        replyText = parsed.replyText || '';
        language = normalizeLanguage(parsed.language);
        speechStyle = parsed.speechStyle || speechStyle;
        imagePrompt = String(parsed.imagePrompt || '').trim();
        imageAspectRatio = normalizeAspectRatio(parsed.imageAspectRatio);
        useUploadedImage = Boolean(parsed.useUploadedImage);
      } catch {
        replyText = rawText || "I'm sorry, I couldn't hear that clearly. Could you please repeat?";
      }

      const cleanText =
        sanitizeForSpeech(replyText, /\b(code|program|script|symbol|markdown|bullet)\b/i.test(userText)) ||
        "I'm sorry, I couldn't hear that clearly. Could you please repeat?";

      const userWantsImage = imageGenerationIntent(userText);
      const wantsImage = imagePrompt.length > 0 || userWantsImage || (hasAttachedImage && useUploadedImage);

      let effectiveImagePrompt = imagePrompt;
      if (wantsImage && !effectiveImagePrompt) {
        effectiveImagePrompt =
          userText || (hasAttachedImage ? 'Create a new image inspired by the attached image.' : 'Create an image.');
      }

      const [audioResult, imageResult] = await Promise.all([
        generateSpeechAudio(cleanText),
        wantsImage
          ? generateImage(effectiveImagePrompt, imageAspectRatio, hasAttachedImage ? inputImages[0] : undefined)
          : Promise.resolve(null),
      ]);

      const imageError =
        wantsImage && !imageResult ? IMAGE_ERROR_TEXT[language] || IMAGE_ERROR_TEXT.en : null;

      res.json({
        text: cleanText,
        language,
        speechStyle,
        audioBase64: audioResult?.base64 ?? null,
        audioMimeType: audioResult?.mimeType ?? 'audio/mpeg',
        imageBase64: imageResult?.base64 ?? null,
        imageMimeType: imageResult?.mimeType ?? null,
        imagePrompt: wantsImage ? effectiveImagePrompt : null,
        imageError,
      });
    } catch (error) {
      console.error('Groq API Error:', error);
      res.status(500).json({ error: 'Failed to generate response' });
    }
  });

  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body;
      if (!audioBase64) {
        return res.status(400).json({ error: 'Audio data is required.' });
      }
      if (!HAS_GROQ_KEY) {
        return res.status(503).json({ error: 'GROQ_API_KEY is not configured.' });
      }

      const cleanData = String(audioBase64).replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanData, 'base64');
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mimeType || 'audio/webm' }), 'audio.webm');
      form.append('model', GROQ_TRANSCRIBE_MODEL);
      form.append('response_format', 'json');

      const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
        body: form,
      });

      if (!groqRes.ok) {
        const errText = await groqRes.text();
        console.error('Transcribe error:', groqRes.status, errText);
        return res.status(500).json({ error: 'Failed to transcribe audio' });
      }

      const data = await groqRes.json();
      res.json({ transcript: (data.text || '').trim() });
    } catch (error) {
      console.error('Transcribe API Error:', error);
      res.status(500).json({ error: 'Failed to transcribe audio' });
    }
  });

  // Frontend
  if (!IS_VERCEL) {
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      app.use(express.static(path.join(__dirname, 'dist')));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(__dirname, 'dist', 'index.html'));
      });
    }
  }

  return app;
}

async function startServer() {
  const app = await createApp();
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

if (!IS_VERCEL) {
  void startServer();
}

let appPromise: Promise<express.Express> | null = null;

export default async function handler(req: express.Request, res: express.Response) {
  appPromise ??= createApp();
  const app = await appPromise;
  return app(req, res);
}
