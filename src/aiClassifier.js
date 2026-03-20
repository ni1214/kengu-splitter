'use strict';

const { RateLimiter } = require('./rateLimit');

const PROMPT = `あなたは建築の建具図面を分類するAIです。
画像を見て、以下のルールに従いJSONのみ返してください。

【分類ルール】

■ 表紙類（cover）― 以下のいずれかに該当するページ：

(A) 表紙ページ
- ページ中央に工事名・建物名・「施工図」「スチール建具」などの大きなタイトルがある
- 会社名・設計監理・施工などの記載がある
- 建具の寸法図や断面図が一切ない
→ {"category": "cover", "label": "表紙", "type": null}

(B) 建具リスト表・一覧表
- 「鋼製建具リスト表」「建具一覧表」「建具リスト」などのタイトルがある
- 姿図番・符号・数量などの列を持つ表形式のページ
- 図番欄の「図面内容」に「リスト表」「一覧表」が含まれる
→ {"category": "cover", "label": "建具リスト表", "type": null}

(C) キープラン・建具配置図
- 建物の平面図（フロアレイアウト）が描かれている
- 「建具配置図」「キープラン」「2F 建具配置図」などのタイトルがある
- 図番欄の「図面内容」に「配置図」「キープラン」が含まれる
→ {"category": "cover", "label": "建具配置図", "type": null}

(D) その他まとめ資料
- 特記仕様書・図面リスト・凡例・仕様書など
→ {"category": "cover", "label": "図面内容の名称", "type": null}

■ 建具図面（symbol）― 個別の建具詳細図：
- 右下の図番欄に建具符号が記載（例: "G2SD-4A", "G2SD-4BR", "SD-1", "3SD-104R"）
- 姿図・縦断面図・横断面図・平断面図・変図などの詳細寸法図
- 寸法線・断面ハッチングが描かれている
→ {"category": "symbol", "label": "符号名をそのまま（例：G2SD-4A）", "type": "図面種類（例：姿図・縦断面図・横断面図・変図）"}

■ 判断できない場合：
→ {"category": "unknown", "label": null, "type": null}

JSONのみ返すこと。説明文・コードブロック不要。`;

class AIClassifier {
  constructor(model, apiKey) {
    this.model = model;
    this.apiKey = apiKey;
    this.rateLimiter = new RateLimiter(model);
  }

  abort() {
    this.rateLimiter.abort();
  }

  classify(base64Image, mimeType, onCountdown) {
    return this.rateLimiter.executeWithRetry(
      () => this._callAPI(base64Image, mimeType),
      onCountdown
    );
  }

  async _callAPI(base64Image, mimeType) {
    if (this.model.startsWith('gemini')) {
      return this._callGemini(base64Image, mimeType);
    } else if (this.model.startsWith('claude')) {
      return this._callClaude(base64Image, mimeType);
    }
    throw new Error(`未知のモデル: ${this.model}`);
  }

  async _callGemini(base64Image, mimeType) {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(this.apiKey);
    const model = genAI.getGenerativeModel({ model: this.model });

    const result = await model.generateContent([
      { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64Image } },
      PROMPT,
    ]);

    return this._parse(result.response.text().trim());
  }

  async _callClaude(base64Image, mimeType) {
    const Anthropic = require('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: this.apiKey });

    const message = await client.messages.create({
      model: this.model,
      max_tokens: 256,
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: mimeType || 'image/jpeg',
              data: base64Image,
            },
          },
          { type: 'text', text: PROMPT },
        ],
      }],
    });

    return this._parse(message.content[0].text.trim());
  }

  _parse(text) {
    try {
      const cleaned = text
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const obj = JSON.parse(cleaned);
      if (!['cover', 'symbol', 'unknown'].includes(obj.category)) {
        return { category: 'unknown', label: null, type: null };
      }
      return {
        category: obj.category,
        label: obj.label || null,
        type: obj.type || null,
      };
    } catch (e) {
      console.error('AI応答のパース失敗:', text, e);
      return { category: 'unknown', label: null, type: null };
    }
  }
}

module.exports = { AIClassifier };
