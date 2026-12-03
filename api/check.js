// POST /api/check
//   { images: [{ base64, mediaType }] }                 → read + judge in one request (local server, small uploads)
//   { images: [one image], extractOnly: true }         → read one photo or tile, return { part }
//   { parts: [reading, …] }                             → merge readings from extractOnly calls and judge
//   { sample: true }                                    → judge the built-in sample label
//   alternatePanel?: boolean applies to the judging modes.
// Works as a Vercel serverless function and in the local server (server.js).
import { loadRules } from '../lib/rules.js';
import { evaluate } from '../lib/evaluate.js';
import { extractLabel, extractPart, mergeLabels, MissingKeyError, SAMPLE_LABEL } from '../lib/extract.js';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_IMAGES = 5;
const MAX_PARTS = 60; // 5 photos × (overview + up to 9 tiles), with room to spare

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});
  try {
    let label;
    if (body.sample) label = SAMPLE_LABEL;
    else if (Array.isArray(body.parts)) {
      if (!body.parts.length || body.parts.length > MAX_PARTS) return res.status(400).json({ error: '읽은 결과가 없어요. 다시 시도해 주세요.' });
      label = mergeLabels(body.parts);
    } else {
      const images = Array.isArray(body.images) ? body.images : [];
      if (!images.length || images.some((i) => !i.base64 || !ALLOWED.includes(i.mediaType))) {
        return res.status(400).json({ error: 'JPG, PNG, WEBP 이미지를 올려 주세요.' });
      }
      if (body.extractOnly) {
        if (images.length !== 1) return res.status(400).json({ error: '한 번에 한 장씩 읽어요.' });
        return res.status(200).json({ part: await extractPart(images[0]) });
      }
      if (images.length > MAX_IMAGES) return res.status(400).json({ error: `사진은 ${MAX_IMAGES}장까지 올릴 수 있어요.` });
      label = await extractLabel({ images });
    }
    const rules = loadRules({ region: 'US', category: 'supplement' });
    const result = evaluate(label, rules, { alternatePanel: !!body.alternatePanel });
    return res.status(200).json({ label, ...result, sample: !!body.sample });
  } catch (err) {
    if (err instanceof MissingKeyError) {
      return res.status(503).json({ error: '서버에 ANTHROPIC_API_KEY가 없어서 사진을 읽을 수 없어요. 샘플 라벨로 먼저 해보세요.' });
    }
    console.error(err);
    return res.status(500).json({ error: '라벨을 읽는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' });
  }
}
