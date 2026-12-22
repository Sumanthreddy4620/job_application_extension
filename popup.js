const contacts = ["firstName", "lastName", "email", "phone", "city", "region", "postalCode", "country", "linkedin", "portfolio"];
const repeats = ["authorization", "sponsorship", "gender"];
const form = document.querySelector("#profile-form");
const profileEditor = document.querySelector("#profile");
const fill = document.querySelector("#fill");
const aiFill = document.querySelector("#ai-fill");
const aiForm = document.querySelector("#ai-form");
const aiSettings = document.querySelector("#ai-settings");
const aiStatus = document.querySelector("#ai-status");
const status = document.querySelector("#status");
const saveStatus = document.querySelector("#save-status");
const review = document.querySelector("#review");
const questions = document.querySelector("#questions");
let profile = {};

async function loadProfile() {
  try {
    await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    const stored = (await chrome.storage.local.get("profile")).profile ?? {};
    for (const key of [...contacts, ...repeats]) {
      if (typeof stored[key] !== "string") continue;
      form.elements.namedItem(key).value = stored[key];
    }
    profile = readProfile();
    profileEditor.open = !Object.keys(profile).length;
    fill.disabled = false;
    aiFill.disabled = false;
    form.querySelector("button").disabled = false;
  } catch {
    status.textContent = "Could not open the saved profile. Close and reopen the extension to retry.";
  }
}

async function showGroqKeyStatus() {
  const { groqKey } = await chrome.storage.session.get("groqKey");
  aiStatus.textContent = groqKey
    ? "A key is saved for this session. Save an empty field to clear it."
    : "Enter your Groq key to enable AI matching.";
}

aiForm.addEventListener("submit", async event => {
  event.preventDefault();
  const input = aiForm.elements.namedItem("apiKey");
  const groqKey = input.value.trim();
  if (groqKey && !/^gsk_[A-Za-z0-9_-]+$/.test(groqKey)) {
    aiStatus.textContent = "Enter a Groq API key beginning with gsk_.";
    return;
  }
  try {
    if (groqKey) await chrome.storage.session.set({ groqKey });
    else await chrome.storage.session.remove("groqKey");
    input.value = "";
    await showGroqKeyStatus();
  } catch {
    aiStatus.textContent = "Could not save the key for this session.";
  }
});

document.querySelector("#import-groq-key").addEventListener("click", async () => {
  try {
    await chrome.runtime.openOptionsPage();
  } catch {
    aiStatus.textContent = "Could not open the import page. You can enter the key here.";
  }
});

async function formTarget() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id == null) throw new Error("Open a company application first.");
  const url = new URL(tab.url);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Open a company application first.");
  if (/(?:^|\.)indeed\.[a-z.]+$/i.test(url.hostname)) {
    throw new Error("Use Indeed’s application flow here. Open the employer’s form to use autofill.");
  }
  const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["autofill.js"] });
  return { target: { tabId: tab.id, documentIds: [injection.documentId] }, url: tab.url };
}

function readProfile() {
  const values = [...new FormData(form)].map(([key, value]) => [key, value.trim()]);
  return Object.fromEntries(values.filter(([, value]) => value));
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const values = readProfile();
  if (["linkedin", "portfolio"].some(key => values[key] && !/^https?:\/\//i.test(values[key]))) {
    saveStatus.textContent = "Use an https:// or http:// address for profile links.";
    return;
  }
  try {
    await chrome.storage.local.set({ profile: values });
    profile = values;
    questions.replaceChildren();
    review.hidden = true;
    saveStatus.textContent = "Profile saved on this device.";
  } catch {
    saveStatus.textContent = "Could not save the profile. Try again.";
  }
});

fill.addEventListener("click", async () => {
  if (!Object.keys(profile).length) {
    profileEditor.open = true;
    status.textContent = "Save your details first.";
    return;
  }
  fill.disabled = true;
  aiFill.disabled = true;
  questions.replaceChildren();
  review.hidden = true;
  status.textContent = "Checking this form…";
  try {
    const { target, url } = await formTarget();
    const values = Object.fromEntries(contacts.filter(key => profile[key]).map(key => [key, profile[key]]));
    const [scan] = await chrome.scripting.executeScript({
      target,
      func: (url, values, answers) => location.href === url
        ? globalThis.applicationAutofill.scan(values, answers) : { unsupported: true },
      args: [url, values, repeats.filter(key => profile[key])]
    });
    const result = scan?.result;
    if (!result || result.unsupported) throw new Error("Unsupported document");
    for (const question of result.questions) {
      addQuestion(target, question, profile[question.key]);
    }
    const count = questions.childElementCount;
    review.hidden = !count;
    status.textContent = result.filled || count
      ? `${result.filled} contact fields filled. ${count ? `${count} repeat answers to review.` : "Review the form before submitting."}`
      : "No matching empty fields found. Check this step or fill the form manually.";
  } catch (error) {
    status.textContent = error.message.startsWith("Use Indeed") ? error.message
      : "Could not read this page. Open the company application and try again.";
  } finally {
    fill.disabled = false;
    aiFill.disabled = false;
  }
});

