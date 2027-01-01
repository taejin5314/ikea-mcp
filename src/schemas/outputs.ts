import { z } from "zod";

// The shape of each tool's answer. The tool lists it as its outputSchema, and TypeScript holds the tool's code to it.

const store = { storeId: z.string(), storeLabel: z.string() };

const distanceKm = z.number().describe("In a straight line.");

const salesLocations = z
  .array(
    z.object({
      type: z.string(),
      division: z.string(),
      area: z.string().nullable(),
      aisle: z.string().nullable(),
      bin: z.string().nullable(),
    })
  )
  .describe("Where in the store to pick the item up.");

const restocks = z.array(z.object({ earliestDate: z.string(), latestDate: z.string(), quantity: z.number(), reliability: z.string() }));
const restocksWhenShort = restocks.optional().describe("The deliveries that IKEA expects at the store. Only when the store has too few and IKEA expects more.");

const stock = {
  availableForCashCarry: z.boolean(),
  inRange: z.boolean().nullable().describe("false: not sold at this store or in this country. null: IKEA did not say."),
  quantity: z.number().nullable(),
  messageType: z.string().nullable().describe("IKEA's level for the quantity, such as HIGH_IN_STOCK."),
  eligibleForStockNotification: z.boolean().nullable(),
  restocks: restocks.describe("The deliveries that IKEA expects at the store."),
  salesLocations,
  parts: z
    .array(z.object({ itemNo: z.string(), salesLocations }))
    .optional()
    .describe("Only for a set: its parts, each with its own place. The salesLocations of the set are then empty. IKEA does not say how many of each part."),
};

// IKEA's other keys, such as details, are passed on.
const errors = z
  .array(z.looseObject({ code: z.number(), message: z.string(), meaning: z.string() }))
  .describe("404: the store does not stock the item. 405: the store does not exist. 0: no usable answer from IKEA for the store.");

const salesPrice = z.object({
  amount: z.number(),
  currencyCode: z.string(),
  membersOnly: z.boolean().optional().describe("true: only members of IKEA Family pay amount. Everyone else pays regularAmount."),
  regularAmount: z.number().optional().describe("The price without the offer: for members only, or until validTo."),
  validTo: z.string().optional().describe("The last day of the offer."),
  lowerInStore: z.boolean().optional().describe("true: amount is the online price, and stores ask less."),
});

const look = {
  designText: z.string().nullable().describe("The color."),
  measureText: z.string().nullable().describe("The size. Empty when IKEA sends none."),
};

export const ProductOutput = z.object({
  itemNo: z.string(),
  name: z.string(),
  typeName: z.string(),
  salesPrice,
  pipUrl: z.string().describe("The product's page."),
  ...look,
  variants: z
    .array(z.object({ itemNo: z.string(), ...look, salesPrice }))
    .describe("The product's other colors and versions. IKEA lists at most six."),
  numberOfVariants: z.number().nullable().describe("How many there are, listed or not."),
  ratingValue: z.number().nullable(),
  ratingCount: z.number().nullable(),
  imageUrl: z.string().nullable(),
});

export const SearchProductsOutput = z.object({
  total: z.number().describe("How many products match, listed or not."),
  unreadable: z.number().describe("Products left out because IKEA sent them without a field that every product has."),
  items: z.array(ProductOutput),
});

export const ListStoresOutput = z.object({
  stores: z.array(z.object({ ...store, countryCode: z.string() })),
});

export const FindNearbyStoresOutput = z.object({
  stores: z.array(z.object({ ...store, countryCode: z.string(), distanceKm })).describe("Closest first."),
});

export const GetStoreHoursOutput = z.object({
  stores: z.array(
    z.object({
      ...store,
      address: z.string().nullable(),
      timeZone: z.string().nullable(),
      localTime: z.string().nullable().describe("The date and time at the store now."),
      days: z
        .array(
          z.object({
            date: z.string(),
            day: z.string(),
            open: z.string().nullable().describe("null: closed all day."),
            close: z.string().nullable().describe("00:00 is midnight at the end of the day."),
            reason: z.string().optional().describe("Why the hours are not the usual ones, such as a holiday, in IKEA's words."),
          })
        )
        .describe("In the store's own time. The first is today. Empty: IKEA gives no hours for the store."),
    })
  ),
});

export const CheckStoreStockOutput = z.object({ ...store, ...stock, errors });

export const CompareStoreStockOutput = z.array(CheckStoreStockOutput);

export const CheckMultiItemStockOutput = z.array(z.object({ itemNo: z.string(), ...store, ...stock, errors }));

export const CheckCartAvailabilityOutput = z.object({
  ...store,
  allSufficient: z.boolean(),
  items: z.array(
    z.object({
      itemNo: z.string(),
      quantity: z.number().describe("How many you want."),
      inStock: stock.quantity,
      inRange: stock.inRange,
      sufficient: z.boolean(),
      eligibleForStockNotification: stock.eligibleForStockNotification,
      restocks: restocksWhenShort,
      errors,
    })
  ),
});

export const CheckDeliveryOutput = z.object({
  countryCode: z.string(),
  items: z.array(
    z.object({
      itemNo: z.string(),
      sold: z.boolean().nullable().describe("false: IKEA does not sell the item in this country. null, here and below: IKEA did not say."),
      homeDelivery: z.boolean().nullable().describe("Whether IKEA delivers the item to homes in this country now."),
      clickCollect: z.boolean().nullable().describe("Whether a customer can order the item online and collect it."),
    })
  ),
});

const LeftOutSchema = z.object({
  ...store,
  reason: z.enum([
    "unknown_store", // IKEA does not know the store id (error 405)
    "not_stocked", // the store does not stock the item (error 404)
    "store_error", // IKEA answered another error for this store, or gave no usable answer
    "not_sold_here", // the item is not in this store's range
    "no_quantity", // no cash-and-carry quantity
    "below_min_quantity",
  ]),
  distanceKm: distanceKm.optional(),
  restocks: restocksWhenShort,
});

/** A store that a ranking tool asked and did not rank. */
export type LeftOut = z.infer<typeof LeftOutSchema>;

const ranking = <Row extends z.ZodType>(row: Row) =>
  z.object({
    stores: z.array(row).describe("Best first."),
    searched: z.number().describe("How many stores were asked."),
    leftOut: z.array(LeftOutSchema).describe("Every store that was asked and not ranked."),
  });

export const FindBestStoreOutput = ranking(
  z.object({
    ...store,
    availableForCashCarry: stock.availableForCashCarry,
    quantity: stock.quantity,
    messageType: stock.messageType,
    distanceKm: distanceKm.optional(),
  })
);

export const FindBestStoreForCartOutput = ranking(
  z.object({
    ...store,
    allSufficient: z.boolean(),
    fulfilledCount: z.number().describe("How many of the items the store has enough of."),
    totalCount: z.number(),
    distanceKm: distanceKm.optional(),
    items: z.array(
      z.object({
        itemNo: z.string(),
        quantity: z.number().describe("How many you want."),
        inStock: stock.quantity,
        sufficient: z.boolean(),
        restocks: restocksWhenShort,
      })
    ),
  })
);
