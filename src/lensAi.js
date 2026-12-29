// Lens photo search: sends a downscaled photo to Claude (Anthropic) with the user's own API key and gets back
// the motorcycle's make and model as structured JSON. The key never leaves this device except to Anthropic.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { readAiKey } from './aiKey.js';

export { readAiKey };

const Identification = z.object({
  is_motorcycle: z.boolean(),
  brand: z.string(),
  model: z.string(),
  year_from: z.number().int().nullable(),
  year_to: z.number().int().nullable(),
  confidence: z.enum(['high', 'medium', 'low']),
  alternatives: z.array(z.object({ brand: z.string(), model: z.string() })),
  note: z.string(),
});

const LANGUAGE_NAMES = { en: 'English', tr: 'Turkish', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', ru: 'Russian', ar: 'Arabic', zh: 'Chinese', ja: 'Japanese' };

// Large photos are resized so the request stays small and fast (the API does not need more than ~1568 px).
// Uses a plain <img> instead of createImageBitmap, which older iPhones (before iOS 15) do not have.
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
    img.src = url;
  });
}

export async function photoToJpeg(file, maxSide = 1568) {
  const img = await loadImage(file);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  return { preview: dataUrl, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
}

// Returns { ok: true, result } or { ok: false, error: 'key' | 'limit' | 'network' | 'refused' | 'other' }.
export async function identifyMotorcycle(base64, lang) {
  const apiKey = readAiKey();
  if (!apiKey) return { ok: false, error: 'nokey' };
  // The app runs on the user's own device with the user's own key, so a direct browser call is intended here.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
  try {
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(Identification) },
      system: 'You identify motorcycles in photos for a motorcycle encyclopedia app. Give the make and the exact model name as it is usually written in English (for example brand "Honda", model "CBR600RR"; brand "Ducati", model "Monster 900"). Use the production years of the generation you see, or null if unsure. If you cannot tell the exact model, give your best guess with low confidence and list up to three other likely models in alternatives. If the photo shows no motorcycle, set is_motorcycle to false and leave brand and model empty.',
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
          { type: 'text', text: `Which motorcycle is this? Write "note" in ${LANGUAGE_NAMES[lang] || 'English'}: one short sentence naming the visual details you used.` },
        ],
      }],
    });
    if (response.stop_reason === 'refusal') return { ok: false, error: 'refused' };
    if (!response.parsed_output) return { ok: false, error: 'other' };
    return { ok: true, result: response.parsed_output };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return { ok: false, error: 'key' };
    if (error instanceof Anthropic.RateLimitError) return { ok: false, error: 'limit' };
    if (error instanceof Anthropic.APIConnectionError) return { ok: false, error: 'network' };
    // A key without credit is answered with 400 and a "credit balance" message.
    if (error instanceof Anthropic.BadRequestError && /credit/i.test(error.message)) return { ok: false, error: 'limit' };
    return { ok: false, error: 'other' };
  }
}
