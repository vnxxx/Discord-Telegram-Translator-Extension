(() => {
  if (window.__discordTranslatorExtensionLoaded) {
    return;
  }
  window.__discordTranslatorExtensionLoaded = true;

  const DEFAULT_SETTINGS = {
    targetLanguage: "vi",
    sourceLanguage: "auto",
    provider: "google",
    autoTranslate: false,
    showOriginalOnHover: true
  };

  const MESSAGE_CONTENT_SELECTORS = '[id^="message-content-"]';

  const EMBED_TEXT_SELECTORS = [
    '[class*="embedTitle"]',
    '[class*="embedDescription"]',
    '[class*="embedFieldName"]',
    '[class*="embedFieldValue"]',
    '[class*="embedAuthorName"]',
    '[class*="embedFooterText"]'
  ].join(",");

  const EMBED_CONTAINER_SELECTORS = [
    '[class*="embedFull"]',
    '[class*="embedWrapper"]',
    '[class*="embedContainer"]'
  ].join(",");

  const CONTENT_SELECTORS = [
    MESSAGE_CONTENT_SELECTORS,
    EMBED_TEXT_SELECTORS
  ].join(",");

  const QUOTE_CONTAINER_SELECTORS = [
    '[class*="repliedMessage"]',
    '[class*="repliedText"]',
    '[class*="messageReference"]',
    '[class*="referencedMessage"]',
    '[class*="quote"]',
    "blockquote"
  ].join(",");

  const INTERACTIVE_CONTAINER_SELECTORS = [
    '[role="button"]',
    '[role="combobox"]',
    '[role="menu"]',
    '[role="menuitem"]',
    "button",
    "select",
    "option",
    "textarea",
    "input",
    "a[href^='http']",
    '[class*="button"]',
    '[class*="Button"]',
    '[class*="select"]',
    '[class*="Select"]',
    '[class*="reaction"]',
    '[class*="Reaction"]'
  ].join(",");

  const UI_NOTICE_SELECTORS = [
    '[class*="channelTextArea"] div',
    '[class*="channelTextArea"] span',
    '[class*="textArea"] div',
    '[class*="form"] div',
    '[class*="placeholder"]'
  ].join(",");

  const UI_NOTICE_TRANSLATIONS = {
    vi: {
      "You do not have permission to send messages in this channel.":
        "Bạn không có quyền gửi tin nhắn trong kênh này.",
      "You do not have permission to send messages in this channel":
        "Bạn không có quyền gửi tin nhắn trong kênh này.",
      "Slowmode is enabled.":
        "Chế độ gửi chậm đang bật.",
      "This channel is read-only.":
        "Kênh này chỉ cho phép đọc.",
      "You cannot send messages in this channel.":
        "Bạn không thể gửi tin nhắn trong kênh này."
    }
  };

  const SKIP_SELECTOR = [
    ".dt-tools",
    ".dt-result",
    "pre",
    "code",
    "textarea",
    "input",
    "button",
    '[role="button"]',
    '[role="combobox"]',
    '[role="menu"]',
    '[role="menuitem"]',
    '[class*="button"]',
    '[class*="Button"]',
    '[class*="select"]',
    '[class*="Select"]',
    '[class*="reaction"]',
    '[class*="Reaction"]',
    "a[href^='http']"
  ].join(",");

  const messageState = new WeakMap();
  const inFlightTranslations = new WeakSet();
  const cache = new Map();
  let settings = { ...DEFAULT_SETTINGS };
  let observer;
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

    observer = new MutationObserver((mutations) => {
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
    cleanupMalformedEmbedTranslatorUi();
    translateDiscordUiNotices();

    const contentNodes = findTranslatableContentNodes();
    for (const contentNode of contentNodes) {
      const button = attachTranslator(contentNode);
      if (settings.autoTranslate && button && shouldAutoTranslate(contentNode)) {
        queueAutoTranslate(contentNode, button);
      }
    }
  }

  function findTranslatableContentNodes() {
    const nodes = new Set();

    for (const messageNode of document.querySelectorAll(MESSAGE_CONTENT_SELECTORS)) {
      nodes.add(messageNode);
    }

    for (const embedTextNode of document.querySelectorAll(EMBED_TEXT_SELECTORS)) {
      if (!(embedTextNode instanceof HTMLElement)) {
        continue;
      }

      const embedContainer = getEmbedContainer(embedTextNode);
      if (embedContainer) {
        nodes.add(embedContainer);
      }
    }

    return [...nodes];
  }

  function attachTranslator(contentNode) {
    if (!(contentNode instanceof HTMLElement)) {
      return null;
    }

    if (isQuotedMessageContent(contentNode) || isInteractiveContent(contentNode)) {
      cleanupTranslatorUiNear(contentNode);
      return null;
    }

    const text = extractMessageText(contentNode);
    if (!text || text.length < 2) {
      return null;
    }

    const isEmbed = isEmbedContainer(contentNode);
    if (!isEmbed && shouldSkipSameLanguageLocally(text)) {
      markLocalSameLanguage(contentNode, text);
      return null;
    }

    const tools = document.createElement("span");

    if (contentNode.dataset.dtAttached === "1") {
      const existingTools = getToolsElement(contentNode);
      if (!isEmbed || existingTools?.parentElement === contentNode) {
        return existingTools?.querySelector(".dt-button") || null;
      }
      cleanupTranslatorUiNear(contentNode);
    }

    contentNode.dataset.dtAttached = "1";

    tools.className = isEmbed ? "dt-tools dt-tools-embed" : "dt-tools dt-tools-discord-message";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "dt-button";
    button.textContent = "T";
    button.title = "Dich tin nhan";
    button.setAttribute("aria-label", "Dich tin nhan");

    button.addEventListener("click", (event) => handleTranslatorButtonEvent(event, button));
    tools.appendChild(button);
    if (isEmbed) {
      contentNode.classList.add("dt-embed-anchor");
      contentNode.appendChild(tools);
    } else {
      contentNode.classList.add("dt-message-anchor");
      contentNode.appendChild(tools);
    }

    return button;
  }

  function handleTranslatorButtonEvent(event, button) {
    const contentNode = findContentNodeForButton(button);
    if (!contentNode) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    translateMessage(contentNode, button, { toggle: true });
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
        translateMessage(contentNode, button, { toggle: false, quiet: true, automatic: true });
      }
    }, delay);
  }

  function shouldAutoTranslate(contentNode) {
    if (
      !(contentNode instanceof HTMLElement) ||
      isQuotedMessageContent(contentNode) ||
      isInteractiveContent(contentNode) ||
      !isNodeInViewport(contentNode)
    ) {
      return false;
    }

    const text = extractMessageText(contentNode);
    const isEmbed = isEmbedContainer(contentNode);
    if (
      !text ||
      text.length < 2 ||
      (!isEmbed && shouldSkipSameLanguageLocally(text)) ||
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

  function getTranslateButton(contentNode) {
    const tools = getToolsElement(contentNode);
    return tools?.querySelector(".dt-button") || null;
  }

  async function translateMessage(contentNode, button, options = {}) {
    const text = extractMessageText(contentNode);
    if (!text) {
      return;
    }

    const currentState = messageState.get(contentNode);
    if (inFlightTranslations.has(contentNode)) {
      return;
    }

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
      settings.provider,
      settings.sourceLanguage,
      settings.targetLanguage,
      text
    ].join("::");

    inFlightTranslations.add(contentNode);
    setButtonBusy(button, true);
    if (!options.quiet) {
      renderResult(resultElement, "Dang dich...", "loading");
      resultElement.hidden = false;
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
      if (response.skippedSameLanguage && !isEmbedContainer(contentNode)) {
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
    const anchor = contentNode;
    const existing = anchor.nextElementSibling;
    if (existing?.classList?.contains("dt-result")) {
      return existing;
    }

    const resultElement = document.createElement("div");
    resultElement.className = isEmbedContainer(contentNode)
      ? "dt-result dt-result-embed"
      : "dt-result";
    resultElement.hidden = true;
    anchor.insertAdjacentElement("afterend", resultElement);
    return resultElement;
  }

  function renderTranslation(resultElement, originalText, response) {
    resultElement.className = buildResultClassName(resultElement);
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
    resultElement.className = buildResultClassName(resultElement, variant);
    resultElement.textContent = text;
  }

  function buildResultClassName(resultElement, variant = "") {
    const classes = ["dt-result"];
    if (resultElement.classList.contains("dt-result-embed")) {
      classes.push("dt-result-embed");
    }
    if (variant) {
      classes.push(`is-${variant}`);
    }
    return classes.join(" ");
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

  function isQuotedMessageContent(node) {
    return Boolean(node.closest(QUOTE_CONTAINER_SELECTORS));
  }

  function isInteractiveContent(node) {
    return Boolean(node.closest(INTERACTIVE_CONTAINER_SELECTORS));
  }

  function getEmbedContainer(node) {
    const explicitContainer = node.closest(EMBED_CONTAINER_SELECTORS);
    if (explicitContainer instanceof HTMLElement) {
      return explicitContainer;
    }

    let current = node.parentElement;
    let fallback = null;
    while (current && current !== document.body) {
      if (current.matches(EMBED_TEXT_SELECTORS)) {
        current = current.parentElement;
        continue;
      }

      const className = String(current.className || "");
      if (className.toLowerCase().includes("embed")) {
        fallback = current;
      }

      if (fallback && current.querySelectorAll(EMBED_TEXT_SELECTORS).length > 1) {
        return current;
      }

      current = current.parentElement;
    }

    return fallback;
  }

  function isEmbedContainer(node) {
    if (!(node instanceof HTMLElement)) {
      return false;
    }

    if (node.matches(EMBED_CONTAINER_SELECTORS)) {
      return true;
    }

    return node.querySelectorAll?.(EMBED_TEXT_SELECTORS).length > 0 &&
      !node.matches(MESSAGE_CONTENT_SELECTORS);
  }

  function translateDiscordUiNotices() {
    const targetCode = normalizeLanguageCode(settings.targetLanguage);
    const translations = UI_NOTICE_TRANSLATIONS[targetCode];
    const candidates = document.querySelectorAll(UI_NOTICE_SELECTORS);

    for (const candidate of candidates) {
      if (!(candidate instanceof HTMLElement)) {
        continue;
      }

      if (!translations) {
        restoreUiNotice(candidate);
        continue;
      }

      if (candidate.children.length > 0 || candidate.querySelector(".dt-tools, .dt-result")) {
        continue;
      }

      const originalText = candidate.dataset.dtOriginalUiText || candidate.textContent?.trim() || "";
      const translatedText = translations[originalText];
      if (!translatedText) {
        continue;
      }

      candidate.dataset.dtOriginalUiText = originalText;
      candidate.dataset.dtUiLanguage = targetCode;
      candidate.textContent = translatedText;
    }
  }

  function restoreUiNotice(candidate) {
    const originalText = candidate.dataset.dtOriginalUiText;
    if (!originalText) {
      return;
    }

    candidate.textContent = originalText;
    delete candidate.dataset.dtOriginalUiText;
    delete candidate.dataset.dtUiLanguage;
  }

  function cleanupQuotedTranslatorUi() {
    const quotedNodes = document.querySelectorAll(QUOTE_CONTAINER_SELECTORS);
    for (const node of quotedNodes) {
      if (!(node instanceof HTMLElement)) {
        continue;
      }

      for (const injectedNode of node.querySelectorAll(".dt-tools, .dt-result")) {
        injectedNode.remove();
      }

      if (node.matches(CONTENT_SELECTORS)) {
        node.removeAttribute("data-dt-attached");
      }
    }
  }

  function cleanupMalformedEmbedTranslatorUi() {
    const embedContainers = new Set();

    for (const embedTextNode of document.querySelectorAll(EMBED_TEXT_SELECTORS)) {
      if (!(embedTextNode instanceof HTMLElement)) {
        continue;
      }

      const embedContainer = getEmbedContainer(embedTextNode);
      if (embedContainer) {
        embedContainers.add(embedContainer);
      }
    }

    for (const embedContainer of embedContainers) {
      for (const injectedNode of embedContainer.querySelectorAll(".dt-tools, .dt-result")) {
        if (
          injectedNode.classList.contains("dt-tools-embed")
        ) {
          continue;
        }

        injectedNode.remove();
      }

      for (const embedTextNode of embedContainer.querySelectorAll(EMBED_TEXT_SELECTORS)) {
        embedTextNode.removeAttribute("data-dt-attached");
      }
    }
  }

  function cleanupTranslatorUiNear(contentNode) {
    const childTools = contentNode.querySelector(":scope > .dt-tools");
    if (childTools) {
      const childResult = childTools.nextElementSibling;
      if (childResult?.classList?.contains("dt-result")) {
        childResult.remove();
      }
      childTools.remove();
    }

    const firstNext = contentNode.nextElementSibling;
    if (firstNext?.classList?.contains("dt-tools")) {
      const secondNext = firstNext.nextElementSibling;
      if (secondNext?.classList?.contains("dt-result")) {
        secondNext.remove();
      }
      firstNext.remove();
    } else if (firstNext?.classList?.contains("dt-result")) {
      firstNext.remove();
    }

    contentNode.removeAttribute("data-dt-attached");
    contentNode.classList.remove("dt-message-anchor");
    contentNode.classList.remove("dt-embed-anchor");
  }

  function getToolsElement(contentNode) {
    const childTools = contentNode.querySelector(":scope > .dt-tools");
    if (childTools) {
      return childTools;
    }

    const nextTools = contentNode.nextElementSibling;
    if (nextTools?.classList?.contains("dt-tools")) {
      return nextTools;
    }

    return null;
  }

  function findContentNodeForButton(button) {
    const tools = button.closest(".dt-tools");
    if (!tools) {
      return null;
    }

    if (tools.parentElement?.dataset?.dtAttached) {
      return tools.parentElement;
    }

    if (tools.previousElementSibling?.dataset?.dtAttached) {
      return tools.previousElementSibling;
    }

    return null;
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
