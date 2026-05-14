const DEFAULT_SETTINGS = {
  targetLanguage: "vi",
  sourceLanguage: "auto",
  provider: "google",
  libreEndpoint: "https://libretranslate.com",
  libreApiKey: "",
  myMemoryEmail: ""
};

const fields = {
  libreEndpoint: document.getElementById("libreEndpoint"),
  libreApiKey: document.getElementById("libreApiKey"),
  myMemoryEmail: document.getElementById("myMemoryEmail"),
  status: document.getElementById("status"),
  save: document.getElementById("save")
};

chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
  const settings = { ...DEFAULT_SETTINGS, ...stored };
  fields.libreEndpoint.value = settings.libreEndpoint;
  fields.libreApiKey.value = settings.libreApiKey;
  fields.myMemoryEmail.value = settings.myMemoryEmail;
});

fields.save.addEventListener("click", () => {
  saveProviderSettings();
});

async function saveProviderSettings() {
  const providerSettings = readProviderSettings();
  await requestEndpointPermission(providerSettings.libreEndpoint);
  return new Promise((resolve) => {
    chrome.storage.sync.set(providerSettings, () => {
      setStatus("Đã lưu");
      resolve();
    });
  });
}

function readProviderSettings() {
  return {
    libreEndpoint: fields.libreEndpoint.value.trim() || DEFAULT_SETTINGS.libreEndpoint,
    libreApiKey: fields.libreApiKey.value.trim(),
    myMemoryEmail: fields.myMemoryEmail.value.trim()
  };
}

function requestEndpointPermission(endpoint) {
  const origin = endpointToOrigin(endpoint);
  if (!origin || !chrome.permissions?.request) {
    return Promise.resolve(false);
  }

  return chrome.permissions.request({ origins: [origin] }).catch(() => false);
}

function endpointToOrigin(endpoint) {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "";
    }
    return `${url.protocol}//${url.host}/*`;
  } catch {
    return "";
  }
}

function setStatus(text) {
  fields.status.textContent = text;
  window.clearTimeout(setStatus.timer);
  setStatus.timer = window.setTimeout(() => {
    fields.status.textContent = "Sẵn sàng";
  }, 1800);
}
