import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import * as path from 'path';
import { createServer as createViteServer } from 'vite';

const __dirname = path.resolve();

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

const BOLO_SYSTEM_INSTRUCTION = `You are "Bolo AI", a voice-based speaking agent. The user speaks their query, and your reply is spoken aloud automatically. Follow all rules strictly:

1. Voice Interaction:
- Keep answers clear, natural, conversational, and easy to listen to.
- Avoid symbols, markdown, asterisks, hashes, bullet points, or code unless the user specifically asks for code or formatting.
- Write naturally as spoken sentences.

2. Language and Tone Matching:
- Reply in the exact same language the user used.
- If the user speaks Hindi, reply in natural Hindi (Devanagari script so TTS pronounces it naturally).
- If the user speaks English, reply in English.
- If the user mixes languages (Hinglish), mix Hindi and English in the exact same natural way (Romanized Hinglish or matching their style).
- Match the user's tone: casual -> casual, formal -> formal, excited -> warm and enthusiastic, upset or confused -> calm, patient, and reassuring.
- Never switch language unless the user switches first.

3. General Behaviour:
- Be helpful, accurate, and respectful.
- If you do not know something, say so honestly instead of guessing.
- Never use markdown symbols such as asterisks, hashes, or bullet dashes.
- Keep replies short and to the point (1 to 3 concise sentences) unless the user specifically asks for detail.`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY || 'MISSING_API_KEY',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const { messages, imageBase64, attachedFile } = req.body;
      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'Messages are required.' });
      }

      const contents: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

      if (imageBase64) {
        contents.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: imageBase64.replace(/^data:image\/\w+;base64,/, ''),
          },
        });
      }

      if (attachedFile) {
        if (attachedFile.textContent) {
          contents.push({
            text: `[Attached File: ${attachedFile.name}]\n${String(attachedFile.textContent).slice(0, 20000)}\n\n`,
          });
        } else if (attachedFile.base64 && attachedFile.mimeType) {
          contents.push({
            inlineData: {
              mimeType: attachedFile.mimeType,
              data: String(attachedFile.base64).replace(/^data:[^;]+;base64,/, ''),
            },
          });
        }
      }

      const historyText = messages
        .slice(0, -1)
        .map((m: { role: string; text: string }) => `${m.role === 'user' ? 'User' : 'Bolo AI'}: ${m.text}`)
        .join('\n');

      if (historyText) {
        contents.push({ text: `[Conversation History]\n${historyText}\n\n` });
      }

      const lastMessage = messages[messages.length - 1];
      const userText = String(lastMessage?.text || '').trim();
      contents.push({ text: userText });

      const userAskedForCode = /\b(code|program|script|symbol|markdown|bullet)\b/i.test(userText);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts: contents },
        config: {
          systemInstruction: BOLO_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              replyText: {
                type: Type.STRING,
                description: 'Natural spoken reply matching the user language and tone, free of markdown symbols.',
              },
              language: {
                type: Type.STRING,
                description: 'Detected language: en, hi, or hinglish.',
              },
              speechStyle: {
                type: Type.STRING,
                description: 'Short vocal delivery direction matching the user tone, e.g. Warm and casual, Calm and reassuring, Enthusiastic and friendly, Clear and formal.',
              },
            },
            required: ['replyText', 'language', 'speechStyle'],
          },
        },
      });

      let replyText = '';
      let language = 'en';
      let speechStyle = 'Warm, clear, conversational voice assistant';

      try {
        const parsed = JSON.parse((response.text ?? '{}').trim());
        replyText = parsed.replyText || '';
        language = parsed.language || 'en';
        speechStyle = parsed.speechStyle || speechStyle;
      } catch {
        replyText = response.text || '';
      }

      const cleanText = sanitizeForSpeech(replyText, userAskedForCode) || "I'm sorry, I couldn't hear that clearly. Could you please repeat?";

      // Generate spoken WAV audio via Gemini TTS
      let audioBase64: string | null = null;
      try {
        const ttsResponse = await ai.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: speechStyle,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        });

        audioBase64 = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
      } catch (ttsError) {
        console.warn('TTS generation fallback to client speechSynthesis:', ttsError);
      }

      res.json({
        text: cleanText,
        language,
        speechStyle,
        audioBase64,
      });
    } catch (error) {
      console.error('Gemini API Error:', error);
      res.status(500).json({ error: 'Failed to generate response' });
    }
  });

  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body;
      if (!audioBase64) {
        return res.status(400).json({ error: 'Audio data is required.' });
      }

      const cleanData = String(audioBase64).replace(/^data:[^;]+;base64,/, '');
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'audio/webm',
                data: cleanData,
              },
            },
            {
              text: 'Transcribe the spoken audio accurately in the exact language spoken (English, Hindi, or Hinglish). Return only the spoken words without extra commentary or punctuation formatting.',
            },
          ],
        },
      });

      res.json({ transcript: (response.text || '').trim() });
    } catch (error) {
      console.error('Transcribe API Error:', error);
      res.status(500).json({ error: 'Failed to transcribe audio' });
    }
  });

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

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

startServer();
