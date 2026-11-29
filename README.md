# Trip Hub

A small web app for two people travelling together. It keeps the trip plan, checklists,
tickets and shared expenses on the phone, so it works with no signal.

- **Plan**: a day-by-day timeline you swipe through.
- **Checklists**: things to do before leaving, packing, and a list for each day.
- **Bookings and files**: booking references, with PDFs and photos that open offline.
- **Money**: who paid, who owes whom, and totals in two currencies. A photo of a receipt
  fills in the amount, the shop and the date.

## Privacy

This repository holds only the app. It contains no trip, no names and no documents.
Each phone loads its own trip file, and everything stays in that phone's storage.
Nothing is sent to a server. Receipt photos are read on the phone itself.

## Using it on an iPhone

1. Open the site in Safari.
2. Tap Share, then Add to Home Screen.
3. Open Trip Hub from its icon and load your trip file.

## Credits

- [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla, Apache-2.0 licence, shows PDFs.
- [Tesseract.js](https://github.com/naptha/tesseract.js), Apache-2.0 licence, reads receipt photos.
  Its English language data comes from the Tesseract project.

Their licence files are in the `vendor` folder.
