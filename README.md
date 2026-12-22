# Application Autofill

A personal Chrome extension for filling contact details and reusing confirmed answers on company job applications. The profile stays in Chrome storage on this device.

## Install

1. In Chrome, open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the **Application Autofill** folder that contains `manifest.json`.
4. Open **Application Autofill** from the extensions menu, enter your details under **Edit saved profile**, and click **Save profile**. Blank values are omitted. To clear the profile, blank all the fields and save.

## Use

1. Open a company application and click **Fill application**. Use Indeed’s built-in flow when the application stays on Indeed.
2. Review the contact details. For each suggested repeat answer, choose **Apply answer** or **Skip**. Changing an answer here applies to that field only.
3. On a multi-step form, run the extension again after advancing to the next step. Review the form and submit it yourself.

## Form coverage

The extension matches common English field labels and standard browser autofill hints. It fills empty contact inputs and selects matching options in standard dropdowns and supported custom dropdowns. For repeat answers, it waits for confirmation before choosing the option. Use the wording shown in the dropdown, such as **United States** or **Washington**. Existing answers and ambiguous contact fields stay untouched.

Company sites vary. The extension can read fields inside components with open shadow roots, including the contact fields on SmartRecruiters Easy Apply. On that form, it searches City and selects one matching location when the suggestions identify it. If a city name is ambiguous, you can enter the city and state code in your profile, such as **Chicago, IL**. Other search-only controls, embedded forms, and unfamiliar wording may require manual entry. If the application asks a different authorization or sponsorship question from the one you saved, check the wording and choose the answer that applies.

## Optional Groq field matching

1. Open **Groq settings** in the extension. Choose **Import .env file** and select a local file with one `GROQ_API_KEY` assignment, or paste your [Groq API key](https://console.groq.com/keys) and click **Save key for this session**. Save an empty key field to clear it. Import or enter it again after restarting the browser or reloading the extension.
2. On a company application, click **Fill application** for the standard workflow. Click **Find fields with AI** to look for additional matches among unfamiliar text fields.
3. Review each proposed match and select **Apply answer** or **Skip**. The extension uses saved contact details for matches and waits for confirmation before filling.

The AI button sends field labels, input types, and supported profile field names to Groq. Saved profile values, the application URL, and résumé files are kept out of the Groq request. Your API key goes directly to Groq for authentication from the extension popup. The standard fill button works without a Groq key.

Keep your `.env` file outside the extension folder and Git repositories. For example:

```dotenv
GROQ_API_KEY=gsk_REPLACE_WITH_YOUR_KEY
```

The extension reads the file only when you select it. It copies the Groq key into browser session memory and ignores the other lines.

## Test dropdown selection

Run `node tests/dropdowns.cjs` from the extension folder with Node.js and Chrome installed. You can pass a Chromium-based browser executable as the first argument. The test runs a local sample form in a disposable browser profile.
