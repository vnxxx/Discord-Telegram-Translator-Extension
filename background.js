const DEFAULT_SETTINGS = {
  targetLanguage: "vi",
  sourceLanguage: "auto",
  provider: "google",
  autoTranslate: false,
  showOriginalOnHover: true,
  libreEndpoint: "https://libretranslate.com",
  libreApiKey: "",
  myMemoryEmail: ""
};

const GOOGLE_CHUNK_LIMIT = 3900;
const LIBRE_CHUNK_LIMIT = 4500;
const MAX_TOTAL_CHARS = 12000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
    chrome.storage.sync.set({ ...DEFAULT_SETTINGS, ...stored });
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "TRANSLATE_TEXT") {
    return undefined;
  }

  handleTranslate(message)
    .then((payload) => sendResponse({ ok: true, ...payload }))
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      });
    });

  return true;
});

async function handleTranslate(message) {
  const text = normalizeText(message.text);
  if (!text) {
    throw new Error("Tin nhan khong co noi dung de dich.");
  }

  if (text.length > MAX_TOTAL_CHARS) {
    throw new Error(`Tin nhan qua dai de dich (${text.length}/${MAX_TOTAL_CHARS} ky tu).`);
  }

  const settings = await getSettings();
  const provider = message.provider || settings.provider || DEFAULT_SETTINGS.provider;
  const targetLanguage =
    message.targetLanguage || settings.targetLanguage || DEFAULT_SETTINGS.targetLanguage;
  const sourceLanguage =
    message.sourceLanguage || settings.sourceLanguage || DEFAULT_SETTINGS.sourceLanguage;

  if (!targetLanguage) {
    throw new Error("Chua chon ngon ngu dich.");
  }

  if (isExplicitSameLanguage(sourceLanguage, targetLanguage, text)) {
    return createSameLanguageResult(text, {
      detectedLanguage: sourceLanguage,
      provider
    });
  }

  if (provider === "libre") {
    return translateWithLibre(text, {
      targetLanguage,
      sourceLanguage,
      endpoint: settings.libreEndpoint,
      apiKey: settings.libreApiKey
    });
  }

  if (provider === "mymemory") {
    return translateWithMyMemory(text, {
      targetLanguage,
      sourceLanguage,
      email: settings.myMemoryEmail
    });
  }

  return translateWithGoogle(text, { targetLanguage, sourceLanguage });
}

function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
      resolve({ ...DEFAULT_SETTINGS, ...stored });
    });
  });
}

