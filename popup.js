const DEFAULT_SETTINGS = {
  targetLanguage: "vi",
  sourceLanguage: "auto",
  provider: "google",
  autoTranslate: false,
  showOriginalOnHover: true
};

const ids = {
  targetLanguage: document.getElementById("targetLanguage"),
  sourceLanguage: document.getElementById("sourceLanguage"),
  provider: document.getElementById("provider"),
  autoTranslate: document.getElementById("autoTranslate"),
  showOriginalOnHover: document.getElementById("showOriginalOnHover"),
  manualSourceLabel: document.getElementById("manualSourceLabel"),
  manualTargetLabel: document.getElementById("manualTargetLabel"),
  swapManual: document.getElementById("swapManual"),
  manualText: document.getElementById("manualText"),
  manualResult: document.getElementById("manualResult"),
  translateManual: document.getElementById("translateManual"),
  clearManual: document.getElementById("clearManual"),
  saveState: document.getElementById("saveState"),
  refreshDiscord: document.getElementById("refreshDiscord"),
  openOptions: document.getElementById("openOptions")
};

let manualReverse = false;

init();

function init() {
  fillLanguageSelect(ids.targetLanguage, TRANSLATOR_LANGUAGES);
  fillLanguageSelect(ids.sourceLanguage, [
    { code: "auto", label: "Tự nhận diện" },
    ...TRANSLATOR_LANGUAGES
  ]);

  chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
    const settings = { ...DEFAULT_SETTINGS, ...stored };
    ids.targetLanguage.value = settings.targetLanguage;
    ids.sourceLanguage.value = settings.sourceLanguage;
    ids.provider.value = settings.provider;
    ids.autoTranslate.checked = Boolean(settings.autoTranslate);
    ids.showOriginalOnHover.checked = Boolean(settings.showOriginalOnHover);
    updateManualRoute();
  });

  for (const element of [
    ids.targetLanguage,
    ids.sourceLanguage,
    ids.provider,
    ids.autoTranslate,
    ids.showOriginalOnHover
  ]) {
    element.addEventListener("change", () => {
      saveSettings();
      updateManualRoute();
    });
  }

  ids.refreshDiscord.addEventListener("click", refreshDiscordTab);
  ids.swapManual.addEventListener("click", toggleManualReverse);
  ids.translateManual.addEventListener("click", translateManualText);
  ids.clearManual.addEventListener("click", clearManualText);
  ids.manualText.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      translateManualText();
    }
  });
  ids.openOptions.addEventListener("click", () => chrome.runtime.openOptionsPage());
}

function fillLanguageSelect(select, languages) {
  select.textContent = "";
  for (const language of languages) {
    const option = document.createElement("option");
    option.value = language.code;
    option.textContent = language.label;
    select.appendChild(option);
  }
}

function readPopupSettings() {
  return {
    targetLanguage: ids.targetLanguage.value,
    sourceLanguage: ids.sourceLanguage.value,
    provider: ids.provider.value,
    autoTranslate: ids.autoTranslate.checked,
    showOriginalOnHover: ids.showOriginalOnHover.checked
  };
}

function saveSettings({ silent = false } = {}) {
  const payload = readPopupSettings();

  return new Promise((resolve) => {
    chrome.storage.sync.set(payload, () => {
      if (!silent) {
        showState("Đã lưu");
      }
      resolve(payload);
    });
  });
}

function toggleManualReverse() {
  manualReverse = !manualReverse;
  updateManualRoute();
  showState(manualReverse ? "Đã đảo chiều" : "Chiều mặc định");
}

function updateManualRoute() {
  const route = resolveManualLanguages(readPopupSettings());
  ids.manualSourceLabel.textContent = getLanguageLabel(route.sourceLanguage, true);
  ids.manualTargetLabel.textContent = getLanguageLabel(route.targetLanguage, false);
  ids.swapManual.classList.toggle("is-active", manualReverse);
  ids.swapManual.setAttribute("aria-pressed", String(manualReverse));
  ids.swapManual.title = manualReverse
    ? "Dùng chiều dịch theo setting"
    : "Đảo ngôn ngữ dịch thủ công";
}

