(() => {
  if (window.__telegramTranslatorExtensionLoaded) {
    return;
  }
  window.__telegramTranslatorExtensionLoaded = true;

  const DEFAULT_SETTINGS = {
    targetLanguage: "vi",
    sourceLanguage: "auto",
    provider: "google",
    autoTranslate: false,
    showOriginalOnHover: true
  };

  const MESSAGE_TEXT_SELECTORS = [
    ".message .text-content",
    ".Message .text-content",
    ".bubble-content .text-content",
    ".message-content .text-content",
    ".Message .message-content",
    ".message .message-content"
  ].join(",");

  const MESSAGE_CONTAINER_SELECTORS = [
    ".message",
    ".Message",
    "[data-message-id]",
    "[class*='message-list-item']"
  ].join(",");

  const QUOTED_CONTENT_SELECTORS = [
    ".reply",
    ".Reply",
    ".reply-message",
    ".ReplyMessage",
    ".quoted-message",
    ".QuotedMessage",
    "[class*='reply']",
    "[class*='Reply']",
    "[class*='quote']",
    "[class*='Quote']",
    "blockquote"
  ].join(",");

  const SKIP_SELECTOR = [
    ".dt-tools",
    ".dt-result",
    ".time",
    ".Time",
    ".message-time",
    ".MessageMeta",
    "time",
    "pre",
    "code",
    "textarea",
    "input",
    "button",
    "svg",
    "canvas",
    "video",
    "img"
  ].join(",");

  const messageState = new WeakMap();
  const inFlightTranslations = new WeakSet();
  const cache = new Map();
  let settings = { ...DEFAULT_SETTINGS };
  let processTimer;

  chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
    settings = { ...DEFAULT_SETTINGS, ...stored };
    boot();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync") {
      return;
    }

    for (const [key, change] of Object.entries(changes)) {
      settings[key] = change.newValue;
    }

    if (settings.autoTranslate) {
      scheduleProcess();
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "DT_PROCESS_VISIBLE") {
      processVisibleMessages();
      sendResponse({ ok: true });
    }
    return undefined;
  });

  function boot() {
    processVisibleMessages();

    const observer = new MutationObserver((mutations) => {
      if (mutations.some((mutation) => mutation.addedNodes.length > 0)) {
        scheduleProcess();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    window.setInterval(processVisibleMessages, 3000);
  }

  function scheduleProcess() {
    window.clearTimeout(processTimer);
    processTimer = window.setTimeout(processVisibleMessages, 250);
  }

  function processVisibleMessages() {
    cleanupQuotedTranslatorUi();

    for (const contentNode of findMessageTextNodes()) {
      const button = attachTranslator(contentNode);
      if (settings.autoTranslate && button && shouldAutoTranslate(contentNode)) {
        queueAutoTranslate(contentNode, button);
      }
    }
  }

  function findMessageTextNodes() {
    const nodes = Array.from(document.querySelectorAll(MESSAGE_TEXT_SELECTORS));
    const uniqueNodes = new Set();

    for (const node of nodes) {
      if (!(node instanceof HTMLElement)) {
        continue;
      }

      if (!getMessageContainer(node) || isQuotedMessageContent(node)) {
        continue;
      }

      const text = extractMessageText(node);
      if (text && text.length >= 2) {
        uniqueNodes.add(node);
      }
    }

    return uniqueNodes;
  }

  function attachTranslator(contentNode) {
    if (!(contentNode instanceof HTMLElement)) {
      return null;
    }

    if (isQuotedMessageContent(contentNode)) {
      cleanupTranslatorUiNear(contentNode);
      return null;
    }

    const text = extractMessageText(contentNode);
    if (!text || text.length < 2) {
      return null;
    }

    if (shouldSkipSameLanguageLocally(text)) {
      markLocalSameLanguage(contentNode, text);
      return null;
    }

    if (contentNode.dataset.dtAttached === "telegram") {
      return getTranslateButton(contentNode);
    }

    contentNode.dataset.dtAttached = "telegram";

    const tools = document.createElement("span");
    tools.className = "dt-tools dt-tools-telegram";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "dt-button";
    button.textContent = "T";
    button.title = "Dich tin nhan";
    button.setAttribute("aria-label", "Dich tin nhan");

    tools.appendChild(button);
    contentNode.insertAdjacentElement("afterend", tools);

    button.addEventListener("click", () => {
      translateMessage(contentNode, button, { toggle: true });
    });

    return button;
  }

  function markLocalSameLanguage(contentNode, text) {
    cleanupTranslatorUiNear(contentNode);
    contentNode.dataset.dtAttached = "same-language";
    markSameLanguageState(contentNode, text, {
        detectedLanguage: settings.targetLanguage,
        provider: "local"
    });
  }

  function queueAutoTranslate(contentNode, button) {
    const delay = 220 + Math.floor(Math.random() * 380);
    window.setTimeout(() => {
      if (settings.autoTranslate && shouldAutoTranslate(contentNode)) {
        translateMessage(contentNode, button, { toggle: false, quiet: true });
      }
    }, delay);
  }

  function shouldAutoTranslate(contentNode) {
    if (
      !(contentNode instanceof HTMLElement) ||
      isQuotedMessageContent(contentNode) ||
      !isNodeInViewport(contentNode)
    ) {
      return false;
    }

    const text = extractMessageText(contentNode);
    if (
      !text ||
      text.length < 2 ||
      shouldSkipSameLanguageLocally(text) ||
      inFlightTranslations.has(contentNode)
    ) {
      return false;
    }

    const currentState = messageState.get(contentNode);
    return !(
      currentState &&
      (currentState.visible || currentState.hiddenByUser || currentState.sameLanguage) &&
      currentState.originalText === text &&
      currentState.provider === settings.provider &&
      currentState.sourceLanguage === settings.sourceLanguage &&
      currentState.targetLanguage === settings.targetLanguage
    );
  }

  async function translateMessage(contentNode, button, options = {}) {
    const text = extractMessageText(contentNode);
    if (!text || inFlightTranslations.has(contentNode)) {
      return;
    }

    const currentState = messageState.get(contentNode);
    if (
      options.toggle &&
      currentState?.visible &&
      currentState.originalText === text &&
      currentState.provider === settings.provider &&
      currentState.sourceLanguage === settings.sourceLanguage &&
      currentState.targetLanguage === settings.targetLanguage
    ) {
      currentState.resultElement.hidden = true;
      currentState.visible = false;
      currentState.hiddenByUser = true;
      button.classList.remove("is-active");
      button.title = "Dich tin nhan";
      return;
    }

    const resultElement = ensureResultElement(contentNode);
    const cacheKey = [
      "telegram",
      settings.provider,
      settings.sourceLanguage,
      settings.targetLanguage,
      text
    ].join("::");

    inFlightTranslations.add(contentNode);
    setButtonBusy(button, true);
    if (!options.quiet) {
      renderResult(resultElement, "Dang dich...", "loading");
    }

    try {
      const cached = cache.get(cacheKey);
      const response =
        cached ||
        (await chrome.runtime.sendMessage({
          type: "TRANSLATE_TEXT",
          text,
          provider: settings.provider,
          sourceLanguage: settings.sourceLanguage,
          targetLanguage: settings.targetLanguage
        }));

      if (!response?.ok) {
        throw new Error(response?.error || "Khong dich duoc tin nhan.");
      }

      cache.set(cacheKey, response);
      if (response.skippedSameLanguage) {
        markSameLanguage(contentNode, button, resultElement, text, response);
        return;
      }

      renderTranslation(resultElement, text, response);
      resultElement.hidden = false;
      button.classList.remove("is-same-language");
      button.classList.add("is-active");
      button.title = "An ban dich";

      messageState.set(contentNode, {
        resultElement,
        originalText: text,
        provider: settings.provider,
        sourceLanguage: settings.sourceLanguage,
        targetLanguage: settings.targetLanguage,
        visible: true,
        hiddenByUser: false,
        sameLanguage: false
      });
    } catch (error) {
      renderResult(
        resultElement,
        error instanceof Error ? error.message : String(error),
        "error"
      );
      resultElement.hidden = false;
    } finally {
      inFlightTranslations.delete(contentNode);
      setButtonBusy(button, false);
    }
  }

  function ensureResultElement(contentNode) {
    const existing = contentNode.parentElement?.querySelector(":scope > .dt-result");
    if (existing) {
      return existing;
    }

    const tools = contentNode.nextElementSibling?.classList?.contains("dt-tools")
      ? contentNode.nextElementSibling
      : contentNode;
    const resultElement = document.createElement("div");
    resultElement.className = "dt-result dt-result-telegram";
    resultElement.hidden = true;
    tools.insertAdjacentElement("afterend", resultElement);
    return resultElement;
  }

  function renderTranslation(resultElement, originalText, response) {
    resultElement.className = "dt-result dt-result-telegram";
    resultElement.textContent = "";

    const meta = document.createElement("div");
    meta.className = "dt-meta";
    meta.textContent = buildMetaText(response);

    const translated = document.createElement("div");
    translated.className = "dt-translated";
    translated.textContent = response.translatedText;

    resultElement.append(meta, translated);

    if (settings.showOriginalOnHover) {
      resultElement.title = originalText;
    } else {
      resultElement.removeAttribute("title");
    }
  }

  function markSameLanguage(contentNode, button, resultElement, originalText, response) {
    cleanupTranslatorUiNear(contentNode);
    contentNode.dataset.dtAttached = "same-language";
    markSameLanguageState(contentNode, originalText, response);
  }

  function markSameLanguageState(contentNode, originalText, response) {
    messageState.set(contentNode, {
      resultElement: null,
      originalText,
      provider: settings.provider,
      sourceLanguage: settings.sourceLanguage,
      targetLanguage: settings.targetLanguage,
      detectedLanguage: response.detectedLanguage || settings.targetLanguage,
      visible: false,
      hiddenByUser: false,
      sameLanguage: true
    });
  }

  function renderResult(resultElement, text, variant) {
    resultElement.className = `dt-result dt-result-telegram is-${variant}`;
    resultElement.textContent = text;
  }

  function buildMetaText(response) {
    const provider = response.provider || settings.provider;
    const detected = response.detectedLanguage && response.detectedLanguage !== "auto"
      ? `${response.detectedLanguage} -> `
      : "";
    return `${detected}${settings.targetLanguage} / ${provider}`;
  }

  function setButtonBusy(button, isBusy) {
    button.disabled = isBusy;
    button.classList.toggle("is-busy", isBusy);
    button.textContent = isBusy ? "..." : "T";
  }

  function getTranslateButton(contentNode) {
    const tools = contentNode.nextElementSibling;
    if (!tools?.classList?.contains("dt-tools")) {
      return null;
    }
    return tools.querySelector(".dt-button");
  }

  function getMessageContainer(node) {
    return node.closest(MESSAGE_CONTAINER_SELECTORS);
  }

  function isQuotedMessageContent(node) {
    const quoted = node.closest(QUOTED_CONTENT_SELECTORS);
    if (!quoted) {
      return false;
    }

    const messageContainer = getMessageContainer(node);
    return !messageContainer || quoted !== messageContainer;
  }

  function cleanupQuotedTranslatorUi() {
    const quotedNodes = document.querySelectorAll(QUOTED_CONTENT_SELECTORS);
    for (const node of quotedNodes) {
      if (!(node instanceof HTMLElement)) {
        continue;
      }

      for (const injectedNode of node.querySelectorAll(".dt-tools, .dt-result")) {
        injectedNode.remove();
      }

      if (node.matches(MESSAGE_TEXT_SELECTORS)) {
        node.removeAttribute("data-dt-attached");
      }
    }
  }

  function cleanupTranslatorUiNear(contentNode) {
    const next = contentNode.nextElementSibling;
    if (next?.classList?.contains("dt-tools")) {
      next.remove();
    }

    const result = contentNode.parentElement?.querySelector(":scope > .dt-result");
    if (result) {
      result.remove();
    }

    contentNode.removeAttribute("data-dt-attached");
  }

  function shouldSkipSameLanguageLocally(text) {
    return languagesMatch(settings.sourceLanguage, settings.targetLanguage) ||
      looksLikeTargetLanguage(text, settings.targetLanguage);
  }

  function looksLikeTargetLanguage(text, targetLanguage) {
    if (!languagesMatch(targetLanguage, "vi")) {
      return false;
    }

    const normalized = ` ${text.toLowerCase().normalize("NFC")} `;
    const hasVietnameseMarks = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i.test(normalized);
    if (hasVietnameseMarks) {
      return true;
    }

    const vietnameseWords = [
      "anh", "ban", "biet", "cai", "cho", "co", "cua", "duoc", "em", "hoi",
      "khong", "lam", "may", "minh", "moi", "nguoi", "repo", "sao", "toi",
      "trong", "voi", "xin"
    ];
    const matches = vietnameseWords.filter((word) => normalized.includes(` ${word} `));
    return matches.length >= 3;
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

  function isNodeInViewport(node) {
    const rect = node.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
    return (
      rect.bottom >= -120 &&
      rect.right >= 0 &&
      rect.top <= viewportHeight + 360 &&
      rect.left <= viewportWidth
    );
  }

  function extractMessageText(contentNode) {
    const clone = contentNode.cloneNode(true);
    for (const node of clone.querySelectorAll(SKIP_SELECTOR)) {
      node.remove();
    }
    return (clone.innerText || clone.textContent || "")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .trim();
  }
})();
