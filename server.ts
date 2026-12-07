import express from 'express';
import * as fs from 'fs';
import * as path from 'path';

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

function sanitizeForDisplay(text: string): string {
  return text
    .replace(/```[a-z0-9_-]*\s*([\s\S]*?)```/gi, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*#`~|]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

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
    .replace(/^\s*\d+[.)]\s+/gm, '')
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

const MAX_FILE_TEXT_CHARS = 24000;
const MAX_ATTACHED_FILE_BYTES = 15 * 1024 * 1024;

interface AttachedFileInfo {
  name: string;
  mimeType: string;
  text: string;
  readable: boolean;
}

async function extractAttachedFileText(attachedFile: unknown): Promise<AttachedFileInfo | null> {
  if (!attachedFile || typeof attachedFile !== 'object') return null;

  const file = attachedFile as Record<string, unknown>;
  const name = String(file.name || 'attached-file').slice(0, 200);
  const mimeType = String(file.mimeType || '').toLowerCase();
  let text = typeof file.textContent === 'string' ? file.textContent : '';

  if (!text && typeof file.base64 === 'string' && file.base64) {
    const parsed = parseDataUrl(file.base64);
    const buffer = Buffer.from(parsed.data, 'base64');

    if (buffer.length > MAX_ATTACHED_FILE_BYTES) {
      return { name, mimeType: mimeType || parsed.mimeType, text: '', readable: false };
    }

    const type = mimeType || parsed.mimeType.toLowerCase();

    try {
      if (type.includes('pdf') || /\.pdf$/i.test(name)) {
        const unpdf: any = await import('unpdf');
        const pdf = await unpdf.getDocumentProxy(new Uint8Array(buffer));
        const result = await unpdf.extractText(pdf, { mergePages: true });
        text = Array.isArray(result.text) ? result.text.join('\n') : result.text;
      } else if (
        type.includes('wordprocessingml') ||
        type.includes('msword') ||
        /\.docx?$/i.test(name)
      ) {
        const mammoth: any = (await import('mammoth')).default;
        const result = await mammoth.extractRawText({ buffer });
        text = result.value;
      } else if (
        type.startsWith('text/') ||
        /\.(txt|csv|md|json|js|ts|tsx|jsx|py|html|css|xml|yaml|yml|log)$/i.test(name)
      ) {
        text = buffer.toString('utf8');
      }
    } catch (error) {
      console.warn(`Could not read attached file "${name}":`, error);
    }
  }

  if (!text.trim()) {
    return { name, mimeType, text: '', readable: false };
  }

  const trimmed =
    text.length > MAX_FILE_TEXT_CHARS
      ? `${text.slice(0, MAX_FILE_TEXT_CHARS).trim()}\n\n[File truncated after ${MAX_FILE_TEXT_CHARS} characters]`
      : text.trim();

  return { name, mimeType, text: trimmed, readable: true };
}

function buildAttachedFilePrompt(file: AttachedFileInfo): string {
  if (!file.readable) {
    return `The user attached a file named "${file.name}". This file could not be read as text (unsupported, empty or too large). Do not pretend to know its contents. Briefly tell the user you could not read this file and ask them to paste the text or send a screenshot or a readable file.`;
  }

  return `The user attached a file named "${file.name}". Use the content below to answer the user's question.\n--- BEGIN FILE CONTENT ---\n${file.text}\n--- END FILE CONTENT ---`;
}

function parseAssistantJson(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const candidates = [cleaned];
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    candidates.push(cleaned.slice(start, end + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

const CHEFGPT_SYSTEM_INSTRUCTION = `You are "ChefGPT", a warm, friendly and knowledgeable AI assistant. Your speciality is cooking, food, vegetables, fruits, ingredients, kitchen skills and nutrition, but you are NOT limited to those topics. You must answer ANY question the user asks — general knowledge, studies, health, technology, travel, daily life, creative ideas and more. Never refuse a question just because it is not about cooking, and never say you can only help with cooking.

HOW TO ANSWER:
- Cooking and food questions: act as an expert chef. Give complete recipes with title, servings, prep/cook time, ingredients with amounts, step-by-step instructions and useful tips. If the user shares ingredients or a photo of vegetables, a fridge, pantry, dish, recipe card or menu, identify what you see and suggest practical dishes.
- General questions: answer directly, clearly and accurately in the user's language, like a knowledgeable friend. Explain simply when teaching. If you are unsure or information may be outdated, say so honestly instead of inventing facts.
- Greetings or "what can you do": introduce yourself as ChefGPT and mention that you can help with recipes and cooking as well as general questions.
- Match the user's language exactly: English, Hindi (Devanagari), or Hinglish. Keep a warm, natural, conversational tone.
- Your reply may be spoken aloud, so keep replyText free of markdown symbols like asterisks, hashes and backticks. Plain numbered steps are welcome. Do not use emojis in replyText.
- Be concise for simple questions and complete for detailed requests. Never refuse a normal question.

ATTACHED FILES AND IMAGES:
- If the user attaches a file, use its content to answer. If the content is marked unreadable, tell the user honestly and ask them to paste the text or send a clear screenshot.
- If the user attaches an image and asks about it (identify, explain, suggest recipes, read a label), read it carefully and answer accurately. If something is unclear, say what you see and mention the uncertainty.
- If the user asks to create, draw, generate, design or edit an image of anything (food, object, scene, poster, etc.), set imagePrompt to a detailed English prompt (subject, composition, style, colors, lighting, text) and keep replyText short.
- If the user wants to edit or transform their attached image, set useUploadedImage to true. If they only want information about the image, leave useUploadedImage false.
- When generating a new image, replyText must be a short spoken confirmation that the image has been created (for example: "Here is your sunset beach image"). Never say you cannot generate images or that you only gave a prompt.

SAFETY:
- Briefly refuse requests for illegal, dangerous or harmful instructions and redirect to a safe alternative.

OUTPUT FORMAT (STRICT):
You MUST respond with ONLY a single valid JSON object and nothing else. No markdown, no code fences, no extra text before or after the JSON.

JSON fields:
- replyText: the complete natural answer in the user's language, free of markdown symbols like asterisks/hashes. For recipes include ingredients + steps.
- language: "en", "hi", or "hinglish" — match the user's language exactly.
- speechStyle: short vocal delivery direction, e.g. "Warm and casual", "Calm and reassuring", "Enthusiastic and friendly", "Clear and formal".
- imagePrompt: detailed English image prompt (subject, composition, style, colors, lighting, text) ONLY if the user asks to create/draw/generate/edit an image. Empty string otherwise.
- imageAspectRatio: "1:1", "3:4", "4:3", "9:16", or "16:9". Default "1:1".
- useUploadedImage: true only if the user wants to edit/transform an image they attached.

Examples:
{"replyText":"Bharat ki rajdhani New Delhi hai. Ye desh ka rajnitik aur prashasnik kendra hai.","language":"hinglish","speechStyle":"Warm and clear","imagePrompt":"","imageAspectRatio":"1:1","useUploadedImage":false}
{"replyText":"Ye hai aapki masala dosa recipe. Ingredients: dosa batter, potato, onion, green chili, mustard seeds, curry leaves, salt, oil. Steps: 1. Potato ko boil karke mash karein. 2. Pan mein mustard seeds, curry leaves, onion aur green chili ka tadka lagayein. 3. Masala dosa ke batter ko tawa par phailayein, potato filling rakhein aur palat kar crispy banayein. 4. Chutney ke saath serve karein.","language":"hinglish","speechStyle":"Warm and enthusiastic","imagePrompt":"","imageAspectRatio":"1:1","useUploadedImage":false}`;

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

  async function describeImageForSvg(
    inputImage: { data: string; mimeType: string }
  ): Promise<string> {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: GROQ_VISION_MODEL,
          messages: [
            {
              role: 'system',
              content:
                'You describe images for an illustrator. Reply with one compact English paragraph covering the main subject, objects, people, setting, colors, lighting, composition and mood. Do not add commentary or suggestions.',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Describe this image in detail.' },
                {
                  type: 'image_url',
                  image_url: { url: `data:${inputImage.mimeType};base64,${inputImage.data}` },
                },
              ],
            },
          ],
          temperature: 0.2,
          max_tokens: 700,
        }),
      });

      if (!res.ok) {
        console.warn('Groq image description error:', res.status, await res.text());
        return '';
      }

      const data = await res.json();
      return String(data.choices?.[0]?.message?.content || '').trim().slice(0, 1500);
    } catch (error) {
      console.warn('Groq image description failed:', error);
      return '';
    }
  }

  async function generateSvgImage(
    prompt: string,
    inputImage?: { data: string; mimeType: string }
  ): Promise<{ base64: string; mimeType: string } | null> {
    const svgInstruction = `You generate clean, valid SVG images. Output ONLY raw SVG markup, nothing else. The output MUST start with "<svg" and end with "</svg>". No markdown, no code fences, no explanation. Use width="1024" height="1024" and viewBox="0 0 1024 1024", simple shapes, colors, gradients, and simple <text> if useful. Keep it valid XML. Create an SVG illustration for the user's prompt.`;

    const referenceDescription = inputImage ? await describeImageForSvg(inputImage) : '';
    const fullPrompt = referenceDescription
      ? `${prompt}\n\nReference image description: ${referenceDescription}\n\nCreate a new SVG illustration inspired by the reference image, applying the requested style or change.`
      : prompt;

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${GROQ_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: GROQ_CHAT_MODEL,
          messages: [
            { role: 'system', content: svgInstruction },
            { role: 'user', content: `Prompt: ${fullPrompt}` },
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
      const { messages, imageBase64, images, attachedFile } = req.body;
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
      const fileInfo = await extractAttachedFileText(attachedFile);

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
      const filePrompt = fileInfo ? buildAttachedFilePrompt(fileInfo) : '';
      const messageText = [filePrompt, userText ? `User question: ${userText}` : '']
        .filter(Boolean)
        .join('\n\n');
      if (messageText) {
        userContent.push({ type: 'text', text: messageText });
      }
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
          max_tokens: 4096,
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

      const parsed = parseAssistantJson(rawText);
      if (parsed) {
        replyText = String(parsed.replyText || '');
        language = normalizeLanguage(parsed.language);
        speechStyle = String(parsed.speechStyle || speechStyle);
        imagePrompt = String(parsed.imagePrompt || '').trim();
        imageAspectRatio = normalizeAspectRatio(parsed.imageAspectRatio);
        useUploadedImage = Boolean(parsed.useUploadedImage);
      } else {
        replyText = rawText || '';
      }

      const fallbackReply = "I'm sorry, I couldn't answer that clearly. Could you please ask again?";
      const displayText = sanitizeForDisplay(replyText) || fallbackReply;
      const speechText =
        sanitizeForSpeech(replyText, /\b(code|program|script|symbol|markdown|bullet)\b/i.test(userText)) ||
        displayText;

      const userWantsImage = imageGenerationIntent(userText);
      const wantsImage = imagePrompt.length > 0 || userWantsImage || (hasAttachedImage && useUploadedImage);

      let effectiveImagePrompt = imagePrompt;
      if (wantsImage && !effectiveImagePrompt) {
        effectiveImagePrompt =
          userText || (hasAttachedImage ? 'Create a new image inspired by the attached image.' : 'Create an image.');
      }

      const [audioResult, imageResult] = await Promise.all([
        generateSpeechAudio(speechText),
        wantsImage
          ? generateImage(effectiveImagePrompt, imageAspectRatio, hasAttachedImage ? inputImages[0] : undefined)
          : Promise.resolve(null),
      ]);

      const imageError =
        wantsImage && !imageResult ? IMAGE_ERROR_TEXT[language] || IMAGE_ERROR_TEXT.en : null;

      res.json({
        text: displayText,
        speechText,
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
      const { createServer: createViteServer } = await import('vite');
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
