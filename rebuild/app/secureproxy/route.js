import { handleTelegramPhpProxy } from "../../lib/telegram-php-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request) {
  return handleTelegramPhpProxy(request);
}

export async function HEAD(request) {
  return handleTelegramPhpProxy(request);
}

export async function POST(request) {
  return handleTelegramPhpProxy(request);
}

export async function OPTIONS(request) {
  return handleTelegramPhpProxy(request);
}
