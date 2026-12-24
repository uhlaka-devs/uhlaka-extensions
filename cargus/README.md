# Cargus

Delivery by Cargus (ADR 0079): its price at checkout, Ship & Go lockers, the
AWB with its label and cash on delivery, and the parcel followed until it is
delivered.

1. Install it in Extensions → From the list of extensions (or its signed file,
   from this repository's releases).
2. In Settings → Shop → Delivery, under Cargus, add the API key (the subscription key from Cargus's
   developer portal, urgentcargus.portal.azure-api.net), and the user and
   password of the account. The pick-up point the courier comes to is the
   account's first, unless you give its id.
3. Choose the price of delivery: **fixed** (the default; checkout never
   waits for Cargus) or **courier** (Cargus's calculation for the parcel's
   weight and the buyer's town; the fixed price stands in when Cargus does not
   answer).
4. Give products their weight (the product's form, in kilograms).

The AWB is made with the Standard service (34) to the door, and Ship & Go
(38) to a point. **Make the AWB** in the Orders screen, or "by itself" in the
settings, works as with Fan Courier: the label (PDF) on the order, the cash to
collect when it is paid on delivery, then Sent and Completed as Cargus reports
the parcel. The order's page shows its shipment, under "Cargus shipments".

Before it makes an AWB, the extension asks Cargus whether it has one with the
order's reference (`order-1042-9f3c2a7b1d5e`: its number and the end of its id).
So when Cargus made the AWB and the answer was lost on the way, the next try takes
that one over. When Cargus cannot say, no AWB is made and the button says to try
again later.

Cargus's API is called as its documentation describes: `/LoginUser`,
`/PickupLocations`, `/PudoPoints`, `/ShippingCalculation`, `/Awbs`,
`/Awbs/GetByDate`, `/AwbDocuments` and `/AwbTrace`. The tests answer it in their place; try the
first orders with a test account.
