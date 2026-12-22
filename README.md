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

The extension matches common English field labels and standard browser autofill hints. It fills empty contact inputs and offers confirmed answers for supported native dropdowns, grouped radio buttons, and plain gender text inputs. On a dropdown or radio group, the saved answer must match an available label, ignoring case and extra spaces. Existing answers and ambiguous contact fields stay untouched.

Company sites vary. Custom widgets, embedded forms, and unfamiliar wording may require manual entry. If the application asks a different authorization or sponsorship question from the one you saved, check the wording and choose the answer that applies.
