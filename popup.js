const contacts = ["firstName", "lastName", "email", "phone", "city", "region", "postalCode", "country", "linkedin", "portfolio"];
const repeats = ["authorization", "sponsorship", "gender"];
const form = document.querySelector("#profile-form");
const profileEditor = document.querySelector("#profile");
const fill = document.querySelector("#fill");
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
    form.querySelector("button").disabled = false;
  } catch {
    status.textContent = "Could not open the saved profile. Close and reopen the extension to retry.";
  }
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
  questions.replaceChildren();
  review.hidden = true;
  status.textContent = "Checking this form…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null) throw new Error("Missing tab");
    const url = new URL(tab.url);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("Unsupported scheme");
    if (/(?:^|\.)indeed\.[a-z.]+$/i.test(url.hostname)) {
      status.textContent = "Use Indeed’s application flow here. Open the employer’s form to use autofill.";
      return;
    }
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["autofill.js"] });
    const target = { tabId: tab.id, documentIds: [injection.documentId] };
    const values = Object.fromEntries(contacts.filter(key => profile[key]).map(key => [key, profile[key]]));
    const [scan] = await chrome.scripting.executeScript({
      target,
      func: (url, values, answers) => location.href === url
        ? globalThis.applicationAutofill.scan(values, answers) : { unsupported: true },
      args: [tab.url, values, repeats.filter(key => profile[key])]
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
  } catch {
    status.textContent = "Could not read this page. Open the company application and try again.";
  } finally {
    fill.disabled = false;
  }
});

function addQuestion(target, question, saved) {
  const card = document.createElement("div");
  card.className = "question";
  const caption = document.createElement("strong");
  caption.textContent = question.caption;
  const label = document.createElement("label");
  label.textContent = "Answer for this application";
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
    input.maxLength = 120;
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
        target, func: (token, answer) => globalThis.applicationAutofill?.apply(token, answer),
        args: [question.token, question.options.length ? Number(input.value) : input.value]
      });
      if (reply?.result) {
        close("Answer applied. Review the form before submitting.");
        return;
      }
    } catch {
      // Navigation can remove the document while the popup is open.
    }
    close("This field changed or could not be filled. Scan the current form again.");
  });
  buttons.append(apply, skip);
  card.append(caption, label, buttons);
  questions.append(card);
}

loadProfile();
