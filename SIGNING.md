# Signing the installer

Today `PhoneDeckSetup.exe` is not signed. Windows SmartScreen shows "Windows protected your PC" the first
time someone runs it, and they have to click **More info → Run anyway**. Signing removes the
"unknown publisher" part. SmartScreen can still warn a new file until enough people have downloaded it.

Nothing here has been bought or applied for. These are the options, cheapest first. Check prices and
terms on each site before you choose; they change.

## 1. SignPath Foundation (free for open source)

- Free code signing for open-source projects. Phone Deck qualifies on paper: public repo, MIT licence.
- You apply on signpath.org with the repo link. They review the project.
- The installer must then be **built by GitHub Actions** from the public repo (not on this PC), so they can
  see that the signed file came from the public source. That means adding a workflow that runs
  `installer/build.ps1` on a Windows runner and sends the result to SignPath for signing.
- The certificate is in SignPath Foundation's name, with Phone Deck listed as the product.

**What you do:** apply. **What I do after approval:** the GitHub Actions workflow and the release steps.

## 2. Azure Trusted Signing (paid, low monthly fee)

- Microsoft's own signing service, billed monthly (a small fixed fee at the time of writing).
- Needs an Azure account with a card, plus identity verification. Individual developers have been
  accepted in some countries and not others: check that Romania is supported.

## 3. A classic code-signing certificate (paid, yearly)

- From a certificate authority (Certum's open-source certificate is the cheapest of these).
- Since 2023 the key must live on a hardware token or in the cloud, so there is usually a token to buy too.

## Mac

The Mac app needs an Apple Developer account (paid, yearly) to be signed and notarized. Without it,
people open it with right-click → Open the first time. Nothing free exists for this.

## Recommendation

Start with **SignPath Foundation**: it costs nothing, and moving the build to GitHub Actions is worth
doing anyway (anyone can then check that the release matches the code).
