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

  function normalize(value) {
    return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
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
    return references.map(id => labelText(document.getElementById(id))).filter(Boolean).join(" ")
      || control.getAttribute("aria-label")?.trim()
      || Array.from(control.labels || [], labelText).filter(Boolean).join(" ");
  }

  function eligible(control) {
    return control.isConnected && !control.matches(":disabled, [readonly]")
      && !control.closest("[hidden], [inert], [aria-hidden=true], [aria-disabled=true]")
      && control.getClientRects().length > 0
      && getComputedStyle(control).visibility === "visible";
  }

  function contactKey(control) {
    const caption = normalize(label(control));
    const labeled = Object.keys(contactLabels).find(key => contactLabels[key].test(caption));
    const token = (control.autocomplete || "").toLowerCase().trim().split(/\s+/).at(-1);
    const hinted = Object.hasOwn(autocompleteFields, token) ? autocompleteFields[token] : undefined;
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

  function isEmpty(control) {
    if (control instanceof HTMLSelectElement) {
      const selected = control.selectedOptions[0];
      return !selected || !selected.value || /^(?:please )?(?:select|choose)(?: one| an option)?$/.test(normalize(selected.text));
    }
    return !control.value.trim();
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
    if (!eligible(control)) return;
    if (control.type === "radio") {
      if (!control.name) return;
      const group = [...document.querySelectorAll("input[type=radio]")].filter(other =>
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
      const options = Array.from(control.options)
        .filter(option => option.value && !option.matches(":disabled") && !option.hidden)
        .filter(option => !/^(?:please )?(?:select|choose)(?: one| an option)?$/.test(normalize(option.text)))
        .map(option => ({ caption: option.text.trim(), control: option, value: option.value }));
      return { key, caption, options };
    }
    if (control.type === "text" && key === "gender") return { key, caption, options: [] };
  }

  function scan(contacts, savedAnswers) {
    pending.clear();
    if (!isSupportedPage()) return { unsupported: true };
    const page = location.href;
    const textFields = [...document.querySelectorAll("input")].filter(control =>
      ["text", "email", "tel", "url"].includes(control.type) && eligible(control));
    const fields = textFields.map(control => ({ control, key: contactKey(control) }));
    let filled = 0;
    for (const { control, key } of fields) {
      if (!key || !contacts[key] || fields.filter(field => field.key === key).length !== 1) continue;
      if (location.href !== page || !eligible(control) || !isEmpty(control) || contactKey(control) !== key) continue;
      if (control.maxLength >= 0 && contacts[key].length > control.maxLength) continue;
      if (write(control, "value", contacts[key])) filled++;
    }

    const questions = [];
    if (location.href !== page) return { filled, questions };
    for (const control of document.querySelectorAll("select, input[type=radio], input[type=text], input:not([type])")) {
      const question = describe(control);
      if (!question || !savedAnswers.includes(question.key)) continue;
      if (question.caption.length > 500 || question.options.length > 50
        || question.options.some(option => option.caption.length > 240)) continue;
      if (!question.options.length && control.type !== "text") continue;
      const token = crypto.getRandomValues(new Uint32Array(4)).join("-");
      pending.set(token, { control, question, page });
      questions.push({
        token, key: question.key, caption: question.caption,
        options: question.options.map(option => option.caption)
      });
    }
    return { filled, questions };
  }

  function apply(token, answer) {
    const entry = pending.get(token);
    pending.delete(token);
    if (!entry || !isSupportedPage() || location.href !== entry.page) return false;
    const { control, question } = entry;
    const current = describe(control);
    if (!current || current.key !== question.key || current.caption !== question.caption) return false;
    if (!question.options.length && !current.options.length && typeof answer === "string") {
      const value = answer.trim();
      if (!value || value.length > 120 || (control.maxLength >= 0 && value.length > control.maxLength)) return false;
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

  globalThis.applicationAutofill = { scan, apply };
})();
