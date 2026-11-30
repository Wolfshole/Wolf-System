import { timingSafeEqual } from "node:crypto";

export function botApiAuthorized(request) {
  const expected = process.env.BOT_API_KEY;
  const supplied = request.headers.get("x-api-key");
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  if (expectedBuffer.length !== suppliedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, suppliedBuffer);
}
