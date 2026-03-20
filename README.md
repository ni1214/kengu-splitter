# KENGU-SPLIT — 建具符号別 PDF 分割ツール

建具施工図の PDF を AI で自動解析し、建具符号ごとに PDF を分割するデスクトップアプリです。

## 必要環境

- **Windows 10 / 11 (64-bit)**
- **Node.js 18 以降** (https://nodejs.org/)
- **Visual C++ Build Tools** (canvas のネイティブコンパイルに必要)
  - [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) をインストールし、「C++ によるデスクトップ開発」を選択
- **Python 3.x** (node-gyp が利用)
  - `winget install Python.Python.3` でインストール可

## セットアップ

```bash
cd kengu-splitter
npm install
```

> `canvas` パッケージのネイティブコンパイルに数分かかる場合があります。

## 起動

```bash
npm start
```

## 使い方

1. **STEP 01** — 建具施工図 PDF をドロップまたはクリックして選択
2. **STEP 02** — AI モデルと API キーを設定
   - Gemini 系: [Google AI Studio](https://aistudio.google.com/app/apikey) で取得した API キーを入力
   - Claude: [Anthropic Console](https://console.anthropic.com/) で取得した API キーを入力
3. **▶ 実行ボタン** をクリック
4. 処理完了後、出力フォルダに PDF ファイルと ZIP が生成されます

## 出力ファイル

| ファイル名 | 内容 |
|---|---|
| `00_表紙.pdf` | 表紙ページ |
| `00_建具リスト表.pdf` | 建具一覧表ページ |
| `00_建具配置図.pdf` | 建具配置図ページ |
| `G2SD-4A.pdf` | 建具符号ごとの詳細図 |
| `99_不明.pdf` | AI が判定できなかったページ |
| `建具符号別_分割.zip` | 全ファイルをまとめた ZIP |

## AI モデルと処理速度

| モデル | 無料枠 RPM | 1ページあたり | 40ページの目安 |
|---|---|---|---|
| Gemini 2.5 Flash-Lite | 8 RPM | 8 秒 | 約 5 分 |
| Gemini 2.5 Flash | 4 RPM | 16 秒 | 約 11 分 |
| Gemini 2.5 Pro | 4 RPM | 16 秒 | 約 11 分 |
| Claude Sonnet 4 | — | 〜2 秒 | 約 1 分 |

## トラブルシューティング

**`canvas` のインストールに失敗する場合**

```bash
npm install --global windows-build-tools
npm install
```

または Visual C++ Build Tools を手動インストール後:
```bash
npm rebuild canvas
```

**429 エラー（レート制限）が続く場合**

Gemini 無料枠の 1 日クォータに達している可能性があります。翌日再試行するか、有料プランへの移行をご検討ください。

**途中でクラッシュした場合**

出力フォルダの `_kengu_progress.json` に途中結果が保存されています。同じ PDF を再選択すると「続きから再開」オプションが表示されます。

## パッケージング（配布用 exe 作成）

```bash
npm run build
```

`dist/` フォルダに Windows インストーラー (`.exe`) が生成されます。
