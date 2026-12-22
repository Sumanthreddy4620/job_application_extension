(() => {
  const contactLabels = {
    firstName: /^(?:legal )?(?:first|given) name$/,
    lastName: /^(?:legal )?(?:last|family) name$|^surname$/,
    email: /^(?:(?:personal )?e mail|(?:personal )?email)(?: address)?$/,
    phone: /^(?:(?:mobile|cell|personal) )?(?:phone|telephone)(?: number)?$|^mobile number$/,
    city: /^city$|^town$|^city or town$/,
    region: /^(?:state|province|region)(?: (?:or )?(?:state|province|region))*$/,
    postalCode: /^(?:zip(?: code)?|postal code|post code|postcode)$/,
    country: /^country(?: of residence)?$/,
    linkedin: /^linkedin(?: profile)?(?: url| link)?$/,
    portfolio: /^(?:online )?portfolio(?: url| link| website)?$/
  };
  const autocompleteFields = {
    "given-name": "firstName",
    "family-name": "lastName",
    email: "email",
    tel: "phone",
    "address-level1": "region",
    "address-level2": "city",
    "postal-code": "postalCode",
    "country-name": "country"
  };
  const pending = new Map();
  const pendingAI = new Map();
  const customDropdown = "[role=combobox], [aria-haspopup=listbox]";
  const placeholder = /^(?:please )?(?:select|choose)(?: (?:one|an option|a country|a state|a province))?$/;

  function normalize(value) {
    return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  function pageControls(selector) {
    const roots = [document];
    const controls = [];
    for (const root of roots) {
      controls.push(...root.querySelectorAll(selector));
      for (const element of root.querySelectorAll("*")) {
        if (element.shadowRoot) roots.push(element.shadowRoot);
      }
    }
    return controls;
  }

  function relatedElement(control, id) {
    if (!id) return;
    for (let root = control.getRootNode(); root; root = root.host?.getRootNode()) {
      const element = root.getElementById?.(id);
      if (element) return element;
    }
  }

  function labelText(element) {
    if (!element) return "";
    const copy = element.cloneNode(true);
    copy.querySelectorAll("input, select, textarea, button, script, style, [hidden], [aria-hidden=true]")
      .forEach(child => child.remove());
    return copy.textContent.replace(/\s+/g, " ").trim();
  }

  function label(control) {
    const references = (control.getAttribute("aria-labelledby") || "").trim().split(/\s+/);
    return references.map(id => labelText(relatedElement(control, id))).filter(Boolean).join(" ")
      || control.getAttribute("aria-label")?.trim()
      || Array.from(control.labels || [], labelText).filter(Boolean).join(" ");
  }

  function eligible(control) {
    if (!control.isConnected || control.matches(":disabled, [readonly]")
      || !control.getClientRects().length || getComputedStyle(control).visibility !== "visible") return false;
    for (let node = control; node; node = node.getRootNode().host) {
      if (node.closest("[hidden], [inert], [aria-hidden=true], [aria-disabled=true]")) return false;
    }
    return true;
  }

  function contactKey(control) {
    const caption = normalize(label(control));
    const labeled = Object.keys(contactLabels).find(key => contactLabels[key].test(caption));
    const token = (control.autocomplete || "").toLowerCase().trim().split(/\s+/).at(-1);
    const hinted = Object.hasOwn(autocompleteFields, token) ? autocompleteFields[token] : undefined;
    if (control.type === "email" && /^(?:confirm|re enter|repeat) (?:your )?e ?mail(?: address)?$/.test(caption)) {
      return "confirmEmail";
    }
    if (/\b(confirm|re enter|retype|emergency|reference|manager|recruiter|fax|company|business|work|employer|supervisor|preferred)\b/.test(caption)) return;
    if (labeled && hinted && labeled !== hinted) return;
    return labeled || hinted;
  }

  function repeatKey(caption) {
    const question = normalize(caption).replace(/ optional$/, "");
    if (/^(?:gender|gender identity|what is your gender(?: identity)?)$/.test(question)) return "gender";
    if (/^(?:(?:are|will) you(?: be)? )?(?:(?:currently|legally) )*(?:authorized|eligible) to work(?:\b.*)?$/.test(question)) return "authorization";
    if (/^(?:do|will) you\b.*\b(?:require|need)\b.*\bsponsorship\b/.test(question)) return "sponsorship";
  }

  function isSupportedPage() {
    return /^https?:$/.test(location.protocol) && !/(?:^|\.)indeed\.[a-z.]+$/i.test(location.hostname);
  }

  function aiCaption(control) {
    if (!eligible(control) || !isEmpty(control) || control.matches(`input[list], ${customDropdown}`)
      || !["text", "email", "tel", "url"].includes(control.type)) return "";
    const caption = label(control);
    if (!caption || caption.length > 90 || /@|https?:\/\/|\d{5}/i.test(caption) || contactKey(control)
      || /\b(password|passcode|ssn|passport number|social security|birth|gender|race|religion|disability|salary|authorization|authorized|sponsor|confirm|re enter|retype|reference|recruiter|emergency|manager|supervisor|company|employer)\b/.test(normalize(caption))) return "";
    return caption;
  }

  function scanAI() {
    pendingAI.clear();
    if (!isSupportedPage()) return [];
    const candidates = [];
    for (const control of pageControls("input")) {
      const caption = aiCaption(control);
      if (!caption) continue;
      const token = crypto.getRandomValues(new Uint32Array(4)).join("-");
      pendingAI.set(token, { control, caption, type: control.type, page: location.href });
      candidates.push({ token, caption, type: control.type });
      if (candidates.length === 30) break;
    }
    return candidates;
  }

  function applyAI(token, answer) {
    const entry = pendingAI.get(token);
    pendingAI.delete(token);
    if (!entry || !isSupportedPage() || entry.page !== location.href || typeof answer !== "string") return false;
    const { control, caption, type } = entry;
    const value = answer.trim();
    if (!value || value.length > 500 || aiCaption(control) !== caption || control.type !== type
      || (control.maxLength >= 0 && value.length > control.maxLength)) return false;
    return write(control, "value", value);
  }

  function isEmpty(control) {
    if (control instanceof HTMLSelectElement) {
      const selected = control.selectedOptions[0];
      return !selected || !selected.value || placeholder.test(normalize(selected.text));
    }
    if (control.matches(customDropdown) && control.getAttribute("aria-valuetext")?.trim()) return false;
    if (control instanceof HTMLInputElement) return !control.value.trim();
    const caption = labelText(control);
    return !caption || placeholder.test(normalize(caption));
  }

  function nativeOptions(control) {
    return Array.from(control.options)
      .filter(option => option.value && !option.matches(":disabled") && !option.closest("[hidden]"))
      .filter(option => !placeholder.test(normalize(option.text)))
      .map(option => ({ caption: option.text.trim(), control: option, value: option.value }));
  }

  function exactText(value) {
    return value.trim().replace(/\s+/g, " ").toLowerCase();
  }

  function popupOptions(control) {
    const ids = (control.getAttribute("aria-controls") || control.getAttribute("aria-owns") || "").trim().split(/\s+/);
    const listboxes = ids.map(id => relatedElement(control, id)).filter(node =>
      node?.matches("[role=listbox]:not([aria-multiselectable=true])") && eligible(node));
    if (listboxes.length !== 1) return [];
    return [...listboxes[0].querySelectorAll("[role=option]")].filter(option =>
      option.closest("[role=listbox]") === listboxes[0] && eligible(option));
  }

  async function chooseOption(control, answer, page, stillMatches) {
    const expected = exactText(answer);
    if (!expected) return false;
    if (control instanceof HTMLSelectElement) {
      if (control.multiple || control.size > 1) return false;
      const options = nativeOptions(control).filter(option =>
        exactText(option.caption) === expected || exactText(option.value) === expected);
      return options.length === 1 && write(control, "selectedIndex", options[0].control.index);
    }
    if (!control.matches("[aria-expanded]") || !(control instanceof HTMLElement)) return false;
    if (control.matches("button[type=submit], button[type=reset]") || (control.form && control.type === "submit")) return false;
    const opened = !popupOptions(control).length && control.getAttribute("aria-expanded") === "false";
    if (opened) control.click();

    // Some widgets attach the list on the next render, after the opening click.
    for (let attempt = 0; attempt < 10; attempt++) {
      if (location.href !== page || !eligible(control) || !isEmpty(control) || !stillMatches()) return false;
      const available = popupOptions(control);
      const matches = available.filter(option =>
        exactText(option.getAttribute("aria-label") || labelText(option)) === expected);
      if (matches.length > 1 || available.some(option => option.getAttribute("aria-selected") === "true")) break;
      if (matches.length === 1) {
        const [option] = matches;
        option.click();
        // Only count the click when the widget reflects the selected answer.
        await new Promise(resolve => setTimeout(resolve, 0));
        return option.getAttribute("aria-selected") === "true"
          || [control.value, control.getAttribute("aria-valuetext"), labelText(control)]
            .some(value => typeof value === "string" && exactText(value) === expected);
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (opened && location.href === page && eligible(control) && control.getAttribute("aria-expanded") === "true") {
      control.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
    return false;
  }

  async function chooseSmartRecruitersCity(control, contacts, page) {
    if (location.hostname !== "jobs.smartrecruiters.com" || !location.pathname.startsWith("/oneclick-ui/")) return false;
    const host = control.getRootNode().host?.getRootNode().host;
    if (!host?.matches("spl-autocomplete[data-test='location-autocomplete']")) return false;
    const [city, savedRegion] = contacts.city.split(",").map(part => part.trim());
    const region = savedRegion || (/^[a-z]{2}$/i.test(contacts.region || "") ? contacts.region : "");
    const country = exactText(contacts.country || "");
    if (city.length < 3 || host.value || !write(control, "value", city)) return false;
    for (let attempt = 0; attempt < 18; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      if (location.href !== page || !eligible(control) || control.value !== city || host.value) return false;
      const list = relatedElement(control, control.getAttribute("aria-controls"));
      if (!list?.matches("[role=listbox]") || !eligible(list)) continue;
      const choices = [...list.querySelectorAll("spl-select-option")].filter(option => {
        const [name, state = "", code = ""] = labelText(option).split(",");
        if (!eligible(option) || exactText(name) !== exactText(city)) return false;
        if (region && exactText(state) !== exactText(region)) return false;
        if (!country) return true;
        const countryCode = code.trim().toUpperCase();
        return /^[A-Z]{2}$/.test(countryCode) && (exactText(countryCode) === country
          || exactText(new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode)) === country);
      });
      if (choices.length > 1) break;
      if (choices.length === 1) {
        const [choice] = choices;
        const target = choice.querySelector(".c-spl-autocomplete-option-content");
        if (!target || !eligible(target)) break;
        target.click();
        await new Promise(resolve => setTimeout(resolve, 0));
        if (host.value?.id === choice.getAttribute("value")) return true;
        break;
      }
    }
    if (location.href === page && eligible(control) && control.value === city && !host.value) {
      write(control, "value", "");
    }
    return false;
  }

  function write(control, property, value) {
    const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, property).set.call(control, value);
    control.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    control.dispatchEvent(new Event("change", { bubbles: true }));
    return control[property] === value;
  }

  function radioQuestion(radio) {
    const group = radio.closest("fieldset, [role=radiogroup]");
    const legend = group?.querySelector(":scope > legend");
    return label(group || radio) || labelText(legend);
  }

  function describe(control) {
    if (!eligible(control) || control.matches("input[list]")) return;
    if (control.type === "radio") {
      if (!control.name) return;
      const group = [...control.getRootNode().querySelectorAll("input[type=radio]")].filter(other =>
        other.name === control.name && other.form === control.form);
      if (group.some(other => other.checked)) return;
      const available = group.filter(eligible);
      if (available[0] !== control) return;
      const caption = radioQuestion(control);
      const key = repeatKey(caption);
      if (!key || !available.every(other => radioQuestion(other) === caption)) return;
      const options = available.map(other => ({ caption: label(other), control: other, value: other.value }));
      return { key, caption, options };
    }
    if (!isEmpty(control)) return;
    const caption = label(control);
    const key = repeatKey(caption);
    if (!key) return;
    if (control instanceof HTMLSelectElement && !control.multiple) {
      return { key, caption, options: nativeOptions(control) };
    }
    if (control.matches(customDropdown)) return { key, caption, options: [], dropdown: true };
    if (control.type === "text" && key === "gender") return { key, caption, options: [], dropdown: false };
  }

  async function scan(contacts, savedAnswers) {
    pending.clear();
    if (!isSupportedPage()) return { unsupported: true };
    const page = location.href;
    const controls = pageControls(`input, select, ${customDropdown}`).filter(control =>
      eligible(control) && !control.matches("input[list]")
      && (["text", "email", "tel", "url"].includes(control.type)
        || control instanceof HTMLSelectElement || control.matches(customDropdown)));
    const fields = controls.map(control => ({ control, key: contactKey(control) }));
    const primaryEmails = fields.filter(field => field.key === "email");
    const primaryEmail = primaryEmails.length === 1 ? primaryEmails[0].control : undefined;
    // Fill the primary email before its confirmation, even if the fields live in different components.
    fields.sort((a, b) => Number(a.key === "confirmEmail") - Number(b.key === "confirmEmail"));
    let filled = 0;
    for (const { control, key } of fields) {
      const value = contacts[key === "confirmEmail" ? "email" : key];
      if (!key || !value || fields.filter(field => field.key === key).length !== 1) continue;
      if (location.href !== page || !eligible(control) || !isEmpty(control) || contactKey(control) !== key) continue;
      if (key === "confirmEmail" && (primaryEmail?.value !== value || !eligible(primaryEmail))) continue;
      if (control instanceof HTMLSelectElement || control.matches(customDropdown)) {
        if ((key === "city" && await chooseSmartRecruitersCity(control, contacts, page))
          || (isEmpty(control) && await chooseOption(control, value, page, () => contactKey(control) === key))) filled++;
        continue;
      }
      if (control.maxLength >= 0 && value.length > control.maxLength) continue;
      if (write(control, "value", value)) filled++;
    }

    const questions = [];
    if (location.href !== page) return { filled, questions };
    for (const control of pageControls(`select, input[type=radio], input[type=text], input:not([type]), ${customDropdown}`)) {
      const question = describe(control);
      if (!question || !savedAnswers.includes(question.key)) continue;
      if (question.caption.length > 500 || question.options.length > 50
        || question.options.some(option => option.caption.length > 240)) continue;
      if (!question.options.length && question.dropdown === undefined) continue;
      const token = crypto.getRandomValues(new Uint32Array(4)).join("-");
      pending.set(token, { control, question, page });
      questions.push({
        token, key: question.key, caption: question.caption,
        dropdown: question.dropdown,
        options: question.options.map(option => option.caption)
      });
    }
    return { filled, questions };
  }

  async function apply(token, answer) {
    const entry = pending.get(token);
    pending.delete(token);
    if (!entry || !isSupportedPage() || location.href !== entry.page) return false;
    const { control, question } = entry;
    const current = describe(control);
    if (!current || current.key !== question.key || current.caption !== question.caption || current.dropdown !== question.dropdown) return false;
    if (!question.options.length && !current.options.length && typeof answer === "string") {
      const value = answer.trim();
      if (!value || value.length > 120 || (control.maxLength >= 0 && value.length > control.maxLength)) return false;
      if (question.dropdown) {
        return chooseOption(control, value, entry.page, () => label(control) === question.caption);
      }
      return write(control, "value", value);
    }
    if (!Number.isInteger(answer)) return false;
    const option = question.options[answer];
    if (!option) return false;
    const selected = current.options.find(candidate =>
      candidate.control === option.control && candidate.caption === option.caption && candidate.value === option.value);
    if (!selected) return false;
    if (control.type === "radio") return write(selected.control, "checked", true);
    return write(control, "selectedIndex", selected.control.index);
  }

  globalThis.applicationAutofill = { scan, apply, scanAI, applyAI };
})();
