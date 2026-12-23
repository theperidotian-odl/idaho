# Manager sign-in (Apps Script)

Managers sign in on the site's **My Team** page with one private code per team. This script is attached to the Command Center:
it checks the code and answers with that team's players (age and signature heroes). It keeps no names, emails or Google
accounts, only a salted hash of each code.

Only Contenders and Olympics teams can have a manager. Overwatch League teams are always automated.

## Set up (once, under the Google account that owns the sheet)

1. In the Command Center, open **Extensions > Apps Script**. Replace the contents of `Code.gs` with `Managers.gs`.
2. In **Project Settings**, tick "Show appsscript.json manifest file in editor", replace that file with `appsscript.json`, and save.
3. Reload the Command Center, choose **Managers > Set up the Managers tab**, and allow access.
4. In Apps Script, choose **Deploy > New deployment > Web app**: execute as *Me*, access *Anyone*. Copy the web app address.
5. In the Settings tab, add a row: `Manager app URL` in column A and the address in column B. The My Team button appears on every page at the next site build (until then the page exists but nothing links to it).

## Day to day

- **New manager, or a lost or leaked code:** **Managers > New code for a team…**. The code is shown once. The old one stops working.
- **Take access away:** **Managers > Remove a team's code…**.
- **A team's code (tricode) changes:** change it on the Managers tab too.
- **Signings:** managers ask in Discord. Change the player's team on the Players tab, never on a match day.
- **The script changes:** paste the new version, then **Deploy > Manage deployments**, edit the deployment and pick **New version**.
  Until then the web app keeps running the old script.
- **Never delete `CODE_SALT`** in the script's properties: every code would stop working.

After 100 wrong codes in 10 minutes, sign-in pauses for everyone until the next 10 minutes.