function normalizeText(text) {
  return String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

async function translateWithGoogle(text, { targetLanguage, sourceLanguage }) {
  const chunks = chunkText(text, GOOGLE_CHUNK_LIMIT);
  const translations = [];
  let detectedLanguage = sourceLanguage;

  for (const chunk of chunks) {
    const url = new URL("https://translate.googleapis.com/translate_a/single");
    url.searchParams.set("client", "gtx");
    url.searchParams.set("sl", sourceLanguage || "auto");
    url.searchParams.set("tl", targetLanguage);
    url.searchParams.set("dt", "t");
    url.searchParams.set("q", chunk);

    const response = await fetch(url.toString());
    if (!response.ok) {
      throw new Error(`Google Translate tra ve HTTP ${response.status}.`);
    }

    const data = await response.json();
    const translatedChunk = Array.isArray(data?.[0])
      ? data[0].map((part) => part?.[0] || "").join("")
      : "";

    if (!translatedChunk) {
      throw new Error("Khong doc duoc ket qua tu Google Translate.");
    }

    translations.push(translatedChunk);
    detectedLanguage = data?.[2] || detectedLanguage || "auto";
  }

  if (shouldSkipSameLanguage(text, detectedLanguage, targetLanguage)) {
    return createSameLanguageResult(text, {
      detectedLanguage,
      provider: "google"
    });
  }

  return {
    translatedText: translations.join("\n"),
    detectedLanguage,
    provider: "google"
  };
}

async function translateWithLibre(text, { targetLanguage, sourceLanguage, endpoint, apiKey }) {
  const baseUrl = normalizeEndpoint(endpoint);
  const chunks = chunkText(text, LIBRE_CHUNK_LIMIT);
  const translations = [];
  let detectedLanguage = sourceLanguage || "auto";

  for (const chunk of chunks) {
    const payload = {
      q: chunk,
      source: sourceLanguage && sourceLanguage !== "auto" ? mapLibreCode(sourceLanguage) : "auto",
      target: mapLibreCode(targetLanguage),
      format: "text"
    };

    if (apiKey) {
      payload.api_key = apiKey;
    }

    const response = await fetch(`${baseUrl}/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      throw new Error(`LibreTranslate tra ve HTTP ${response.status}.`);
    }

    const data = await response.json();
    if (!data?.translatedText) {
      throw new Error("Khong doc duoc ket qua tu LibreTranslate.");
    }

    detectedLanguage =
      data?.detectedLanguage?.language ||
      data?.detectedLanguage ||
      detectedLanguage ||
      "auto";
    translations.push(data.translatedText);
  }

  if (shouldSkipSameLanguage(text, detectedLanguage, targetLanguage)) {
    return createSameLanguageResult(text, {
      detectedLanguage,
      provider: "libre"
    });
  }

  return {
    translatedText: translations.join("\n"),
    detectedLanguage,
    provider: "libre"
  };
}

async function translateWithMyMemory(text, { targetLanguage, sourceLanguage, email }) {
  if (!sourceLanguage || sourceLanguage === "auto") {
    throw new Error("MyMemory can chon ngon ngu goc, khong ho tro auto trong extension nay.");
  }

  const chunks = chunkText(text, 450);
  const translations = [];

  for (const chunk of chunks) {
    const url = new URL("https://api.mymemory.translated.net/get");
    url.searchParams.set("q", chunk);
    url.searchParams.set("langpair", `${mapMyMemoryCode(sourceLanguage)}|${mapMyMemoryCode(targetLanguage)}`);
    if (email) {
      url.searchParams.set("de", email);
    }

    const response = await fetch(url.toString());
    if (!response.ok) {
      throw new Error(`MyMemory tra ve HTTP ${response.status}.`);
    }

    const data = await response.json();
    const translated = data?.responseData?.translatedText;
    if (!translated) {
      throw new Error("Khong doc duoc ket qua tu MyMemory.");
    }

    translations.push(translated);
  }

  return {
    translatedText: translations.join("\n"),
    detectedLanguage: sourceLanguage,
    provider: "mymemory"
  };
}

function createSameLanguageResult(text, { detectedLanguage, provider }) {
  return {
    translatedText: text,
    detectedLanguage: detectedLanguage || "auto",
    provider,
    skippedSameLanguage: true
  };
}

function isExplicitSameLanguage(sourceLanguage, targetLanguage, text) {
  return Boolean(
    sourceLanguage &&
      sourceLanguage !== "auto" &&
      targetLanguage &&
      shouldSkipSameLanguage(text, sourceLanguage, targetLanguage)
  );
}

function shouldSkipSameLanguage(text, sourceLanguage, targetLanguage) {
  return languagesMatch(sourceLanguage, targetLanguage) &&
    !hasForeignScriptForTarget(text, targetLanguage);
}

function hasForeignScriptForTarget(text, targetLanguage) {
  const targetCode = normalizeLanguageCode(targetLanguage);
  const value = String(text || "");

  if (targetCode === "vi") {
    return /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(value);
  }

  return false;
}

function languagesMatch(left, right) {
  const leftCode = normalizeLanguageCode(left);
  const rightCode = normalizeLanguageCode(right);
  if (!leftCode || !rightCode) {
    return false;
  }

  if (leftCode === rightCode) {
    return true;
  }

  const leftHasRegion = leftCode.includes("-");
  const rightHasRegion = rightCode.includes("-");
  if (leftHasRegion && rightHasRegion) {
    return false;
  }

  return leftCode.split("-")[0] === rightCode.split("-")[0];
}

function normalizeLanguageCode(code) {
  const value = String(code || "").trim().toLowerCase();
  if (!value || value === "auto") {
    return "";
  }

  const map = {
    "zh-hans": "zh-cn",
    "zh-hant": "zh-tw"
  };

  return map[value] || value.replace(/_/g, "-");
}

function normalizeEndpoint(endpoint) {
  const value = String(endpoint || "").trim().replace(/\/+$/, "");
  if (!value) {
    throw new Error("Chua cau hinh LibreTranslate endpoint.");
  }
  return value;
}

function chunkText(text, limit) {
  if (text.length <= limit) {
    return [text];
  }

  const chunks = [];
  const paragraphs = text.split(/\n{2,}/);
  let current = "";

  for (const paragraph of paragraphs) {
    if (paragraph.length > limit) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      chunks.push(...chunkLongParagraph(paragraph, limit));
      continue;
    }

    const candidate = current ? `${current}\n\n${paragraph}` : paragraph;
    if (candidate.length > limit) {
      chunks.push(current.trim());
      current = paragraph;
    } else {
      current = candidate;
    }
  }

  if (current) {
    chunks.push(current.trim());
  }

  return chunks.filter(Boolean);
}

function chunkLongParagraph(paragraph, limit) {
  const chunks = [];
  const sentences = paragraph.match(/[^.!?\n]+[.!?\n]*/g) || [paragraph];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > limit) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      for (let index = 0; index < sentence.length; index += limit) {
        chunks.push(sentence.slice(index, index + limit).trim());
      }
      continue;
    }

    const candidate = current ? `${current}${sentence}` : sentence;
    if (candidate.length > limit) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = candidate;
    }
  }

  if (current) {
    chunks.push(current.trim());
  }

  return chunks.filter(Boolean);
}

function mapLibreCode(code) {
  const map = {
    "zh-CN": "zh",
    "zh-TW": "zh",
    "pt-BR": "pt",
    "pt-PT": "pt"
  };
  return map[code] || code;
}

function mapMyMemoryCode(code) {
  const map = {
    "zh-CN": "zh-CN",
    "zh-TW": "zh-TW",
    "pt-BR": "pt-BR",
    "pt-PT": "pt-PT"
  };
  return map[code] || code;
}
