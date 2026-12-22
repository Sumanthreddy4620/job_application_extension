const filePicker = document.querySelector("#dotenv");
const status = document.querySelector("#import-status");

filePicker.addEventListener("change", async () => {
  const file = filePicker.files[0];
  if (!file) return;
  filePicker.disabled = true;
  try {
    if (file.size > 64 * 1024) {
      status.textContent = "Choose a .env file smaller than 64 KB.";
      return;
    }
    const lines = (await file.text()).split(/\r?\n/);
    const entries = lines.filter(line => /^\s*(?:export\s+)?GROQ_API_KEY\s*=/.test(line));
    if (entries.length !== 1) {
      status.textContent = "The file must contain exactly one GROQ_API_KEY assignment.";
      return;
    }
    const match = entries[0].match(
      /^\s*(?:export\s+)?GROQ_API_KEY\s*=\s*(?:"(gsk_[A-Za-z0-9_-]{1,252})"|'(gsk_[A-Za-z0-9_-]{1,252})'|(gsk_[A-Za-z0-9_-]{1,252}))\s*(?:#.*)?$/
    );
    if (!match) {
      status.textContent = "GROQ_API_KEY must contain a literal Groq key beginning with gsk_.";
      return;
    }
    await chrome.storage.session.set({ groqKey: match[1] ?? match[2] ?? match[3] });
    status.textContent = "Key imported. Open Application Autofill to use AI matching.";
  } catch {
    status.textContent = "Could not read the file or save its key.";
  } finally {
    filePicker.value = "";
    filePicker.disabled = false;
  }
});
