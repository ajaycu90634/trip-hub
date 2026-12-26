# Trip Hub

A small web app for two people travelling together. It keeps the trip plan, checklists,
tickets and shared expenses on the phone, so it works with no signal.

- **Plan**: a day-by-day timeline you swipe through. Add or change plans, tick each one when
  it is done, and review what you managed. A trip can be loaded from a file or started in the app.
- **Checklists**: things to do before leaving, packing, and a list for each day. Packing can be
  sorted by bag: say, type or paste what went in, and see what is in each bag and where.
- **Bookings and files**: booking references, with PDFs and photos that open offline.
- **Money**: who paid, who owes whom, and totals in two currencies. A photo of a receipt
  fills in the amount, the shop and the date.

- **Phone sync** (optional): the two phones keep each other up to date through a private
  GitHub repository that you own. Trip data and files are encrypted on the phone before they
  are sent; files in the Passports & visa folder are never sent.

## Privacy

This repository holds only the app. It contains no trip, no names and no documents.
Each phone loads its own trip file, and everything stays in that phone's storage.
Receipt photos are read on the phone itself.

Nothing is sent anywhere unless you turn on phone sync. Sync stores one file in a private
repository of your own. The file is encrypted on the phone before it is sent (AES-256-GCM),
so GitHub holds only locked text. Tickets, receipt photos and other files are encrypted the same
way, one by one. Files in the Passports & visa folder are never sent.

## Using it on an iPhone

1. Open the site in Safari.
2. Tap Share, then Add to Home Screen.
3. Open Trip Hub from its icon and load your trip file.

## Credits

- [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla, Apache-2.0 licence, shows PDFs.
- [Tesseract.js](https://github.com/naptha/tesseract.js), Apache-2.0 licence, reads receipt photos.
  Its English language data comes from the Tesseract project.

Their licence files are in the `vendor` folder.
