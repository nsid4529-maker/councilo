# Councilo council assistant — Chrome prototype

This extension runs in your own desktop Chrome session. It helps with council tax forms for Newham and Southwark using details you explicitly confirmed in Councilo. It does not sign in, solve CAPTCHAs, accept declarations, make payments or submit a completed form.

## Install and use

1. Download and unzip `borough-extension.zip` from Councilo, or use this `extension` directory from the source project.
2. In desktop Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the folder containing `manifest.json`. This prototype is not a Chrome Web Store installation.
3. Open or reload the [Councilo app](https://councilo.example.com/) in the same Chrome browser. The app detects the installed helper.
4. Choose your council task, review every supplied detail, and explicitly start the helper. A supported official council page opens in a new tab using your existing Chrome session.
5. In its **Councilo council assistant** panel, select **Start**. Review the field list, choose **Fill this step**, check the filled values, then use the council page yourself to navigate or submit. The helper never clicks council Next, Continue, moving-route or submit controls.
6. Complete unknown questions, login, verification, payments and declarations yourself. The helper leaves final submission to you. **Stop** removes its temporary facts; values already entered in the council form remain for you to review or clear.

The first deterministic mappings cover Southwark's inspected **First name**, **Surname**, and **within Southwark / out of Southwark / into Southwark** moving choices, plus Newham's inspected **Tenant** and **Owner** radio controls when you explicitly supplied that housing status. Other/unspecified tenure never selects a radio. Date of birth is optional: a supplied canonical date can fill a native date control or an explicitly labelled `dd/mm/yyyy` input. Southwark's currently inspected birth-date field has no observed format, so it remains manual. Mobile and home telephone numbers are optional confirmed facts for a reviewed mapping; they are never invented or reformatted. Skipped details are flagged as missing. Title, on-behalf and person/organisation questions remain manual. Moving-route navigation is manual. All continuation is manual, including pages whose visible fields the helper recognises.

Generic queries can start at the official council hub or the inspected council contact route. This does not mean every page or every form is mapped. Newham's e-billing route is also allowed, but PINs and credentials are never read or filled. Discount/refund forms that have not been inspected are not granted extension access. Use council links manually; unsupported domains terminate the helper session.

## Optional AI planning

Without AI consent, this is a deterministic, bounded form helper. If you separately opt in, **Plan this step** asks the Councilo server to map visible, non-sensitive field labels to your already-confirmed facts. The request passes through your originating, signed-in Councilo tab. No API key is stored in the extension. The planner cannot invent values, execute code or add browser permissions. You review its proposed mapping before **Fill this step** changes anything. If the server or API is unavailable, the helper says so and retains the deterministic mappings.

## Data and boundaries

Facts are stored only in Chrome's extension session memory for at most 30 minutes, keyed to the new council tab. They are removed when that tab closes, you stop, the session expires, or the browser/extension restarts. They are not synced or written to extension local storage. The originating Councilo tab must stay open for optional AI planning. The extension does not read your Councilo vault directly.

Only the listed Councilo origin and exact council domains/paths are allowed. Newham's shared portal additionally requires the page title to identify **London Borough of Newham** before it fills. No hidden fields or password values are read. No prefilled differing value is overwritten. Every council navigation action is manual: labels such as Next or Continue do not prove a step is non-final. Changed or unknown forms stop filling for manual review. The temporary session retains its existing expiry and bounded job policy.

The extension package and policy tests do not prove compatibility with every live council form. Developer-mode installation and a resident's authenticated, end-to-end journey still need testing before broad release.


## Updating the helper

Linked moving-plan runs require helper version 0.3.0 (protocol 3). Existing manually prepared runs also support version 0.2.0 (protocol 2). The new helper checks the signed-in resident and saved moving-plan/workspace revision before every fill or AI plan; changed or unavailable records stop the run. Publishing Councilo updates the downloadable ZIP, not a helper already installed in Chrome. Download and extract the new ZIP, use Reload for the updated unpacked folder in chrome://extensions (or load that new folder), and reload Councilo and any helper tabs. Councilo refuses to send linked moving-plan facts to older helpers. Saving or editing the moving plan requires a fresh reviewed run. Unsupported tenancy/ownership dates and ambiguous fields remain manual; the helper never submits a council form.

Every fill checks the signed-in Councilo identity and the revision of any copied saved profile. Changing council, saved details or consent stops the current run; reopen and review the task. Manually reviewed facts do not require saved-profile storage. Stop removes temporary helper facts, including while planning is pending, but never clears values already entered on the council website.

Moving runs that include a council tax account reference require helper **0.4.0 / protocol 4**. Reload the updated extension in Chrome; publishing Councilo does not update installed copies. The reference belongs to the old address for outgoing/within moves and the new address for incoming moves. Ambiguous within-borough account fields stay manual. A council report acknowledgement is not an account reference.

## Read-only Newham account capture (helper 0.5.0)

Councilo can request a one-off read of a council portal tab you explicitly select. The extension advertises `accountCaptureVersion: 1`; existing form helpers still use protocol 4. Reload this new unpacked extension and the Councilo/council tabs after updating. An already-installed 0.4.0 helper does not gain account capture merely because Councilo is updated.

The account reader checks the visible Newham authority, account number/address and selected tax year. It may switch only the inspected **Account activity** and **Account details** tabs, then restores the original tab when possible. It never signs in, opens Next/Continue, submits a form or pays anything. Missing and ambiguous values stay unknown or stop the read. Selected-year summaries are separate from explicit all-years/current-account figures; a receipt does not establish which instalment was paid. Councilo shows a preview and requires explicit encrypted-storage consent before saving.

Bill capture lists only visible **View Bill** links on the Newham bills page. Selection tokens last one minute and are bound to the originating Councilo session and council account. A separate resident action fetches only the observed same-origin bill-download route, with redirects refused and a 10 MB PDF/MIME/signature limit. PDF bytes remain temporary and go to Councilo's existing local render/redaction/review flow; the raw PDF, session URLs, cookies and portal credentials are never sent to Councilo's server. If the browser or council blocks a download, use the council's normal download and import that saved file manually. The extension does not bypass a browser block.

This feature has synthetic parser, session, navigation and PDF tests. Those do not prove every live council layout or browser download works. Unknown page layouts stop capture and retain manual import as the fallback. No Southwark account reader is enabled by this change.
