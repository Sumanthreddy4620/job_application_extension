const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { createServer } = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const source = readFileSync(process.argv[3] || join(__dirname, "../autofill.js"));
const fixture = `<!doctype html>
<meta charset="utf-8">
<label>Country <input id="country" role="combobox" aria-controls="countries" aria-expanded="false"></label>
<div id="countries" role="listbox" hidden>
  <div role="option" data-value="CA">Canada</div>
  <div role="option" data-value="US">United States</div>
</div>
<input id="country-code" type="hidden">
<label>State
  <select id="region"><option value="">Select</option><option value="WA">Washington</option></select>
</label>
<label>City <input id="city" role="combobox" aria-controls="cities" aria-expanded="false"></label>
<div id="cities" role="listbox" hidden><div role="option">Seattle</div><div role="option">Seattle</div></div>
<label>Postal code <input id="zip" list="postal-codes"><datalist id="postal-codes"><option value="98101"></datalist></label>
<label>Gender <input id="gender" role="combobox" aria-controls="genders" aria-expanded="false"></label>
<div id="genders" role="listbox" hidden><div role="option">Woman</div><div role="option">Man</div></div>
<pre id="result">Pending</pre>
<script src="/autofill.js"></script>
<script>
(async () => {
  const get = id => document.getElementById(id);
  function check(condition, reason) { if (!condition) throw new Error(reason); }
  function connect(controlId, listId, select) {
    const control = get(controlId);
    const list = get(listId);
    control.addEventListener("click", () => {
      control.setAttribute("aria-expanded", "true");
      setTimeout(() => { list.hidden = false; }, 30);
    });
    list.addEventListener("click", ({ target }) => {
      if (!target.matches('[role="option"]')) return;
      select(target);
      control.value = target.textContent;
      control.setAttribute("aria-expanded", "false");
      list.hidden = true;
    });
  }
  let typed = 0;
  let repeatSelections = 0;
  get("country").addEventListener("input", () => typed++);
  get("gender").addEventListener("input", () => typed++);
  connect("country", "countries", option => { get("country-code").value = option.dataset.value; });
  connect("city", "cities", () => { throw new Error("Ambiguous option selected"); });
  connect("gender", "genders", () => { repeatSelections++; });
  try {
    const engine = globalThis.applicationAutofill;
    const report = await engine.scan({ country: "Canada", region: "Washington", city: "Seattle", postalCode: "98101" }, ["gender"]);
    check(get("country-code").value === "CA", "Country text was " + get("country").value + " but the option value was " + get("country-code").value);
    check(get("region").value === "WA", "Native contact dropdown selection missing");
    check(report.filled === 2 && !get("city").value && !get("zip").value, "Ambiguous or datalist entry was filled");
    check(repeatSelections === 0 && !get("gender").value, "Repeat dropdown changed before confirmation");
    const gender = report.questions.find(question => question.key === "gender");
    check(await engine.apply(gender.token, "Woman"), "Confirmed repeat dropdown was not selected");
    check(repeatSelections === 1 && get("gender").value === "Woman" && typed === 0, "Typed text used instead of an option click");
    await engine.scan({ country: "United States", region: "Washington" }, []);
    check(get("country-code").value === "CA", "Existing selection was overwritten");

    document.body.insertAdjacentHTML("beforeend", '<div id="components"></div>');
    const root = get("components").attachShadow({ mode: "open" });
    root.innerHTML = '<label>First name* <input autocomplete="given-name"></label>'
      + '<label>Last name* <input autocomplete="family-name"></label>'
      + '<label>Email* <input type="email" autocomplete="email"></label>'
      + '<label>Confirm your email* <input type="email" autocomplete="email"></label>'
      + '<span id="tel-label">Phone number</span><input type="tel" aria-labelledby="tel-label">'
      + '<div aria-hidden="true"><div id="hidden-component"></div></div>';
    root.querySelector("#hidden-component").attachShadow({ mode: "open" }).innerHTML =
      '<input autocomplete="given-name" aria-label="First name">';
    const profile = { firstName: "Jamie", lastName: "Sample", email: "jamie@example.test", phone: "3125550141" };
    const shadowReport = await engine.scan(profile, []);
    check(shadowReport.filled === 5, "Shadow inputs or confirm email were missed");
    const fields = [...root.querySelectorAll("input")];
    check(fields[0].value === "Jamie" && fields[1].value === "Sample" &&
      fields[2].value === profile.email && fields[3].value === profile.email && fields[4].value === profile.phone,
      "Shadow fields received incorrect values");
    fields[2].value = "different@example.test";
    fields[3].value = "";
    await engine.scan(profile, []);
    check(!fields[3].value, "Confirmation should stay empty when the primary email differs");

    get("city").closest("label").remove();
    const autocomplete = document.createElement("spl-autocomplete");
    autocomplete.setAttribute("data-test", "location-autocomplete");
    root.append(autocomplete);
    const widget = autocomplete.attachShadow({ mode: "open" });
    widget.innerHTML = '<div id="entry"></div><div id="suggestions" role="listbox" hidden></div>';
    const entry = widget.querySelector("#entry").attachShadow({ mode: "open" });
    entry.innerHTML = '<label>City* <input role="combobox" aria-controls="suggestions" aria-expanded="false"></label>';
    const field = entry.querySelector("input");
    const list = widget.querySelector("#suggestions");
    field.addEventListener("input", () => setTimeout(() => {
      list.hidden = !field.value;
      list.innerHTML = field.value === "Chicago"
        ? '<spl-select-option value="US_IL_CITY_chicago"><div class="c-spl-autocomplete-option-content">Chicago, IL, US</div></spl-select-option>'
        : "";
    }, 30));
    list.addEventListener("click", event => {
      const option = event.target.closest("spl-select-option");
      if (!option) return;
      autocomplete.value = { id: option.getAttribute("value") };
      field.value = option.textContent;
      list.hidden = true;
    });
    const cityReport = await engine.scan({city: "Chicago", region: "IL", country: "United States"}, []);
    check(cityReport.filled === 1 && autocomplete.value?.id === "US_IL_CITY_chicago",
      "City suggestion was not committed");
    autocomplete.value = undefined;
    field.value = "";
    const unmatched = await engine.scan({city: "Unlisted", country: "US"}, []);
    check(unmatched.filled === 0 && !field.value && !autocomplete.value, "Unmatched city search was left behind");
    get("result").textContent = "DROPDOWN_CHECKS_PASSED";
  } catch (error) {
    get("result").textContent = "FAIL: " + error.message;
  }
})();
</script>`;

