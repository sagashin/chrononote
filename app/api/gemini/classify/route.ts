import {GoogleGenAI, Type} from '@google/genai';
import {NextRequest, NextResponse} from 'next/server';
import {
  DEFAULT_GEMINI_MODEL,
  MAX_NOTE_LENGTH,
  inferCategoryAndTagsLocal,
} from '@/lib/chrononote-data';

export async function POST(req: NextRequest) {
  let rawInputText = '';
  try {
    const body = await req.json();
    rawInputText =
      typeof body?.text === 'string'
        ? body.text.trim().slice(0, MAX_NOTE_LENGTH)
        : '';

    if (!rawInputText) {
      return NextResponse.json(
        {error: 'テキストが空です'},
        {status: 400}
      );
    }

    const fallback = inferCategoryAndTagsLocal(rawInputText);

    const headerKey = req.headers.get('x-gemini-api-key')?.trim() || '';
    const envKey =
      process.env.GEMINI_API_KEY &&
      process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
        ? process.env.GEMINI_API_KEY
        : '';
    const apiKey = headerKey || envKey;

    if (!apiKey) {
      return NextResponse.json({
        ...fallback,
        source: 'local-heuristic',
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const primaryModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    const candidateModels = Array.from(
      new Set([primaryModel, 'gemini-3.5-flash', 'gemini-3.5-flash-lite'])
    );

    let rawText: string | undefined;
    for (const modelName of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: `以下のユーザーの個人メモを分析し、最も適切な分野（仕事、アイデア、買い物、健康、学習、趣味、その他のいずれか1つ）、関連性の高い簡潔なタグ（2〜4個、#記号なし）、および1行の短いAIインサイトコメント（35文字以内）をJSONで出力してください。\n\nメモ内容: "${rawInputText}"`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                category: {
                  type: Type.STRING,
                  description:
                    '仕事、アイデア、買い物、健康、学習、趣味、その他 のいずれか1つ',
                },
                tags: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.STRING,
                  },
                  description: '2〜4個の短い日本語タグ（#を含めない）',
                },
                aiNote: {
                  type: Type.STRING,
                  description: 'メモに対する具体的で役立つ1行のインサイトや次の一手（35文字以内）',
                },
              },
              required: ['category', 'tags', 'aiNote'],
            },
          },
        });
        rawText = response.text?.trim();
        if (rawText) break;
      } catch (err) {
        console.warn(`Classify with model ${modelName} failed, trying fallback:`, err);
      }
    }

    if (!rawText) {
      return NextResponse.json({...fallback, source: 'fallback'});
    }

    const jsonCandidate =
      rawText.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim() || rawText;
    const parsed = JSON.parse(jsonCandidate);
    const validCategories = ['仕事', 'アイデア', '買い物', '健康', '学習', '趣味', 'その他'];
    const category = validCategories.includes(parsed.category)
      ? parsed.category
      : fallback.category;
    const tags =
      Array.isArray(parsed.tags) && parsed.tags.length > 0
        ? parsed.tags.map((t: string) => String(t).replace(/^[#＃]/, '').trim()).filter(Boolean).slice(0, 4)
        : fallback.tags;
    const aiNote =
      typeof parsed.aiNote === 'string' && parsed.aiNote.trim()
        ? parsed.aiNote.trim()
        : fallback.aiNote;

    return NextResponse.json({
      category,
      tags,
      aiNote,
      source: 'gemini',
    });
  } catch (error) {
    console.error('Classify API error:', error);
    const fallback = inferCategoryAndTagsLocal(rawInputText);
    return NextResponse.json(
      {
        ...fallback,
        source: 'fallback-on-error',
      },
      {status: 200}
    );
  }
}
