/* Cache keys shared by the product screens (same keys → one request, instant revisits). */
export const productKey = (id: string) => `product:${id}`;