const profile = mkdtempSync(join(tmpdir(), "autofill-dropdown-test-"));
const browserPath = process.argv[2] || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const server = createServer((request, response) => {
  if (request.url === "/autofill.js") {
    response.writeHead(200, { "Content-Type": "text/javascript" }).end(source);
  } else {
    response.writeHead(200, { "Content-Type": "text/html" }).end(fixture);
  }
});
server.listen(0, "127.0.0.1", () => {
  const browser = spawn(browserPath, [
    "--headless", "--no-first-run", "--disable-background-networking", "--dump-dom", "--no-proxy-server",
    "--host-resolver-rules=MAP jobs.smartrecruiters.com 127.0.0.1",
    "--virtual-time-budget=7000", `--user-data-dir=${profile}`,
    `http://jobs.smartrecruiters.com:${server.address().port}/oneclick-ui/test`
  ]);
  let output = "";
  let errors = "";
  browser.stdout.on("data", chunk => { output += chunk; });
  browser.stderr.on("data", chunk => { errors += chunk; });
  browser.on("error", error => { errors += error.message; });
  const watchdog = setTimeout(() => browser.kill(), 20000);
  browser.on("close", code => {
    clearTimeout(watchdog);
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    assert.equal(code, 0, errors);
    const result = output.match(/<pre id="result">(.*?)<\/pre>/s)?.[1];
    assert.equal(result, "DROPDOWN_CHECKS_PASSED");
    console.log("Checks passed: dropdowns, shadow fields, email confirmation, city selection, and missing suggestions.");
  });
});
