# POS app (planned)

The counter app for outlets: React Native (Expo) on Android tablets.

It is scaffolded in the outlet phase of the plan (after the commissary hub and customer A/R).
Requirements it is built for:

- Keeps selling when the internet drops: local database on the tablet, sync when back online.
- Prints to Bluetooth or USB thermal receipt printers and opens the cash drawer.
- PIN switching between staff on a shared tablet.
- Uses `@pos/domain` for FIFO stock deduction, near-expiry pricing and combo deductions,
  so prices on the tablet always match the server.