aiFill.addEventListener("click", async () => {
  const availableFields = contacts.filter(key => profile[key]);
  if (!availableFields.length) {
    profileEditor.open = true;
    status.textContent = "Save your contact details first.";
    return;
  }
  fill.disabled = true;
  aiFill.disabled = true;
  questions.replaceChildren();
  review.hidden = true;
  try {
    const { groqKey } = await chrome.storage.session.get("groqKey");
    if (!groqKey) {
      aiSettings.open = true;
      status.textContent = "Add your Groq key to use AI matching.";
      return;
    }
    const { target, url } = await formTarget();
    const [scan] = await chrome.scripting.executeScript({
      target, func: url => location.href === url ? globalThis.applicationAutofill.scanAI() : null,
      args: [url]
    });
    if (!scan?.result) throw new Error("The page changed. Open the application and try again.");
    const candidates = scan.result;
    if (!candidates.length) {
      status.textContent = "No unfamiliar empty text fields found. Use Fill application for standard fields.";
      return;
    }
    status.textContent = "Checking field labels with Groq…";
    let matches;
    try {
      matches = await matchWithGroq(groqKey, candidates, availableFields);
    } catch (error) {
      status.textContent = error.message.startsWith("Groq ") ? error.message
        : "Could not connect to Groq. Try again or use Fill application.";
      return;
    }
    for (const { index, key } of matches) {
      const { token, caption } = candidates[index];
      if (profile[key]) addQuestion(target, { token, caption, options: [], aiKey: key }, profile[key]);
    }
    const count = questions.childElementCount;
    review.hidden = !count;
    status.textContent = count ? `${count} AI matches to review.` : "Groq found no matching contact fields.";
  } catch (error) {
    status.textContent = error.message.startsWith("Use Indeed") ? error.message
      : "Could not check this page. Open the company application and try again.";
  } finally {
    fill.disabled = false;
    aiFill.disabled = false;
  }
});

function addQuestion(target, question, saved) {
  const card = document.createElement("div");
  card.className = "question";
  const caption = document.createElement("strong");
  caption.textContent = question.caption;
  const label = document.createElement("label");
  label.textContent = question.aiKey ? `Saved detail · ${aiFields[question.aiKey]}`
    : question.dropdown ? "Option label for this application" : "Answer for this application";
  let input;
  if (question.options.length) {
    const normalize = value => value.toLowerCase().trim().replace(/\s+/g, " ");
    const matches = question.options.flatMap((option, index) => normalize(option) === normalize(saved) ? [index] : []);
    if (matches.length !== 1) return;
    input = document.createElement("select");
    question.options.forEach((option, index) => {
      if (option) input.add(new Option(option, String(index)));
    });
    input.value = String(matches[0]);
  } else {
    input = document.createElement("input");
    input.maxLength = question.aiKey ? 500 : 120;
    input.value = saved;
  }
  label.append(input);
  const buttons = document.createElement("div");
  buttons.className = "buttons";
  const apply = document.createElement("button");
  apply.type = "button";
  apply.className = "apply";
  apply.textContent = "Apply answer";
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "skip";
  skip.textContent = "Skip";
  const close = message => {
    const next = card.nextElementSibling?.querySelector("input, select");
    card.remove();
    review.hidden = !questions.childElementCount;
    status.textContent = message;
    (next || fill).focus();
  };
  skip.addEventListener("click", () => close("Answer skipped."));
  apply.addEventListener("click", async () => {
    if (!input.value.trim()) return;
    apply.disabled = true;
    skip.disabled = true;
    input.disabled = true;
    try {
      const [reply] = await chrome.scripting.executeScript({
        target, func: (token, answer, ai) => ai
          ? globalThis.applicationAutofill?.applyAI(token, answer)
          : globalThis.applicationAutofill?.apply(token, answer),
        args: [question.token, question.options.length ? Number(input.value) : input.value, Boolean(question.aiKey)]
      });
      if (reply?.result) {
        close("Answer applied. Review the form before submitting.");
        return;
      }
    } catch {
      // Navigation can remove the document while the popup is open.
    }
    close(question.dropdown
      ? "Could not select that option. Check the dropdown on the form."
      : "This field changed or could not be filled. Scan the current form again.");
  });
  buttons.append(apply, skip);
  card.append(caption, label, buttons);
  questions.append(card);
}

loadProfile();
showGroqKeyStatus().catch(() => { aiStatus.textContent = "Could not read the Groq key status."; });
