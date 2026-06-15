export function GET() {
  return Response.json({
    ok: true,
    app: "moonshot-full-selfhost-rebuild",
    externalRuntimeDependencies: []
  });
}