function resolveManualLanguages(settings) {
  const sourceLanguage = settings.sourceLanguage || "auto";
  const targetLanguage = settings.targetLanguage || DEFAULT_SETTINGS.targetLanguage;

  if (!manualReverse) {
    return { sourceLanguage, targetLanguage };
  }

  if (sourceLanguage && sourceLanguage !== "auto") {
    return {
      sourceLanguage: targetLanguage,
      targetLanguage: sourceLanguage
    };
  }

  return {
    sourceLanguage: targetLanguage,
    targetLanguage: getReverseFallbackTarget(targetLanguage)
  };
}

function getReverseFallbackTarget(targetLanguage) {
  return normalizeLanguageCode(targetLanguage) === "vi" ? "en" : "vi";
}

function getLanguageLabel(code, allowAuto) {
  if (allowAuto && code === "auto") {
    return "Tự nhận diện";
  }

  const normalized = normalizeLanguageCode(code);
  const language = TRANSLATOR_LANGUAGES.find((item) => {
    return normalizeLanguageCode(item.code) === normalized;
  });

  return language?.label || code || "Không rõ";
}

function normalizeLanguageCode(code) {
  return String(code || "").trim().toLowerCase().replace(/_/g, "-");
}

async function translateManualText() {
  const text = ids.manualText.value.trim();
  if (!text) {
    setManualResult("Nhập nội dung cần dịch trước.", "error");
    ids.manualText.focus();
    showState("Thiếu nội dung");
    return;
  }

  ids.translateManual.disabled = true;
  setManualResult("Đang dịch...", "muted");
  showState("Đang dịch");

  try {
    const settings = await saveSettings({ silent: true });
    const manualLanguages = resolveManualLanguages(settings);
    const response = await chrome.runtime.sendMessage({
      type: "TRANSLATE_TEXT",
      text,
      provider: settings.provider,
      sourceLanguage: manualLanguages.sourceLanguage,
      targetLanguage: manualLanguages.targetLanguage
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Không dịch được.");
    }

    setManualResult(
      response.translatedText || text,
      response.skippedSameLanguage ? "muted" : "ok"
    );
    showState(response.skippedSameLanguage ? "Cùng ngôn ngữ" : "Đã dịch");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setManualResult(message || "Không dịch được.", "error");
    showState("Có lỗi");
  } finally {
    ids.translateManual.disabled = false;
  }
}

function clearManualText() {
  ids.manualText.value = "";
  ids.manualResult.hidden = true;
  ids.manualResult.textContent = "";
  ids.manualResult.className = "manual-result";
  ids.manualText.focus();
  showState("Đã xóa");
}

function setManualResult(text, variant) {
  ids.manualResult.hidden = false;
  ids.manualResult.textContent = text;
  ids.manualResult.className = "manual-result";
  if (variant === "error") {
    ids.manualResult.classList.add("is-error");
  }
  if (variant === "muted") {
    ids.manualResult.classList.add("is-muted");
  }
}

function refreshDiscordTab() {
  chrome.tabs?.query?.({ active: true, currentWindow: true }, ([tab]) => {
    if (!tab?.id) {
      showState("Không thấy tab");
      return;
    }

    chrome.tabs.sendMessage(tab.id, { type: "DT_PROCESS_VISIBLE" }, (response) => {
      if (chrome.runtime.lastError || !response?.ok) {
        showState("Mở Discord/Telegram");
        return;
      }
      showState("Đã quét");
    });
  });
}

function showState(text) {
  ids.saveState.textContent = text;
  window.clearTimeout(showState.timer);
  showState.timer = window.setTimeout(() => {
    ids.saveState.textContent = "Sẵn sàng";
  }, 1600);
}
